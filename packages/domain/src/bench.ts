import { SLOTS } from './fixtures.ts';
import type { LeagueRules, LeagueState, Player } from './types.ts';

export const DEFAULT_BENCH_SPOTS = 2;
type BenchRule = Pick<LeagueRules, 'benchSpots'>;

// Old leagues and practice saves ended after six rounds. Only new leagues
// receive the new default, so a stored draft never acquires extra turns.
export function benchSpots(rules: BenchRule): number {
  return rules.benchSpots ?? 0;
}

export function maxBenchSpots(players: Pick<readonly Player[], 'length'>): number {
  return Math.max(0, Math.floor(players.length / 16) - SLOTS.length);
}

/** Picks allocated to each team. For actual draft rounds use draftLayout. */
export function draftRounds(rules: BenchRule): number {
  return SLOTS.length + benchSpots(rules);
}

export function draftPickCount(state: Pick<LeagueState, 'draft' | 'rules'>): number {
  return state.draft.order.length * draftRounds(state.rules);
}

export function isBenchRound(state: Pick<LeagueState, 'draft' | 'rules'>): boolean {
  const index = state.draft.picks.length;
  return index >= state.draft.order.length * SLOTS.length && index < draftPickCount(state);
}
