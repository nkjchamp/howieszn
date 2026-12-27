import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceSeasonDraft, recordSampleResult, sampleBoard, startSeasonDraft, type SampleResult } from '@howieszn/domain';
import { managerSchedule, previewMatches, previewOutcome, previewScores, tournamentModel } from '../src/tournamentModel.ts';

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
    for (const member of draft.members) {
      const rows = managerSchedule(rounds, board.playIns, member.id);
      if (board.champion?.memberId === member.id) {
        assert.equal(rows.length, 1);
        assert.equal(rows[0].status, 'champion');
        assert.deepEqual(rows[0].teams, [board.champion]);
        assert.equal(rows[0].open.id, 'bracket-6-1');
      } else assert.deepEqual(rows, []);
    }
    for (const m of matches) {
      assert.equal(m.advancing?.memberId, m.game?.ownerId);
      assert.equal(m.advancing?.id, m.game?.winnerId);
    }
    assert.deepEqual(board, snapshot);
  }
});

test('manager games follow the transferred team through a pending opponent and a same-manager matchup', () => {
  const draft = completed();
  const scores = [
    { gameId: 'play-in-slot-61', homeScore: 74, awayScore: 81 },
    { gameId: 'bracket-1-1', homeScore: 80, awayScore: 77 },
  ];
  const spread = sampleBoard(draft, scores, 'spread');
  const { home, away } = spread.games[0];
  const current = tournamentModel(spread);
  const acquired = managerSchedule(current.rounds, spread.playIns, away!.memberId)[0];
  assert.equal(acquired.status, 'waiting');
  assert.equal(acquired.open.id, 'bracket-1-1');
  assert.equal(acquired.number, 33);
  assert.deepEqual(acquired.teams, [{ ...home, memberId: away!.memberId }]);
  assert.deepEqual(acquired.opponent, { awaiting: 'Game 2 winner' });
  const former = managerSchedule(current.rounds, spread.playIns, home.memberId);
  assert.ok(!former.some(g => g.teams.some(t => t.id === home.id)));
  for (const rules of ['outright', 'spread'] as const) {
    const push = [{ ...scores[1], homeScore: rules === 'spread' ? 83 : 80 }, scores[0]];
    const board = sampleBoard(draft, push, rules);
    const [kept] = managerSchedule(tournamentModel(board).rounds, board.playIns, home.memberId);
    assert.deepEqual(kept.teams, [home]);
  }
  scores.push({ gameId: 'bracket-1-2', homeScore: 83, awayScore: 77 });
  const next = sampleBoard(draft, scores, 'spread');
  const [meeting] = managerSchedule(tournamentModel(next).rounds, next.playIns, away!.memberId);
  assert.equal(meeting.status, 'ready');
  assert.equal(meeting.open.id, 'bracket-2-1');
  assert.deepEqual(meeting.teams, [meeting.open.home, meeting.open.away]);
  assert.equal(meeting.opponent, undefined);
});

test('play-ins link directly to the feeder and settled entrants keep their next matchup', () => {
  const draft = completed(64);
  const before = sampleBoard(draft, [], 'spread');
  const play = before.playIns![0];
  const owner = play.home.memberId;
  const [slot] = managerSchedule(tournamentModel(before).rounds, before.playIns, owner);
  assert.equal(slot.status, 'play-in');
  assert.equal(slot.open.id, play.id);
  assert.equal(slot.teams[0].id, play.slotId);
  assert.deepEqual(slot.opponent, { side: before.games[0].home });
  const after = sampleBoard(draft, [{ gameId: play.id, homeScore: 70, awayScore: 80 }], 'spread');
  const [resolved] = managerSchedule(tournamentModel(after).rounds, after.playIns, owner);
  assert.equal(resolved.status, 'ready');
  assert.equal(resolved.open.id, play.matchupId);
  assert.equal(resolved.teams[0].name, play.away!.name);
});

test('every team appears once across manager schedules for partial and older draws', () => {
  for (const n of [2, 4, 8, 16, 32, 64]) {
    const draft = completed(n);
    const board = sampleBoard(draft, [
      { gameId: 'bracket-1-2', homeScore: 80, awayScore: 77 },
      { gameId: 'bracket-1-9', homeScore: 71, awayScore: 90 },
    ], 'spread');
    const { rounds, remaining } = tournamentModel(board);
    const all = draft.members.flatMap(m => managerSchedule(rounds, board.playIns, m.id));
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    assert.deepEqual(all.flatMap(r => r.teams).sort(byId), [...remaining].sort(byId));
    assert.ok(all.every(r => !!r.open));
    assert.equal(managerSchedule(rounds, undefined, 'stranger').length, 0);
  }
});

