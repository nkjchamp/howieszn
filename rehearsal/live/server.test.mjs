import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer as httpServer } from 'node:http';
import { createPushHome } from './home.mjs';
import test from 'node:test';
import { createServer, dispatcher, verifyStore } from './server.mjs';
import { handlers as gameHandlers } from './game.mjs';
import { defaultScoring } from './scoring.mjs';
import { initialize, openStore } from './store.mjs';

// No sports feed or real manager credentials in this suite.
const create = { name: '  First   Manager ', config: {} };
const command = revision => ({ revision, action: { type: 'start' } });
const bearer = token => 'Bearer ' + token;
const handlers = {
  async createGame({ count = 3 }, name) {
    const managers = Array.from({ length: count }, (_, i) => i ? { name: 'Bot ' + (i + 1), bot: true } : { name, bot: false });
    return { phase: 'lobby', managers, poolVersion: 'pool-1', players: ['A'.repeat(5000)] };
  },
  async joinGame(game, name) {
    Object.assign(game.managers.find(m => m.bot), { name, bot: false });
    return game;
  },
  async applyAction(game, seat) {
    if (seat !== 0) throw Object.assign(new Error('Host only.'), { public: true });
    return { ...game, phase: 'draft' };
  },
  async viewGame(game, seat) { return { ...game, computedFor: seat }; },
  async status() { return { ready: true }; },
};

function memory() {
  const rooms = new Map(), seats = new Map();
  return {
    rooms, seats, async ping() {},
    async create(room, hash, game, probe) {
      rooms.set(room, { game: structuredClone(game), revision: 0, probe });
      seats.set(hash, { room, seat: 0 });
      return true;
    },
    async invitation(room) { return structuredClone(rooms.get(room)); },
    async commissionerSeats() {
      return [...seats].filter(([, entry]) => entry.seat === 0).map(([hash, { room }]) => ({ room, hash }));
    },
    async seat(hash) {
      const entry = seats.get(hash);
      return entry && { ...entry, ...await this.invitation(entry.room) };
    },
    async save(room, revision, game, claim) {
      const current = rooms.get(room);
      if (current.revision !== revision) return false;
      current.revision++;
      current.game = structuredClone(game);
      if (claim) seats.set(claim.hash, { room, seat: claim.seat });
      return true;
    },
    async discardProbe(room) {
      assert.ok(rooms.get(room).probe);
      rooms.delete(room);
      for (const [key, row] of seats) if (row.room === room) seats.delete(key);
    },
  };
}

test('a new dispatcher restores only the bearer’s seat, with no plaintext codes at rest', async () => {
  const store = memory();
  const send = dispatcher(store, handlers);
  const host = await send('/api/create', create);
  const other = await send('/api/create', create);
  const join = name => send('/api/join', { invite: host.invite, name });
  assert.equal(host.game.managers[0].name, 'First Manager');
  await assert.rejects(join('FIRST manager'), { status: 409 });
  await assert.rejects(join('Bot 3'), { status: 400 });
  const guests = await Promise.all([join('Lee'), join('Chris')]);
  assert.deepEqual(guests.map(g => g.seat).sort(), [1, 2]);
  for (const guest of guests) {
    assert.ok(!guest.invite && guest.game.players.length === 1);
    assert.equal(guest.game.computedFor, guest.seat);
  }
  const stored = JSON.stringify([[...store.rooms], [...store.seats]]);
  for (const code of [host.invite, host.token, ...guests.map(g => g.token)]) {
    assert.ok(/^[A-Za-z0-9_-]{43}$/.test(code));
    assert.ok(!stored.includes(code));
  }
  assert.ok(!stored.includes('computedFor'));
  const read = dispatcher(store, handlers);
  await assert.rejects(read('/api/state', { token: host.token }), { status: 404 });
  await assert.rejects(read('/api/state', {}, bearer(host.invite)), { status: 404 });
  await assert.rejects(read('/api/join', { invite: host.token, name: 'Test' }), { status: 404 });
  const restored = await read('/api/state', { invite: other.invite }, bearer(host.token));
  assert.ok(restored.invite === host.invite && !restored.token);
  assert.equal(restored.revision, 2);
  const guest = await read('/api/state', { seat: 0 }, bearer(guests[0].token));
  assert.ok(!guest.token && !guest.invite);
  assert.equal(guest.seat, guests[0].seat);
  await assert.rejects(read('/api/act', { ...command(2), seat: 0 }, bearer(guests[0].token)),
    { status: 400, message: 'Host only.' });
  const result = await read('/api/act', command(2), bearer(host.token));
  assert.equal(result.revision, 3);
  await assert.rejects(read('/api/act', command(2), bearer(host.token)), { status: 409 });
  await assert.rejects(join('Late'), { status: 409 });
  assert.equal((await read('/api/state', {}, bearer(other.token))).revision, 0);
});

