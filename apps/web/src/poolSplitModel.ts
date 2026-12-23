import { fitDraftRoster, SLOTS, type LeagueState, type Player, type Team } from '@howieszn/domain';

export type Rosters = Record<string, string[]>;
export type Transfer = { teamId: string; playerId: string };

export function sameRoster(a: string[], b: string[]) {
  return a.length === b.length && a.every(id => b.includes(id));
}

// A swap can move a teammate into FLEX. Check both full rosters, even when
// the two selected players do not qualify for each other's current slot.
export function swapInPool(
  rosters: Rosters, players: ReadonlyMap<string, Player>, from: Transfer, to: Transfer,
): Rosters | null {
  if (from.teamId === to.teamId || from.playerId === to.playerId) return null;
  const next = { ...rosters };
  for (const [leaving, joining] of [[from, to], [to, from]]) {
    const roster = rosters[leaving.teamId];
    if (!roster?.includes(leaving.playerId)) return null;
    const updated = roster.map(id => id === leaving.playerId ? joining.playerId : id);
    const members = updated.map(id => players.get(id)).filter((p): p is Player => !!p);
    if (members.length !== updated.length || !fitDraftRoster(members)) return null;
    next[leaving.teamId] = updated;
  }
  return next;
}

// The server fills six slots on changed teams. Teams retaining the same
// players also retain their existing lineup, including any benched players.
export function splitRows(team: Team, ids: string[], players: ReadonlyMap<string, Player>) {
  const lineup = sameRoster(ids, team.playerIds) ? team.lineup : fitDraftRoster(ids.map(id => players.get(id)!), team.lineup)!;
  const slots = new Map(Object.entries(lineup).map(([slot, id]) => [id, slot]));
  return [...SLOTS.map(slot => lineup[slot]), ...ids.filter(id => !slots.has(id))].flatMap(id => {
    const player = id && players.get(id);
    return player ? [{ player, slot: slots.get(id) ?? 'Bench' }] : [];
  });
}

export function openingAbsence(state: LeagueState, p: Player) {
  if (state.liveWeek) return;
  if (state.nfl && !state.nfl.projected && !state.nfl.teams.some(t => t.code === p.nflTeam)) return 'Missed playoffs';
  if (state.byeTeams?.[1]?.includes(p.nflTeam)) return state.nfl?.projected && !state.rehearsal ? 'Projected bye' : 'Bye';
  if (state.rehearsal && p.inactive) return 'Inactive in rehearsal';
}

// A previous inactive designation merits a review but doesn't decide a
// future lineup. Count actual starting slots, including manually emptied ones.
export function openingSummary(state: LeagueState, rows: ReturnType<typeof splitRows>) {
  const playing = rows.filter(({ player, slot }) => slot !== 'Bench' && !openingAbsence(state, player));
  return { inPlay: playing.length, inactive: playing.filter(row => row.player.inactive).length };
}
