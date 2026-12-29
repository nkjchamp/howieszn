import assert from 'node:assert/strict';
import test from 'node:test';
import { classicNavigation } from '../src/classicNavigation.ts';

test('Classic keeps bracket, rosters and player pool in the same order for both league roles', () => {
  for (const commissioner of [true, false]) {
    assert.deepEqual(classicNavigation(commissioner).map(({ id, text }) => [id, text]), [
      ['home', 'League'],
      ['matchups', 'Matchups'],
      ['teams', 'Teams'],
      ['draft', 'Draft'],
      ['setup', commissioner ? 'Settings' : 'Rules'],
    ]);
  }
});
