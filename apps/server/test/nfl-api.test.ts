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
import type { NflSource, Board } from '../src/nfl-service.ts';
import { DEFAULT_LEAGUE_ID, type LeagueEnvelope } from '../src/store.ts';

const Origin = 'https://private.example.test';
const now = Date.UTC(2027, 0, 15, 17);
const registration = { name: 'January friends', managerNames: ['Alba', 'Noor'] };
const query = (id: string) => '?league=' + id;

// A deterministic, entirely synthetic provider with enough depth for all 96 picks.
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

async function fixture(t: TestContext, clock = () => now) {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-nfl-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const staticDir = join(dir, 'web');
  await mkdir(staticDir);
  await writeFile(join(staticDir, 'index.html'), '<title>Protected app</title>');
  const username = 'preview', password = randomBytes(32).toString('base64url');
  async function start() {
    let release!: (board: Board) => void;
    const nextScores = new Promise<Board>(resolve => { release = resolve; });
    const nfl: NflSource = {
      fallbackField: () => field,
      fetchField: async () => field,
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
    async function create(auth: string, name = registration.name) {
      const response = await post('/api/leagues', auth, { ...registration, name });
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
    const socket = (id: string, Cookie: string, revision: number) =>
      new WebSocket('ws://127.0.0.1:' + port + '/events' + query(id) + '&since=' + revision, { headers: { Origin, Cookie } });
    async function connect(id: string, auth: string, revision: number) {
      const ws = socket(id, auth, revision);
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
  assert.deepEqual(state.managers.map(m => m.name), registration.managerNames);
  assert.deepEqual(state.players, players);
  const regular = await (await f.get('/api/nfl/week' + query(id), admin)).json() as Board;
  assert.deepEqual(regular.stats, week.stats);
  assert.deepEqual(state.games, []);
  assert.deepEqual(state.stats, []);
  for (const command of [
    { type: 'draft.expire' }, { type: 'fixture.draftRemaining' }, { type: 'fixture.playRound' },
    { type: 'feed.game', game }, { type: 'feed.stats', fact }, { type: 'nfl.sync', games: [game], stats: [fact] },
    { type: 'league.configure', managerCount: 4, name: 'Changed', seconds: 0, rules: state.rules },
  ]) {
    const response = await f.command(id, admin, 0, command);
    assert.equal(response.status, 400);
    assert.deepEqual((await response.json() as LeagueEnvelope).state, state);
  }
  assert.deepEqual((await f.read(admin)).state, original.state);
  const health = await (await f.get('/healthz?nfl=1')).text();
  for (const secret of [registration.name, ...registration.managerNames, id, qb.name]) assert.ok(!health.includes(secret));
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

test('a pooled draft shares one queue across a manager’s seats and saves the whole split before kickoff', async t => {
  let time = now;
  const f = await fixture(t, () => time);
  const admin = await f.signIn();
  const id = await f.create(admin);
  const friend = cookie(await f.redeem(id, await f.invite(admin, id)));
  const { state } = await f.read(admin, id);
  const setup = {
    type: 'league.configure', name: state.name, managerCount: 2, seconds: 0,
    rules: { ...state.rules, draftDestination: 'pool' },
  };
  assert.equal((await f.command(id, friend, 0, setup)).status, 403);
  assert.equal((await f.command(id, admin, 0, setup)).status, 200);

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
  for (let index = 0; index < 96; index++) {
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
  const mine = drafted.teams.filter(team => team.managerId === 'jordan');
  const rosters = Object.fromEntries(mine.map(team => [team.id, team.playerIds]));
  const [a, b] = mine.map(team => team.id);
  [rosters[a], rosters[b]] = [rosters[b], rosters[a]];
  const command = { type: 'draft.assign', rosters };
  assert.equal((await f.command(id, admin, 99, command)).status, 403);
  assert.equal((await f.command(id, friend, 98, command)).status, 409);
  const wrongPlayer = { ...rosters, [a]: [drafted.teams[0].playerIds[0], ...rosters[a].slice(1)] };
  assert.equal((await f.command(id, friend, 99, { ...command, rosters: wrongPlayer })).status, 400);
  const incomplete = Object.fromEntries(Object.entries(rosters).slice(1));
  assert.equal((await f.command(id, friend, 99, { ...command, rosters: incomplete })).status, 400);
  assert.deepEqual((await f.read(friend)).state, drafted);

  const save = () => f.post('/api/commands' + query(id), friend, { commandId: 'my-split', expectedRevision: 99, command });
  const response = await save();
  assert.equal(response.status, 200);
  const { state: saved } = await response.json() as LeagueEnvelope;
  assert.equal(saved.revision, 100);
  assert.equal(saved.audit.at(-1)?.actorId, 'jordan');
  for (const team of saved.teams) {
    if (team.managerId === 'jordan') {
      assert.deepEqual(new Set(team.playerIds), new Set(rosters[team.id]));
      assert.deepEqual(new Set(Object.values(team.lineup)), new Set(rosters[team.id]));
    } else assert.deepEqual(team, drafted.teams.find(t => t.id === team.id));
  }
  assert.deepEqual(saved.draft.picks, drafted.draft.picks);

  // A missing board on Wild Card day must stop new writes but allow receipt recovery.
  time = Date.UTC(2027, 0, 16, 5);
  const pending = await f.command(id, friend, 100, command);
  assert.equal(pending.status, 503);
  assert.equal((await pending.json() as { error: { code: string } }).error.code, 'SCHEDULE_PENDING');
  assert.equal((await (await save()).json() as { duplicate: boolean }).duplicate, true);
  const watching = await f.connect(id, friend, 100);
  const updated = nextFrame(watching.ws);
  f.release({ games: [{ ...game, startsAt: time }], stats: [fact] });
  assert.deepEqual(await updated, { type: 'changed', revision: 101 });
  const late = await f.command(id, friend, 101, command);
  assert.equal(late.status, 409);
  assert.equal((await late.json() as { error: { code: string } }).error.code, 'SEASON_STARTED');
  assert.equal((await (await save()).json() as { duplicate: boolean }).duplicate, true);
  assert.deepEqual((await f.read(friend)).state.draft.assignments, saved.draft.assignments);
});

test('two managers draft 96 players and both see playoff stats, scoring overrides and the corrected final after restart', async t => {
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
  const picks = [
    ...pool('QB'), ...wr.slice(0, 2), ...pool('RB').slice(0, 16), ...wr.slice(2, 18),
    ...pool('TE').slice(0, 16), ...pool('DEF'), ...pool('K').slice(0, 2), ...wr.slice(18, 34),
  ];
  assert.equal(picks.length, 96);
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
  assert.equal(drafted.draft.picks.length, 96);
  assert.ok(drafted.teams.every(team => Object.keys(team.lineup).length === 6));
  assert.equal(drafted.teams[1].lineup.SFLEX, qb.id);
  assert.equal(drafted.stats.length, 0);
  const sockets = await Promise.all([f.connect(id, admin, 98), f.connect(id, friend, 98)]);
  const updates = sockets.map(item => nextFrame(item.ws));
  f.release({ games: [game], stats: [fact] });
  for (const update of await Promise.all(updates)) assert.deepEqual(update, { type: 'changed', revision: 99 });
  for (const auth of [admin, friend]) {
    const { state: live, feed } = await f.read(auth, id);
    assert.equal(feed?.unavailable, false);
    assert.equal(feed?.lastSuccess, now);
    assert.deepEqual(live.stats, [fact]);
    assert.equal(scorePlayer(live, qb.id).total, 22);
    const matchup = computeMatchup(live, live.matchups[0].id);
    assert.deepEqual(matchup.scores, [0, 22]);
    assert.equal(matchup.status, 'provisional');
  }
  assert.equal((await f.post('/api/leagues', admin, registration)).status, 409);
  assert.equal((await f.read(admin)).state.revision, 0);

  await f.close();
  const restored = await f.start();
  const manager = await restored.connect(id, friend, 99);
  assert.deepEqual(manager.snapshot.state.stats, [fact]);
  const final = nextFrame(manager.ws);
  const pairings: Game['nflTeams'][] = [['BUF', 'DEN'], ['HOU', 'PIT'], ['BAL', 'LAC'], ['PHI', 'WSH'], ['LAR', 'MIN'], ['TB', 'GB']];
  const games: Game[] = pairings.map((nflTeams, index) => ({
    ...game, id: !index ? game.id : 'game-' + index, nflTeams,
    status: 'final', winner: nflTeams[0], sourceRevision: 2, completedAt: now, boxScoreComplete: true,
  }));
  const defenses = games.flatMap(g => g.nflTeams.map(team => ({
    ...fact, gameId: g.id, sourceRevision: 2, playerId: 'def-' + team, stats: {},
  })));
  restored.release({ games, stats: [...defenses, {
    ...fact, sourceRevision: 2, stats: { passingYards: 250, passingTouchdowns: 3 },
  }] });
  assert.deepEqual(await final, { type: 'changed', revision: 100 });
  const scored = (await restored.read(friend)).state;
  const result = computeMatchup(scored, scored.matchups[0].id);
  assert.deepEqual(result.scores, [0, 28]);
  assert.equal(result.status, 'ready');
  assert.equal(result.winnerTeamId, 'jordan-1');
  assert.equal(scored.audit.at(-1)?.actorId, 'system');
});
