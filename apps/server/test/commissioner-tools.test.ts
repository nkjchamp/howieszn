import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { on } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { Pool } from 'pg';
import { WebSocket } from 'ws';
import type { Command, NflField, Position } from '@howieszn/domain';
import { PostgresLeagueStore } from '../src/postgres-store.ts';
import { createServer, type ServerApplication } from '../src/server.ts';
import { LeagueStore, type CommandEnvelope, type LeagueEnvelope } from '../src/store.ts';

const Origin = 'https://league.example.test';
const databaseUrl = process.env.TEST_DATABASE_URL;
const start = Date.UTC(2026, 11, 21, 13);
const kickoff = start + 86_400_000;

// Swap out an entire club, including the first-round bye and all of its players.
function field(firstSeed: string, asOf: number): NflField {
  const clubs = [firstSeed, 'BUF', 'HOU', 'BAL', 'LAC', 'PIT', 'DEN', 'DET', 'PHI', 'LAR', 'TB', 'GB', 'MIN', 'WSH'];
  const positions: Position[] = ['QB', 'RB', 'WR', 'TE', 'RB', 'WR', 'TE', 'WR', 'K', 'DEF'];
  return {
    season: 2026, source: 'test provider', projected: true, asOf,
    teams: clubs.map((code, i) => ({ code, name: code, seed: i % 7 + 1, conference: i < 7 ? 'AFC' : 'NFC' })),
    players: clubs.flatMap((nflTeam, i) => positions.map((position, j) => ({
      id: nflTeam + j, name: nflTeam + ' ' + j, position, nflTeam, rank: 10 * i + j + 1, fixture: false,
    }))),
  };
}

async function json<T>(response: Response, status = 200) {
  const body = await response.json() as T & { error?: { message: string } };
  assert.equal(response.status, status, body.error?.message ?? response.url);
  return body;
}

function session(response: Response) {
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie, response.url);
  return cookie.split(';')[0];
}

