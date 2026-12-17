import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, createFixtureLeague } from '@howieszn/domain';
import { pickRows, picksCsv } from '../src/draftLog.ts';

function results(mode: 'pool' | 'manager' | 'team', style: 'snake' | 'linear' = 'snake') {
  const league = createFixtureLeague({ managerCount: 4, now: 0 });
  league.rules.benchSpots = 2;
  league.rules.draftStyle = style;
  league.rules.draftDestination = mode === 'pool' ? 'pool' : 'team';
  league.rules.benchAllocation = mode === 'manager' ? 'manager' : 'team';
  const context = { actorId: league.managers[0].id, now: 1 };
  const draft = applyCommand(league, { type: 'draft.start' }, context);
  return applyCommand(draft, { type: 'fixture.draftRemaining' }, context);
}

test('draft history keeps the seat, snake turn and original destination through every bench format', () => {
  for (const mode of ['pool', 'manager', 'team'] as const) {
    const state = results(mode);
    const rows = pickRows(state);
    assert.equal(rows.length, 128);
    const width = mode === 'team' ? 16 : 4;
    assert.deepEqual([rows[width - 1].seat, rows[width].seat, rows[width].label], [width, width, '2.01']);
    assert.equal(rows[127].label, mode === 'team' ? '8.16' : '32.04');
    assert.equal(rows[95].bench, false);
    assert.equal(rows[96].bench, true);
    const destination = rows[96].destination;
    if (mode === 'pool') assert.match(destination, / · Pool$/);
    else if (mode === 'manager') assert.match(destination, / · Shared bench$/);
    else assert.equal(destination, state.teams.find(t => t.id === rows[96].pick.teamId)?.name);
    // Captures and lineup moves never rewrite the draft.
    for (const team of state.teams) team.playerIds = [];
    assert.deepEqual(pickRows(state), rows);
    assert.equal(picksCsv(rows).trim().split('\r\n').length, 129);
  }
});

test('the spreadsheet export escapes formula names, quotes and newlines and omits private queues and audit text', () => {
  const state = results('pool');
  state.managers[0].name = ' =SUM(1,2)\r\n"Coach"';
  state.draft.queues[state.draft.order[0]] = ['private'];
  state.audit[0].summary = 'sensitive';
  const csv = picksCsv(pickRows(state));
  assert.ok(csv.includes(`"' =SUM(1,2)  ""Coach"""`));
  assert.doesNotMatch(csv, /private|sensitive/);
  assert.equal(csv.trim().split('\n').length, 129);
});

test('linear history and CSV keep each manager in the same seat even as the destination rotates', () => {
  for (const mode of ['pool', 'manager', 'team'] as const) {
    const rows = pickRows(results(mode, 'linear'));
    const width = mode === 'team' ? 16 : 4;
    const csv = picksCsv(rows).split('\r\n');
    for (const [index, row] of rows.entries()) {
      const position = index % width + 1;
      const round = Math.floor(index / width) + 1;
      assert.equal(row.seat, position);
      assert.equal(row.managerId, rows[position - 1].managerId);
      assert.equal(row.label, round + '.' + String(position).padStart(2, '0'));
      assert.equal(row.bench, index >= 96);
      assert.ok(csv[index + 1].startsWith(`"${index + 1}","${round}","${position}","${position}",`));
    }
    if (mode === 'manager') assert.notEqual(rows[0].destination, rows[4].destination);
  }
});
