import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { WebSocket } from 'ws';
import { createServer } from '../src/server.ts';
import type { LeagueEnvelope } from '../src/store.ts';
import type { ManagerAccess } from '../src/storage.ts';

const Origin = 'https://preview.example.test';
type Headers = Record<string, string>;

async function fixture(t: TestContext) {
  const staticDir = await mkdtemp(join(tmpdir(), 'howieszn-managers-'));
  t.after(() => rm(staticDir, { recursive: true, force: true }));
  await writeFile(join(staticDir, 'index.html'), '<title>Protected league</title>');
  const password = randomBytes(32).toString('base64url');
  const preview = { username: 'preview', password, allowedOrigins: [Origin], staticDir };
  const app = createServer({ dbPath: ':memory:', host: '127.0.0.1', port: 0, preview });
  t.after(() => app.close());
  const { port } = await app.listen();
  const base = `http://127.0.0.1:${port}`;
  const admin = { Authorization: 'Basic ' + Buffer.from(`preview:${password}`).toString('base64') };
  const get = (path: string, headers: Headers = {}) => fetch(base + path, { headers: { Origin, ...headers } });
  const post = (path: string, headers: Headers, body: unknown) => fetch(base + path, {
    method: 'POST', headers: { Origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const command = (headers: Headers, expectedRevision: number, command: unknown) =>
    post('/api/commands', headers, { commandId: randomUUID(), expectedRevision, command });
  async function invite() {
    const response = await post('/api/managers/invite', admin, { managerId: 'jordan' });
    assert.equal(response.ok, true);
    const body = await response.json() as { token: string; expiresAt: number };
    assert.ok(body.expiresAt > Date.now());
    return body.token;
  }
  async function redeem(token: string) {
    const response = await post('/api/join', {}, { token });
    assert.equal(response.ok, true);
    const cookie = response.headers.get('set-cookie');
    assert.ok(cookie);
    assert.match(cookie, /;\s*HttpOnly\b/i);
    assert.match(cookie, /;\s*Secure\b/i);
    assert.match(cookie, /;\s*SameSite=Lax\b/i);
    return { Cookie: cookie.split(';')[0] };
  }
  return { get, post, admin, command, invite, redeem, endpoint: `ws://127.0.0.1:${port}/events` };
}

function assertJordanView(body: LeagueEnvelope) {
  assert.equal(body.viewerId, 'jordan');
  assert.deepEqual(Object.keys(body.state.draft.queues).sort(), ['jordan-1', 'jordan-2', 'jordan-3', 'jordan-4']);
  assert.deepEqual(body.state.draft.queues['jordan-1'], ['player-2']);
}

test('setup validates the entire command, requires commissioner access and permits edits that keep the same seats', async t => {
  const { admin, get, post, invite, redeem, command } = await fixture(t);
  const initial = (await (await get('/api/league', admin)).json() as LeagueEnvelope).state;
  const setup = { type: 'league.configure', name: 'January League', managerCount: 2, rules: initial.rules, seconds: 30 };
  for (const change of [
    { name: '  ' }, { name: 'a'.repeat(81) }, { managerCount: 3 }, { managerCount: '8' },
    { seconds: 45 }, { seconds: undefined }, { teams: [] }, { rules: { ...initial.rules, correctionWindowHours: 12 } },
    { rules: { ...initial.rules, draftDestination: 'league' } }, { rules: { ...initial.rules, draftDestination: null } },
    ...[-1, 1.5, '2', true, null, Number.MAX_SAFE_INTEGER + 1].map(benchSpots => ({ rules: { ...initial.rules, benchSpots } })),
    { rules: { ...initial.rules, scoring: { ...initial.rules.scoring, positions: { FLEX: {} } } } },
  ]) {
    const response = await command(admin, 0, { ...setup, ...change });
    assert.equal(response.status, 400);
    const body = await response.json() as LeagueEnvelope & { error: { code: string } };
    assert.equal(body.error.code, 'INVALID_REQUEST');
    assert.deepEqual(body.state, initial);
  }
  const token = await invite();
  assert.equal((await command(admin, 0, setup)).status, 409);
  const manager = await redeem(token);
  assert.equal((await command(manager, 0, setup)).status, 403);
  assert.equal((await command(admin, 0, setup)).status, 409);
  assert.equal((await command(admin, 0, { ...setup, managerCount: 4 })).status, 200);
  const saved = (await (await get('/api/league', manager)).json() as LeagueEnvelope).state;
  assert.equal(saved.name, setup.name);
  assert.equal(saved.revision, 1);
  assert.equal(saved.draft.clock?.seconds, 30);
  assert.equal((await post('/api/managers/revoke', admin, { managerId: 'jordan' })).status, 200);
  assert.equal((await command(admin, 0, setup)).status, 409);
  const resized = await command(admin, 1, setup);
  assert.equal(resized.status, 200);
  assert.equal((await resized.json() as LeagueEnvelope).state.managers.length, 2);
  assert.equal((await post('/api/managers/invite', admin, { managerId: 'casey' })).status, 400);
});

test('both setup commands reject unknown draft styles and client-supplied round sizes atomically', async t => {
  const { admin, get, command } = await fixture(t);
  const initial = (await (await get('/api/league', admin)).json() as LeagueEnvelope).state;
  const setup = { type: 'league.configure', name: 'New name', managerCount: 4, seconds: 60 };
  for (const payload of [setup, { type: 'rules.update' }]) {
    for (const change of [
      ...[null, '', 'Linear', 'snake ', 'auction', false, 1, ['linear'], {}].map(draftStyle => ({ draftStyle })),
      { roundSize: 4 },
    ]) {
      const response = await command(admin, 0, { ...payload, rules: { ...initial.rules, ...change } });
      assert.equal(response.status, 400);
      const body = await response.json() as LeagueEnvelope & { error: { code: string } };
      assert.equal(body.error.code, 'INVALID_REQUEST');
      assert.deepEqual(body.state, initial);
    }
  }
});

test('a rules update saves linear order across an older settings form and locks it at draft start', async t => {
  const { admin, get, command } = await fixture(t);
  const { state } = await (await get('/api/league', admin)).json() as LeagueEnvelope;
  const rules = { ...state.rules, draftStyle: 'linear' };
  assert.equal((await command(admin, 0, { type: 'rules.update', rules })).status, 200);
  const legacy = { type: 'league.configure', name: 'Postseason', managerCount: 4, seconds: 30, rules: state.rules };
  assert.equal((await command(admin, 1, legacy)).status, 200);
  assert.equal((await command(admin, 2, { type: 'draft.start' })).status, 200);
  const late = await command(admin, 3, { type: 'rules.update', rules: { ...rules, draftStyle: 'snake' } });
  assert.equal(late.status, 400);
  const body = await late.json() as LeagueEnvelope & { error: { code: string } };
  assert.equal(body.error.code, 'RULES_LOCKED');
  assert.equal(body.state.rules.draftStyle, 'linear');
});

test('the roster assignment endpoint rejects malformed team maps, duplicate picks and spoofed identity', async t => {
  const { admin, command, get } = await fixture(t);
  const { state } = await (await get('/api/league', admin)).json() as LeagueEnvelope;
  const six = state.players.slice(0, 6).map(p => p.id);
  const rosters = { 'alex-1': six };
  const malformed = [
    {}, { rosters, managerId: 'jordan' }, { rosters, actorId: 'jordan' },
    ...[null, [], {}, { '': six }, { 'alex-1': six[0] }, { 'alex-1': six.slice(1) },
      { ...rosters, 'alex-2': state.players.slice(6, 13).map(p => p.id) },
      { 'alex-1': Array.from({ length: 513 }, (_, i) => 'player-' + i) }, { 'alex-1': [null, ...six.slice(1)] },
      { 'alex-1': [six[1], ...six.slice(1)] }, { ...rosters, 'alex-2': six },
      { ['__proto__']: six },
      Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['team-' + i, six.map(id => id + '-' + i)])),
    ].map(rosters => ({ rosters })),
  ];
  for (const payload of malformed) {
    const response = await command(admin, 0, { type: 'draft.assign', ...payload });
    assert.equal(response.status, 400);
    const body = await response.json() as LeagueEnvelope & { error: { code: string } };
    assert.equal(body.error.code, 'INVALID_REQUEST');
    assert.deepEqual(body.state, state);
  }
});

test('invalid seat lists cannot partially change the league, its clock or the saved draft order', async t => {
  const { admin, get, command } = await fixture(t);
  const read = async () => (await (await get('/api/league', admin)).json() as LeagueEnvelope).state;
  const initial = await read();
  const order = initial.draft.order;
  const setup = { type: 'league.configure', name: 'New name', managerCount: 4, rules: initial.rules, seconds: 60 };
  for (const draftOrder of [
    null, {}, order.join(','), [], order.slice(1), [...order, 'extra'],
    ...[null, '  ', 0, { teamId: order[0] }, order[1]].map(id => [id, ...order.slice(1)]),
  ]) {
    const response = await command(admin, 0, { ...setup, draftOrder });
    assert.equal(response.status, 400);
    const body = await response.json() as LeagueEnvelope & { error: { code: string } };
    assert.equal(body.error.code, 'INVALID_REQUEST');
    assert.deepEqual(body.state, initial);
  }
  // Unique, well-formed strings still need to identify the correct teams.
  const unknown = await command(admin, 0, { ...setup, draftOrder: ['unknown', ...order.slice(1)] });
  assert.equal(unknown.status, 400);
  const wrongSize = await command(admin, 0, { ...setup, managerCount: 8, draftOrder: order });
  assert.equal(wrongSize.status, 400);
  assert.deepEqual(await read(), initial);
});

test('only the commissioner can reorder seats and the snake follows the saved order with private team queues intact', async t => {
  const { admin, get, command, invite, redeem } = await fixture(t);
  const manager = await redeem(await invite());
  const read = async (headers: Headers) => await (await get('/api/league', headers)).json() as LeagueEnvelope;
  const queue = { type: 'draft.queue', teamId: 'jordan-1', playerIds: ['player-2'] };
  assert.equal((await command(manager, 0, queue)).status, 200);
  const before = (await read(admin)).state;
  const order = before.draft.order;
  const draftOrder = [...order.slice(1), order[0]];
  const setup = { type: 'league.configure', name: before.name, managerCount: 4, rules: before.rules, seconds: 0 };
  const reorder = { ...setup, draftOrder };
  const denied = await command(manager, 1, reorder);
  assert.equal(denied.status, 403);
  assertJordanView(await denied.json() as LeagueEnvelope);
  assert.deepEqual((await read(admin)).state, before);
  const replacementLink = await invite();
  assert.equal((await command(admin, 1, reorder)).status, 200);
  const saved = (await read(admin)).state;
  assert.deepEqual(saved.draft.order, draftOrder);
  assert.deepEqual(saved.matchups, before.matchups);
  assert.deepEqual(saved.teams, before.teams);
  assert.equal(saved.draft.queues['jordan-1'], undefined);
  assertJordanView(await read(manager));
  assert.equal((await command(admin, 1, { ...setup, draftOrder: order })).status, 409);
  // A settings save from a client that predates the editor keeps custom seats.
  assert.equal((await command(admin, 2, { ...setup, name: 'January League' })).status, 200);
  const newSession = await redeem(replacementLink);
  const joined = await read(newSession);
  assertJordanView(joined);
  assert.deepEqual(joined.state.draft.order, draftOrder);

  assert.equal((await command(admin, 3, { type: 'draft.start' })).status, 200);
  assert.equal((await command(admin, 4, { ...setup, draftOrder: order })).status, 400);
  const first = { type: 'draft.pick', teamId: 'jordan-1', playerId: 'player-2', expectedPickIndex: 0 };
  assert.equal((await command(newSession, 4, first)).status, 200);
  const finished = await command(admin, 5, { type: 'fixture.draftRemaining' });
  assert.equal(finished.status, 200);
  const picks = (await read(newSession)).state.draft.picks;
  const pair = [...draftOrder, ...draftOrder.toReversed()];
  assert.equal(joined.state.rules.benchSpots, 2);
  assert.deepEqual(picks.map(pick => pick.teamId), [...pair, ...pair, ...pair, ...pair]);
});

test('manager links are single-use, origin-bound and restricted to commissioner-issued seats', async t => {
  const { get, post, admin, invite, redeem } = await fixture(t);
  assert.equal((await get('/api/managers')).status, 401);
  const landing = await get('/api/join');
  assert.equal(landing.status, 200);
  assert.match(landing.headers.get('cache-control')!, /no-store/);
  assert.doesNotMatch(await landing.text(), /Fourth & Friends/);
  assert.equal((await post('/api/managers/invite', admin, { managerId: 'alex' })).ok, false);
  const invalid = await post('/api/join', {}, { token: randomBytes(32).toString('base64url') });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.headers.has('set-cookie'), false);
  const token = await invite();
  const blocked = await post('/api/join', { Origin: 'https://untrusted.example' }, { token });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.has('set-cookie'), false);
  const manager = await redeem(token);
  assert.equal((await get('/', manager)).status, 200);
  const repeated = await post('/api/join', {}, { token });
  assert.equal(repeated.ok, false);
  assert.equal(repeated.headers.has('set-cookie'), false);
  assert.equal((await get('/api/managers', manager)).status, 403);
  for (const action of ['invite', 'revoke']) {
    const response = await post('/api/managers/' + action, manager, { managerId: 'sam' });
    assert.equal(response.status, 403);
  }
  const { access } = await (await get('/api/managers', admin)).json() as { access: ManagerAccess[] };
  const jordan = access.find(item => item.managerId === 'jordan');
  assert.equal(jordan?.inviteExpiresAt, null);
  assert.ok(jordan.sessionExpiresAt && jordan.sessionExpiresAt > Date.now());
  assert.deepEqual(Object.keys(jordan).sort(), ['inviteExpiresAt', 'managerId', 'sessionExpiresAt']);
});

