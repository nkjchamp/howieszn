import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { Pool } from 'pg';
import { WebSocket } from 'ws';
import { fallbackField } from '../src/nfl-field.ts';
import { PostgresLeagueStore } from '../src/postgres-store.ts';
import { createServer, type ServerApplication } from '../src/server.ts';
import { LeagueStore, type LeagueEnvelope } from '../src/store.ts';

const databaseUrl = process.env.TEST_DATABASE_URL;
const start = Date.UTC(2026, 11, 15);
const week = 7 * 86_400_000;
const platform = '/api/platform';
const tournament = { mode: 'bracket', name: 'March bracket', year: 2027, capacity: 4 };
const season = { mode: 'season-long', name: 'Fall season', year: 2027, capacity: 8 };
type Link = { token: string; expiresAt: number };
type Game = {
  id: string; name: string; mode: string; count: number; href?: string;
  members?: { id: string; name: string }[]; inviteExpiresAt?: number;
};
type View = { role: string; name?: string; groups: { id: string; name: string; seasons: Game[] }[] };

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
    admin, signIn, request, post, view, create, invite, enroll, guest, football, noFootball,
    restart: async () => { await app.close(); await open(); },
    advance: (ms: number) => { time += ms; },
  };
}

for (const postgres of [false, true]) {
  const engine = postgres ? 'PostgreSQL' : 'SQLite';
  const options = { skip: postgres && !databaseUrl ? 'Set TEST_DATABASE_URL for PostgreSQL.' : false };
  test(engine + ' a 12-manager season fills independently of the football draft and starts fresh next year', options, async t => {
    const { admin, football, request, view, create, invite, post, enroll, restart } = await fixture(t, { postgres });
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
    const nextId = await create({ ...setup, year: setup.year + 1 });
    await restart();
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
