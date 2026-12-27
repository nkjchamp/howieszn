import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceSeasonDraft, recordSampleResult, sampleBoard, SampleResultError, startSeasonDraft,
  type SampleGame, type SampleResult, type SeasonDraft, type SeasonDraftMode,
} from '../src/public.ts';

function completed(mode: SeasonDraftMode = 'bracket', count = 4, style: SeasonDraft['style'] = 'snake') {
  const seats = Array.from({ length: count }, (_, i) => ({ id: 'm' + i, name: 'Seat ' + i }));
  return advanceSeasonDraft(startSeasonDraft(mode, seats, {
    type: 'start', style, seconds: 0, deadline: 1, autoFinish: true,
  }, 0), 1);
}
function score(game: SampleGame, homeScore = 80, awayScore = 77) {
  return { gameId: game.id, homeScore, awayScore };
}

test('opening matchups use the actual pick owner and the regional seeded draw', () => {
  const draft = completed();
  // Swap selections without changing any turns, then scramble the stored pool.
  const [a, b] = draft.picks;
  [a.assetId, b.assetId] = [b.assetId, a.assetId];
  draft.assets.reverse();
  const board = sampleBoard(draft, [], 'spread');
  assert.equal(board.games.length, 32);
  assert.equal(board.champion, null);
  assert.deepEqual(board.standings, []);
  assert.equal(board.games[0].home.id, 'slot-1');
  assert.equal(board.games[0].home.memberId, 'm1');
  assert.equal(board.games[0].away?.id, 'slot-61');
  const ids = new Set<string>();
  const seeds = [1, 16, 8, 9, 5, 12, 4, 13, 6, 11, 3, 14, 7, 10, 2, 15];
  for (const [i, game] of board.games.entries()) {
    assert.equal(game.round, 1);
    assert.equal(game.line, -6);
    assert.equal(game.reason, 'pending');
    for (const [j, side] of [game.home, game.away!].entries()) {
      const seed = seeds[2 * (i % 8) + j];
      assert.equal(side.detail, 'No. ' + seed + ' · ' + ['East', 'South', 'Midwest', 'West'][Math.floor(i / 8)]);
      assert.equal(side.memberId, draft.picks.find(p => p.assetId === side.id)?.memberId);
      ids.add(side.id);
    }
  }
  assert.equal(ids.size, 64);
});

test('the real winner advances with the covering manager, push, outright and same-owner rules', () => {
  const draft = completed();
  const [first, second] = sampleBoard(draft, [], 'spread').games;
  assert.notEqual(first.home.memberId, first.away!.memberId);
  for (const [home, away, reason, winner, owner] of [
    [80, 77, 'transfer', first.home, first.away!],
    [80, 74, 'push', first.home, first.home],
    [80, 73, 'cover', first.home, first.home],
    [70, 80, 'cover', first.away!, first.away!],
    [80, 77, 'outright', first.home, first.home],
  ] as const) {
    const board = sampleBoard(draft, [score(first, home, away), score(second)], reason === 'outright' ? 'outright' : 'spread');
    const settled = board.games[0];
    assert.equal(settled.line, reason === 'outright' ? null : -6);
    assert.equal(settled.reason, reason);
    assert.equal(settled.winnerId, winner.id);
    assert.equal(settled.ownerId, owner.memberId);
    assert.deepEqual(settled.home, first.home);
    assert.deepEqual(board.games.at(-1)?.home, { ...winner, memberId: owner.memberId });
  }
  const same = sampleBoard(completed('bracket', 2), [score(first)], 'spread').games[0];
  assert.equal(same.reason, 'same-owner');
  assert.equal(same.ownerId, same.home.memberId);
});

test('out-of-order scores never shift feeder slots or settle a future matchup early', () => {
  const draft = completed();
  const [a, b, c, d] = sampleBoard(draft, [], 'spread').games;
  const saves = [score(d), score(c), score(a)];
  const partial = sampleBoard(draft, saves, 'spread');
  assert.equal(partial.games.length, 33);
  assert.equal(partial.games.at(-1)?.id, 'bracket-2-2');
  assert.equal(partial.games.at(-1)?.home.id, c.home.id);
  const early = { ...score(a), gameId: 'bracket-2-1' };
  assert.throws(() => recordSampleResult(draft, saves, 'spread', early), SampleResultError);
  const ready = recordSampleResult(draft, saves, 'spread', score(b));
  const after = recordSampleResult(draft, ready, 'spread', early);
  const again = recordSampleResult(draft, after, 'spread', early);
  assert.deepEqual(again, after);
  assert.deepEqual(sampleBoard(draft, [...again, early], 'spread'), sampleBoard(draft, after, 'spread'));
  assert.throws(() => recordSampleResult(draft, after, 'spread', { ...early, homeScore: 81 }), SampleResultError);
});