test('a linked commissioner can invite from a fresh session without transferring control or changing old links', async t => {
  const store = memory();
  const before = dispatcher(store, handlers);
  const host = await before('/api/create', { ...create, config: { count: 4 } });
  const [{ hash, room }] = await store.commissionerSeats();
  const hostId = randomUUID(), memberId = randomUUID();
  const links = new Map([['owner', { id: hostId, hash }]]);
  const resolve = async (id, viewer) => {
    const link = links.get(viewer);
    return link?.id === id ? link.hash : undefined;
  };
  const prepare = async (viewer, hash, id) => {
    assert.equal(id, room);
    if (links.has(viewer) && links.get(viewer).hash !== hash) throw Object.assign(Error(), { status: 409 });
    return { username: viewer, save: async () => {
      links.set(viewer, { id: memberId, hash });
      return memberId;
    } };
  };
  const push = createPushHome(store, handlers);
  const app = httpServer((req, res) => push.serve(req, res, req.url, resolve, prepare));
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const origin = 'http://127.0.0.1:' + app.address().port;
  const request = async (path, body, viewer, id, proof, expected = 200) => {
    const r = await fetch(origin + '/push/api/' + path, {
      method: 'POST', body: JSON.stringify(body),
      headers: { origin, 'Content-Type': 'application/json', ...(viewer && { 'X-Howieszn-Viewer': viewer }),
        ...(id && { 'X-Push-Link': id }), ...(proof && { authorization: proof }) },
    });
    assert.equal(r.status, expected);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    return r.json();
  };
  const claim = () => 'Claim ' + randomBytes(32).toString('base64url');
  const linked = await request('state', { poolVersion: 'pool-1' }, 'owner', hostId);
  const { invite } = linked;
  assert.match(invite, /^[\w-]{43}$/);
  assert.ok(invite !== host.invite && !linked.token && !linked.game.players);
  for (const secret of [hash, room, host.token, host.invite]) assert.ok(!JSON.stringify(linked).includes(secret));
  assert.ok(!JSON.stringify(linked.game).includes(invite));
  assert.equal((await dispatcher(store, handlers)('/api/state', {}, undefined, () => hash)).invite, invite);
  await request('state', {}, 'other', hostId, undefined, 403);
  await request('state', {}, 'owner', hostId, bearer(host.token), 403);
  await request('state', {}, undefined, undefined, bearer(invite), 404);
  const input = { name: 'Friend', invite, accountSession: true };
  await request('join', input, 'owner', undefined, claim(), 409);
  const proof = claim();
  for (const link of [invite, host.invite]) {
    const result = await request('join', { ...input, invite: link }, 'member', undefined, proof);
    assert.equal(result.seat, 1);
    assert.equal(result.linkId, memberId);
    assert.ok(!result.token && !result.invite);
  }
  await request('join', { ...input, name: 'Again' }, 'member', undefined, claim(), 409);
  const member = await request('state', { seat: 0 }, 'member', memberId);
  assert.ok(member.seat === 1 && !member.invite && !member.token);
  await request('act', command(1), 'member', memberId, undefined, 400);
  const guest = await request('join', { name: 'Guest', invite });
  assert.ok(guest.seat === 2 && guest.token && !guest.invite);
  const started = await request('act', command(2), 'owner', hostId);
  assert.ok(started.game.phase === 'draft' && !started.token && !started.invite);
  await request('join', { name: 'Late', invite }, undefined, undefined, undefined, 409);
  assert.equal(store.seats.size, 3);
});

