import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { handlers } from './game.mjs';
import { dispatcher, settleDueRooms } from './server.mjs';
import { market } from './waivers.mjs';
import { openStore } from './store.mjs';

const hash = (kind, value) => createHash('sha256').update(kind + ':' + value).digest('hex');
const bearer = member => 'Bearer ' + member.token;
const checkIn = (revision, checkInId = randomUUID(), checkInPhase = 'lobby') =>
  ({ checkedIn: true, checkInId, checkInPhase, revision });
const act = (revision, type, options) => ({ revision, action: { type, ...options } });
const opening = Date.UTC(2027, 0, 10, 18), playoffs = opening + 7 * 86_400_000;
const week17 = opening - 7 * 86_400_000;

// Mirror the store's revision guard and JSON snapshots without sharing any
// live database or allowing a view to mutate a committed object by reference.
function memory() {
  const rooms = new Map(), seats = new Map();
  return {
    async create(room, token, game) {
      rooms.set(room, { game: structuredClone(game), revision: 0 });
      seats.set(token, { room, seat: 0 });
      return true;
    },
    async invitation(room) { return structuredClone(rooms.get(room)); },
    async commissionerSeats() {
      return [...seats].filter(([, entry]) => entry.seat === 0).map(([hash, { room }]) => ({ room, hash }));
    },
    async seat(token) {
      const entry = seats.get(token);
      return entry && { ...entry, ...structuredClone(rooms.get(entry.room)) };
    },
    async save(room, revision, game, claim) {
      if (rooms.get(room).revision !== revision) return false;
      rooms.set(room, { game: structuredClone(game), revision: revision + 1 });
      if (claim) seats.set(claim.hash, { room, seat: claim.seat });
      return true;
    },
  };
}

// Exercise the real expiry and draft handlers with a deterministic clock.
async function setup(store = memory(), week = 18) {
  const clock = { now: (week === 17 ? week17 : opening) - 3_600_000 };
  const now = () => clock.now;
  const clubs = 'DEN NE JAX PIT HOU BUF LAC SEA CHI PHI CAR LAR SF WSH IND BAL MIA CIN KC CLE LV NYJ TEN GB MIN DET TB ATL DAL NO NYG ARI'.split(' ');
  const api = handlers({
    async fetchPool() {
      return Array.from({ length: 512 }, (_, i) => ({
        id: 'espn-' + i, name: 'Player ' + i, rank: i + 1, team: clubs[i % 32],
        position: ['WR', 'QB', 'RB', 'TE'][Math.floor(i / 32) % 4], inactive: false,
      }));
    },
    async fetchEliminated() { return []; },
    async fetchField() { return { teams: clubs.slice(0, 14), byes: clubs.slice(12, 14) }; },
    async fetchWeek(period) {
      if (clock.offline) throw Error('Simulated NFL outage');
      if (period === 18 && clock.pending) return { period, asOf: now(), games: [], partial: true };
      const startsAt = period === 17 ? week17 : period === 18 ? opening : playoffs;
      const complete = now() > startsAt;
      return { period, asOf: now(), complete, partial: false, points: {},
        games: Array.from({ length: period <= 18 ? 16 : 6 }, (_, i) => ({
          startsAt, away: clubs[2 * i], home: clubs[2 * i + 1], complete, status: complete ? 'final' : 'scheduled',
        })) };
    },
  }, now);
  const connect = () => dispatcher(store, api, true, now);
  const send = connect();
  const receipt = 'Claim ' + randomBytes(32).toString('base64url');
  const host = await send('/api/create', { name: 'Home', config: { week, maxManagers: 4, advance: 2 } }, receipt);
  const join = name => send('/api/join', { name, invite: host.invite });
  const guest = await join('Away');
  const state = (member, data = {}) => send('/api/state', data, bearer(member));
  const command = (revision, type, options) => send('/api/act', act(revision, type, options), bearer(host));
  const room = hash('room', host.invite);
  return { clock, api, send, host, guest, receipt, join, state, command, connect, room, saved: () => store.invitation(room) };
}

