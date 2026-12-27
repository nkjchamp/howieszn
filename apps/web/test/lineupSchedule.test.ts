import assert from 'node:assert/strict';
import test from 'node:test';
import { actSeasonDraft, advanceSeasonDraft, sampleBoard, startSeasonDraft } from '@howieszn/domain';
import { lineupSchedule } from '../src/lineupSchedule.ts';

function season(count: number, weeks: number) {
  const members = Array.from({ length: count }, (_, i) => ({ id: 'm' + i, name: 'Coach ' + i }));
  let draft = advanceSeasonDraft(startSeasonDraft('season-long', members, {
    type: 'start', style: 'snake', deadline: 1, seconds: 0, autoFinish: true, seasonFormat: 'lineup',
  }, 0), 1);
  for (let week = 1; week <= weeks; week++) {
    draft = actSeasonDraft(draft, { type: 'simulate', week, revision: draft.revision }, null, 1 + week);
  }
  return draft;
}

test('a manager sees 14 weeks, their scores first on either side and the next matchup', () => {
  const board = sampleBoard(season(12, 1), [], 'outright');
  const original = structuredClone(board);
  const first = lineupSchedule(board, 'm0', 2)!;
  const other = lineupSchedule(board, 'm11', 2)!;
  assert.equal(first.rows.length, 14);
  assert.equal(first.record, '0–1–0');
  assert.equal(first.rows[0].score, '76.18–96.94');
  assert.equal(first.rows[0].status, 'Loss');
  assert.equal(other.record, '1–0–0');
  assert.equal(other.rows[0].matchup, 'at Coach 0');
  assert.equal(other.rows[0].score, '96.94–76.18');
  assert.equal(first.summary, 'Week 2 vs Coach 2');
  assert.equal(first.rows[1].status, 'Open');
  assert.equal(first.rows[2].status, 'Upcoming');
  assert.equal(first.rows[2].score, null);
  assert.equal(first.rematch, null);
  assert.equal(lineupSchedule(board, 'unknown', 2), null);
  assert.deepEqual(board, original);
});

test('byes have no score and a rematch uses the latest final against the same seat', () => {
  const draft = season(3, 6);
  // These two opponents share a display name. Seat 0 last faced seat 2 in week 5 and seat 1 in week 6.
  draft.members[1].name = 'Coach 2';
  const totals = draft.lineupSeason!.weeks[4].totals;
  totals.m0 = totals.m2 = 83.5;
  const board = sampleBoard(draft, [], 'outright');
  const view = lineupSchedule(board, 'm0', 7)!;
  assert.equal(view.summary, 'Week 7 bye · Week 8 vs Coach 2');
  assert.equal(view.rematch, 'Last meeting · Week 5 · Tie 83.50–83.50');
  assert.equal(view.rows[0].score, null);
  assert.equal(view.rows[0].status, 'Bye');
  assert.equal(view.rows[6].status, 'Bye');
  assert.equal(view.record.split('–').map(Number).reduce((n, m) => n + m, 0), 4);
});

test('on a completed schedule the original weeks remain accessible without crowning a champion', () => {
  const draft = season(12, 14);
  const board = sampleBoard(JSON.parse(JSON.stringify(draft)), [], 'outright');
  for (const manager of draft.members) {
    const schedule = lineupSchedule(board, manager.id, 15)!;
    assert.equal(schedule.summary, 'Schedule complete');
    assert.equal(schedule.rematch, null);
    assert.equal(new Set(schedule.rows.map(row => row.gameId)).size, 14);
    assert.ok(schedule.rows.every(row => row.score));
  }
  assert.equal(board.champion, null);
});
