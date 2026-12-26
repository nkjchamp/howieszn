import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySeasonCommand as apply, createSeason, DomainError, parseHistoryCsv,
  historyRecord, reviewHistory, seasonStandings, validateHistoryRows,
} from '../src/index.ts';
import type { HistoryRow, SeasonState } from '../src/index.ts';

const header = 'year,week,team,opponent,pointsFor,pointsAgainst,source';
const matchup: HistoryRow = {
  year: 2024, week: 7, team: 'Example A', opponent: 'Example B',
  pointsFor: 0, pointsAgainst: 103.105, source: 'Fictional sample',
};
const reverse: HistoryRow = {
  ...matchup, team: matchup.opponent, opponent: matchup.team,
  pointsFor: matchup.pointsAgainst, pointsAgainst: matchup.pointsFor, source: 'Other sample',
};
const add = (state: SeasonState, ...rows: HistoryRow[]) => apply(state, { type: 'history.import', rows });

test('imported records use either side of a matchup and stay within the year and team name', () => {
  const rows = [
    matchup, { ...reverse, week: 8, pointsFor: 0, pointsAgainst: 0.001 },
    { ...matchup, week: 9, pointsFor: 1.115, pointsAgainst: 1.115 },
    { ...matchup, year: 2023 }, { ...matchup, week: 6, team: 'Other' },
  ];
  assert.deepEqual(historyRecord(rows, 2024, matchup.team),
    { wins: 1, losses: 1, ties: 1, pointsFor: 1.116, pointsAgainst: 104.22 });
});

test('CSV import handles BOM, quoted text, escaped quotes, zero and three-decimal scores', () => {
  const csv = '\uFEFF' + header + '\r\n2024,07,"Tigers, ""West""",Étoiles 🏈,"0.00",103.105,"Sample, 2024"\r\n';
  assert.deepEqual(parseHistoryCsv(csv), [{
    ...matchup, team: 'Tigers, "West"', opponent: 'Étoiles 🏈', source: 'Sample, 2024',
  }]);
  const [row] = parseHistoryCsv(header + '\n2020,1,A,B,-1.005,1.001,sample');
  assert.equal(row.pointsFor, -1.005);
  assert.equal(row.pointsAgainst, 1.001);
});

test('malformed CSV, missing fields, imprecise scores, and trailing junk are rejected', () => {
  const valid = '2021,1,A,B,10,20,example';
  for (const csv of ['', header, header.toUpperCase() + '\n' + valid, 'week,year,team,opponent,pointsFor,pointsAgainst,source\n' + valid]) {
    assert.throws(() => parseHistoryCsv(csv), DomainError);
  }
  for (const line of [
    '2021,1,A,B,10,20', valid + ',', valid + '\n\n', valid + '\nextra',
    '2021,1,"A"junk,B,10,20,source', '2021,1,A"B,B,10,20,source', '2021,1,A,B,10,20,"source',
    '2021,1,A,B,,20,source', '2021,1,A,B,10,   ,source', '2021,1,A,B,10,20,""',
    '2021.0,1,A,B,10,20,source', '2021,1e1,A,B,10,20,source',
    ...['10.0000', '10.3456', '10abc', '0x10', '2e1', 'NaN', 'Infinity'].map(s => `2021,1,A,B,${s},20,source`),
  ]) assert.throws(() => parseHistoryCsv(header + '\n' + line), DomainError);
});

test('structured imports also enforce exact shape, labels, numeric bounds and the 500-row limit', () => {
  for (const bad of [null, undefined, {}, [], [null], ['a'], new Array(1), Array(501).fill(matchup)]) {
    assert.throws(() => validateHistoryRows(bad), DomainError);
  }
  for (const patch of [
    { pointsFor: null }, { pointsAgainst: '10' }, { pointsFor: NaN }, { pointsAgainst: Infinity },
    { pointsFor: 0.0001 }, { pointsFor: 1_000_001 }, { year: 1899 }, { year: 2101 }, { week: 0 },
    { week: 23 }, { week: 3.5 }, { score: 0 }, { source: '  ' }, { source: 'x'.repeat(101) },
    { team: '   ' }, { team: 'A\0' }, { opponent: '\ud800' }, { team: ' ' + matchup.opponent },
  ]) assert.throws(() => validateHistoryRows([{ ...matchup, ...patch }]), DomainError);
  const lines = Array(500).fill('2021,1,A,B,10,20,example').join('\n');
  assert.equal(parseHistoryCsv(header + '\n' + lines).length, 500);
  assert.throws(() => parseHistoryCsv(header + '\n' + lines + '\n2022,1,A,B,30,40,example'), DomainError);
});

test('duplicates in either orientation preserve the original evidence and add no empty batch', () => {
  const state = createSeason();
  const rows = [matchup, reverse, { ...matchup, team: ' Example A ' }];
  assert.deepEqual(reviewHistory(state, rows), { additions: [matchup], duplicates: 2, conflicts: [] });
  const saved = add(state, ...rows);
  assert.equal(state.history, undefined);
  assert.deepEqual(saved.history, [{ id: 1, rows: [matchup] }]);
  assert.deepEqual(add(saved, reverse), saved);
  const rematch = { ...matchup, week: 8 };
  const later = { ...reverse, year: 2025 };
  assert.deepEqual(add(saved, reverse, rematch, later).history?.[1], { id: 2, rows: [rematch, later] });
});

test('any score or opponent conflict blocks the entire import, including otherwise valid matchups', () => {
  const saved = add(createSeason(), matchup);
  const other = { ...matchup, team: 'C', opponent: 'D' };
  for (const conflict of [
    { ...matchup, pointsFor: 0.001 }, { ...reverse, pointsAgainst: 2 },
    { ...matchup, team: 'E' }, { ...matchup, opponent: 'F' },
  ]) {
    const rows = [other, conflict];
    assert.equal(reviewHistory(saved, rows).conflicts.length, 1);
    assert.throws(() => add(saved, ...rows), { code: 'HISTORY_CONFLICT' });
    assert.throws(() => add(createSeason(), matchup, ...rows), { code: 'HISTORY_CONFLICT' });
  }
  assert.deepEqual(saved.history, [{ id: 1, rows: [matchup] }]);
});

test('history survives drafting, simulation and reset, and undo targets exactly one batch', () => {
  const setup = add(createSeason(), matchup);
  const draft = apply(setup, { type: 'start', name: 'Sample League', teamName: 'Test Team', teamCount: 4 });
  const next = { ...matchup, week: 8 };
  const ready = apply(add(draft, next), { type: 'autodraft' });
  assert.deepEqual(ready.history, [{ id: 1, rows: [matchup] }, { id: 3, rows: [next] }]);
  assert.ok(seasonStandings(ready).every(row => row.pointsFor === 0));
  const simulated = apply(ready, { type: 'simulate' });
  const extra = add(simulated, { ...matchup, week: 9 });
  assert.deepEqual(extra.results, simulated.results);
  assert.deepEqual(seasonStandings(extra), seasonStandings(simulated));
  const undone = apply(extra, { type: 'history.undo', batchId: 3 });
  assert.deepEqual(undone.history?.map(batch => batch.id), [1, 6]);
  assert.deepEqual(undone.results, extra.results);
  assert.throws(() => apply(undone, { type: 'history.undo', batchId: 3 }), DomainError);
  const reset = apply(undone, { type: 'reset' });
  assert.equal(reset.name, 'Sample League');
  assert.deepEqual(reset.history, undone.history);
  assert.deepEqual(reset.results, []);
  assert.deepEqual(reset.picks, []);
  assert.equal(reset.phase, 'setup');
});
