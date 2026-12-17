import {
  canAssignLineup, eligibleSlots, nflAlive, playerGame,
  type LeagueState, type Player, type Slot, type Team,
} from '@howieszn/domain';

export interface StartOption {
  lineup: Team['lineup'];
  /** Incoming player's slot. */
  slot: Slot;
  /** Slot filled at the end of the move, either empty or occupied by sit. */
  destination: Slot;
  sit?: Player;
  moves: { player: Player; from: Slot; to: Slot }[];
}

export function sharedBenchClosed(state: LeagueState, now: number): boolean {
  return state.rules.assignmentLock === 'round-start' &&
    ((state.roundFirstKickoffAt?.[state.round] ?? Infinity) <= now ||
      state.games.some(g => g.round === state.round && (g.startsAt <= now || g.status !== 'scheduled')));
}

/** All legal one-in, at-most-one-out moves from the current local lineup. */
export function startOptions(
  state: LeagueState, teamId: string, lineup: Team['lineup'], playerId: string, now: number,
): StartOption[] {
  if (state.phase !== 'active' || !Number.isFinite(now) || Object.values(lineup).includes(playerId)) return [];
  const team = state.teams.find(t => t.id === teamId);
  const reserve = state.players.find(p => p.id === playerId);
  if (!team || !reserve || !canAssignLineup(state, teamId, lineup, now).ok) return [];
  const game = playerGame(state, reserve);
  if (game && (game.startsAt <= now || game.status !== 'scheduled')) return [];
  if (!team.playerIds.includes(playerId)) {
    const manager = state.managers.find(m => m.id === team.managerId);
    if (state.rules.benchAllocation !== 'manager' || !manager?.benchPlayerIds.includes(playerId) ||
        sharedBenchClosed(state, now) || state.teams.some(t => t.playerIds.includes(playerId))) return [];
  }

  // Visit a slot once, shortest path first. The same starter would have to
  // move to free it via any other path. Never move a locked FLEX en route.
  const options: StartOption[] = [];
  const visited = new Set<Slot>();
  const queue: { player: Player; previous?: StartOption }[] = [{ player: reserve }];
  for (const { player, previous } of queue) {
    for (const destination of eligibleSlots(player)) {
      if (visited.has(destination)) continue;
      visited.add(destination);
      const next = { ...(previous?.lineup ?? lineup), [destination]: player.id };
      if (!canAssignLineup(state, teamId, next, now).ok) continue;
      const sit = state.players.find(p => p.id === lineup[destination]);
      const option: StartOption = {
        lineup: next,
        slot: previous?.slot ?? destination,
        destination,
        sit,
        moves: previous ? [...previous.moves, { player, from: previous.destination, to: destination }] : [],
      };
      options.push(option);
      if (sit) queue.push({ player: sit, previous: option });
    }
  }

  const alive = nflAlive(state, state.round - 1);
  const byes = state.byeTeams?.[state.round] ?? [];
  const priority = ({ sit }: StartOption) => !sit ? 0 : !alive.has(sit.nflTeam) || byes.includes(sit.nflTeam) ? 1 : 2;
  return options.sort((a, b) => priority(a) - priority(b) || a.moves.length - b.moves.length);
}
