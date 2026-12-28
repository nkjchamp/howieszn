import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { query, type Steps } from './platform-db.ts';
import type { Identity } from './platform.ts';
import { RequestError } from './validation.ts';

// Both stores apply these additive tables after platform_accounts. Existing
// invitations, guests and football manager credentials continue to work.
export const memberSchema = [
  `CREATE TABLE IF NOT EXISTS platform_credentials (
    account_id TEXT PRIMARY KEY REFERENCES platform_accounts(id),
    username TEXT NOT NULL UNIQUE, password_salt TEXT NOT NULL, password_hash TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS platform_sessions (
    session_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES platform_accounts(id),
    expires_at BIGINT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS member_devices ON platform_sessions(account_id)',
  'CREATE INDEX IF NOT EXISTS member_expiry ON platform_sessions(expires_at)',
];

type Transact = <T>(steps: Steps<T>) => T | Promise<T>;
type Input = { registering: boolean; username: string; password: string; display: string };
type Credential = { id: string; salt: string; hash: string };
type Platform = Pick<typeof import('./platform.ts'), 'authenticate' | 'viewerFor' | 'GUEST_SECONDS'>;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const denied = () => new RequestError(401, 'SIGN_IN_FAILED', 'Check your username and password and try again.');
const changed = () => new RequestError(409, 'VIEWER_CHANGED', 'Your sign-in changed. Reload and try again.');
const limited = () => new RequestError(429, 'SIGN_IN_LIMITED', 'Too many sign-in attempts. Please wait and try again.');

function parse(input: unknown): Input {
  const invalid = () => new RequestError(400, 'INVALID_REQUEST', 'Use the account form to continue.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const data = input as Record<string, unknown>;
  const registering = data.action === 'register';
  if (!registering && data.action !== 'login') throw invalid();
  const allowed = ['action', 'username', 'password', ...(registering ? ['displayName'] : [])];
  if (Object.keys(data).some(k => !allowed.includes(k))) throw invalid();
  const handle = typeof data.username === 'string' ? data.username.trim() : '';
  if (!/^[A-Za-z0-9_]{3,30}$/.test(handle)) {
    if (!registering) throw denied();
    throw new RequestError(400, 'INVALID_USERNAME', 'Use 3–30 letters, numbers or underscores for your username.');
  }
  const password = data.password;
  if (typeof password !== 'string' || password.length < 12 || password.length > 128 ||
      !password.trim() || /\p{Cs}/u.test(password)) {
    if (!registering) throw denied();
    throw new RequestError(400, 'INVALID_PASSWORD', 'Choose a password with 12–128 characters.');
  }
  const requested = data.displayName === undefined ? handle : data.displayName;
  if (typeof requested !== 'string' || /[\p{Cc}\p{Cs}\p{Bidi_Control}\u200b\u2060\ufeff]/u.test(requested)) throw invalid();
  const display = requested.normalize().trim().replace(/\s+/gu, ' ') || handle;
  if (display.length > 32 || !/[\p{L}\p{N}\p{S}]/u.test(display.replace(/\p{Default_Ignorable_Code_Point}/gu, ''))) {
    throw new RequestError(400, 'INVALID_NAME', 'Use a display name of 1–32 characters.');
  }
  return { registering, username: handle.toLowerCase(), password, display };
}

// Per-process budget limits CPU, including requests with an unknown handle.
// Bound the number of tracked names as well as simultaneous memory-hard jobs.
const attempts = new Map<string, { until: number; count: number }>();
let remaining = 0, resetAt = 0, running = 0;
function reserve(username: string, now: number) {
  if (now >= resetAt || now < resetAt - 60_000) {
    resetAt = now + 60_000;
    remaining = 120;
    for (const [key, item] of attempts) if (item.until <= now || item.until > now + 300_000) attempts.delete(key);
  }
  if (!remaining || running >= 2) throw limited();
  const old = attempts.get(username);
  const record = old && old.until > now ? old : { until: now + 300_000, count: 0 };
  if (record.count >= 8) throw limited();
  record.count++;
  attempts.set(username, record);
  remaining--;
  running++;
}

const version = 'scrypt-v1:';
function derive(password: string, salt: string): Promise<Buffer> {
  // v1: 32 MiB per job, three passes. Keep slow work outside the DB locks.
  return new Promise((resolve, reject) => {
    scrypt(password, Buffer.from(salt, 'base64url'), 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => error ? reject(error) : resolve(key));
  });
}

async function verifyPassword(password: string, record?: Credential) {
  // Phone-only accounts have no password. Unknown handles take the same slow path.
  const valid = record?.hash.startsWith(version);
  const key = await derive(password, valid ? record!.salt : randomBytes(16).toString('base64url'));
  const expected = valid ? Buffer.from(record!.hash.slice(version.length), 'base64url') : Buffer.alloc(32);
  if (key.length !== expected.length || !timingSafeEqual(key, expected) || !valid) throw denied();
}

// A signed-in browser alone cannot add a new login method to a password account.
export async function confirmPassword(id: string, username: string, password: unknown, now: number, transact: Transact) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) throw denied();
  const bucket = 'login:' + username;
  reserve(bucket, now);
  try {
    const record = await transact((function* (): Steps<Credential | undefined> {
      const [row] = yield query('SELECT password_salt,password_hash FROM platform_credentials WHERE account_id=$1 AND username=$2',
        id, username);
      return row && { id, salt: String(row.password_salt), hash: String(row.password_hash) };
    })());
    await verifyPassword(password, record);
    attempts.delete(bucket);
  } finally { running--; }
}

function* viewer(api: Platform, identity: Identity, now: number, expected: string | undefined, registering: boolean)
  : Steps<{ tag: string; account?: string }> {
  const actor = yield* api.authenticate(identity, now, false);
  const tag = api.viewerFor(actor, identity);
  if (expected !== undefined && tag !== expected) throw changed();
  if (actor.role === 'signed-out') return { tag, account: undefined };
  if (registering && actor.role === 'guest' && actor.account && !actor.username) {
    return { tag, account: actor.account };
  }
  throw new RequestError(409, 'ACTIVE_SESSION', 'Sign out before signing in to another account.');
}

function* prepare(api: Platform, identity: Identity, now: number, expected: string | undefined, data: Input)
  : Steps<{ tag: string; existing?: Credential }> {
  const { tag } = yield* viewer(api, identity, now, expected, data.registering);
  if (data.registering) return { tag };
  const [row] = yield query('SELECT account_id,password_salt,password_hash FROM platform_credentials WHERE username=$1',
    data.username);
  return { tag, existing: row && { id: String(row.account_id), salt: String(row.password_salt), hash: String(row.password_hash) } };
}

function* commit(api: Platform, identity: Identity, now: number, tag: string, account: Credential,
  data: Input): Steps<{ data: { ok: true }; guestCookie: string }> {
  // The initial session, recovery code or credentials may have changed during scrypt.
  const actor = yield* viewer(api, identity, now, tag, data.registering);
  const id = actor.account ?? account.id;
  if (data.registering) {
    if (!actor.account) {
      yield query('INSERT INTO platform_accounts(id,display_name) VALUES($1,$2)', id, data.display);
    }
    const [created] = yield query(`INSERT INTO platform_credentials(account_id,username,password_salt,password_hash)
      VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING account_id`, id, data.username, account.salt, account.hash);
    if (!created) throw new RequestError(409, 'USERNAME_TAKEN', 'That username is already in use. Choose another.');
    if (actor.account && identity.role === 'guest') {
      yield* retireGuest(id, identity.token);
    }
  } else {
    const [valid] = yield query(`SELECT 1 FROM platform_credentials
      WHERE account_id=$1 AND username=$2 AND password_salt=$3 AND password_hash=$4`, id, data.username, account.salt, account.hash);
    if (!valid) throw denied();
  }
  return yield* memberSession(id, now, api.GUEST_SECONDS);
}

export function* retireGuest(id: string, token: string): Steps<void> {
  const prior = digest(token);
  yield query('UPDATE platform_accounts SET session_hash=NULL,expires_at=NULL,recovery_hash=NULL WHERE id=$1 AND session_hash=$2', id, prior);
  yield query('DELETE FROM platform_sessions WHERE account_id=$1 AND session_hash=$2', id, prior);
}

export function* memberSession(id: string, now: number, seconds: number): Steps<{ data: { ok: true }; guestCookie: string }> {
  yield query('DELETE FROM platform_sessions WHERE expires_at<=$1', now);
  const token = randomBytes(32).toString('base64url');
  yield query('INSERT INTO platform_sessions(session_hash,account_id,expires_at) VALUES($1,$2,$3)',
    digest(token), id, now + seconds * 1000);
  return { data: { ok: true }, guestCookie: token };
}

export async function memberLogin(identity: Identity, input: unknown, clock: () => number,
  expectedViewer: string | undefined, transact: Transact) {
  const data = parse(input);
  const bucket = (data.registering ? 'register:' : 'login:') + data.username;
  reserve(bucket, clock());
  try {
    // Stores import memberSchema while platform.ts itself imports the stores.
    const api = await import('./platform.ts');
    const { tag, existing } = await transact(prepare(api, identity, clock(), expectedViewer, data));
    let account = existing;
    if (data.registering) {
      const salt = randomBytes(16).toString('base64url');
      account = { id: randomUUID(), salt, hash: version + (await derive(data.password, salt)).toString('base64url') };
    } else {
      await verifyPassword(data.password, existing);
      if (!account) throw denied();
    }
    const result = await transact(commit(api, identity, clock(), tag, account, data));
    attempts.delete(bucket);
    return result;
  } finally {
    running--;
  }
}