test('moving the start week keeps the original invite and seats, clears readiness and waits for kickoff times', async () => {
  const { clock, host, guest, command, state, saved, send, join } = await setup(memory(), 17);
  clock.pending = true;
  const change = { week: 18 };
  const before = checkIn(1);
  assert.deepEqual((await state(guest, before)).game.readySeats, [1]);
  await assert.rejects(send('/api/act', act(1, 'start-week', change), bearer(guest)), /commissioner/);
  await assert.rejects(command(0, 'start-week', change), { status: 409 });
  assert.equal((await saved()).game.week, 17);
  const moved = await command(1, 'start-week', change);
  assert.equal(moved.invite, host.invite);
  assert.equal(moved.game.schedulePending, true);
  assert.deepEqual(moved.game.readySeats, []);
  assert.deepEqual((await state(guest, before)).game.readySeats, []);
  assert.deepEqual((await state(guest, checkIn(2))).game.readySeats, []);
  await assert.rejects(command(2, 'start', { confirmMissing: true }), /schedule/);
  clock.now = week17 + 1;
  const info = await send('/api/invitation', { invite: host.invite });
  assert.equal(info.week, 18);
  assert.equal(info.joined, 2);
  assert.equal(info.schedulePending, true);
  assert.equal(info.deadline, null);
  assert.equal(info.managers, undefined);
  const third = await join('Third');
  assert.equal(third.seat, 2);
  const original = await state(guest);
  assert.equal(original.seat, 1);
  assert.equal(original.revision, 3);
  assert.equal(original.game.config.week, 18);
  assert.deepEqual(original.game.managers.map(m => m.name), ['Home', 'Away', 'Third']);
});

test('the original invitation previews a confirmed kickoff and concurrent polls persist it exactly once', async () => {
  const { clock, host, guest, command, state, saved, send, connect } = await setup(memory(), 17);
  clock.pending = true;
  clock.now = week17;
  await command(1, 'start-week', { week: 18 });
  clock.pending = false;
  const info = await send('/api/invitation', { invite: host.invite });
  assert.equal(info.schedulePending, undefined);
  assert.equal(info.deadline, opening);
  assert.equal((await saved()).revision, 2);
  const views = await Promise.all([state(host), connect()('/api/state', {}, bearer(guest)), state(guest, checkIn(2))]);
  for (const view of views) {
    assert.equal(view.revision, 3);
    assert.equal(view.game.deadline, opening);
    assert.equal(view.game.schedulePending, undefined);
    assert.deepEqual(view.game.readySeats, []);
  }
  const stored = await saved();
  assert.equal(stored.revision, 3);
  assert.equal(stored.game.deadline, opening);
  assert.equal(stored.game.schedulePending, undefined);
  assert.ok(!('live' in stored.game) && !('readySeats' in stored.game));
  await assert.rejects(command(2, 'start'), { status: 409 });
  await state(guest, checkIn(3));
  await state(host, checkIn(3));
  assert.equal((await command(3, 'start', { readyOnly: true })).game.phase, 'draft');
});

test('concurrent polls and a late action commit one opening pick and kickoff persists across restarts', async () => {
  const { state, host, guest, command, clock, saved, connect, receipt } = await setup();
  const draft = await command(1, 'start');
  clock.now = draft.game.pickDeadline;
  const actions = [state(host), state(guest), connect()('/api/state', {}, receipt)];
  const late = assert.rejects(command(2, 'auto'), { status: 409 });
  const results = await Promise.all(actions);
  await late;
  for (const result of results) {
    assert.equal(result.revision, 3);
    assert.equal(result.game.picks.length, 1);
    assert.equal(result.game.picks[0].id, draft.game.available[0]);
    assert.ok(result.game.pickDeadline > clock.now);
  }
  assert.equal(results[2].token, host.token);
  const committed = await saved();
  assert.equal(committed.revision, 3);
  assert.ok(!('live' in committed.game) && !('now' in committed.game));
  clock.now = opening;
  const kickoff = await connect()('/api/state', {}, bearer(guest));
  assert.equal(kickoff.game.phase, 'week');
  assert.equal(kickoff.revision, 4);
  assert.equal(new Set(kickoff.game.picks.map(p => p.id)).size, 14);
  assert.deepEqual((await saved()).game.picks, kickoff.game.picks);
});

