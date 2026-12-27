import { scorePlayer, scoreTeam, SLOTS, type LeagueState, type Matchup, type Team } from '@howieszn/domain';

function totalPoints(values: Array<number | null | undefined>) {
  let cents = 0;
  for (const value of values) {
    if (value == null) return null;
    cents += Math.round(value * 100);
  }
  return cents / 100;
}

// A player's current roster cannot tell us who started them before a transfer.
// Use the published lineup and the *last* capture before this game. A manager
// can use a shared-bench capture on a different surviving team (Repo C24).
export function inheritedStarters(state: LeagueState, match: Matchup, team: Team) {
  const side = match.teamIds.indexOf(team.id);
  const lineup = match.lineupsAtSettlement?.[side];
  if (state.liveWeek || !match.winnerTeamId || !match.scoreAtSettlement || !lineup) return null;
  const previous = state.matchups.filter(m => m.winnerTeamId && m.round < match.round)
    .sort((a, b) => b.round - a.round);
  const teamById = (id?: string | null) => state.teams.find(t => t.id === id);
  // Only the combined score is frozen. Don't attribute revised box scores
  // to a decision that still uses the original totals (Repo C25).
  const score = scoreTeam(state, team.id, match.round);
  const verified = match.status === 'settled' && !score.provisional && score.total === match.scoreAtSettlement[side]
    && match.correction?.status !== 'pending' && match.correction?.status !== 'kept';
  const rows = SLOTS.flatMap(slot => {
    const id = lineup[slot];
    if (!id) return [];
    const source = previous.find(m => m.capturedPlayerIds.includes(id));
    if (!source) return [];
    const holder = teamById(source.winnerTeamId);
    const from = teamById(source.teamIds.find(id => id !== source.winnerTeamId));
    const player = state.players.find(p => p.id === id);
    if (!holder || !from || !player) return [];
    if (state.rules.benchAllocation === 'manager' ? holder.managerId !== team.managerId : holder.id !== team.id) return [];
    return [{ slot, player, from, round: source.round, points: verified ? scorePlayer(state, id, match.round).total : null }];
  });
  const total = verified ? totalPoints(rows.map(row => row.points)) : null;
  return { rows, total };
}

export function championshipRun(state: LeagueState) {
  if (state.liveWeek || state.phase !== 'archived') return null;
  const final = state.matchups.find(m => m.round === 4);
  const champion = state.teams.find(t => t.id === final?.winnerTeamId);
  if (!champion) return null;
  const games = [1, 2, 3, 4].flatMap(round => {
    const match = state.matchups.find(m => m.round === round && m.winnerTeamId === champion.id);
    if (!match?.scoreAtSettlement) return [];
    const side = match.teamIds.indexOf(champion.id);
    const opponent = state.teams.find(t => t.id === match.teamIds[1 - side]);
    if (!opponent) return [];
    const scored = match.scoreAtSettlement[side], against = match.scoreAtSettlement[1 - side];
    const impact = inheritedStarters(state, match, champion);
    return [{ match, opponent, scored, against, impact }];
  });
  if (games.length !== 4) return null;
  const total = totalPoints(games.map(game => game.impact?.total));
  return { champion, games, total };
}
