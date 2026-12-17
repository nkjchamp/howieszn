import { scoreTeam } from './scoring.ts';
import type { LeagueState, Matchup, Team } from './types.ts';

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
    const previous = rounds[round - 2];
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
