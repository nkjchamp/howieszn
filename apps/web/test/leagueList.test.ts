import assert from 'node:assert/strict';
import test from 'node:test';
import { leagueList } from '../src/leagueList.ts';
import { examples, fresh, pastScores, sampleHistory } from '../src/sampleLeagues.ts';
import type { Season } from '../src/leagueDirectory.ts';

function season(leagueId: string, year: number, other: Partial<Season> = {}): Season {
  return { id: leagueId + year, leagueId, year, mode: 'bracket', name: 'Spring',
    count: 4, capacity: 4, phase: 'complete', ...other };
}

test('My leagues separates identical names, groups by stable league ID and preserves the most urgent pick', () => {
  const privateSeasons = [season('pool', 2026, { name: 'Old name', yourPick: true }), season('pool', 2027)];
  const list = leagueList([
    { id: 'legacy', name: 'Football friends', seasons: [
      season('legacy', 2026, { mode: 'playoffs', name: 'Multiplayer rehearsal' }), ...privateSeasons,
    ] },
    { id: 'social', name: 'Friends', social: true, seasons: [season('other', 2027), season('fall', 2027, {mode: 'season-long'})] },
  ]);
  assert.equal(list.length, 4);
  assert.equal(list[0].id, 'pool');
  assert.equal(list[0].name, 'Spring');
  assert.equal(list[0].group, undefined);
  assert.deepEqual(list[0].seasons.map(s => s.year), [2027, 2026]);
  assert.equal(list.at(-1)?.name, 'Football friends');
  assert.equal(list.filter(l => l.group?.id === 'social').length, 2);
  assert.equal(privateSeasons[0].year, 2026);
});

test('rehearsal includes a close series across two modes, opt-out and standalone isolation', () => {
  const scores = pastScores(), drafts = fresh();
  const sharing = [0,2,3,4,5,6];
  const initial = sampleHistory(examples, drafts, scores, sharing);
  const pair = initial.all.rivalries[0];
  assert.deepEqual([pair.a.name, pair.b.name, pair.aWins, pair.bWins], ['Lee', 'Casey', 13, 14]);
  assert.deepEqual(new Set(pair.meetings.map(m => m.mode)), new Set(['bracket', 'season-long']));
  assert.deepEqual(initial.all.titles.map(t => t.year), [2026, 2025]);
  scores['office-2027'] = { results: [{gameId:'week-1-1', homeScore: 80, awayScore: 50}], rules:'outright' };
  assert.deepEqual(sampleHistory(examples, drafts, scores, sharing), initial);
  scores['spring-2027'] = { results: [{gameId:'bracket-1-1', homeScore: 83, awayScore: 77}], rules:'spread' };
  const updated = sampleHistory(examples, drafts, scores, sharing).all.rivalries[0];
  assert.deepEqual([updated.aWins, updated.bWins], [14, 14]);
  const withdrawn = sampleHistory(examples, drafts, scores, sharing.slice(1));
  assert.doesNotMatch(JSON.stringify(withdrawn), /"Lee"/);
  assert.equal(withdrawn.all.titles.length, 1);
});
