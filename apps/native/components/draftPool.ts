import {
  benchSpots, canArrangePool, canFitDraftPlayer, draftLayout, draftPositionLimits, fitDraftRoster, isBenchRound, SLOTS,
  type Command, type LeagueState, type Player, type Slot, type Team,
} from '@howieszn/domain';

export function draftDestination(state: LeagueState, seat: Team, round?: number) {
  // The board uses the recorded round, even after a reserve moves into a lineup.
  const bench = round === undefined ? isBenchRound(state) : round > draftLayout(state).starterRounds;
  const name = state.managers.find(owner => owner.id === seat.managerId)?.name;
  if (state.rules.draftDestination === 'pool') {
    const pool = name ? name + '’s pool' : 'Draft pool';
    return bench ? pool + ' · Bench' : pool;
  }
  if (!bench) return seat.name;
  if (state.rules.benchAllocation === 'manager') return name ? name + '’s shared bench' : 'Shared bench';
  return seat.name + ' · Bench';
}

export function draftPickIssue(state: LeagueState, team: Team, candidate: Player) {
  if (!canFitDraftPlayer(state, team.id, candidate)) {
    return benchSpots(state.rules) && !isBenchRound(state)
      ? 'No starting slot fits. You can queue this player for a bench round.'
      : 'No open slot fits this position.';
  }
  if (draftPositionLimits(state, team.id).has(candidate.position)) {
    return 'The rest of the league needs this position to fill its starting lineups.';
  }
  return null;
}

type Swap = {
  team: Team;
  player: Player;
  incomingSlot: Slot | 'Bench';
  outgoingSlot: Slot | 'Bench';
  command: Extract<Command, { type: 'draft.assign' }>;
};

function slotFor(lineup: Team['lineup'], id: string) {
  return SLOTS.find(slot => lineup[slot] === id) ?? 'Bench';
}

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
      const leftLineup = fitDraftRoster(left.map(pid => players.get(pid)!), from.lineup);
      const rightLineup = fitDraftRoster(right.map(pid => players.get(pid)!), team.lineup);
      if (!leftLineup || !rightLineup) continue;
      choices.push({
        team, player: players.get(id)!,
        incomingSlot: slotFor(leftLineup, id), outgoingSlot: slotFor(rightLineup, outgoingId),
        command: { type: 'draft.assign', rosters: { ...rosters, [from.id]: left, [team.id]: right } },
      });
    }
  }
  return choices;
}