test('either invitation previews only league terms, without a claim, account or game mutation', async t => {
  const store = memory(), send = dispatcher(store, handlers);
  const host = await send('/api/create', { ...create, config: { count: 2 } });
  const [{ hash, room }] = await store.commissionerSeats();
  const linked = await send('/api/state', {}, undefined, () => hash);
  const game = store.rooms.get(room).game;
  const deadline = Date.now() + 86_400_000, scheduledAt = deadline - 3_600_000;
  const scoring = defaultScoring();
  scoring.base.receptions.value = 1;
  scoring.base.passingTouchdowns.value = 6;
  game.label = 'Sunday league';
  game.deadline = deadline;
  game.config = { count: 2, maxManagers: 2, advance: 2, week: 18, method: 'record', format: 'team', size: 7, style: 'snake', scoring };
  game.draftPlans = { opening: { style: 'linear', order: [0], scheduledAt, seconds: 30 } };
  const snapshot = structuredClone(store.rooms);
  const push = createPushHome(store, handlers);
  const app = httpServer((req, res) => push.serve(req, res, req.url));
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const origin = 'http://127.0.0.1:' + app.address().port;
  const preview = async (invite, status = 200, source = origin) => {
    const response = await fetch(origin + '/push/api/invitation', {
      method: 'POST', headers: { origin: source, 'Content-Type': 'application/json' }, body: JSON.stringify({ invite }),
    });
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    if (status !== 200) assert.deepEqual(Object.keys(body), ['error']);
    return body;
  };
  for (const invite of [host.invite, linked.invite]) {
    assert.deepEqual(await preview(invite), {
      label: 'Sunday league', week: 18, advance: 2, method: 'record', joined: 1, maxManagers: 2, deadline,
      scheduledAt, seconds: 30, style: 'linear', format: 'team', size: 7, scoringLabel: 'Full PPR · 6 pt pass TD',
    });
  }
  await preview(host.invite, 403, 'https://other.example');
  for (const invalid of [undefined, 'bad', host.token, randomBytes(32).toString('base64url')]) await preview(invalid, 404);
  assert.deepEqual(store.rooms, snapshot);
  assert.equal(store.seats.size, 1);

  const quietHours = { start:'22:30', end:'08:30', timeZone:'America/Chicago' };
  Object.assign(game.draftPlans.opening, { seconds:7200, quietHours });
  const slow = await preview(linked.invite);
  assert.equal(slow.seconds,7200);
  assert.deepEqual(slow.quietHours,quietHours);
  assert.equal('order' in slow,false);
  game.draftPlans.opening = { ...game.draftPlans.opening, seconds:0, autopick:true };
  delete game.draftPlans.opening.quietHours;
  assert.equal((await preview(host.invite)).autopick,true);
  delete game.config.scoring;
  delete game.config.maxManagers;
  delete game.draftPlans;
  const legacy = await preview(host.invite);
  assert.equal(legacy.scoringLabel, 'Half PPR');
  assert.equal(legacy.maxManagers, 2);
  assert.equal(legacy.scheduledAt, null);
  assert.equal(legacy.seconds, 0);
  assert.equal(legacy.style, 'snake');
  game.deadline = Date.now();
  assert.match((await preview(linked.invite, 409)).error, /kickoff/);
  game.deadline = deadline;
  game.config.roster = { DEF: 1 };
  assert.match((await preview(host.invite, 409)).error, /roster rules/);
  delete game.config.roster;
  await send('/api/join', { invite: linked.invite, name: 'Friend' });
  assert.match((await preview(host.invite, 409)).error, /full/);
  await send('/api/act', command(1), bearer(host.token));
  assert.match((await preview(linked.invite, 409)).error, /started/);
});

