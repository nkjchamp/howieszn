import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actSeasonDraft, lineupOwners, lineupReplay, lineupResults, lineupRoster, pickupLineup, sampleBoard,
  SeasonDraftError, seasonDraftView, startSeasonDraft, type SeasonDraft, type SeasonDraftCommand,
} from '../src/public.ts';

const seats = (count: number) => Array.from({ length: count }, (_, index) => ({ id: 'm' + index, name: 'Manager ' + index }));
const start = {
  type: 'start', seconds: 0, deadline: null, autoFinish: true, style: 'snake', autopick: true, confirmAutopick: true,
} as const;
const room = (count = 3) => startSeasonDraft('season-long', seats(count), {
  ...start, seasonFormat: 'lineup', pickups: 'free',
}, 0);
const play = (draft: SeasonDraft) => actSeasonDraft(draft, {
  type: 'simulate', revision: draft.revision, week: draft.lineupSeason!.weeks.length + 1,
}, null, 1000);
function pickup(draft: SeasonDraft, memberId: string, addId?: string) {
  const owners = lineupOwners(draft);
  const starters = Object.values(draft.lineupSeason!.lineups[memberId]);
  return { type: 'pickup', week: draft.lineupSeason!.weeks.length + 1, revision: draft.revision, memberId,
    addId: addId ?? draft.assets.find(a => !owners.has(a.id))!.id,
    dropId: lineupRoster(draft, memberId).find(p => !starters.includes(p.id))!.id } as const;
}

test('the draft stays frozen through pickup, release, re-acquisition, week lock and replay', () => {
  const first = play(room());
  const frozen = structuredClone(first);
  const roster = lineupRoster(first, 'm0');
  const replay = lineupReplay(first, 'm0', 1);
  const command = pickup(first, 'm0');
  const own = actSeasonDraft(first, command, 'm0', 1000);
  assert.deepEqual(first, frozen);
  assert.deepEqual(own.lineupSeason!.lineups, first.lineupSeason!.lineups);
  assert.equal(lineupOwners(own).get(command.addId), 'm0');
  assert.equal(lineupOwners(own).has(command.dropId), false);
  const second = play(actSeasonDraft(own, pickup(own, 'm1', command.dropId), 'm1', 1001));
  assert.equal(lineupOwners(second).get(command.dropId), 'm1');
  const third = play(actSeasonDraft(second, pickup(second, 'm2'), 'm2', 1002));
  const loaded: SeasonDraft = JSON.parse(JSON.stringify(seasonDraftView(third, 'm1')));
  assert.deepEqual(loaded.picks, first.picks);
  assert.deepEqual(loaded.lineupSeason!.weeks[0], first.lineupSeason!.weeks[0]);
  assert.deepEqual(lineupRoster(loaded, 'm0', 1), roster);
  assert.deepEqual(lineupReplay(loaded, 'm0', 1), replay);
  assert.equal(lineupReplay(loaded, 'm0', 2) !== null, true);
  assert.deepEqual(lineupResults(loaded)[0], lineupResults(first)[0]);
  assert.deepEqual(sampleBoard(loaded, [], 'outright').games[0], sampleBoard(first, [], 'outright').games[0]);
  assert.equal(lineupOwners(loaded).size, loaded.picks.length);
});

test('a replacement can start in the released slot, but a required slot cannot stay empty', () => {
  const draft = room(12);
  const line = draft.lineupSeason!.lineups.m0;
  const owners = lineupOwners(draft);
  const assets = draft.assets.filter(a => !owners.has(a.id));
  const kicker = assets.find(a => a.player!.position === 'K')!;
  const other = assets.find(a => a.player!.position === 'WR')!;
  const move = { ...pickup(draft, 'm0', kicker.id), dropId: line['DEF/K'] };
  const preview = pickupLineup(draft, move);
  assert.equal(preview?.['DEF/K'], kicker.id);
  const updated = actSeasonDraft(draft, move, 'm0', 100);
  assert.deepEqual(updated.lineupSeason!.lineups.m0, preview);
  const final = play(updated).lineupSeason!.weeks[0];
  assert.equal(final.lineups.m0['DEF/K'], kicker.id);
  assert.ok(Number.isFinite(final.scores[kicker.id]));
  assert.ok(Number.isFinite(final.scores[other.id]));
  assert.ok(Number.isFinite(final.totals.m0));
  assert.equal(pickupLineup(draft, { ...move, addId: other.id }), null);
  assert.throws(() => actSeasonDraft(draft, { ...move, addId: other.id }, 'm0', 101), SeasonDraftError);
});

test('only one current member can claim a free agent for the current open week', () => {
  const draft = room(32);
  const a = pickup(draft, 'm0'), b = pickup(draft, 'm1', a.addId);
  const after = actSeasonDraft(draft, a, 'm0', 1000);
  const reject = (d: SeasonDraft, cmd: Extract<SeasonDraftCommand, { type:'pickup' }>, memberId: string | null) =>
    assert.throws(() => actSeasonDraft(d, cmd, memberId, 1001), SeasonDraftError);
  for (const actor of ['m1', 'outside', null]) reject(draft, a, actor);
  for (const addId of ['unknown', a.dropId, b.dropId]) reject(draft, { ...a, addId }, 'm0');
  for (const dropId of [a.addId, b.dropId, 'unknown']) reject(draft, { ...a, dropId }, 'm0');
  reject(draft, { ...a, week: 2 }, 'm0');
  reject(after, b, 'm1');
  reject(after, { ...b, revision: after.revision }, 'm1');
  assert.equal(lineupOwners(after).size, 256);
  assert.equal(lineupRoster(after, 'm0').length, 8);
  assert.ok(play(after).lineupSeason!.weeks[0]);
});

test('opt-in for old leagues, commissioner control, Quick, Bracket, and season close', () => {
  const draft = room();
  const old = { ...draft, pickups: undefined };
  const policy = { type: 'pickup-policy', revision: old.revision, week: 1, pickups: 'free' } as const;
  assert.throws(() => actSeasonDraft(old, pickup(old, 'm0'), 'm0', 100), /turned off/);
  assert.throws(() => actSeasonDraft(old, policy, 'm1', 100), /commissioner/);
  const enabled = actSeasonDraft(old, policy, null, 100);
  const updated = actSeasonDraft(enabled, pickup(enabled, 'm0'), 'm0', 101);
  let closed = actSeasonDraft(updated, { ...policy, revision: updated.revision, pickups: 'off' }, null, 102);
  assert.deepEqual(lineupRoster(closed, 'm0'), lineupRoster(updated, 'm0'));
  assert.throws(() => actSeasonDraft(closed, pickup(closed, 'm0'), 'm0', 103), /turned off/);
  for (let week = 1; week <= 14; week++) closed = play(closed);
  assert.throws(() => actSeasonDraft(closed, { ...policy, week: 15, revision: closed.revision }, null, 104), /open week/);
  for (const mode of ['bracket', 'season-long'] as const) {
    assert.throws(() => startSeasonDraft(mode, seats(2), { ...start, pickups: 'free' }, 0), SeasonDraftError);
    const quick = startSeasonDraft(mode, seats(2), start, 0);
    assert.throws(() => actSeasonDraft(quick, policy, null, 100), SeasonDraftError);
  }
});
