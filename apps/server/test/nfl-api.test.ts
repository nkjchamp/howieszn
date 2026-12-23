import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { WebSocket } from 'ws';
import { computeMatchup, scorePlayer, type Game, type NflField, type Player, type Position } from '@howieszn/domain';
import { createServer } from '../src/server.ts';
import { fallbackField } from '../src/nfl-field.ts';
import type { NflSource, Board } from '../src/nfl-service.ts';
import { DEFAULT_LEAGUE_ID, type LeagueEnvelope } from '../src/store.ts';

const Origin = 'https://private.example.test';
const now = Date.UTC(2027, 0, 15, 17);
const registration = { name: 'January friends', managerNames: ['Alba', 'Noor'] };
const query = (id: string) => '?league=' + id;

// A deterministic, entirely synthetic provider with room for two reserves per team.
const teams = ['KC', 'BUF', 'HOU', 'BAL', 'LAC', 'PIT', 'DEN', 'DET', 'PHI', 'LAR', 'TB', 'GB', 'MIN', 'WSH'];
const positions: Position[] = ['QB', 'WR', 'RB', 'TE', 'WR', 'RB', 'TE', 'WR', 'K', 'DEF'];
const players: Player[] = teams.flatMap((nflTeam, index) => positions.map((position, i) => {
  const rank = positions.length * index + i + 1;
  const id = position === 'DEF' ? 'def-' + nflTeam : 'espn-' + rank;
  return { name: 'Test player ' + rank, rank, position, nflTeam, id, fixture: false };
}));
const field: NflField = {
  season: 2026, source: 'API test', asOf: now, projected: false, players,
  teams: teams.map((code, index) => ({ code, name: code, seed: index % 7 + 1, conference: index < 7 ? 'AFC' : 'NFC' })),
};
const qb = players.find(p => p.nflTeam === 'BUF' && p.position === 'QB')!;
const game: Game = {
  id: 'wild-card', nflTeams: ['BUF', 'DEN'], round: 1, startsAt: now, status: 'live', winner: null,
  sourceRevision: 1,
};
const fact = {
  gameId: game.id, playerId: qb.id, sourceRevision: 1, stats: { passingYards: 250, passingTouchdowns: 2 },
  winBonusEligible: true,
};
const week = { week: 18, games: [{ ...game, id: 'regular' }], stats: [{ ...fact, gameId: 'regular' }] };

function cookie(response: Response) {
  const value = response.headers.get('set-cookie');
  assert.ok(value);
  assert.match(value, /; HttpOnly\b/);
  assert.match(value, /; Secure\b/);
  return value.split(';')[0];
}

async function fixture(t: TestContext, clock = () => now, initialField = field, fetchLiveWeek?: NflSource['fetchLiveWeek']) {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-nfl-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const staticDir = join(dir, 'web');
  await mkdir(staticDir);
  await writeFile(join(staticDir, 'index.html'), '<title>Protected app</title>');
  const username = 'preview', password = randomBytes(32).toString('base64url');
  async function start(nextField: NflField = initialField) {
    let release!: (board: Board) => void;
    const nextScores = new Promise<Board>(resolve => { release = resolve; });
    const nfl: NflSource = {
      fallbackField: () => initialField,
      fetchLiveWeek,
      fetchField: async () => nextField,
      fetchWeek: async () => week,
      fetchScores: () => nextScores,
    };
    const app = createServer({
      dbPath: join(dir, 'leagues.sqlite'), host: '127.0.0.1', port: 0, now: clock,
      preview: { username, password, staticDir, allowedOrigins: [Origin] }, nfl,
    });
    t.after(() => app.close());
    const { port } = await app.listen();
    const base = 'http://127.0.0.1:' + port;
    const signIn = async (action = '/sign-in', destination = '/') => {
      const result = await fetch(base + action, {
        method: 'POST', headers: { Origin }, redirect: 'manual', body: new URLSearchParams({ username, password }),
      });
      assert.equal(result.status, 303);
      assert.equal(result.headers.get('location'), destination);
      return cookie(result);
    };
    const get = (path: string, Cookie = '') => fetch(base + path, { headers: { Origin, Cookie } });
    const post = (path: string, Cookie: string, body: unknown, origin = Origin) => fetch(base + path, {
      method: 'POST', headers: { Origin: origin, Cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const command = (id: string, auth: string, expectedRevision: number, command: unknown) =>
      post('/api/commands' + query(id), auth, { commandId: randomUUID(), expectedRevision, command });
    async function read(auth: string, id?: string) {
      const response = await get('/api/league' + (id ? query(id) : ''), auth);
      assert.equal(response.status, 200);
      return await response.json() as LeagueEnvelope & { feed?: { lastSuccess: number; unavailable: boolean } };
    }
    async function create(auth: string, name = registration.name, rehearsal = false) {
      const response = await post('/api/leagues', auth, { ...registration, name, ...(rehearsal && { rehearsal }) });
      assert.equal(response.status, 201);
      const { id } = await response.json() as { id: string };
      assert.match(id, /^[a-f0-9-]{36}$/);
      return id;
    }
    async function invite(auth: string, id: string) {
      const response = await post('/api/managers/invite' + query(id), auth, { managerId: 'jordan' });
      assert.equal(response.status, 200);
      return (await response.json() as { token: string }).token;
    }
    const redeem = (id: string, token: string, auth = '') => post('/api/join' + query(id), auth, { token });
    const socket = (id: string, Cookie: string, revision: number, watch = false) =>
      new WebSocket('ws://127.0.0.1:' + port + '/events' + query(id) + '&since=' + revision + (watch ? '&draftReady=1' : ''), { headers: { Origin, Cookie } });
    async function connect(id: string, auth: string, revision: number, watch = false) {
      const ws = socket(id, auth, revision, watch);
      const snapshot = await nextFrame(ws);
      assert.equal(snapshot.type, 'snapshot');
      assert.equal(snapshot.state.id, id);
      assert.equal(snapshot.state.revision, revision);
      return { ws, snapshot };
    }
    return { start, close: () => app.close(), release, signIn, get, post, command, read, create, invite, redeem, socket, connect };
  }
  return start();
}

const timeout = () => ({ signal: AbortSignal.timeout(5000) });
async function nextFrame(ws: WebSocket) {
  const [data] = await once(ws, 'message', timeout());
  return JSON.parse(String(data));
}

test('a bracket link keeps the NFL league through sign-in and opens for a joined manager', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const id = await f.create(admin);
  const path = '/matchups' + query(id);
  const page = await (await f.get(path)).text();
  assert.ok(page.includes('action="/sign-in?next=matchups&amp;league=' + id + '"'));
  assert.ok(!page.includes(registration.name) && !page.includes('Protected app'));
  const signedIn = await f.signIn('/sign-in?next=matchups&league=' + id, path);
  const manager = cookie(await f.redeem(id, await f.invite(admin, id)));
  for (const auth of [signedIn, manager]) {
    assert.match(await (await f.get(path, auth)).text(), /Protected app/);
    assert.equal((await f.read(auth, id)).state.id, id);
  }
  const other = await f.create(admin, 'Another league');
  assert.equal((await f.get('/matchups' + query(other), manager)).status, 403);
});

test('all 15 games and four round links preserve league and manager boundaries through sign-in', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const id = await f.create(admin);
  const other = await f.create(admin, 'A separate league');
  const manager = cookie(await f.redeem(id, await f.invite(admin, id)));
  for (let round = 1; round <= 4; round++) {
    const paths = ['matchups/scores/' + round];
    for (let number = 1; number <= 16 / 2 ** round; number++) paths.push('matchups/' + round + '/' + number);
    for (const slug of paths) {
      const path = '/' + slug + query(id);
      const form = await (await f.get(path)).text();
      assert.ok(form.includes('action="/sign-in?next=' + slug + '&amp;league=' + id + '"'));
      assert.ok(!form.includes(registration.name) && !form.includes('Protected app'));
      assert.match(form, /browser you joined with/);
      assert.match(await (await f.get(path, manager)).text(), /Protected app/);
      assert.equal((await f.get('/' + slug + query(other), manager)).status, 403);
      if (round === 4) await f.signIn('/sign-in?next=' + slug + '&league=' + id, path);
    }
  }
  for (const slug of ['matchups/2/5', 'matchups/4/2', 'matchups/scores/5', 'matchups/1/0', 'matchups/1/01']) {
    const denied = await f.post('/sign-in?next=' + slug + '&league=' + id, '', {});
    assert.ok(denied.status >= 400);
    assert.equal(denied.headers.has('location'), false);
    assert.equal(denied.headers.has('set-cookie'), false);
  }
});

test('NFL creation is commissioner-only and public requests cannot supply players, override scores or replay games', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const original = await f.read(admin);
  assert.equal((await f.get('/api/leagues')).status, 401);
  assert.equal((await f.post('/api/leagues', '', registration)).status, 401);
  assert.equal((await f.post('/api/leagues', admin, registration, 'https://untrusted.example')).status, 403);
  for (const change of [
    { id: DEFAULT_LEAGUE_ID }, { fixture: true }, { field }, { players }, { games: [game] }, { stats: [fact] },
    { managers: [{ commissioner: true }] }, { rules: original.state.rules }, { actorId: 'alex' },
    { rehearsal: 'true' }, { rehearsal: 1 }, { rehearsal: null }, { rehearsal: true, games: [game] },
    { managerNames: ['A', 'a '] }, { managerNames: ['A', 'B', 'C'] }, { managerNames: ['A', ''] },
  ]) {
    assert.equal((await f.post('/api/leagues', admin, { ...registration, ...change })).status, 400);
  }
  const id = await f.create(admin);
  const directory = await (await f.get('/api/leagues', admin)).json() as {
    leagues: { id: string }[]; playerCount: number; field: NflField;
  };
  assert.deepEqual(directory.leagues.map(row => row.id), [id, DEFAULT_LEAGUE_ID]);
  assert.equal(directory.playerCount, players.length);
  assert.equal(directory.field.players, undefined);
  assert.equal(directory.field.season, 2026);
  const { state, capabilities } = await f.read(admin, id);
  assert.equal(state.fixture, false);
  assert.equal(capabilities.liveProvider, true);
  assert.equal(state.draft.clock?.seconds, 90);
  assert.equal(state.rules.benchSpots, 2);
  assert.deepEqual(state.managers.map(m => m.name), registration.managerNames);
  assert.deepEqual(state.players, players);
  const regular = await (await f.get('/api/nfl/week' + query(id), admin)).json() as Board;
  assert.deepEqual(regular.stats, week.stats);
  assert.deepEqual(state.games, []);
  assert.deepEqual(state.stats, []);
  for (const command of [
    { type: 'draft.expire' }, { type: 'fixture.draftRemaining' }, { type: 'fixture.playRound' },
    { type: 'rehearsal.draft', through: 'end' }, { type: 'rehearsal.play', stage: 'halftime' }, { type: 'rehearsal.settle' },
    { type: 'rehearsal.ready', ready: true },
    { type: 'feed.game', game }, { type: 'feed.stats', fact }, { type: 'nfl.sync', games: [game], stats: [fact] },
    { type: 'league.configure', managerCount: 4, name: 'Changed', seconds: 0, rules: state.rules },
  ]) {
    const response = await f.command(id, admin, 0, command);
    assert.equal(response.status, 400);
    assert.deepEqual((await response.json() as LeagueEnvelope).state, state);
  }
  assert.deepEqual((await f.read(admin)).state, original.state);
  const health = await (await f.get('/healthz?nfl=1')).text();
  assert.deepEqual(JSON.parse(health).nfl.field.fppg, { seasonTotals: 0, gameLogs: 0, datedLogs: 0, winResults: 0 });
  for (const secret of [registration.name, ...registration.managerNames, id, qb.name]) assert.ok(!health.includes(secret));
});

