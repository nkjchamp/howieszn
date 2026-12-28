import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { preparePushClaim } from '../src/push-accounts.ts';
import { connectPhone } from '../src/phone-login.ts';
import { twilioVerify, type SmsVerifier } from '../src/twilio-verify.ts';
import { memberLogin } from '../src/member-login.ts';
import { authenticate, platformRequest, type Identity } from '../src/platform.ts';
import { query, type Steps } from '../src/platform-db.ts';
import { LeagueStore } from '../src/store.ts';

const out: Identity = { role: 'signed-out' };
const admin: Identity = { role: 'commissioner' };
const guest = (token: string): Identity => ({ role: 'guest', token });
const phone = '(202) 555-0142';
const code = '024891';
const secret = () => randomBytes(32).toString('hex');

async function fixture(t: TestContext) {
  let time = Date.UTC(2026, 11, 27);
  const now = () => time;
  const db = new LeagueStore(':memory:', { now });
  t.after(() => db.close());
  const tx = <T>(s: Steps<T>) => db.platformTransaction(s);
  const queryAll = (table: string) => tx((function* () {
    return yield query('SELECT * FROM ' + table);
  })() as Steps<object[]>);
  const directory = (who: Identity, body?: object) => tx(platformRequest(who, body, now));
  const tag = (who: Identity) => directory(who).viewerTag;
  const actor = (who: Identity) => tx(authenticate(who, time, false));
  const numbers = new Map<string, string>();
  const sms: SmsVerifier = {
    async send(n) { const sid = secret(); numbers.set(sid, n); return sid; },
    async check(sid, input) { return input === code ? numbers.get(sid) : undefined; },
  };
  const key = secret();
  const service = await connectPhone(db, sms, key);
  function call(who: Identity, body: object, viewer = tag(who)) { return service.handle(who, body, now, viewer); }
  async function send(who = out, number = phone, password?: string) {
    const r = await call(who, { action: 'phone-send', phone: number, ...(password && { password }) });
    return (r.data as { challenge: string }).challenge;
  }
  const check = (who: Identity, challenge: string, digits = code) => call(who, { action: 'phone-check', challenge, code: digits });
  const create = (signup: string, name = 'Taylor') => call(out, { action: 'phone-create', signup, name });
  const credentials = { username: 'existing', password: secret() };
  const passwordLogin = (action: string) => memberLogin(out, { action, ...credentials }, now, tag(out), tx);
  return { send, check, create, sms, db, key, service, call, queryAll, credentials, passwordLogin, directory, numbers,
    now, tag, actor, advance: (ms: number) => { time += ms; } };
}

