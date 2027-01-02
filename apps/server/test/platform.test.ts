import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { Pool } from 'pg';
import { WebSocket } from 'ws';
import { lineupRoster, lineupResults, swappedLineup, randomBracketStart, sampleBoard, type FriendHistory, type SampleResult, type SampleRules, type SeasonDraft, type SeasonDraftCommand } from '@howieszn/domain';
import { fallbackField } from '../src/nfl-field.ts';
import { query, type Steps } from '../src/platform-db.ts';
import { PostgresLeagueStore } from '../src/postgres-store.ts';
import type { SampleScoreCommand } from '../src/season-draft.ts';
import type { SeasonDraftPlan } from '@howieszn/domain';
import { createServer, type ServerApplication } from '../src/server.ts';
import { LeagueStore, type LeagueEnvelope } from '../src/store.ts';

const databaseUrl = process.env.TEST_DATABASE_URL;
const start = Date.UTC(2026, 11, 15);
const week = 7 * 86_400_000;
const platform = '/api/platform';
const tournament = { mode: 'bracket', name: 'March bracket', year: 2027, capacity: 4 };
const season = { mode: 'season-long', name: 'Fall season', year: 2027, capacity: 8 };
const begin = { type: 'start', style: 'snake', seconds: 30, deadline: null, autoFinish: true } as const;
function queue(revision: number, assetIds: string[], expectedQueue: string[] = []): SeasonDraftCommand {
  return { type: 'queue', revision, assetIds, expectedQueue };
}
type RoomCommand = SeasonDraftCommand | SampleScoreCommand;
type DraftView = {
  draft: SeasonDraft | null; memberId: string | null; now: number; duplicate?: boolean;
  plan?: SeasonDraftPlan;
  results?: SampleResult[]; rules?: SampleRules;
};
type Link = { token: string; expiresAt: number };
type Game = {
  footballType?: string; playoffRound?: number; format?: string; picks?: number; rounds?: number; finals?: number;
  yourPick?: boolean; leagueId: string; year: number; open?: boolean; friendName?: string;
  pickDueAt?: number; draftAt?: number;
  id: string; name: string; mode: string; phase: string; count: number; href?: string;
  members?: { id: string; name: string }[]; inviteExpiresAt?: number;
};
type View = { role: string; name?: string; openings?: { id: string }[];
  groups: { id: string; name: string; social?: boolean; joined?: boolean; friendName?: string; seasons: Game[] }[] };

async function body<T>(response: Response, status = 200): Promise<T> {
  assert.equal(response.status, status, response.url);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return await response.json() as T;
}
function session(response: Response, secure = true) {
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  assert.match(cookie, /; HttpOnly\b/);
  if (secure) assert.match(cookie, /; Secure\b/);
  return cookie.split(';')[0];
}
async function denied(response: Response, status: number) {
  assert.equal(response.headers.has('set-cookie'), false);
  assert.deepEqual(Object.keys(await body<object>(response, status)), ['error']);
}
function games(view: View) { return view.groups.flatMap(group => group.seasons); }
function visible(view: View, role: string, ...modes: string[]) {
  assert.equal(view.role, role);
  assert.deepEqual(games(view).map(game => game.mode).sort(), modes.sort());
  if (!modes.length) assert.deepEqual(view.groups, []);
  for (const game of games(view)) {
    assert.equal(game.inviteExpiresAt, undefined);
    if (game.mode !== 'playoffs') {
      assert.equal(game.href, undefined);
      assert.equal(game.members?.length, game.count);
    }
  }
}

async function fixture(t: TestContext, { postgres = false, local = false, assets = false } = {}) {
  const staticDir = await mkdtemp(join(tmpdir(), 'howieszn-platform-'));
  await writeFile(join(staticDir, 'index.html'), '<title>Leagues</title>');
  if (assets) {
    await mkdir(join(staticDir, '.vite'));
    await mkdir(join(staticDir, 'assets'));
    await writeFile(join(staticDir, '.vite/manifest.json'), JSON.stringify({
      'index.html': { file: 'assets/football.js', imports: ['shared'] },
      'leagues.html': { file: 'assets/leagues.js', imports: ['shared'], dynamicImports: ['draft'] },
      shared: { file: 'assets/common.js', css: ['assets/common.css'], assets: ['assets/text.woff2'] },
      draft: { file: 'assets/draft.js' },
    }));
    for (const file of [...publicFiles, ...privateFiles]) await writeFile(join(staticDir, file), file);
  }
  const schema = 'howieszn_platform_' + randomUUID().replaceAll('-', '');
  const Origin = local ? 'http://localhost:5173' : 'https://friends.example.test';
  const credentials = { username: 'preview', password: randomBytes(32).toString('base64url') };
  let app: ServerApplication, base: string, time = start;
  const now = () => time;
  async function open() {
    const store = postgres ? await PostgresLeagueStore.open(databaseUrl!, { schema, now })
      : new LeagueStore(join(staticDir, 'test.sqlite'), { now });
    app = createServer({
      store, host: '127.0.0.1', port: 0, now,
      preview: local ? undefined : { ...credentials, allowedOrigins: [Origin], staticDir },
      nfl: {
        fallbackField, fetchField: async () => fallbackField(),
        fetchWeek: async () => ({ week: 15, games: [], stats: [] }),
        fetchScores: async () => ({ games: [], stats: [] }),
      },
    });
    base = 'http://127.0.0.1:' + (await app.listen()).port;
  }
  t.after(async () => {
    await app?.close();
    await rm(staticDir, { recursive: true, force: true });
    if (postgres) {
      const admin = new Pool({ connectionString: databaseUrl });
      try { await admin.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); }
      finally { await admin.end(); }
    }
  });
  await open();
  let admin = '';
  const signIn = (Cookie = '') => fetch(base + '/sign-in', {
    method: 'POST', headers: { Origin, Cookie }, redirect: 'manual', body: new URLSearchParams(credentials),
  });
  if (!local) {
    const login = await signIn();
    assert.equal(login.status, 303);
    admin = session(login);
  }
  const request = (path: string, Cookie = '', data?: unknown, origin: string | null = Origin, viewer?: string) =>
    fetch(base + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { ...(origin && { Origin: origin }), Cookie, 'Content-Type': 'application/json',
        ...(viewer && { 'X-Howieszn-Viewer': viewer }) },
      body: JSON.stringify(data),
    });
  const post = (data: unknown, cookie = '') => request(platform, cookie, data);
  function room(seasonId: string, cookie: string) {
    const target = { action: 'draft', seasonId };
    const read = () => post(target, cookie);
    const send = (commandId: string, command: RoomCommand) =>
      post({ ...target, commandId, command }, cookie);
    return {
      read, send,
      view: async () => body<DraftView>(await read()),
      submit: async (id: string, command: RoomCommand) => body<DraftView>(await send(id, command)),
    };
  }
  const view = async (cookie = '', joining = false) =>
    body<View>(await request(platform + (joining ? '?joining=1' : ''), cookie));
  const create = async (options: object) =>
    (await body<{ seasonId: string }>(await post({ action: 'create', ...options }, admin))).seasonId;
  const invite = async (seasonId: string) => body<Link>(await post({ action: 'invite', seasonId }, admin));
  const enroll = (token: string, name: string, cookie = '') => post({ action: 'join', token, name }, cookie);
  async function guest(token: string, name: string, seasonId: string) {
    const response = await enroll(token, name);
    const result = await body<{ seasonId: string; code: string }>(response);
    assert.equal(result.seasonId, seasonId);
    assert.ok(result.code);
    return { cookie: session(response, !local), code: result.code };
  }
  async function football() {
    const { id } = await body<{ id: string }>(await request('/api/leagues', admin, {
      name: 'Sundays', managerNames: ['Alex', 'Lee'],
    }), 201);
    const query = '?league=' + id;
    const { token } = await body<Link>(await request('/api/managers/group' + query, admin, {}));
    const claim = await request('/api/join' + query, '', { token, name: 'Lee' });
    assert.deepEqual(await body(claim), { ok: true });
    const manager = session(claim);
    const { state, viewerId } = await body<LeagueEnvelope>(await request('/api/league' + query, manager));
    assert.equal(state.fixture, false);
    assert.equal(viewerId, 'jordan');
    return { id, manager, query, viewerId };
  }
  async function noFootball(cookie: string, query: string) {
    const response = await request('/api/league' + query, cookie);
    assert.ok([401, 403].includes(response.status));
    await denied(response, response.status);
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/events' + query, { headers: { Origin, Cookie: cookie } });
    try {
      const [req, res] = await once(ws, 'unexpected-response', { signal: AbortSignal.timeout(4000) });
      res.resume();
      req.destroy();
      assert.ok([401, 403].includes(res.statusCode));
    } finally { if (ws.readyState === WebSocket.OPEN) ws.terminate(); }
  }
  return {
    admin, signIn, request, post, view, create, invite, enroll, guest, football, noFootball, room,
    restart: async () => { await app.close(); await open(); },
    upgradeFromV12: async () => {
      // Reproduce a pre-plan installation in this disposable test database.
      await app.store.platformTransaction!((function* (): Steps<void> {
        yield query('DROP TABLE season_draft_plans');
      })());
      await app.close();
      await open();
    },
    upgradeFromV10: async () => {
      await app.store.platformTransaction!((function* (): Steps<void> {
        yield query('DROP TABLE season_progress');
        yield query(postgres ? 'DELETE FROM schema_migrations WHERE version>=11' : 'PRAGMA user_version=10');
      })());
      await app.close();
      await open();
    },
    upgradeFromV9: async () => {
      // Disposable fixture with active group permissions on the v9 platform.
      await app.store.platformTransaction!((function* (): Steps<void> {
        yield query('DROP TABLE season_progress');
        yield query('DROP TABLE league_archives');
        yield query(postgres ? 'DELETE FROM schema_migrations WHERE version>=10' : 'PRAGMA user_version=9');
      })());
      await app.close();
      await open();
    },
    upgradeFromV8: async () => {
      // Only this fixture's disposable database. Retain every v8 table and
      // row, including active guest sessions, NFL links and saved drafts.
      await app.store.platformTransaction!((function* (): Steps<void> {
        yield query('DROP TABLE season_progress');
        yield query('DROP TABLE league_archives');
        yield query('DROP TABLE friend_openings');
        yield query('DROP TABLE group_friends');
        yield query('DROP TABLE friend_groups');
        yield query(postgres ? 'DELETE FROM schema_migrations WHERE version>=9' : 'PRAGMA user_version=8');
      })());
      await app.close();
      await open();
    },
    advance: (ms: number) => { time += ms; },
  };
}

