import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, joinGame, applyAction } from './game.mjs';
import { eligible, opponent, players, standings, status } from './field.mjs';

const act = (game, type, seat = 0, data = {}) => applyAction(game, seat, { type, ...data });
const advance = game => act(game, 'advance');
const sorted = ids => [...ids].sort((a, b) => a - b);

function lobby(config = {}, humans = 1) {
  let game = createGame(config, 'Host');
  game.seed = 21;
  for (let i = 1; i < humans; i++) game = joinGame(game, 'Coach ' + i);
  return game;
}

function toCut(config, humans) {
  let game = act(act(lobby(config, humans), 'start'), 'finish');
  while (game.phase === 'week') game = advance(game);
  assert.equal(game.phase, 'cut');
  return game;
}

function playoffs(cut) {
  const draft = advance(cut);
  const game = draft.phase === 'supplemental' ? act(draft, 'finish') : draft;
  assert.equal(game.phase, 'playoff');
  const held = cut.teams.flatMap(t => t.keepers);
  assert.deepEqual(sorted(game.reserved.map(r => r.id)), sorted(held));
  assert.equal(game.picks.length, 128 - held.length);
  assert.equal(new Set(game.teams.flatMap(t => t.roster)).size, 128);
  assert.ok(game.teams.every(t => t.roster.length === 8 && t.keepers.every(id => t.roster.includes(id))));
  assert.ok(game.picks.every(p => game.field.includes(players[p.id].club) && !held.includes(p.id)));
  return game;
}

test('the default seven managers qualify four by points and play through a single champion', () => {
  const cut = toCut();
  assert.equal(cut.managers.length, 7);
  assert.equal(cut.picks.length, 42);
  assert.deepEqual(cut.weeks.map(w => w.week), [17, 18]);
  const totals = cut.managers.map((m, seat) => {
    const total = cut.weeks.reduce((sum, w) => sum + w.results[seat].total, 0);
    assert.equal(m.total, total);
    return { seat, total };
  });
  const top = totals.sort((a, b) => b.total - a.total).slice(0, 4).map(m => m.seat);
  assert.deepEqual(cut.finalists, top);
  assert.ok(!top.includes(0)); // The eliminated commissioner can still run the season.
  assert.equal(new Set(cut.field).size, 14);
  assert.equal(cut.teams.length, 16);
  for (const seat of top) {
    const teams = cut.teams.filter(t => t.seat === seat);
    assert.equal(teams.length, 4);
    assert.deepEqual(sorted(teams.flatMap(t => t.keepers)), sorted(cut.managers[seat].roster));
  }
  assert.deepEqual(sorted(cut.released), sorted(cut.managers.flatMap((m, i) => top.includes(i) ? [] : m.roster)));
  let game = playoffs(cut);
  assert.equal(game.picks.length, 104);
  assert.ok(game.picks.some(p => cut.released.includes(p.id)));
  assert.ok(game.teams.some(t => t.keepers.some(id => status(game, id) === 'Missed playoffs')));
  for (const pairs of [8, 4, 2, 1]) {
    const before = game;
    assert.ok(before.teams.every(t => t.line.every(id => eligible(before, id))));
    game = advance(before);
    const round = game.history.at(-1);
    assert.equal(round.length, pairs);
    for (const { winner, loser, captured, scores } of round) {
      assert.deepEqual(captured, before.teams[loser].roster);
      assert.deepEqual(game.teams[winner].roster, [...before.teams[winner].roster, ...captured]);
      assert.ok(game.teams[loser].out);
      assert.deepEqual(game.teams[loser].roster, []);
      for (const score of scores) assert.equal(score.total, score.points.reduce((a, b) => a + b, 0));
    }
  }
  assert.equal(game.phase, 'champion');
  assert.equal(game.teams[game.champion].roster.length, 128);
  assert.deepEqual(game.weeks, cut.weeks);
  assert.throws(() => advance(game));
});

test('32 entrants retaining six players each leave two picks for each of the 16 finalists', () => {
  const game = playoffs(toCut({ count: 32, advance: 16, size: 6, style: 'linear' }));
  assert.equal(game.openingPicks.length, 192);
  assert.equal(game.released.length, 96);
  assert.equal(game.reserved.length, 96);
  for (const seat of game.finalists) {
    assert.deepEqual(game.picks.filter(p => p.seat === seat).map(p => p.round), [1, 2]);
    assert.deepEqual(game.reserved.filter(p => p.seat === seat).map(p => p.round), [3, 4, 5, 6, 7, 8]);
  }
});

test('32 entrants retaining eight fill all playoff slots, even with a zero-point Wild Card lineup', () => {
  const game = playoffs(toCut({ count: 32, advance: 16, size: 8, format: 'pool' }));
  assert.equal(game.openingPicks.length, 256);
  assert.equal(game.reserved.length, 128);
  assert.equal(game.picks.length, 0);
  const empty = game.teams.findIndex(t => !t.line.length);
  assert.notEqual(empty, -1);
  assert.ok(game.teams[empty].roster.every(id => !eligible(game, id)));
  const first = advance(game).history[0].find(pair => pair.ids.includes(empty));
  assert.equal(first.scores[first.ids.indexOf(empty)].total, 0);
});