test('rehearsal invites, manager readiness and commissioner controls stay isolated from real games', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const name = 'Saturday rehearsal';
  const id = await f.create(admin, name, true);
  const suffix = query(id);
  const rehearsal = await f.read(admin, id);
  assert.equal(rehearsal.state.rehearsal, true);
  assert.equal(rehearsal.state.fixture, false);
  assert.equal(rehearsal.capabilities.liveProvider, false);
  assert.equal(rehearsal.feed, undefined);
  assert.equal((await f.get('/api/nfl/week' + suffix, admin)).status, 404);
  const health = await (await f.get('/api/health' + suffix, admin)).json() as { mode: string; liveProvider: boolean };
  assert.equal(health.mode, 'rehearsal');
  assert.equal(health.liveProvider, false);
  const { token } = await (await f.post('/api/managers/group' + suffix, admin, {})).json() as { token: string };
  const preview = await f.post('/api/join/preview' + suffix, '', { token });
  assert.deepEqual(await preview.json(), { name, managerCount: 2, openCount: 1, rehearsal: true });
  const join = (name: string) => f.post('/api/join' + suffix, '', { token, name });
  const manager = cookie(await join('Zoe'));
  assert.equal((await join('Extra')).status, 409);
  const { snapshot, ws } = await f.connect(id, manager, 1);
  assert.equal(snapshot.state.rehearsal, true);
  assert.equal(snapshot.capabilities.liveProvider, false);
  assert.equal(snapshot.feed, undefined);
  const update = nextFrame(ws);
  assert.equal((await f.command(id, admin, 1, { type: 'draft.start' })).status, 200);
  assert.deepEqual(await update, { type: 'changed', revision: 2 });
  ws.close();
  for (const command of [
    { type: 'rehearsal.draft', through: 'next' }, { type: 'rehearsal.draft' },
    { type: 'rehearsal.play', stage: 'live' }, { type: 'rehearsal.play', stage: 'halftime', games: [game] },
    { type: 'rehearsal.ready', ready: 'yes' }, { type: 'rehearsal.ready', ready: true, managerId: 'alex' },
    { type: 'rehearsal.settle', winnerTeamId: 'alex-1' },
  ]) {
    const response = await f.command(id, admin, 2, command);
    assert.equal(response.status, 400);
    assert.equal((await response.json() as { error: { code: string } }).error.code, 'INVALID_REQUEST');
  }
  const draft = { type: 'rehearsal.draft', through: 'end' };
  assert.equal((await f.command(id, manager, 2, draft)).status, 403);
  assert.equal((await f.command(id, admin, 2, draft)).status, 200);
  const ready = { type: 'rehearsal.ready', ready: true };
  assert.equal((await f.command(id, manager, 3, ready)).status, 200);
  assert.deepEqual((await f.read(admin, id)).state.rehearsalReady, ['jordan']);
  const play = { type: 'rehearsal.play', stage: 'halftime' };
  assert.equal((await f.command(id, manager, 4, play)).status, 403);
  const send = () => f.post('/api/commands' + suffix, admin, { commandId: 'kickoff', expectedRevision: 4, command: play });
  assert.equal((await send()).status, 200);
  assert.equal((await (await send()).json() as { duplicate: boolean }).duplicate, true);
  const half = (await f.read(manager)).state;
  assert.equal(half.games.length, 6);
  assert.ok(half.stats.length > 0);
  assert.equal((await f.command(id, manager, 5, { ...ready, ready: false })).status, 400);
  assert.equal((await f.command(id, admin, 5, { ...play, stage: 'final' })).status, 200);
  assert.equal((await f.command(id, manager, 6, { type: 'rehearsal.settle' })).status, 403);
  assert.equal((await f.command(id, admin, 6, { type: 'rehearsal.settle' })).status, 200);
  assert.equal((await f.read(manager)).state.revision, 7);
  assert.equal((await f.read(admin)).state.revision, 0);
});

