import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague, draftTeamIdAt } from '@howieszn/domain';
import { readDraftSeats } from './draftSeats.ts';

test('native seat numbers follow the saved snake order while ownership stays with each team', () => {
  const state = createFixtureLeague({ managerCount: 4 });
  const { order } = state.draft;
  const originalTeams = state.teams.map(team => team.id);
  const myTeams = () => readDraftSeats(state, 'alex').filter(row => row.mine)
    .map(row => [row.seat, row.team?.id]);
  assert.deepEqual(myTeams(), [[1, 'alex-1'], [5, 'alex-2'], [9, 'alex-3'], [13, 'alex-4']]);
  [order[0], order[15]] = [order[15], order[0]];
  [order[4], order[8]] = [order[8], order[4]];
  assert.deepEqual(myTeams(), [[5, 'alex-3'], [9, 'alex-2'], [13, 'alex-4'], [16, 'alex-1']]);
  const rows = readDraftSeats(state, 'casey');
  assert.equal(rows.length, 16);
  assert.equal(rows[0].mine, true);
  assert.equal(rows[15].mine, false);
  for (const { seat, team } of rows) {
    assert.equal(team?.id, draftTeamIdAt(state, seat - 1));
    assert.equal(team?.id, draftTeamIdAt(state, 32 - seat));
  }
  assert.deepEqual(state.teams.map(team => team.id), originalTeams);
});
