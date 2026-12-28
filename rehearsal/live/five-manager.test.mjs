import assert from 'node:assert/strict';
import test from 'node:test';
import { handlers } from './game.mjs';
import { createEligibility, fitLine, rosterSpec } from './roster.mjs';
import { opponent, pointValue } from './field.mjs';

// A deterministic pilot season. Publish each schedule independently, as the
// NFL can announce the next kickoff after the preceding week has been posted.
test('five managers can finish a default Week 17 league across gaps in schedule and seed publication', async () => {
  const clubs = 'BAL CIN JAX PIT HOU BUF LAC SEA CHI PHI CAR LAR SF WSH IND DEN MIA NE KC CLE LV NYJ TEN GB MIN DET TB ATL DAL NO NYG ARI'.split(' ');
  const field = clubs.slice(0, 14), byes = [field[0], field[7]];
  const winners = teams => teams.filter((_, i) => i % 2 === 0);
  const slate = { 17: clubs, 18: clubs, 19: field.filter(team => !byes.includes(team)) };
  slate[20] = byes.flatMap((bye, i) => [bye, ...winners(slate[19].slice(i * 6, i * 6 + 6))]);
  slate[21] = winners(slate[20]);
  slate[22] = winners(slate[21]);
  const duration = 4 * 60 * 60 * 1000;
  const first = period => Date.UTC(2027, 0, [1, 10, 16, 23, 31, 45][period - 17], 1, 15);
  const players = Array.from({ length: 512 }, (_, i) => ({
    id: 'espn-' + (1000 + i), name: 'Player ' + i, team: clubs[i % 32], rank: i + 1,
    position: ['WR', 'RB', 'QB', 'TE'][(i + Math.floor(i / 32)) % 4], inactive: false,
  }));
  let now = first(17) - 60_000, published = 17, seeded = false;
  const api = handlers({
    async fetchPool() { return players; },
    async fetchField() { return seeded ? { teams: field, byes } : null; },
    async fetchWeek(period) {
      const complete = now >= first(period) + duration;
      const games = period > published ? [] : winners(slate[period]).map((away, i) => ({
        away, home: slate[period][2 * i + 1], startsAt: first(period), complete,
        status: complete ? 'final' : now < first(period) ? 'scheduled' : 'live', winner: complete ? away : null,
      }));
      const points = Object.fromEntries(players.map(p => [p.id, (p.rank + period) % 17]));
      return { period, asOf: now, games, points, complete, partial: !games.length };
    },
  }, () => now);

  let g = await api.createGame({ label: 'Sunday Social' }, 'Jordan');
  for (const name of ['Morgan', 'DeAndre', 'Cam', 'Amari']) g = await api.joinGame(g, name);
  const act = async (seat, action) => {
    const next = await api.applyAction(g, seat, action);
    g = JSON.parse(JSON.stringify(next));
  };
  const post = period => act(0, { type: 'advance', period });
  const draft = async count => {
    assert.equal(g.turns.length, count);
    for (const { seat } of g.turns) {
      const id = g.available.find(createEligibility(g));
      await act(seat, { type: 'pick', id });
    }
    assert.equal(new Set(g.picks.map(p => p.id)).size, count);
  };
  await act(0, { type: 'start' });
  assert.deepEqual([g.config.count, g.config.advance, g.config.format], [5, 4, 'pool']);
  await draft(35);
  assert.equal(opponent(g, 0, 17), null);
  assert.ok(g.managers.every(m => m.roster.length === 7 && m.line.length === 5 && !m.bot));
  const manager = g.managers[0];
  const reserve = manager.roster.find(id => !manager.line.includes(id));
  const starter = manager.line.find(out => fitLine(rosterSpec(g.config), manager.line.map(id => id === out ? reserve : id), g.players));
  assert.ok(starter);
  now = first(17) - 1;
  await act(0, { type: 'swap', period: 17, id: reserve, out: starter });
  const revert = period => act(0, { type: 'swap', period, id: starter, out: reserve });
  now = first(17);
  await assert.rejects(revert(17), /locked/);
  await assert.rejects(post(17), /final/);
  now += duration;
  await post(17);
  const posted = structuredClone(g.weeks[0]);
  assert.ok(posted.results[0].total > 0);
  assert.equal(g.managers[0].total, posted.results[0].total);
  assert.equal((await api.viewGame(g, 0)).live, null);
  await assert.rejects(revert(18), /schedule/);
  published = 18;
  await assert.rejects(revert(17), /week changed/);
  await revert(18);
  now = first(18) + duration;
  await assert.rejects(post(18), /confirmed/);
  assert.deepEqual(g.weeks, [posted]);
  seeded = true;
  await post(18);
  const totals = g.managers.map((_, i) => g.weeks[0].results[i].total + g.weeks[1].results[i].total);
  assert.deepEqual(g.managers.map(m => m.total), totals);
  const out = g.managers.findIndex((_, i) => !g.finalists.includes(i));
  assert.equal(totals[out], Math.min(...totals));
  assert.deepEqual(g.released, g.managers[out].roster);
  assert.equal(g.teams.length, 16);
  await assert.rejects(post(19), /schedule/);
  published = 19;
  await post(19);
  assert.equal(g.reserved.length, 28);
  for (const seat of g.finalists) {
    const held = g.reserved.filter(r => r.seat === seat);
    assert.deepEqual(held.map(r => r.round), [22, 23, 24, 25, 26, 27, 28]);
    assert.deepEqual(held.map(r => r.id), g.managers[seat].roster);
  }
  for (const id of g.released) assert.equal(g.available.includes(id), field.includes(g.players[id].team));
  const missed = g.reserved.find(r => !field.includes(g.players[r.id].team));
  assert.equal(pointValue(g, missed.id), 0);
  await assert.rejects(act(out, { type: 'auto' }), /turn/);
  await draft(84);
  assert.ok(g.teams.every(t => t.roster.length === 7 && t.keepers.every(id => t.roster.includes(id))));
  const bye = g.teams.flatMap(t => t.roster).find(id => byes.includes(g.players[id].team) && (g.players[id].rank + 20) % 17);
  assert.ok(bye);
  for (let period = 19; period <= 22; period++) {
    published = period;
    now = first(period) + duration;
    if (period === 19) assert.equal(pointValue(await api.viewGame(g, 0), bye), 0);
    if (period === 20) assert.ok(pointValue(await api.viewGame(g, 0), bye) > 0);
    const before = g.teams;
    await post(period);
    const pairs = g.history.at(-1);
    assert.equal(pairs.length, 8 / 2 ** (period - 19));
    for (const { winner, loser, captured } of pairs) {
      assert.deepEqual(captured, before[loser].roster);
      assert.deepEqual(g.teams[winner].roster, [...before[winner].roster, ...captured]);
      assert.deepEqual(g.teams[loser].roster, []);
    }
    assert.equal(new Set(g.teams.flatMap(t => t.roster)).size, 112);
  }
  const spectator = await api.viewGame(g, out);
  assert.equal(spectator.phase, 'champion');
  assert.equal(spectator.teams[g.champion].inherited.length, 105);
  assert.deepEqual(spectator.weeks[0], posted);
});
