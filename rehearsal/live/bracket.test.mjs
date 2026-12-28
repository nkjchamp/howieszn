import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureSeats, defaultBracketOrder } from '../../packages/domain/src/fixtures.ts';
import { bracketCodes } from '../../packages/domain/src/bracketLabels.ts';
import { playoffCuts } from './field.mjs';
import { handlers } from './game.mjs';
import { playoffBracket, visibleScore } from './bracket.mjs';

function week(count, advance) {
  const managers = Array.from({ length: count }, (_, seat) => ({
    name: 'Manager ' + seat, total: 0, best: null, w: 0, l: 0, t: 0, line: [String(seat)],
  }));
  return {
    phase: 'week', config: { advance, method: 'points', week: 17 }, week: 17,
    managers, players: Object.fromEntries(managers.map((_, seat) => [seat, { team: 'A' }])),
    weeks: [], history: [], live: null,
  };
}

const wild = bracket => bracket.rounds[0].flatMap(m => m.ids);

for (const count of playoffCuts) {
  test('Classic pairings and codes match all 16 projected teams for ' + count + ' finalists', () => {
    const g = week(count * 2, count);
    g.weeks = [{ week: 17 }];
    g.week = 18;
    const names = ['Neil', 'Nick', 'Nina', 'Neil', 'Jamie Lee', 'Jamie Cole', '山田', '산',
      '🌟', '123', 'Ann', 'Annie', 'Anne', 'Ann B', 'Ari', 'An'];
    g.managers.forEach((m, i) => { m.total = i * 100; m.name = names[i % names.length]; });
    const expected = Array.from({ length: count }, (_, i) => g.managers.length - 1 - i);
    const b = playoffBracket(g);
    assert.deepEqual(b.finalists, expected);
    assert.equal(b.projected, true);
    assert.equal(b.ready, true);
    const base = fixtureSeats(count);
    assert.deepEqual(wild(b), defaultBracketOrder(base).map(id => base.teams.findIndex(t => t.id === id)));
    assert.deepEqual(b.rounds.map(r => r.length), [8, 4, 2, 1]);
    assert.equal(new Set(b.teams.map(t => t.code)).size, 16);
    const teams = base.teams.map(({ id }, i) => {
      const seat = expected[i % count];
      return {
        id, managerId: String(seat).padStart(2, '0'),
        name: g.managers[seat].name + ' · Team ' + (1 + Math.floor(i / count)),
      };
    });
    const codes = bracketCodes([base.matchups.map(m => ({ teams: m.teamIds.map(id => teams.find(t => t.id === id)) }))]);
    for (const { id, seat, seed, number, code } of b.teams) {
      assert.equal(seat, expected[id % count]);
      assert.equal(seed, 1 + id % count);
      assert.equal(number, 1 + Math.floor(id / count));
      assert.equal(code, codes.get(teams[id].id));
      assert.ok(Array.from(code).length <= 4);
    }
    assert.ok(b.rounds.flat().every(m => !m.current && !m.posted && m.winner === null && m.scores.every(s => s === null)));
    assert.ok(b.rounds.slice(1).flat().every(m => m.ids.every(id => id === null)));
  });
}

test('seed placeholders stay anonymous through the lobby, draft and first scheduled game', () => {
  for (const phase of ['lobby', 'draft', 'week']) {
    const g = week(phase === 'lobby' ? 1 : 5, 4);
    g.phase = phase;
    g.live = { games: [{ status: 'scheduled' }] };
    const b = playoffBracket(g);
    assert.equal(b.ready, false);
    assert.deepEqual(b.finalists, []);
    assert.equal(new Set(b.teams.map(t => t.code)).size, 16);
    assert.ok(b.teams.every(t => t.seat === null && t.code === '#' + t.seed + '·' + t.number));
  }
});

test('changing points, head-to-head, a bye and an exact tie use the same ranking as qualification', () => {
  const g = week(5, 4);
  assert.equal(playoffBracket(g).ready, false);
  g.live = { games: [{ status: 'live', home: 'A', away: 'B' }], points: [100, 12, 10, 16, 3], partial: true };
  const before = structuredClone(g);
  const points = playoffBracket(g);
  assert.deepEqual(g, before);
  assert.deepEqual(points.finalists, [0, 3, 1, 2]);
  assert.equal(points.partial, true);
  g.config.method = 'record';
  // 0 has a bye. 1 beats 4 and 3 beats 2, with points deciding the order.
  assert.deepEqual(playoffBracket(g).finalists, [3, 1, 0, 2]);
  g.live.points[4] = 29;
  assert.deepEqual(playoffBracket(g).finalists, [4, 3, 0, 1]);
  g.live.points.fill(0);
  g.draftPlans = { opening: { order: [2, 4, 0, 3, 1] } };
  assert.deepEqual(playoffBracket(g).finalists, [1, 3, 0, 4]);
});

