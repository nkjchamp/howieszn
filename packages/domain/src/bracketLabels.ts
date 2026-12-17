import type { BracketGame } from './bracket.ts';
import { SLOTS } from './fixtures.ts';
import { draftPool } from './pool.ts';
import type { LeagueState, Team } from './types.ts';

export function matchLabel(round: number) {
  return ['Wild Card', 'Divisional', 'Conference', 'Super Bowl'][round - 1] || `Round ${round}`;
}

export function gameTitle(game: BracketGame) {
  return game.round === 4 ? matchLabel(4) : `${matchLabel(game.round)} · Matchup ${game.number}`;
}

// Keep the number separate so even the narrowest column can truncate a
// manager's name without losing the distinction between their own teams.
export function teamMarker(team: Team) {
  const match = / · Team (\d+)$/u.exec(team.name);
  return { name: match ? team.name.slice(0, match.index) : team.name, number: match ? String(Number(match[1])) : '' };
}

export function sourceLabel(game: BracketGame, side: number) {
  return game.round === 1 ? 'Team pending' :
    `Winner of ${matchLabel(game.round - 1)} matchup ${2 * game.number - 1 + side}`;
}

export function gameLabel(game: BracketGame, viewerId: string) {
  const sides = game.teams.map((team, i) => {
    if (!team) return sourceLabel(game, i);
    const points = game.scores ? `, ${game.scores[i].toFixed(2)} points` : '';
    const mine = team.managerId === viewerId ? ', your team' : '';
    const winner = team.id === game.winnerId ? ', winner' : '';
    return team.name + mine + points + winner;
  });
  return gameTitle(game) + '. ' + sides.join(' versus ') + (game.matchup?.status === 'review' ? '. Needs review' : '');
}

export function draftNote(state: LeagueState, team: Team) {
  const seat = state.draft.order.indexOf(team.id) + 1;
  if (state.rules.draftDestination === 'pool') {
    const count = state.teams.filter(t => t.managerId === team.managerId).length;
    return `Seat ${seat} · ${draftPool(state, team.managerId).length} of ${count * SLOTS.length} drafted to pool`;
  }
  return `Seat ${seat} · ${team.playerIds.length} of ${SLOTS.length} drafted`;
}
