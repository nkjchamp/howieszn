import { SLOTS, type BracketGame, type LeagueState, type Team } from '@howieszn/domain';
import { playerStatus } from './rosterMoves.ts';

// Stop at the last round this manager actually played. A team may already
// appear in a projected semifinal, and both sides can belong to the same owner.
export function personalGames(rounds: BracketGame[][], viewerId: string) {
  for (const games of rounds.slice().reverse()) {
    const mine = games.filter(game => game.matchup && game.teams.some(side => side?.managerId === viewerId));
    if (mine.length) return mine;
  }
  return [];
}

export function gameStatus(game: BracketGame) {
  if (game.matchup?.status === 'review') return 'Under review';
  if (game.matchup?.status === 'settled') return 'Final';
  if (game.matchup?.status === 'tied') return 'Tied';
  if (game.matchup?.status === 'ready') return 'Awaiting result';
  return game.scores ? 'Provisional' : 'Upcoming';
}

export function lineupNotice(state: LeagueState, team: Team, now: number) {
  const gaps = SLOTS.filter(slot => {
    const player = state.players.find(p => p.id === team.lineup[slot]);
    return !player || playerStatus(state, player, now).warning;
  });
  return gaps.length > 0 ? 'Check ' + gaps.join(', ') : null;
}