async function host(t: TestContext, backend: 'sqlite' | 'postgres', rehearsal: boolean) {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-commissioner-'));
  const schema = 'howieszn_tools_' + randomUUID().replaceAll('-', '');
  const username = 'preview', password = randomBytes(32).toString('base64url');
  const old = field('KC', start - 60_000);
  const source = { time: start, pulls: 0, read: async () => old };
  const now = () => source.time;
  let app: ServerApplication;
  let base!: string;
  t.after(async () => {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
    if (backend === 'postgres') {
      const pool = new Pool({ connectionString: databaseUrl });
      try { await pool.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); }
      finally { await pool.end(); }
    }
  });
  await writeFile(join(dir, 'index.html'), '<title>Private league</title>');
  async function boot() {
    const store = backend === 'postgres' ? await PostgresLeagueStore.open(databaseUrl!, { schema, now })
      : new LeagueStore(join(dir, 'league.sqlite'), { now });
    app = createServer({ store, now, host: '127.0.0.1', port: 0,
      preview: { username, password, allowedOrigins: [Origin], staticDir: dir },
      nfl: {
        fallbackField: () => old,
        fetchField: async () => { source.pulls++; return source.read(); },
        fetchWeek: async () => ({ week: 15, games: [], stats: [] }),
        fetchScores: async () => ({ games: [{ id: 'wc', round: 1, nflTeams: ['BUF', 'DEN'],
          startsAt: kickoff, status: 'scheduled', winner: null, sourceRevision: 1 }], stats: [] }),
      },
    });
    base = 'http://127.0.0.1:' + (await app.listen()).port;
  }
  await boot();
  const login = await fetch(base + '/sign-in', {
    method: 'POST', headers: { Origin }, redirect: 'manual', body: new URLSearchParams({ username, password }),
  });
  assert.equal(login.status, 303);
  const admin = session(login);
  const post = (path: string, Cookie: string, body: unknown) => fetch(base + path, {
    method: 'POST', headers: { Origin, Cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const { id } = await json<{ id: string }>(await post('/api/leagues', admin, {
    name: 'Sunday playoffs', rehearsal, managerNames: ['Neil', 'Friend 1', 'Friend 2', 'Friend 3'],
  }), 201);
  const query = '?league=' + id;
  const read = async (Cookie = admin) => json<LeagueEnvelope>(await fetch(base + '/api/league' + query, { headers: { Origin, Cookie } }));
  const command = (expectedRevision: number, command: unknown, cookie = admin, commandId: string = randomUUID()) =>
    post('/api/commands' + query, cookie, { commandId, expectedRevision, command });
  const restart = async () => { await app.close(); await boot(); };
  const connect = (Cookie: string, since: number) => new WebSocket(
    base.replace('http:', 'ws:') + '/events' + query + '&draftReady=1&since=' + since, { headers: { Origin, Cookie } });
  return { source, command, admin, read, restart, connect, post: (path: string, cookie: string, body: unknown) =>
    post(path + query, cookie, body) };
}

const refresh = { type: 'nfl.refresh' } as const;
const reset = { type: 'draft.reset' } as const;
for (const backend of ['sqlite', 'postgres'] as const) {
  test(backend + ' · refresh the rehearsal, replace matchups and redraft with the same managers',
    { skip: backend === 'postgres' && !databaseUrl && 'Set TEST_DATABASE_URL to test PostgreSQL.' }, async t => {
    const { source, admin, command, read, post, restart, connect } = await host(t, backend, true);
    const { token } = await json<{ token: string }>(await post('/api/managers/group', admin, {}));
    const guest = session(await post('/api/join', '', { token, name: 'Reese' }));
    let { state } = await read();
    async function send(action: Command, cookie = admin, key?: string) {
      const result = await json<CommandEnvelope>(await command(state.revision, action, cookie, key));
      assert.equal(result.state.revision, state.revision + 1, action.type);
      state = result.state;
    }
    async function blocked(action: unknown, cookie: string, status: number, revision = state.revision) {
      const result = await json<LeagueEnvelope>(await command(revision, action, cookie), status);
      assert.equal(result.state.revision, state.revision);
    }

    // Adjacent pairs deliberately resemble the legacy bracket. On restart
    // the upgrade must respect this commissioner's explicit choice.
    const order = state.teams.map(team => team.id);
    const custom = { type: 'bracket.set', teamIds: order } as const;
    const balanced = state.matchups.flatMap(m => m.teamIds);
    assert.notDeepEqual(order, balanced);
    const pulls = source.pulls;
    source.read = async () => field('CIN', start);
    await blocked(refresh, guest, 403);
    await blocked(custom, guest, 403);
    await blocked({ ...refresh, field: field('MIA', start) }, admin, 400);
    assert.equal(source.pulls, pulls);
    for (const teamIds of [
      order.slice(1), [...order.slice(1), order[1]], [...order.slice(1), 'foreign-team'],
      [order[0], order[4], order[2], order[3], order[1], ...order.slice(5)],
    ]) await blocked({ ...custom, teamIds }, admin, 400);
    await send(custom);
    await send({ type: 'draft.queue', teamId: order[1], playerIds: ['KC1', 'BUF1'] }, guest);
    const beforePull = state.revision;
    await send(refresh, admin, 'pull');
    assert.equal(source.pulls, pulls + 1);
    assert.deepEqual(state.byeTeams?.['1'], ['CIN', 'DET']);
    assert.equal(state.nfl?.asOf, start);
    assert.ok(!state.players.some(p => p.nflTeam === 'KC'));
    assert.equal(state.draft.queues[order[1]], undefined);
    assert.deepEqual((await read(guest)).state.draft.queues[order[1]], ['BUF1']);
    assert.deepEqual(state.matchups.flatMap(m => m.teamIds), order);

    await send({ type: 'draft.clock', seconds: 60 });
    await send({ type: 'draft.start' });
    await blocked({ type: 'bracket.set', teamIds: balanced }, admin, 400);
    await blocked(refresh, admin, 400);
    const replay = await json<CommandEnvelope>(await command(beforePull, refresh, admin, 'pull'));
    assert.ok(replay.duplicate);
    assert.equal(replay.committedRevision, beforePull + 1);
    assert.equal(source.pulls, pulls + 1);
    await send({ type: 'rehearsal.draft', through: 'end' });
    await send({ type: 'rehearsal.play', stage: 'halftime' });
    assert.equal(state.games.length, 6);
    assert.ok(state.stats.length > 0);
    await blocked(reset, guest, 403);
    await blocked(reset, admin, 409, state.revision - 1);
    const beforeReset = state.revision;
    const before = state;
    const socket = connect(guest, state.revision);
    const frames = on(socket, 'message', { signal: AbortSignal.timeout(10_000), close: ['close'] });
    async function nextFrame() {
      const { value, done } = await frames.next();
      assert.ok(!done, 'Manager socket closed unexpectedly');
      return JSON.parse(String(value[0]));
    }
    assert.equal((await nextFrame()).state.phase, 'active');
    await send(reset, admin, 'reset');
    assert.equal(state.phase, 'setup');
    assert.equal(state.draft.status, 'lobby');
    assert.deepEqual(state.managers, before.managers);
    assert.deepEqual(state.rules, before.rules);
    assert.deepEqual(state.draft.clock, { seconds: 60, remainingMs: null, deadlineAt: null });
    assert.deepEqual(state.draft.picks, []);
    assert.deepEqual(state.games, []);
    assert.deepEqual(state.stats, []);
    assert.ok(state.teams.every(team => !team.playerIds.length && !Object.keys(team.lineup).length));
    assert.deepEqual(state.matchups.flatMap(m => m.teamIds), order);
    assert.equal(state.audit.at(-1)?.type, reset.type);

    // A connected guest immediately regains lobby check-ins without reloading.
    assert.deepEqual(await nextFrame(), { type: 'changed', revision: state.revision });
    const snapshot = await nextFrame();
    assert.deepEqual(snapshot.draftReady, []);
    assert.equal(snapshot.state.phase, 'setup');
    assert.equal(snapshot.viewerId, state.teams[1].managerId);
    socket.send(JSON.stringify({ type: 'draft.ready', ready: true }));
    assert.deepEqual((await nextFrame()).draftReady, [state.teams[1].managerId]);
    socket.close();
    await restart();
    assert.deepEqual((await read()).state, state);
    assert.equal((await read(guest)).viewerId, state.teams[1].managerId);
    const lateGuest = session(await post('/api/join', '', { token, name: 'Val' }));
    state = (await read()).state;
    assert.equal((await read(lateGuest)).viewerId, state.teams[2].managerId);
    const draftOrder = [order[1], order[0], ...order.slice(2)];
    await send({ type: 'league.configure', managerCount: 4, name: state.name, rules: state.rules, draftOrder, seconds: 60 });
    assert.deepEqual(state.matchups.flatMap(m => m.teamIds), order);
    await send({ type: 'bracket.set', teamIds: balanced });
    await send({ type: 'draft.start' });
    await send({ type: 'draft.pick', teamId: order[1], playerId: 'CIN1', expectedPickIndex: 0 }, guest);
    // Retrying a reset whose response was lost cannot erase the new draft.
    const retry = await json<CommandEnvelope>(await command(beforeReset, reset, admin, 'reset'));
    assert.ok(retry.duplicate);
    assert.equal(retry.state.draft.picks[0].playerId, 'CIN1');
    assert.deepEqual(retry.state.matchups.flatMap(m => m.teamIds), balanced);
  });
}

test('a failed NFL refresh leaves the live league intact and kickoff prevents a real draft reset', async t => {
  const { source, read, command } = await host(t, 'sqlite', false);
  const { state } = await read();
  source.read = async () => { throw new Error('Offline'); };
  const failure = await json<{ error: { code: string } }>(await command(state.revision, refresh), 409);
  assert.equal(failure.error.code, 'FIELD_UNAVAILABLE');
  assert.deepEqual((await read()).state, state);
  source.read = async () => field('CIN', start);
  const updated = await json<CommandEnvelope>(await command(state.revision, refresh));
  assert.deepEqual(updated.state.byeTeams?.['1'], ['CIN', 'DET']);
  assert.equal(updated.state.games[0].startsAt, kickoff);
  const draft = await json<CommandEnvelope>(await command(updated.state.revision, { type: 'draft.start' }));
  const lobby = await json<CommandEnvelope>(await command(draft.state.revision, reset));
  assert.equal(lobby.state.draft.clock?.deadlineAt, null);
  assert.deepEqual(lobby.state.games, updated.state.games);
  const running = await json<CommandEnvelope>(await command(lobby.state.revision, { type: 'draft.start' }));
  source.time = kickoff;
  const denied = await json<{ error: { code: string } }>(await command(running.state.revision, reset), 409);
  assert.equal(denied.error.code, 'SEASON_STARTED');
  assert.deepEqual((await read()).state, running.state);
});

test('a delayed refresh cannot replace the field after another tab starts the draft', async t => {
  const { source, read, command } = await host(t, 'sqlite', true);
  const { state } = await read();
  // Run the second request while the first awaits the provider. The server
  // must not hold a write lock across this wait or trust its earlier revision.
  source.read = async () => {
    await json(await command(state.revision, { type: 'draft.start' }));
    return field('CIN', start);
  };
  const result = await json<{ error: { code: string } }>(await command(state.revision, refresh), 409);
  assert.equal(result.error.code, 'REVISION_CONFLICT');
  const latest = (await read()).state;
  assert.equal(latest.draft.status, 'running');
  assert.deepEqual(latest.nfl, state.nfl);
  assert.deepEqual(latest.players, state.players);
});
