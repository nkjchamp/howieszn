import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { WebSocket } from 'ws';
import { fallbackField } from '../src/nfl-field.ts';
import { createServer } from '../src/server.ts';
import type { LeagueEnvelope } from '../src/store.ts';
import type { GroupInfo, ManagerAccess } from '../src/storage.ts';

const Origin = 'https://friends.example.test';
const day = 86_400_000;
const start = Date.UTC(2026, 11, 15);
const name = 'January Crew';
const group = '/api/managers/group';
const preview = '/api/join/preview';
const claim = '/api/join';
type Link = { token: string; expiresAt: number };

async function body<T>(response: Response, status = 200): Promise<T> {
  assert.equal(response.status, status, response.url);
  return await response.json() as T;
}
async function denied(response: Response, status: number, code?: string) {
  assert.equal(response.headers.has('set-cookie'), false);
  assert.equal(response.headers.has('X-Howieszn-Welcome'), false);
  const result = await body<{ error: { code: string } }>(response, status);
  assert.deepEqual(Object.keys(result), ['error']);
  if (code) assert.equal(result.error.code, code);
}
function session(response: Response) {
  const value = response.headers.get('set-cookie');
  assert.ok(value);
  assert.match(value, /; HttpOnly\b/);
  assert.match(value, /; Secure\b/);
  assert.match(value, /; Max-Age=7776000\b/);
  return value.split(';')[0];
}

