import { strict as assert } from 'node:assert';
import test from 'node:test';
import { draftLayout, draftTeamIdAt, fixtureSeats } from '@howieszn/domain';
import { defaultManagerOrder, describeOrder, moveManager, swapSeats } from '../src/draftOrderModel.ts';

test('every pair of first-round seats can trade places and swap back at every supported count', () => {
  for (const count of [2, 4, 8, 16] as const) {
    const { teams, managers, draft: { order } } = fixtureSeats(count);
    for (let a = 1; a <= 16; a++) for (let b = a; b <= 16; b++) {
      const swapped = swapSeats(order, a, b);
      assert.equal(swapped[b - 1], order[a - 1]);
      assert.deepEqual(swapSeats(swapped, a, b), order);
      const layout = describeOrder({ teams, managers, order: swapped });
      assert.equal(layout.issue, null);
      assert.ok(layout.groups.every(group => group.seats.length === 16 / count));
    }
    assert.deepEqual(order, teams.map(team => team.id));
  }
});

test('manager ranking shifts whole groups even after individual swaps, preserving each team sequence', () => {
  for (const count of [2, 4, 8, 16] as const) {
    const { teams, managers, draft } = fixtureSeats(count);
    const order = swapSeats(swapSeats(draft.order, 1, 16), 2, 9);
    const { groups } = describeOrder({ teams, managers, order });
    for (let a = 0; a < count; a++) for (let b = 0; b < count; b++) {
      const moved = describeOrder({ teams, managers, order: moveManager(groups, a, b) });
      assert.equal(moved.issue, null);
      assert.equal(moved.groups[b].manager.id, groups[a].manager.id);
      assert.deepEqual(moved.groups[b].seats.map(s => s.number), groups[b].seats.map(s => s.number));
      assert.deepEqual(moved.groups[b].seats.map(s => s.team.id), groups[a].seats.map(s => s.team.id));
      assert.deepEqual(moveManager(moved.groups, b, a), order);
    }
  }
});

test('incomplete, overlapping or foreign assignments show an issue instead of a partial board', () => {
  const { teams, managers, draft } = fixtureSeats(4);
  for (const order of [draft.order.slice(1), draft.order.with(2, 'unknown'), draft.order.with(2, draft.order[0])]) {
    const layout = describeOrder({ teams, managers, order });
    assert.ok(layout.issue);
    assert.deepEqual(layout.seats, []);
    assert.deepEqual(layout.groups, []);
  }
});

test('manager seats match the draft, including a custom team rotation after the ranking is reset', () => {
  for (const count of [2, 4, 8, 16] as const) {
    const { teams, managers, draft } = fixtureSeats(count);
    const order = swapSeats(swapSeats(draft.order, 1, 16), 2, 9);
    const { groups } = describeOrder({ teams, managers, order });
    const moved = moveManager(groups, 0, count - 1);
    const after = describeOrder({ teams, managers, order: moved });
    const restored = defaultManagerOrder(after.groups, managers);
    assert.deepEqual(describeOrder({ teams, managers, order: restored }).groups.map(group => group.manager), managers);
    for (const sequence of [order, moved, restored]) {
      const { groups: visible } = describeOrder({ teams, managers, order: sequence });
      for (const mode of [{ draftDestination: 'pool' }, { benchAllocation: 'manager' }] as const) {
        for (const draftStyle of ['linear', 'snake'] as const) {
          const state = { teams, managers, draft: { order: sequence }, rules: { ...mode, draftStyle, benchSpots: 2 } };
          const layout = draftLayout(state);
          assert.equal(layout.width, count);
          assert.equal(layout.rounds, 128 / count);
          assert.equal(layout.starterRounds, 96 / count);
          assert.deepEqual(layout.order, visible.map(group => group.seats[0].team.id));
          visible.forEach((group, seat) => {
            const original = groups.find(row => row.manager.id === group.manager.id)!;
            original.seats.forEach(({ team }, round) => {
              const position = draftStyle === 'snake' && round % 2 ? count - seat - 1 : seat;
              assert.equal(draftTeamIdAt(state, round * count + position), team.id);
            });
          });
        }
      }
    }
  }
});
