// Run with Node 24 from a checkout containing the live release and npm dependencies.
// No connection strings from the environment or CLI. The optional PostgreSQL
// harness supplies disposable local databases and owns their lifecycle.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { WebSocket } from 'ws';
import { computeMatchup } from '@howieszn/domain';

const root = join(import.meta.dirname, '..');
const release = '6eaaa9bc548bb3ae5eb2c1416d82811fbbaa1759';
const Origin = 'https://football.example.test';
const kickoff = Date.UTC(2026, 11, 25, 1, 15);

// Extract the pinned server AND its own domain module. Both versions resolve
// the same third-party packages from the parent checkout. No Git switch or pull.
async function releaseSource(dir) {
  const input = execFileSync('git', ['archive', '--format=tar', release, 'apps/server/src',
    'apps/server/package.json', 'packages/domain/src', 'packages/domain/package.json'],
    { cwd: root, maxBuffer: 16 * 1024 * 1024 });
  execFileSync('tar', ['-xf', '-', '-C', dir], { input });
  const deps = join(dir, 'node_modules/@howieszn');
  await mkdir(deps, { recursive: true });
  await symlink(join(dir, 'packages/domain'), join(deps, 'domain'), 'junction');
}

async function source(dir) {
  const load = file => import(pathToFileURL(join(dir, 'apps/server/src', file + '.ts')));
  const { createServer } = await load('server');
  const { LeagueStore } = await load('store');
  const { PostgresLeagueStore } = await load('postgres-store');
  return { createServer, LeagueStore, PostgresLeagueStore };
}

async function checkLocal(databaseUrl, schema, restored = false) {
  const url = new URL(databaseUrl);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol) && url.hostname === '127.0.0.1'
    && !url.search && !url.hash && /^\/[a-z0-9_]+$/.test(url.pathname), 'Use a disposable loopback test database');
  assert.match(schema, /^howieszn_[a-z0-9_]{1,54}$/);
  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    const { rowCount } = await db.query('SELECT 1 FROM pg_namespace WHERE nspname=$1', [schema]);
    assert.equal(rowCount, restored ? 1 : 0, 'Expected a fresh test schema or the restored v6 fixture');
  } finally { await db.end(); }
}

function cookie(response) {
  const header = response.headers.get('set-cookie');
  assert.ok(header?.includes('HttpOnly') && header.includes('Secure'));
  return header.split(';')[0];
}

function schedule() {
  const clubs = 'ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WSH'.split(' ');
  return Array.from({ length: 16 }, (_, i) => ({
    id: 'week16-' + i, nflTeams: clubs.slice(2*i, 2*i+2), round: 1, sourceRevision: 1,
    startsAt: kickoff + i * 60_000, status: 'scheduled', winner: null,
  }));
}

