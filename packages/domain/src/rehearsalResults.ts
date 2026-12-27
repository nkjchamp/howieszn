import { footballSchedule, LINEUP_ROUNDS, lineupResults } from './lineupSeason.ts';
import { seasonDraftMemberAt, type SeasonDraft } from './seasonDraft.ts';

export type SampleResult = { gameId: string; homeScore: number; awayScore: number };
export type SampleRules = 'spread' | 'outright';
export type SampleSide = { id: string; name: string; memberId: string; detail: string };
export type SampleGame = {
  id: string; round: number; home: SampleSide; away: SampleSide | null;
  line: number | null; result: SampleResult | null; winnerId: string | null; ownerId: string | null;
  reason: 'pending' | 'bye' | 'tie' | 'outright' | 'cover' | 'transfer' | 'push' | 'same-owner' | 'points';
};
export type SamplePlayIn = SampleGame & {
  slotId: string; matchupId: string; region: string;
};
export type SampleBoard = {
  games: SampleGame[];
  playIns?: SamplePlayIn[];
  champion: SampleSide | null;
  standings: { memberId: string; wins: number; losses: number; ties: number; points: number }[];
};

// These IDs and fictional opponents are part of the saved scorebook format.
// Keep them stable even if a future tournament uses a different field.
const playInField = new Map([
  ['slot-61', ['East', 'Elm Valley', 'Summit Tech']],
  ['slot-62', ['South', 'Magnolia State', 'Oak Bay']],
  ['slot-43', ['Midwest', 'Maple Grove', 'Flint College']],
  ['slot-44', ['West', 'Redwood City', 'Silver Coast']],
]);

/** A play-in names the entrant. Only the 63 main games determine progress,
 * scoring format and head-to-head results. */
export function sampleFinalCount(results: readonly SampleResult[] = []) {
  return results.filter(result => !result.gameId.startsWith('play-in-')).length;
}

export class SampleResultError extends Error {
  name = 'SampleResultError';
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new SampleResultError(message);
}

// The saved draw is the source of ownership. Seat names, positions in the
// current lobby and later membership changes cannot reassign an opening pick.
function openingOwners(draft: SeasonDraft) {
  const bracket = draft.mode === 'bracket';
  const count = draft.members.length;
  check(draft.status === 'complete', 'Finish the rehearsal draft before entering scores.');
  check((bracket ? [2, 4, 8, 16, 32, 64].includes(count)
    : draft.mode === 'season-long' && count >= 2 && count <= 32)
    && (draft.style === 'snake' || draft.style === 'linear')
    && draft.rounds === (bracket ? 64 / count : draft.seasonFormat === 'lineup' ? LINEUP_ROUNDS : 3)
    && draft.picks.length === count * draft.rounds, 'Check the saved draft size and format.');
  check(draft.members.every(m => m.id && m.name.trim()) && new Set(draft.members.map(m => m.id)).size === count,
    'Check the saved managers.');
  const pool = new Set(draft.assets.map(a => a.id));
  check(pool.size === draft.assets.length && (!bracket || pool.size === 64), 'Check the saved draft pool.');
  const owners = new Map<string, string>();
  for (const [index, pick] of draft.picks.entries()) {
    check(seasonDraftMemberAt(draft, index) === pick.memberId && pool.has(pick.assetId) && !owners.has(pick.assetId),
      'A draft pick is missing, duplicated or assigned to the wrong seat.');
    owners.set(pick.assetId, pick.memberId);
  }
  return owners;
}

function checkResult(result: SampleResult) {
  const score = (n: number) => Number.isInteger(n) && n >= 0 && n <= 999;
  check(result && typeof result.gameId === 'string' && result.gameId.length > 0
    && score(result.homeScore) && score(result.awayScore), 'Choose a matchup and two whole scores from 0 to 999.');
}

