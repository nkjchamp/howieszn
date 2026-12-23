import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague } from '@howieszn/domain';
import { guideFor, initialGuide } from '../src/invitationGuide.ts';

test('welcome requires the completed invitation redirect and the matching league in this tab', () => {
  const path = new URL('https://example.test/?league=sunday#welcome');
  assert.equal(initialGuide(path, () => 'sunday'), 'pending');
  assert.equal(initialGuide(path, () => 'monday'), null);
  assert.equal(initialGuide(path, () => null), null);
  assert.equal(initialGuide(path, () => { throw new Error('Storage disabled'); }), 'pending');
  path.pathname = '/api/join';
  assert.equal(initialGuide(path, () => 'sunday'), null);
  path.pathname = '/';
  path.hash = '';
  assert.equal(initialGuide(path, () => 'sunday'), null);
  path.pathname = '/how-to-play';
  assert.equal(initialGuide(path, () => 'sunday'), 'replay');
});

test('only the invited manager sees a confirmation, which closes when the lobby draft starts', () => {
  const state = createFixtureLeague();
  const [commissioner, friend] = state.managers;
  assert.equal(guideFor('pending', state, commissioner), null);
  assert.equal(guideFor('pending', state, friend), 'lobby');
  assert.equal(guideFor('replay', state, friend), 'replay');
  assert.equal(guideFor(null, state, friend), null);
  state.phase = 'draft';
  state.draft.status = 'running';
  assert.equal(guideFor('lobby', state, friend), null);
});

test('a late private join waits out the manager’s live turn and gives way on the next one', () => {
  const state = createFixtureLeague();
  const friend = state.managers[1];
  state.phase = 'draft';
  state.draft.status = 'running';
  assert.equal(guideFor('pending', state, friend), 'joined');
  state.draft.picks.push({ index: 0, round: 1, teamId: state.draft.order[0], playerId: null, source: 'autopick' });
  assert.equal(guideFor('pending', state, friend), 'pending');
  assert.equal(guideFor('joined', state, friend), null);
  state.draft.picks.push({ index: 1, round: 1, teamId: state.draft.order[1], playerId: null, source: 'autopick' });
  assert.equal(guideFor('pending', state, friend), 'joined');
  state.phase = 'active';
  state.draft.status = 'complete';
  assert.equal(guideFor('pending', state, friend), 'joined');
});
