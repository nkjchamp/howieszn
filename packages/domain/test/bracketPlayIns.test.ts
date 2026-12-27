import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceSeasonDraft, assignBracket, friendHistory, randomBracketStart, recordSampleResult, sampleBoard,
  sampleFinalCount, startSeasonDraft, type SampleResult, type SeasonDraft,
} from '../src/public.ts';

function completed(random: boolean, count = 4): SeasonDraft {
  const members = Array.from({ length: count }, (_, i) => ({ id: 'seat-' + i, name: 'Player ' + i }));
  if (random) return assignBracket('bracket', members, randomBracketStart, 0, () => 0);
  return advanceSeasonDraft(startSeasonDraft('bracket', members, {
    type: 'start', style: 'snake', seconds: 0, deadline: 1, autoFinish: true,
  }, 0), 1);
}
const score = (gameId: string, homeScore = 73, awayScore = 74) => ({ gameId, homeScore, awayScore });

test('each play-in fills the assigned seed across every room size, including after reconnect and a duplicate', () => {
  for (const random of [true, false]) for (const count of [2, 4, 8, 16, 32, 64]) {
    const draft = completed(random, count);
    const snapshot = structuredClone(draft);
    const { playIns } = sampleBoard(draft, [], 'spread');
    assert.deepEqual(playIns!.map(g => [g.slotId, g.region, g.matchupId]), [
      ['slot-61', 'East', 'bracket-1-1'], ['slot-62', 'South', 'bracket-1-9'],
      ['slot-43', 'Midwest', 'bracket-1-21'], ['slot-44', 'West', 'bracket-1-29'],
    ]);
    let ledger: SampleResult[] = [];
    for (const [i, play] of playIns!.reverse().entries()) {
      assert.equal(play.line, null);
      const final = score(play.id, i % 2 ? 82 : 80, 81);
      ledger = recordSampleResult(draft, ledger, 'spread', final);
      assert.deepEqual(recordSampleResult(draft, ledger, 'spread', final), ledger);
      const board = sampleBoard(JSON.parse(JSON.stringify(draft)), ledger.slice().reverse(), 'spread');
      const entrant = board.games.find(g => g.id === play.matchupId)!.away!;
      assert.equal(entrant.name, i % 2 ? play.home.name : play.away!.name);
      assert.equal(entrant.id, play.slotId);
      assert.equal(entrant.memberId, draft.picks.find(p => p.assetId === play.slotId)!.memberId);
      assert.equal(board.games.length, 32);
      assert.equal(board.champion, null);
    }
    assert.equal(sampleFinalCount(ledger), 0);
    assert.deepEqual(draft, snapshot);
  }
});

test('ties, late or unknown entrants and attempts to select another winner are refused', () => {
  const draft = completed(false);
  const post = (result: SampleResult, ledger: SampleResult[] = []) => recordSampleResult(draft, ledger, 'spread', result);
  const [east] = sampleBoard(draft, [], 'spread').playIns!;
  assert.throws(() => post(score(east.id, 77, 77)), /winner/);
  assert.throws(() => post(score('play-in-slot-1')), /play-in/);
  assert.throws(() => post(score(east.matchupId)), /play-in/);
  assert.throws(() => post(score(east.id, 81), [score(east.id)]), /different final/);
  // Legacy finals remain readable and repeatable but never acquire a new entrant.
  const legacy = [score(east.matchupId)];
  assert.deepEqual(post(legacy[0], legacy), legacy);
  assert.throws(() => post(score(east.id), legacy), /play-in/);
  const previous = sampleBoard(draft, legacy, 'spread');
  assert.equal(previous.games[0].away!.name, 'East play-in winner');
  assert.ok(previous.playIns!.every(p => p.id !== east.id));
  const next = post(score(previous.playIns![0].id), legacy);
  assert.deepEqual(sampleBoard(draft, next, 'spread').games[0], previous.games[0]);
});

test('a play-in winner can win the championship with no extra finals or rivalry meetings', () => {
  for (const rules of ['spread', 'outright'] as const) {
    const draft = completed(false, 64);
    const people = Object.fromEntries(draft.members.map(m => [m.id, m]));
    const { playIns } = sampleBoard(draft, [], rules);
    const [east] = playIns!;
    const history = () => friendHistory([{ id: 'spring', name: 'Spring', leagueId: 'cup', year: 2027,
      draft, rules, people, results }]).all;
    let results = playIns!.map(p => score(p.id));
    assert.deepEqual(history().rivalries, []);
    // East's entrant is away in game one, then wins every game as favorite.
    for (let round = 1; round <= 6; round++) {
      for (const game of sampleBoard(draft, results, rules).games.filter(g => g.round === round)) {
        results = recordSampleResult(draft, results, rules, score(game.id, game.id === east.matchupId ? 67 : 89, 80));
      }
    }
    const { champion } = sampleBoard(draft, results, rules);
    assert.equal(champion?.name, east.away!.name);
    assert.equal(champion?.memberId, east.away!.memberId);
    assert.equal(champion?.id, east.slotId);
    assert.equal(sampleFinalCount(results), 63);
    const { rivalries, titles } = history();
    assert.equal(titles[0].friendId, champion.memberId);
    const meetings = rivalries.flatMap(r => r.meetings);
    assert.equal(meetings.length, 63);
    assert.equal(meetings.find(m => m.gameId === east.matchupId)!.bTeam, east.away!.name);
  }
});