function resultIndex(results: readonly SampleResult[]) {
  const index = new Map<string, SampleResult>();
  for (const result of results) {
    checkResult(result);
    const { gameId, homeScore, awayScore } = result;
    const old = index.get(gameId);
    check(!old || old.homeScore === homeScore && old.awayScore === awayScore,
      'This matchup already has a different final score.');
    index.set(gameId, { gameId, homeScore, awayScore });
  }
  return index;
}

function matchup(id: string, round: number, home: SampleSide, away: SampleSide | null,
  line: number | null, scores: Map<string, SampleResult>): SampleGame {
  const result = scores.get(id) ?? null;
  if (result) {
    check(away, 'A bye cannot have a score.');
    scores.delete(id);
  }
  return { id, round, home, away, line, result, winnerId: null, ownerId: null, reason: away ? 'pending' : 'bye' };
}

function bracket(draft: SeasonDraft, owners: Map<string, string>, scores: Map<string, SampleResult>,
  rules: SampleRules): SampleBoard {
  const slots = new Map(draft.assets.map(a => [a.id, a]));
  const seeds = [1, 16, 8, 9, 5, 12, 4, 13, 6, 11, 3, 14, 7, 10, 2, 15];
  // Slot IDs alternate between the four regions within each seed. Play-in
  // placeholders keep the same slot and owner when their entrant is determined.
  let sides: (SampleSide | null)[] = Array.from({ length: 64 }, (_, i) => {
    const id = 'slot-' + ((seeds[i % 16] - 1) * 4 + Math.floor(i / 16) + 1);
    const slot = slots.get(id);
    check(slot, 'A seeded tournament slot is missing.');
    return { id, name: slot.name, detail: slot.detail, memberId: owners.get(id)! };
  });
  const games: SampleGame[] = [];
  const playIns: SamplePlayIn[] = [];
  const line = rules === 'spread' ? -6 : null;
  for (let round = 1; sides.length > 1; round++) {
    // Keep each unresolved position empty. Finishing games out of order
    // must never move a team into a different path through the bracket.
    const next: (SampleSide | null)[] = Array(sides.length / 2).fill(null);
    for (let i = 0; i < sides.length; i += 2) {
      const home = sides[i];
      let away = sides[i + 1];
      if (!home || !away) continue;
      const id = 'bracket-' + round + '-' + (i / 2 + 1);
      const field = round === 1 && playInField.get(away.id);
      if (field && away.name === field[0] + ' play-in winner') {
        const [region, first, second] = field;
        const slotId = away.id;
        const play = matchup('play-in-' + slotId, 0,
          { ...away, id: slotId + '-a', name: first },
          { ...away, id: slotId + '-b', name: second }, null, scores);
        if (play.result) {
          const margin = play.result.homeScore - play.result.awayScore;
          check(margin !== 0, 'A play-in needs a winner. Include overtime.');
          const winner = margin > 0 ? play.home : play.away!;
          play.winnerId = winner.id;
          play.ownerId = away.memberId;
          play.reason = 'outright';
          away = { ...away, name: winner.name };
        }
        // Older scorebooks can have an accepted opener and no play-in.
        // Preserve that historical label, with no opportunity to rename it.
        if (play.result || !scores.has(id)) playIns.push({ ...play, slotId, matchupId: id, region });
      }
      const game = matchup(id, round, home, away, line, scores);
      games.push(game);
      if (!game.result) continue;
      const margin = game.result.homeScore - game.result.awayScore;
      check(margin !== 0, 'A tournament final needs a winning team.');
      const winner = margin > 0 ? home : away;
      // The actual winner always advances. The spread only changes control.
      const adjusted = margin + (line ?? 0);
      const owner = line === null || adjusted === 0 ? winner : adjusted > 0 ? home : away;
      game.winnerId = winner.id;
      game.ownerId = owner.memberId;
      game.reason = home.memberId === away.memberId ? 'same-owner' : line === null ? 'outright'
        : adjusted === 0 ? 'push' : owner === winner ? 'cover' : 'transfer';
      next[i / 2] = { ...winner, memberId: owner.memberId };
    }
    sides = next;
  }
  return { games, playIns, champion: sides[0], standings: [] };
}

