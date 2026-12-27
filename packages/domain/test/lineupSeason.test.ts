import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actSeasonDraft, advanceSeasonDraft, autoSeasonAsset, eligibleSeasonAssets, eligibleSlots, friendHistory,
  fitRoster, lineupReplay, lineupResults, lineupRoster, recordSampleResult, sampleBoard, scoreFixturePerformance, seasonDraftTurn,
  seasonDraftView, SeasonDraftError, SLOTS, startSeasonDraft, swappedLineup, weeklyStats, type SeasonDraft,
} from '../src/public.ts';

const start = { type: 'start', seconds: 30, deadline: 50_000, autoFinish: true, style: 'snake', seasonFormat: 'lineup' } as const;
const seats = (count: number) => Array.from({ length: count }, (_, i) => ({ id: 'm' + i, name: 'Coach ' + i }));
const room = (count: number) => startSeasonDraft('season-long', seats(count), start, 0);
const finish = (draft: SeasonDraft) => advanceSeasonDraft(draft, 50_000);
const simulate = (draft: SeasonDraft, week: number) =>
  actSeasonDraft(draft, { type: 'simulate', week, revision: draft.revision }, null, 50_000 + week);
const proposals = (draft: SeasonDraft, id: string) => {
  const lineup = draft.lineupSeason!.lineups[id];
  const reserves = lineupRoster(draft, id).filter(p => !Object.values(lineup).includes(p.id));
  const reserve = reserves.find(p => p.position === 'WR')!;
  return { type: 'swap', week: 1, revision: draft.revision, starterId: lineup.WR, reserveId: reserve.id } as const;
};

function verifyLineups(draft: SeasonDraft) {
  assert.equal(draft.status, 'complete');
  assert.equal(draft.rounds, 8);
  assert.equal(new Set(draft.picks.map(p => p.assetId)).size, draft.members.length * 8);
  for (const { id } of draft.members) {
    const players = lineupRoster(draft, id);
    const lineup = draft.lineupSeason!.lineups[id];
    assert.equal(players.length, 8);
    assert.equal(new Set(Object.values(lineup)).size, 6);
    for (const slot of SLOTS) {
      const player = players.find(p => p.id === lineup[slot])!;
      assert.ok(eligibleSlots(player).includes(slot));
    }
  }
}

test('automatic draft completes every supported size with six legal starters and two reserves', () => {
  for (let n = 2; n <= 32; n++) {
    const draft = finish(room(n));
    assert.equal(new Set(draft.assets.map(a => a.name)).size, draft.assets.length);
    verifyLineups(draft);
    assert.equal(draft.lineupSeason!.weeks.length, 0);
    assert.equal(autoSeasonAsset(draft), null);
    assert.deepEqual(advanceSeasonDraft(draft, 100_000), draft);
  }
});

test('an entire league chasing the same position always has a legal finish', () => {
  let draft = startSeasonDraft('season-long', seats(12), { ...start, style: 'linear' }, 0);
  while (draft.status === 'running') {
    const actor = seasonDraftTurn(draft)!;
    const eligible = eligibleSeasonAssets(draft, actor);
    const player = draft.assets.find(a => a.player?.position === 'WR' && eligible.has(a.id));
    if (draft.picks.length < 60) assert.ok(player);
    else assert.ok(!player);
    draft = actSeasonDraft(draft, { type: 'pick', revision: draft.revision,
      assetId: player?.id ?? eligible.values().next().value! }, actor, 1);
  }
  verifyLineups(draft);
});

test('a queue skips newly blocked positions without leaking priorities or allowing an illegal pick', () => {
  let draft = room(12);
  const targets = draft.assets.filter(a => a.player?.position === 'K').map(a => a.id);
  const legal = draft.assets.filter(a => a.player?.position === 'TE').at(-1)!.id;
  draft = actSeasonDraft(draft, { type: 'queue', revision: draft.revision, expectedQueue: [],
    assetIds: [...targets, legal] }, 'm0', 1);
  // m0 picks 1st, 24th and 25th. All remaining specialists must be skipped on pick 48.
  draft = advanceSeasonDraft({ ...draft, deadline: null }, 47 * 30_000);
  assert.equal(seasonDraftTurn(draft), 'm0');
  const blocked = draft.queues.m0[0];
  assert.notEqual(blocked, legal);
  assert.equal(eligibleSeasonAssets(draft, 'm0').has(blocked), false);
  assert.throws(() => actSeasonDraft(draft, { type: 'pick', revision: draft.revision, assetId: blocked },
    'm0', 47 * 30_000), SeasonDraftError);
  assert.equal(autoSeasonAsset(draft, 'm0'), legal);
  assert.notEqual(autoSeasonAsset(draft, 'm1'), legal);
  const next = advanceSeasonDraft(draft, 48 * 30_000);
  assert.equal(next.picks.at(-1)!.assetId, legal);
  assert.equal(next.picks.at(-1)!.source, 'queue');
  assert.equal(seasonDraftView(next, 'm1').picks.at(-1)!.source, 'auto');
  assert.equal(seasonDraftView(next, null).queues.m0, undefined);
  verifyLineups(advanceSeasonDraft(next, 96 * 30_000));
});