export async function withV6(callback) {
  const scratch = join(root, '.local');
  await mkdir(scratch, { recursive: true });
  const dir = await mkdtemp(join(scratch, 'football-continuity-'));
  try {
    await releaseSource(dir);
    return await callback(await source(dir), dir);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

// afterSeed can capture a backup of the stopped v6 fixture. afterUpgrade may
// return another local database containing a restored copy of that backup.
export async function checkFootballContinuity({ databaseUrl, schema, afterSeed, afterUpgrade } = {}) {
  if (databaseUrl) await checkLocal(databaseUrl, schema);
  return withV6((live, dir) => exercise(live, dir, { databaseUrl, schema, afterSeed, afterUpgrade }));
}

async function exercise(live, dir, { databaseUrl, schema, afterSeed, afterUpgrade }) {
  const sqlite = join(dir, 'league.sqlite');
  const staticDir = join(dir, 'web');
  const credentials = { username: 'preview', password: randomBytes(32).toString('hex') };
  let admin, field, base, app, time = kickoff - 60_000;
  const now = () => time;
  const games = schedule();
  const open = async version => databaseUrl
    ? version.PostgresLeagueStore.open(databaseUrl, { schema, now })
    : new version.LeagueStore(sqlite, { now });
  const stop = async () => {
    await app?.close();
    app = undefined;
  };
  async function boot(version, feed) {
    const store = await open(version);
    app = version.createServer({ store, now, host: '127.0.0.1', port: 0,
      preview: { ...credentials, allowedOrigins: [Origin], staticDir },
      nfl: {
        fallbackField: () => field, fetchField: async () => field,
        fetchScores: async () => ({ games: [], stats: [] }),
        fetchWeek: async () => ({ week: 15, games: [], stats: [] }), fetchLiveWeek: () => feed,
      },
    });
    base = 'http://127.0.0.1:' + (await app.listen()).port;
  }
  const request = (path, Cookie, body) => fetch(base + path, {
    method: body ? 'POST' : 'GET', headers: { Origin, Cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(10_000),
  });
  const json = async (path, actor, body, status = 200) => {
    const response = await request(path, actor, body);
    const data = await response.json();
    assert.equal(response.status, status, data.error?.message ?? path);
    return data;
  };
  const denied = async (room, actor) => {
    const response = await request('/api/league' + room.query, actor);
    assert.ok([401, 403].includes(response.status));
    assert.deepEqual(Object.keys(await response.json()), ['error']);
  };
  const snapshot = async room => {
    const { viewerId, state } = await json('/api/league' + room.query, room.manager);
    const events = await json('/api/events' + room.query, room.manager);
    return { viewerId, state, events };
  };
  const send = async (room, command, actor = admin) => {
    const payload = { commandId: randomUUID(), expectedRevision: room.revision, command };
    const result = await json('/api/commands' + room.query, actor, payload);
    assert.equal(result.duplicate, false);
    assert.equal(result.committedRevision, ++room.revision);
    return payload;
  };
  async function create(options) {
    const { id } = await json('/api/leagues', admin, { managerNames: ['Avery', 'Lee'], ...options }, 201);
    const query = '?league=' + id;
    const { token } = await json('/api/managers/group' + query, admin, {});
    const manager = cookie(await request('/api/join' + query, '', { token, name: 'Lee' }));
    const { state, viewerId } = await json('/api/league' + query, manager);
    assert.equal(viewerId, 'jordan');
    return { query, id, manager, revision: state.revision };
  }

  try {
    const candidate = await source(root);
    const { fallbackField } = await import(pathToFileURL(join(dir, 'apps/server/src/nfl-field.ts')));
    field = fallbackField();
    await mkdir(staticDir);
    await writeFile(join(staticDir, 'index.html'), '<title>Isolated football check</title>');
    await boot(live, Promise.resolve({ week: 16, games, stats: [] }));
    const login = await fetch(base + '/sign-in', {
      method: 'POST', headers: { Origin }, redirect: 'manual', body: new URLSearchParams(credentials),
    });
    assert.equal(login.status, 303);
    admin = cookie(login);

    const draft = await create({ name: 'Playoff draft', rehearsal: true });
    const week = await create({ name: 'Week 16', liveWeek: 16 });
    const player = pos => field.players.find(p => p.position === pos);
    const rb = player('RB'), qb = player('QB'), wr = player('WR');
    const queue = await send(draft, { type: 'draft.queue', teamId: 'jordan-1', playerIds: [rb.id] }, draft.manager);
    const pick = async room => {
      await send(room, { type: 'draft.start' });
      await send(room, { type: 'draft.pick', teamId: 'alex-1', playerId: qb.id, expectedPickIndex: 0 });
      return send(room, { type: 'draft.pick', teamId: 'jordan-1', playerId: wr.id, expectedPickIndex: 1 }, room.manager);
    };
    const selected = await pick(draft);
    await send(draft, { type: 'draft.pause' });
    await pick(week);
    await send(week, { type: 'rehearsal.draft', through: 'end' });
    const { code } = await json('/api/account' + draft.query, draft.manager, { action: 'backup' });
    const original = await snapshot(draft), lineup = await snapshot(week);
    assert.deepEqual(Object.values(original.state.draft.queues).flat(), [rb.id]);
    assert.equal(original.state.draft.status, 'paused');
    assert.equal(lineup.state.draft.picks.length, 128);
    assert.ok(Object.values(lineup.state.teams[0].lineup).includes(qb.id));
    await stop();

    // Hold the synthetic feed back on every restart so we can compare the
    // exact saved state before the next stat update reaches the socket.
    time = kickoff + 20 * 60_000;
    async function reconnect(version, previous, yards, revision) {
      const feed = Promise.withResolvers();
      await boot(version, feed.promise);
      assert.deepEqual(await snapshot(draft), original);
      assert.deepEqual(await snapshot(week), previous);
      const commissioner = await json('/api/league' + draft.query, admin);
      assert.equal(commissioner.state.draft.queues['jordan-1'], undefined);
      assert.equal((await request('/api/league' + week.query, draft.manager)).status, 403);
      for (const payload of [queue, selected]) {
        const replay = await json('/api/commands' + draft.query, draft.manager, payload);
        assert.equal(replay.duplicate, true);
        assert.equal(replay.committedRevision, payload.expectedRevision + 1);
      }
      assert.deepEqual(await snapshot(draft), original);
      const socket = new WebSocket(base.replace('http:', 'ws:') + '/events' + week.query + '&since=' + previous.state.revision,
        { headers: { Origin, Cookie: week.manager } });
      const frame = async () => JSON.parse(String((await once(socket, 'message', { signal: AbortSignal.timeout(6000) }))[0]));
      try {
        const initial = await frame();
        assert.equal(initial.type, 'snapshot');
        assert.deepEqual(initial.state, previous.state);
        const update = frame();
        const gameId = games.find(g => g.nflTeams.includes(qb.nflTeam)).id;
        feed.resolve({ week: 16, games: games.map(g => ({ ...g, sourceRevision: revision, status: 'live', scores: [14, 7] })),
          stats: [{ playerId: qb.id, gameId, sourceRevision: revision, winBonusEligible: true,
            stats: { passingYards: yards, passingTouchdowns: 2 } }] });
        assert.deepEqual(await update, { type: 'changed', revision: previous.state.revision + 1 });
      } finally { socket.close(); }
      const next = await snapshot(week);
      assert.deepEqual(next.state.draft.picks, lineup.state.draft.picks);
      assert.deepEqual(next.state.teams.map(t => t.lineup), lineup.state.teams.map(t => t.lineup));
      assert.deepEqual(computeMatchup(next.state, next.state.matchups[0].id).scores, [yards / 25 + 8, 0]);
      return next;
    }

    const midgame = await reconnect(live, lineup, 250, 2);
    await stop();
    if (!databaseUrl) await copyFile(sqlite, sqlite + '.backup');
    await afterSeed?.({ databaseUrl, schema });
    const advanced = await reconnect(candidate, midgame, 350, 3);

    const post = (actor, data) => json('/api/platform', actor, data);
    const { seasonId } = await post(admin, { action: 'create', mode: 'bracket', capacity: 2, year: 2027, name: 'March' });
    const { token } = await post(admin, { action: 'invite', seasonId });
    const fall = await post(admin, { action: 'create', mode: 'season-long', capacity: 12, year: 2027, name: 'Fall' });
    const invite = await post(admin, { action: 'invite', seasonId: fall.seasonId });
    await Promise.all([token, invite.token].map(token => post(draft.manager, { action: 'join', token, name: 'Lee' })));
    const guest = cookie(await request('/api/platform', '', { action: 'join', token, name: 'Jordan' }));
    assert.deepEqual((await json('/api/platform', guest)).groups.flatMap(g => g.seasons.map(s => s.id)), [seasonId]);
    await denied(draft, guest);
    const move = { action: 'recover', code };
    const restored = await request('/api/return', '', move);
    assert.equal(restored.status, 200);
    const moved = cookie(restored);
    assert.equal((await request('/api/return', '', move)).status, 401);
    await denied(draft, draft.manager);
    const directory = await json('/api/platform', moved);
    const rooms = directory.groups.flatMap(group => group.seasons);
    assert.deepEqual(rooms.map(r => r.id).sort(), [draft.id, seasonId, fall.seasonId].sort());
    assert.deepEqual(rooms.map(r => r.mode).sort(), ['bracket', 'playoffs', 'season-long']);
    for (const id of [seasonId, fall.seasonId]) {
      const lobby = await post(moved, { action: 'draft', seasonId: id });
      assert.equal(lobby.members.find(m => m.id === lobby.memberId)?.name, 'Lee');
    }
    const returned = { ...draft, manager: moved };
    assert.deepEqual(await snapshot(returned), original);
    await send(returned, { type: 'draft.resume' });
    await send(returned, { type: 'rehearsal.draft', through: 'end' });
    const finished = await snapshot(returned);
    assert.equal(finished.state.draft.picks.length, 128);
    assert.deepEqual(finished.state.draft.picks.slice(0, 2), original.state.draft.picks);
    assert.deepEqual(await snapshot(week), advanced);
    await stop();

    await assert.rejects(() => open(live), /schema is newer than this application/);
    const restoredUrl = await afterUpgrade?.({ databaseUrl, schema });
    if (restoredUrl || !databaseUrl) {
      if (databaseUrl) {
        assert.notEqual(restoredUrl, databaseUrl);
        await checkLocal(restoredUrl, schema, true);
        databaseUrl = restoredUrl;
      } else await copyFile(sqlite + '.backup', sqlite);
      assert.deepEqual(await reconnect(live, midgame, 350, 3), advanced);
      assert.equal((await request('/api/return', '', move)).status, 200);
    }
    return { schema, picks: lineup.state.draft.picks.length, rollback: Boolean(restoredUrl || !databaseUrl) };
  } finally { await stop(); }
}

if (import.meta.main) {
  assert.equal(process.argv.length, 2, 'Usage: node scripts/check-football-continuity.mjs');
  await checkFootballContinuity();
  console.log('PASS SQLite · v6 → current → restored v6 · draft resume, receipts, three-game recovery, live-week scoring and reconnect');
}
