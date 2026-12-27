import assert from 'node:assert/strict';
import test from 'node:test';
import { handlers } from './game.mjs';
import { eligible, lineScore, opponent, pointValue } from './field.mjs';

const clubs = 'DEN NE JAX PIT HOU BUF LAC SEA CHI PHI CAR LAR SF WSH IND BAL MIA CIN KC CLE LV NYJ TEN GB MIN DET TB ATL DAL NO NYG ARI'.split(' ');
const hour = 3_600_000;
const kickoff = p => Date.UTC(2027, 0, [1, 10, 16, 23, 31, 45][p - 17], 18);
const teams = {
  17: clubs, 18: clubs,
  19: [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13].map(i => clubs[i]),
  20: [0, 1, 3, 5, 7, 8, 10, 12].map(i => clubs[i]),
  21: [0, 3, 7, 10].map(i => clubs[i]),
  22: [clubs[0], clubs[7]],
};

// Exercise the asynchronous provider boundary without opening a network connection.
function setup() {
  const clock = {
    now: kickoff(17) - hour, stale: false, partial: false, missingBox: false,
    field: { teams: clubs.slice(0, 14), byes: [clubs[0], clubs[7]] },
    players: Array.from({ length: 512 }, (_, i) => ({
      id: 'espn-' + (1000 + i), rank: i + 1, name: 'Player ' + i, team: clubs[i % 32],
      position: ['WR', 'QB', 'RB', 'TE'][Math.floor(i / 32) % 4], inactive: false, average: 12,
    })),
    points: {},
  };
  const source = {
    async fetchPool() { return clock.players; },
    async fetchField() { return clock.field; },
    async fetchWeek(period) {
      const slate = teams[period];
      const games = Array.from({ length: slate.length / 2 }, (_, i) => {
        const startsAt = kickoff(period) + (i ? hour : 0);
        const status = clock.now < startsAt ? 'scheduled' : clock.now < startsAt + 3 * hour ? 'live' : 'final';
        const away = slate[2 * i], home = slate[2 * i + 1];
        return {
          id: 'espn-game-' + (period * 100 + i), away, home, startsAt, status,
          scores: status === 'scheduled' ? null : [27, 14], winner: status === 'final' ? away : null,
          complete: status === 'final' && !(i === 0 && clock.missingBox),
        };
      });
      return {
        period, asOf: clock.now - (clock.stale ? 181_000 : 0), games, points: clock.points,
        partial: clock.partial, complete: games.every(g => g.status === 'final'),
      };
    },
  };
  return { clock, ...handlers(source, () => clock.now) };
}

async function lobby(api, format = 'team') {
  let g = await api.createGame({ advance: 4, size: 6, week: 17, format }, 'Commissioner');
  for (const name of ['Challenger', 'Dakota', 'Morgan', 'Jordan', 'Lee', 'Sam']) g = await api.joinGame(g, name);
  return g;
}
const start = { type: 'start' };
const finish = { type: 'finish' };
const advance = period => ({ type: 'advance', period });

test('an optional cap counts the host and only joined managers enter the draft', async () => {
  const api = setup();
  const host = await api.createGame({}, 'Casey');
  assert.equal(host.config.maxManagers, 32);
  assert.equal((await api.viewGame(host)).managers.length, 1);
  await assert.rejects(api.applyAction(host, 0, start));
  await assert.rejects(api.applyAction(host, 0, { ...start, fill: true }));
  const two = await api.joinGame(host, 'Taylor');
  assert.deepEqual((await api.viewGame(two)).managers.map(m => m.name), ['Casey', 'Taylor']);
  await assert.rejects(api.applyAction(two, 0, start));
  await assert.rejects(api.applyAction(two, 0, { ...start, advance: 4 }));
  await assert.rejects(api.applyAction(two, 0, { ...start, fill: true, advance: 2 }));
  const draft = await api.applyAction(two, 0, { ...start, advance: 2 });
  assert.equal(draft.config.advance, 2);
  assert.equal(draft.config.count, 2);
  assert.equal(draft.config.maxManagers, 32);
  assert.equal(draft.turns.length, 12);
  assert.deepEqual(draft.managers.map(m => m.name), ['Casey', 'Taylor']);
  assert.equal(two.config.advance, 4);
  await assert.rejects(api.joinGame(draft, 'Late'));
});

