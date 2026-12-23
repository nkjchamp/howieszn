import assert from 'node:assert/strict';
import test from 'node:test';
import { draftCalendar, draftCountdown, draftFields, draftMessage, readDraftTime } from '../src/draftTimeModel.ts';

test('a commissioner sets a local time and viewers see the same instant in their own zones', t => {
  const zone = process.env.TZ;
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  process.env.TZ = 'America/New_York';
  const at = Date.UTC(2027, 0, 8, 1, 30);
  const { at: saved } = readDraftTime({ date: '2027-01-07', time: '20:30' }, null, at - 100, null);
  assert.equal(saved, at);
  process.env.TZ = 'America/Los_Angeles';
  assert.deepEqual(draftFields(saved), { date: '2027-01-07', time: '17:30' });
  process.env.TZ = 'Asia/Kolkata';
  assert.deepEqual(draftFields(saved), { date: '2027-01-08', time: '07:00' });
});

test('DST gaps never silently move a meeting, repeated hours preserve the saved instant', t => {
  const zone = process.env.TZ;
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  process.env.TZ = 'America/New_York';
  assert.match(readDraftTime({ date: '2027-03-14', time: '02:30' }, null, 0, null).issue!, /time zone/);
  const later = Date.parse('2027-11-07T01:30:00-05:00');
  const fields = draftFields(later);
  assert.equal(readDraftTime(fields, later, 0, null).at, later);
  assert.equal(readDraftTime(fields, null, 0, null).at, later - 3_600_000);
});

test('empty, changed and unchanged dates have distinct save rules, with kickoff an exclusive limit', () => {
  const at = Date.UTC(2027, 0, 9, 12);
  const fields = draftFields(at);
  assert.deepEqual(readDraftTime(draftFields(), at, 0, null), { at: null });
  assert.ok(readDraftTime({ ...fields, time: '' }, at, 0, null).issue);
  assert.ok(readDraftTime({ ...fields, date: '' }, at, 0, null).issue);
  assert.ok(readDraftTime({ ...fields, date: '2027-02-31' }, at, 0, null).issue);
  assert.ok(readDraftTime({ ...fields, date: '10000-01-01' }, at, 0, null).issue);
  assert.ok(readDraftTime(fields, null, at, null).issue);
  assert.ok(readDraftTime(fields, undefined, at - 1, at).issue);
  assert.ok(readDraftTime(fields, undefined, at - 1, 0).issue);
  assert.deepEqual(readDraftTime(fields, null, at - 1, at + 1), { at });
  assert.deepEqual(readDraftTime(fields, at, at + 1, at - 1), { at });
});

test('the meeting countdown switches to waiting and never promises an automatic start', () => {
  assert.equal(draftCountdown(61 * 60_000, 0), 'In 1h 1m');
  assert.equal(draftCountdown(25 * 3_600_000, 0), 'In 1d 1h');
  assert.equal(draftCountdown(1000, 999), 'In 1 min');
  assert.equal(draftCountdown(1000, 1000), 'Waiting for start');
});

test('calendar and copied details link directly to the signed-in room without invite secrets', () => {
  const event = {
    id: '1b6c48d7-9388-4707-8a99-b001c966c8de', name: 'Playoff Pool', revision: 24,
    origin: 'https://secret:secret@howieszn.example/api/join?token=secret#secret', at: Date.UTC(2027, 0, 8, 1, 30),
  };
  const message = draftMessage(event);
  assert.ok(message.includes('https://howieszn.example/draft?league=' + event.id));
  assert.doesNotMatch(message, /secret/);
  assert.doesNotMatch(draftMessage({ ...event, id: 'demo-league' }), /\?league=/);
  const name = 'Playoffs, January; Coast\\Coast\r\nATTENDEE:fake' + '🏈'.repeat(30);
  const raw = draftCalendar({ ...event, name }, Date.UTC(2026, 11, 24));
  assert.ok(raw.endsWith('END:VCALENDAR\r\n'));
  assert.ok(raw.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  const lines = raw.replaceAll('\r\n ', '').split('\r\n');
  assert.ok(lines.includes('DTSTART:20270108T013000Z'));
  assert.ok(lines.includes('DTSTAMP:20261224T000000Z'));
  assert.ok(lines.includes('SEQUENCE:24'));
  assert.ok(lines.includes('TRIGGER:-PT15M'));
  assert.ok(lines.includes('URL:https://howieszn.example/draft?league=' + event.id));
  assert.ok(lines.includes('SUMMARY:Playoffs\\, January\\; Coast\\\\Coast ATTENDEE:fake' + '🏈'.repeat(30) + ' · Howieszn draft'));
  assert.doesNotMatch(raw, /secret|\nATTENDEE:/);
});

test('the live rehearsal uses the first Week 16 game as its exclusive draft deadline', () => {
  const kickoff = Date.UTC(2026, 11, 25, 1, 15);
  const before = kickoff - 60_000;
  assert.equal(readDraftTime(draftFields(before), null, 0, kickoff, 16).at, before);
  assert.match(readDraftTime(draftFields(kickoff), null, 0, kickoff, 16).issue!, /before the first Week 16 kickoff/);
  assert.match(readDraftTime(draftFields(kickoff + 60_000), null, kickoff, kickoff, 16).issue!, /Week 16 game has started/);
  assert.match(readDraftTime(draftFields(kickoff), null, 0, kickoff).issue!, /playoff kickoff/);
});
