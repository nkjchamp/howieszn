import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, createFixtureLeague, currentRoster, draftedRoster, fitRoster } from '../src/index.ts';

const context = { actorId: 'alex', now: 100 };

test('draft roster follows accepted picks in order, ignoring passes and other teams', () => {
  const state = createFixtureLeague({ now: 0 });
  assert.deepEqual(draftedRoster(state, 'alex-1'), []);
  state.draft.picks = [
    { index: 0, round: 1, teamId: 'alex-1', playerId: 'player-4', source: 'manager' },
    { index: 1, round: 1, teamId: 'jordan-1', playerId: 'player-1', source: 'fixture' },
    { index: 31, round: 2, teamId: 'alex-1', playerId: null, source: 'autopick' },
    { index: 32, round: 3, teamId: 'alex-1', playerId: 'player-2', source: 'autopick' },
  ];
  assert.deepEqual(draftedRoster(state, 'alex-1').map(p => p.id), ['player-4', 'player-2']);
});

test('winning and eliminated teams keep their original draft slots after absorption', () => {
  let state = applyCommand(createFixtureLeague({ now: 0 }), { type: 'draft.start' }, context);
  state = applyCommand(state, { type: 'fixture.draftRemaining' }, context);
  const matchup = state.matchups[0];
  const original = matchup.teamIds.map(id => currentRoster(state, id));
  state = applyCommand(state, { type: 'fixture.playRound' }, context);
  state = applyCommand(state, { type: 'matchup.settle', matchupId: matchup.id, reason: 'Fixture result' }, context);
  assert.deepEqual(matchup.teamIds.map(id => currentRoster(state, id).length).sort((a, b) => a - b), [0, 12]);
  for (const [index, id] of matchup.teamIds.entries()) {
    const players = draftedRoster(state, id);
    assert.deepEqual(players, original[index]);
    assert.deepEqual(fitRoster(players), state.matchups[0].lineupsAtSettlement?.[index]);
  }
});
