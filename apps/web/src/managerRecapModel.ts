import {
  canAssignLineup, draftRates, matchLabel, nflAlive, SLOTS, teamMarker,
  type LeagueState, type Player, type Team,
} from '@howieszn/domain';
import { pickRows } from './draftLog.ts';
import { planLineup, slotAbsence } from './lineupPlan.ts';

export function teamLabel(team: Team) {
  const { number } = teamMarker(team);
  return number ? 'Team ' + number.padStart(2, '0') : team.name;
}

export function managerResults(state: LeagueState, viewerId: string) {
  const teams = state.teams.filter(t => t.managerId === viewerId);
  const ids = new Set(teams.map(t => t.id));
  // A head-to-head between two of my teams has one outcome and one transfer.
  // The one-week standings live on Scores. Keep the draft recap available.
  const matches = state.liveWeek ? [] : state.matchups.filter(m => m.winnerTeamId && m.teamIds.some(id => ids.has(id)));
  const rounds = [...new Set([0, ...matches.map(m => m.round)])].sort((a, b) => a - b);
  const latest = rounds[rounds.length - 1];
  const wins = matches.filter(m => m.round === latest && ids.has(m.winnerTeamId!));
  const count = state.draft.picks.filter(p => ids.has(p.teamId) && p.playerId).length;
  const inherited = wins.reduce((n, m) => n + m.capturedPlayerIds.length, 0);
  const summary = !latest ? count + ' drafted · ' + teams.length + (teams.length === 1 ? ' team' : ' teams')
    : !wins.length ? 'Your results'
    : latest === 4 ? 'League champion'
    : wins.length + (wins.length === 1 ? ' team' : ' teams') + ' advanced · ' + inherited + ' inherited';
  return { teams, matches, rounds, latest, summary };
}

export type Results = ReturnType<typeof managerResults>;

export function draftReport(state: LeagueState, viewerId: string, teams: Team[]) {
  const pooled = state.rules.draftDestination === 'pool';
  const shared = state.rules.benchAllocation === 'manager';
  const assignments = new Map(teams.flatMap(team =>
    (state.draft.assignments?.[team.id] ?? []).map(id => [id, team.id] as const)));
  const myRows = pickRows(state).filter(row => row.managerId === viewerId);
  const picks = myRows.flatMap(({ player, pick, label, bench, source }) => {
    if (!player) return [];
    // The draft record stays independent of later captures and bench moves.
    // Pool seats record pick order only. Their saved split determines the team.
    const teamId = pooled ? assignments.get(player.id) : shared && bench ? undefined : pick.teamId;
    return [{ player, label, source, teamId }];
  });
  const { rates } = draftRates({ players: picks.map(row => row.player), rules: state.rules });
  const ranked = picks.flatMap(pick => {
    const rate = rates.get(pick.player.id);
    return rate === undefined ? [] : [{ ...pick, rate }];
  }).sort((a, b) => b.rate - a.rate);
  const players = picks.length;
  const manual = picks.filter(pick => pick.source === 'Manager').length;
  const nflTeams = new Set(picks.map(pick => pick.player.nflTeam)).size;
  return {
    picks, first: picks[0], leader: ranked[0], manual, nflTeams, players,
    auto: players - manual, passes: myRows.length - players,
  };
}

function availability(state: LeagueState, round: number) {
  const alive = nflAlive(state, round - 1);
  const bye = new Set(state.byeTeams?.[round]);
  return (player?: Player) => {
    const reason = slotAbsence(player, alive, bye, state.rehearsal);
    return reason === 'Bye' && state.nfl?.projected && !state.rehearsal ? 'Projected bye' : reason;
  };
}

export function roundReport(state: LeagueState, { matches, teams }: Results, round: number) {
  const players = new Map(state.players.map(player => [player.id, player]));
  const status = availability(state, round + 1);
  return matches.filter(m => m.round === round).map(match => {
    const winner = teams.find(team => team.id === match.winnerTeamId);
    const mine = winner ?? teams.find(team => match.teamIds.includes(team.id))!;
    const side = match.teamIds.indexOf(mine.id);
    const opponent = state.teams.find(team => team.id === match.teamIds[1 - side])!;
    const score = match.scoreAtSettlement;
    const inherited = winner ? match.capturedPlayerIds.flatMap(id => {
      const player = players.get(id);
      return player ? [{ player, reason: round === 4 ? null : status(player) }] : [];
    }).sort((a, b) => Number(!!a.reason) - Number(!!b.reason) || a.player.rank - b.player.rank) : [];
    const inPlay = inherited.filter(row => !row.reason).length;
    return {
      match, mine, opponent, won: !!winner, inherited, inPlay,
      scores: score && score[side].toFixed(2) + ' – ' + score[1 - side].toFixed(2),
      nextRound: round < 4 ? matchLabel(round + 1) : null,
    };
  }).sort((a, b) => Number(b.won) - Number(a.won));
}

export function savedLineups(state: LeagueState, teams: Team[], now: number) {
  if (state.phase !== 'active') return [];
  const players = new Map(state.players.map(player => [player.id, player]));
  const status = availability(state, state.round);
  return teams.flatMap(team => {
    if (!canAssignLineup(state, team.id, team.lineup, now).ok) return [];
    const gaps = SLOTS.flatMap(slot => {
      const player = players.get(team.lineup[slot] ?? '');
      const reason = status(player);
      return reason ? [{ slot, player, reason }] : [];
    });
    return [{ team, gaps, plan: gaps.length ? planLineup(state, team.id, now) : null }];
  });
}
