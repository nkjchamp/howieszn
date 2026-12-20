import { seasonAverage, STAT_DEFINITIONS, validSeasonWeeks } from './scoring.ts';
import type { LeagueState, Player, StatKey } from './types.ts';

export type DraftRates = {
  rates: Map<string, number>;
  basis: 'league' | 'missing';
};

type Stats = Partial<Record<StatKey, number>>;

function validStats(stats: Stats, game: boolean) {
  return stats && typeof stats === 'object' && !Array.isArray(stats) &&
    Object.entries(stats).every(([key, raw]) => key === 'nflTeamWins'
      ? game && (raw === 0 || raw === 1)
      : Object.hasOwn(STAT_DEFINITIONS, key) && Number.isSafeInteger(raw) && (raw >= 0 || key.endsWith('Yards')));
}

// Field snapshots and tab saves cross a trust boundary. Only individual games
// can attest to a win bonus. Reject partial logs and inconsistent totals.
export function validSeason(value: Player['regularSeason']): boolean {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !['games', 'stats', 'lines', 'weeks'].includes(k)) ||
      !Number.isInteger(value.games) || value.games < 1 || value.games > 18 ||
      !validStats(value.stats, false)) return false;
  const { lines, weeks } = value;
  if (lines === undefined) return weeks === undefined;
  if (weeks !== undefined && !validSeasonWeeks(weeks, value.games)) return false;
  if (!Array.isArray(lines) || lines.length !== value.games) return false;
  const totals: Stats = {};
  for (const line of lines) {
    if (!validStats(line, true)) return false;
    for (const key of Object.keys(line) as StatKey[]) {
      if (key === 'nflTeamWins') continue;
      const sum = (totals[key] ?? 0) + line[key]!;
      if (!Number.isSafeInteger(sum)) return false;
      totals[key] = sum;
    }
  }
  return (Object.keys(STAT_DEFINITIONS) as StatKey[]).every(key => (totals[key] ?? 0) === (value.stats[key] ?? 0));
}

export function draftRates({ players, rules }: Pick<LeagueState, 'players' | 'rules'>): DraftRates {
  const rates = new Map<string, number>();
  for (const player of players) {
    const value = seasonAverage(player, rules);
    if (value != null && Number.isFinite(value)) rates.set(player.id, value);
  }
  return { rates, basis: rates.size ? 'league' : 'missing' };
}
