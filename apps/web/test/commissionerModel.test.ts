import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague, type NflField } from '@howieszn/domain';
import { commissionerAccess, fieldChanges } from '../src/commissionerModel.ts';

const field: Omit<NflField, 'players'> = {
  asOf: 1, season: 2026, projected: true, source: 'Test',
  teams: ['BUF', 'CIN', 'DEN'].map((code, i) => ({ code, name: code, seed: i + 1, conference: 'AFC' })),
};

test('pre-draft tools close at the draft and real resets close at kickoff', () => {
  const state = createFixtureLeague({ now: 0 });
  assert.equal(commissionerAccess(state, 0).field, false);
  state.nfl = field;
  state.fixture = false;
  const kickoff = state.roundFirstKickoffAt!['1'];
  assert.deepEqual(commissionerAccess(state, 0), { field: true, bracket: true, reset: false, closed: false });
  state.draft.status = 'running';
  state.phase = 'draft';
  assert.deepEqual(commissionerAccess(state, kickoff - 1), { field: false, bracket: false, reset: true, closed: false });
  assert.deepEqual(commissionerAccess(state, kickoff), { field: false, bracket: false, reset: false, closed: true });
  state.phase = 'archived';
  state.draft.status = 'complete';
  state.rehearsal = true;
  assert.equal(commissionerAccess(state, kickoff + 1).reset, true);
});

test('field review distinguishes qualification, seed movement, official status and no change', () => {
  assert.equal(fieldChanges(field, structuredClone(field)), 'Same teams and seeds');
  const update = structuredClone(field);
  update.teams[1].seed = 3;
  update.teams[2].seed = 2;
  assert.equal(fieldChanges(field, update), '2 seeds changed');
  update.teams[2].code = 'JAX';
  update.projected = false;
  assert.equal(fieldChanges(field, update), 'JAX in · DEN out · 1 seed changed · Field confirmed');
});
