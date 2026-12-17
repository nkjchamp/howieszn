import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, createFixtureLeague } from '@howieszn/domain';
import { pickRows, picksCsv } from '../src/draftLog.ts';

function results(mode: 'pool' | 'manager' | 'team') {
  const league = createFixtureLeague({ managerCount: 4, now: 0 });
  league.rules.benchSpots = 2;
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
    assert.deepEqual([rows[15].seat, rows[16].seat, rows[16].label], [16, 16, '2.01']);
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