test('private queues and command authority follow the signed-in manager even on error responses', async t => {
  const { admin, get, invite, redeem, command } = await fixture(t);
  const manager = await redeem(await invite());
  const update = (teamId: string, playerId: string) => ({ type: 'draft.queue', teamId, playerIds: [playerId] });
  assert.equal((await command(admin, 0, update('alex-1', 'player-1'))).status, 200);
  const saved = await command(manager, 1, update('jordan-1', 'player-2'));
  assert.equal(saved.status, 200);
  const result = await saved.json() as LeagueEnvelope;
  assertJordanView(result);
  assert.equal(result.state.audit.at(-1)?.actorId, 'jordan');
  for (const action of [update('alex-1', 'player-3'), { type: 'draft.start' }]) {
    const denied = await command(manager, 2, action);
    assert.equal(denied.status, 403);
    assertJordanView(await denied.json() as LeagueEnvelope);
  }
  const stale = await command(manager, 1, update('jordan-1', 'player-3'));
  assert.equal(stale.status, 409);
  assertJordanView(await stale.json() as LeagueEnvelope);
  assertJordanView(await (await get('/api/league', manager)).json() as LeagueEnvelope);
  const commissioner = await (await get('/api/league', admin)).json() as LeagueEnvelope;
  assert.equal(commissioner.state.revision, 2);
  assert.deepEqual(commissioner.state.draft.queues['alex-1'], ['player-1']);
  assert.equal(commissioner.state.draft.queues['jordan-1'], undefined);

  assert.equal((await command(admin, 2, { type: 'draft.start' })).status, 200);
  const first = { type: 'draft.pick', teamId: 'alex-1', playerId: 'player-1', expectedPickIndex: 0 };
  assert.equal((await command(manager, 3, first)).status, 403);
  assert.equal((await command(admin, 3, first)).status, 200);
  const second = { type: 'draft.pick', teamId: 'jordan-1', playerId: 'player-2', expectedPickIndex: 1 };
  assert.equal((await command(manager, 4, second)).status, 200);
  assert.equal((await command(admin, 5, { type: 'fixture.draftRemaining' })).status, 200);
  const bench = { type: 'lineup.set', teamId: 'jordan-1', lineup: {} };
  assert.equal((await command(manager, 6, { ...bench, teamId: 'alex-1' })).status, 403);
  assert.equal((await command(manager, 6, bench)).status, 200);
});