for (const rules of ['spread', 'outright'] as const) {
  test('all 63 ' + rules + ' finals resolve a champion without changing the original picks', () => {
    const draft = completed('bracket', 64);
    const original = structuredClone(draft);
    let results: SampleResult[] = sampleBoard(draft, [], rules).playIns!.map(g => score(g));
    for (let round = 1; round <= 6; round++) {
      const games = sampleBoard(draft, results, rules).games.filter(g => !g.result);
      assert.equal(games.length, 64 / 2 ** round);
      for (const game of games.reverse()) {
        assert.equal(game.round, round);
        results = recordSampleResult(draft, results, rules, score(game));
      }
    }
    const board = sampleBoard(draft, results, rules);
    assert.equal(board.games.length, 63);
    assert.equal(board.champion?.id, 'slot-1');
    // Six narrow home wins keep the first team alive but the final owner
    // follows the away side's prior chain of right-hand feeders.
    assert.equal(board.champion?.memberId, rules === 'outright' ? 'm0' : 'm59');
    assert.deepEqual(sampleBoard(draft, [...results].reverse(), rules), board);
    assert.deepEqual(draft, original);
  });
}

test('Season Long rotates all member counts fairly, preserves draft rosters and reverses venues', () => {
  for (let n = 2; n <= 32; n++) {
    const draft = completed('season-long', n, 'linear');
    const board = sampleBoard(draft, [], 'outright');
    assert.equal(board.games.length, Math.ceil(n / 2) * 14);
    assert.equal(board.standings.length, n);
    const byes = new Map(draft.members.map(m => [m.id, 0]));
    const seen = new Map<string, SampleGame>();
    const cycle = n % 2 === 0 ? n - 1 : n;
    for (let week = 1; week <= 14; week++) {
      const appearances = new Set<string>();
      for (const game of board.games.filter(g => g.round === week)) {
        assert.equal(game.line, null);
        appearances.add(game.home.id);
        if (!game.away) {
          assert.equal(game.reason, 'bye');
          byes.set(game.home.id, byes.get(game.home.id)! + 1);
          continue;
        }
        appearances.add(game.away.id);
        const key = [game.home.id, game.away.id].sort().join('/');
        const previous = seen.get(key);
        if (previous) {
          assert.equal(week - previous.round, cycle);
          assert.equal(game.home.id, previous.away!.id);
        }
        seen.set(key, game);
      }
      assert.deepEqual(appearances, new Set(byes.keys()));
    }
    assert.ok(Math.max(...byes.values()) - Math.min(...byes.values()) <= 1);
  }
});

test('12 managers play 84 scores with separate head-to-head records and points, including ties', () => {
  const draft = completed('season-long', 12);
  const original = structuredClone(draft);
  const board = sampleBoard(draft, [], 'outright');
  const scores = board.games.map(g => score(g, g.round === 1 ? 110 : 100, 100));
  const final = sampleBoard(draft, [...scores, scores[0]], 'spread');
  assert.equal(final.champion, null);
  assert.equal(final.games.length, 84);
  const [opening, tie] = [final.games[0], final.games[6]];
  assert.equal(opening.reason, 'points');
  assert.equal(opening.winnerId, opening.home.memberId);
  assert.equal(opening.ownerId, opening.home.memberId);
  assert.equal(tie.reason, 'tie');
  assert.equal(tie.ownerId, null);
  for (const [i, row] of final.standings.entries()) {
    assert.equal(row.ties, 13);
    assert.equal(row.wins, i < 6 ? 1 : 0);
    assert.equal(row.losses, 1 - row.wins);
    assert.equal(row.points, 1400 + 10 * row.wins);
  }
  assert.deepEqual(draft, original);
});

test('incomplete or inconsistent draws, duplicate assets, invalid scores and byes are rejected', () => {
  const draft = completed();
  for (const bad of [
    { ...draft, status: 'closed' as const },
    { ...draft, picks: draft.picks.slice(1) },
    { ...draft, picks: [draft.picks[1], ...draft.picks.slice(1)] },
    { ...draft, picks: [{ ...draft.picks[0], assetId: draft.picks[2].assetId }, ...draft.picks.slice(1)] },
    { ...draft, assets: draft.assets.slice(1) },
    { ...draft, members: [draft.members[1], ...draft.members.slice(1)] },
  ]) assert.throws(() => sampleBoard(bad, [], 'spread'), SampleResultError);
  const first = sampleBoard(draft, [], 'spread').games[0];
  for (const result of [score(first, 80, 80), score(first, 0.3), score(first, 1, -1), score(first, NaN),
    score(first, 1000), { ...score(first), gameId: 'unknown' }]) {
    assert.throws(() => recordSampleResult(draft, [], 'spread', result), SampleResultError);
  }
  const odd = completed('season-long', 5);
  const bye = sampleBoard(odd, [], 'outright').games.find(g => !g.away)!;
  assert.throws(() => recordSampleResult(odd, [], 'outright', score(bye)), SampleResultError);
});