test('lineup actions reject wrong formats, unfinished drafts, stale requests and unauthorized managers', () => {
  assert.throws(() => startSeasonDraft('bracket', seats(2), start, 0), SeasonDraftError);
  const old = finish(startSeasonDraft('season-long', seats(2), { ...start, seasonFormat: undefined }, 0));
  assert.equal(old.rounds, 3);
  assert.equal(old.lineupSeason, undefined);
  assert.throws(() => simulate(old, 1), SeasonDraftError);
  const result = { gameId: 'week-1-1', homeScore: 92, awayScore: 98 };
  assert.deepEqual(recordSampleResult(old, [], 'outright', result), [result]);
  assert.throws(() => actSeasonDraft(room(2), { type: 'simulate', week: 1, revision: 1 }, null, 1), SeasonDraftError);
  const draft = finish(room(12));
  assert.throws(() => recordSampleResult(draft, [], 'outright', result));
  assert.throws(() => sampleBoard(draft, [result], 'outright'));
  assert.throws(() => sampleBoard(draft, [], 'spread'));
  const corrupt = structuredClone(draft);
  corrupt.lineupSeason!.lineups.m1.RB = draft.lineupSeason!.lineups.m0.RB;
  assert.throws(() => simulate(corrupt, 1), SeasonDraftError);
  const swap = proposals(draft, 'm0');
  const score = { type: 'simulate', revision: draft.revision, week: 1 } as const;
  for (const actor of ['m1', 'unknown', null]) {
    assert.throws(() => actSeasonDraft(draft, swap, actor, 51_000), SeasonDraftError);
  }
  for (const week of [0, 2, 1.5]) {
    assert.throws(() => actSeasonDraft(draft, { ...swap, week }, 'm0', 51_000), SeasonDraftError);
    assert.throws(() => simulate(draft, week), SeasonDraftError);
  }
  const lineup = draft.lineupSeason!.lineups.m0;
  assert.equal(swappedLineup(draft, 'm0', lineup['DEF/K'], swap.reserveId), null);
  assert.equal(swappedLineup(draft, 'm0', lineup.WR, lineup.RB), null);
  assert.equal(swappedLineup(draft, 'm0', lineup.WR, proposals(draft, 'm1').reserveId), null);
  assert.throws(() => actSeasonDraft(draft, score, 'm0', 51_000), SeasonDraftError);
  const swapped = actSeasonDraft(draft, swap, 'm0', 51_000);
  assert.throws(() => actSeasonDraft(swapped, score, null, 51_001), SeasonDraftError);
  assert.throws(() => actSeasonDraft(swapped, swap, 'm0', 51_001), SeasonDraftError);
});

test('swaps change only the six starters, preserve performances and leave settled history intact', () => {
  const draft = finish(room(12));
  const swap = proposals(draft, 'm0');
  const swapped = actSeasonDraft(draft, swap, 'm0', 51_000);
  const played = simulate(swapped, 1);
  const week = played.lineupSeason!.weeks[0];
  assert.deepEqual(week.scores, simulate(draft, 1).lineupSeason!.weeks[0].scores);
  assert.equal(draft.lineupSeason!.lineups.m0.WR, swap.starterId);
  assert.equal(week.lineups.m0.WR, swap.reserveId);
  for (const player of lineupRoster(played, 'm0')) {
    assert.equal(week.scores[player.id], scoreFixturePerformance(player, weeklyStats(player, 1)).total);
  }
  assert.equal(week.totals.m0, Number(Object.values(week.lineups.m0).reduce((n, id) => n + week.scores[id], 0).toFixed(2)));
  const frozen = structuredClone(week);
  const undo = { ...swap, revision: played.revision, starterId: swap.reserveId, reserveId: swap.starterId };
  assert.throws(() => actSeasonDraft(played, undo, 'm0', 51_002), SeasonDraftError);
  assert.throws(() => simulate(played, 1), SeasonDraftError);
  const next = actSeasonDraft(played, { ...undo, week: 2 }, 'm0', 51_003);
  assert.equal(next.lineupSeason!.lineups.m0.WR, swap.starterId);
  assert.deepEqual(next.lineupSeason!.weeks[0], frozen);
  assert.deepEqual(lineupResults(played), lineupResults(next));
  assert.deepEqual(simulate(next, 2), simulate(JSON.parse(JSON.stringify(next)), 2));
});