test('custom caps reject excess entrants and support odd head-to-head schedules', async () => {
  const api = setup();
  for (const maxManagers of [1, 33, 2.5, '3']) {
    await assert.rejects(api.createGame({ maxManagers }, 'Casey'));
  }
  await assert.rejects(api.createGame({ maxManagers: 3, advance: 4 }, 'Casey'));
  let g = await api.createGame({ maxManagers: 3, method: 'record' }, 'Casey');
  assert.equal(g.config.advance, 2);
  g = await api.joinGame(g, 'Lee');
  g = await api.joinGame(g, 'Sam');
  await assert.rejects(api.joinGame(g, 'Morgan'));
  g = await api.applyAction(g, 0, start);
  assert.equal(g.turns.length, 18);
  assert.equal(g.managers.length, 3);
  assert.deepEqual([0, 1, 2].map(i => opponent(g, i, 17)), [null, 2, 1]);
  assert.deepEqual([0, 1, 2].map(i => opponent(g, i, 18)), [2, null, 0]);
  g = await api.applyAction(g, 0, finish);
  api.clock.now = kickoff(17) + 5 * hour;
  g = await api.applyAction(g, 0, advance(17));
  assert.deepEqual(g.managers.map(m => m.t), [0, 1, 1]);
  api.clock.now = kickoff(18) + 5 * hour;
  g = await api.applyAction(g, 0, advance(18));
  assert.deepEqual(g.managers.map(m => m.t), [1, 1, 2]);
  assert.equal(g.finalists.length, 2);
  assert.equal(g.released.length, 6);
  assert.ok(g.teams.every(t => g.finalists.includes(t.seat)));
});

test('an undersubscribed cut requires explicit confirmation of a supported field', async () => {
  const api = setup();
  let g = await api.createGame({ maxManagers: 12, advance: 8 }, 'Casey');
  for (const name of ['Taylor', 'Lee', 'Terry', 'Mika']) g = await api.joinGame(g, name);
  await assert.rejects(api.applyAction(g, 0, start));
  for (const advance of [1, 3, 5, 8]) await assert.rejects(api.applyAction(g, 0, { ...start, advance }));
  await assert.rejects(api.applyAction(g, 1, { ...start, advance: 4 }));
  const draft = await api.applyAction(g, 0, { ...start, advance: 4 });
  assert.equal(draft.config.count, 5);
  assert.equal(draft.config.maxManagers, 12);
  assert.equal(draft.config.advance, 4);
  assert.equal(draft.turns.length, 30);
});

test('old lobbies preserve seats while new drafts ignore their vacant slots', async () => {
  const api = setup();
  const host = await api.createGame({ count: 7, advance: 2 }, 'Casey');
  assert.equal(host.config.maxManagers, 7);
  const old = JSON.parse(JSON.stringify(host));
  delete old.config.maxManagers;
  const two = await api.joinGame(old, 'Taylor');
  assert.equal((await api.viewGame(two)).managers.length, 2);
  await assert.rejects(api.applyAction(two, 0, { ...start, fill: true }));
  const draft = await api.applyAction(two, 0, start);
  assert.equal(draft.config.count, 2);
  assert.deepEqual(draft.managers.map(m => m.name), ['Casey', 'Taylor']);
  assert.equal(draft.turns.length, 12);
  assert.equal(two.managers.length, 7);
});

test('a saved draft with automated seats retains its original turns after a restart', async () => {
  const api = setup();
  const old = await api.applyAction(await lobby(api), 0, start);
  delete old.config.maxManagers;
  for (let i = 2; i < 7; i++) Object.assign(old.managers[i], { bot: true, name: 'Bot ' + (i + 1) });
  const saved = JSON.stringify(old);
  assert.equal((await api.viewGame(old)).managers.length, 7);
  const picked = await api.applyAction(old, 0, { type: 'auto' });
  const resumed = await api.applyAction(JSON.parse(JSON.stringify(picked)), 1, { type: 'auto' });
  assert.equal(JSON.stringify(old), saved);
  assert.deepEqual(resumed.picks.map(p => p.seat), [0, 1, 2, 3, 4, 5, 6, 6, 5, 4, 3, 2]);
  assert.equal(resumed.turns[resumed.picks.length].seat, 1);
  const week = await api.applyAction(resumed, 0, finish);
  assert.equal(week.picks.length, 42);
  assert.equal(week.managers[6].roster.length, 6);
});

