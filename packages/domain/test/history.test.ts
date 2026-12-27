import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DomainError, parseHistoryCsv,
  historyRecord, reviewHistory, validateHistoryRows,
} from '../src/public.ts';
import type { HistoryRow } from '../src/public.ts';

const header = 'year,week,team,opponent,pointsFor,pointsAgainst,source';
const matchup: HistoryRow = {
  year: 2024, week: 7, team: 'Example A', opponent: 'Example B',
  pointsFor: 0, pointsAgainst: 103.105, source: 'Fictional sample',
};
const reverse: HistoryRow = {
  ...matchup, team: matchup.opponent, opponent: matchup.team,
  pointsFor: matchup.pointsAgainst, pointsAgainst: matchup.pointsFor, source: 'Other sample',
};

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

test('duplicate and reversed matchups never replace original evidence or the first accepted source', () => {
  const rows = [matchup, reverse, { ...matchup, team: ' Example A ' }];
  assert.deepEqual(reviewHistory([], rows), {
    additions: [matchup], duplicates: 2, conflicts: [], statuses: ['new', 'duplicate', 'duplicate'],
  });
  const saved = [Object.freeze(matchup)];
  const rematch = { ...matchup, week: 8 };
  const later = { ...reverse, year: 2025 };
  const review = reviewHistory(saved, [reverse, rematch, later]);
  assert.deepEqual(review, {
    additions: [rematch, later], duplicates: 1, conflicts: [], statuses: ['duplicate', 'new', 'new'],
  });
  assert.deepEqual(saved, [matchup]);
  assert.equal(reviewHistory([], [reverse]).duplicates, 0);
});

test('review flags changed scores or opponents in incoming and saved rows without mutating either', () => {
  const other = { ...matchup, team: 'C', opponent: 'D' };
  for (const conflict of [
    { ...matchup, pointsFor: 0.001 }, { ...reverse, pointsAgainst: 2 },
    { ...matchup, team: 'E' }, { ...matchup, opponent: 'F' },
  ]) {
    const rows = [other, conflict];
    const review = reviewHistory([matchup], rows);
    assert.deepEqual(review.statuses, ['new', 'conflict']);
    assert.equal(review.conflicts.length, 1);
    assert.match(review.conflicts[0], /Row 3 conflicts with 2024 week 7.*Fictional sample/);
    assert.deepEqual(reviewHistory([], [matchup, ...rows]).statuses, ['new', 'new', 'conflict']);
    assert.deepEqual(rows, [other, conflict]);
  }
});

test('reject invisible, markup or misleading labels and normalize equivalent text before review', () => {
  for (const label of ['\u2066test', '\u202erows', '\u200b', '\u200d', '\u0085top', 'Could\u2028split', '<b>Team</b>', '\ufffd']) {
    for (const field of ['team', 'opponent', 'source']) {
      assert.throws(() => validateHistoryRows([{ ...matchup, [field]: label }]), { code: 'INVALID_HISTORY' });
    }
  }
  const row = { ...matchup, team: 'Équipe' };
  assert.deepEqual(reviewHistory([row], [{ ...row, team: 'E\u0301quipe' }]).statuses, ['duplicate']);
  assert.throws(() => validateHistoryRows([{ ...row, opponent: 'E\u0301quipe' }]), DomainError);
});

test('an oversized UTF-8 CSV is rejected before tokenizing it', () => {
  assert.throws(() => parseHistoryCsv(header + '\n' + '🏈'.repeat(270000)), /1 MB/);
});
