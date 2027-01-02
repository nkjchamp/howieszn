import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSeasonDraftSetup } from '@howieszn/domain';
import { draftSettings, finishEstimate, initialDraftForm, localInput, pickLabel, timingErrors } from '../src/seasonDraftSettings.ts';

const now = Date.parse('2027-01-04T06:00:00Z'); // 1 am Eastern
const hour = 3_600_000;
const hours = { start: '02:00', end: '10:00', timeZone: 'America/New_York' };
test('both formats start with manual scheduling, one-minute clocks and optional 2–10 am breaks', () => {
  for (const mode of ['bracket', 'season-long'] as const) {
    const form = initialDraftForm(mode === 'bracket');
    assert.equal(form.method, mode === 'bracket' ? 'draft' : 'lineup');
    assert.equal(form.type, 'Standard');
    assert.equal(form.pause, false);
    assert.equal(form.hours.start, '02:00');
    assert.equal(form.hours.end, '10:00');
    assert.equal(form.hours.timeZone, 'America/New_York');
    const initial = draftSettings(form);
    assert.equal(initial.seconds, 60);
    assert.equal(initial.scheduledAt, null);
    assert.equal(initial.quietHours, undefined);
    for (const h of [1, 2, 4, 8, 12, 24]) {
      const edited = draftSettings({ ...form, type: 'Slow draft', slow: h * 3600, hours, pause: true,
        meeting: localInput(now + hour), schedule: true, end: localInput(now + hour * 25) });
      const plan = { ...validateSeasonDraftSetup(mode, edited, now, true), revision: 3 };
      const reopened = initialDraftForm(mode === 'bracket', plan);
      assert.equal(reopened.revision, 3);
      assert.equal(pickLabel(plan), 'Slow draft · ' + h + 'h per pick');
      assert.deepEqual(draftSettings(reopened, plan), edited);
    }
  }
});

test('changing type clears hidden pause and deadline settings before submitting', () => {
  const form = { ...initialDraftForm(true), hours, pause: true, end: localInput(now + hour), autoFinish: false };
  assert.equal(draftSettings(form).quietHours, undefined);
  assert.deepEqual(draftSettings({ ...form, type: 'Autopick' }),
    { style: 'snake', seconds: 0, autoFinish: true, autopick: true, scheduledAt: null, deadline: null });
  const untimed = draftSettings({ ...form, standard: 0 });
  assert.equal(untimed.autopick, undefined);
  assert.equal(untimed.autoFinish, false);
  assert.equal(pickLabel(untimed), 'Standard · Untimed');
});

test('deadlines follow meeting times and saved meetings can still start manually', () => {
  const form = { ...initialDraftForm(false), schedule: true };
  assert.ok(timingErrors(draftSettings(form), true, now).meeting);
  const meet = draftSettings({ ...form, meeting: localInput(now + hour), end: localInput(now + hour) });
  assert.ok(timingErrors(meet, true, now).end);
  const past = timingErrors({ ...meet, deadline: null }, true, now + 2 * hour);
  assert.ok(past.past);
  assert.equal(past.invalid, false);
  assert.ok(timingErrors({ ...meet, quietHours: { ...hours, end: '02:00' } }, true, now).hours);
});

test('full-clock estimates count breaks, skip untimed drafts and bound extreme schedules', () => {
  assert.equal(finishEstimate(now, 8, 3600, hours), now + 16 * hour);
  assert.equal(finishEstimate(now, 8, 3600), now + 8 * hour);
  assert.equal(finishEstimate(now, 8, 0), null);
  assert.equal(finishEstimate(now, 8, 3600, { ...hours, start: '' }), null);
  assert.equal(finishEstimate(now, 256, 86400, { ...hours, end: '01:59' }), Infinity);
});

test('immediate pickups are optional for new full lineups and opt-in for existing drafts', () => {
  const form = initialDraftForm(false);
  const setup = draftSettings(form);
  assert.equal(setup.pickups, 'free');
  assert.equal(draftSettings({ ...form, method: 'quick' }).pickups, undefined);
  assert.equal(draftSettings(initialDraftForm(true)).pickups, undefined);
  for (const pickups of ['free', 'off', undefined] as const) {
    const plan = { ...setup, pickups, revision: 4 };
    assert.equal(draftSettings(initialDraftForm(false, plan), plan).pickups, pickups ?? 'off');
  }
});
