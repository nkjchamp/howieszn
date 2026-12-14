import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague, type Position, type StatKey } from '@howieszn/domain';
import { setPositionRule, withoutDuplicateOffRules } from '../src/scoringOverrides.ts';

const initial = () => createFixtureLeague({ now: 0 }).rules.scoring;
const wins = 'nflTeamWins';

test('turning a position bonus on and off returns setup to its original state, even after a rate edit', () => {
  const scoring = initial();
  const bonus = { ...scoring.base[wins], enabled: true, value: 9 };
  const selected = setPositionRule(scoring, 'QB', wins, bonus);
  assert.deepEqual(selected.positions.QB, { nflTeamWins: bonus });
  const cleared = setPositionRule(selected, 'QB', wins, { ...bonus, enabled: false });
  assert.deepEqual(cleared, initial());
  assert.equal(Object.hasOwn(cleared.positions, 'QB'), false);
  assert.equal(selected.positions.QB?.[wins]?.enabled, true);
  assert.equal(scoring.base[wins].enabled, false);
});

test('an explicit opt-out from an enabled base survives, re-enabling with the base rate restores inheritance', () => {
  const scoring = initial();
  scoring.base[wins].enabled = true;
  const excluded = setPositionRule(scoring, 'QB', wins, { ...scoring.base[wins], enabled: false });
  assert.equal(excluded.positions.QB?.[wins]?.enabled, false);
  assert.deepEqual(withoutDuplicateOffRules(excluded), excluded);
  assert.deepEqual(setPositionRule(excluded, 'QB', wins, scoring.base[wins]), scoring);
});

test('removing one rule preserves other stats and other positions', () => {
  const scoring = initial();
  const bonus = { ...scoring.base[wins], enabled: true };
  const custom = setPositionRule(setPositionRule(scoring, 'TE', wins, bonus), 'QB', 'passingYards',
    { ...scoring.base.passingYards, value: 20 });
  const selected = setPositionRule(custom, 'QB', wins, bonus);
  assert.deepEqual(setPositionRule(selected, 'QB', wins, scoring.base[wins]), custom);
  assert.deepEqual(setPositionRule(selected, 'QB', wins), custom);
  assert.equal(Object.keys(selected.positions.QB!).length, 2);
});

test('matching a base value removes the override across every scoring position and stat', () => {
  for (const position of ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'] satisfies Position[]) {
    const scoring = initial();
    for (const key of Object.keys(scoring.base) as StatKey[]) {
      const base = scoring.base[key];
      const changed = setPositionRule(scoring, position, key, { ...base, enabled: !base.enabled });
      assert.equal(changed.positions[position]?.[key]?.enabled, !base.enabled);
      assert.deepEqual(setPositionRule(changed, position, key, base), scoring);
      if (base.enabled) {
        const differentRate = setPositionRule(scoring, position, key, { ...base, value: base.value + 0.5 });
        assert.ok(differentRate.positions[position]?.[key]);
        assert.deepEqual(setPositionRule(differentRate, position, key, base), scoring);
      }
    }
  }
});

test('previously saved off-on-off copies are cleaned for editing without mutating the saved snapshot', () => {
  const scoring = initial();
  const passing = { ...scoring.base.passingTouchdowns, value: 6 };
  scoring.positions = {
    QB: { nflTeamWins: { ...scoring.base[wins], value: 7 }, passingTouchdowns: passing },
    K: { nflTeamWins: { ...scoring.base[wins] } },
    RB: { nflTeamWins: { ...scoring.base[wins], enabled: true } },
  };
  const clean = withoutDuplicateOffRules(scoring);
  assert.deepEqual(clean.positions, { QB: { passingTouchdowns: passing }, RB: scoring.positions.RB });
  assert.equal(scoring.positions.QB?.nflTeamWins?.value, 7);
  assert.ok(scoring.positions.K);
  assert.equal(withoutDuplicateOffRules(clean), clean);
});
