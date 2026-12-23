import { scoreTeam } from './scoring.ts';
import { defaultBracketOrder, wildCardMatchups } from './fixtures.ts';
import { fail, sameData } from './shared.ts';
import type { LeagueState, Matchup, Team } from './types.ts';

/** Slots are consecutive pairs, in the order winners will advance. */
export function bracketOrderIssue(state: LeagueState, teamIds: readonly string[]): string | null {
  if (!Array.isArray(teamIds) || teamIds.length !== 16 || state.teams.length !== 16) {
    return 'Fill all eight matchups with 16 teams.';
  }
  const owners = new Map(state.teams.map(t => [t.id, t.managerId]));
  const assigned = new Set<string>();
  for (const id of teamIds) {
    if (!owners.has(id)) return 'Choose a team from this league for every spot.';
    if (assigned.has(id)) return 'Assign each team to exactly one matchup.';
    assigned.add(id);
  }
  for (let i = 0; i < teamIds.length; i += 2) {
    if (owners.get(teamIds[i]) === owners.get(teamIds[i + 1])) {
      return `Matchup ${i / 2 + 1} needs teams from two different managers.`;
    }
  }
  return null;
}

export function setBracket(state: LeagueState, teamIds: string[]): boolean {
  const issue = bracketOrderIssue(state, teamIds);
  if (issue) fail('INVALID_BRACKET', issue);
  const custom = !sameData(defaultBracketOrder(state), teamIds);
  const matchups = wildCardMatchups(teamIds);
  if (custom === !!state.customBracket && sameData(matchups, state.matchups)) return false;
  if (custom) state.customBracket = true;
  else delete state.customBracket;
  state.matchups = matchups;
  return true;
}

export interface BracketGame {
  round: number;
  number: number; // one-based within this round
  matchup: Matchup | null;
  teams: [Team | null, Team | null];
  scores: [number, number] | null;
  winnerId: string | null;
}

// Render the same tree that round.advance builds, including rounds that have
// no stored matchups yet. Only a published result can fill the next slot.
export function playoffBracket(state: LeagueState): BracketGame[][] {
  const teams = new Map(state.teams.map(team => [team.id, team]));
  const team = (id?: string | null) => id ? teams.get(id) ?? null : null;
  const rounds: BracketGame[][] = [];
  for (let round = 1; round <= 4; round++) {
    const games = state.matchups.filter(m => m.round === round);
    const previous = state.liveWeek ? undefined : rounds[round - 2];
    const started = state.draft.status === 'complete' &&
      state.games.some(game => game.round === round && game.status !== 'scheduled');
    rounds.push(Array.from({ length: 16 >> round }, (_, index): BracketGame => {
      const matchup = games[index] ?? null;
      const published = matchup?.status === 'settled' || matchup?.status === 'review';
      const ids = matchup?.teamIds;
      return {
        round, number: index + 1, matchup,
        teams: ids ? [team(ids[0]), team(ids[1])] :
          [team(previous?.[2 * index].winnerId), team(previous?.[2 * index + 1].winnerId)],
        scores: published ? matchup.scoreAtSettlement : ids && started ?
          [scoreTeam(state, ids[0], round).total, scoreTeam(state, ids[1], round).total] : null,
        winnerId: published ? matchup.winnerTeamId : null,
      };
    }));
  }
  return rounds;
}
