import test from 'node:test';
import assert from 'node:assert/strict';
import { createFixtureLeague, type Player } from '@howieszn/domain';
import { openingAbsence, openingSummary, splitRows, swapInPool } from '../src/poolSplitModel.ts';

test('swap previews count starting players in play on both teams without counting a benched bye or ruling out a past inactive', () => {
  const league = createFixtureLeague({ managerCount: 8 });
  const teams = league.teams.filter(t => t.managerId === 'alex');
  const players = new Map<string, Player>();
  for (const [index, team] of teams.entries()) {
    for (const position of ['QB', 'WR', 'RB', 'TE', 'DEF', 'WR', 'K'] as const) {
      const id = team.id + '-' + team.playerIds.length;
      const player = { id, name: id, rank: players.size + 1, position, fixture: true,
        nflTeam: position === 'K' || (!index && position === 'QB') ? 'BUF' : 'DET',
        inactive: position === 'RB' };
      players.set(id, player);
      team.playerIds.push(id);
    }
    const [SFLEX, WR, RB, TE, defense, FLEX] = team.playerIds;
    team.lineup = { SFLEX, WR, RB, TE, 'DEF/K': defense, FLEX };
  }
  const plan = Object.fromEntries(teams.map(t => [t.id, t.playerIds]));
  const [a, b] = teams.map(t => ({ teamId: t.id, playerId: t.lineup.SFLEX! }));
  const proposed = swapInPool(plan, players, a, b)!;
  const summary = (rosters: typeof plan) => teams.map(t => openingSummary(league, splitRows(t, rosters[t.id], players)));
  assert.deepEqual(summary(plan), [{ inPlay: 5, inactive: 1 }, { inPlay: 6, inactive: 1 }]);
  assert.deepEqual(summary(proposed), [{ inPlay: 6, inactive: 1 }, { inPlay: 5, inactive: 1 }]);
  delete teams[1].lineup.WR;
  assert.equal(summary(plan)[1].inPlay, 5);
});

test('rehearsals have fixed byes while real projections may change before the field goes final', () => {
  const state = createFixtureLeague();
  state.nfl = { projected: true, asOf: 0, season: 2026, source: 'test',
    teams: [{ code: 'BUF', name: 'Buffalo', conference: 'AFC', seed: 1 }] };
  const [bye, outside] = state.players;
  assert.equal(openingAbsence(state, bye), 'Projected bye');
  assert.equal(openingAbsence(state, outside), undefined);
  assert.equal(openingAbsence({ ...state, rehearsal: true }, bye), 'Bye');
  const inactive = { ...outside, inactive: true };
  assert.equal(openingAbsence(state, inactive), undefined);
  assert.equal(openingAbsence({ ...state, rehearsal: true }, inactive), 'Inactive in rehearsal');
  assert.deepEqual(openingSummary({ ...state, rehearsal: true }, [{ player: inactive, slot: 'WR' }]),
    { inPlay: 0, inactive: 0 });
  state.nfl.projected = false;
  assert.equal(openingAbsence(state, outside), 'Missed playoffs');
});

test('Week 16 split previews count top seeds and disregard subsequent playoff elimination', () => {
  const state = createFixtureLeague();
  state.liveWeek = 16;
  state.nfl = { projected: false, asOf: 0, season: 2026, source: 'test',
    teams: [{ code: 'BUF', name: 'Buffalo', conference: 'AFC', seed: 1 }] };
  const [topSeed, outside] = state.players;
  assert.deepEqual(openingSummary(state, [
    { player: topSeed, slot: 'SFLEX' }, { player: { ...outside, inactive: true }, slot: 'TE' },
  ]), { inPlay: 2, inactive: 1 });
});