test('32 managers need 256 distinct players and a full keeper field skips the second draft', async () => {
  const api = setup();
  let g = await api.createGame({ size: 8, advance: 16, format: 'pool' }, 'Host');
  for (let i = 1; i < 32; i++) g = await api.joinGame(g, 'Player ' + i);
  await assert.rejects(api.joinGame(g, 'Extra'));
  const pool = api.clock.players;
  api.clock.players = [...pool.slice(0, 255), pool[223]];
  await assert.rejects(api.applyAction(g, 0, start));
  assert.equal(g.phase, 'lobby');
  api.clock.players = pool;
  g = await api.applyAction(g, 0, start);
  assert.equal(g.turns.length, 256);
  g = await api.applyAction(g, 0, finish);
  assert.equal(new Set(g.picks.map(p => p.id)).size, 256);
  for (const p of [17, 18]) {
    api.clock.now = kickoff(p) + 5 * hour;
    g = await api.applyAction(g, 0, advance(p));
  }
  assert.equal(g.finalists.length, 16);
  g = await api.applyAction(g, 0, advance(19));
  assert.equal(g.phase, 'playoff');
  assert.equal(g.reserved.length, 128);
  assert.equal(g.turns.length, 0);
  assert.equal(new Set(g.teams.flatMap(t => t.roster)).size, 128);
});

test('seven joined managers, per-seat draft control and automatic completion at kickoff', async () => {
  const api = setup();
  const game = await lobby(api);
  await assert.rejects(api.joinGame(game, 'challenger'));
  await assert.rejects(api.applyAction(game, 1, start), /commissioner/);
  await assert.rejects(api.applyAction(game, 0, { ...start, fill: true }));
  const draft = await api.applyAction(game, 0, start);
  await assert.rejects(api.applyAction(draft, 1, { type: 'auto' }), /turn/);
  const picked = await api.applyAction(draft, 0, { type: 'pick', id: draft.available[0] });
  assert.equal(picked.picks[0].seat, 0);
  await assert.rejects(api.applyAction(picked, 1, finish), /commissioner/);
  await assert.rejects(api.applyAction(picked, 1, { type: 'pick', id: picked.picks[0].id }));
  await assert.rejects(api.applyAction(picked, 3, { type: 'auto' }));
  api.clock.now = kickoff(17);
  await assert.rejects(api.joinGame(game, 'Too late'), /kickoff/);
  await assert.rejects(api.applyAction(game, 0, start), /Kickoff/);
  const resumed = await api.viewGame(picked);
  assert.equal(resumed.phase, 'week');
  assert.equal(new Set(resumed.picks.map(p => p.id)).size, 42);
  assert.equal(picked.picks.length, 1);
  assert.deepEqual((await api.viewGame(picked)).picks, resumed.picks);
});

test('locks apply to individual players and settlement requires current, complete, verified NFL finals', async () => {
  const api = setup();
  const { applyAction, clock } = api;
  let g = await applyAction(await lobby(api), 0, start);
  g = await applyAction(g, 0, finish);
  const [first, later, , , reserve] = g.managers[0].roster;
  const swap = out => ({ type: 'swap', period: 17, id: reserve, out });
  assert.equal(g.players[first].team, clubs[0]);
  clock.now = kickoff(17);
  await assert.rejects(applyAction(g, 0, swap(first)), /locked/);
  await assert.rejects(applyAction(g, 1, swap(later)));
  const moved = await applyAction(g, 0, swap(later));
  assert.ok(moved.managers[0].line.includes(reserve));
  assert.ok(g.managers[0].line.includes(later));
  clock.points = { [first]: -1.75, [later]: 12.34, [reserve]: 88, 'espn-1499': 999 };
  const live = await api.viewGame(g);
  assert.equal(pointValue(live, first), -175);
  assert.equal(pointValue(live, later), null);
  assert.equal(lineScore(live, live.managers[0]).total, -175);
  assert.ok(!Object.hasOwn(live.live.points, 'espn-1499'));
  await assert.rejects(applyAction(g, 0, advance(17)), /final/);
  clock.now = kickoff(17) + 5 * hour;
  clock.stale = true;
  await assert.rejects(applyAction(g, 0, advance(17)), /fresh/);
  assert.equal((await api.viewGame(g)).live, null);
  clock.stale = false;
  for (const key of ['partial', 'missingBox']) {
    clock[key] = true;
    await assert.rejects(applyAction(g, 0, advance(17)), /final/);
    clock[key] = false;
  }
  await assert.rejects(applyAction(g, 1, advance(17)), /commissioner/);
  const settled = await applyAction(g, 0, advance(17));
  assert.equal(settled.week, 18);
  assert.deepEqual(settled.weeks[0].results[0].points, [-175, 1234, 0, 0]);
  assert.equal(settled.managers[0].total, 1059);
  await assert.rejects(applyAction(settled, 0, advance(17)), /week changed/);
  assert.equal(g.weeks.length, 0);
});

