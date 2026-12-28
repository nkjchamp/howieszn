import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { authenticate, GUEST_SECONDS, label, viewerFor, type Identity, type Result } from './platform.ts';
import { confirmPassword, memberSession, retireGuest } from './member-login.ts';
import { query, type Steps } from './platform-db.ts';
import type { LeagueStorage } from './storage.ts';
import { smsUnavailable, type SmsVerifier } from './twilio-verify.ts';
import { RequestError } from './validation.ts';

const minute = 60_000;
const ttl = 10 * minute;
// Reserve 10 cents per attempt, including retries, errors and abandoned logins.
// A rolling 32 days covers calendar boundaries and checks finishing after a send.
const windowMs = 32 * 24 * 60 * minute;
const maxSends = Math.floor(1000 / 10);
const fresh = () => randomBytes(32).toString('base64url');
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const invalid = () => new RequestError(400, 'INVALID_REQUEST', 'Check the phone form and try again.');
const expired = () => new RequestError(410, 'PHONE_EXPIRED', 'That request expired. Request another code.');
const limited = () => new RequestError(429, 'SMS_LIMIT', 'Text limit reached. Use a password or backup code, or try later.');
const changed = () => new RequestError(409, 'VIEWER_CHANGED', 'Your sign-in changed. Reload before continuing.');
const conflict = () => new RequestError(409, 'PHONE_LINKED', 'This number or account is already linked. Sign in to the original account.');
type Input = Record<string, unknown>;
export type PhoneLogin = Awaited<ReturnType<typeof connectPhone>>;

function numberFor(value: unknown) {
  if (typeof value === 'string' && /^\+?[0-9(). -]{10,24}$/.test(value.trim())) {
    const phone = parsePhoneNumberFromString(value.trim(), { defaultCountry: 'US', extract: false });
    if (phone?.country === 'US' && phone.isValid() && ['FIXED_LINE_OR_MOBILE','MOBILE'].includes(phone.getType() ?? '')) {
      return phone.number;
    }
  }
  throw new RequestError(400, 'PHONE_INVALID', 'Enter a U.S. mobile number with area code.');
}

// This optional extension runs only on the account store, under its existing
// transaction lock. No phone number or SMS code is persisted by Howie SZN.
function* initialize(fingerprint: string): Steps<void> {
  yield query(`CREATE TABLE IF NOT EXISTS platform_phone_config (
    slot INTEGER PRIMARY KEY, fingerprint TEXT NOT NULL)`);
  yield query('INSERT INTO platform_phone_config(slot,fingerprint) VALUES(1,$1) ON CONFLICT DO NOTHING', fingerprint);
  const [saved] = yield query('SELECT fingerprint FROM platform_phone_config WHERE slot=1');
  if (saved.fingerprint !== fingerprint) throw Error('Restore the original phone lookup key before enabling sign-in.');
  yield query(`CREATE TABLE IF NOT EXISTS platform_phones (
    phone_key TEXT PRIMARY KEY, account_id TEXT NOT NULL UNIQUE REFERENCES platform_accounts(id))`);
  yield query(`CREATE TABLE IF NOT EXISTS platform_phone_requests (
    id TEXT PRIMARY KEY, sent_at BIGINT NOT NULL, phone_key TEXT NOT NULL, viewer TEXT,
    sid TEXT, tries INTEGER NOT NULL DEFAULT 0, signup_hash TEXT UNIQUE)`);
}