test('a stale action advances an expired clock even without pollers, but an invalid seat cannot write', async () => {
  const { clock, command, saved, send, host, guest, state } = await setup();
  const draft = await command(1, 'start');
  clock.now = draft.game.pickDeadline;
  await assert.rejects(send('/api/state', {}, 'Bearer ' + host.invite), { status: 404 });
  let calls = 0;
  await assert.rejects(send('/api/state', {}, undefined, () => hash('seat', ++calls === 1 ? host.token : guest.token)), { status: 403 });
  assert.equal((await saved()).revision, 2);
  await assert.rejects(command(1, 'auto'), { status: 409 });
  assert.equal((await saved()).revision, 3);
  assert.equal((await state(guest)).game.picks.length, 1);
  await assert.rejects(command(2, 'finish'), { status: 409 });
  assert.equal((await saved()).revision, 3);
});

test('an unrelated concurrent write cannot swallow an overdue pick from a stale action', async () => {
  const store = memory();
  const { clock, command, saved } = await setup(store);
  const draft = await command(1, 'start');
  const save = store.save;
  store.save = async (room, revision, next) => {
    store.save = save;
    const { game } = await saved();
    game.managers[1].excludeEliminated = true;
    assert.ok(await save(room, revision, game));
    return save(room, revision, next);
  };
  clock.now = draft.game.pickDeadline;
  await assert.rejects(command(2, 'finish'), { status: 409 });
  const committed = await saved();
  assert.equal(committed.revision, 4);
  assert.equal(committed.game.picks.length, 1);
  assert.ok(committed.game.managers[1].excludeEliminated);
});

test('an expiry poll reloads a manual pick submitted on time and committed while the poll was pending', async () => {
  const store = memory();
  const { clock, command, state, guest, saved } = await setup(store);
  const draft = await command(1, 'start');
  const id = draft.game.available[1];
  const manualStarted = Promise.withResolvers(), lateWrite = Promise.withResolvers(), committed = Promise.withResolvers();
  const save = store.save;
  store.save = async (room, revision, next) => {
    if (next.picks[0].id === id) {
      manualStarted.resolve();
      await lateWrite.promise;
      const accepted = await save(room, revision, next);
      committed.resolve();
      return accepted;
    }
    lateWrite.resolve();
    await committed.promise;
    return save(room, revision, next);
  };
  clock.now = draft.game.pickDeadline - 1;
  const manual = command(2, 'pick', { id });
  await manualStarted.promise;
  clock.now++;
  const [accepted, polled] = await Promise.all([manual, state(guest)]);
  assert.equal(accepted.revision, 3);
  assert.equal(polled.revision, 3);
  assert.equal(polled.game.picks.length, 1);
  assert.equal(polled.game.picks[0].id, id);
  assert.deepEqual((await saved()).game.picks, accepted.game.picks);
});

test('a deadline crossing during a read or rejected action uses the committed game, never the rendered view', async () => {
  const { api, clock, command, state, host, guest, send, saved } = await setup();
  const draft = await command(1, 'start');
  const view = api.viewGame;
  api.viewGame = async (...args) => {
    api.viewGame = view;
    clock.now = draft.game.pickDeadline;
    const result = await view(...args);
    result.previewOnly = true;
    return result;
  };
  const updated = await state(host, { poolVersion: draft.game.poolVersion });
  assert.equal(updated.revision, 3);
  assert.equal(updated.game.picks.length, 1);
  assert.ok(!updated.game.previewOnly && !updated.game.players);
  assert.ok((await saved()).game.players);
  const apply = api.applyAction;
  api.applyAction = async (...args) => {
    clock.now = updated.game.pickDeadline;
    return apply(...args);
  };
  await assert.rejects(send('/api/act', act(3, 'pick', { id: updated.game.available.at(-1) }), bearer(guest)), { status: 409 });
  const stored = await saved();
  assert.equal(stored.revision, 4);
  assert.equal(stored.game.picks[1].id, updated.game.available[0]);
  assert.ok(!stored.game.previewOnly && !('now' in stored.game));
});