for (const format of ['team', 'pool']) test(format + ' keepers, seven to four cut, full supplemental draft and four rounds of absorption', async () => {
  const api = setup();
  const { clock, applyAction } = api;
  let g = await applyAction(await lobby(api, format), 0, start);
  g = await applyAction(g, 0, finish);
  for (const [i, m] of g.managers.entries()) {
    for (const id of m.roster) clock.points[id] = i === 1 ? 17.25 : i + 0.25;
  }
  clock.now = kickoff(17) + 5 * hour;
  g = await applyAction(g, 0, advance(17));
  clock.now = kickoff(18) + 5 * hour;
  const field = clock.field;
  clock.field = null;
  await assert.rejects(applyAction(g, 0, advance(18)), /field/);
  assert.equal(g.weeks.length, 1);
  clock.field = field;
  g = await applyAction(g, 0, advance(18));
  assert.equal(g.phase, 'cut');
  assert.equal(g.managers[1].total, 13800);
  assert.deepEqual(g.finalists, [1, 6, 5, 4]); // host loses, but can still administer
  assert.equal(g.teams.length, 16);
  const held = g.finalists.flatMap(i => g.managers[i].roster);
  assert.deepEqual(g.released, [0, 2, 3].flatMap(i => g.managers[i].roster));
  for (const seat of g.finalists) {
    const owned = g.teams.filter(t => t.seat === seat);
    assert.equal(owned.length, 4);
    assert.deepEqual(owned.flatMap(t => t.keepers).sort(), [...g.managers[seat].roster].sort());
  }
  const move = { type: 'move', from: 0, to: 4, id: g.teams[0].keepers[0] };
  await assert.rejects(applyAction(g, 0, move));
  if (format === 'team') {
    g = await applyAction(g, 1, move);
    assert.ok(g.teams[4].keepers.includes(move.id));
  } else await assert.rejects(applyAction(g, 1, move));

  // A keeper disappears from the refreshed pool. Their original record survives.
  clock.players = clock.players.filter(p => p.id !== held[0]);
  g = await applyAction(g, 0, advance(19));
  assert.equal(g.phase, 'supplemental');
  assert.equal(g.openingPicks.length, 42);
  assert.equal(g.turns.length, 104);
  assert.equal(g.reserved.length, 24);
  assert.deepEqual(g.reserved.map(p => p.id).sort(), [...held].sort());
  assert.ok(g.players[held[0]]);
  assert.ok(g.available.some(id => g.released.includes(id)));
  assert.ok(g.available.every(id => !held.includes(id) && g.field.includes(g.players[id].team)));
  for (const [i, t] of g.teams.entries()) {
    const costs = g.reserved.filter(r => r.team === i);
    assert.deepEqual(costs.map(r => r.id), t.keepers);
    if (format === 'team') {
      assert.deepEqual(costs.map(r => r.round), t.keepers.map((_, j) => 9 - t.keepers.length + j));
    }
  }
  if (format === 'pool') {
    for (const seat of g.finalists) {
      assert.deepEqual(g.reserved.filter(r => r.seat === seat).map(r => r.round), [27, 28, 29, 30, 31, 32]);
    }
  }
  await assert.rejects(applyAction(g, 0, { type: 'auto' }));
  g = await applyAction(g, 1, { type: 'pick', id: g.available[0] });
  g = await applyAction(g, 0, finish);
  assert.equal(g.phase, 'playoff');
  assert.ok(g.teams.every(t => t.roster.length === 8));
  assert.equal(new Set(g.teams.flatMap(t => t.roster)).size, 128);
  const missed = held.find(id => !g.field.includes(g.players[id].team));
  assert.ok(missed && !eligible(g, missed));
  assert.ok(g.teams.every(t => t.line.every(id => eligible(g, id) && !g.byes.includes(g.players[id].team))));
  if (format === 'pool') {
    const trade = { type: 'trade', from: 0, to: 4, id: g.teams[0].roster[0], other: g.teams[4].roster[0], period: 19 };
    g = await applyAction(g, 1, trade);
    assert.ok(g.teams[4].roster.includes(trade.id));
    clock.now = kickoff(19);
    await assert.rejects(applyAction(g, 1, { ...trade, id: trade.other, other: trade.id }), /Kickoff/);
  }

  for (let round = 0; round < 4; round++) {
    const period = 19 + round;
    clock.now = kickoff(period) + 5 * hour;
    const favorite = g.draw[1];
    clock.points = Object.fromEntries(g.teams[favorite].line.map(id => [id, 7.12]));
    assert.ok(g.teams[favorite].line.length);
    const before = g;
    g = await applyAction(g, 0, advance(period));
    const pairs = g.history[round];
    assert.equal(pairs.length, 8 / 2 ** round);
    assert.equal(pairs[0].winner, favorite);
    assert.equal(pairs[0].scores[1].total, 712 * before.teams[favorite].line.length);
    for (const { winner, loser, captured } of pairs) {
      assert.deepEqual(captured, before.teams[loser].roster);
      assert.deepEqual(g.teams[winner].roster, [...before.teams[winner].roster, ...captured]);
      assert.ok(g.teams[loser].out);
      assert.deepEqual(g.teams[loser].roster, []);
    }
    assert.equal(new Set(g.teams.flatMap(t => t.roster)).size, 128);
    if (round < 3) {
      assert.deepEqual([...g.alive].sort(), [...teams[period + 1]].sort());
      assert.ok(g.teams.every(t => t.line.every(id => eligible(g, id))));
    }
    g = JSON.parse(JSON.stringify(g));
  }
  const saved = await api.viewGame(g);
  assert.equal(saved.phase, 'champion');
  assert.equal(saved.champion, saved.draw[0]);
  assert.equal(saved.teams[saved.champion].roster.length, 128);
  assert.equal(saved.teams[saved.champion].inherited.length, 120);
  assert.equal(saved.live, null);
});

