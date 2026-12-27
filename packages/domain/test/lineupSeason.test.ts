import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actSeasonDraft, advanceSeasonDraft, autoSeasonAsset, eligibleSeasonAssets, eligibleSlots, friendHistory,
  lineupResults, lineupRoster, recordSampleResult, sampleBoard, scoreFixturePerformance, seasonDraftTurn,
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