test('a Week 18 feed outage retains Week 17 results without freezing the playoff field', () => {
  const g = week(5, 4);
  g.weeks.push({ week: 17 });
  g.week = 18;
  g.managers.forEach((m, i) => { m.best = m.total = i * 100; });
  const posted = playoffBracket(g);
  assert.equal(posted.projected, true);
  assert.deepEqual(posted.finalists, [4, 3, 2, 1]);
  g.live = { games: [{ status: 'live', home: 'A', away: 'B' }], points: [5, 0, 0, 0, 0] };
  const leader = playoffBracket(g);
  assert.deepEqual(leader.finalists, [0, 4, 3, 2]);
  g.live = null;
  assert.deepEqual(playoffBracket(g), posted);
});

test('live score presentation distinguishes missing points, a real zero and a penalty', () => {
  const g = week(2, 2), team = g.managers[0];
  assert.equal(visibleScore(g, team), null);
  g.live = { games: [{ status: 'live', home: 'A', away: 'B' }], points: {} };
  assert.equal(visibleScore(g, team), null);
  g.live.points[0] = 0;
  assert.equal(visibleScore(g, team), 0);
  g.live.points[0] = -1.75;
  assert.equal(visibleScore(g, team), -175);
  g.live.complete = true;
  assert.equal(visibleScore(g, { line: [] }), 0);
});

test('the projected draw becomes the real draw and only posted results fill later rounds', async () => {
  const clubs = Array.from({ length: 32 }, (_, i) => 'NFL' + i);
  const field = { teams: clubs.slice(0, 14), byes: clubs.slice(12, 14) };
  const slates = [clubs, clubs.slice(0, 12)];
  for (let i = 1; i < 4; i++) {
    slates.push([...slates[i].filter((_, j) => j % 2 === 0), ...(i === 1 ? field.byes : [])]);
  }
  const players = Array.from({ length: 320 }, (_, i) => ({
    id: 'espn-' + (1000 + i), name: 'Player ' + i, rank: i + 1, team: clubs[i % 32], position: 'RB', inactive: false,
  }));
  let now = 17000;
  const api = handlers({
    async fetchPool() { return players; },
    async fetchField() { return field; },
    async fetchWeek(period) {
      const slate = slates[period - 18], startsAt = period * 1000, complete = now >= startsAt;
      const games = slate.filter((_, i) => i % 2 === 0).map((away, i) => ({
        away, home: slate[2 * i + 1], startsAt, status: complete ? 'final' : 'scheduled', complete, winner: complete ? away : null,
      }));
      // All January games tie. The bracket must use posted tiebreakers.
      const points = Object.fromEntries(players.map(p => [p.id, period === 18 ? p.rank : 0]));
      return { period, asOf: now, complete, games, points };
    },
  }, () => now);
  let g = await api.createGame({ week: 18, advance: 4, roster: { RB: 1 } }, 'A');
  for (const name of ['B', 'C', 'D', 'E']) g = await api.joinGame(g, name);
  const act = async (type, period) => { g = await api.applyAction(g, 0, { type, period }); };
  const view = async () => playoffBracket(await api.viewGame(g, 0));
  await act('start');
  await act('finish');
  now = 18000;
  const projected = await view();
  assert.deepEqual(projected.finalists, [4, 3, 2, 1]);
  await act('advance', 18);
  const cut = await view();
  assert.equal(cut.projected, false);
  assert.deepEqual(cut.teams, projected.teams);
  assert.deepEqual(wild(projected), g.draw);
  const legacy = structuredClone(g);
  delete legacy.draftPlans;
  assert.deepEqual(playoffBracket(legacy), cut);
  g.draftPlans.playoff.order.reverse();
  await act('advance', 19);
  assert.deepEqual(await view(), cut);
  await act('finish');
  for (let r = 0; r < 4; r++) {
    now = (19 + r) * 1000;
    const live = await view();
    assert.deepEqual(live.teams, cut.teams);
    assert.deepEqual(live.rounds[r].flatMap(m => m.ids), g.draw);
    assert.ok(live.rounds[r].every(m => m.current && m.winner === null && m.scores.every(s => s === 0)));
    assert.ok(live.rounds.slice(r + 1).flat().every(m => m.ids.every(id => id === null)));
    await act('advance', 19 + r);
    const result = await view();
    assert.deepEqual(result.rounds[r].map(m => m.winner), g.draw);
    if (r < 3) assert.deepEqual(result.rounds[r + 1].flatMap(m => m.ids), g.draw);
  }
  const saved = playoffBracket(JSON.parse(JSON.stringify(g)));
  assert.equal(g.phase, 'champion');
  assert.equal(saved.rounds[3][0].winner, g.champion);
  for (const m of saved.rounds.flat()) {
    const posted = g.history[m.round][m.index];
    assert.ok(m.posted && !m.current);
    assert.deepEqual(m.ids, posted.ids);
    assert.deepEqual(m.scores, posted.scores.map(s => s.total));
    assert.equal(m.winner, posted.winner);
  }
});