test('restored rehearsal lobbies ignore roster updates, live kickoffs and real draft deadlines', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const id = await f.create(admin, 'Rehearsal', true);
  const live = await f.create(admin);
  const manager = cookie(await f.redeem(id, await f.invite(admin, id)));
  const frozen = (await f.read(manager)).state;
  await f.close();

  const next = structuredClone(field);
  next.asOf++;
  next.players[0].name = 'New player';
  const restored = await f.start(next);
  const liveState = (await restored.read(admin, live)).state;
  assert.equal(liveState.players[0].name, 'New player');
  const { ws } = await restored.connect(live, admin, liveState.revision);
  const update = nextFrame(ws);
  restored.release({ games: [game], stats: [fact] });
  await update;
  ws.close();
  assert.deepEqual((await restored.read(admin, live)).state.games, [game]);
  const isolated = await restored.read(manager);
  assert.deepEqual(isolated.state, frozen);
  assert.equal(isolated.feed, undefined);
  assert.equal((await restored.command(live, admin, liveState.revision + 1, { type: 'draft.start' })).status, 409);
  assert.equal((await restored.post('/api/leagues', admin, { ...registration, rehearsal: false })).status, 409);
  const afterKickoff = await restored.create(admin, 'Later rehearsal', true);
  assert.equal((await restored.read(admin, afterKickoff)).state.games.length, 0);
  const setup = { type: 'league.configure', managerCount: 2, seconds: 0, name: frozen.name,
    rules: { ...frozen.rules, draftDestination: 'pool' } };
  assert.equal((await restored.command(id, admin, 0, setup)).status, 200);
  assert.equal((await restored.command(id, admin, 1, { type: 'draft.start' })).status, 200);
  assert.equal((await restored.command(id, admin, 2, { type: 'rehearsal.draft', through: 'round' })).status, 200);
  assert.equal((await restored.read(manager)).state.draft.picks.length, 2);
  assert.equal((await restored.command(id, admin, 3, { type: 'rehearsal.draft', through: 'end' })).status, 200);
  const drafted = (await restored.read(manager)).state;
  const rosters = Object.fromEntries(drafted.teams.filter(t => t.managerId === 'jordan').map(t => [t.id, t.playerIds]));
  assert.equal((await restored.command(id, manager, 4, { type: 'draft.assign', rosters })).status, 200);
  assert.deepEqual((await restored.read(manager)).state.games, []);
});

test('one-time invitations and manager credentials cannot cross leagues or replace a different active session', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const a = await f.create(admin, 'League A'), b = await f.create(admin, 'League B');
  const token = await f.invite(admin, a);
  const page = await f.get('/api/join' + query(a));
  assert.equal(page.status, 200);
  assert.doesNotMatch(await page.text(), /League A|Noor/);
  assert.equal((await f.redeem(b, token)).status, 400);
  assert.equal((await f.redeem(a, token, admin)).status, 409);
  const accepted = await f.redeem(a, token);
  assert.equal(accepted.status, 200);
  assert.match(accepted.headers.get('set-cookie')!, /Max-Age=7776000\b/);
  const friend = cookie(accepted);
  assert.equal((await f.redeem(a, token)).status, 400);
  const second = await f.invite(admin, b);
  const blocked = await f.redeem(b, second, friend);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.headers.has('set-cookie'), false);
  assert.equal((await f.redeem(b, second)).status, 200);
  const own = await f.read(friend);
  assert.equal(own.state.id, a);
  assert.equal(own.viewerId, 'jordan');
  assert.equal((await f.get('/api/leagues', friend)).status, 403);
  assert.equal((await f.post('/api/leagues', friend, registration)).status, 403);
  assert.equal((await f.get('/api/managers' + query(a), friend)).status, 403);
  assert.equal((await f.post('/api/managers/invite' + query(a), friend, { managerId: 'jordan' })).status, 403);
  for (const other of [b, DEFAULT_LEAGUE_ID]) {
    for (const path of ['/api/league', '/api/events', '/api/managers', '/api/nfl/week']) {
      assert.equal((await f.get(path + query(other), friend)).status, 403);
    }
    const write = await f.command(other, friend, 0, { type: 'draft.queue', teamId: 'jordan-1', playerIds: [qb.id] });
    assert.equal(write.status, 403);
    assert.equal(Object.hasOwn(await write.json() as object, 'state'), false);
    const ws = f.socket(other, friend, 0);
    const [request, response] = await once(ws, 'unexpected-response', timeout());
    response.resume();
    request.destroy();
    assert.ok([400, 403].includes(response.statusCode));
    assert.equal((await f.read(admin, other)).state.revision, 0);
  }
});

test('draft permissions, custom order and private changes survive restart without leaking across sockets', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const a = await f.create(admin, 'League A'), b = await f.create(admin, 'League B');
  const friendA = cookie(await f.redeem(a, await f.invite(admin, a)));
  const friendB = cookie(await f.redeem(b, await f.invite(admin, b)));
  const state = (await f.read(admin, a)).state;
  const order = state.draft.order;
  const setup = {
    type: 'league.configure', name: state.name, managerCount: 2, rules: state.rules,
    seconds: 60, draftOrder: [order[1], order[0], ...order.slice(2)],
  };
  assert.equal((await f.command(a, friendA, 0, setup)).status, 403);
  assert.equal((await f.command(a, admin, 0, { ...setup, draftOrder: [order[1], ...order.slice(1)] })).status, 400);
  assert.equal((await f.command(a, admin, 0, setup)).status, 200);
  const queue = { type: 'draft.queue', teamId: 'jordan-1', playerIds: [qb.id] };
  assert.equal((await f.command(a, friendA, 1, queue)).status, 200);
  const commissioner = await f.connect(a, admin, 2);
  const manager = await f.connect(a, friendA, 2);
  const other = await f.connect(b, friendB, 0);
  const otherChanges: number[] = [];
  other.ws.on('message', raw => otherChanges.push(JSON.parse(String(raw)).revision));
  assert.equal(commissioner.snapshot.state.draft.queues['jordan-1'], undefined);
  assert.deepEqual(manager.snapshot.state.draft.queues['jordan-1'], [qb.id]);
  assert.equal(manager.snapshot.state.draft.queues['alex-1'], undefined);
  assert.equal(manager.snapshot.viewerId, 'jordan');
  const start = { type: 'draft.start' };
  assert.equal((await f.command(a, friendA, 2, start)).status, 403);
  const started = nextFrame(manager.ws);
  assert.equal((await f.command(a, admin, 2, start)).status, 200);
  assert.deepEqual(await started, { type: 'changed', revision: 3 });
  const pick = { type: 'draft.pick', teamId: 'jordan-1', playerId: qb.id, expectedPickIndex: 0 };
  assert.equal((await f.command(a, admin, 3, pick)).status, 403);
  const picked = nextFrame(commissioner.ws);
  assert.equal((await f.command(a, friendA, 3, pick)).status, 200);
  assert.deepEqual(await picked, { type: 'changed', revision: 4 });
  assert.equal((await f.command(a, friendA, 3, pick)).status, 409);
  const ownChange = nextFrame(other.ws);
  assert.equal((await f.command(b, friendB, 0, queue)).status, 200);
  await ownChange;
  assert.deepEqual(otherChanges, [1]);
  assert.equal((await f.read(admin)).state.revision, 0);

  await f.close();
  const restarted = await f.start();
  const { state: resumed } = await restarted.read(friendA);
  assert.deepEqual(resumed.draft.order, setup.draftOrder);
  assert.equal(resumed.draft.clock?.deadlineAt, now + 60_000);
  assert.equal(resumed.draft.picks[0].playerId, qb.id);
  assert.equal((await restarted.read(friendB)).state.draft.status, 'lobby');
  const first = await restarted.connect(a, friendA, 4);
  const second = await restarted.connect(b, friendB, 1);
  const ended = once(first.ws, 'close', timeout());
  assert.equal((await restarted.post('/api/managers/revoke' + query(a), admin, { managerId: 'jordan' })).status, 200);
  assert.equal((await ended)[0], 4001);
  assert.equal((await restarted.get('/api/league', friendA)).status, 401);
  assert.equal((await restarted.command(a, friendA, 4, queue)).status, 401);
  assert.equal((await restarted.read(friendB)).state.id, b);
  const signOut = await Promise.all([restarted.connect(a, admin, 4), restarted.connect(b, admin, 1)]);
  const closed = signOut.map(item => once(item.ws, 'close', timeout()));
  assert.equal((await restarted.post('/api/sign-out' + query(a), admin, {})).status, 200);
  assert.deepEqual((await Promise.all(closed)).map(args => args[0]), [4001, 4001]);
  assert.equal((await restarted.get('/api/league' + query(b), admin)).status, 401);
  const unaffected = nextFrame(second.ws);
  assert.equal((await restarted.command(b, friendB, 1, { ...queue, playerIds: [] })).status, 200);
  assert.deepEqual(await unaffected, { type: 'changed', revision: 2 });
});