for (const postgres of [false, true]) {
  const engine = postgres ? 'PostgreSQL' : 'SQLite';
  const options = { skip: postgres && !databaseUrl ? 'Set TEST_DATABASE_URL for PostgreSQL.' : false };

  test(engine + ' an editable slow draft plan survives restart without locking invitations or auto-starting', options, async t => {
    const { admin, create, invite, guest, room, upgradeFromV12, restart, advance, view } = await fixture(t, { postgres });
    const seasonId = await create({ ...season, groupName: 'Friends', capacity: 2 });
    const other = await create(tournament);
    const { token } = await invite(seasonId);
    const leeCookie = (await guest(token, 'Lee', seasonId)).cookie;
    const lee = room(seasonId, leeCookie);
    const host = room(seasonId, admin);
    await upgradeFromV12();
    const settings = { style: 'snake', seconds: 7200, deadline: null, autoFinish: true, seasonFormat: 'lineup',
      scheduledAt: start + 60_000, quietHours: { start: '23:00', end: '02:00', timeZone: 'UTC' } } as const;
    const plan = { type: 'plan', revision: 0, ...settings } as const;
    await denied(await lee.send('save', plan), 403);
    await denied(await host.send('bad', { ...plan, quietHours: { ...settings.quietHours, end: '25:00' } }), 400);
    await denied(await host.send('past', { ...plan, scheduledAt: start }), 409);
    await denied(await host.send('fast', { ...plan, seconds: 30 }), 409);
    const copies = await Promise.all([host.submit('save', plan), host.submit('save', plan)]);
    assert.deepEqual(copies.map(r => r.duplicate).sort(), [false, true]);
    assert.deepEqual(copies[0].plan, { revision: 1, ...settings });
    assert.equal(games(await view(leeCookie)).find(g => g.id === seasonId)?.draftAt, settings.scheduledAt);
    assert.equal(copies[0].draft, null);
    assert.equal((await room(other, admin).view()).plan, undefined);
    const kimCookie = (await guest(token, 'Kim', seasonId)).cookie;
    await denied(await room(other, kimCookie).read(), 403);
    await denied(await host.send('save', { ...plan, seconds: 3600 }), 409);
    await denied(await host.send('stale', plan), 409);
    const updated = await host.submit('edit', { ...plan, revision: 1, seconds: 3600 });
    assert.deepEqual(updated.plan, { ...settings, seconds: 3600, revision: 2 });
    await restart();
    advance(120_000);
    assert.equal(games(await view(admin)).find(g => g.id === seasonId)?.phase, 'lobby');
    assert.deepEqual((await lee.view()).plan, updated.plan);
    assert.deepEqual((await host.submit('save', plan)).plan, updated.plan);
    const kickoff = { type: 'start', ...settings, seconds: 3600, planRevision: 2 } as const;
    await denied(await host.send('start', begin), 409);
    await denied(await host.send('start', { ...kickoff, planRevision: 1 }), 409);
    await denied(await host.send('save', kickoff), 409);
    const live = await host.submit('start', kickoff);
    assert.equal(live.plan, undefined);
    assert.equal(live.draft!.scheduledAt, settings.scheduledAt);
    assert.deepEqual(live.draft!.quietHours, settings.quietHours);
    assert.equal(live.draft!.turnEndsAt, start + 3 * 3_600_000);
    const cards = await Promise.all([leeCookie, kimCookie].map(async c => games(await view(c)).find(g => g.id === seasonId)!));
    assert.ok(cards.every(card => card.draftAt === undefined));
    assert.deepEqual(cards.filter(card => card.yourPick).map(card => card.pickDueAt), [live.draft!.turnEndsAt]);
    assert.equal(cards.filter(card => card.pickDueAt != null).length, 1);
    assert.equal(games(await view(admin)).find(g => g.id === seasonId)?.pickDueAt, undefined);
    await denied(await host.send('late', { ...plan, revision: 2, scheduledAt: null }), 409);
    assert.equal((await host.submit('save', plan)).duplicate, true);
    await restart();
    advance(3_600_000);
    assert.deepEqual((await host.view()).draft, live.draft);
    advance(2 * 3_600_000);
    assert.deepEqual((await lee.view()).draft!.picks.map(p => p.at), [start + 3 * 3_600_000]);
  });

  test(engine + ' bracket plans require a confirmed commissioner start to Autopick and leave random deals instant', options, async t => {
    const { admin, create, invite, guest, room, restart } = await fixture(t, { postgres });
    for (const random of [false, true]) {
      const id = await create({ ...tournament, capacity: 2, name: random ? 'Random' : 'Ranked' });
      const host = room(id, admin);
      const { token } = await invite(id);
      const lee = room(id, (await guest(token, 'Lee', id)).cookie);
      const auto = { ...begin, seconds: 0, autopick: true } as const;
      const plan = { ...auto, type: 'plan', revision: 0 } as const;
      assert.equal((await host.submit('plan', plan)).draft, null);
      const confirm = { ...auto, planRevision: 1, confirmAutopick: true } as const;
      await denied(await host.send('start', confirm), 409);
      await guest(token, 'Kim', id);
      await denied(await lee.send('start', confirm), 403);
      await denied(await host.send('start', { ...auto, planRevision: 1 }), 409);
      const command = random ? { ...randomBracketStart, planRevision: 1 } : confirm;
      const { draft } = await host.submit('start', command);
      assert.equal(draft!.status, 'complete');
      assert.equal(draft!.picks.length, 64);
      assert.ok(draft!.picks.every(p => p.source === (random ? 'random' : 'auto')));
      await restart();
      assert.deepEqual((await host.submit('start', command)).draft, draft);
    }
  });

  test(engine + ' bracket play-ins are commissioner-only, keep the original slots and survive a retry after restart', options, async t => {
    const { admin, create, invite, guest, view, room, restart } = await fixture(t, { postgres });
    const id = await create(tournament);
    const { token } = await invite(id);
    const { cookie } = await guest(token, 'Lee', id);
    for (const name of ['Kim', 'Jo', 'Sam']) await guest(token, name, id);
    const host = room(id, admin), player = room(id, cookie);
    const { draft } = await host.submit('assign', randomBracketStart);
    const { revision, picks } = draft!;
    const east = { gameId: 'play-in-slot-61', homeScore: 70, awayScore: 73 };
    const cmd = { type: 'result', rules: 'spread', revision, ...east } as const;
    await denied(await player.send('mine', cmd), 403);
    await denied(await host.send('skip', { ...cmd, gameId: 'bracket-1-1' }), 409);
    await denied(await host.send('tie', { ...cmd, homeScore: 73 }), 409);
    const results = await Promise.all([host.submit('one', cmd), host.submit('two', cmd)]);
    assert.deepEqual(results.map(r => r.duplicate).sort(), [false, true]);
    assert.equal(games(await view(cookie))[0].finals, 0);
    await restart();
    const retry = await host.submit('one', cmd);
    assert.equal(retry.duplicate, true);
    assert.equal(retry.draft!.revision, revision + 1);
    assert.deepEqual(retry.results, [east]);
    const joined = await player.view();
    const board = sampleBoard(joined.draft!, joined.results!, joined.rules!);
    assert.equal(board.games[0].away!.name, 'Summit Tech');
    assert.equal(board.games[0].away!.memberId, picks.find(p => p.assetId === 'slot-61')!.memberId);
    await denied(await host.send('alter', { ...cmd, revision: revision + 1, homeScore: 80 }), 409);
    await denied(await host.send('stale', { ...cmd, gameId: 'play-in-slot-62' }), 409);
    const final = await host.submit('open', { ...cmd, gameId: 'bracket-1-1', rules: 'outright', revision: revision + 1 });
    assert.equal(final.rules, 'outright');
    assert.deepEqual(final.draft!.picks, picks);
    assert.equal(games(await view(cookie))[0].finals, 1);
    assert.equal((await host.submit('repeat', cmd)).duplicate, true);
    await denied(await host.send('rule', { ...cmd, gameId: 'bracket-1-2', revision: revision + 2 }), 409);
  });

  test(engine + ' random bracket locks one draw, including concurrent requests and retries after a restart', options, async t => {
    const { admin, create, invite, guest, view, post, room, restart } = await fixture(t, { postgres });
    const seasonId = await create({ ...tournament, friendGroupName: 'Friends' });
    const { token } = await invite(seasonId);
    const { cookie } = await guest(token, 'Lee', seasonId);
    const host = room(seasonId, admin), manager = room(seasonId, cookie);
    await denied(await host.send('tooSoon', randomBracketStart), 409);
    for (const name of ['Kim', 'Jo', 'Sam']) await guest(token, name, seasonId);
    await denied(await manager.send('manager', randomBracketStart), 403);
    for (const extra of [{ seed: 5 }, { seasonFormat: 'lineup' }, { assignment: 'fixed' }, { picks: [] }]) {
      await denied(await post({ action: 'draft', seasonId, commandId: 'bypass', command: { ...randomBracketStart, ...extra } }, admin), 400);
    }
    await denied(await host.send('wrongGame', { ...begin, seasonFormat: 'lineup' }), 400);
    const attempts = await Promise.all([host.submit('assign', randomBracketStart), host.submit('assign', randomBracketStart)]);
    assert.deepEqual(attempts.map(a => a.duplicate).sort(), [false, true]);
    const draft = attempts[0].draft!;
    assert.equal(draft.assignment, 'random');
    assert.equal(draft.status, 'complete');
    assert.deepEqual(draft, attempts[1].draft);
    assert.deepEqual(draft.picks, (await manager.view()).draft!.picks);
    assert.equal(new Set(draft.picks.map(p => p.assetId)).size, 64);
    for (const seat of draft.members) assert.equal(draft.picks.filter(p => p.memberId === seat.id).length, 16);
    await denied(await host.send('reroll', randomBracketStart), 409);
    const scored = await host.submit('score', { type: 'result', rules: 'spread', revision: draft.revision,
      gameId: 'bracket-1-2', homeScore: 80, awayScore: 77 });
    const game = sampleBoard(draft, scored.results!, 'spread').games[1];
    assert.equal(game.ownerId, game.away!.memberId);
    await restart();
    const replay = await host.submit('assign', randomBracketStart);
    assert.equal(replay.duplicate, true);
    assert.deepEqual(replay.draft!.picks, draft.picks);
    assert.deepEqual(replay.results, scored.results);
    const [summary] = games(await view(cookie));
    assert.deepEqual([summary.format, summary.picks, summary.finals], ['random', 64, 1]);
    assert.doesNotMatch(JSON.stringify(summary), /assetId|scorebook|queues/);
  });

  test(engine + ' free agents change hands once per command, including two managers racing and a retry after restart', options, async t => {
    const { admin, create, invite, guest, room, post, restart } = await fixture(t, { postgres });
    const id = await create({ ...season, capacity: 2 });
    const { token } = await invite(id);
    const lee = await guest(token, 'Lee', id), mina = await guest(token, 'Mina', id);
    const host = room(id, admin), members = [room(id, lee.cookie), room(id, mina.cookie)];
    const setup = { ...begin, seconds: 0, autopick: true, seasonFormat: 'lineup', pickups: 'free' } as const;
    await denied(await host.send('wrong-format', { ...begin, pickups: 'free' }), 400);
    await host.submit('plan', { ...setup, type: 'plan', revision: 0 });
    assert.equal((await members[0].view()).plan?.pickups, 'free');
    const { draft } = await host.submit('start', { ...setup, planRevision: 1, confirmAutopick: true });
    assert.ok(draft?.lineupSeason);
    assert.equal(draft.pickups, 'free');
    const asset = draft.assets.find(a => !draft.picks.some(p => p.assetId === a.id))!;
    const moves = await Promise.all(members.map(async player => {
      const memberId = (await player.view()).memberId!;
      const starters = Object.values(draft.lineupSeason!.lineups[memberId]);
      const dropId = lineupRoster(draft, memberId).find(p => !starters.includes(p.id))!.id;
      return { type: 'pickup', revision: draft.revision, memberId, addId: asset.id, dropId, week: 1 } as const;
    }));
    await denied(await host.send('impersonate', moves[0]), 403);
    await denied(await members[1].send('wrong-seat', moves[0]), 409);
    await denied(await members[0].send('other-season', { ...moves[0], memberId: 'old-season-seat' }), 409);
    await denied(await post({ action: 'draft', seasonId: id, commandId: 'forge',
      command: { ...moves[0], lineup: draft.lineupSeason.lineups[moves[0].memberId] } }, lee.cookie), 400);
    await denied(await members[0].send('not-admin', { type: 'pickup-policy', revision: draft.revision, week: 1, pickups: 'off' }), 403);
    const race = await Promise.all(members.map((player, i) => player.send('race', moves[i])));
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
    const winner = race.findIndex(r => r.ok), loser = 1 - winner;
    const saved = (await body<DraftView>(race[winner])).draft!;
    assert.equal(saved.lineupSeason!.transactions?.length, 1);
    assert.ok(lineupRoster(saved, moves[winner].memberId).some(p => p.id === asset.id));
    await denied(await members[loser].send('retry', { ...moves[loser], revision: saved.revision }), 409);
    const locked = await host.submit('week-1', { type: 'simulate', revision: saved.revision, week: 1 });
    await restart();
    const again = await members[winner].submit('race', moves[winner]);
    assert.equal(again.duplicate, true);
    assert.equal(again.draft!.lineupSeason!.transactions!.length, 1);
    assert.deepEqual(again.draft!.lineupSeason!.weeks, locked.draft!.lineupSeason!.weeks);
    await denied(await members[winner].send('race', { ...moves[winner], addId: 'other' }), 409);
    const next = await host.submit('off', { type: 'pickup-policy', revision: again.draft!.revision, week: 2, pickups: 'off' });
    await denied(await members[loser].send('off', { ...moves[loser], revision: next.draft!.revision,
      week: 2, addId: moves[winner].dropId }), 409);
    const recovered = await post({ action: 'recover', code: [lee, mina][winner].code });
    const restored = (await room(id, session(recovered)).view()).draft!;
    assert.equal(restored.pickups, 'off');
    assert.deepEqual(restored.lineupSeason, again.draft!.lineupSeason);
  });

  test(engine + ' full lineup scores once from owned starters, with opt-in history and frozen weeks', options, async t => {
    const { admin, create, invite, guest, view, post, room, restart, advance } = await fixture(t, { postgres });
    const seasonId = await create({ ...season, capacity: 4, friendGroupName: 'Sundays' });
    const { token } = await invite(seasonId), host = room(seasonId, admin);
    const cookies: string[] = [];
    for (const name of ['Lee', 'Mina', 'Ren', 'Casey']) {
      advance(1);
      const { cookie } = await guest(token, name, seasonId);
      cookies.push(cookie);
      await body(await post({ action: 'follow', seasonId }, cookie));
    }
    const lee = room(seasonId, cookies[0]), mina = room(seasonId, cookies[1]);
    const groupId = (await view(cookies[0])).groups[0].id;
    const history = async () => body<FriendHistory>(await post({ action: 'history', groupId }, cookies[0]));
    await denied(await host.send('wrongGame', randomBracketStart), 400);
    await host.submit('start', { ...begin, seasonFormat: 'lineup', deadline: start + 5000 });
    const [live] = games(await view(cookies[0]));
    assert.deepEqual([live.format, live.phase, live.picks, live.rounds], ['lineup', 'running', 0, 8]);
    advance(5000);
    const [done] = games(await view(cookies[0]));
    assert.deepEqual([done.phase, done.picks, done.finals], ['complete', 32, 0]);
    assert.doesNotMatch(JSON.stringify(done), /lineups|assetId|queues|scorebook/);
    const { draft, memberId } = await lee.view();
    assert.ok(draft?.lineupSeason && memberId);
    const starters = Object.values(draft.lineupSeason.lineups[memberId]);
    const reserveId = lineupRoster(draft, memberId).find(p => !starters.includes(p.id))!.id;
    const starterId = starters.find(id => swappedLineup(draft, memberId, id, reserveId))!;
    const swap = { type: 'swap', week: 1, revision: draft.revision, starterId, reserveId } as const;
    await denied(await host.send('swap', swap), 403);
    await denied(await mina.send('swap', swap), 409);
    await denied(await lee.send('ahead', { ...swap, week: 2 }), 409);
    const updated = await lee.submit('swap', swap);
    const revision = updated.draft!.revision;
    assert.equal(revision, draft.revision + 1);
    const sim = { type: 'simulate', revision, week: 1 } as const;
    await denied(await lee.send('score', sim), 403);
    await denied(await host.send('stale', { ...sim, revision: draft.revision }), 409);
    await denied(await host.send('manual', { type: 'result', rules: 'outright', revision,
      gameId: 'week-1-1', homeScore: 10, awayScore: 20 }), 409);
    await denied(await post({ action: 'draft', seasonId, commandId: 'inject', command: { ...sim, scores: {} } }, admin), 400);
    const first = await host.submit('score', sim);
    assert.deepEqual(first.results, lineupResults(first.draft!));
    assert.equal(first.results!.length, 2);
    const locked = first.draft!.lineupSeason!.weeks[0];
    assert.ok(Object.values(locked.lineups[memberId]).includes(reserveId));
    assert.ok(!Object.values(locked.lineups[memberId]).includes(starterId));
    await restart();
    const replay = await host.submit('score', sim);
    assert.equal(replay.duplicate, true);
    assert.deepEqual(replay.results, first.results);
    assert.equal((await lee.submit('swap', swap)).duplicate, true);
    await denied(await host.send('twice', { ...sim, revision: replay.draft!.revision }), 409);
    const next = await lee.submit('back', { ...swap, revision: replay.draft!.revision, week: 2, starterId: reserveId, reserveId: starterId });
    assert.deepEqual(next.draft!.lineupSeason!.weeks[0], locked);
    assert.deepEqual(next.results, first.results);
    assert.equal((await history()).all.rivalries.flatMap(r => r.meetings).length, 2);
    assert.equal(games(await view(cookies[0]))[0].finals, 2);
    await body(await post({ action: 'remove', seasonId, memberId, draftStarted: true }, admin));
    await denied(await lee.send('back', swap), 403);
    assert.deepEqual(games(await view(cookies[0])), []);
  });

  test(engine + ' v10 upgrade backfills quick draft progress and existing finals without changing the save', options, async t => {
    const { admin, create, invite, guest, view, room, upgradeFromV10, advance } = await fixture(t, { postgres });
    const seasonId = await create({ ...season, capacity: 2, groupName: 'Fall' });
    const { token } = await invite(seasonId);
    const { cookie } = await guest(token, 'Lee', seasonId);
    await guest(token, 'Casey', seasonId);
    const host = room(seasonId, admin);
    await host.submit('start', { ...begin, deadline: start + 5000 });
    advance(5000);
    const { draft } = await host.view();
    const original = await host.submit('first', { type:'result', rules:'outright', revision:draft!.revision,
      gameId:'week-1-1', homeScore:72, awayScore:87 });
    await upgradeFromV10();
    const restored = await host.view();
    assert.deepEqual(restored.draft, original.draft);
    assert.deepEqual(restored.results, original.results);
    const [summary] = games(await view(cookie));
    assert.deepEqual([summary.format, summary.picks, summary.rounds, summary.finals], ['quick', 6, 3, 1]);
    await host.submit('next', { type:'result', rules:'outright', revision:restored.draft!.revision,
      gameId:'week-2-1', homeScore:89, awayScore:80 });
    assert.equal(games(await view(cookie))[0].finals, 2);
  });

  test(engine + ' league archives survive v9 upgrade, renewal and restart, while staying private to the commissioner', options, async t => {
    const { admin, create, view, invite, guest, post, restart, upgradeFromV9, football } = await fixture(t, { postgres });
    const original = await football();
    const seasonId = await create({ ...season, friendGroupName: 'Friends' });
    const group = (await view(admin)).groups.find(g => g.social)!;
    const leagueId = group.seasons[0].leagueId;
    const otherId = await create({ ...season, name: 'Other', groupId: group.id });
    const bracketId = await create({ ...tournament, groupId: group.id });
    const manager = (await guest((await invite(seasonId)).token, 'Jules', seasonId)).cookie;
    const visitor = (await guest((await invite(bracketId)).token, 'Taylor', bracketId)).cookie;
    await body(await post({ action: 'follow', seasonId }, manager));
    await body(await post({ action: 'open', seasonId: otherId }, admin));
    await upgradeFromV9();
    assert.equal((await view(manager)).openings?.[0].id, otherId);
    const list = games(await view(admin));
    const other = list.find(s => s.id === otherId)!.leagueId;
    const bracket = list.find(s => s.id === bracketId)!.leagueId;
    const row = { team: 'Badgers', opponent: 'Falcons', year: 2025, week: 3, pointsFor: 80.135, pointsAgainst: 83, source: 'Archive 2025' };
    const read = {action:'archive', leagueId};
    const save = {action:'archive-import', leagueId, revision:0, rows:[row]};
    const undo = {action:'archive-undo', leagueId, revision:1, batchId:1};
    const empty = { revision: 0, batches: [] };
    const saved = { revision: 1, batches: [{id:1, rows:[row]}] };
    for (const id of [bracket, original.id, seasonId]) {
      await denied(await post({...read, leagueId:id}, admin), 404);
      await denied(await post({...save, leagueId:id}, admin), 404);
    }
    await denied(await post({...save, rows:[{...row, rawHtml:'not a score'}]}, admin), 400);
    await denied(await post({...save, revision:'0'}, admin), 400);
    await denied(await post({...save, accountId:'unknown'}, admin), 400);
    assert.deepEqual(await body(await post(read, admin)), empty);
    const attempts = await Promise.all([post(save, admin), post(save, admin)]);
    assert.deepEqual(attempts.map(r => r.status).sort(), [200,409]);
    assert.deepEqual(await body(attempts.find(r=>r.ok)!), saved);
    await body(await post({action:'renew', leagueId, year:2028, capacity:12}, admin));
    await restart();
    for (const cookie of [visitor, manager, original.manager]) {
      for (const command of [read, save, undo]) await denied(await post(command, cookie), 403);
      assert.doesNotMatch(JSON.stringify(await view(cookie)), /Badgers|Archive 2025/);
    }
    const social = await body<FriendHistory>(await post({action:'history', groupId:group.id}, manager));
    assert.deepEqual(social.all, {records:[], rivalries:[], titles:[]});
    assert.deepEqual(await body(await post({...read, leagueId:other}, admin)), empty);
    const duplicate = {...save, revision:1};
    assert.deepEqual(await body(await post(duplicate, admin)), saved);
    await denied(await post({...duplicate, rows:[{...row, week:4}, {...row, pointsAgainst:90}]}, admin), 409);
    assert.deepEqual(await body(await post(read, admin)), saved);
    await denied(await post({...undo, batchId:2}, admin), 409);
    assert.deepEqual(await body(await post(undo, admin)), {revision:2, batches:[]});
    await denied(await post(save, admin), 409);
    await denied(await post(undo, admin), 409);
    await restart();
    assert.deepEqual(await body(await post(read, admin)), {revision:2, batches:[]});
  });

  test(engine + ' v11 migration preserves v8 seats, drafts and links without inferring a friend group', options, async t => {
    const { admin, football, create, invite, guest, enroll, view, post, room, upgradeFromV8 } = await fixture(t, { postgres });
    const { id: groupId, manager } = await football();
    const seasonId = await create({ ...season, capacity: 2, groupId });
    const { token } = await invite(seasonId);
    await body(await enroll(token, 'Lee', manager));
    const { cookie } = await guest(token, 'Kim', seasonId);
    const { draft } = await room(seasonId, admin).submit('start', begin);
    const other = await create({ ...tournament, groupId });
    const preview = { action: 'preview', token: (await invite(other)).token };
    const players = await Promise.all([view(manager), view(cookie)]);
    await upgradeFromV8();
    assert.deepEqual(await Promise.all([view(manager), view(cookie)]), players);
    assert.deepEqual((await room(seasonId, admin).view()).draft, draft);
    assert.deepEqual(await body(await post(preview)), { groupName: 'Sundays', ...tournament, count: 0, joined: false });
    await denied(await post({ action: 'follow', seasonId }, manager), 403);
    await denied(await post({ action: 'history', groupId }, admin), 403);
    await denied(await post({ action: 'open', seasonId: other }, admin), 404);
  });

  test(engine + ' league renewal keeps a single game and private history without requiring a friend group', options, async t => {
    const { admin, football, create, invite, guest, view, post, restart } = await fixture(t, { postgres });
    const legacy = await football();
    assert.equal(games(await view(legacy.manager))[0].leagueId, legacy.id);
    const seasonId = await create(tournament);
    const { cookie } = await guest((await invite(seasonId)).token, 'Jo', seasonId);
    const [group] = (await view(cookie)).groups;
    const [{ leagueId }] = group.seasons;
    assert.ok(leagueId && leagueId !== group.id && leagueId !== seasonId);
    assert.equal(group.social, undefined);
    await denied(await post({ action: 'follow', seasonId }, cookie), 403);
    await denied(await post({ action: 'open', seasonId }, admin), 404);
    await denied(await post({ action: 'history', groupId: group.id }, admin), 403);
    const renewal = { action: 'renew', leagueId, capacity: 8, year: 2028 };
    await denied(await post(renewal, cookie), 403);
    await denied(await post({ ...renewal, mode: 'season-long' }, admin), 400);
    await denied(await post({ ...renewal, capacity: 3 }, admin), 400);
    await denied(await post({ ...renewal, leagueId: legacy.id }, admin), 404);
    await denied(await post({ ...renewal, leagueId: seasonId }, admin), 404);
    const attempts = await Promise.all([post(renewal, admin), post(renewal, admin)]);
    assert.deepEqual(attempts.map(result => result.status).sort(), [200, 409]);
    await restart();
    assert.deepEqual(games(await view(admin)).filter(g => g.leagueId === leagueId).map(g => [g.year, g.mode, g.count]),
      [[2028, 'bracket', 0], [2027, 'bracket', 1]]);
    assert.deepEqual(games(await view(cookie)).map(g => g.id), [seasonId]);
    assert.equal((await view(cookie)).openings, undefined);
  });

  test(engine + ' opt-in friends can join an opened lobby once without exposing a roster, other groups or removed seats', options, async t => {
    const { admin, create, invite, guest, view, room, post, restart } = await fixture(t, { postgres });
    const groupName = 'Friends';
    const first = await create({ ...tournament, friendGroupName: groupName });
    const { token } = await invite(first);
    const { cookie } = await guest(token, 'Jo', first);
    const { cookie: kim } = await guest(token, 'Kim', first);
    const { cookie: sam } = await guest(token, 'Sam', first);
    const [group] = (await view(cookie)).groups;
    const groupId = group.id;
    assert.equal(group.social, true);
    assert.equal(group.joined, false);
    assert.equal(group.seasons[0].friendName, 'Jo');
    await denied(await post({ action: 'create', ...tournament, groupId, name: ' MARCH  Bracket ', year: 2028 }, admin), 409);
    await denied(await post({ action: 'create', ...tournament, groupId, friendGroupName: 'Ambiguous' }, admin), 400);
    const seasonId = await create({ ...season, groupId, capacity: 2 });
    const unrelated = await create({ ...season, friendGroupName: groupName });
    const follow = { action: 'follow', seasonId: first };
    const enroll = { action: 'enroll', seasonId, name: 'Jo B' };
    const open = { action: 'open', seasonId };
    await denied(await post(follow), 403);
    await denied(await post(follow, admin), 403);
    await denied(await post(open, cookie), 403);
    await denied(await post({ action: 'follow', seasonId }, cookie), 403);
    await body(await post(follow, cookie));
    await body(await post(follow, cookie));
    await denied(await post(enroll, cookie), 403);
    await body(await post({ ...open, seasonId: unrelated }, admin));
    await body(await post(open, admin));
    await body(await post(open, admin));
    assert.equal(games(await view(admin)).find(game => game.id === seasonId)?.open, true);
    await restart();
    const before = await view(cookie);
    assert.equal(before.groups[0].joined, true);
    assert.equal(before.groups[0].friendName, 'Jo');
    assert.deepEqual(before.openings, [{ id: seasonId, groupId, groupName, ...season, capacity: 2, count: 0,
      leagueId: games(await view(admin)).find(game => game.id === seasonId)!.leagueId }]);
    assert.deepEqual(games(before).map(game => game.id), [first]);
    await denied(await room(seasonId, cookie).read(), 403);
    await denied(await post({ ...enroll, seasonId: unrelated }, cookie), 403);
    assert.equal((await view(kim)).openings, undefined);
    for (const viewer of [admin, '', kim]) await denied(await post(enroll, viewer), 403);
    await body(await post({ action: 'close', seasonId }, admin));
    await denied(await post(enroll, cookie), 403);
    await body(await post(open, admin));
    const attempts = await Promise.all([post(enroll, cookie), post(enroll, cookie)]);
    for (const response of attempts) {
      assert.equal(response.headers.has('set-cookie'), false);
      assert.deepEqual(await body(response), { seasonId });
    }
    assert.equal((await view(cookie)).openings, undefined);
    await body(await post(follow, kim));
    await body(await post(follow, sam));
    await denied(await post(enroll, kim), 409);
    const claim = (name: string, viewer: string) => post({ ...enroll, name }, viewer);
    const seats = await Promise.all([claim('Kim', kim), claim('Sam', sam)]);
    assert.deepEqual(seats.map(result => result.status).sort(), [200, 409]);
    const memberId = (await room(seasonId, cookie).view()).memberId;
    await body(await post({ action: 'remove', seasonId, memberId }, admin));
    assert.equal((await view(cookie)).groups[0].joined, true);
    assert.equal((await view(cookie)).openings, undefined);
    await denied(await post(enroll, cookie), 403);
    await denied(await room(seasonId, cookie).read(), 403);
  });

  test(engine + ' shared records use consenting group identities and withdraw immediately without altering results', options, async t => {
    const { admin, create, invite, guest, football, enroll, view, room, advance, post, restart } = await fixture(t, { postgres });
    const { manager } = await football();
    const first = await create({ ...season, capacity: 2, friendGroupName: 'Friends' });
    const { token } = await invite(first);
    await body(await enroll(token, 'Lee', manager));
    advance(1);
    const { cookie } = await guest(token, 'Kim', first);
    const [group] = (await view(cookie)).groups;
    const groupId = group.id;
    const shared = { action: 'history', groupId };
    const results = async (actor: string) => body<FriendHistory>(await post(shared, actor));
    const follow = { action: 'follow', seasonId: first };
    const second = (await body<{ seasonId: string }>(await post({ action: 'renew', leagueId: group.seasons[0].leagueId,
      year: 2028, capacity: 2 }, admin))).seasonId;
    await body(await post({ action: 'open', seasonId: second }, admin));
    await body(await post(follow, manager));
    await body(await post(follow, cookie));
    await body(await post({ action: 'enroll', seasonId: second, name: 'Other Lee' }, manager));
    await body(await post({ action: 'enroll', seasonId: second, name: 'Other Kim' }, cookie));
    const third = await create({ ...tournament, groupId });
    const { cookie: outsider } = await guest((await invite(third)).token, 'Lee', third);
    await denied(await post(shared, outsider), 403);
    await denied(await post(shared), 403);
    for (const id of [first, second]) await room(id, admin).submit('start', { ...begin, deadline: start + 5000 });
    await denied(await post({ action: 'open', seasonId: second }, admin), 409);
    await denied(await post({ action: 'enroll', seasonId: second, name: 'Lee' }, manager), 403);
    advance(5000);
    for (const id of [first, second]) {
      const host = room(id, admin);
      await host.submit('final', { type: 'result', rules: 'outright', revision: (await host.view()).draft!.revision,
        gameId: 'week-1-1', homeScore: 105, awayScore: 92 });
    }
    const before = await results(manager);
    assert.deepEqual(before.all.records.map(row => row.name).sort(), ['Kim', 'Lee']);
    assert.deepEqual(before.all.rivalries[0].meetings.map(game => game.year), [2028, 2027]);
    const text = JSON.stringify(before);
    assert.doesNotMatch(text, /Other Lee|Other Kim|queues|picks|account|session|invite|memberId/);
    for (const id of [first, second]) assert.ok(!text.includes((await room(id, cookie).view()).memberId!));
    await restart();
    assert.deepEqual(await results(cookie), before);
    assert.deepEqual(await results(admin), before);
    await body(await post({ action: 'unfollow', groupId }, cookie));
    await denied(await post(shared, cookie), 403);
    assert.deepEqual((await results(manager)).all.records.map(row => row.name), ['Lee']);
    assert.deepEqual((await results(manager)).all.rivalries, []);
    await body(await post(follow, cookie));
    for (const id of [first, second]) {
      const memberId = (await room(id, cookie).view()).memberId;
      await body(await post({ action: 'remove', seasonId: id, memberId, draftStarted: true }, admin));
      assert.equal((await room(id, manager).view()).results!.length, 1);
      if (id === first) assert.equal((await results(cookie)).all.rivalries[0].meetings.length, 1);
    }
    await denied(await post(shared, cookie), 403);
    assert.deepEqual((await results(manager)).all.rivalries, []);
  });

  test(engine + ' a pick retry after switching games and reconnecting stays in its original season', options, async t => {
    const { admin, football, create, invite, enroll, guest, request, noFootball, room, restart, advance } =
      await fixture(t, { postgres });
    const { id: groupId, manager, query } = await football();
    const snapshot = async () => (await body<LeagueEnvelope>(await request('/api/league' + query, manager))).state;
    const original = await snapshot();
    const march = await create({ ...tournament, groupId, capacity: 2 });
    const fall = await create({ ...season, groupId, capacity: 2 });
    const link = await invite(march);
    const other = await invite(fall);
    await body(await enroll(link.token, 'Lee', manager));
    await body(await enroll(other.token, 'Lee', manager));
    const bracket = room(march, manager);
    const players = room(fall, manager);
    const host = room(march, admin);
    assert.equal((await bracket.view()).draft, null);
    await denied(await host.send('start', begin), 409);
    advance(1);
    const { cookie } = await guest(link.token, 'Kim', march);
    await guest(other.token, 'Sam', fall);
    const kim = room(march, cookie);
    await denied(await room(fall, cookie).read(), 403);
    await denied(await room(randomUUID(), cookie).read(), 403);
    await denied(await room(march, '').read(), 403);
    await denied(await kim.send('start', begin), 403);

    const starts = await Promise.all([host.submit('start', begin), host.submit('start', begin)]);
    assert.deepEqual(starts.map(r => r.duplicate).sort(), [false, true]);
    const first = starts[0].draft!;
    assert.equal(first.assets.length, 64);
    assert.equal(starts[0].memberId, null);
    assert.equal(first.revision, 1);
    assert.deepEqual(first.members.map(m => m.name), ['Lee', 'Kim']);
    const [leeId, kimId] = first.members.map(m => m.id);
    assert.equal((await bracket.view()).memberId, leeId);
    assert.equal((await kim.view()).memberId, kimId);
    assert.doesNotMatch(JSON.stringify(first), /accountId|account_id|sessionHash|invite_hash/);
    const fallDraft = (await room(fall, admin).submit('start', { ...begin, seconds: 3600 })).draft!;
    assert.notEqual((await players.view()).memberId, leeId);
    const [team, next, queued] = first.assets.map(a => a.id);
    const pick = { type: 'pick', revision: 1, assetId: team } as const;
    await denied(await kim.send('early', pick), 409);
    await denied(await host.send('pick', pick), 403);
    await denied(await bracket.send('pause', { type: 'pause', revision: 1 }), 403);
    await denied(await room(fall, cookie).send('queue', queue(1, [])), 403);
    await kim.submit('queue', queue(1, [next]));
    await bracket.submit('queue', queue(1, [queued]));
    assert.deepEqual((await kim.view()).draft!.queues, { [kimId]: [next] });
    assert.deepEqual((await bracket.view()).draft!.queues, { [leeId]: [queued] });
    assert.deepEqual((await host.view()).draft!.queues, {});

    // The first response never reaches the UI. The same member uses the same IDs in a second game.
    const lost = await bracket.send('pick', pick);
    assert.equal(lost.status, 200);
    await lost.body?.cancel();
    await players.submit('queue', queue(1, [fallDraft.assets[1].id]));
    const fallPick = { ...pick, assetId: fallDraft.assets[0].id };
    const saved = (await players.submit('pick', fallPick)).draft!;
    assert.equal(saved.picks.length, 1);
    await restart();
    const replay = await bracket.submit('pick', pick);
    assert.equal(replay.duplicate, true);
    assert.deepEqual(replay.draft!.picks.map(p => [p.memberId, p.assetId]), [[leeId, team]]);
    assert.deepEqual(replay.draft!.queues, { [leeId]: [queued] });
    await denied(await bracket.send('pick', { ...pick, assetId: queued }), 409);
    await denied(await kim.send('obsolete', { ...pick, assetId: next }), 409);
    const retry = () => kim.submit('pick', { ...pick, revision: 2, assetId: next });
    const attempts = await Promise.all([retry(), retry()]);
    assert.deepEqual(attempts.map(r => r.duplicate).sort(), [false, true]);
    const current = await bracket.submit('pick', pick);
    assert.equal(current.duplicate, true);
    assert.deepEqual(current.draft!.picks.map(p => [p.memberId, p.assetId]), [[leeId, team], [kimId, next]]);
    assert.deepEqual((await players.view()).draft, saved);
    assert.deepEqual(await snapshot(), original);
    await noFootball(cookie, query);
  });

  test(engine + ' stale tabs cannot overwrite a queue and forced picks keep preferences private', options, async t => {
    const { admin, create, invite, room, guest, advance, restart } = await fixture(t, { postgres });
    const seasonId = await create({ ...season, groupName: 'Friends', capacity: 2 });
    const { token } = await invite(seasonId);
    const lee = room(seasonId, (await guest(token, 'Lee', seasonId)).cookie);
    advance(1);
    const kim = room(seasonId, (await guest(token, 'Kim', seasonId)).cookie);
    const host = room(seasonId, admin);
    const game = (await host.submit('start', { ...begin, seconds: 0 })).draft!;
    const [top, next] = game.assets.map(a => a.id);
    const first = queue(1, [next]);
    const { memberId } = await lee.submit('first', first);
    await denied(await lee.send('stale', queue(1, [top])), 409);
    await lee.submit('append', queue(1, [top, next], [next]));
    await denied(await lee.send('reordered', queue(1, [], [next, top])), 409);
    await restart();
    const retry = await lee.submit('first', first);
    assert.equal(retry.duplicate, true);
    assert.deepEqual(retry.draft!.queues, { [memberId!]: [top, next] });
    // Neither the commissioner nor the other manager can distinguish a queued
    // top-ranked choice from the same automatic selection without a queue.
    const forced = await host.submit('force', { type: 'auto', revision: 1 });
    assert.equal(forced.draft!.picks[0].source, 'auto');
    assert.equal((await kim.view()).draft!.picks[0].source, 'auto');
    const fallback = await host.submit('fallback', { type: 'auto', revision: 2 });
    assert.equal((await lee.view()).draft!.picks[1].source, 'auto');
    assert.deepEqual(fallback.draft!.picks.map(p => [p.assetId, p.source]), [[top, 'auto'], [next, 'auto']]);
  });

  test(engine + ' the directory shows whose pick it is after a restart and turns off reminders while paused', options, async t => {
    const { admin, create, invite, room, guest, restart, advance, view } = await fixture(t, { postgres });
    const id = await create({ ...tournament, groupName: 'Friends', capacity: 2 });
    const { token } = await invite(id);
    const lee = (await guest(token, 'Lee', id)).cookie;
    advance(1);
    const kim = (await guest(token, 'Kim', id)).cookie;
    const host = room(id, admin);
    const reminders = async () => Promise.all([lee, kim, admin].map(async cookie => {
      const item = games(await view(cookie))[0];
      assert.ok(!('turn_id' in item) && !('queues' in item));
      assert.equal(item.pickDueAt, item.yourPick ? start + 1 + ((item.picks ?? 0) + 1) * 30_000 : undefined);
      return item.yourPick === true;
    }));
    await host.submit('begin', { ...begin, deadline: start + 70_001 });
    assert.deepEqual(await reminders(), [true, false, false]);
    await restart();
    advance(30_000);
    assert.deepEqual(await reminders(), [false, true, false]);
    await host.submit('pause', { type: 'pause', revision: 2 });
    assert.deepEqual(await reminders(), [false, false, false]);
    advance(40_000);
    assert.equal(games(await view(lee))[0].phase, 'complete');
    assert.equal((await host.view()).draft!.picks.length, 64);
    assert.deepEqual(await reminders(), [false, false, false]);
  });

  test(engine + ' draft reads catch up from saved time and a hard deadline can close a paused draft', options, async t => {
    const { admin, create, invite, room, guest, restart, advance, view } = await fixture(t, { postgres });
    const seasonId = await create({ ...season, groupName: 'Friends', capacity: 2 });
    const { token } = await invite(seasonId);
    const lee = room(seasonId, (await guest(token, 'Lee', seasonId)).cookie);
    advance(1);
    const kim = room(seasonId, (await guest(token, 'Kim', seasonId)).cookie);
    const host = room(seasonId, admin);
    const phase = async () => games(await view(admin))[0].phase;
    assert.equal(await phase(), 'lobby');
    const deadline = start + 90_001;
    const opened = await host.submit('start', { ...begin, deadline, autoFinish: false });
    assert.equal(await phase(), 'running');
    assert.equal(opened.now, start + 1);
    const queued = opened.draft!.assets[3].id;
    await lee.submit('queue', queue(1, [queued]));
    advance(29_999);
    assert.equal((await lee.view()).draft!.picks.length, 0);
    await restart();
    advance(1);
    const [own, commissioner, peer] = await Promise.all([lee.view(), host.view(), kim.view()]);
    const pick = { memberId: own.memberId, assetId: queued, source: 'queue', at: start + 30_001 };
    assert.deepEqual(own.draft!.picks, [pick]);
    for (const other of [commissioner, peer]) {
      assert.deepEqual(other.draft!.picks, [{ ...pick, source: 'auto' }]);
    }
    assert.equal(own.draft!.turnEndsAt, start + 60_001);
    await host.submit('pause', { type: 'pause', revision: own.draft!.revision });
    assert.equal(await phase(), 'paused');
    advance(59_999);
    assert.equal((await lee.view()).draft!.status, 'paused');
    advance(1);
    const closed = (await lee.view()).draft!;
    assert.equal(closed.status, 'closed');
    assert.equal(closed.picks.length, 1);
    await restart();
    assert.deepEqual((await lee.view()).draft, closed);
    assert.equal(await phase(), 'closed');
    await denied(await host.send('resume', { type: 'resume', revision: closed.revision }), 409);
  });

  test(engine + ' removing a drafter blocks reads, writes and receipts without erasing picks', options, async t => {
    const { admin, create, invite, room, guest, restart, advance, post, enroll } = await fixture(t, { postgres });
    const seasonId = await create({ ...tournament, groupName: 'Friends', capacity: 2 });
    const { token } = await invite(seasonId);
    const { cookie, code } = await guest(token, 'Lee', seasonId);
    const lee = room(seasonId, cookie);
    advance(1);
    const kim = room(seasonId, (await guest(token, 'Kim', seasonId)).cookie);
    const host = room(seasonId, admin);
    const game = (await host.submit('start', { ...begin, deadline: start + 60_001 })).draft!;
    const pick = { type: 'pick', revision: 1, assetId: game.assets[2].id } as const;
    const { memberId, draft } = await lee.submit('pick', pick);
    const preference = game.assets[63].id;
    const queued = await lee.submit('queue', queue(2, [preference]));
    assert.deepEqual(queued.draft!.queues, { [memberId!]: [preference] });
    const remove = { action: 'remove', seasonId, memberId };
    await denied(await post(remove, admin), 409);
    await denied(await post({ ...remove, draftStarted: false }, admin), 409);
    assert.deepEqual((await lee.view()).draft!.queues, queued.draft!.queues);
    await body(await post({ ...remove, draftStarted: true }, admin));
    await restart();
    await denied(await lee.read(), 403);
    await denied(await lee.send('pick', pick), 403);
    await denied(await lee.send('new', queue(2, [])), 403);
    await denied(await post({ action: 'invite', seasonId }, admin), 409);
    await denied(await enroll(token, 'New player'), 410);
    const recovered = await post({ action: 'recover', code });
    await denied(await room(seasonId, session(recovered)).read(), 403);
    assert.deepEqual((await kim.view()).draft!.picks, draft!.picks);
    // Kim picks twice in the snake order. Lee's frozen seat then uses rank on expiry.
    await host.submit('first', { type: 'auto', revision: 2 });
    await host.submit('second', { type: 'auto', revision: 3 });
    advance(30_000);
    const replacement = (await kim.view()).draft!.picks[3];
    assert.equal(replacement.memberId, memberId);
    assert.equal(replacement.assetId, game.assets[3].id);
    advance(30_000);
    const done = (await kim.view()).draft!;
    assert.equal(done.status, 'complete');
    assert.equal(new Set(done.picks.map(p => p.assetId)).size, 64);
    assert.deepEqual(done.picks[0], draft!.picks[0]);
  });

  test(engine + ' bracket finals retain one transfer across concurrent submissions, replay and removal', options, async t => {
    const { admin, create, invite, guest, room, post, advance, restart } = await fixture(t, { postgres });
    const seasonId = await create({ ...tournament, groupName: 'Friends' });
    const { token } = await invite(seasonId);
    const host = room(seasonId, admin);
    const lee = room(seasonId, (await guest(token, 'Lee', seasonId)).cookie);
    for (const name of ['Kim', 'Sam', 'Jo']) {
      advance(1);
      await guest(token, name, seasonId);
    }
    const score = { gameId: 'bracket-1-1', homeScore: 80, awayScore: 77 };
    const opened = await host.submit('start', { ...begin, deadline: start + 5_000 });
    assert.equal(opened.results, undefined);
    const early = { type: 'result', rules: 'spread', revision: opened.draft!.revision, ...score } as const;
    await denied(await host.send('early', early), 409);
    await lee.submit('queue', queue(early.revision, [opened.draft!.assets[0].id]));
    advance(5_000);
    const draft = (await host.view()).draft!;
    const playIn = { gameId: 'play-in-slot-61', homeScore: 83, awayScore: 82 };
    await host.submit('playIn', { ...early, ...playIn, revision: draft.revision });
    const command = { ...early, revision: draft.revision + 1 };
    await denied(await lee.send('score', command), 403);
    for (const homeScore of [-1, 0.5, 1000, '80', null]) {
      await denied(await post({ action: 'draft', seasonId, commandId: 'invalid', command: { ...command, homeScore } }, admin), 400);
    }
    const replies = await Promise.all([host.submit('score', command), host.submit('resend', command)]);
    assert.deepEqual(replies.map(reply => reply.duplicate).sort(), [false, true]);
    for (const reply of replies) {
      assert.deepEqual(reply.results, [playIn, score]);
      assert.equal(reply.draft!.revision, draft.revision + 2);
      assert.deepEqual(reply.draft!.queues, {});
      assert.equal(reply.draft!.picks[0].source, 'auto');
    }
    await restart();
    const replay = await host.submit('score', command);
    assert.equal(replay.duplicate, true);
    assert.deepEqual(replay.results, [playIn, score]);
    const revision = replay.draft!.revision;
    await denied(await host.send('alter', { ...command, revision, awayScore: 70 }), 409);
    await denied(await host.send('stale', { ...command, gameId: 'bracket-1-2' }), 409);
    await denied(await host.send('switch', { ...command, revision, gameId: 'bracket-1-2', rules: 'outright' }), 409);
    const viewer = await lee.view();
    assert.equal(viewer.rules, 'spread');
    assert.deepEqual(viewer.results, [playIn, score]);
    assert.equal('scorebook' in viewer.draft!, false);
    assert.equal(viewer.draft!.picks[0].source, 'queue');
    assert.deepEqual(Object.keys(viewer.draft!.queues), [viewer.memberId]);
    const first = sampleBoard(viewer.draft!, viewer.results, viewer.rules).games.find(g => g.id === score.gameId)!;
    assert.equal(first.home.memberId, viewer.memberId);
    assert.equal(first.reason, 'transfer');
    assert.equal(first.ownerId, first.away!.memberId);
    await body(await post({ action: 'remove', seasonId, memberId: viewer.memberId, draftStarted: true }, admin));
    await denied(await lee.read(), 403);
    await denied(await lee.send('score', command), 403);
    assert.deepEqual((await host.view()).results, [playIn, score]);
  });

  test(engine + ' the same Week 1 and command ID settle independently in successive seasons', options, async t => {
    const { admin, create, invite, football, enroll, guest, room, advance, restart, request } = await fixture(t, { postgres });
    const { id: groupId, manager, query } = await football();
    const snapshot = async () => (await body<LeagueEnvelope>(await request('/api/league' + query, manager))).state;
    const original = await snapshot();
    const setup = async (year: number) => {
      const id = await create({ ...season, year, capacity: 2, groupId });
      const { token } = await invite(id);
      await body(await enroll(token, 'Lee', manager));
      advance(1);
      const { cookie } = await guest(token, 'Kim', id);
      const host = room(id, admin);
      await host.submit('start', { ...begin, deadline: start + 5_000 });
      return { host, manager: room(id, manager), cookie, id };
    };
    const first = await setup(2027);
    const second = await setup(2028);
    advance(5_000);
    const before = await first.manager.view();
    const final = { gameId: 'week-1-1', homeScore: 104, awayScore: 90 };
    const command = { type: 'result', rules: 'outright', revision: before.draft!.revision, ...final } as const;
    await denied(await first.manager.send('final', command), 403);
    await denied(await first.host.send('spread', { ...command, rules: 'spread' }), 400);
    await first.host.submit('final', command);
    await denied(await room(second.id, first.cookie).read(), 403);
    const next = await second.manager.view();
    assert.deepEqual(next.results, []);
    await second.host.submit('final', { ...command, revision: next.draft!.revision, awayScore: 104 });
    await restart();
    const result = await first.manager.view();
    assert.deepEqual(result.results, [final]);
    assert.equal(result.rules, 'outright');
    assert.deepEqual(result.draft!.picks, before.draft!.picks);
    const standings = sampleBoard(result.draft!, result.results, result.rules).standings;
    assert.equal(standings.reduce((wins, row) => wins + row.wins, 0), 1);
    assert.deepEqual((await second.manager.view()).results, [{ ...final, awayScore: 104 }]);
    assert.deepEqual(await snapshot(), original);
  });

  test(engine + ' a 12-manager season drafts independently of the playoff room and starts fresh next year', options, async t => {
    const { admin, football, request, view, create, invite, post, enroll, restart, room, advance } = await fixture(t, { postgres });
    const { id: groupId, manager, query } = await football();
    const snapshot = async () => (await body<LeagueEnvelope>(await request('/api/league' + query, manager))).state;
    const original = await snapshot();
    const setup = { ...season, groupId, capacity: 12 };
    const seasonId = await create(setup);
    await denied(await post({ action: 'create', ...setup, name: '  FALL season ' }, admin), 409);
    const { token } = await invite(seasonId);
    await body(await enroll(token, 'Lee', manager));
    await body(await enroll(token, 'Lee', manager));
    for (let i = 2; i <= 12; ++i) await body(await enroll(token, 'Guest ' + i));
    await denied(await enroll(token, 'Another manager'), 409);
    const run = { ...begin, seconds: 0, deadline: start + 60_000 };
    const host = room(seasonId, admin);
    await host.submit('start', run);
    const nextId = await create({ ...setup, year: setup.year + 1 });
    advance(60_000);
    await restart();
    const result = await host.submit('start', run);
    assert.equal(result.duplicate, true);
    assert.equal(result.draft!.status, 'complete');
    const { members, picks } = result.draft!;
    assert.equal(members.length, 12);
    for (const member of members) assert.equal(picks.filter(p => p.memberId === member.id).length, 3);
    assert.equal((await room(nextId, admin).view()).draft, null);
    const all = games(await view(admin));
    assert.equal(all.find(game => game.id === seasonId)?.count, 12);
    assert.equal(all.find(game => game.id === nextId)?.count, 0);
    visible(await view(manager), 'manager', 'playoffs', 'season-long');
    assert.deepEqual(await snapshot(), original);
  });

  test(engine + ' football sign-in survives a new game and recovery without exposing other seasons', options, async t => {
    const { admin, football, request, view, create, invite, post, enroll, guest, noFootball, restart } =
      await fixture(t, { postgres });
    const { id: groupId, manager, query } = await football();
    const seasonId = await create({ groupId, ...tournament });
    const other = await create({ groupId, ...season });
    const { token, expiresAt } = await invite(seasonId);
    visible(await view(), 'signed-out');
    const original = await view(manager);
    visible(original, 'manager', 'playoffs');
    assert.equal(games(original)[0].href, '/' + query);
    assert.equal(games(original)[0].footballType, 'postseason');
    assert.equal(games(original)[0].playoffRound, undefined);
    const preview = await post({ action: 'preview', token });
    assert.equal(preview.headers.has('set-cookie'), false);
    assert.deepEqual(await body(preview), { groupName: 'Sundays', ...tournament, count: 0, joined: false });
    await denied(await enroll(token, 'Alex', admin), 403);
    const joined = await enroll(token, 'Lee', manager);
    assert.deepEqual(await body(joined), { seasonId });
    assert.equal(joined.headers.has('set-cookie'), false);
    assert.equal((await body<{ joined: boolean }>(await post({ action: 'preview', token }, manager))).joined, true);
    visible(await view(manager), 'manager', 'playoffs', 'bracket');
    await denied(await enroll(token, ' lee '), 409);
    const visitor = await guest(token, 'Kim', seasonId);
    for (const cookie of [manager, admin, visitor.cookie]) {
      await denied(await post({ action: 'recover', code: visitor.code }, cookie), 409);
    }
    for (const cookie of [manager, admin]) {
      await denied(await post({ action: 'sign-out' }, cookie), 403);
      await denied(await post({ action: 'backup' }, cookie), 403);
    }
    const outsider = await guest((await invite(other)).token, 'Other season only', other);
    visible(await view(outsider.cookie), 'guest', 'season-long');
    for (const cookie of [visitor.cookie, manager]) {
      const directory = await view(cookie);
      const visibleBracket = games(directory).find(game => game.id === seasonId)!;
      assert.deepEqual(visibleBracket.members?.map(member => member.name).sort(), ['Kim', 'Lee']);
      assert.ok(!JSON.stringify(directory).includes('Other season only'));
      assert.ok(!JSON.stringify(directory).includes(other));
    }
    visible(await view(visitor.cookie), 'guest', 'bracket');
    await noFootball(visitor.cookie, query);
    await noFootball(visitor.cookie, '');
    const commissioner = await view(admin);
    assert.equal(commissioner.role, 'commissioner');
    assert.equal(commissioner.groups.find(group => group.id === groupId)?.seasons.length, 3);
    const bracket = games(commissioner).find(game => game.id === seasonId)!;
    assert.equal(bracket.inviteExpiresAt, expiresAt);
    assert.equal(bracket.count, 2);
    assert.deepEqual(bracket.members?.map(member => member.name).sort(), ['Kim', 'Lee']);
    assert.equal(games(commissioner).find(game => game.id === other)?.count, 1);
    for (const secret of [token, visitor.code]) assert.ok(!JSON.stringify(commissioner).includes(secret));
    for (const cookie of [visitor.cookie, manager]) {
      await denied(await post({ action: 'invite', seasonId: other }, cookie), 403);
      await denied(await post({ action: 'disable', seasonId }, cookie), 403);
      await denied(await post({ action: 'create', groupId, ...season }, cookie), 403);
      await denied(await post({ action: 'remove', seasonId, memberId: bracket.members![0].id }, cookie), 403);
    }
    const { code } = await body<{ code: string }>(await request('/api/account' + query, manager, { action: 'backup' }));
    await body(await request('/api/sign-out' + query, manager, {}));
    visible(await view(manager), 'signed-out');
    await restart();
    await denied(await request('/api/return', visitor.cookie, { action: 'recover', code }), 409);
    const returned = await request('/api/return', '', { action: 'recover', code });
    assert.deepEqual(await body(returned), { leagueId: groupId });
    visible(await view(session(returned)), 'manager', 'playoffs', 'bracket');
    visible(await view(visitor.cookie), 'guest', 'bracket');
    assert.equal((await view(admin)).role, 'commissioner');
  });

  test(engine + ' concurrent claims respect capacity and a guest code can be used only once', options, async t => {
    const { admin, create, invite, view, guest, enroll, post, restart } = await fixture(t, { postgres });
    const seasonId = await create({ groupName: 'Friends', ...tournament, capacity: 2 });
    const { token } = await invite(seasonId);
    const first = await guest(token, 'Jo', seasonId);
    const attempts = await Promise.all(['Kay', 'Lou', 'Robin'].map(name => enroll(token, name)));
    assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409, 409]);
    for (const rejected of attempts.filter(r => !r.ok)) await denied(rejected, 409);
    const winner = attempts.find(r => r.ok)!;
    visible(await view(session(winner)), 'guest', 'bracket');
    const retry = await enroll(token, 'Jo', first.cookie);
    assert.deepEqual(await body(retry), { seasonId });
    assert.equal(retry.headers.has('set-cookie'), false);
    assert.equal(games(await view(admin))[0].count, 2);
    const signOut = await post({ action: 'sign-out' }, first.cookie);
    assert.deepEqual(await body(signOut), { ok: true });
    assert.match(signOut.headers.get('set-cookie')!, /Max-Age=0/);
    visible(await view(first.cookie), 'signed-out');
    await restart();
    const recover = () => post({ action: 'recover', code: first.code });
    const replies = await Promise.all([recover(), recover()]);
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 401]);
    await denied(replies.find(r => !r.ok)!, 401);
    const restored = replies.find(r => r.ok)!;
    const { code } = await body<{ code: string }>(restored);
    assert.ok(code && code !== first.code);
    visible(await view(session(restored)), 'guest', 'bracket');
    await denied(await recover(), 401);
    const moved = await post({ action: 'recover', code });
    visible(await view(session(moved)), 'guest', 'bracket');
    visible(await view(session(restored)), 'signed-out');
  });
}

