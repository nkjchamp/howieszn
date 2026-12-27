import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceSeasonDraft, sampleBoard, startSeasonDraft, type SampleResult } from '@howieszn/domain';
import { tournamentModel } from '../src/tournamentModel.ts';

function completed(n = 4) {
  const seats = Array.from({ length: n }, (_, i) => ({ id: String(i), name: 'Seat ' + i }));
  return advanceSeasonDraft(startSeasonDraft('bracket', seats, {
    type: 'start', style: 'snake', seconds: 0, deadline: 1, autoFinish: true,
  }, 0), 1);
}

test('the four regions follow the saved 64-team draw even with out-of-order results', () => {
  const draft = completed();
  const scores = [{gameId: 'bracket-1-2', homeScore: 80, awayScore: 77}];
  const board = sampleBoard(draft, scores, 'spread');
  const { rounds, remaining } = tournamentModel(board);
  assert.deepEqual(rounds.map(r => r.length), [32,16,8,4,2,1]);
  assert.deepEqual(rounds[0].filter((_, i) => i % 8 === 0).map(m => m.region), [0,1,2,3]);
  assert.deepEqual(rounds[4][0].slots, [{awaiting:'East winner'},{awaiting:'South winner'}]);
  assert.deepEqual(rounds[4][1].slots, [{awaiting:'Midwest winner'},{awaiting:'West winner'}]);
  const transferred = rounds[0][1].advancing!;
  const settled = board.games[1];
  assert.equal(settled.reason, 'transfer');
  assert.equal(transferred.memberId, settled.away!.memberId);
  assert.equal(transferred.id, settled.home.id);
  assert.equal(remaining.length, 63);
  assert.deepEqual(remaining.find(s => s.id === settled.home.id), transferred);
  assert.equal(rounds[1][0].game, undefined);
  assert.deepEqual(rounds[1][0].slots, [{awaiting:'Game 1 winner'},{side:transferred}]);
  scores.push({gameId:'bracket-1-1',homeScore:83,awayScore:77});
  const updated = tournamentModel(sampleBoard(draft,scores,'spread'));
  assert.equal(updated.rounds[1][0].number, 33);
  assert.equal(updated.rounds[1][0].game?.id, 'bracket-2-1');
  assert.equal(updated.rounds[0][0].game?.reason, 'push');
  assert.deepEqual(updated.rounds[1][0].game?.away, transferred);
  assert.equal(updated.rounds[1][0].game?.home.memberId, board.games[0].home.memberId);
});

test('all sizes and both scoring formats map 63 pairings to one actual champion', () => {
  const results: SampleResult[] = [];
  for (let round = 1; round <= 6; round++) {
    for (let i = 1; i <= 64 / 2 ** round; i++) {
      results.push({gameId: 'bracket-' + round + '-' + i, homeScore: 80, awayScore: i % 2 ? 77 : 84});
    }
  }
  for (const n of [2,4,8,16,32,64]) for (const rule of ['spread','outright'] as const) {
    const draft = completed(n);
    const board = sampleBoard(draft, results, rule);
    const snapshot = structuredClone(board);
    const { rounds, remaining } = tournamentModel(board);
    const matches = rounds.flat();
    assert.equal(matches.length, 63);
    assert.deepEqual(matches.map(m => m.game?.id), board.games.map(g => g.id));
    assert.deepEqual(matches[62].advancing, board.champion);
    assert.deepEqual(remaining, [board.champion]);
    for (const m of matches) {
      assert.equal(m.advancing?.memberId, m.game?.ownerId);
      assert.equal(m.advancing?.id, m.game?.winnerId);
    }
    assert.deepEqual(board, snapshot);
  }
});