async function fixture(t: TestContext) {
  const staticDir = await mkdtemp(join(tmpdir(), 'howieszn-group-'));
  t.after(() => rm(staticDir, { recursive: true, force: true }));
  await writeFile(join(staticDir, 'index.html'), '<title>Protected league</title>');
  const username = 'preview', password = randomBytes(32).toString('base64url');
  let now = start;
  const app = createServer({
    host: '127.0.0.1', port: 0, dbPath: ':memory:', now: () => now,
    preview: { username, password, allowedOrigins: [Origin], staticDir },
    nfl: {
      fallbackField, fetchField: async () => fallbackField(),
      fetchWeek: async () => ({ week: 15, games: [], stats: [] }),
      fetchScores: async () => ({ games: [], stats: [] }),
    },
  });
  t.after(() => app.close());
  const { port } = await app.listen();
  const base = 'http://127.0.0.1:' + port;
  const login = await fetch(base + '/sign-in', {
    method: 'POST', headers: { Origin }, redirect: 'manual', body: new URLSearchParams({ username, password }),
  });
  assert.equal(login.status, 303);
  const admin = login.headers.get('set-cookie')!.split(';')[0];
  const request = (path: string, Cookie: string, data?: unknown, origin = Origin) => fetch(base + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { Origin: origin, Cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  async function league(count = 4) {
    const managerNames = Array.from({ length: count }, (_, i) => i ? 'Friend ' + i : 'Alba');
    const { id } = await body<{ id: string }>(await request('/api/leagues', admin, { name, managerNames }), 201);
    const query = '?league=' + id;
    const post = (path: string, data: unknown, cookie = '', origin?: string) => request(path + query, cookie, data, origin);
    const status = async () => body<{ group: GroupInfo; access: ManagerAccess[] }>(await request('/api/managers' + query, admin));
    const read = async (cookie = admin) => body<LeagueEnvelope>(await request('/api/league' + query, cookie));
    const issue = async () => body<Link>(await post(group, {}, admin));
    const invite = async (managerId: string) => body<Link>(await post('/api/managers/invite', { managerId }, admin));
    const command = (expectedRevision: number, command: unknown) =>
      post('/api/commands', { expectedRevision, commandId: randomUUID(), command }, admin);
    const socket = (revision: number) => new WebSocket('ws://127.0.0.1:' + port + '/events' + query + '&since=' + revision,
      { headers: { Origin, Cookie: admin } });
    return { id, post, read, status, issue, invite, command, socket };
  }
  return { league, request, admin, advance: (ms: number) => { now += ms; } };
}

test('only the commissioner can open, replace and close a group link, and previewing it never claims a spot', async t => {
  const { league, request, admin, advance } = await fixture(t);
  const a = await league(), b = await league();
  await denied(await a.post(group, {}), 401);
  await denied(await request(group, admin, {}), 409, 'GROUP_CLOSED');
  await denied(await a.post(group, {}, admin, 'https://elsewhere.example'), 403);
  const { token, expiresAt } = await a.issue();
  assert.match(token, /^g\.[A-Za-z0-9_-]{43}$/);
  assert.equal(expiresAt, start + 7 * day);
  const page = await request(claim + '?league=' + a.id, '');
  assert.equal(page.status, 200);
  assert.doesNotMatch(await page.text(), /January Crew|Alba/);
  for (const path of [preview, claim]) {
    const data = path === preview ? { token } : { token, name: 'Lee' };
    await denied(await b.post(path, data), 410, 'INVALID_INVITE');
    await denied(await a.post(path, data, '', 'https://elsewhere.example'), 403);
    await denied(await a.post(path, data, admin), 409, 'ACTIVE_MANAGER');
  }
  for (let i = 0; i < 2; i++) {
    const response = await a.post(preview, { token });
    assert.equal(response.headers.has('set-cookie'), false);
    assert.equal(response.headers.has('X-Howieszn-Welcome'), false);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await body(response), { name, openCount: 3, managerCount: 4 });
  }
  const status = await a.status();
  assert.deepEqual(status.group, { name, openCount: 3, managerCount: 4, claimedCount: 1, expiresAt, closed: false });
  assert.ok(!JSON.stringify(status).includes(token));
  await denied(await a.post(group + '/show', {}), 401);
  assert.deepEqual(await body(await a.post(group + '/show', {}, admin)), { token, expiresAt });
  const replacement = await a.issue();
  assert.notEqual(replacement.token, token);
  await denied(await a.post(claim, { token, name: 'Lee' }), 410, 'INVALID_INVITE');
  assert.deepEqual(await body(await a.post(group + '/revoke', {}, admin)), { ok: true });
  assert.equal((await a.status()).group.expiresAt, null);
  await denied(await a.post(preview, { token: replacement.token }), 410, 'INVALID_INVITE');
  const last = await a.issue();
  assert.notEqual(last.token, replacement.token);
  advance(last.expiresAt - start);
  await denied(await a.post(claim, { token: last.token, name: 'Lee' }), 410, 'INVALID_INVITE');
});

test('an active group link previews the current upcoming draft time without granting access', async t => {
  const { league, request, advance } = await fixture(t);
  const a = await league();
  const { token } = await a.issue();
  const details = { name, openCount: 3, managerCount: 4 };
  const schedule = async (draftAt: number | null) => {
    const { state } = await a.read();
    await body(await a.command(state.revision, {
      type: 'league.configure', name, managerCount: 4, seconds: 60, rules: { ...state.rules, draftAt },
    }));
    const response = await a.post(preview, { token });
    assert.equal(response.headers.has('set-cookie'), false);
    assert.deepEqual(await body(response), draftAt ? { ...details, draftAt } : details);
  };
  await schedule(start + day);
  const page = await request(claim + '?league=' + a.id, '');
  assert.ok(!(await page.text()).includes(String(start + day)));
  await schedule(start + 2 * day);
  await schedule(null);
  await schedule(start + day);
  advance(day);
  assert.deepEqual(await body(await a.post(preview, { token })), details);
  assert.equal((await a.status()).group.claimedCount, 1);
});

test('only a first group or private claim welcomes the manager, even after sign-out and a fresh link', async t => {
  const { league } = await fixture(t);
  const a = await league();
  const group = { token: (await a.issue()).token, name: 'Lee' };
  const reserved = { token: (await a.invite('jordan')).token };
  for (const link of [group, reserved]) {
    const joined = await a.post(claim, link);
    assert.deepEqual(await body(joined), { ok: true });
    assert.equal(joined.headers.get('X-Howieszn-Welcome'), '1');
    const cookie = session(joined);
    const { viewerId } = await a.read(cookie);
    await body(await a.post('/api/sign-out', {}, cookie));
    const returned = await a.post(claim, { token: (await a.invite(viewerId)).token });
    assert.deepEqual(await body(returned), { ok: true });
    assert.equal(returned.headers.has('X-Howieszn-Welcome'), false);
    assert.equal((await a.read(session(returned))).viewerId, viewerId);
  }
});

test('group signup assigns a manager, keeps custom seats, updates the lobby and protects private reservations', async t => {
  const { league, admin } = await fixture(t);
  const a = await league();
  const { state } = await a.read();
  const draftOrder = state.draft.order.toReversed();
  await body(await a.command(state.revision, {
    type: 'league.configure', name, managerCount: 4, rules: state.rules, seconds: 60, draftOrder,
  }));
  const privateLink = await a.invite('jordan');
  const { token } = await a.issue();
  assert.equal((await a.status()).group.openCount, 2);
  for (const invalid of ['', '   ', 'a'.repeat(33), 'A\u200b', 'A\nB', null]) {
    await denied(await a.post(claim, { token, name: invalid }), 400, 'INVALID_NAME');
  }
  await denied(await a.post(claim, { token, name: ' alBa ' }), 409, 'NAME_TAKEN');
  await denied(await a.post(claim, { token, name: 'Alba\u200d' }), 409, 'NAME_TAKEN');
  await denied(await a.post(claim, { token, name: 'Lee', managerId: 'alex' }), 400);
  const ws = a.socket(1);
  t.after(() => ws.terminate());
  const next = async () => JSON.parse(String((await once(ws, 'message', { signal: AbortSignal.timeout(5000) }))[0]));
  assert.equal((await next()).type, 'snapshot');
  const change = next();
  const response = await a.post(claim, { token, name: '  Lee   Jones  ' });
  assert.deepEqual(await body(response), { ok: true });
  const friend = session(response);
  assert.deepEqual(await change, { type: 'changed', revision: 2 });
  const { viewerId, state: joined } = await a.read(friend);
  assert.equal(viewerId, 'sam');
  assert.deepEqual(joined.managers.map(m => m.name), ['Alba', 'Friend 1', 'Lee Jones', 'Friend 3']);
  assert.deepEqual(joined.draft.order, draftOrder);
  assert.deepEqual(joined.teams.filter(team => team.managerId === viewerId).map(team => team.name),
    ['01', '02', '03', '04'].map(n => 'Lee Jones · Team ' + n));
  assert.equal((await a.status()).access.find(row => row.managerId === viewerId)?.claimed, true);
  for (const path of ['/api/managers/invite', '/api/managers/revoke']) {
    await denied(await a.post(path, { managerId: viewerId, expectedClaimed: false }, admin), 409, 'MEMBERSHIP_CHANGED');
  }
  await denied(await a.post(group, {}, friend), 403);
  await denied(await a.post(group + '/show', {}, friend), 403);
  await denied(await a.post(group + '/revoke', {}, friend), 403);
  await denied(await a.post(claim, { token, name: 'New' }, friend), 409, 'ACTIVE_MANAGER');
  await denied(await a.post(claim, { token, name: 'lee JONES' }), 409, 'NAME_TAKEN');
  const b = await league();
  await denied(await b.post(claim, { token: (await b.issue()).token, name: 'New' }, friend), 409, 'ACTIVE_MANAGER');
  await body(await a.post('/api/sign-out', {}, friend));
  const second = session(await a.post(claim, { token, name: 'Rowan' }));
  assert.equal((await a.read(second)).viewerId, 'casey');
  await denied(await a.post(claim, { token, name: 'Extra' }), 409, 'LEAGUE_FULL');
  const reserved = session(await a.post(claim, { token: privateLink.token }));
  assert.equal((await a.read(reserved)).viewerId, 'jordan');
  assert.equal((await a.status()).group.claimedCount, 4);
});

test('a private invitation holds the last spot until expiry and never replaces its new owner', async t => {
  const { league, advance, admin } = await fixture(t);
  const a = await league(2);
  const { token } = await a.issue();
  const reserved = await a.invite('jordan');
  await denied(await a.post(preview, { token }), 409, 'LEAGUE_FULL');
  advance(reserved.expiresAt - start);
  assert.deepEqual(await body(await a.post(preview, { token })), { name, openCount: 1, managerCount: 2 });
  const owner = session(await a.post(claim, { token, name: 'Léa' }));
  await denied(await a.post(claim, { token: reserved.token }), 400, 'INVALID_INVITE');
  assert.equal((await a.read(owner)).state.managers[1].name, 'Léa');
  await body(await a.post('/api/managers/revoke', { managerId: 'jordan', expectedClaimed: true }, admin));
  await denied(await a.post(claim, { token, name: 'Extra' }), 409, 'LEAGUE_FULL');
});

test('simultaneous signups cannot exceed the manager limit, including the commissioner', async t => {
  const { league } = await fixture(t);
  for (const count of [2, 4, 8, 16]) {
    const a = await league(count);
    const { token } = await a.issue();
    const responses = await Promise.all(Array.from({ length: count + 1 }, (_, i) =>
      a.post(claim, { token, name: 'Entrant ' + i })));
    const accepted = responses.filter(r => r.ok);
    assert.equal(accepted.length, count - 1);
    for (const response of responses.filter(r => !r.ok)) await denied(response, 409, 'LEAGUE_FULL');
    await denied(await a.post(preview, { token }), 409, 'LEAGUE_FULL');
    const { state } = await a.read();
    assert.equal(state.revision, count - 1);
    assert.equal(state.managers.length, count);
    const ids = await Promise.all(accepted.map(async response => (await a.read(session(response))).viewerId));
    assert.deepEqual(ids.sort(), state.managers.filter(m => !m.commissioner).map(m => m.id).sort());
    const { group } = await a.status();
    assert.equal(group.claimedCount, count);
    assert.equal(group.openCount, 0);
  }
});

test('starting the draft closes self-signup even when a friend already has the form open', async t => {
  const { league, admin } = await fixture(t);
  const a = await league();
  const { token } = await a.issue();
  await body(await a.post(preview, { token }));
  await body(await a.command(0, { type: 'draft.start' }));
  assert.equal((await a.status()).group.closed, true);
  await denied(await a.post(group, {}, admin), 409, 'GROUP_CLOSED');
  await denied(await a.post(claim, { token, name: 'Too late' }), 409, 'GROUP_CLOSED');
  await denied(await a.post(preview, { token }), 409, 'GROUP_CLOSED');
  const { token: privateToken } = await a.invite('jordan');
  const joined = await a.post(claim, { token: privateToken });
  assert.equal(joined.headers.get('X-Howieszn-Welcome'), '1');
  const friend = session(joined);
  assert.equal((await a.read(friend)).viewerId, 'jordan');
});