test('a draft rejects malformed commands and stale tabs before applying a pick', async t => {
  const { admin, create, invite, room, guest, advance, request, post } = await fixture(t);
  const seasonId = await create({ ...season, groupName: 'Friends', capacity: 2 });
  const { token } = await invite(seasonId);
  const { cookie } = await guest(token, 'Lee', seasonId);
  advance(1);
  const kim = await guest(token, 'Kim', seasonId);
  const host = room(seasonId, admin);
  const target = { action: 'draft', seasonId };
  const kickoff = { ...target, commandId: 'start', command: begin };
  for (const bad of [
    { ...target, command: begin }, { ...target, commandId: 'start' },
    { ...kickoff, commandId: ' ' }, { ...kickoff, commandId: 'a'.repeat(81) },
    { ...kickoff, memberId: randomUUID() }, { ...kickoff, now: start },
    ...[null, [], {}, { type: 'other' }, { ...begin, members: [] }, { ...begin, seconds: '30' },
      { type: 'pause', revision: 1.5 }, { type: 'pick', revision: 1, assetId: [] },
      { type: 'queue', revision: 1, assetIds: [] }, { ...queue(1, []), expectedQueue: [null] },
      { ...queue(1, []), assetIds: [false] }].map(command => ({ ...kickoff, command })),
  ]) await denied(await post(bad, admin), 400);
  assert.equal((await host.view()).draft, null);
  const game = (await host.submit('start', begin)).draft!;
  const tag = (await request(platform, kim.cookie)).headers.get('x-howieszn-viewer');
  assert.ok(tag);
  const pick = { type: 'pick', revision: 1, assetId: game.assets[0].id } as const;
  await denied(await request(platform, cookie, { ...target, commandId: 'stale', command: pick }, undefined, tag), 409);
  assert.deepEqual((await host.view()).draft!.picks, []);
  const lee = room(seasonId, cookie);
  const attempts = await Promise.all([lee.send('phone', pick), lee.send('laptop', { ...pick, assetId: game.assets[1].id })]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  const accepted = await body<DraftView>(attempts.find(r => r.ok)!);
  assert.equal(accepted.draft!.picks.length, 1);
  assert.deepEqual((await host.view()).draft!.picks, accepted.draft!.picks);
});

test('reassigning a revoked football seat gives no access to its former owner’s other games', async t => {
  const { admin, football, create, invite, enroll, view, request } = await fixture(t);
  const { id: groupId, manager, query, viewerId: managerId } = await football();
  const seasonId = await create({ groupId, ...season });
  await body(await enroll((await invite(seasonId)).token, 'Lee', manager));
  visible(await view(manager), 'manager', 'playoffs', 'season-long');
  await body(await request('/api/managers/revoke' + query, admin, { managerId, expectedClaimed: true }));
  visible(await view(manager), 'signed-out');
  const { token } = await body<Link>(await request('/api/managers/invite' + query, admin, { managerId }));
  const replacement = await request('/api/join' + query, '', { token });
  await body(replacement);
  const current = await view(session(replacement));
  assert.equal(current.name, 'Lee');
  visible(current, 'manager', 'playoffs');
});

test('matching names never link guests and removal only ends access to the selected season', async t => {
  const { create, view, admin, invite, guest, enroll, post } = await fixture(t);
  const groupName = 'College friends';
  const seasonId = await create({ groupName, ...season });
  const groupId = (await view(admin)).groups[0].id;
  await denied(await post({ action: 'create', groupId, ...season, name: ' FALL season ' }, admin), 409);
  const firstLink = await invite(seasonId);
  const first = await guest(firstLink.token, 'Ari', seasonId);
  const next = await create({ groupId, ...season, year: season.year + 1 });
  assert.equal(games(await view(admin)).find(game => game.id === next)?.count, 0);
  const nextLink = await invite(next);
  const second = await guest(nextLink.token, 'Ari', next);
  assert.deepEqual(games(await view(first.cookie)).map(game => game.id), [seasonId]);
  assert.deepEqual(games(await view(second.cookie)).map(game => game.id), [next]);
  const again = await enroll(nextLink.token, 'Ari B', first.cookie);
  assert.deepEqual(await body(again), { seasonId: next });
  assert.equal(again.headers.has('set-cookie'), false);
  const before = games(await view(admin));
  assert.equal(before.find(game => game.id === next)?.count, 2);
  const memberId = before.find(game => game.id === seasonId)!.members![0].id;
  await denied(await post({ action: 'remove', seasonId: next, memberId }, admin), 409);
  await body(await post({ action: 'preview', token: nextLink.token }));
  assert.deepEqual(await body(await post({ action: 'remove', seasonId, memberId }, admin)), { ok: true });
  await denied(await enroll(firstLink.token, 'Pat'), 410);
  assert.equal(games(await view(admin)).find(game => game.id === seasonId)?.count, 0);
  for (const cookie of [first.cookie, second.cookie]) {
    assert.deepEqual(games(await view(cookie)).map(game => game.id), [next]);
  }
  const recovered = await post({ action: 'recover', code: first.code });
  assert.deepEqual(games(await view(session(recovered))).map(game => game.id), [next]);
});

test('replacing, disabling or reaching the seven-day deadline ends preview and signup together', async t => {
  const { admin, create, invite, post, enroll, advance } = await fixture(t);
  const seasonId = await create({ groupName: 'Friends', ...tournament });
  const original = await invite(seasonId);
  const replacement = await invite(seasonId);
  assert.notEqual(replacement.token, original.token);
  assert.deepEqual(await body(await post({ action: 'disable', seasonId }, admin)), { ok: true });
  const last = await invite(seasonId);
  assert.equal(last.expiresAt, start + week);
  const invalid = async ({ token }: Link) => {
    await denied(await post({ action: 'preview', token }), 410);
    await denied(await enroll(token, 'Lee'), 410);
  };
  await invalid(original);
  await invalid(replacement);
  advance(week - 1);
  await body(await post({ action: 'preview', token: last.token }));
  advance(1);
  await invalid(last);
});

test('local invitation links opt out of the implicit commissioner and never grant football rights', async t => {
  const { view, create, invite, guest, noFootball, advance, post } = await fixture(t, { local: true });
  assert.equal((await view()).role, 'commissioner');
  visible(await view('', true), 'signed-out');
  const seasonId = await create({ groupName: 'Friends', ...tournament });
  const { cookie, code } = await guest((await invite(seasonId)).token, 'Guest', seasonId);
  visible(await view(cookie), 'guest', 'bracket');
  visible(await view(cookie, true), 'guest', 'bracket');
  await noFootball(cookie, '');
  advance(90 * 86_400_000);
  visible(await view(cookie), 'signed-out');
  const restored = await post({ action: 'recover', code }, cookie);
  visible(await view(session(restored, false)), 'guest', 'bracket');
});

test('an invitation from a stale tab cannot join under a different account', async t => {
  const { create, invite, request, guest, admin, view } = await fixture(t);
  const seasonId = await create({ groupName: 'Friends', ...season });
  const { token } = await invite(seasonId);
  const directory = await request(platform);
  const tag = directory.headers.get('x-howieszn-viewer');
  assert.ok(tag);
  const other = await create({ groupName: 'Another league', ...tournament });
  const { cookie } = await guest((await invite(other)).token, 'Jo', other);
  const join = { action: 'join', name: 'Alex', token };
  await denied(await request(platform, cookie, join, undefined, tag), 409);
  visible(await view(cookie), 'guest', 'bracket');
  assert.equal(games(await view(admin)).find(s => s.id === seasonId)?.count, 0);
  await body(await request(platform, '', join, undefined, tag));
});

test('football invites and commissioner sign-in cannot overwrite a guest session', async t => {
  const { admin, signIn, football, request, create, invite, guest, view, post } = await fixture(t);
  const { id: groupId, query, viewerId: managerId } = await football();
  const seasonId = await create({ groupId, ...season });
  const { cookie } = await guest((await invite(seasonId)).token, 'Kim', seasonId);
  const login = await signIn(cookie);
  assert.equal(login.status, 409);
  assert.equal(login.headers.has('set-cookie'), false);
  const { token } = await body<Link>(await request('/api/managers/invite' + query, admin, { managerId }));
  await denied(await request('/api/join' + query, cookie, { token }), 409);
  visible(await view(cookie), 'guest', 'season-long');
  await body(await post({ action: 'sign-out' }, cookie));
  const joined = await request('/api/join' + query, cookie, { token });
  await body(joined);
  visible(await view(session(joined)), 'manager', 'playoffs');
});

test('a signed-in guest can replace a lost code without switching sessions', async t => {
  const { create, invite, guest, view, post } = await fixture(t);
  const seasonId = await create({ groupName: 'Friends', ...season });
  const { cookie, code } = await guest((await invite(seasonId)).token, 'Kim', seasonId);
  const backup = await post({ action: 'backup' }, cookie);
  assert.equal(backup.headers.has('set-cookie'), false);
  const replacement = await body<{ code: string }>(backup);
  assert.ok(replacement.code && replacement.code !== code);
  visible(await view(cookie), 'guest', 'season-long');
  await body(await post({ action: 'sign-out' }, cookie));
  await denied(await post({ action: 'recover', code }), 401);
  const restored = await post({ action: 'recover', code: replacement.code });
  visible(await view(session(restored)), 'guest', 'season-long');
  await denied(await post({ action: 'recover', code: replacement.code }), 401);
});

const publicFiles = ['leagues.html', 'mark.svg', 'assets/leagues.js', 'assets/common.js', 'assets/common.css', 'assets/text.woff2'];
const privateFiles = ['assets/football.js', 'assets/draft.js', 'assets/unrelated.js', 'screenshot.png'];
test('only the league entry and its static dependencies load before football sign-in', async t => {
  const { admin, create, invite, guest, request } = await fixture(t, { assets: true });
  const seasonId = await create({ groupName: 'Friends', ...tournament });
  const { cookie } = await guest((await invite(seasonId)).token, 'Kim', seasonId);
  for (const viewer of ['', cookie]) {
    for (const file of publicFiles) {
      const response = await request('/' + file, viewer);
      assert.equal(response.status, 200, file);
      assert.equal(await response.text(), file);
    }
    for (const path of ['/', '/index.html', ...privateFiles.map(file => '/' + file)]) {
      assert.equal((await request(path, viewer)).status, 401, path);
      assert.equal((await request(path, admin)).status, 200, path);
    }
  }
});

test('platform actions require an allowed origin and reject malformed or unauthorized writes', async t => {
  const { request, admin, post, view, create, invite, enroll } = await fixture(t);
  const data = { action: 'create', groupName: 'Friends', ...tournament };
  for (const origin of [null, 'https://elsewhere.example']) {
    await denied(await request(platform, admin, data, origin), 403);
  }
  await denied(await post(data), 403);
  for (const bad of [
    null, [], {}, { action: 'bogus' }, { action: 'invite' },
    ...[{ groupName: ' ' }, { groupId: randomUUID() }, { mode: 'playoffs' }, { name: ' ' },
      { year: 2027.5 }, { capacity: 1 }, { capacity: 3 }, { capacity: 65 }, { capacity: '4' },
      { mode: 'season-long', capacity: 33 }].map(change => ({ ...data, ...change })),
  ]) await denied(await post(bad, admin), 400);
  assert.deepEqual((await view(admin)).groups, []);
  const seasonId = await create({ groupName: data.groupName, ...tournament });
  const { token } = await invite(seasonId);
  await denied(await request(platform, '', { action: 'join', token, name: 'Jo' }, null), 403);
  for (const name of ['', '   ', 'x'.repeat(33)]) await denied(await enroll(token, name), 400);
  await denied(await post({ action: 'join', token, name: 'Jo', memberId: 'alex' }), 400);
  assert.equal(games(await view(admin))[0].count, 0);
});
