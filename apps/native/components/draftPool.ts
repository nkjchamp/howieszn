import {
  canArrangePool, canFitDraftPlayer, draftPositionLimits, fitRoster,
  type Command, type LeagueState, type Player, type Team,
} from '@howieszn/domain';

export function draftDestination(state: LeagueState, seat: Team) {
  if (state.rules.draftDestination !== 'pool') return seat.name;
  const manager = state.managers.find(owner => owner.id === seat.managerId);
  return manager ? manager.name + '’s pool' : 'Draft pool';
}

export function poolPickIssue(state: LeagueState, team: Team, candidate: Player) {
  if (state.rules.draftDestination !== 'pool') return null;
  if (!canFitDraftPlayer(state, team.id, candidate)) return 'Your pool has no open slot for this position.';
  if (draftPositionLimits(state, team.id).has(candidate.position)) {
    return 'The rest of the league needs this position to fill its starting lineups.';
  }
  return null;
}

type Swap = {
  team: Team;
  player: Player;
  command: Extract<Command, { type: 'draft.assign' }>;
};

// Each preview includes the manager's complete allocation. Both sides of the
// proposed exchange must fit once the FLEX and SFLEX slots are reassigned.
export function poolSwaps(state: LeagueState, viewerId: string, now: number, outgoingId: string): Swap[] {
  if (!canArrangePool(state, viewerId, now)) return [];
  const teams = state.teams.filter(team => team.managerId === viewerId);
  const from = teams.find(team => team.playerIds.includes(outgoingId));
  if (!from) return [];
  const players = new Map(state.players.map(player => [player.id, player]));
  const rosters = Object.fromEntries(teams.map(team => [team.id, team.playerIds]));
  const choices: Swap[] = [];
  for (const team of teams) {
    if (team === from) continue;
    for (const id of team.playerIds) {
      const left = from.playerIds.map(pid => pid === outgoingId ? id : pid);
      const right = team.playerIds.map(pid => pid === id ? outgoingId : pid);
      if (!fitRoster(left.map(pid => players.get(pid)!)) || !fitRoster(right.map(pid => players.get(pid)!))) continue;
      choices.push({
        team, player: players.get(id)!,
        command: { type: 'draft.assign', rosters: { ...rosters, [from.id]: left, [team.id]: right } },
      });
    }
  }
  return choices;
}