test('signing out while loading a lobby withholds the linked invitation', async () => {
  const store = memory();
  await dispatcher(store, handlers)('/api/create', create);
  const [{ hash }] = await store.commissionerSeats();
  let viewer = hash;
  const read = dispatcher(store, { ...handlers, viewGame(game) { viewer = null; return game; } });
  await assert.rejects(read('/api/state', {}, undefined, () => viewer), { status: 403 });
});

test('concurrent last-seat claims grant exactly one credential and a failed view still returns that code', async () => {
  const store = memory();
  const send = dispatcher(store, { ...handlers, async viewGame() { throw Error('No feed'); } });
  const host = await send('/api/create', { ...create, config: { count: 2 } });
  const race = await Promise.allSettled(['A', 'B'].map(name => send('/api/join', { invite: host.invite, name })));
  assert.equal(race.filter(r => r.status === 'rejected' && r.reason.status === 409).length, 1);
  const guest = race.find(r => r.status === 'fulfilled').value;
  assert.equal(store.seats.size, 2);
  const restored = await dispatcher(store, handlers)('/api/state', {}, bearer(guest.token));
  assert.equal(restored.seat, 1);
  assert.equal(restored.revision, 1);
});

test('only exact nonempty pool versions on state polls omit players', async () => {
  const send = dispatcher(memory(), handlers);
  const host = await send('/api/create', { ...create, poolVersion: 'pool-1' });
  assert.ok(host.game.players);
  const auth = bearer(host.token);
  const poll = poolVersion => send('/api/state', { poolVersion }, auth);
  assert.ok(!('players' in (await poll('pool-1')).game));
  for (const v of [undefined, null, '', 'pool-2', ['pool-1']]) assert.ok((await poll(v)).game.players);
  assert.ok((await send('/api/act', { ...command(0), poolVersion: 'pool-1' }, auth)).game.players);
});

test('the startup probe removes its test room and seats, keeping other data', async () => {
  const store = memory();
  const send = dispatcher(store, handlers);
  const host = await send('/api/create', create);
  await verifyStore(store);
  assert.equal(store.rooms.size, 1);
  assert.equal(store.seats.size, 1);
  assert.equal((await send('/api/state', {}, bearer(host.token))).revision, 0);
});

test('bootstrap rejects unrelated data and incomplete markers without DDL', async () => {
  for (const [name, relations] of [
    ['howieszn_preview', []],
    ['other', [{ name: 'public.leagues' }]],
    ['partial', [{ name: 'public.howie_push_rooms_v1' }]],
    ['unmarked', [{ name: 'public.howie_push_rooms_v1' }, { name: 'public.howie_push_seats_v1' }]],
  ]) {
    const statements = [];
    const client = { async query(sql) {
      statements.push(sql);
      return { rows: sql.includes('current_database') ? [{ name }] : relations };
    } };
    await assert.rejects(initialize(client), /dedicated/);
    assert.ok(statements.every(sql => /^\s*SELECT/.test(sql)));
  }
});