test('authenticated check-ins are room-specific, expire independently and never update the room revision', async () => {
  const { host, guest, state, send, saved, clock, connect } = await setup();
  const first = checkIn(1), second = checkIn(1);
  const other = await send('/api/create', { config: { week: 18 }, name: 'Other' });
  await assert.rejects(state(host, { ...first, checkInId: 'invalid' }), { status: 400 });
  await assert.rejects(state(host, { ...first, checkedIn: 'true' }), { status: 400 });
  await assert.rejects(send('/api/state', first, 'Bearer ' + host.invite), { status: 404 });
  assert.deepEqual((await state(guest, { ...first, seat: 0 })).game.readySeats, [1]);
  assert.deepEqual((await state(other)).game.readySeats, []);
  const linked = await send('/api/state', second, undefined, () => hash('seat', host.token));
  assert.deepEqual(linked.game.readySeats, [0, 1]);
  assert.ok(!linked.token && linked.invite && linked.invite !== host.invite);
  assert.deepEqual((await connect()('/api/state', {}, bearer(host))).game.readySeats, []);
  clock.now += 12_000;
  await state(host, second);
  clock.now += 8_000;
  assert.deepEqual((await state(guest)).game.readySeats, [0]);
  clock.now += 12_000;
  assert.deepEqual((await state(guest)).game.readySeats, []);
  const stored = await saved();
  assert.equal(stored.revision, 1);
  assert.ok(!('readySeats' in stored.game) && !JSON.stringify(stored.game).includes(first.checkInId));
});

test('withdrawal clears all tabs, stale heartbeats cannot reopen a reset lobby, and readiness is checked before commit', async () => {
  const { host, guest, state, command, api, clock, saved } = await setup();
  const first = checkIn(1), second = checkIn(1);
  await state(host, first);
  await state(host, second);
  await state(host, { ...first, checkedIn: false });
  assert.deepEqual((await state(host, second)).game.readySeats, []);
  await state(host, checkIn(1));
  await assert.rejects(command(1, 'start', { readyOnly: true }), { status: 409 });
  const visiting = checkIn(1);
  await state(guest, visiting);
  const apply = api.applyAction;
  api.applyAction = async (...args) => {
    api.applyAction = apply;
    clock.now += 20_000;
    return apply(...args);
  };
  await assert.rejects(command(1, 'start', { readyOnly: true }), { status: 409 });
  assert.equal((await saved()).revision, 1);
  const draft = await command(1, 'start', { confirmMissing: true });
  assert.ok(!('readySeats' in draft.game));
  const reset = await command(2, 'reset-draft', { confirm: true, period: 18, pickCount: 0 });
  assert.deepEqual(reset.game.readySeats, []);
  assert.deepEqual((await state(guest, visiting)).game.readySeats, []);
  assert.deepEqual((await state(guest, checkIn(3, randomUUID(), 'cut'))).game.readySeats, []);
  await state(host, checkIn(3));
  await state(guest, checkIn(3));
  assert.equal((await command(3, 'start', { readyOnly: true })).game.phase, 'draft');
});