for (const draftStyle of ['snake', 'linear'] as const) {
  test('four-manager ' + draftStyle + ' draft enforces the round-two opener after server restart', async t => {
    const f = await fixture(t);
    const admin = await f.signIn();
    const created = await f.post('/api/leagues', admin, { ...registration, managerNames: ['Alba', 'Noor', 'Jai', 'Paz'] });
    assert.equal(created.status, 201);
    const { id } = await created.json() as { id: string };
    const manager = cookie(await f.redeem(id, await f.invite(admin, id)));
    const { state } = await f.read(admin, id);
    // Deliberately group each manager's teams together in the saved order.
    // First appearance sets manager rank. Each manager gets one pick per round.
    const rank = draftStyle === 'snake' ? ['sam', 'alex', 'casey', 'jordan'] : ['jordan', 'sam', 'alex', 'casey'];
    const draftOrder = rank.flatMap(owner => state.teams.filter(t => t.managerId === owner).map(t => t.id));
    const mode = draftStyle === 'snake' ? { benchAllocation: 'manager' } : { draftDestination: 'pool' };
    const rules = { ...state.rules, ...mode, draftStyle };
    const setup = { type: 'league.configure', name: state.name, managerCount: 4, seconds: 0, rules, draftOrder };
    assert.equal((await f.command(id, admin, 0, setup)).status, 200);
    assert.equal((await f.command(id, manager, 1, { type: 'rules.update', rules })).status, 403);
    assert.equal((await f.command(id, admin, 1, { type: 'draft.start' })).status, 200);
    for (let i = 0; i < 4; i++) {
      assert.equal((await f.command(id, admin, 2 + i, { type: 'draft.autopick' })).status, 200);
    }
    await f.close();
    const restarted = await f.start();
    const { state: resumed } = await restarted.read(manager);
    assert.equal(resumed.rules.draftStyle, draftStyle);
    assert.deepEqual(resumed.draft.order, draftOrder);
    assert.deepEqual(resumed.draft.picks.map(p => [p.round, p.teamId]), rank.map(owner => [1, owner + '-1']));
    const pick = { type: 'draft.pick', teamId: 'jordan-2', playerId: qb.id, expectedPickIndex: 4 };
    assert.equal((await restarted.command(id, admin, 6, pick)).status, 403);
    assert.equal((await restarted.command(id, manager, 6, { ...pick, teamId: 'jordan-1' })).status, 400);
    assert.equal((await restarted.command(id, manager, 6, pick)).status, 200);
    const { state: updated } = await restarted.read(admin, id);
    assert.equal(updated.draft.picks[4].round, 2);
    assert.equal(updated.draft.picks[4].teamId, 'jordan-2');
    assert.equal(updated.draft.picks[4].playerId, qb.id);
  });
}

test('draft check-ins are explicit, room-local, transient and independent of league revisions', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const id = await f.create(admin);
  const otherLeague = await f.create(admin, 'Another league');
  const friend = cookie(await f.redeem(id, await f.invite(admin, id)));
  const observer = await f.connect(otherLeague, admin, 0, true);
  const legacy = await f.connect(id, admin, 0);
  const ignored: unknown[] = [];
  for (const { ws } of [observer, legacy]) ws.on('message', raw => ignored.push(JSON.parse(String(raw))));
  assert.equal(legacy.snapshot.draftReady, undefined);
  const host = await f.connect(id, admin, 0, true);
  const guest = await f.connect(id, friend, 0, true);
  assert.deepEqual(guest.snapshot.draftReady, []);
  assert.deepEqual(host.snapshot.draftReady, []);
  const checkIn = (ws: WebSocket, ready: boolean) => ws.send(JSON.stringify({ type: 'draft.ready', ready }));
  const ready = (draftReady: string[]) => ({ type: 'draft.ready', draftReady });
  async function change(sender: WebSocket, mark: boolean, expected: string[]) {
    const notifications = Promise.all([nextFrame(host.ws), nextFrame(guest.ws)]);
    checkIn(sender, mark);
    assert.deepEqual(await notifications, [ready(expected), ready(expected)]);
  }
  await change(guest.ws, true, ['jordan']);
  await change(host.ws, true, ['alex', 'jordan']);
  const tab = await f.connect(id, friend, 0, true);
  assert.deepEqual(tab.snapshot.draftReady, ['alex', 'jordan']);
  await change(tab.ws, false, ['alex']); // Explicitly undo from a second tab.
  await change(guest.ws, true, ['alex', 'jordan']);
  const departure = nextFrame(host.ws);
  guest.ws.close();
  assert.deepEqual(await departure, ready(['alex']));
  const reconnected = await f.connect(id, friend, 0, true);
  assert.deepEqual(reconnected.snapshot.draftReady, ['alex']);
  assert.deepEqual(ignored, []);
  assert.deepEqual((await f.read(admin, id)).state.audit, []);
  assert.equal((await f.read(friend)).state.revision, 0);
  const events = await (await f.get('/api/events' + query(id), admin)).json() as { events: unknown[] };
  assert.deepEqual(events.events, []);
  const marked = nextFrame(host.ws);
  checkIn(reconnected.ws, true);
  assert.deepEqual(await marked, ready(['alex', 'jordan']));
  const revoked = nextFrame(host.ws);
  const ended = once(reconnected.ws, 'close', timeout());
  assert.equal((await f.post('/api/managers/revoke' + query(id), admin, { managerId: 'jordan' })).status, 200);
  assert.deepEqual(await revoked, ready(['alex']));
  assert.equal((await ended)[0], 4001);
  // Readiness is advisory. The draft can start and its command is the first revision.
  assert.equal((await f.command(id, admin, 0, { type: 'draft.start' })).status, 200);
  const running = await f.connect(id, admin, 1, true);
  assert.equal(running.snapshot.draftReady, undefined);
});

test('the commissioner can start ahead of schedule once every live manager checks in, and retry safely', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const id = await f.create(admin);
  const friend = cookie(await f.redeem(id, await f.invite(admin, id)));
  const { rules } = (await f.read(admin, id)).state;
  const draftAt = now + 60 * 60_000;
  assert.equal((await f.command(id, admin, 0, { type: 'rules.update', rules: { ...rules, draftAt } })).status, 200);
  const host = await f.connect(id, admin, 1, true);
  const guest = await f.connect(id, friend, 1, true);
  const command = { type: 'draft.start', requireReady: true };
  const request = { command, commandId: randomUUID(), expectedRevision: 1 };
  const start = () => f.post('/api/commands' + query(id), admin, request);
  async function mark(ws: WebSocket, ready: boolean, managers: string[]) {
    const message = nextFrame(host.ws);
    ws.send(JSON.stringify({ type: 'draft.ready', ready }));
    assert.deepEqual(await message, { type: 'draft.ready', draftReady: managers });
  }
  async function notReady() {
    const blocked = await start();
    assert.equal(blocked.status, 409);
    assert.equal((await blocked.json() as { error: { code: string } }).error.code, 'DRAFT_NOT_READY');
    assert.equal((await f.read(friend)).state.revision, 1);
  }
  for (const extra of [{ requireReady: false }, { requireReady: 1 }, { draftReady: ['alex', 'jordan'] }]) {
    assert.equal((await f.command(id, admin, 1, { ...command, ...extra })).status, 400);
  }
  await mark(guest.ws, true, ['jordan']);
  await notReady(); // The commissioner counts, too.
  await mark(host.ws, true, ['alex', 'jordan']);
  assert.equal((await f.command(id, friend, 1, command)).status, 403);
  assert.equal((await f.read(friend)).state.phase, 'setup');
  await mark(guest.ws, false, ['alex']);
  await notReady();
  await mark(guest.ws, true, ['alex', 'jordan']);
  const departure = nextFrame(host.ws);
  guest.ws.close();
  assert.deepEqual(await departure, { type: 'draft.ready', draftReady: ['alex'] });
  await notReady();
  const returned = await f.connect(id, friend, 1, true);
  await mark(returned.ws, true, ['alex', 'jordan']);
  const started = nextFrame(host.ws);
  assert.equal((await start()).status, 200);
  assert.deepEqual(await started, { type: 'changed', revision: 2 });
  const { state } = await f.read(friend);
  assert.equal(state.phase, 'draft');
  assert.equal(state.rules.draftAt, draftAt);
  assert.equal(state.draft.clock?.deadlineAt, now + 90_000);
  // The lobby's check-ins are gone. The original receipt still wins on replay.
  const retry = await start();
  assert.equal(retry.status, 200);
  assert.equal((await retry.json() as { duplicate: boolean }).duplicate, true);
  assert.equal((await f.read(friend)).state.revision, 2);
});

