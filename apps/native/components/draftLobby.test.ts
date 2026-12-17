import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, createFixtureLeague, getPublicView } from '@howieszn/domain';
import { initialSchedule, localDay, localDraftTime, pickLabel, readSchedule, reviewUndo, undoCommand } from './draftLobby.ts';

test('a draft time is optional, local to each device and survives other rule edits', () => {
  const now = new Date(2026, 11, 31, 20, 0).getTime();
  const at = new Date(2027, 0, 1, 20, 0).getTime();
  const fields = initialSchedule(now);
  assert.deepEqual(fields, { day: localDay(now, 1), hour: '8', minute: '00', period: 'PM' });
  assert.equal(readSchedule(fields, now, null).at, at);
  assert.equal(readSchedule({ ...fields, hour: '12', period: 'AM' }, now, null).at, new Date(2027, 0, 1).getTime());
  assert.equal(readSchedule({ ...fields, hour: '12' }, now, null).at, fields.day);
  assert.ok(readSchedule(fields, at, null).error);
  assert.ok(readSchedule(fields, now, at).error);
  assert.ok(readSchedule({ ...fields, hour: '0' }, now, null).error);
  assert.ok(readSchedule({ ...fields, minute: '60' }, now, null).error);
  const state = createFixtureLeague({ now });
  const context = { actorId: 'alex', now };
  const saved = applyCommand(state, { type: 'rules.update', rules: { ...state.rules, draftAt: at } }, context);
  const updated = applyCommand(saved, { type: 'rules.update', rules: { ...saved.rules, benchSpots: 1 } }, context);
  assert.equal(updated.rules.draftAt, at);
  const cleared = applyCommand(updated, { type: 'rules.update', rules: { ...updated.rules, draftAt: null } }, context);
  assert.equal(cleared.rules.draftAt, null);
  assert.equal(cleared.rules.benchSpots, 1);
  assert.equal(cleared.draft.status, 'lobby');
});

test('local dates follow daylight saving and preserve the saved instant at a repeated hour', () => {
  const zone = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const start = Date.parse('2027-03-13T12:00:00-05:00');
    const day = localDay(start, 1);
    assert.equal(day - start, 23 * 60 * 60_000);
    assert.ok(readSchedule({ day, hour: '2', minute: '30', period: 'AM' }, start, null).error);
    const second = Date.parse('2027-11-07T01:30:00-05:00');
    assert.equal(readSchedule(initialSchedule(start, second), start, null, second).at, second);
    assert.match(localDraftTime(second), /1:30/);
    process.env.TZ = 'America/Los_Angeles';
    assert.match(localDraftTime(second), /11:30/);
    assert.equal(readSchedule(initialSchedule(start, second), start, null).at, second);
  } finally {
    if (zone == null) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test('undo confirmation targets only the reviewed paused pick and records a public reason', () => {
  const ctx = { actorId: 'alex', now: 100 };
  const state = createFixtureLeague({ now: 0 });
  const running = applyCommand(state, { type: 'draft.start' }, ctx);
  const picked = applyCommand(running, { type: 'draft.autopick' }, ctx);
  const paused = applyCommand(picked, { type: 'draft.pause' }, ctx);
  assert.equal(reviewUndo(picked, 'alex', ctx.now), null);
  assert.equal(reviewUndo(paused, paused.managers[1].id, ctx.now), null);
  const review = reviewUndo(paused, 'alex', ctx.now)!;
  assert.equal(pickLabel(review.pick, paused.draft.order.length), '1.01');
  assert.equal(pickLabel({ ...review.pick, index: 16, round: 2 }, paused.draft.order.length), '2.01');
  for (const reason of [' ', 'x'.repeat(161), '\0']) {
    assert.equal(undoCommand(paused, 'alex', ctx.now, review, reason), null);
  }
  const changed = applyCommand(paused, { type: 'draft.clock', seconds: 30 }, ctx);
  assert.equal(undoCommand(changed, 'alex', ctx.now, review, 'Late click'), null);
  const replaced = { ...review, pick: { ...review.pick, playerId: null } };
  assert.equal(undoCommand(paused, 'alex', ctx.now, replaced, 'Late click'), null);
  const undo = undoCommand(paused, 'alex', ctx.now, review, '  Late click  ')!;
  assert.deepEqual(undo, { type: 'draft.undo', expectedPickIndex: 0, expectedPlayerId: review.pick.playerId, reason: 'Late click' });
  const restored = applyCommand(paused, undo, ctx);
  const publicEvent = getPublicView(restored, state.managers[1].id).audit.at(-1);
  assert.equal(publicEvent?.type, 'draft.undo');
  assert.match(publicEvent!.summary, /Late click/);
  assert.equal(reviewUndo(restored, 'alex', ctx.now), null);
  assert.equal(restored.draft.status, 'paused');
});