test('playoff check-ins cover only finalists and playoff pick expiration is saved once', async () => {
  const { state, host, guest, join, command, clock, saved } = await setup();
  const third = await join('Third');
  await command(2, 'start');
  await command(3, 'finish');
  clock.now = opening + 60_000;
  const cut = await command(4, 'advance', { period: 18 });
  assert.deepEqual(cut.game.finalists, [2, 1]);
  const attendance = () => checkIn(5, randomUUID(), 'cut');
  assert.deepEqual((await state(host, attendance())).game.readySeats, []);
  await state(guest, attendance());
  await assert.rejects(command(5, 'advance', { period: 19, readyOnly: true }), { status: 409 });
  assert.deepEqual((await state(third, attendance())).game.readySeats, [1, 2]);
  const draft = await command(5, 'advance', { period: 19, readyOnly: true });
  assert.equal(draft.game.phase, 'supplemental');
  clock.now = draft.game.pickDeadline;
  await Promise.all([state(guest), state(third)]);
  const snapshot = await saved();
  assert.equal(snapshot.revision, 7);
  assert.equal(snapshot.game.picks.length, 1);
  assert.equal(snapshot.game.reserved.length, 14);
});

test('Postgres clock races retain one pick across independent dispatchers and connections',
  { skip: !process.env.PUSH_TEST_DATABASE_URL }, async () => {
    const db = await openStore(process.env.PUSH_TEST_DATABASE_URL);
    let second, room;
    try {
      const run = await setup(db);
      room = run.room;
      second = await openStore(process.env.PUSH_TEST_DATABASE_URL);
      const another = dispatcher(second, run.api, true, () => run.clock.now);
      const draft = await run.command(1, 'start');
      run.clock.now = draft.game.pickDeadline;
      const views = await Promise.all([run.state(run.host), another('/api/state', {}, bearer(run.guest))]);
      assert.deepEqual(views.map(v => v.revision), [3, 3]);
      assert.deepEqual(views[0].game.picks, views[1].game.picks);
      assert.equal((await run.saved()).game.picks.length, 1);
    } finally {
      await second?.close();
      if (room) await db.discardProbe(room);
      await db.close();
    }
  });

async function competingBids(run) {
  const { command, clock, send, guest, host, state } = run;
  clock.now = opening - 3 * 86_400_000;
  const config = { waivers: { continuous: true, budget: 75 } };
  await assert.rejects(send('/api/act', act(1, 'settings', { config }), bearer(guest)), { status: 400 });
  await command(1, 'settings', { config });
  await command(2, 'start');
  const { game } = await command(3, 'finish');
  const markets = [market(game, 0), market(game, 1)];
  const id = Object.keys(game.players).find(id => markets.every(m => m.dropOptions(id).length));
  const bid = (i, amount) => ({
    period: 18, id, drop: markets[i].dropOptions(id)[0], bid: amount,
  });
  await command(4, 'claim-player', bid(0, 7));
  const other = await state(guest);
  assert.equal(other.game.waiverState, undefined);
  await send('/api/act', act(5, 'claim-player', bid(1, 16)), bearer(guest));
  const view = await state(host);
  assert.deepEqual(view.game.waiverState.claims.map(c => c.bid), [7]);
  return { id, at: view.game.waiverState.claims[0].at, picks: game.picks };
}

test('claims stay private during outages and settle exactly once after reconnect, before a stale edit', async () => {
  const store = memory();
  const run = await setup(store);
  const { id, at, picks } = await competingBids(run);
  const { host, guest, clock, api, state, saved, connect, command } = run;
  const broken = dispatcher(store, { ...api, viewGame: async () => { throw Error(); } });
  const fallback = await broken('/api/state', {}, bearer(guest));
  assert.equal(fallback.game.providerUnavailable, true);
  assert.deepEqual(fallback.game.waiverState.claims.map(c => c.bid), [16]);
  assert.equal((await saved()).game.waiverState.claims.length, 2);
  clock.now = at;
  clock.offline = true;
  assert.equal((await state(host)).revision, 6);
  await assert.rejects(command(6, 'cancel-claim', { id, period: 18 }), /processing/);
  clock.offline = false;
  const [, winner, loser] = await Promise.all([
    assert.rejects(command(6, 'cancel-claim', { id, period: 18 }), { status: 409 }),
    connect()('/api/state', {}, bearer(guest)), state(host),
  ]);
  assert.equal(winner.revision, 7);
  assert.equal(loser.revision, 7);
  assert.deepEqual(winner.game.waiverState.spent, [0, 16]);
  assert.equal(winner.game.waiverState.history.length, 1);
  assert.equal(loser.game.waiverState.history.length, 2);
  assert.ok(winner.game.managers[1].roster.includes(id));
  const committed = (await saved()).game;
  assert.equal(committed.live, undefined);
  assert.deepEqual(committed.picks, picks);
  clock.now = opening + 60_000;
  const cut = await command(7, 'advance', { period: 18 });
  assert.ok(cut.game.teams.some(team => team.seat === 1 && team.keepers.includes(id)));
  await assert.rejects(command(8, 'add-player', { period: 19, id }), /regular season/);
});

