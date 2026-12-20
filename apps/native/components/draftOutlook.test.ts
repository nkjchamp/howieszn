import { strict as assert } from 'node:assert';
import test from 'node:test';
import { draftWarning, wildCardLabel } from './draftOutlook.ts';

const player = { id: 'one', name: 'Kai', nflTeam: 'BUF', fixture: false, rank: 7, position: 'WR' } as const;

test('the draft labels projections, home and away without implying a kickoff', () => {
  assert.equal(wildCardLabel({ kind: 'game', opponent: 'JAX', home: false, projected: true }), 'Proj. at JAX');
  assert.equal(wildCardLabel({ kind: 'game', opponent: 'SEA', home: true, projected: false }), 'vs SEA');
  assert.equal(wildCardLabel({ kind: 'unknown', projected: false }), 'Opponent TBD');
  assert.equal(wildCardLabel({ kind: 'bye', projected: true }), 'Projected bye');
  assert.equal(wildCardLabel({ kind: 'out', projected: false }), 'Missed playoffs');
});

test('draft warnings distinguish bye timing, missed playoffs and last-game inactivity', () => {
  assert.equal(draftWarning(player), '');
  assert.equal(draftWarning(player, { kind: 'game', projected: false }), '');
  assert.match(draftWarning(player, { kind: 'bye', projected: true }), /If the seeds hold/);
  assert.match(draftWarning({ ...player, inactive: true }, { kind: 'bye', projected: false }),
    /Wild Card bye.*zero in the first round.*Inactive last game/);
  assert.match(draftWarning(player, { kind: 'out', projected: false }), /missed the playoffs.*zero points/);
});
