import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { on } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Pool } from 'pg';
import { WebSocket } from 'ws';
import {
  computeMatchup, eligibleSlots, getCurrentDraftTeam, nflAlive, scorePlayer,
  type Command, type Team,
} from '@howieszn/domain';
import { fallbackField } from '../src/nfl-field.ts';
import { PostgresLeagueStore } from '../src/postgres-store.ts';
import { createServer, type ServerApplication } from '../src/server.ts';
import { LeagueStore, type CommandEnvelope, type LeagueEnvelope } from '../src/store.ts';

const Origin = 'https://friends.example.test';
const databaseUrl = process.env.TEST_DATABASE_URL;

function session(response: Response) {
  assert.ok(response.ok || response.status === 303, response.url);
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  return cookie.split(';')[0];
}

async function json<T>(response: Response, status = 200): Promise<T> {
  const body = await response.json() as T & { error?: { code: string; message: string } };
  assert.equal(response.status, status, body.error?.message ?? response.url);
  return body;
}

// Follow the same revision notifications as a connected browser. Keep the
// listener installed across HTTP writes so quick messages cannot be missed.
async function connect(base: string, query: string, Cookie: string, since: number) {
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/events' + query + '&draftReady=1&since=' + since,
    { headers: { Origin, Cookie } });
  const frames = on(socket, 'message', { signal: AbortSignal.timeout(60_000), close: ['close'] });
  async function next<T>(type: string) {
    for (;;) {
      const { value, done } = await frames.next();
      assert.ok(!done, 'Socket closed before ' + type);
      const frame = JSON.parse(String(value[0]));
      if (frame.type === type) return frame as T;
    }
  }
  const initial = await next<LeagueEnvelope>('snapshot');
  return { socket, next, initial };
}

