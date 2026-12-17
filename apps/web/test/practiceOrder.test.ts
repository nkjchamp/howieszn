import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureSeats, startPractice, playPractice } from '@howieszn/domain';
import { practiceOrder, practicePreview } from '../src/practiceOrder.ts';

test('the preview matches all six simulated rounds for every manager count, including team number swaps', () => {
  for (const managerCount of [2, 4, 8, 16] as const) {
    const { managers, teams, draft } = fixtureSeats(managerCount);
    const order = [...draft.order].reverse();
    [order[2], order[15]] = [order[15], order[2]];
    const plan = practiceOrder({ managers, teams, order }, managers[1].id)!;
    const preview = practicePreview(plan);
    const run = startPractice({ ...plan, seed: 17 });
    const finished = playPractice(run, { type: 'fixture.draftRemaining' }, run.state.revision);
    assert.equal(run.viewerId, managers[1].id);
    assert.deepEqual(preview.seating.order, order);
    assert.deepEqual(run.state.draft.order, order);
    assert.equal(run.state.draft.picks.length, preview.seats[0] - 1);
    assert.deepEqual(finished.state.draft.picks.map(pick => pick.teamId), Array(3).fill([...order, ...order.slice().reverse()]).flat());
  }
});

test('only numeric positions cross into practice, even for renamed or regrouped league teams', () => {
  const { managers, teams } = fixtureSeats(4);
  const assigned = [...teams].sort((a, b) => a.managerId.localeCompare(b.managerId));
  for (const team of assigned) team.id = 'private-' + team.id;
  const order = assigned.map(team => team.id).reverse();
  const source = { managers, teams: assigned, order };
  const plan = practiceOrder(source, 'jordan')!;
  assert.deepEqual(Object.keys(plan).sort(), ['managerCount', 'managerIndex', 'order']);
  assert.ok(plan.order.every(Number.isInteger));
  assert.equal(plan.managerIndex, 1);
  assert.deepEqual(practicePreview(plan).seats, [5, 6, 7, 8]);
  assert.equal(practiceOrder(source, 'missing'), null);
  order[1] = order[0];
  assert.equal(practiceOrder(source, 'alex'), null);
  assert.equal(new Set(plan.order).size, 16);
});

test('quick practice still previews the selected single seat or four evenly spaced teams', () => {
  assert.deepEqual(practicePreview({ teams: 1, seat: 16 }).seats, [16]);
  assert.deepEqual(practicePreview({ teams: 4, seat: 3 }).seats, [3, 7, 11, 15]);
});

test('a proposed bench count follows the custom seats into a private draft', () => {
  const { managers, teams, draft } = fixtureSeats(4);
  const order = draft.order.slice().reverse();
  const plan = practiceOrder({ teams, managers, order }, managers[0].id, 3)!;
  assert.equal(plan.benchSpots, 3);
  const run = startPractice({ ...plan, seed: 6 });
  const done = playPractice(run, { type: 'fixture.draftRemaining' }, run.state.revision);
  assert.equal(done.state.draft.picks.length, 144);
  assert.deepEqual(done.state.draft.picks.slice(-16).map(pick => pick.teamId), order);
  assert.ok(done.state.teams.every(team => team.playerIds.length === 9));
});

test('the proposed style and shared format determine the preview, team rotation and private practice', () => {
  const { managers, teams, draft } = fixtureSeats(4);
  const order = draft.order.slice().reverse();
  const plan = practiceOrder({ teams, managers, order }, 'alex', 2, { draftStyle: 'linear', benchAllocation: 'manager' })!;
  const preview = practicePreview(plan);
  assert.deepEqual(preview.seats, [4]);
  assert.equal(preview.draftPlan.rounds, 32);
  const run = startPractice({ ...plan, seed: 18 });
  const done = playPractice(run, { type: 'fixture.draftRemaining' }, run.state.revision);
  const mine = done.state.draft.picks.filter(pick => pick.teamId.startsWith('alex-'));
  assert.equal(mine.length, 32);
  assert.ok(mine.every(pick => pick.index % 4 === 3));
  assert.deepEqual(mine.slice(0, 4).map(pick => pick.teamId), ['alex-4', 'alex-3', 'alex-2', 'alex-1']);
  assert.deepEqual(practicePreview({ teams: 4, seat: 2, draftDestination: 'pool' }).seats, [2]);
});
