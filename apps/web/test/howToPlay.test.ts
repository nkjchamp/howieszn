import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague, draftTeamIdAt } from '@howieszn/domain';
import { howToPlay } from '../src/howToPlayModel.ts';

test('the three slides use the invited manager’s actual turns in every draft format', () => {
  for (const managerCount of [2, 4, 8, 16] as const) {
    const state = createFixtureLeague({ managerCount, now: 0 });
    // Custom seats can put the same owner in consecutive draft slots.
    state.draft.order.reverse();
    if (managerCount < 16) {
      const order = state.draft.order;
      [order[1], order[managerCount]] = [order[managerCount], order[1]];
    }
    for (const mode of ['team', 'manager', 'pool']) {
      state.rules.draftDestination = mode === 'pool' ? 'pool' : 'team';
      state.rules.benchAllocation = mode === 'manager' ? 'manager' : 'team';
      state.rules.benchSpots = 2;
      for (const draftStyle of ['linear', 'snake'] as const) {
        state.rules.draftStyle = draftStyle;
        const owners = new Map(state.teams.map(t => [t.id, t.managerId]));
        const picks = Array.from({ length: 128 }, (_, i) => owners.get(draftTeamIdAt(state, i)!));
        for (const { id } of state.managers) {
          const slides = howToPlay(state, id);
          assert.equal(slides.length, 3);
          const [draft, lineup, bracket] = slides;
          assert.equal(draft.title, managerCount === 16 ? 'Draft your team' : 'Draft for ' + 16 / managerCount + ' teams');
          const style = draftStyle === 'linear' ? 'Linear draft' : 'Snake draft';
          assert.equal(draft.facts, style + ' · ' + picks.filter(owner => owner === id).length + ' picks · First pick #' + (1 + picks.indexOf(id)));
          assert.equal(draft.body.includes('reverses'), draftStyle === 'snake');
          assert.equal(draft.body.includes('one pool'), mode === 'pool' && managerCount < 16);
          assert.equal(lineup.facts.includes('shared'), mode === 'manager' && managerCount < 16);
          assert.equal(bracket.body.includes('their starters'), mode === 'manager');
          assert.equal(bracket.body.includes('entire roster'), mode !== 'manager');
          assert.equal(bracket.facts, '16 teams · 4 rounds · 1 champion');
        }
      }
    }
  }
});

test('changing bench rules updates the lineup slide without promising extra starters', () => {
  const state = createFixtureLeague({ managerCount: 4, now: 0 });
  const read = () => howToPlay(state, state.managers[1].id)[1];
  state.rules.benchSpots = 1;
  assert.equal(read().facts, '6 starters + 1 bench spot per team');
  state.rules.benchAllocation = 'manager';
  assert.equal(read().facts, '6 starters each · 4 shared bench spots');
  state.rules.benchSpots = 0;
  assert.equal(read().facts, '6 starters per team · No bench picks');
  delete state.rules.benchSpots;
  assert.equal(read().facts, '6 starters per team · No bench picks');
  assert.match(read().body, /before kickoff/);
  state.rehearsal = true;
  assert.match(read().body, /before the simulated games start/);
  assert.match(read().body, /bye or out of the playoffs score zero/);
});
