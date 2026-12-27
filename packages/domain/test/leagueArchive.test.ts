import test from 'node:test';
import assert from 'node:assert/strict';
import { changeArchive, MAX_ARCHIVE_ROWS } from '../src/leagueArchive.ts';
import type { LeagueArchive } from '../src/leagueArchive.ts';

const empty: LeagueArchive = { revision: 0, batches: [] };
const game = { year: 2025, week: 1, team: 'Owls', opponent: 'Foxes', pointsFor: 103.719, pointsAgainst: 105, source: 'Recap' };
const reverse = { ...game, team: 'Foxes', opponent: 'Owls', pointsFor: 105, pointsAgainst: 103.719, source: 'CSV' };

test('archiving preserves the first source and rejects a whole conflicting batch without changing saved scores', () => {
  const saved = changeArchive(empty, { rows: [game, reverse] });
  assert.deepEqual(saved, { revision: 1, batches: [{id: 1, rows:[game]}] });
  assert.equal(changeArchive(saved, { rows: [reverse] }), saved);
  assert.throws(() => changeArchive(saved, {rows: [{...game, week: 2}, {...reverse, pointsFor: 2}]}), {code:'HISTORY_CONFLICT'});
  assert.throws(() => changeArchive(saved, {rows: [{...game, notes: 'unexpected'}]}), {code:'INVALID_HISTORY'});
  assert.deepEqual(saved.batches[0].rows, [game]);
  const added = changeArchive(saved, { rows: [game, {...game, year: 2024}] });
  const undone = changeArchive(added, {batchId: 1});
  assert.deepEqual(undone.batches.map(b => b.id), [2]);
  assert.throws(() => changeArchive(undone, {batchId: 1}), {code:'UNKNOWN_BATCH'});
  assert.deepEqual(changeArchive(undone, {rows:[game]}).batches.map(b => b.id), [2,4]);
  assert.deepEqual(empty, {revision:0, batches:[]});
});

test('the league archive cap counts only additions and frees space on undo', () => {
  const rows = Array.from({length:MAX_ARCHIVE_ROWS}, (_,i)=>({...game, team:'A'+i, opponent:'B'+i}));
  const full = { revision: 1, batches: [{id:1, rows}] };
  assert.equal(changeArchive(full, {rows:[rows[0]]}),full);
  assert.throws(() => changeArchive(full, {rows:[game]}), {code:'HISTORY_FULL'});
  assert.equal(changeArchive(changeArchive(full, {batchId:1}), {rows:[game]}).revision,3);
});