test('a connection that stops answering heartbeats cannot leave a stale check-in', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = await fixture(t);
  const admin = await f.signIn();
  const id = await f.create(admin);
  const host = await f.connect(id, admin, 0, true);
  const marked = nextFrame(host.ws);
  host.ws.send(JSON.stringify({ type: 'draft.ready', ready: true }));
  assert.deepEqual(await marked, { type: 'draft.ready', draftReady: ['alex'] });
  const dropped = once(host.ws, 'close', timeout());
  // Hold the peer's event loop through the ping and its response deadline.
  t.mock.timers.tick(60_000);
  await dropped;
  const after = await f.connect(id, admin, 0, true);
  assert.deepEqual(after.snapshot.draftReady, []);
});

test('invalid or excessive lobby messages cannot spoof a check-in or change a league', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const id = await f.create(admin);
  const observer = await f.connect(id, admin, 0, true);
  const received: unknown[] = [];
  observer.ws.on('message', raw => received.push(JSON.parse(String(raw))));
  const mark = JSON.stringify({ type: 'draft.ready', ready: true });
  for (const input of [
    ['invalid'], [Buffer.from(mark)], [mark + ' '.repeat(128)], [JSON.stringify({ type: 'draft.ready', ready: 'yes' })],
    [JSON.stringify({ type: 'draft.ready', ready: true, managerId: 'jordan' })],
    Array<string>(13).fill(JSON.stringify({ type: 'draft.ready', ready: false })),
  ]) {
    const { ws } = await f.connect(id, admin, 0, true);
    const close = once(ws, 'close', timeout());
    for (const data of input) ws.send(data);
    assert.equal((await close)[0], 1008);
  }
  assert.deepEqual(received, []);
  assert.equal((await f.read(admin, id)).state.revision, 0);
});

test('a paused NFL draft survives restart and restores private queues after a commissioner undo', async t => {
  let time = now;
  const f = await fixture(t, () => time);
  const admin = await f.signIn();
  const id = await f.create(admin);
  const friend = cookie(await f.redeem(id, await f.invite(admin, id)));
  const { rules, name } = (await f.read(admin, id)).state;
  const schedule = (draftAt: unknown) => ({
    type: 'league.configure', managerCount: 2, name, seconds: 60, rules: { ...rules, draftAt },
  });
  const draftAt = time + 10_000;
  for (const bad of [String(draftAt), 1.5, false, 0, now, Number.MAX_SAFE_INTEGER]) {
    assert.equal((await f.command(id, admin, 0, schedule(bad))).status, 400);
  }
  assert.equal((await f.command(id, friend, 0, schedule(draftAt))).status, 403);
  assert.equal((await f.command(id, admin, 0, schedule(draftAt))).status, 200);
  assert.equal((await f.read(friend)).state.rules.draftAt, draftAt);
  time = draftAt + 1;
  assert.equal((await f.read(friend)).state.phase, 'setup');
  const queue = { type: 'draft.queue', teamId: 'jordan-1', playerIds: [players[1].id, qb.id] };
  assert.equal((await f.command(id, friend, 1, queue)).status, 200);
  assert.equal((await f.command(id, admin, 2, { type: 'draft.start' })).status, 200);
  const pick = { type: 'draft.pick', expectedPickIndex: 0, playerId: qb.id, teamId: 'alex-1' };
  const result = await f.command(id, admin, 3, pick);
  assert.equal(result.status, 200);
  assert.ok(!Object.hasOwn((await result.json() as LeagueEnvelope).state.draft, 'queueRemovals'));
  time += 20_000;
  assert.equal((await f.command(id, admin, 4, { type: 'draft.pause' })).status, 200);
  await f.close();
  const restored = await f.start();
  const { ws, snapshot } = await restored.connect(id, friend, 5);
  assert.ok(!Object.hasOwn(snapshot.state.draft, 'queueRemovals'));
  assert.equal(snapshot.state.rules.draftAt, draftAt);
  assert.deepEqual(snapshot.state.draft.queues['jordan-1'], [players[1].id]);
  const command = { type: 'draft.undo', expectedPickIndex: 0, expectedPlayerId: qb.id, reason: 'Wrong selection' };
  for (const bad of [{ reason: '' }, { reason: 'x'.repeat(161) }, { expectedPickIndex: -1 }, { expectedPlayerId: 7 }, { override: true }]) {
    assert.equal((await restored.command(id, admin, 5, { ...command, ...bad })).status, 400);
  }
  assert.equal((await restored.command(id, friend, 5, command)).status, 403);
  const stale = await restored.command(id, admin, 4, command);
  assert.equal(stale.status, 409);
  assert.ok(!Object.hasOwn((await stale.json() as LeagueEnvelope).state.draft, 'queueRemovals'));
  const changed = nextFrame(ws);
  assert.equal((await restored.command(id, admin, 5, command)).status, 200);
  assert.deepEqual(await changed, { type: 'changed', revision: 6 });
  const updated = (await restored.read(friend)).state;
  assert.equal(updated.draft.status, 'paused');
  assert.equal(updated.draft.picks.length, 0);
  assert.equal(updated.draft.clock?.remainingMs, 60_000);
  assert.deepEqual(updated.draft.queues['jordan-1'], queue.playerIds);
  assert.match(updated.audit.at(-1)!.summary, /Wrong selection/);
  assert.equal((await restored.read(admin, id)).state.draft.queues['jordan-1'], undefined);
  assert.equal((await restored.command(id, admin, 6, { type: 'draft.resume' })).status, 200);
  assert.equal((await restored.read(friend)).state.draft.clock?.deadlineAt, time + 60_000);
  ws.close();
});

