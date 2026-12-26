import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceSeasonDraft, friendHistory, sampleBoard, SampleResultError, startSeasonDraft,
  type HistorySeason, type SampleResult, type SeasonDraftMode,
} from '../src/public.ts';

function season(mode: SeasonDraftMode, year: number, count: number): HistorySeason {
  const id = mode + '-' + year;
  const members = Array.from({ length: count }, (_, i) => ({ id: 'seat-' + i, name: 'Private name ' + i }));
  const draft = advanceSeasonDraft(startSeasonDraft(mode, members, {
    type: 'start', style: 'snake', seconds: 0, deadline: 1, autoFinish: true,
  }, 0), 1);
  return {
    id, leagueId: mode + '-league', name: mode === 'bracket' ? 'March' : 'Sunday', year, draft,
    results: [], rules: 'spread', people: Object.fromEntries(members.map((m, i) =>
      [m.id, { id: 'friend-' + i, name: 'Friend ' + i }])),
  };
}
function score(gameId: string, homeScore = 80, awayScore = 77): SampleResult {
  return { gameId, homeScore, awayScore };
}

test('same names stay distinct, same friends follow new seat IDs and names across seasons and modes', () => {
  const march = season('bracket', 2027, 4);
  march.people = { 'seat-0': { id: 'b', name: 'Old name' }, 'seat-3': { id: 'a', name: 'Lee' } };
  march.results = [score('bracket-1-1'), score('bracket-1-2', 83, 77)];
  const fall = season('season-long', 2027, 2);
  fall.people = { 'seat-0': { id: 'a', name: 'Lee' }, 'seat-1': { id: 'b', name: 'Lee' } };
  fall.results = [score('week-1-1', 111, 111), score('week-2-1', 94, 82)];
  const older = { ...fall, id: 'earlier', year: 2026, results: [score('week-1-1', 97, 112)] };
  const future = season('season-long', 2028, 2);
  future.draft.status = 'running';
  const before = structuredClone([march, fall, older, future]);
  const h = friendHistory([march, fall, older, future]);
  assert.deepEqual([march, fall, older, future], before);
  assert.deepEqual(h, friendHistory([fall, older, march, march, { ...fall, results: [...fall.results, ...fall.results] }]));
  assert.deepEqual(h.all.records, [
    { id: 'a', name: 'Lee', wins: 2, losses: 2, ties: 1, titles: 0 },
    { id: 'b', name: 'Lee', wins: 2, losses: 2, ties: 1, titles: 0 },
  ]);
  assert.equal(h.all.rivalries.length, 1);
  const [pair] = h.all.rivalries;
  assert.deepEqual([pair.a.id, pair.b.id, pair.aWins, pair.bWins, pair.ties], ['a', 'b', 2, 2, 1]);
  assert.deepEqual(pair.meetings.map(g => [g.year, g.name, g.round, g.aScore, g.bScore, g.winnerId]), [
    [2027, 'Sunday', 2, 82, 94, 'b'], [2027, 'Sunday', 1, 111, 111, null],
    [2027, 'March', 1, 83, 77, 'a'], [2027, 'March', 1, 77, 80, 'a'], [2026, 'Sunday', 1, 97, 112, 'b'],
  ]);
  assert.equal(h.modes.bracket.rivalries[0].aWins, 2);
  assert.equal(h.modes['season-long'].rivalries[0].aWins, 0);
  assert.deepEqual(h.modes['season-long'].rivalries[0].meetings.map(g => g.line), [null, null, null]);
  const [push, transfer] = h.modes.bracket.rivalries[0].meetings;
  assert.equal(push.reason, 'push');
  assert.equal(push.line, -6);
  assert.deepEqual(transfer, {
    leagueId: 'bracket-league', seasonId: march.id, name: 'March', year: 2027, mode: 'bracket',
    round: 1, gameId: 'bracket-1-1', reason: 'transfer', line: 6, aScore: 77, bScore: 80,
    aTeam: 'East play-in winner', bTeam: 'Cedar Heights', winnerId: 'a',
  });
  assert.doesNotMatch(JSON.stringify(h), /Old name|Private name|seat-/);
});

test('opted-out opponents, private seats, byes, pending games and other leagues have no public meeting', () => {
  const fall = season('season-long', 2026, 3);
  fall.results = [score('week-1-2', 205, 207), score('week-2-2', 199, 201)];
  fall.draft.queues['seat-0'] = ['private-queue'];
  const inherited = Object.create({ 'seat-1': fall.people['seat-1'] });
  fall.people = Object.assign(inherited, {
    'seat-0': fall.people['seat-0'], 'seat-2': fall.people['seat-2'], stray: { id: 'extra', name: 'Extra' },
  });
  const unrelated = { ...fall, id: 'elsewhere', name: 'Private league', people: {} };
  const h = friendHistory([fall, unrelated]);
  assert.deepEqual(h.all.records.map(r => r.id), ['friend-2', 'friend-0']);
  assert.equal(h.all.rivalries.length, 1);
  assert.deepEqual(h.all.rivalries[0].meetings.map(g => g.gameId), ['week-2-2']);
  assert.doesNotMatch(JSON.stringify(h), /Private|private|seat-|friend-1|Extra|205|207|week-1-2|aTeam|bTeam/);
  assert.deepEqual(friendHistory([unrelated]), friendHistory([]));
  fall.people['seat-0'] = fall.people['seat-2'];
  assert.deepEqual(friendHistory([fall]).all.rivalries, []);
});

test('only the final bracket owner earns a title, retries stay idempotent and opting out removes the title', () => {
  const march = season('bracket', 2027, 64);
  const results: SampleResult[] = [];
  march.results = results;
  for (let round = 1; round <= 6; round++) {
    assert.deepEqual(friendHistory([march]).all.titles, []);
    for (const game of sampleBoard(march.draft, results, march.rules).games) {
      if (!game.result) results.push(score(game.id));
    }
  }
  results.push(results[0]);
  const h = friendHistory([march, march]);
  assert.deepEqual(h.all.titles, [{
    seasonId: march.id, leagueId: march.leagueId, year: 2027, mode: 'bracket', name: 'March',
    friendId: 'friend-59', friendName: 'Friend 59',
  }]);
  assert.deepEqual(h.all.records.filter(x => x.titles).map(x => x.id), ['friend-59']);
  assert.deepEqual(h.all, h.modes.bracket);
  assert.equal(h.all.records.reduce((sum, r) => sum + r.wins, 0), 63);
  delete march.people['seat-59'];
  assert.deepEqual(friendHistory([march]).all.titles, []);
  results.push(score('bracket-1-1', 101, 90));
  assert.throws(() => friendHistory([march]), SampleResultError);
});

test('same-owner bracket games have no rivals and all fourteen football weeks confer no title', () => {
  const march = season('bracket', 2027, 2);
  march.results = [score('bracket-1-1')];
  const fall = season('season-long', 2027, 4);
  fall.results = sampleBoard(fall.draft, [], fall.rules).games.map(g => score(g.id));
  const h = friendHistory([march, fall]);
  assert.deepEqual(h.modes.bracket.rivalries, []);
  assert.deepEqual(h.all.titles, []);
  assert.equal(h.all.records.reduce((sum, r) => sum + r.wins, 0), 28);
  const pairs = h.all.rivalries;
  assert.deepEqual(pairs.map(p => p.meetings.length), [5, 5, 5, 5, 4, 4]);
  assert.ok(pairs.every(p => p.aWins + p.bWins + p.ties === p.meetings.length));
});