test('a reset discards pickups, restores budgets and preserves the configured acquisition rules', async () => {
  const run = await setup();
  const { at } = await competingBids(run);
  run.clock.now = at;
  const { game, revision } = await run.state(run.host);
  const reset = await run.command(revision, 'reset-draft', { confirm: true, pickCount: game.picks.length, period: 18 });
  assert.equal(reset.game.waiverState, undefined);
  assert.equal(reset.game.config.waivers.budget, 75);
  assert.equal(market(reset.game, 1).balance, 75);
});

test('an older active room keeps pickups off until its commissioner opts in once', async () => {
  const run = await setup();
  await run.command(1, 'start');
  const { game } = await run.command(2, 'finish');
  delete game.config.waivers;
  const choice = { type: 'enable-waivers', waivers: { mode: 'free' }, period: 18 };
  assert.equal(market(game, 0).rules.mode, 'off');
  await assert.rejects(run.api.applyAction(game, 1, choice), /commissioner/);
  const enabled = await run.api.applyAction(game, 0, choice);
  assert.equal(market(enabled, 0).rules.mode, 'free');
  await assert.rejects(run.api.applyAction(enabled, 0, choice), /lock/);
});

test('two Postgres waiver workers and a restart persist a single payout without an open browser',
  { skip: !process.env.PUSH_TEST_DATABASE_URL }, async () => {
    const first = await openStore(process.env.PUSH_TEST_DATABASE_URL);
    let second, room;
    try {
      const run = await setup(first);
      room = run.room;
      const { at, id } = await competingBids(run);
      second = await openStore(process.env.PUSH_TEST_DATABASE_URL);
      const pass = db => settleDueRooms({
        waiverRooms: async now => (await db.waiverRooms(now, true)).filter(row => row.room === room),
        save: db.save,
      }, run.api, () => run.clock.now);
      assert.equal(await pass(first), 0);
      run.clock.now = at;
      const results = await Promise.all([pass(first), pass(second)]);
      assert.equal(results[0] + results[1], 1);
      assert.equal(await pass(second), 0);
      const snapshot = await second.invitation(room);
      assert.equal(snapshot.revision, 7);
      assert.deepEqual(snapshot.game.waiverState.spent, [0, 16]);
      assert.ok(snapshot.game.managers[1].roster.includes(id));
      assert.equal(snapshot.game.waiverState.claims.length, 0);
    } finally {
      await second?.close();
      if (room) await first.discardProbe(room);
      await first.close();
    }
  });

const priorities = (assetIds, expectedQueue = []) => ({ assetIds, expectedQueue });
const personal = (response, queue) => {
  assert.doesNotMatch(JSON.stringify(response), /draftQueues|queueWrites/);
  assert.deepEqual(response.game.queue, queue);
  if (!queue) assert.ok(!Object.hasOwn(response.game, 'queue'));
};

