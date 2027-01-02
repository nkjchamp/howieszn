import test from 'node:test';
import assert from 'node:assert/strict';
import type { Directory, Season } from '../src/leagueDirectory.ts';
import { priority, switchEntries, timingLabel } from '../src/leagueJump.mjs';

const start = Date.UTC(2027, 0, 5, 17);
const game = (id: string, more: Partial<Season> = {}): Season => ({
  id, leagueId: id, name: id, mode: 'bracket', phase: 'lobby', year: 2027, count: 2, capacity: 2, ...more,
});

test('switcher exposes only account games, builds local destinations, and searches across mode, year and group', () => {
  const directory: Directory = { role: 'manager', username: 'jules', groups: [
    { name: 'Private', id: 'storage', seasons: [
      game('Side pool'), game('Legacy', { mode: 'playoffs' }),
    ] },
    { name: 'Sundays', id: 'a', social: true, seasons: [
      game('West', { mode: 'season-long', phase: 'running', yourPick: true }),
    ] },
    { name: 'The North', id: 'b', seasons: [
      game('abc&redirect=/other', { mode: 'playoffs', footballType: 'push', href: 'https://bad.example', year: 2026 }),
    ] },
  ] };
  assert.deepEqual(switchEntries({ ...directory, username: undefined }, ''), []);
  const list = switchEntries(directory, 'West');
  assert.deepEqual(list.map(e => [e.name, e.active, e.href]), [
    ['West', true, '/leagues.html?draft=West'],
    ['Side pool', false, '/leagues.html?season=Side%20pool'],
    ['The North', false, '/push?seat=abc%26redirect%3D%2Fother'],
  ]);
  assert.deepEqual(switchEntries(directory, 'West', 'sunday 27 long WEST'), [list[0]]);
  assert.deepEqual(switchEntries(directory, 'West', 'privaTE'), []);
  assert.deepEqual(switchEntries(directory, 'West', '2026 push'), [list[2]]);
});

test('closest picks take precedence, followed by active drafts and then scheduled times', () => {
  const list = [
    game('Later', { draftAt: start + 50 }), game('Past', { phase: 'archived' }),
    game('Mine', { phase: 'draft', yourPick: true, pickDueAt: start + 100 }),
    game('Open'), game('Next', { kickoffAt: start }), game('Now', { phase: 'running' }),
    game('First', { phase: 'supplemental', yourPick: true, pickDueAt: start + 60 }),
  ];
  assert.deepEqual(list.sort(priority).map(s => s.id), ['First','Mine','Now','Next','Later','Open','Past']);
  assert.match(timingLabel(list[0]), /^Pick by /);
  assert.equal(timingLabel({ ...list[0], yourPick: false }), '');
  assert.equal(timingLabel({ ...list[0], phase: 'paused' }), '');
  assert.equal(timingLabel({ ...list[3], pendingKickoff: true }), 'Kickoff pending');
  assert.match(timingLabel(list[3]), /^Kickoff · /);
  assert.match(timingLabel(list[4]), /^Draft · /);
  assert.match(timingLabel({ ...list[4], phase: 'cut' }), /^Playoff draft · /);
});
