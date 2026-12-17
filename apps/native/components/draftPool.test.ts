import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, createFixtureLeague, draftQueueKey, draftPool } from '@howieszn/domain';
import { draftDestination, poolPickIssue, poolSwaps } from './draftPool.ts';

const context = { actorId: 'alex', now: 1 };
function draft() {
  let state = createFixtureLeague({ now: 0 });
  state.rules.draftDestination = 'pool';
  const [team, , , , other] = state.teams;
  const [first, second] = state.players.filter(p => p.position === 'QB');
  state = applyCommand(state, { type: 'draft.queue', teamId: other.id, playerIds: [first.id, second.id] }, context);
  state = applyCommand(state, { type: 'draft.start' }, context);
  return { state, team, other, first, second };
}

test('native draft reads one queue and one destination across seats, and counts fitted slots across teams', () => {
  const { state, team, other, first, second } = draft();
  assert.equal(draftDestination(state, other), 'Alex’s pool');
  assert.equal(draftQueueKey(state, team.id), draftQueueKey(state, other.id));
  const picked = applyCommand(state, { type: 'draft.autopick' }, context);
  assert.deepEqual(draftPool(picked, 'alex').map(p => p.id), [first.id]);
  assert.deepEqual(picked.draft.queues[draftQueueKey(picked, other.id)], [second.id]);
  assert.equal(poolPickIssue(picked, team, second), null);
  const complete = applyCommand(picked, { type: 'fixture.draftRemaining' }, context);
  assert.ok(poolPickIssue(complete, team, second));
  const regular = createFixtureLeague();
  assert.equal(draftDestination(regular, team), team.name);
  assert.equal(poolPickIssue(regular, team, second), null);
});

test('native swap offers legal exchanges across owned teams and does not mutate the draft', () => {
  const { state } = draft();
  const complete = applyCommand(state, { type: 'fixture.draftRemaining' }, context);
  const [source, foreign] = complete.teams;
  const outgoing = source.lineup['DEF/K']!;
  const choices = poolSwaps(complete, 'alex', context.now, outgoing);
  assert.equal(choices.length, 3);
  for (const { team, player, command } of choices) {
    assert.equal(team.managerId, 'alex');
    assert.equal(team.lineup['DEF/K'], player.id);
    assert.equal(Object.keys(command.rosters).length, 4);
    const saved = applyCommand(complete, command, context);
    assert.equal(saved.teams[0].lineup['DEF/K'], player.id);
    assert.equal(saved.teams.find(t => t.id === team.id)?.lineup['DEF/K'], outgoing);
    assert.equal(complete.teams[0].lineup['DEF/K'], outgoing);
  }
  assert.deepEqual(poolSwaps(complete, 'alex', 1, foreign.playerIds[0]), []);
  assert.deepEqual(poolSwaps(complete, 'alex', complete.roundFirstKickoffAt!['1'], outgoing), []);
});
