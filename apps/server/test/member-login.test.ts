import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { memberLogin } from '../src/member-login.ts';
import { authenticate, GUEST_SECONDS, platformRequest, type Identity } from '../src/platform.ts';
import { query, type Steps } from '../src/platform-db.ts';
import { LeagueStore } from '../src/store.ts';

const out: Identity = { role: 'signed-out' };
const admin: Identity = { role: 'commissioner' };
const guest = (token: string): Identity => ({ role: 'guest', token });

function setup(t: TestContext) {
  let time = Date.UTC(2026, 11, 27);
  const now = () => time;
  const db = new LeagueStore(':memory:', { now });
  t.after(() => db.close());
  const tx = <T>(steps: Steps<T>) => db.platformTransaction(steps);
  const actor = (identity: Identity) => tx(authenticate(identity, time, false));
  const send = (identity: Identity, data?: unknown) => tx(platformRequest(identity, data, now));
  const form = (identity: Identity, body: unknown, tag = send(identity).viewerTag) =>
    memberLogin(identity, body, now, tag, tx);
  const password = randomBytes(24).toString('hex');
  const register = { action: 'register', username: 'Home_Captain', password };
  const login = { action: 'login', username: 'home_captain', password };
  return { tx, actor, form, send, login, register, now, advance: (ms: number) => { time += ms; } };
}

test('registration without any seats supports two devices, per-device sign-out and expiry', async t => {
  const { actor, form, send, register, login, advance } = setup(t);
  const first = await form(out, register);
  assert.deepEqual(first.data, { ok: true });
  const phone = guest(first.guestCookie);
  const owner = actor(phone);
  assert.equal(owner.role, 'guest');
  assert.equal(owner.username, login.username);
  assert.ok(owner.account);
  assert.deepEqual((send(phone).data as { groups: unknown[] }).groups, []);
  const laptop = guest((await form(out, login)).guestCookie);
  assert.notDeepEqual(phone, laptop);
  assert.equal(actor(laptop).account, owner.account);
  assert.equal(actor(phone).account, owner.account);
  send(phone, { action: 'sign-out' });
  assert.equal(actor(phone).role, 'signed-out');
  assert.equal(actor(laptop).account, owner.account);
  advance(GUEST_SECONDS * 1000);
  assert.equal(actor(laptop).role, 'signed-out');
});

test('guest upgrade rotates that session and preserves only joined seasons on another device', async t => {
  const { actor, send, form, login, register } = setup(t);
  function invite(mode: string) {
    const { seasonId } = send(admin, { action: 'create', name: mode, mode, year: 2027, capacity: 4 }).data as { seasonId: string };
    return (send(admin, { action: 'invite', seasonId }).data as { token: string }).token;
  }
  const joined = send(out, { action: 'join', name: 'Taylor', token: invite('bracket') });
  const original = guest(joined.guestCookie!);
  send(original, { action: 'join', name: 'Taylor', token: invite('season-long') });
  invite('bracket');
  const before = actor(original);
  const upgraded = guest((await form(original, register)).guestCookie);
  assert.equal(actor(original).role, 'signed-out');
  const oldCode = (joined.data as { code: string }).code;
  assert.ok(oldCode);
  assert.throws(() => send(out, { action: 'recover', code: oldCode }), { status: 401 });
  assert.equal(actor(upgraded).account, before.account);
  assert.equal(actor(upgraded).name, before.name);
  await assert.rejects(form(upgraded, { ...register, username: 'another' }), { status: 409 });
  const restored = guest((await form(out, login)).guestCookie);
  const groups = (send(restored).data as { groups: { seasons: { mode: string }[] }[] }).groups;
  assert.deepEqual(groups.flatMap(g => g.seasons.map(s => s.mode)).sort(), ['bracket', 'season-long']);
  assert.equal(actor(restored).account, before.account);
  assert.equal(actor(upgraded).account, before.account);
});

test('registration races and stale forms do not leave duplicate accounts or grant commissioner rights', async t => {
  const { form, tx, register, login } = setup(t);
  await assert.rejects(form(admin, register), { status: 409 });
  await assert.rejects(form(out, register, 'stale'), { code: 'VIEWER_CHANGED' });
  await assert.rejects(form(out, { ...register, role: 'commissioner' }), { status: 400 });
  for (const username of ['_', 'email@example.com', 'a'.repeat(31)]) {
    await assert.rejects(form(out, { ...register, username }), { status: 400 });
  }
  for (const password of ['short', 'a'.repeat(129)]) {
    await assert.rejects(form(out, { ...register, password }), { status: 400 });
  }
  const results = await Promise.allSettled([form(out, register), form(out, { ...register, username: login.username })]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const rejected = results.find(r => r.status === 'rejected');
  assert.ok(rejected && rejected.reason.code === 'USERNAME_TAKEN');
  const rows = tx((function* (): Steps<number> {
    const [row] = yield query('SELECT COUNT(*) AS n FROM platform_accounts');
    return Number(row.n);
  })());
  assert.equal(rows, 1);
  const failure = { status: 401, code: 'SIGN_IN_FAILED' };
  await assert.rejects(form(out, { ...login, password: 'x'.repeat(24) }), failure);
  await assert.rejects(form(out, { ...login, username: 'unknown' }), failure);
});
