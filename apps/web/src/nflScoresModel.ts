import { nflAlive, playerGame, roundLineup, scorePlayer, settledLineup } from '@howieszn/domain';
import type { Game, LeagueState, Player, Score, StatFact, Team } from '@howieszn/domain';
import type { FeedStatus } from '@howieszn/client';

export interface NflWeek {
  week: number;
  games: Game[];
  stats: StatFact[];
  feed: FeedStatus;
}

// A rehearsal uses a saved NFL field, but only its commissioner can advance the games.
export function usesScoreFeed(state: LeagueState) {
  return !state.fixture && !state.rehearsal;
}

export function regularSeasonLeagueId(state: LeagueState, round: number) {
  if (state.liveWeek || !usesScoreFeed(state) || !state.nfl || round !== 1) return;
  if (state.games.some(game => game.round === 1 && game.status !== 'scheduled')) return;
  return state.id;
}

// Stop labeling a saved game as live after several missed checks, even when a
// device is offline and can't receive the server's feed status.
export function feedDelayed(feed: FeedStatus | undefined, games: Game[], now: number) {
  if (feed?.unavailable) return true;
  return games.some(game => game.status === 'live') &&
    (feed?.lastSuccess == null || now - feed.lastSuccess > 120_000);
}

export function starterTeams(state: LeagueState, round: number) {
  const teams = new Map<string, Team>();
  for (const team of state.teams) {
    if (team.eliminatedRound !== null && team.eliminatedRound < round) continue;
    // A capture can move a player immediately after settlement. Keep the
    // starter's original fantasy team attached to that round's performance.
    const lineup = settledLineup(state, team.id, round) ?? roundLineup(team, round);
    for (const id of Object.values(lineup)) teams.set(id, team);
  }
  return teams;
}

export interface PlayerLine {
  player: Player;
  game?: Game;
  fact?: StatFact;
  score?: Score;
  status: 'out' | 'bye' | 'unscheduled' | 'scheduled' | 'waiting' | 'unlisted' | 'scored';
}

export function playerLines(state: LeagueState, round: number, week?: NflWeek): PlayerLine[] {
  // A regular-season look-in reuses league rules, but its games and facts
  // never mix with the real playoff schedule, byes, lineups or scores.
  if (state.rehearsal || state.liveWeek) week = undefined;
  const view = week ? { ...state, games: week.games, stats: week.stats, byeTeams: {}, nfl: undefined } : state;
  const scoringRound = week ? 1 : round;
  const alive = nflAlive(view, scoringRound - 1);
  const lines: PlayerLine[] = [];
  for (const player of state.players) {
    const game = playerGame(view, player, scoringRound);
    if (!game) {
      if (week) continue;
      const bye = state.byeTeams?.[String(round)]?.includes(player.nflTeam);
      lines.push({ player, status: !alive.has(player.nflTeam) ? 'out' : bye ? 'bye' : 'unscheduled' });
    } else if (game.status === 'scheduled') {
      lines.push({ player, game, status: 'scheduled' });
    } else {
      const fact = view.stats.find(f => f.gameId === game.id && f.playerId === player.id);
      if (!fact) lines.push({ player, game, status: week && game.status === 'final' && game.boxScoreComplete ? 'unlisted' : 'waiting' });
      else lines.push({ player, game, status: 'scored', fact, score: scorePlayer(view, player.id, scoringRound) });
    }
  }
  // A player with confirmed negative points still belongs above an unknown.
  return lines.sort((a, b) => Number(!!b.score) - Number(!!a.score)
    || (b.score?.total ?? 0) - (a.score?.total ?? 0)
    || a.player.rank - b.player.rank);
}