test('a pooled draft shares one queue and saves six starters plus the configured reserve on each team before kickoff', async t => {
  let time = now;
  const f = await fixture(t, () => time);
  const admin = await f.signIn();
  const id = await f.create(admin);
  const friend = cookie(await f.redeem(id, await f.invite(admin, id)));
  const { state } = await f.read(admin, id);
  const setup = {
    type: 'league.configure', name: state.name, managerCount: 2, seconds: 0,
    rules: { ...state.rules, draftDestination: 'pool', benchSpots: 1 },
  };
  assert.equal((await f.command(id, friend, 0, setup)).status, 403);
  // The 140-player test field supports up to two reserves per team.
  const tooMany = { ...setup, rules: { ...setup.rules, benchSpots: 3 } };
  assert.equal((await f.command(id, admin, 0, tooMany)).status, 400);
  assert.deepEqual((await f.read(admin, id)).state, state);
  assert.equal((await f.command(id, admin, 0, setup)).status, 200);
  assert.equal((await f.read(friend)).state.rules.benchSpots, 1);

  // Queue a player from the last seat and use that queue at the first owned turn.
  const queue = { type: 'draft.queue', teamId: 'jordan-8', playerIds: [qb.id] };
  assert.equal((await f.command(id, friend, 1, queue)).status, 200);
  const history = await (await f.get('/api/events' + query(id) + '&since=1', admin)).json() as { events: { summary: string }[] };
  assert.equal(history.events[0].summary, 'A private draft pool queue was updated.');
  const denied = await f.command(id, admin, 2, queue);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json() as LeagueEnvelope).state.draft.queues['jordan-1'], undefined);
  const hostView = await f.connect(id, admin, 2);
  const managerView = await f.connect(id, friend, 2);
  assert.equal(hostView.snapshot.state.draft.queues['jordan-1'], undefined);
  assert.deepEqual(managerView.snapshot.state.draft.queues['jordan-1'], [qb.id]);
  hostView.ws.close();
  managerView.ws.close();

  assert.equal((await f.command(id, admin, 2, { type: 'draft.start' })).status, 200);
  const resized = { ...setup, rules: { ...setup.rules, benchSpots: 0 } };
  assert.equal((await f.command(id, admin, 3, resized)).status, 400);
  for (let index = 0; index < 112; index++) {
    const response = await f.command(id, admin, 3 + index, { type: 'draft.autopick' });
    assert.equal(response.status, 200, 'Pick ' + (index + 1));
    if (index === 1) {
      const { state: current } = await response.json() as LeagueEnvelope;
      assert.equal(current.draft.picks[1].teamId, 'jordan-1');
      assert.equal(current.draft.picks[1].playerId, qb.id);
      assert.ok(current.teams.every(team => !team.playerIds.length));
    } else await response.arrayBuffer();
  }
  const { state: drafted } = await f.read(friend);
  assert.equal(drafted.draft.status, 'complete');
  assert.equal(drafted.draft.picks.length, 112);
  assert.ok(drafted.teams.every(team => team.playerIds.length === 7));
  const mine = drafted.teams.filter(team => team.managerId === 'jordan');
  const rosters = Object.fromEntries(mine.map(team => [team.id, team.playerIds]));
  const [a, b] = mine.map(team => team.id);
  [rosters[a], rosters[b]] = [rosters[b], rosters[a]];
  const command = { type: 'draft.assign', rosters };
  const revision = drafted.revision;
  assert.equal((await f.command(id, admin, revision, command)).status, 403);
  assert.equal((await f.command(id, friend, revision - 1, command)).status, 409);
  const wrongPlayer = { ...rosters, [a]: [drafted.teams[0].playerIds[0], ...rosters[a].slice(1)] };
  assert.equal((await f.command(id, friend, revision, { ...command, rosters: wrongPlayer })).status, 400);
  const incomplete = Object.fromEntries(Object.entries(rosters).slice(1));
  assert.equal((await f.command(id, friend, revision, { ...command, rosters: incomplete })).status, 400);
  // Uniform but too short for the saved rules. Only the league write can check it.
  const missingReserves = Object.fromEntries(mine.map(team => [team.id, team.playerIds.slice(0, 6)]));
  assert.equal((await f.command(id, friend, revision, { ...command, rosters: missingReserves })).status, 400);
  assert.deepEqual((await f.read(friend)).state, drafted);

  const save = () => f.post('/api/commands' + query(id), friend, { commandId: 'my-split', expectedRevision: revision, command });
  const response = await save();
  assert.equal(response.status, 200);
  const { state: saved } = await response.json() as LeagueEnvelope;
  assert.equal(saved.revision, revision + 1);
  assert.equal(saved.audit.at(-1)?.actorId, 'jordan');
  for (const team of saved.teams) {
    if (team.managerId === 'jordan') {
      assert.deepEqual(new Set(team.playerIds), new Set(rosters[team.id]));
      assert.equal(Object.keys(team.lineup).length, 6);
      assert.ok(Object.values(team.lineup).every(player => rosters[team.id].includes(player)));
    } else assert.deepEqual(team, drafted.teams.find(t => t.id === team.id));
  }
  assert.deepEqual(saved.draft.picks, drafted.draft.picks);

  // A missing board on Wild Card day must stop new writes but allow receipt recovery.
  time = Date.UTC(2027, 0, 16, 5);
  const pending = await f.command(id, friend, saved.revision, command);
  assert.equal(pending.status, 503);
  assert.equal((await pending.json() as { error: { code: string } }).error.code, 'SCHEDULE_PENDING');
  assert.equal((await (await save()).json() as { duplicate: boolean }).duplicate, true);
  const watching = await f.connect(id, friend, saved.revision);
  const updated = nextFrame(watching.ws);
  f.release({ games: [{ ...game, startsAt: time }], stats: [fact] });
  assert.deepEqual(await updated, { type: 'changed', revision: saved.revision + 1 });
  const late = await f.command(id, friend, saved.revision + 1, command);
  assert.equal(late.status, 409);
  assert.equal((await late.json() as { error: { code: string } }).error.code, 'SEASON_STARTED');
  assert.equal((await (await save()).json() as { duplicate: boolean }).duplicate, true);
  assert.deepEqual((await f.read(friend)).state.draft.assignments, saved.draft.assignments);
});

test('two managers draft 128 players, see reserve stats excluded from scores and retain the corrected final after restart', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const id = await f.create(admin);
  const friend = cookie(await f.redeem(id, await f.invite(admin, id)));
  const { state } = await f.read(admin, id);
  state.rules.scoring.positions.QB = { passingTouchdowns: { enabled: true, mode: 'points', value: 6 } };
  assert.equal((await f.command(id, admin, 0, { type: 'rules.update', rules: state.rules })).status, 200);
  assert.equal((await f.command(id, admin, 1, { type: 'draft.start' })).status, 200);

  // Fill the 14 QB slots first and use two receivers in the remaining superflex slots.
  const pool = (position: Position) => players.filter(p => p.position === position);
  const wr = pool('WR');
  const starters = [
    ...pool('QB'), ...wr.slice(0, 2), ...pool('RB').slice(0, 16), ...wr.slice(2, 18),
    ...pool('TE').slice(0, 16), ...pool('DEF'), ...pool('K').slice(0, 2), ...wr.slice(18, 34),
  ];
  assert.equal(starters.length, 96);
  // DEN's kicker is the first reserve on the commissioner's team. His
  // projected points must never displace a starter or enter its team total.
  const reserve = pool('K').find(p => p.nflTeam === 'DEN')!;
  const picks = [...starters, reserve, ...players.filter(p => p !== reserve && !starters.includes(p)).slice(0, 31)];
  assert.equal(picks.length, 128);
  for (const [index, player] of picks.entries()) {
    const seat = Math.floor(index / 16) % 2 ? 15 - index % 16 : index % 16;
    const result = await f.command(id, seat % 2 ? friend : admin, 2 + index, {
      type: 'draft.pick', teamId: state.draft.order[seat], playerId: player.id, expectedPickIndex: index,
    });
    assert.equal(result.status, 200, 'Pick ' + (index + 1));
    await result.arrayBuffer();
  }
  const drafted = (await f.read(friend)).state;
  assert.equal(drafted.phase, 'active');
  assert.equal(drafted.draft.picks.length, 128);
  assert.ok(drafted.teams.every(team => team.playerIds.length === 8));
  assert.ok(drafted.teams[0].playerIds.includes(reserve.id));
  assert.ok(!Object.values(drafted.teams[0].lineup).includes(reserve.id));
  assert.ok(drafted.teams.every(team => Object.keys(team.lineup).length === 6));
  assert.equal(drafted.teams[1].lineup.SFLEX, qb.id);
  assert.equal(drafted.stats.length, 0);
  const sockets = await Promise.all([f.connect(id, admin, drafted.revision), f.connect(id, friend, drafted.revision)]);
  const updates = sockets.map(item => nextFrame(item.ws));
  const reserveFact = { ...fact, playerId: reserve.id, stats: { fieldGoals: 4 } };
  f.release({ games: [game], stats: [fact, reserveFact] });
  for (const update of await Promise.all(updates)) assert.deepEqual(update, { type: 'changed', revision: drafted.revision + 1 });
  for (const auth of [admin, friend]) {
    const { state: live, feed } = await f.read(auth, id);
    assert.equal(feed?.unavailable, false);
    assert.equal(feed?.lastSuccess, now);
    assert.deepEqual(live.stats, [fact, reserveFact]);
    assert.equal(scorePlayer(live, reserve.id).total, 12);
    assert.equal(scorePlayer(live, qb.id).total, 22);
    const matchup = computeMatchup(live, live.matchups[0].id);
    assert.deepEqual(matchup.scores, [0, 22]);
    assert.equal(matchup.status, 'provisional');
  }
  assert.equal((await f.post('/api/leagues', admin, registration)).status, 409);
  assert.equal((await f.read(admin)).state.revision, 0);

  await f.close();
  const restored = await f.start();
  const manager = await restored.connect(id, friend, drafted.revision + 1);
  assert.deepEqual(manager.snapshot.state.stats, [fact, reserveFact]);
  assert.equal(manager.snapshot.state.rules.benchSpots, 2);
  const final = nextFrame(manager.ws);
  const pairings: Game['nflTeams'][] = [['BUF', 'DEN'], ['HOU', 'PIT'], ['BAL', 'LAC'], ['PHI', 'WSH'], ['LAR', 'MIN'], ['TB', 'GB']];
  const games: Game[] = pairings.map((nflTeams, index) => ({
    ...game, id: !index ? game.id : 'game-' + index, nflTeams,
    status: 'final', winner: nflTeams[0], sourceRevision: 2, completedAt: now, boxScoreComplete: true,
  }));
  const defenses = games.flatMap(g => g.nflTeams.map(team => ({
    ...fact, gameId: g.id, sourceRevision: 2, playerId: 'def-' + team, stats: {},
  })));
  restored.release({ games, stats: [...defenses, { ...reserveFact, sourceRevision: 2 }, {
    ...fact, sourceRevision: 2, stats: { passingYards: 250, passingTouchdowns: 3 },
  }] });
  assert.deepEqual(await final, { type: 'changed', revision: drafted.revision + 2 });
  const scored = (await restored.read(friend)).state;
  const result = computeMatchup(scored, scored.matchups[0].id);
  assert.deepEqual(result.scores, [0, 28]);
  assert.equal(result.status, 'ready');
  assert.equal(result.winnerTeamId, 'jordan-1');
  assert.equal(scored.audit.at(-1)?.actorId, 'system');
});