test('the score preview skips unresolved play-ins, incomplete pairings and accepted finals', () => {
  const draft = completed();
  const before = sampleBoard(draft, [], 'spread');
  const ready = previewMatches(tournamentModel(before).rounds, before.playIns);
  assert.equal(ready.length, 28);
  assert.ok(!ready.some(m => m.id === 'bracket-1-1'));
  const match = ready.find(m => m.id === 'bracket-1-2')!;
  const waiting = previewOutcome(draft, before, match, '82', '77');
  assert.ok(typeof waiting !== 'string');
  assert.equal(waiting.next, 33);
  assert.deepEqual(waiting.opponent, { awaiting: 'Game 1 winner' });
  for (const value of ['', '1.5', '-1', '1000', '077']) {
    assert.equal(typeof previewOutcome(draft, before, match, value, '77'), 'string');
  }
  const board = sampleBoard(draft, [
    { gameId: 'play-in-slot-61', homeScore: 74, awayScore: 81 },
    { gameId: match.id, homeScore: 82, awayScore: 77 },
  ], 'spread');
  const options = previewMatches(tournamentModel(board).rounds, board.playIns);
  assert.ok(!options.some(m => m.id === match.id || m.number === 33));
  const opener = options.find(m => m.number === 1)!;
  assert.equal(opener.game.away.name, 'Summit Tech');
  const preview = previewOutcome(draft, board, opener, '80', '77');
  assert.ok(typeof preview !== 'string');
  assert.deepEqual(preview.opponent, { side: { ...match.game.home, memberId: match.game.away.memberId } });
  const same = sampleBoard(draft, [
    { gameId: 'play-in-slot-61', homeScore: 74, awayScore: 81 },
    { gameId: match.id, homeScore: 83, awayScore: 77 },
    { gameId: opener.id, homeScore: 80, awayScore: 77 },
  ], 'spread');
  const next = previewMatches(tournamentModel(same).rounds, same.playIns).find(m => m.number === 33)!;
  const kept = previewOutcome(draft, same, next, '80', '77');
  assert.ok(typeof kept !== 'string');
  assert.equal(kept.reason, 'same-owner');
  assert.equal(kept.advancing.memberId, preview.advancing.memberId);
});

test('manager previews agree with actual settlement on both sides of the line, a push, an upset and outright wins', () => {
  const draft = completed(64);
  const scores = [{ gameId: 'play-in-slot-61', homeScore: 74, awayScore: 81 }];
  for (const rule of ['spread', 'outright'] as const) {
    const board = sampleBoard(draft, scores, rule);
    const match = previewMatches(tournamentModel(board).rounds, board.playIns)[0];
    const before = structuredClone({ board, draft, scores });
    const examples = previewScores(match.game.line);
    const reasons = examples.map(([, a, b]) => {
      const preview = previewOutcome(draft, board, match, a, b);
      assert.ok(typeof preview !== 'string');
      const result = { gameId: match.id, homeScore: Number(a), awayScore: Number(b) };
      const settled = sampleBoard(draft, recordSampleResult(draft, scores, rule, result), rule);
      assert.deepEqual(preview.advancing, tournamentModel(settled).rounds[0][0].advancing);
      return preview.reason;
    });
    assert.deepEqual(reasons, rule === 'spread' ? ['transfer', 'push', 'cover', 'cover'] : ['outright', 'outright']);
    assert.deepEqual({ board, draft, scores }, before);
  }
});

test('the projected title belongs to the manager who controls the winner, even after a transfer', () => {
  const draft = completed(64);
  const scores: SampleResult[] = [];
  for (let round = 1; round < 6; round++) {
    for (let i = 1; i <= 64 / 2 ** round; i++) {
      scores.push({ gameId: 'bracket-' + round + '-' + i, homeScore: 80, awayScore: 70 });
    }
  }
  const board = sampleBoard(draft, scores, 'spread');
  const [title] = previewMatches(tournamentModel(board).rounds, board.playIns);
  const preview = previewOutcome(draft, board, title, '82', '77');
  assert.ok(typeof preview !== 'string');
  assert.equal(preview.advancing.memberId, title.game.away.memberId);
  assert.equal(preview.advancing.id, title.game.home.id);
  assert.equal(preview.next, undefined);
  assert.equal(preview.opponent, undefined);
  assert.equal(board.champion, null);
});
