import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, createFixtureLeague, draftNote, gameLabel, gameTitle, playoffBracket, sourceLabel, teamMarker } from '../src/public.ts';

test('compact team numbers stay distinct and accessible labels describe both future feeders and published results', () => {
  const state = createFixtureLeague({ now: 0 });
  const team = state.teams[0];
  team.name = 'Mika · Team 01';
  assert.deepEqual(teamMarker(team), { name: 'Mika', number: '1' });
  assert.deepEqual(teamMarker({ ...team, name: 'Mika' }), { name: 'Mika', number: '' });
  const tree = playoffBracket(state);
  const first = gameLabel(tree[0][0], team.managerId);
  assert.match(first, /Mika · Team 01, your team/);
  assert.doesNotMatch(first, /points|winner/);
  assert.equal(gameTitle(tree[3][0]), 'Super Bowl');
  assert.equal(sourceLabel(tree[1][3], 0), 'Winner of Wild Card matchup 7');
  assert.equal(sourceLabel(tree[1][3], 1), 'Winner of Wild Card matchup 8');
  assert.equal(gameLabel(tree[2][1], 'alex'),
    'Conference · Matchup 2. Winner of Divisional matchup 3 versus Winner of Divisional matchup 4');
  state.matchups[0].winnerTeamId = team.id;
  state.matchups[0].status = 'review';
  state.matchups[0].scoreAtSettlement = [43.2, 0];
  const reviewed = playoffBracket(state);
  assert.match(gameLabel(reviewed[0][0], team.managerId), /43\.20 points, winner.*0\.00 points\. Needs review/);
  assert.match(gameLabel(reviewed[1][0], team.managerId), /Mika · Team 01, your team versus Winner of Wild Card matchup 2/);
});

test('pregame notes follow custom draft order and show pool progress on every team belonging to the manager', () => {
  const state = createFixtureLeague({ now: 0 });
  const [first, , , , second] = state.teams;
  [state.draft.order[0], state.draft.order[4]] = [state.draft.order[4], state.draft.order[0]];
  assert.equal(draftNote(state, first), 'Seat 5 · 0 of 6 drafted');
  state.rules.draftDestination = 'pool';
  const ctx = { actorId: first.managerId, now: 100 };
  const drafting = applyCommand(state, { type: 'draft.start' }, ctx);
  const pick = applyCommand(drafting, { type: 'draft.autopick' }, ctx);
  assert.equal(draftNote(pick, second), 'Seat 1 · 1 of 24 drafted to pool');
  assert.equal(draftNote(pick, first), 'Seat 5 · 1 of 24 drafted to pool');
  assert.equal(draftNote(pick, state.teams[1]), 'Seat 2 · 0 of 24 drafted to pool');
});