test('all 14 weeks flow to standings and shared rivalries with no byes or duplicate results', () => {
  let draft = finish(room(3));
  for (let week = 1; week <= 14; week++) draft = simulate(draft, week);
  const results = lineupResults(draft);
  assert.equal(results.length, 14);
  const board = sampleBoard(draft, results, 'outright');
  assert.equal(board.games.filter(g => g.reason === 'bye').length, 14);
  assert.equal(board.standings.reduce((n, s) => n + s.wins + s.losses + s.ties, 0), 28);
  assert.throws(() => sampleBoard(draft, [{ ...results[0], homeScore: 0 }], 'outright'));
  const people = Object.fromEntries(draft.members.map(m => [m.id, m]));
  const stats = friendHistory([{ id: 'fall', leagueId: 'league', name: 'Fall', year: 2027, draft, results, rules: 'outright', people }]);
  assert.equal(stats.all.rivalries.flatMap(r => r.meetings).length, 14);
  assert.throws(() => simulate(draft, 15), SeasonDraftError);
  assert.throws(() => actSeasonDraft(draft, { ...proposals(draft, 'm0'), week: 15 }, 'm0', 51_000), SeasonDraftError);
});

test('replay uses the locked lineup after subsequent edits and never changes records', () => {
  const opening = finish(room(12));
  assert.equal(lineupReplay(opening, 'm0', 1), null);
  const played = simulate(opening, 1);
  const frozen = structuredClone(played);
  const first = lineupReplay(played, 'm0', 1)!;
  assert.equal(lineupReplay(played, 'm0', 2), null);
  assert.equal(lineupReplay(played, 'unknown', 1), null);
  assert.equal(first.best.incoming.length, 2);
  assert.equal(first.best.change, 10.92);
  assert.equal(first.best.total, 87.1);
  assert.deepEqual(played, frozen);
  const edited = actSeasonDraft(played, { ...proposals(played, 'm0'), week: 2 }, 'm0', 51_000);
  const next = simulate(edited, 2);
  assert.deepEqual(lineupReplay(JSON.parse(JSON.stringify(next)), 'm0', 1), first);
  assert.deepEqual(lineupReplay(seasonDraftView(next, 'm2'), 'm0', 1), first);
  assert.equal(lineupResults(next)[0].homeScore, 76.18);
  assert.equal(sampleBoard(next, [], 'outright').games[0].winnerId, 'm11');
});

test('replay keeps the original starters on ties, respects required slots and counts hundredths', () => {
  const draft = simulate(finish(room(12)), 1);
  const { lineups, scores, totals } = draft.lineupSeason!.weeks[0];
  const roster = lineupRoster(draft, 'm0');
  const bench = roster.filter(p => !Object.values(lineups.m0).includes(p.id));
  for (const { id } of roster) scores[id] = 1.11;
  totals.m0 = 6.66;
  assert.deepEqual(lineupReplay(draft, 'm0', 1)!.best.lineup, lineups.m0);
  scores[lineups.m0['DEF/K']] = -2.35;
  totals.m0 = 3.2;
  scores[bench[0].id] = 1.12;
  const { best, swaps } = lineupReplay(draft, 'm0', 1)!;
  assert.equal(best.change, 0.01);
  assert.equal(best.total, 3.21);
  assert.deepEqual(best.incoming, [bench[0]]);
  assert.equal(best.lineup['DEF/K'], lineups.m0['DEF/K']);
  // A TE can move out of FLEX to cover TE when a receiver starts.
  assert.ok(swaps.some(s => s.outgoing[0].id === lineups.m0.TE && s.lineup.TE === lineups.m0.FLEX));
  const damaged = structuredClone(draft);
  const wrong = damaged.lineupSeason!.weeks[0].lineups.m0;
  [wrong.WR, wrong['DEF/K']] = [wrong['DEF/K'], wrong.WR];
  assert.equal(lineupReplay(damaged, 'm0', 1), null);
  delete scores[bench[0].id];
  assert.equal(lineupReplay(draft, 'm0', 1), null);
});

test('replay finds the best six across a full season and offers exactly the swaps allowed at lock', () => {
  let draft = finish(room(12));
  for (let week = 1; week <= 14; week++) {
    draft = simulate(draft, week);
    const final = draft.lineupSeason!.weeks[week - 1];
    for (const { id } of draft.members) {
      const { best, swaps } = lineupReplay(draft, id, week)!;
      const roster = lineupRoster(draft, id);
      const saved = Object.values(final.lineups[id]);
      let maximum = -Infinity;
      // Independent check with the draft's coverage test rather than its preference solver.
      for (let mask = 0; mask < 256; mask++) {
        const six = roster.filter((_, i) => mask & (1 << i));
        if (six.length !== 6 || !fitRoster(six)) continue;
        maximum = Math.max(maximum, six.reduce((sum, p) => sum + Math.round(final.scores[p.id] * 100), 0));
      }
      assert.equal(best.total, maximum / 100);
      for (const reserve of roster.filter(p => !saved.includes(p.id))) {
        for (const starter of saved) {
          const swap = swaps.find(s => s.incoming[0].id === reserve.id && s.outgoing[0].id === starter);
          assert.deepEqual(swap?.lineup ?? null, swappedLineup(draft, id, starter, reserve.id));
        }
      }
    }
  }
  assert.equal(lineupResults(draft).length, 84);
  assert.equal(sampleBoard(draft, [], 'outright').champion, null);
});