test('new phone → name → league on two devices, single-use proofs, no phone in directory or persisted fields', async t => {
  const f = await fixture(t);
  const challenge = await f.send();
  assert.equal([...f.numbers.values()][0], '+12025550142');
  await assert.rejects(f.create(challenge), { code: 'PHONE_EXPIRED' });
  await assert.rejects(f.check(out, challenge, '123456'), { code: 'PHONE_DENIED' });
  const verified = await f.check(out, challenge);
  assert.equal(verified.guestCookie, undefined);
  await assert.rejects(f.check(out, challenge), { code: 'PHONE_EXPIRED' });
  const { signup } = verified.data as { signup: string };
  await assert.rejects(f.create(signup, ' '), { status: 400 });
  const user = guest((await f.create(signup)).guestCookie!);
  await assert.rejects(f.create(signup), { code: 'PHONE_EXPIRED' });
  const account = f.actor(user);
  assert.equal(account.name, 'Taylor');
  assert.ok(account.account);
  assert.deepEqual(await f.service.flags(user, f.now(), f.tag(user)), { phoneEnabled: true, phoneLinked: true, phoneOnly: true });
  for (const mode of ['bracket', 'season-long']) {
    f.directory(user, { action: 'create', name: 'Friends', mode, year: 2027, capacity: 4 });
  }
  const home = f.directory(user).data as { groups: { seasons: { members: { name: string }[] }[] }[] };
  assert.deepEqual(home.groups.flatMap(g => g.seasons.map(s => s.members[0].name)), ['Taylor', 'Taylor']);
  const claim = await preparePushClaim(s => f.db.platformTransaction(s), user, f.tag(user)!, f.now, secret(), secret());
  assert.equal(claim.username, 'Taylor');
  f.advance(61_000);
  const again = await f.send(out, '+1 202 555 0142');
  const results = await Promise.allSettled([f.check(out, again), f.check(out, again)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const saved = results.find(r => r.status === 'fulfilled');
  assert.ok(saved && saved.value.guestCookie);
  const second = guest(saved.value.guestCookie);
  assert.equal(f.actor(second).account, account.account);
  assert.deepEqual(f.directory(second).data, f.directory(user).data);
  const snapshot = JSON.stringify([f.directory(second), ...['platform_accounts', 'platform_credentials', 'platform_phones',
    'platform_phone_requests'].map(f.queryAll)]);
  for (const field of ['2025550142', phone, challenge, signup, '"' + code + '"']) assert.ok(!snapshot.includes(field));
  f.directory(user, { action: 'sign-out' });
  assert.equal(f.actor(user).role, 'signed-out');
  assert.equal(f.actor(second).account, account.account);
  await assert.rejects(connectPhone(f.db, f.sms, secret()), /original phone lookup key/);
});

test('a guest keeps joined seasons and retires the prior session and recovery code', async t => {
  const f = await fixture(t);
  const league = f.directory(admin, { action: 'create', mode: 'season-long', name: 'WTII', year: 2027, capacity: 6 });
  const invitation = f.directory(admin, { action: 'invite', ...league.data });
  const joined = f.directory(out, { action: 'join', name: 'Jamie', token: (invitation.data as { token: string }).token });
  const before = guest(joined.guestCookie!);
  const actor = f.actor(before);
  const challenge = await f.send(before);
  await assert.rejects(f.check(out, challenge), { code: 'PHONE_EXPIRED' });
  const after = guest((await f.check(before, challenge)).guestCookie!);
  assert.equal(f.actor(before).role, 'signed-out');
  assert.equal(f.actor(after).account, actor.account);
  assert.equal(f.actor(after).name, 'Jamie');
  assert.match(JSON.stringify(f.directory(after).data), /WTII/);
  assert.throws(() => f.directory(out, { action: 'recover', code: (joined.data as { code: string }).code }), { status: 401 });
});

test('adding a phone requires the existing password and a current session, both methods keep the same account', async t => {
  const f = await fixture(t);
  const existing = guest((await f.passwordLogin('register')).guestCookie);
  await assert.rejects(f.send(existing), { status: 400 });
  await assert.rejects(f.send(existing, phone, secret()), { status: 401 });
  assert.equal(f.numbers.size, 0);
  const stale = await f.send(existing, phone, f.credentials.password);
  const old = f.tag(existing);
  f.directory(existing, { action: 'sign-out' });
  await assert.rejects(f.call(existing, { action: 'phone-check', challenge: stale, code }, old), { code: 'VIEWER_CHANGED' });
  f.advance(61_000);
  const current = guest((await f.passwordLogin('login')).guestCookie);
  await f.check(current, await f.send(current, phone, f.credentials.password));
  f.advance(61_000);
  const remote = guest((await f.check(out, await f.send())).guestCookie!);
  assert.equal(f.actor(remote).account, f.actor(current).account);
  assert.equal(f.actor(remote).username, 'existing');
  assert.deepEqual(await f.service.flags(current, f.now(), f.tag(current)), { phoneEnabled: true, phoneLinked: true, phoneOnly: false });
  await assert.rejects(f.send(current, phone, f.credentials.password), { code: 'PHONE_LINKED' });
});

test('U.S. routing, cooldown, code expiry, limited attempts, stale viewer and provider mismatch fail closed', async t => {
  const f = await fixture(t);
  for (const number of ['+44 20 7946 0123', '+14165550123', '8005550123', 'text me', '2025550142x123']) {
    await assert.rejects(f.send(out, number), { code: 'PHONE_INVALID' });
  }
  await assert.rejects(f.call(out, { action: 'phone-send', phone }, 'stale'), { code: 'VIEWER_CHANGED' });
  await assert.rejects(f.send(admin), { code: 'VIEWER_CHANGED' });
  assert.equal(f.numbers.size, 0);
  const challenge = await f.send();
  await assert.rejects(f.send(), { code: 'WAIT_FOR_SMS' });
  for (let i = 0; i < 5; i++) await assert.rejects(f.check(out, challenge, '123456'), { status: 400 });
  await assert.rejects(f.check(out, challenge), { status: 410 });
  f.advance(61_000);
  const second = await f.send();
  f.sms.check = async () => '+12025550199';
  await assert.rejects(f.check(out, second), { code: 'PHONE_DENIED' });
  f.advance(61_000);
  const third = await f.send();
  await assert.rejects(f.check(out, second), { status: 410 });
  f.advance(61_000);
  await assert.rejects(f.send(), { code: 'SMS_LIMIT' });
  f.advance(600_000);
  await assert.rejects(f.check(out, third), { status: 410 });
});

test('failed sends and concurrent reservations count toward the same persistent rolling budget', async t => {
  const f = await fixture(t);
  let calls = 0;
  f.sms.send = async () => { calls++; throw Error('sensitive provider response'); };
  for (let i = 0; i < 99; i++) {
    f.advance(16 * 60_000);
    await assert.rejects(f.send(), { code: 'SMS_UNAVAILABLE' });
  }
  f.advance(16 * 60_000);
  const other = await connectPhone(f.db, f.sms, f.key);
  const outcomes = await Promise.allSettled([f.send(), other.handle(out,
    { action: 'phone-send', phone: '202 555 0143' }, f.now, f.tag(out))]);
  assert.equal(calls, 100);
  assert.equal(outcomes.filter(o => o.status === 'rejected' && o.reason.code === 'SMS_LIMIT').length, 1);
  f.advance(32 * 86400_000);
  await assert.rejects(f.send(), { code: 'SMS_UNAVAILABLE' });
  assert.equal(calls, 101);
});

test('Twilio Verify uses the dedicated service and SMS verification SID, never trusts unrelated approvals', async () => {
  const service = 'VA' + 'b'.repeat(32), sid = 'VE' + 'a'.repeat(32), to = '+12025550142';
  let status = 'pending', returned = sid;
  const sms = twilioVerify({ TWILIO_API_KEY_SID: 'SK' + 'a'.repeat(32), TWILIO_API_KEY_SECRET: secret(),
    TWILIO_VERIFY_SERVICE_SID: service }, async (url, options) => {
    const params = new URLSearchParams(String(options?.body));
    assert.equal(options?.redirect, 'error');
    const check = params.has('Code');
    assert.equal(url, 'https://verify.twilio.com/v2/Services/' + service + (check ? '/VerificationCheck' : '/Verifications'));
    if (check) assert.deepEqual(Object.fromEntries(params), { VerificationSid: sid, Code: code });
    else assert.deepEqual(Object.fromEntries(params), { To: to, Channel: 'sms', Locale: 'en' });
    return Response.json({ status, service_sid: service, sid: returned, channel: 'sms', to });
  });
  assert.equal(await sms.send(to), sid);
  assert.equal(await sms.check(sid, code), undefined);
  status = 'approved';
  assert.equal(await sms.check(sid, code), to);
  returned = 'VE' + 'c'.repeat(32);
  assert.equal(await sms.check(sid, code), undefined);
  assert.throws(() => twilioVerify({}), /Configure/);
});

test('PostgreSQL: two writers share phone ownership, throttles and single-use signup across restarts',
  { skip: !process.env.TEST_DATABASE_URL }, async t => {
    const { PostgresLeagueStore } = await import('../src/postgres-store.ts');
    const { Pool } = await import('pg');
    const url = process.env.TEST_DATABASE_URL!;
    const schema = 'test_sms_' + randomBytes(10).toString('hex');
    const admin = new Pool({ connectionString: url });
    const stores: Awaited<ReturnType<typeof PostgresLeagueStore.open>>[] = [];
    t.after(async () => {
      try {
        await Promise.all(stores.map(db => db.close()));
        await admin.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
      } finally { await admin.end(); }
    });
    let time = Date.now();
    const now = () => time;
    const key = secret();
    const sms: SmsVerifier = { async send() { return secret(); }, async check() { return '+12025550142'; } };
    async function open() {
      const db = await PostgresLeagueStore.open(url, { schema, now });
      stores.push(db);
      const service = await connectPhone(db, sms, key);
      const viewer = (await db.platformTransaction(platformRequest(out, undefined, now))).viewerTag!;
      return (data: object) => service.handle(out, data, now, viewer);
    }
    const a = await open(), b = await open();
    const send = { action: 'phone-send', phone };
    const sent = await a(send);
    await assert.rejects(b(send), { code: 'WAIT_FOR_SMS' });
    const proof = await b({ action: 'phone-check', ...sent.data, code });
    const create = { action: 'phone-create', ...proof.data, name: 'Sam' };
    const attempts = await Promise.allSettled([a(create), b(create)]);
    assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1);
    const created = attempts.find(r => r.status === 'fulfilled');
    assert.ok(created?.value.guestCookie);
    const before = await stores[0].platformTransaction(authenticate(guest(created.value.guestCookie), now(), false));
    for (const db of stores.splice(0)) await db.close();
    const restart = await open();
    time += 61_000;
    const back = await restart({ action: 'phone-check', ...(await restart(send)).data, code });
    const after = await stores[0].platformTransaction(authenticate(guest(back.guestCookie!), now(), false));
    assert.ok(before.account);
    assert.equal(after.account, before.account);
  });

test('a verified number cannot merge an existing login or a guest seat by name', async t => {
  const f = await fixture(t);
  const signup = (await f.check(out, await f.send())).data as { signup: string };
  const owner = guest((await f.create(signup.signup, 'existing')).guestCookie!);
  const pw = guest((await f.passwordLogin('register')).guestCookie);
  assert.notEqual(f.actor(owner).account, f.actor(pw).account);
  f.advance(61_000);
  await assert.rejects(f.check(pw, await f.send(pw, phone, f.credentials.password)), { code: 'PHONE_LINKED' });
  const { seasonId } = f.directory(admin, { action: 'create', mode: 'bracket', name: 'Pool', year: 2027, capacity: 4 }).data as { seasonId: string };
  const { token } = f.directory(admin, { action: 'invite', seasonId }).data as { token: string };
  const seat = guest(f.directory(out, { action: 'join', name: 'existing', token }).guestCookie!);
  f.advance(61_000);
  await assert.rejects(f.check(seat, await f.send(seat)), { code: 'PHONE_LINKED' });
  assert.match(JSON.stringify(f.directory(seat).data), /Pool/);
  assert.doesNotMatch(JSON.stringify(f.directory(owner).data), /Pool/);
  assert.doesNotMatch(JSON.stringify(f.directory(pw).data), /Pool/);
});

test('phone-only members can recover on another browser and invalidate old sessions', async t => {
  const f = await fixture(t);
  const proof = (await f.check(out, await f.send())).data as { signup: string };
  const user = guest((await f.create(proof.signup)).guestCookie!);
  const account = f.actor(user);
  await assert.rejects(memberLogin(out, { action: 'login', username: account.username, password: secret() },
    f.now, f.tag(out), s => f.db.platformTransaction(s)), { code: 'SIGN_IN_FAILED' });
  const backup = f.directory(user, { action: 'backup' });
  const access = f.directory(out, { action: 'recover', ...backup.data });
  assert.equal(f.actor(user).role, 'signed-out');
  assert.equal(f.actor(guest(access.guestCookie!)).account, account.account);
  assert.throws(() => f.directory(out, { action: 'recover', ...backup.data }), { status: 401 });
});
