import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, createFixtureLeague, draftQueueKey, draftPool, SLOTS } from '@howieszn/domain';
import { draftDestination, draftPickIssue, poolSwaps } from './draftPool.ts';

const context = { actorId: 'alex', now: 1 };
function draft(benchSpots = 0) {
  let state = createFixtureLeague({ now: 0 });
  state.rules.benchSpots = benchSpots;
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
  assert.equal(draftPickIssue(picked, team, second), null);
  const complete = applyCommand(picked, { type: 'fixture.draftRemaining' }, context);
  assert.ok(draftPickIssue(complete, team, second));
  const regular = createFixtureLeague();
  assert.equal(draftDestination(regular, team), team.name);
  assert.equal(draftPickIssue(regular, team, second), null);
});

test('native bench picks allow every position and the board keeps the original pick destination', () => {
  let state = createFixtureLeague({ now: 0 });
  state.rules.benchSpots = 2;
  const team = state.teams[0];
  state = applyCommand(state, { type: 'draft.start' }, context);
  state = applyCommand(state, { type: 'draft.autopick' }, context);
  const qb = state.players.find(p => p.position === 'QB' && !state.teams[0].playerIds.includes(p.id))!;
  assert.match(draftPickIssue(state, team, qb)!, /queue.*bench round/);
  while (state.draft.picks.length < SLOTS.length * state.teams.length) {
    state = applyCommand(state, { type: 'draft.autopick' }, context);
  }
  assert.equal(draftDestination(state, team), team.name + ' · Bench');
  for (const candidate of state.players) assert.equal(draftPickIssue(state, team, candidate), null);
  const complete = applyCommand(state, { type: 'fixture.draftRemaining' }, context);
  assert.equal(draftDestination(complete, team, 6), team.name);
  assert.equal(draftDestination(complete, team, 7), team.name + ' · Bench');
  state.rules.benchAllocation = 'manager';
  assert.equal(draftDestination(state, team), 'Alex’s shared bench');
  const shared = applyCommand(state, { type: 'fixture.draftRemaining' }, context);
  assert.equal(shared.managers[0].benchPlayerIds.length, 8);
  assert.equal(draftDestination(shared, team, 8), 'Alex’s shared bench');
});

test('native pool exchanges show the same bench and starter assignments the league will save', () => {
  const { state } = draft(2);
  const complete = applyCommand(state, { type: 'fixture.draftRemaining' }, context);
  const from = complete.teams[0];
  assert.equal(draftDestination(complete, from, 24), 'Alex’s pool');
  assert.equal(draftDestination(complete, from, 25), 'Alex’s pool · Bench');
  const outgoing = from.playerIds.find(id => !Object.values(from.lineup).includes(id))!;
  const choices = poolSwaps(complete, 'alex', context.now, outgoing);
  assert.ok(choices.some(swap => swap.incomingSlot === 'Bench' && swap.outgoingSlot === 'Bench'));
  for (const swap of choices) {
    const saved = applyCommand(complete, swap.command, context);
    const to = saved.teams.find(team => team.id === swap.team.id)!;
    const here = saved.teams[0];
    assert.equal(SLOTS.find(slot => here.lineup[slot] === swap.player.id) ?? 'Bench', swap.incomingSlot);
    assert.equal(SLOTS.find(slot => to.lineup[slot] === outgoing) ?? 'Bench', swap.outgoingSlot);
    assert.equal(to.playerIds.length, 8);
    assert.equal(here.playerIds.length, 8);
    assert.deepEqual(here.lineup, from.lineup);
  }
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
