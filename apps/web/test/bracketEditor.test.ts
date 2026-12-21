import { strict as assert } from 'node:assert';
import test from 'node:test';
import { createFixtureLeague, defaultBracketOrder } from '@howieszn/domain';
import { drawKey, openingOrder, swapOptions } from '../src/bracketEditorModel.ts';

test('the editor only offers reversible swaps that preserve 16 teams and eight distinct-owner matchups', () => {
  for (const managerCount of [2, 4, 8, 16] as const) {
    const state = createFixtureLeague({ managerCount });
    const order = openingOrder(state);
    assert.deepEqual(order, defaultBracketOrder(state));
    const owners = new Map(state.teams.map(t => [t.id, t.managerId]));
    for (let from = 0; from < 16; from++) {
      const options = swapOptions(state, order, from);
      assert.ok(options.some((o, to) => !o.issue && Math.floor(to / 2) !== Math.floor(from / 2)));
      for (const [to, { teamIds, issue }] of options.entries()) {
        assert.equal(teamIds[from], order[to]);
        assert.equal(teamIds[to], order[from]);
        assert.deepEqual(new Set(teamIds), new Set(order));
        const self = teamIds.some((id, i) => i % 2 === 0 && owners.get(id) === owners.get(teamIds[i + 1]));
        assert.equal(!!issue, self);
        if (!issue) assert.deepEqual(swapOptions(state, teamIds, from)[to].teamIds, order);
      }
    }
    assert.deepEqual(openingOrder(state), order);
  }
});

test('a remote matchup change or seat claim requires review but a private queue update does not', () => {
  const state = createFixtureLeague();
  const original = drawKey(state);
  state.revision++;
  state.draft.queues[state.teams[0].id].push('player-1');
  assert.equal(drawKey(state), original);
  state.matchups.reverse();
  assert.notEqual(drawKey(state), original);
  state.matchups.reverse();
  state.teams[0].name = 'Friend · Team 01';
  assert.notEqual(drawKey(state), original);
});