test('a manager can move their seat once with a backup code, including after sign-out and restart', async t => {
  const f = await fixture(t);
  const admin = await f.signIn();
  const id = await f.create(admin), other = await f.create(admin, 'Another league');
  const member = cookie(await f.redeem(id, await f.invite(admin, id)));
  const path = '/api/account' + query(id);
  const action = (name: string) => f.post(path, member, { action: name });
  const backup = async () => {
    const response = await action('backup');
    assert.equal(response.status, 200);
    const { code } = await response.json() as { code: string };
    assert.match(code, /^([A-F0-9]{4}-){7}[A-F0-9]{4}$/);
    return code;
  };
  assert.equal((await f.post(path, admin, { action: 'backup' })).status, 403);
  assert.equal((await f.post(path, member, { action: 'backup' }, 'https://elsewhere.example')).status, 403);
  assert.equal((await f.post(path, '', { action: 'backup' })).status, 401);
  const first = await backup(), code = await backup();
  assert.deepEqual(await (await action('status')).json(), { passkey: false, backup: true });
  const restore = { action: 'recover', code };
  assert.equal((await f.post('/api/return', admin, restore)).status, 409);
  assert.equal((await f.post('/api/return', member, restore)).status, 409);
  assert.equal((await f.post('/api/return' + query(other), '', restore)).status, 401);
  assert.equal((await f.post('/api/return', '', { action: 'recover', code: first })).status, 401);
  assert.equal((await f.post('/api/return', '', restore, 'https://elsewhere.example')).status, 403);
  const before = await f.read(member, id);
  for (const resource of ['/api/managers', '/api/league', '/api/events']) {
    const body = await (await f.get(resource + query(id), admin)).text();
    assert.ok(!body.includes(code) && !body.includes('backup_hash') && !body.includes('passkey_data'));
  }
  assert.equal((await f.post('/api/sign-out' + query(id), member, {})).status, 200);
  await f.close();
  const restarted = await f.start();
  const returns = await Promise.all([1, 2].map(() => restarted.post('/api/return', '', restore)));
  assert.deepEqual(returns.map(r => r.status).sort(), [200, 401]);
  const success = returns.find(r => r.ok)!;
  assert.equal(success.headers.has('X-Howieszn-Welcome'), false);
  const moved = cookie(success);
  assert.deepEqual(await success.json(), { leagueId: id });
  const after = await restarted.read(moved, id);
  assert.equal(after.viewerId, before.viewerId);
  assert.deepEqual(after.state, before.state);
  assert.deepEqual(await (await restarted.post(path, moved, { action: 'status' })).json(), { backup: false, passkey: false });
  assert.equal((await restarted.get('/api/league' + query(other), moved)).status, 403);
  assert.equal((await restarted.post(path, member, { action: 'backup' })).status, 401);
  const stale = await restarted.get('/draft' + query(other), member);
  assert.equal(stale.status, 200);
  assert.ok((await stale.text()).includes('action="/sign-in?next=draft&amp;league=' + other + '"'));
  assert.equal((await restarted.get('/draft' + query(other), moved)).status, 403);
});

test('passkey requests are single-use, origin-bound, time-limited and tied to the manager session', async t => {
  let time = now;
  const f = await fixture(t, () => time);
  const admin = await f.signIn();
  const id = await f.create(admin);
  const member = cookie(await f.redeem(id, await f.invite(admin, id)));
  const path = '/api/account' + query(id);
  const reg = async () => (await f.post(path, member, { action: 'register' })).json() as Promise<{
    flow: string; options: { rp: { id: string }; authenticatorSelection: { userVerification: string; residentKey: string } };
  }>;
  const { flow, options } = await reg();
  assert.equal(options.rp.id, new URL(Origin).hostname);
  assert.equal(options.authenticatorSelection.userVerification, 'required');
  assert.equal(options.authenticatorSelection.residentKey, 'required');
  const save = { action: 'save', flow, credential: {} };
  const error = async (reply: Promise<Response>) => ((await (await reply).json()) as { error: { code: string } }).error.code;
  assert.equal(await error(f.post('/api/return', '', { action: 'passkey', flow })), 'PROMPT_EXPIRED');
  assert.equal(await error(f.post(path, member, save)), 'INVALID_PASSKEY');
  assert.equal(await error(f.post(path, member, save)), 'PROMPT_EXPIRED');
  const next = await reg();
  time += 121000;
  assert.equal(await error(f.post(path, member, { ...save, flow: next.flow })), 'PROMPT_EXPIRED');
  const a = await reg();
  const moved = cookie(await f.redeem(id, await f.invite(admin, id)));
  assert.equal(await error(f.post(path, moved, { ...save, flow: a.flow })), 'PROMPT_EXPIRED');
  assert.deepEqual(await (await f.post(path, moved, { action: 'status' })).json(), { backup: false, passkey: false });
});

const firstKickoffAt = Date.UTC(2026, 11, 25, 1, 15);
const exhibition = { ...registration, name: 'Holiday games', liveWeek: 16 };
function week16Games(): Game[] {
  const clubs = 'ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WSH'.split(' ');
  return Array.from({ length: 16 }, (_, i) => ({
    id: 'week16-' + i, nflTeams: [clubs[i * 2], clubs[i * 2 + 1]], round: 1, sourceRevision: 1,
    startsAt: firstKickoffAt + i * 60_000, status: 'scheduled', winner: null,
  }));
}

test('only a verified 16-game slate opens Week 16 creation, independently of other leagues', async t => {
  const f = await fixture(t, () => firstKickoffAt - 60_000, fallbackField(),
    async () => ({ week: 16, games: week16Games().slice(1), stats: [] }));
  const admin = await f.signIn();
  const list = await (await f.get('/api/leagues', admin)).json() as { liveWeek: unknown };
  assert.deepEqual(list.liveWeek, { week: 16, available: false, closed: false, firstKickoffAt: null });
  const create = (options: object) => f.post('/api/leagues', admin, { ...exhibition, ...options });
  for (const invalid of [{ liveWeek: 15 }, { liveWeek: '16' }, { rehearsal: true }, { games: week16Games() }]) {
    assert.equal((await create(invalid)).status, 400);
  }
  const blocked = await create({});
  assert.equal(blocked.status, 503);
  assert.equal((await blocked.json() as { error: { code: string } }).error.code, 'SCHEDULE_PENDING');
  await f.create(admin);
  await f.create(admin, 'Practice', true);
});

