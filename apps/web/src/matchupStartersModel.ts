import {
  SLOTS, nflAlive, playerGame, roundLineup, scorePlayer, settledLineup,
  type Game, type LeagueState, type Player, type Score, type Team,
} from '@howieszn/domain';
import type { FeedStatus } from '@howieszn/client';
import { feedDelayed, usesScoreFeed } from './nflScoresModel.ts';

export type Starter = {
  player?: Player;
  game?: Game;
  score?: Score;
  status: 'empty' | 'out' | 'inactive' | 'bye' | 'projected' | 'unscheduled' | 'scheduled' | 'waiting' | 'paused' | 'stale' | 'live' | 'final';
  opponent?: string;
  points?: number;
};

const paused = (game: Game) => /delay|suspend|postpone|cancel/i.test(game.detail ?? '');

export function matchupStarters(state: LeagueState, teams: Team[], round: number, now: number, feed?: FeedStatus) {
  const schedule = state.games.filter(g => g.round === round);
  const delayed = usesScoreFeed(state) && feedDelayed(feed, schedule, now);
  const alive = nflAlive(state, round - 1);
  const players = new Map(state.players.map(p => [p.id, p]));

  function starter(id?: string): Starter {
    const player = id && players.get(id);
    if (!player) return { status: 'empty' };
    if (!alive.has(player.nflTeam)) return { player, status: 'out', points: 0 };
    if (state.rehearsal && player.inactive) return { player, status: 'inactive', points: 0 };
    const game = playerGame(state, player, round);
    if (!game) {
      if (state.byeTeams?.[round]?.includes(player.nflTeam)) {
        return { player, status: state.nfl?.projected && !state.rehearsal ? 'projected' : 'bye', points: 0 };
      }
      return { player, status: 'unscheduled' };
    }
    const opponent = game.nflTeams.find(t => t !== player.nflTeam);
    const status = game.status === 'final' ? 'final' : paused(game) ? 'paused' :
      game.status === 'live' ? delayed ? 'stale' : 'live' : game.startsAt <= now ? 'waiting' : 'scheduled';
    // A missing stat line is different from a confirmed zero. Avoid attributing
    // points from an old record to a game rescheduled into the future.
    const reported = game.status !== 'scheduled' && state.stats.some(f => f.gameId === game.id && f.playerId === player.id);
    const score = reported ? scorePlayer(state, player.id, round) : undefined;
    return { status, player, game, opponent, score, points: score?.total };
  }

  const sides = teams.map(team => {
    // Transfers and later lineup changes do not alter a published starter.
    const lineup = settledLineup(state, team.id, round) ?? roundLineup(team, round);
    const starters = SLOTS.map(slot => starter(lineup[slot]));
    const count = (status: Starter['status']) => starters.filter(s => s.status === status).length;
    const live = count('live'), scheduled = count('scheduled'), pending = count('unscheduled');
    const checking = count('stale') + count('paused') + count('waiting');
    const progress = [
      live && live + (state.rehearsal ? ' at halftime' : ' live'),
      scheduled && scheduled + ' to play',
      pending && pending + (state.rehearsal ? ' to play' : pending === 1 ? ' time TBD' : ' times TBD'),
      checking && checking + ' pending',
    ].filter(Boolean).join(' · ');
    return { team, starters, progress };
  });
  return {
    sides, delayed,
    next: Math.min(...schedule.filter(g => g.status === 'scheduled' && g.startsAt > now).map(g => g.startsAt)),
    live: !delayed && schedule.some(game => game.status === 'live' && !paused(game)),
    waiting: schedule.some(g => g.status !== 'final' && (paused(g) || (g.status === 'scheduled' && g.startsAt <= now))),
  };
}