test('manager WebSocket snapshots are private and revocation closes access to the league', async t => {
  const { admin, get, post, invite, redeem, command, endpoint } = await fixture(t);
  const manager = await redeem(await invite());
  assert.equal((await command(manager, 0, { type: 'draft.queue', teamId: 'jordan-1', playerIds: ['player-2'] })).status, 200);
  const headers = { Origin, ...manager };
  const socket = new WebSocket(endpoint + '?since=1', { headers });
  const [data] = await once(socket, 'message', { signal: AbortSignal.timeout(4000) });
  const snapshot = JSON.parse(String(data));
  assert.equal(snapshot.type, 'snapshot');
  assertJordanView(snapshot);
  const closed = once(socket, 'close', { signal: AbortSignal.timeout(4000) });
  assert.equal((await post('/api/managers/revoke', admin, { managerId: 'jordan' })).ok, true);
  await closed;
  assert.equal((await get('/api/league', manager)).status, 401);
  const write = await command(manager, 1, { type: 'draft.queue', teamId: 'jordan-1', playerIds: [] });
  assert.equal(write.status, 401);
  assert.equal(Object.hasOwn(await write.json() as object, 'state'), false);
  const reconnect = new WebSocket(endpoint, { headers });
  const [request, response] = await once(reconnect, 'unexpected-response', { signal: AbortSignal.timeout(4000) });
  response.resume();
  request.destroy();
  assert.equal(response.statusCode, 401);
});

test('joining never switches an active browser and signing out preserves the next invitation', async t => {
  const { admin, get, post, invite, redeem } = await fixture(t);
  const token = await invite();
  assert.equal((await post('/api/join', admin, { token })).status, 409);
  const manager = await redeem(token);
  const nextToken = await invite();
  assert.equal((await post('/api/join', manager, { token: nextToken })).status, 409);
  const signedOut = await post('/api/sign-out', manager, {});
  assert.equal(signedOut.status, 200);
  assert.match(signedOut.headers.get('set-cookie')!, /Max-Age=0/);
  assert.equal((await get('/api/league', manager)).status, 401);
  assert.equal((await get('/api/league', await redeem(nextToken))).status, 200);
});
