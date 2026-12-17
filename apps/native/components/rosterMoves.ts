import { startOptions, type StartOption } from '@howieszn/client';
import {
  nflAlive, playerGame, SLOTS, type Command, type LeagueState, type Player,
} from '@howieszn/domain';

export function playerStatus(state: LeagueState, player: Player, now: number) {
  if (!nflAlive(state, state.round - 1).has(player.nflTeam)) {
    return { label: 'Eliminated · No points', locked: false, warning: true };
  }
  const game = playerGame(state, player);
  if (!game) return state.byeTeams?.[state.round]?.includes(player.nflTeam)
    ? { label: 'Bye · No points', locked: false, warning: true }
    : { label: 'Awaiting schedule', locked: false, warning: false };
  const opponent = game.nflTeams.find(code => code !== player.nflTeam);
  const locked = game.status !== 'scheduled' || game.startsAt <= now;
  const when = game.status === 'final' ? 'Final' : game.status === 'live' ? 'Live' : locked ? 'Locked'
    : new Intl.DateTimeFormat('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(game.startsAt);
  return { label: 'vs ' + opponent + ' · ' + when, locked, warning: false };
}

export interface MoveReview {
  teamId: string;
  playerId: string;
  revision: number;
  selected?: StartOption;
}

// Revalidate the complete chain at confirmation. A FLEX player may have
// locked while the sheet was open even if both endpoints are still eligible.
export function startCommand(state: LeagueState, viewerId: string, now: number, review: MoveReview):
    Extract<Command, { type: 'lineup.set' }> | null {
  const { selected, revision, teamId, playerId } = review;
  const team = state.teams.find(team => team.id === teamId && team.managerId === viewerId);
  if (!selected || !team || state.revision !== revision) return null;
  const options = startOptions(state, teamId, team.lineup, playerId, now);
  const move = options.find(option => SLOTS.every(slot => option.lineup[slot] === selected.lineup[slot]));
  return move ? { type: 'lineup.set', teamId, lineup: move.lineup } : null;
}