test('private priorities survive a reconnect and provider outage without appearing in invites, history, or another seat', async () => {
  const { host, guest, receipt, clock, api, command, connect, send, saved, state, join } = await setup();
  const first = ['espn-14','espn-12'], second = ['espn-7'];
  const prepared = await command(1, 'queue', priorities(first));
  personal(prepared, first);
  assert.equal(prepared.revision, 1);
  const before = await state(guest, checkIn(1));
  personal(before);
  assert.deepEqual(before.game.readySeats, [1]);
  assert.equal(before.revision, 1);
  const invite = await send('/api/invitation', { invite: host.invite });
  assert.doesNotMatch(JSON.stringify(invite), /queue|espn/i);
  const added = await send('/api/act', act(1, 'queue', priorities(second)), bearer(guest));
  personal(added, second);
  assert.equal(added.revision, 1);
  await assert.rejects(command(1, 'queue', priorities([])), /queue changed/);
  await assert.rejects(command(1, 'queue', { ...priorities([], first), seat: 1 }), /only edit your own/);
  const recovered = await connect()('/api/state', {}, receipt);
  personal(recovered, first);
  assert.equal(recovered.revision, 1);
  const account = await connect()('/api/state', {}, undefined, async () => hash('seat', guest.token));
  personal(account, second);
  assert.ok(!account.token);
  const viewGame = api.viewGame;
  api.viewGame = async () => { throw Error('Provider offline'); };
  clock.offline = true;
  const fallback = await connect()('/api/state', {}, receipt);
  assert.equal(fallback.game.providerUnavailable, true);
  personal(fallback, first);
  const partial = await state(guest, { poolVersion: prepared.game.poolVersion });
  assert.equal(partial.game.players, undefined);
  personal(partial, second);
  const fresh = await join('Third');
  personal(fresh);
  assert.equal(fresh.revision, 2);
  const retry = await command(2, 'queue', priorities([...first].reverse(), first));
  personal(retry, [...first].reverse());
  assert.deepEqual((await saved()).game.draftQueues[1], second);
  api.viewGame = viewGame;
  clock.offline = false;
  const live = await command(2, 'start');
  personal(live, [...first].reverse());
  const after = await command(3, 'pick', { id: 'espn-5' });
  personal(after, [...first].reverse());
  assert.equal(after.revision, 4);
  const complete = await command(4, 'finish');
  personal(complete);
  assert.doesNotMatch(JSON.stringify(complete), /queue/i);
  assert.equal(complete.game.picks[1].id, second[0]);
  assert.equal((await saved()).game.draftQueues, undefined);
});

test('simultaneous private edits merge without staling a live pick and stale devices cannot overwrite a newer order', async () => {
  const { host, guest, send, saved, state, command, clock } = await setup();
  const other = (ids, expected) => send('/api/act', act(2, 'queue', priorities(ids, expected)), bearer(guest));
  const live = await command(1, 'start');
  const a = ['espn-3'], b = ['espn-22'];
  const [hostList, guestList] = await Promise.all([command(2, 'queue', priorities(a)), other(b)]);
  personal(hostList, a);
  personal(guestList, b);
  const before = await state(host);
  assert.equal(before.revision, 2);
  assert.equal(before.game.pickDeadline, live.game.pickDeadline);
  const edits = await Promise.allSettled([other(['espn-8'], b), other(['espn-9'], b)]);
  assert.equal(edits.filter(x=>x.status==='fulfilled').length, 1);
  assert.match(edits.find(x=>x.status==='rejected').reason.message, /queue changed/);
  const latest = (await state(guest)).game.queue;
  const [updated, picked] = await Promise.all([
    other(['espn-23'], latest),
    command(2, 'pick', { id:'espn-4' }),
  ]);
  personal(updated, ['espn-23']);
  personal(picked, a);
  assert.equal(picked.revision, 3);
  assert.equal((await saved()).game.picks.length, 1);
  await assert.rejects(other([], ['espn-23']), { status: 409 });
  clock.now = picked.game.pickDeadline;
  await assert.rejects(send('/api/act', act(3,'queue',priorities([], ['espn-23'])), bearer(guest)), { status: 409 });
  const resolved = await state(host);
  personal(resolved, a);
  assert.equal(resolved.game.picks[1].id, 'espn-23');
  assert.equal(resolved.revision, 4);
  assert.equal(resolved.game.pickDeadline, clock.now + 90000);
});
