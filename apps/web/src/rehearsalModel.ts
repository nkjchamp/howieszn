import { draftLayout, draftPickCount, nflAlive, SLOTS, type LeagueState } from '@howieszn/domain';

export const rounds = ['Wild Card', 'Divisional', 'Conference', 'Super Bowl'];

export function rehearsalStage(state: LeagueState) {
  if (state.liveWeek && state.phase === 'draft' && state.draft.status !== 'complete') return state.draft.status;
  if (!state.rehearsal) return null;
  if (state.phase === 'archived') return 'champion';
  if (state.draft.status !== 'complete') return state.draft.status;
  const games = state.games.filter(g => g.round === state.round);
  if (!games.length) return 'lineups';
  if (games.some(game => game.status === 'live')) return 'halftime';
  const matches = state.matchups.filter(m => m.round === state.round);
  if (matches.some(m => m.status === 'ready')) return 'results';
  if (matches.some(m => m.status === 'tied')) return 'tie';
  if (matches.length && matches.every(m => m.status === 'settled')) return 'advance';
  return 'pending';
}

export function draftProgress(state: LeagueState) {
  const { width } = draftLayout(state);
  const total = draftPickCount(state);
  const made = state.draft.picks.length;
  return { total, made, number: Math.floor(made / width) + 1,
    inRound: Math.min(total - made, width - made % width), left: total - made };
}

export function lineupCheckIn(state: LeagueState, viewerId: string) {
  const players = new Map(state.players.filter(p => !p.inactive).map(p => [p.id, p.nflTeam]));
  const alive = nflAlive(state, state.round - 1);
  for (const bye of state.byeTeams?.[state.round] ?? []) alive.delete(bye);
  const entrants = state.managers.flatMap(manager => {
    const teams = state.teams.filter(team => team.managerId === manager.id && !team.eliminatedRound);
    if (!teams.length) return [];
    const empty = teams.reduce((count, team) =>
      count + SLOTS.filter(slot => !alive.has(players.get(team.lineup[slot] ?? '') ?? '')).length, 0);
    return [{ id: manager.id, name: manager.name, teams: teams.length, empty,
      ready: !!state.rehearsalReady?.includes(manager.id) }];
  });
  return { entrants, mine: entrants.find(m => m.id === viewerId), ready: entrants.filter(m => m.ready).length };
}