function football(draft: SeasonDraft, scores: Map<string, SampleResult>): SampleBoard {
  const teams = draft.members.map(m => ({ ...m, memberId: m.id, detail: draft.rounds + ' players' }));
  const table = new Map(teams.map(t => [t.id, { memberId: t.id, wins: 0, losses: 0, ties: 0, points: 0 }]));
  const games: SampleGame[] = [];
  for (const { id, round, home, away } of footballSchedule(teams)) {
    const game = matchup(id, round, home, away, null, scores);
    games.push(game);
    if (!away || !game.result) continue;
    const h = table.get(home.id)!, a = table.get(away.id)!;
    const { homeScore, awayScore } = game.result;
    h.points = Math.round((h.points + homeScore) * 100) / 100;
    a.points = Math.round((a.points + awayScore) * 100) / 100;
    if (homeScore === awayScore) {
      game.reason = 'tie';
      h.ties++;
      a.ties++;
    } else {
      const [winner, loser] = homeScore > awayScore ? [h, a] : [a, h];
      winner.wins++;
      loser.losses++;
      game.reason = 'points';
      game.winnerId = game.ownerId = winner.memberId;
    }
  }
  // Ties count half. A bye is neither a game played nor a win.
  const rate = (row: SampleBoard['standings'][number]) =>
    (row.wins + row.ties / 2) / Math.max(1, row.wins + row.losses + row.ties);
  const standings = [...table.values()].sort((a, b) => rate(b) - rate(a) || b.points - a.points);
  return { games, champion: null, standings };
}

/** Replay from the locked draft and score ledger. No separate transfer writes. */
export function sampleBoard(draft: SeasonDraft, results: readonly SampleResult[], rules: SampleRules): SampleBoard {
  check(rules === 'spread' || rules === 'outright', 'Choose a supported scoring rule.');
  const owners = openingOwners(draft);
  if (draft.seasonFormat === 'lineup') {
    check(draft.mode === 'season-long' && rules === 'outright' && draft.lineupSeason, 'Check the saved lineup season.');
    // Unlike manual scorebooks, fractional scores come exclusively from locked lineups.
    const settled = new Map(lineupResults(draft).map(r => [r.gameId, r]));
    for (const result of results) {
      const expected = settled.get(result.gameId);
      check(expected && result.homeScore === expected.homeScore && result.awayScore === expected.awayScore,
        'This score does not match the saved week.');
    }
    return football(draft, settled);
  }
  const scores = resultIndex(results);
  const board = draft.mode === 'bracket' ? bracket(draft, owners, scores, rules) : football(draft, scores);
  check(!scores.size, 'This matchup is unavailable. Finish both preceding games first.');
  return board;
}

export function recordSampleResult(draft: SeasonDraft, results: readonly SampleResult[], rules: SampleRules,
  result: SampleResult): SampleResult[] {
  check(draft.seasonFormat !== 'lineup', 'Simulate the week to score lineups.');
  checkResult(result);
  const { gameId, homeScore, awayScore } = result;
  const updated = [...results, { gameId, homeScore, awayScore }];
  const existing = results.some(r => r.gameId === gameId);
  if (draft.mode === 'bracket' && !existing) {
    const { playIns } = sampleBoard(draft, results, rules);
    check(!playIns?.some(p => p.matchupId === gameId && !p.result),
      'Finish the play-in for this matchup first.');
    if (gameId.startsWith('play-in-')) check(playIns?.some(p => p.id === gameId),
      'Choose a play-in before its first-round game is final.');
  }
  sampleBoard(draft, updated, rules);
  return existing ? [...results] : updated;
}