for (const backend of ['sqlite', 'postgres'] as const) {
  test(backend + ' · four managers keep an inherited lineup and the playoff champion across server restarts',
    { skip: backend === 'postgres' && !databaseUrl && 'Set TEST_DATABASE_URL to run the PostgreSQL rehearsal.' }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'howieszn-season-'));
    const schema = 'howieszn_season_' + randomUUID().replaceAll('-', '');
    const username = 'preview', password = randomBytes(32).toString('base64url');
    let time = Date.UTC(2026, 11, 20, 15);
    const now = () => time;
    let app: ServerApplication;
    let base!: string;
    t.after(async () => {
      await app?.close();
      await rm(dir, { recursive: true, force: true });
      if (backend === 'postgres') {
        const admin = new Pool({ connectionString: databaseUrl });
        try { await admin.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); }
        finally { await admin.end(); }
      }
    });
    await writeFile(join(dir, 'index.html'), '<title>Private league</title>');
    async function boot() {
      const store = backend === 'postgres' ? await PostgresLeagueStore.open(databaseUrl!, { schema, now })
        : new LeagueStore(join(dir, 'league.sqlite'), { now });
      app = createServer({ store, host: '127.0.0.1', port: 0, now,
        preview: { username, password, allowedOrigins: [Origin], staticDir: dir },
        nfl: {
          fallbackField, fetchField: async () => fallbackField(),
          fetchWeek: async () => ({ week: 15, games: [], stats: [] }),
          fetchScores: async () => ({ games: [], stats: [] }),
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
    const request = (path: string, Cookie: string, data?: unknown) => fetch(base + path, {
      method: data === undefined ? 'GET' : 'POST', headers: { Origin, Cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const { id } = await json<{ id: string }>(await request('/api/leagues', admin, {
      name: 'Playoff dress rehearsal', rehearsal: true, managerNames: ['Neil', 'Friend 1', 'Friend 2', 'Friend 3'],
    }), 201);
    const query = '?league=' + id;
    const read = async (cookie: string) => json<LeagueEnvelope>(await request('/api/league' + query, cookie));
    const { token } = await json<{ token: string }>(await request('/api/managers/group' + query, admin, {}));
    const friends = await Promise.all(['Chris', 'Emma', 'Jamie'].map(async name =>
      session(await request('/api/join' + query, '', { token, name }))));
    const extra = await request('/api/join' + query, '', { token, name: 'Too late' });
    assert.equal(extra.headers.has('set-cookie'), false);
    assert.equal((await json<{ error: { code: string } }>(extra, 409)).error.code, 'LEAGUE_FULL');
    const cookies = [admin, ...friends];
    const views = await Promise.all(cookies.map(read));
    let state = views[0].state;
    assert.equal(state.rehearsal, true);
    const players = new Map(state.players.map(p => [p.id, p]));
    const sessions = new Map(views.map((view, i) => [view.viewerId, cookies[i]]));
    assert.deepEqual(new Set(sessions.keys()), new Set(state.managers.map(m => m.id)));
    assert.deepEqual(state.managers.map(m => m.name).sort(), ['Chris', 'Emma', 'Jamie', 'Neil']);
    const owner = (team: Team) => sessions.get(team.managerId)!;
    const open = () => Promise.all(cookies.map(cookie => connect(base, query, cookie, state.revision)));
    let room = await open();
    async function send(command: Command, cookie = admin) {
      time += 1000;
      const payload = { commandId: randomUUID(), expectedRevision: state.revision, command };
      const result = await json<CommandEnvelope>(await request('/api/commands' + query, cookie, payload));
      assert.equal(result.state.revision, state.revision + 1, command.type);
      for (const client of room) {
        const update = await client.next<{ revision: number }>('changed');
        assert.equal(update.revision, result.state.revision, command.type);
      }
      state = result.state;
      return payload;
    }
    async function blocked(command: Command, cookie: string, status: number, code: string) {
      const result = await json<LeagueEnvelope & { error: { code: string } }>(await request('/api/commands' + query,
        cookie, { commandId: randomUUID(), expectedRevision: state.revision, command }), status);
      assert.equal(result.error.code, code);
      assert.equal(result.state.revision, state.revision);
    }
    async function restart() {
      await app.close();
      await boot();
      room = await open();
      for (const [i, { initial }] of room.entries()) {
        assert.equal(initial.viewerId, views[i].viewerId);
        assert.equal(initial.state.revision, state.revision);
        assert.deepEqual(initial.state.draft.picks, state.draft.picks);
        assert.deepEqual(initial.state.matchups, state.matchups);
        assert.deepEqual(initial.state.teams, state.teams);
        assert.deepEqual(initial.state.stats, state.stats);
      }
    }

    await blocked({ type: 'draft.start', requireReady: true }, admin, 409, 'DRAFT_NOT_READY');
    for (const { socket } of room) socket.send(JSON.stringify({ type: 'draft.ready', ready: true }));
    for (const client of room) {
      for (let count = 1; count <= 4; count++) {
        const frame = await client.next<{ draftReady: string[] }>('draft.ready');
        assert.equal(frame.draftReady.length, count);
      }
    }
    await send({ type: 'league.configure', name: state.name, managerCount: 4, seconds: 60,
      rules: { ...state.rules, draftDestination: 'pool', draftStyle: 'snake', benchSpots: 2 } });
    const seats = state.teams.slice(0, 4);
    const runningBacks = state.players.filter(p => p.position === 'RB').slice(0, 4);
    for (const [i, team] of seats.entries()) {
      await send({ type: 'draft.queue', teamId: team.id, playerIds: [runningBacks[i].id] }, owner(team));
    }
    await send({ type: 'draft.start', requireReady: true });
    const receivers = state.players.filter(p => p.position === 'WR');
    for (const [i, team] of seats.entries()) {
      assert.equal(getCurrentDraftTeam(state)?.id, team.id);
      await send({ type: 'draft.pick', teamId: team.id, playerId: receivers[i].id, expectedPickIndex: i }, owner(team));
    }
    await send({ type: 'draft.pause' });
    await restart();
    for (const { initial } of room) {
      const seat = seats.findIndex(team => team.managerId === initial.viewerId);
      assert.deepEqual(Object.values(initial.state.draft.queues).flat(), [runningBacks[seat].id]);
      assert.equal(initial.state.draft.status, 'paused');
    }
    await send({ type: 'draft.resume' });
    await blocked({ type: 'rehearsal.draft', through: 'end' }, friends[0], 403, 'FORBIDDEN');
    await send({ type: 'rehearsal.draft', through: 'round' });
    assert.deepEqual(state.draft.picks.slice(4).map(p => p.playerId), runningBacks.map(p => p.id).reverse());
    await send({ type: 'rehearsal.draft', through: 'end' });
    assert.equal(state.draft.picks.length, 128);
    const drafted = new Set(state.draft.picks.map(p => p.playerId));
    assert.equal(drafted.size, 128);
    assert.equal(drafted.has(null), false);

    // Each manager exchanges two teams’ rosters, checks in and then starts a reserve.
    for (const manager of state.managers) {
      const teams = state.teams.filter(t => t.managerId === manager.id);
      assert.equal(teams.length, 4);
      const rosters = Object.fromEntries(teams.map((team, i) => [team.id, teams[i < 2 ? 1 - i : i].playerIds]));
      await send({ type: 'draft.assign', rosters }, owner(teams[0]));
      await send({ type: 'rehearsal.ready', ready: true }, owner(teams[0]));
      const team = state.teams.find(t => t.id === teams[0].id)!;
      assert.deepEqual(new Set(team.playerIds), new Set(rosters[team.id]));
      const reserve = team.playerIds.find(id => !Object.values(team.lineup).includes(id))!;
      const slot = eligibleSlots(players.get(reserve)!)[0];
      await send({ type: 'lineup.set', teamId: team.id, lineup: { ...team.lineup, [slot]: reserve } }, owner(team));
      assert.equal(state.teams.find(t => t.id === team.id)!.lineup[slot], reserve);
      assert.ok(!state.rehearsalReady?.includes(manager.id));
    }
    assert.equal(state.draft.arrangedBy?.length, 4);
    assert.ok(state.teams.every(team => team.playerIds.length === 8 && Object.keys(team.lineup).length === 6));

    let saved: { teamId: string; playerId: string; lineup: Team['lineup'] } | undefined;
    for (const round of [1, 2, 3, 4]) {
      assert.equal(state.round, round);
      const matches = () => state.matchups.filter(m => m.round === round);
      assert.equal(matches().length, 16 / 2 ** round);
      if (round > 1) {
        // Take a surviving player from a defeated opponent off the bench.
        const alive = nflAlive(state, round - 1);
        const options = state.matchups.filter(m => m.round === round - 1).flatMap(m => {
          const team = state.teams.find(t => t.id === m.winnerTeamId)!;
          const player = m.capturedPlayerIds.map(id => players.get(id)!).find(p => alive.has(p.nflTeam) && !p.inactive);
          return player ? [{ team, player }] : [];
        });
        const inherited = round === 2 ? options.find(({ team }) => owner(team) !== admin) : options[0];
        if (round === 2) assert.ok(inherited, 'An invited manager must have a surviving transfer');
        if (inherited) {
          const { team, player } = inherited;
          const lineup = { ...team.lineup, [eligibleSlots(player)[0]]: player.id };
          const payload = await send({ type: 'lineup.set', teamId: team.id, lineup }, owner(team));
          if (round === 2) {
            saved = { teamId: team.id, playerId: player.id, lineup };
            await restart();
            const again = await json<CommandEnvelope>(await request('/api/commands' + query, owner(team), payload));
            assert.equal(again.duplicate, true);
            assert.equal(again.committedRevision, state.revision);
            assert.equal(again.state.revision, state.revision);
            assert.equal(again.viewerId, team.managerId);
            assert.deepEqual(again.state.teams.find(t => t.id === team.id)!.lineup, lineup);
            await blocked({ type: 'lineup.set', teamId: team.id, lineup: {} },
              friends.find(cookie => cookie !== owner(team))!, 403, 'FORBIDDEN');
          }
        }
      }
      assert.deepEqual(state.rehearsalReady ?? [], []);
      const active = new Set(state.teams.filter(team => team.eliminatedRound === null).map(team => team.managerId));
      // All managers press Ready from the very same view of the league.
      const previous = state.revision;
      const results = await Promise.all([...active].map(async manager =>
        json<CommandEnvelope>(await request('/api/commands' + query, sessions.get(manager)!, {
          commandId: randomUUID(), expectedRevision: previous, command: { type: 'rehearsal.ready', ready: true },
        }))));
      state = results.sort((a, b) => b.state.revision - a.state.revision)[0].state;
      assert.equal(state.revision, previous + active.size);
      for (const client of room) {
        const changes = [];
        for (let i = 0; i < active.size; i++) changes.push((await client.next<{ revision: number }>('changed')).revision);
        assert.deepEqual(changes.sort((a, b) => a - b), Array.from(active, (_, i) => previous + i + 1));
      }
      // An old tab cannot undo its own check-in or start the round using a stale review.
      for (const [actor, command] of [
        [sessions.get([...active][0])!, { type: 'rehearsal.ready', ready: false }],
        [admin, { type: 'rehearsal.play', stage: 'halftime' }],
      ] as const) {
        const conflict = await json<{ error: { code: string } }>(await request('/api/commands' + query, actor,
          { commandId: randomUUID(), expectedRevision: previous, command }), 409);
        assert.equal(conflict.error.code, 'REVISION_CONFLICT');
      }
      assert.deepEqual(new Set(state.rehearsalReady), active);
      await send({ type: 'rehearsal.play', stage: 'halftime' });
      const games = state.games.filter(g => g.round === round);
      assert.equal(games.length, [0, 6, 4, 2, 1][round]);
      assert.ok(games.every(g => g.status === 'live'));
      assert.ok(matches().every(m => m.status === 'provisional'));
      const away = await read(friends[1]);
      assert.deepEqual(away.state.games, state.games);
      assert.deepEqual(away.state.stats, state.stats);
      if (round === 1) {
        await restart();
        const team = state.teams.find(t => owner(t) !== admin)!;
        await blocked({ type: 'lineup.set', teamId: team.id, lineup: {} }, owner(team), 400, 'PLAYER_LOCKED');
        await blocked({ type: 'round.advance' }, admin, 400, 'ROUND_UNSETTLED');
        await blocked({ type: 'rehearsal.settle' }, admin, 400, 'RESULT_PROVISIONAL');
      }
      await send({ type: 'rehearsal.play', stage: 'final' });
      assert.ok(state.games.every(g => g.status === 'final' && g.boxScoreComplete));
      assert.ok(matches().every(m => m.status === 'ready' || m.status === 'tied'));
      const before = state;
      if (matches().some(m => m.status === 'ready')) await send({ type: 'rehearsal.settle' });
      for (const tied of matches().filter(m => m.status === 'tied')) {
        await send({ type: 'matchup.settle', matchupId: tied.id, winnerTeamId: tied.teamIds[0], reason: 'Rehearsal coin toss' });
      }
      for (const match of matches()) {
        assert.equal(match.status, 'settled');
        const result = computeMatchup(before, match.id);
        if (result.winnerTeamId) assert.equal(match.winnerTeamId, result.winnerTeamId);
        const loser = before.teams.find(t => match.teamIds.includes(t.id) && t.id !== match.winnerTeamId)!;
        assert.deepEqual(new Set(match.capturedPlayerIds), new Set(loser.playerIds));
        assert.equal(state.teams.find(t => t.id === loser.id)!.playerIds.length, 0);
        assert.equal(state.teams.find(t => t.id === match.winnerTeamId)!.playerIds.length, 8 * 2 ** round);
        const starters = match.lineupsAtSettlement!.map(lineup => Object.values(lineup)
          .reduce((sum, id) => sum + Math.round(100 * scorePlayer(state, id, round).total), 0) / 100);
        assert.deepEqual(match.scoreAtSettlement, starters);
      }
      await send({ type: 'round.advance' });
    }
    assert.equal(state.phase, 'archived');
    assert.equal(state.matchups.length, 15);
    assert.equal(state.games.length, 13);
    const champion = state.matchups.at(-1)!.winnerTeamId;
    assert.ok(champion);
    assert.ok(saved);
    const { teamId, playerId, lineup } = saved;
    await restart();
    for (const view of await Promise.all(cookies.map(read))) {
      assert.equal(view.state.phase, 'archived');
      assert.deepEqual(view.state.matchups, state.matchups);
      assert.equal(view.state.matchups.at(-1)!.winnerTeamId, champion);
      assert.deepEqual(view.state.teams.filter(t => !t.eliminatedRound).map(t => t.id), [champion]);
      assert.deepEqual(new Set(view.state.teams.find(t => t.id === champion)!.playerIds), drafted);
      const divisional = view.state.matchups.find(m => m.round === 2 && m.teamIds.includes(teamId))!;
      const side = divisional.teamIds.indexOf(teamId);
      assert.deepEqual(divisional.lineupsAtSettlement![side], lineup);
      assert.ok(view.state.matchups.some(m => m.round === 1 && m.winnerTeamId === teamId && m.capturedPlayerIds.includes(playerId)));
      assert.ok(Object.values(lineup).includes(playerId));
      assert.equal(scorePlayer(view.state, playerId, 2).provisional, false);
    }
  });
}