test('tied scores favor surviving starters, then the earlier playoff draft seat', async () => {
  const api = setup();
  let g = await api.applyAction(await lobby(api), 0, start);
  g = await api.applyAction(g, 0, finish);
  for (const p of [17,18]) {
    api.clock.now = kickoff(p) + 5 * hour;
    g = await api.applyAction(g, 0, advance(p));
  }
  g = await api.applyAction(g, 0, advance(19));
  if (g.phase === 'supplemental') g = await api.applyAction(g, 0, finish);
  const [first, second, a, b] = g.draw;
  const ids = Object.keys(g.players);
  // Isolate the tiebreaker by seating one starter on each side at zero points.
  const advancing = ids.filter(id => g.players[id].team === teams[19][0]);
  const eliminated = ids.filter(id => g.players[id].team === teams[19][1]);
  for (const [i, id] of [[Math.min(first, second), eliminated[0]], [Math.max(first, second), advancing[0]], [a, advancing[1]], [b, advancing[2]]]) {
    g.teams[i].line = [id];
    g.teams[i].roster = [id];
  }
  api.clock.now = kickoff(19) + 5 * hour;
  const posted = await api.applyAction(g, 0, advance(19));
  assert.equal(posted.history[0][0].winner, Math.max(first, second));
  assert.deepEqual(posted.history[0][1].survivors, [1,1]);
  assert.equal(posted.history[0][1].winner, Math.min(a,b));
});