export async function connectPhone(store: LeagueStorage, sms: SmsVerifier, secret: string) {
  const transact = store.platformTransaction?.bind(store);
  if (!transact || !secret || Buffer.byteLength(secret) < 32) throw Error('Phone login requires an account store and a stable private key.');
  const tx = transact;
  const lookup = (value: string) => createHmac('sha256', secret).update('phone-v1:' + value).digest('hex');
  await tx(initialize(lookup('configuration')));

  async function flags(identity: Identity, now: number, tag?: string) {
    if (identity.role !== 'guest') return { phoneEnabled: true };
    return tx((function* (): Steps<object> {
      const actor = yield* authenticate(identity, now, false);
      if (viewerFor(actor, identity) !== tag) throw changed();
      if (!actor.username) return { phoneEnabled: true };
      const [row] = yield query('SELECT 1 FROM platform_phones WHERE account_id=$1', actor.account!);
      return { phoneEnabled: true, phoneLinked: !!row, phoneOnly: !!actor.phoneOnly };
    })());
  }

  async function handle(identity: Identity, input: unknown, now: () => number, tag?: string): Promise<Result> {
    if (!input || typeof input !== 'object' || Array.isArray(input) || !tag) throw invalid();
    const data = input as Input;
    function expect(...fields: string[]) {
      if (Object.keys(data).length !== fields.length + 1 || fields.some(k => !Object.hasOwn(data, k))) throw invalid();
    }
    function* viewer() {
      const actor = yield* authenticate(identity, now(), false);
      if (viewerFor(actor, identity) !== tag || !['signed-out', 'guest'].includes(actor.role)) throw changed();
      return actor;
    }

    if (data.action === 'phone-send') {
      const phone = numberFor(data.phone);
      const actor = await tx(viewer());
      expect('phone', ...(actor.username ? ['password'] : []));
      if (actor.username) await confirmPassword(actor.account!, actor.username, data.password, now(), tx);
      const key = lookup(phone);
      const challenge = fresh();
      const id = hash(challenge);
      await tx((function* (): Steps<void> {
        const current = yield* viewer();
        if (current.account && (yield query('SELECT 1 FROM platform_phones WHERE account_id=$1', current.account)).length) throw conflict();
        const time = now();
        yield query('DELETE FROM platform_phone_requests WHERE sent_at<=$1', time - windowMs);
        const rows = yield query('SELECT phone_key,sent_at FROM platform_phone_requests');
        if (rows.length >= maxSends || rows.filter(r => Number(r.sent_at) > time - 10 * minute).length >= 40) throw limited();
        const recent = rows.filter(r => r.phone_key === key && Number(r.sent_at) > time - 15 * minute);
        if (recent.some(r => Number(r.sent_at) > time - minute)) {
          throw new RequestError(429, 'WAIT_FOR_SMS', 'Wait a minute before requesting another text.');
        }
        if (recent.length >= 3) throw limited();
        // Keep the reservation even on network failure. Never resend automatically.
        yield query('UPDATE platform_phone_requests SET viewer=NULL,sid=NULL,signup_hash=NULL WHERE phone_key=$1 OR sent_at<=$2',
          key, time - ttl);
        yield query('INSERT INTO platform_phone_requests(id,sent_at,phone_key,viewer) VALUES($1,$2,$3,$4)', id, time, key, tag);
      })());
      const sid = await sms.send(phone).catch(() => { throw smsUnavailable(); });
      await tx((function* (): Steps<void> {
        const [row] = yield query('UPDATE platform_phone_requests SET sid=$1 WHERE id=$2 AND viewer=$3 RETURNING id', sid, id, tag);
        if (!row) throw expired();
      })());
      return { data: { challenge } };
    }

    if (data.action === 'phone-check') {
      expect('challenge', 'code');
      if (typeof data.challenge !== 'string' || !/^[\w-]{43}$/.test(data.challenge)
        || typeof data.code !== 'string' || !/^\d{6}$/.test(data.code)) throw invalid();
      const id = hash(data.challenge);
      const attempt = await tx((function* (): Steps<{ sid: string; key: string }> {
        yield* viewer();
        const [row] = yield query(`UPDATE platform_phone_requests SET tries=tries+1
          WHERE id=$1 AND viewer=$2 AND sent_at>$3 AND sid IS NOT NULL AND tries<5 RETURNING sid,phone_key`, id, tag, now() - ttl);
        if (!row) throw expired();
        return { sid: String(row.sid), key: String(row.phone_key) };
      })());
      const verified = await sms.check(attempt.sid, data.code).catch(() => { throw smsUnavailable(); });
      if (!verified || lookup(verified) !== attempt.key) {
        throw new RequestError(400, 'PHONE_DENIED', 'Check the six digits or request another code.');
      }
      return tx((function* (): Steps<Result> {
        const actor = yield* viewer();
        const [used] = yield query(`UPDATE platform_phone_requests SET sid=NULL WHERE id=$1 AND viewer=$2
          AND sid=$3 AND sent_at>$4 RETURNING phone_key`, id, tag, attempt.sid, now() - ttl);
        if (!used) throw expired();
        const [owner] = yield query('SELECT account_id FROM platform_phones WHERE phone_key=$1', attempt.key);
        if (owner && !actor.account) return yield* memberSession(String(owner.account_id), now(), GUEST_SECONDS);
        if (owner) throw conflict();
        if (actor.username) {
          yield* bindNumber(attempt.key, actor.account!);
          return { data: { ok: true } };
        }
        if (actor.account && identity.role === 'guest') {
          return yield* register(attempt.key, actor.name!, now(), { id: actor.account, token: identity.token });
        }
        // Never use the original challenge as proof of approval for account creation.
        const signup = fresh();
        yield query('UPDATE platform_phone_requests SET signup_hash=$1 WHERE id=$2', hash(signup), id);
        return { data: { signup } };
      })());
    }

    if (data.action === 'phone-create') {
      expect('signup', 'name');
      if (typeof data.signup !== 'string' || !/^[\w-]{43}$/.test(data.signup)) throw invalid();
      const proof = hash(data.signup);
      const name = label(data.name, 32);
      return tx((function* (): Steps<Result> {
        if ((yield* viewer()).role !== 'signed-out') throw changed();
        const [row] = yield query(`UPDATE platform_phone_requests SET signup_hash=NULL
          WHERE signup_hash=$1 AND viewer=$2 AND sent_at>$3 RETURNING phone_key`, proof, tag, now() - ttl);
        if (!row) throw expired();
        return yield* register(String(row.phone_key), name, now());
      })());
    }
    throw invalid();
  }

  return { handle, flags };
}

function* bindNumber(key: string, id: string): Steps<void> {
  const [bound] = yield query(`INSERT INTO platform_phones(phone_key,account_id) VALUES($1,$2)
    ON CONFLICT DO NOTHING RETURNING account_id`, key, id);
  if (!bound) throw conflict();
}

function* register(key: string, name: string, now: number, guest?: { id: string; token: string }): Steps<Result> {
  const id = guest?.id ?? randomUUID();
  if (guest) yield* retireGuest(id, guest.token);
  else yield query('INSERT INTO platform_accounts(id,display_name) VALUES($1,$2)', id, name);
  // Preserve the personal account contract for My leagues and Push. No usable password.
  const stem = name.toLowerCase().replace(/[^a-z]+/g, '').slice(0, 16) || 'player';
  const handle = stem + '_' + randomBytes(5).toString('hex');
  yield query(`INSERT INTO platform_credentials(account_id,username,password_salt,password_hash)
    VALUES($1,$2,'','!')`, id, handle);
  yield* bindNumber(key, id);
  return yield* memberSession(id, now, GUEST_SECONDS);
}
