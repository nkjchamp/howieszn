import { seasonAverage, STAT_DEFINITIONS } from './scoring.ts';
import type { LeagueState, Player } from './types.ts';

export type DraftRates = {
  rates: Map<string, number>;
  basis: 'league' | 'reference' | 'missing';
  reason?: 'winBonus' | 'wholeYards' | 'totals';
};

// Field snapshots and private practice saves cross a trust boundary. A
// season total must never inject a win bonus, unknown rule or bad divisor.
export function validSeason(value: Player['regularSeason']): boolean {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2 ||
      !Number.isInteger(value.games) || value.games < 1 || value.games > 18 ||
      !value.stats || typeof value.stats !== 'object' || Array.isArray(value.stats)) return false;
  return Object.entries(value.stats).every(([key, total]) =>
    key !== 'nflTeamWins' && Object.hasOwn(STAT_DEFINITIONS, key) &&
    Number.isSafeInteger(total) && (total >= 0 || key.endsWith('Yards')));
}

/** Keep a single comparable scoring system across the entire table.
 * A season summary cannot reconstruct per-game yardage truncation or
 * participation in team wins. Older drafts only have the reference rate. */
export function draftRates({ players, rules }: Pick<LeagueState, 'players' | 'rules'>): DraftRates {
  const { base, positions } = rules.scoring;
  const hasWinBonus = players.some(p => (positions[p.position]?.nflTeamWins ?? base.nflTeamWins).enabled);
  const hasWholeYards = !rules.fractionalYardage && players.some(p =>
    (['passingYards', 'rushingYards', 'receivingYards'] as const).some(key => (positions[p.position]?.[key] ?? base[key]).enabled));
  const reason = hasWinBonus ? 'winBonus' : hasWholeYards ? 'wholeYards'
    : players.some(p => p.pprPerGame != null && !p.regularSeason) ? 'totals' : undefined;
  const rates = new Map<string, number>();
  for (const player of players) {
    const value = reason ? player.pprPerGame : seasonAverage(player, rules);
    if (value != null && Number.isFinite(value)) rates.set(player.id, value);
  }
  if (!rates.size) return { rates, basis: 'missing' };
  return reason ? { rates, basis: 'reference', reason } : { rates, basis: 'league' };
}
