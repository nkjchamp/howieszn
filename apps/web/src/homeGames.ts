import {
  bracketCodes, canArrangePool, canAssignLineup, nflAlive, playerGame, playoffBracket,
  poolAssignmentDeadline, SLOTS, type BracketGame, type LeagueState, type Player, type Team,
} from '@howieszn/domain';
import { planLineup } from './lineupPlan.ts';

function lineupCheck(state: LeagueState, team: Team, players: Map<string, Player>, now: number, first: number) {
  if (!canAssignLineup(state, team.id, team.lineup, now).ok) return null;
  const alive = nflAlive(state, state.round - 1);
  const byes = new Set(state.byeTeams?.[state.round]);
  const issues: string[] = [];
  let inactive = 0;
  let locked = 0;
  for (const slot of SLOTS) {
    const player = players.get(team.lineup[slot] ?? '');
    if (!player) issues.push(slot + ' empty');
    else if (!alive.has(player.nflTeam)) issues.push(slot + ' out');
    else if (byes.has(player.nflTeam)) issues.push(slot + (state.nfl?.projected && !state.rehearsal ? ' projected bye' : ' bye'));
    else if (state.rehearsal && player.inactive) issues.push(slot + ' inactive');
    else {
      const game = playerGame(state, player);
      if (game && (game.status !== 'scheduled' || game.startsAt <= now)) locked++;
      else if (player.inactive) inactive++;
    }
  }
  const swaps = issues.length ? planLineup(state, team.id, now) : null;
  // A flex move can lock earlier than the reserve coming off the bench.
  // A shared reserve may also stop being available at the round's first game.
  let swapDeadline = Infinity;
  for (const { before, after } of swaps?.changes ?? []) {
    for (const player of [before, after]) {
      if (!player) continue;
      swapDeadline = Math.min(swapDeadline, playerGame(state, player)?.startsAt ?? Infinity);
      if (!team.playerIds.includes(player.id) && state.rules.assignmentLock === 'round-start') {
        swapDeadline = Math.min(swapDeadline, first);
      }
    }
  }
  return { team, issues, inactive, locked, canSwap: !!swaps, swapDeadline };
}

export function homeGames(state: LeagueState, viewerId: string, now: number) {
  const rounds = playoffBracket(state);
  const current = rounds[state.round - 1];
  const mine = state.teams.filter(team => team.managerId === viewerId);
  const alive = mine.filter(team => !team.eliminatedRound);
  const players = new Map(state.players.map(p => [p.id, p]));
  const games = state.games.filter(g => g.round === state.round);
  const first = Math.min(state.roundFirstKickoffAt?.[state.round] ?? Infinity, ...games.map(g => g.startsAt));
  const next = Math.min(first > now ? first : Infinity,
    ...games.filter(g => g.status === 'scheduled' && g.startsAt > now).map(g => g.startsAt));

  // Show one scoreline per matchup, including when both sides belong to me.
  // After a team exits, keep its last result visible in later rounds.
  const latest = new Map<BracketGame, Team[]>();
  const lineups = new Map<string, NonNullable<ReturnType<typeof lineupCheck>>>();
  for (const team of mine) {
    const round = team.eliminatedRound ?? state.round;
    const game = rounds[round - 1]?.find(g => g.teams.some(t => t?.id === team.id));
    if (!game) continue;
    latest.set(game, [...latest.get(game) ?? [], team]);
    if (state.phase === 'active' && game.matchup?.status === 'provisional') {
      const check = lineupCheck(state, team, players, now, first);
      if (check) lineups.set(team.id, check);
    }
  }
  const matchups = [...latest].map(([game, teams]) => ({ game, teams }))
    .sort((a, b) => b.game.round - a.game.round);
  const available = [...lineups.values()].filter(check => check.canSwap)
    .sort((a, b) => a.swapDeadline - b.swapDeadline);
  const pool = mine.length > 1 && !state.draft.arrangedBy?.includes(viewerId) && canArrangePool(state, viewerId, now);
  const posted = current.every(game => game.matchup?.status === 'settled') && !state.matchups.some(m => m.status === 'review');
  const waiting = current.filter(game => game.matchup?.status === 'ready' || game.matchup?.status === 'tied');
  const final = rounds[3][0];
  const champion = final.teams.find(t => t && t.id === final.winnerId);
  return {
    matchups, lineups, available, pool, poolDeadline: pool ? poolAssignmentDeadline(state) : null,
    mine, alive, next, posted, waiting, final, champion, codes: bracketCodes(rounds),
  };
}

export type HomeGames = ReturnType<typeof homeGames>;