test('odd fields rotate byes without awarding a result or discarding the week’s points', () => {
  const cut = toCut({ count: 5, advance: 2, week: 14, method: 'record' });
  for (const [seat, manager] of cut.managers.entries()) {
    const byes = cut.weeks.filter(({ week }) => opponent(cut, seat, week) === null);
    assert.equal(byes.length, 1);
    assert.equal(manager.w + manager.l + manager.t, 4);
    assert.equal(manager.total, cut.weeks.reduce((n, w) => n + w.results[seat].total, 0));
  }
  const order = [...cut.managers.keys()].sort((a, b) => {
    const x = cut.managers[a], y = cut.managers[b];
    return (2 * y.w + y.t) - (2 * x.w + x.t) || y.total - x.total || y.best - x.best || a - b;
  });
  assert.deepEqual(cut.finalists, order.slice(0, 2));
  const once = toCut({ count: 3, advance: 2, week: 18, method: 'record' });
  assert.deepEqual(standings(once).map(m => m.pct), [1, 0.5, 0]);
});

test('moving one keeper changes only the last draft turns of its old and new teams', () => {
  const cut = toCut({}, 7);
  const seat = cut.finalists[0];
  const from = cut.teams.findIndex(t => t.seat === seat);
  const to = cut.teams.findIndex((t, i) => i !== from && t.seat === seat);
  const id = cut.teams[from].keepers[0];
  const moved = act(cut, 'move', seat, { from, to, id });
  assert.ok(!moved.teams[from].keepers.includes(id));
  assert.ok(moved.teams[to].keepers.includes(id));
  assert.throws(() => act(moved, 'move', seat, { from, to, id }));
  const draft = advance(moved);
  assert.equal(draft.phase, 'supplemental');
  assert.ok(draft.reserved.some(p => p.team === to && p.id === id));
  for (const [team, t] of moved.teams.entries()) {
    const turns = draft.turns.filter(p => p.team === team);
    const held = draft.reserved.filter(p => p.team === team);
    assert.deepEqual(held.map(p => p.id), t.keepers);
    assert.deepEqual([...turns, ...held].map(p => p.round), [1, 2, 3, 4, 5, 6, 7, 8]);
  }
});

test('pooled keepers cost the last six manager turns and can move only within the owner before kickoff', () => {
  const cut = toCut({ format: 'pool' }, 7);
  const game = playoffs(cut);
  const seat = game.finalists[2];
  assert.deepEqual(game.reserved.filter(p => p.seat === seat).map(p => p.round), [27, 28, 29, 30, 31, 32]);
  const from = game.teams.findIndex(t => t.seat === seat);
  const to = game.teams.findIndex((t, i) => i !== from && t.seat === seat);
  const id = game.teams[from].keepers[0], other = game.teams[to].roster[0];
  const swap = { from, to, id, other };
  assert.throws(() => act(cut, 'move', seat, swap));
  assert.throws(() => act(game, 'trade', game.finalists[1], swap));
  const moved = act(game, 'trade', seat, swap);
  assert.ok(moved.teams[from].roster.includes(other) && moved.teams[to].roster.includes(id));
  const afterKickoff = advance(moved);
  assert.ok(!afterKickoff.teams[from].out && !afterKickoff.teams[to].out);
  assert.throws(() => act(afterKickoff, 'trade', seat, { from, to, id: other, other: id }));
});

test('only authorized seats can draft, manage their own players or run phases', () => {
  const room = lobby({}, 2);
  assert.throws(() => act(room, 'start', 1));
  assert.throws(() => act(room, 'start', 2)); // Bot
  assert.throws(() => act(room, 'start', -1));
  const draft = act(room, 'start');
  assert.throws(() => joinGame(draft, 'Late entry'));
  assert.throws(() => act(draft, 'auto', 1));
  assert.throws(() => act(draft, 'finish', 1));
  const first = act(draft, 'pick', 0, { id: draft.available[0] });
  assert.throws(() => act(first, 'pick', 1, { id: draft.available[0] }));
  const week = act(first, 'finish');
  assert.throws(() => act(week, 'advance', 1));
  assert.throws(() => act(week, 'swap', 1, { id: week.managers[0].roster.at(-1), out: week.managers[1].line[0] }));
  const cut = toCut({}, 7);
  const from = 0, to = 1, id = cut.teams[from].keepers[0];
  const seat = cut.teams[from].seat;
  assert.notEqual(seat, cut.teams[to].seat);
  assert.throws(() => act(cut, 'move', seat, { from, to, id }));
  const game = playoffs(cut);
  const reserve = game.teams[from].roster.find(p => eligible(game, p) && !game.teams[from].line.includes(p));
  assert.notEqual(reserve, undefined);
  const swap = { team: from, id: reserve, out: game.teams[from].line[0] };
  assert.throws(() => act(game, 'swap', cut.teams[to].seat, swap));
  assert.ok(act(game, 'swap', seat, swap).teams[from].line.includes(reserve));
});