test('Week 16 group members draft together and receive live score changes after a server restart', async t => {
  const field = fallbackField();
  const games = week16Games();
  let time = firstKickoffAt - 60_000;
  let provider = Promise.resolve<Board & { week: number }>({ week: 16, games, stats: [] });
  const f = await fixture(t, () => time, field, () => provider);
  const admin = await f.signIn();
  const playoffs = await f.create(admin);
  const practice = await f.create(admin, 'Practice', true);
  const response = await f.post('/api/leagues', admin, exhibition);
  assert.equal(response.status, 201);
  const { id } = await response.json() as { id: string };
  const suffix = query(id);
  const list = await (await f.get('/api/leagues', admin)).json() as { leagues: { id: string; liveWeek?: number }[]; liveWeek: unknown };
  assert.deepEqual(list.liveWeek, { week: 16, available: true, closed: false, firstKickoffAt });
  assert.deepEqual(list.leagues.filter(league => league.liveWeek === 16).map(league => league.id), [id]);
  const health = await (await f.get('/api/health' + suffix, admin)).json() as { mode: string; liveProvider: boolean };
  assert.equal(health.mode, 'live-week');
  assert.equal(health.liveProvider, true);
  const { token } = await (await f.post('/api/managers/group' + suffix, admin, {})).json() as { token: string };
  const preview = await f.post('/api/join/preview' + suffix, '', { token });
  assert.deepEqual(await preview.json(), { name: exhibition.name, managerCount: 2, openCount: 1, liveWeek: 16 });
  const join = (name: string) => f.post('/api/join' + suffix, '', { token, name });
  const manager = cookie(await join('Zoe'));
  assert.equal((await join('Extra')).status, 409);
  const lobby = await f.read(manager);
  assert.equal(lobby.state.liveWeek, 16);
  assert.deepEqual(lobby.state.games, games);
  assert.deepEqual(lobby.state.byeTeams?.[1], []);
  assert.equal(lobby.feed?.unavailable, false);
  assert.equal((await f.get('/api/nfl/week' + query(playoffs), manager)).status, 403);
  const passer = field.players.find(p => p.position === 'QB')!;
  const receiver = field.players.find(p => p.position === 'WR')!;
  const finish = { type: 'rehearsal.draft', through: 'end' };
  let revision = lobby.state.revision;
  const send = (auth: string, command: unknown) => f.command(id, auth, revision, command);
  for (const command of [
    { type: 'nfl.sync', liveWeek: 16, games, stats: [] }, { type: 'rehearsal.play', stage: 'final' },
    { type: 'rehearsal.settle' }, { type: 'rehearsal.ready', ready: true }, { type: 'round.advance' },
  ]) assert.equal((await send(admin, command)).status, 400);
  assert.equal((await send(manager, { type: 'draft.start' })).status, 403);
  assert.equal((await send(admin, { type: 'draft.start' })).status, 200);
  revision++;
  assert.equal((await send(manager, finish)).status, 403);
  for (const [auth, teamId, playerId, expectedPickIndex] of [
    [admin, 'alex-1', passer.id, 0], [manager, 'jordan-1', receiver.id, 1],
  ] as const) {
    assert.equal((await send(auth, { type: 'draft.pick', teamId, playerId, expectedPickIndex })).status, 200);
    revision++;
  }
  assert.equal((await send(admin, finish)).status, 200);
  revision++;
  const drafted = (await f.read(manager)).state;
  assert.equal(drafted.phase, 'active');
  assert.equal(drafted.draft.picks.length, 128);
  assert.ok(Object.values(drafted.teams[0].lineup).includes(passer.id));
  await f.close();

  // Reconnect the manager while the new server is still waiting on its feed.
  let publish!: (board: Board & { week: number }) => void;
  provider = new Promise(resolve => { publish = resolve; });
  time = firstKickoffAt + 20 * 60_000;
  const restored = await f.start();
  const { ws, snapshot } = await restored.connect(id, manager, revision);
  assert.deepEqual(snapshot.state, drafted);
  const update = nextFrame(ws);
  const playing = games.map((game): Game => ({ ...game, sourceRevision: 2, status: 'live', scores: [14, 7] }));
  const gameId = playing.find(game => game.nflTeams.includes(passer.nflTeam))!.id;
  const line = { ...fact, gameId, playerId: passer.id, sourceRevision: 2 };
  publish({ week: 16, games: playing, stats: [line] });
  assert.deepEqual(await update, { type: 'changed', revision: ++revision });
  ws.close();
  const { state, feed } = await restored.read(manager);
  assert.equal(feed?.lastSuccess, time);
  assert.deepEqual(state.stats, [line]);
  assert.deepEqual(computeMatchup(state, state.matchups[0].id).scores, [18, 0]);
  const live = await (await restored.get('/api/nfl/week' + suffix, manager)).json() as Board;
  assert.deepEqual(live.stats, [line]);
  const regular = await (await restored.get('/api/nfl/week' + query(playoffs), admin)).json() as Board;
  assert.deepEqual(regular.stats, week.stats);
  for (const other of [playoffs, practice]) {
    const { state } = await restored.read(admin, other);
    assert.deepEqual(state.games, []);
    assert.deepEqual(state.stats, []);
  }
  const closed = await (await restored.get('/api/leagues', admin)).json() as { liveWeek: unknown };
  assert.deepEqual(closed.liveWeek, { week: 16, available: false, closed: true, firstKickoffAt });
  assert.equal((await restored.post('/api/leagues', admin, exhibition)).status, 409);
  assert.equal((await restored.command(id, admin, revision, { type: 'draft.reset' })).status, 409);
  assert.equal((await restored.command(playoffs, admin, 0, { type: 'draft.start' })).status, 200);
});

test('Week 16 group signup closes at kickoff even in an idle lobby, preserving private links and recovery', async t => {
  let time = firstKickoffAt - 60_000;
  const f = await fixture(t, () => time, fallbackField(),
    async () => ({ week: 16, games: week16Games(), stats: [] }));
  const admin = await f.signIn();
  const created = await f.post('/api/leagues', admin, { ...exhibition, managerNames: ['Alba', 'Noor', 'Jai', 'Paz'] });
  const { id } = await created.json() as { id: string };
  const suffix = query(id);
  const privateLink = await f.invite(admin, id);
  const group = '/api/managers/group' + suffix;
  const { token } = await (await f.post(group, admin, {})).json() as { token: string };
  const member = cookie(await f.post('/api/join' + suffix, '', { token, name: 'Zoe' }));
  const backup = await f.post('/api/account' + suffix, member, { action: 'backup' });
  const { code } = await backup.json() as { code: string };
  const preview = '/api/join/preview' + suffix;
  time = firstKickoffAt - 1;
  assert.equal((await f.post(preview, '', { token })).status, 200);
  time = firstKickoffAt;
  for (const response of [
    await f.post(preview, '', { token }),
    await f.post('/api/join' + suffix, '', { token, name: 'Too late' }),
    await f.post(group, admin, {}),
    await f.post('/api/managers/group/show' + suffix, admin, {}),
  ]) {
    assert.equal(response.status, 409);
    assert.equal((await response.json() as { error: { code: string } }).error.code, 'GROUP_CLOSED');
  }
  const status = await (await f.get('/api/managers' + suffix, admin)).json() as { group: { closed: boolean; openCount: number } };
  assert.equal(status.group.closed, true);
  assert.equal(status.group.openCount, 0);
  assert.equal((await f.redeem(id, privateLink)).status, 200);
  assert.equal((await f.post('/api/return', '', { action: 'recover', code })).status, 200);
});