const origin = 'https://push.example';
async function setup(t) {
  const store = memory();
  let now = 0, calls = 0;
  const server = createServer({ store, origin, now: () => now, handlers: {
    ...handlers,
    async status() { if (++calls > 1) throw Error('Provider offline'); return { ready: true }; },
    async applyAction() { throw Error('Private backend detail'); },
  } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = path => fetch(base + path);
  const post = (path, data, extra = {}) => fetch(base + '/api/' + path, {
    method: 'POST', headers: { origin, 'content-type': 'application/json', ...extra },
    body: typeof data === 'string' ? data : JSON.stringify(data),
  });
  return { get, post, store, tick: () => { now += 60_000; }, calls: () => calls };
}

test('the Push font route serves the shared local Inter font as WOFF2', async t => {
  const { get } = await setup(t);
  const font = await get('/push-inter.woff2');
  assert.equal(font.headers.get('content-type'), 'font/woff2');
  assert.equal(Buffer.from(await font.arrayBuffer()).toString('ascii', 0, 4), 'wOF2');
});

test('invitation preview rate limits leave actual joins available', async t => {
  const { get, post, tick } = await setup(t);
  const { invite } = await (await post('create', create)).json();
  assert.equal((await get('/api/invitation')).status, 405);
  for (let i = 0; i < 300; i++) assert.equal((await post('invitation', {})).status, 404);
  assert.equal((await post('invitation', {})).status, 429);
  assert.equal((await post('join', { invite, name: 'Second' })).status, 200);
  tick();
  assert.equal((await post('invitation', {})).status, 404);
});

test('health checks stay independent of the sports provider and report database failures', async t => {
  const { get, store, calls, tick } = await setup(t);
  const status = async (path, code = 200) => {
    const r = await get(path);
    assert.equal(r.status, code);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    return r.json();
  };
  assert.equal((await status('/healthz')).database, 'ready');
  assert.equal(calls(), 0);
  assert.ok((await status('/api/status')).provider.ready);
  assert.ok((await status('/healthz')).provider.ready);
  assert.ok((await status('/api/status')).provider.ready);
  assert.equal(calls(), 1);
  tick();
  const offline = await status('/api/status');
  assert.ok(offline.ok && !offline.provider.ready);
  store.ping = async () => { throw Error('Database unreachable'); };
  assert.equal((await status('/healthz', 503)).database, 'unavailable');
  assert.equal(calls(), 2);
});

test('HTTP validation, gzip negotiation, throttling and private server errors', async t => {
  const { get, post, tick } = await setup(t);
  for (const path of ['/store.mjs', '/game.mjs', '/server.mjs', '/.env']) assert.equal((await get(path)).status, 404);
  assert.equal((await get('/api/state')).status, 405);
  assert.equal((await post('create', create, { origin: 'https://other.example' })).status, 403);
  assert.equal((await post('create', create, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post('create', create, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post('create', '{')).status, 400);
  assert.equal((await post('create', { more: 'x'.repeat(17_000) })).status, 413);
  const response = await post('create', create, { 'accept-encoding': 'gzip' });
  assert.equal(response.headers.get('content-encoding'), 'gzip');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const host = await response.json();
  const authorization = bearer(host.token);
  const plain = await post('state', {}, { authorization, 'accept-encoding': 'gzip;q=0' });
  assert.equal(plain.headers.get('content-encoding'), null);
  assert.equal((await plain.json()).seat, 0);
  const failed = await post('act', command(0), { authorization });
  assert.equal(failed.status, 503);
  assert.ok(!(await failed.text()).includes('Private backend detail'));
  tick();
  for (let i = 0; i < 24; i++) assert.equal((await post('create', {})).status, 400);
  assert.equal((await post('create', create)).status, 429);
  tick();
  assert.equal((await post('create', create)).status, 200);
});

// Opt in only with an isolated disposable database. Never default to DATABASE_URL.
test('Postgres commits the winning write and a second pool can recover both seats',
  { skip: !process.env.PUSH_TEST_DATABASE_URL }, async () => {
    const first = await openStore(process.env.PUSH_TEST_DATABASE_URL);
    let second;
    try {
      await verifyStore(first, async () => {
        second = await openStore(process.env.PUSH_TEST_DATABASE_URL);
        return second;
      });
      const host = await dispatcher(first, handlers, true)('/api/create', create);
      const hash = createHash('sha256').update('seat:' + host.token).digest('hex');
      const { room } = await first.seat(hash);
      try {
        const { invite } = await dispatcher(first, handlers)('/api/state', {}, undefined, () => hash);
        const guest = await dispatcher(second, handlers)('/api/join', { invite, name: 'Guest' });
        assert.equal(guest.seat, 1);
        assert.equal((await first.invitation(room)).revision, 1);
      } finally {
        await first.discardProbe(room);
      }
    } finally {
      await second?.close();
      await first.close();
    }
  });

test('a dropped response can be recovered privately without claiming another seat', async () => {
  const store = memory();
  const first = dispatcher(store, handlers);
  const hostProof = 'Claim ' + 'K'.repeat(43), guestProof = 'Claim ' + 'G'.repeat(43);
  const host = await first('/api/create', create, hostProof);
  const guestInput = { invite: host.invite, name: 'Guest' };
  await first('/api/join', guestInput, guestProof);
  const fresh = dispatcher(store, handlers);
  const a = await fresh('/api/state', {}, hostProof);
  const b = await fresh('/api/state', {}, guestProof);
  assert.equal(a.invite, host.invite);
  assert.equal(a.token, host.token);
  assert.equal(b.seat, 1);
  assert.ok(!b.invite);
  assert.notEqual(b.token, host.token);
  assert.equal((await fresh('/api/join', guestInput, guestProof)).token, b.token);
  assert.equal((await fresh('/api/create', create, hostProof)).token, a.token);
  assert.equal((await fresh('/api/state', {}, bearer(b.token))).revision, 1);
  await assert.rejects(fresh('/api/act', command(1), hostProof), {status:404});
  await assert.rejects(fresh('/api/state', {}, 'Claim ' + 'Z'.repeat(43)), {status:404});
  await assert.rejects(fresh('/api/join', {...guestInput, invite: 'X'.repeat(43)}, guestProof), {status:409});
  await assert.rejects(fresh('/api/create', create, 'Claim invalid'), {status:400});
  assert.equal(store.rooms.size, 1);
  assert.equal(store.seats.size, 2);
});

test('a join invalidates a pending start and every saved seat reopens in the resized draft', async () => {
  const now = Date.UTC(2026, 11, 28);
  const clubs = Array.from({ length: 32 }, (_, i) => 'Club-' + i);
  const games = Array.from({ length: 16 }, (_, i) => ({
    home: clubs[i * 2], away: clubs[i * 2 + 1], startsAt: now + 60000, status: 'scheduled',
  }));
  const api = gameHandlers({
    async fetchWeek(period) { return { period, asOf: now, games }; },
    async fetchPool() {
      return Array.from({ length: 256 }, (_, i) => ({
        name: 'Player ' + i, rank: i + 1, id: 'espn-' + i, team: clubs[i % clubs.length], inactive: false,
        position: ['QB', 'RB', 'WR', 'TE'][Math.floor(i / clubs.length) % 4],
      }));
    },
  }, () => now);
  const store = memory(), send = dispatcher(store, api);
  const host = await send('/api/create', { name: 'Lee', config: { advance: 2 } });
  const first = await send('/api/join', { invite: host.invite, name: 'Casey' });
  const second = await send('/api/join', { invite: host.invite, name: 'Sam' });
  await assert.rejects(send('/api/act', command(first.revision), bearer(host.token)), { status: 409 });
  const draft = await send('/api/act', command(second.revision), bearer(host.token));
  assert.equal(draft.game.config.maxManagers, 32);
  assert.equal(draft.game.turns.length, 21);
  await assert.rejects(send('/api/join', { invite: host.invite, name: 'Late' }), { status: 409 });
  const reopen = dispatcher(store, api);
  for (const [seat, claim] of [host, first, second].entries()) {
    const saved = await reopen('/api/state', {}, bearer(claim.token));
    assert.equal(saved.seat, seat);
    assert.equal(saved.game.managers.length, 3);
    assert.equal(saved.game.managers[seat].name, claim.game.managers[seat].name);
    assert.equal(saved.game.phase, 'draft');
  }
});
