import {
  canAssignLineup, eligibleSlots, nflAlive, playerGame, SLOTS,
  type LeagueState, type Player, type Slot, type Team,
} from '@howieszn/domain';

export interface LineupPlan {
  lineup: Team['lineup'];
  changes: { slot: Slot; before?: Player; after?: Player }[];
  unfilled: Slot[];
}

interface Option {
  lineup: Team['lineup'];
  additions: number;
  moves: number;
  inactive: number;
  points: number;
  rank: number;
}

// First cover the most slots, then disturb the fewest existing starters.
// Last game's inactive designation is a caution, not a current injury report.
function better(a: Option, b: Option | undefined) {
  if (!b) return true;
  if (a.additions !== b.additions) return a.additions > b.additions;
  if (a.moves !== b.moves) return a.moves < b.moves;
  if (a.inactive !== b.inactive) return a.inactive < b.inactive;
  if (a.points !== b.points) return a.points > b.points;
  return a.rank < b.rank;
}

const bit = (slot: Slot) => 1 << SLOTS.indexOf(slot);

export function planLineup(state: LeagueState, teamId: string, now: number): LineupPlan | null {
  const team = state.teams.find(t => t.id === teamId);
  if (!team || state.phase !== 'active' || !Number.isFinite(now) ||
      !canAssignLineup(state, teamId, team.lineup, now).ok) return null;

  const players = new Map(state.players.map(p => [p.id, p]));
  const alive = nflAlive(state, state.round - 1);
  const byes = new Set(state.byeTeams?.[state.round] ?? []);
  const playing = (p: Player) => alive.has(p.nflTeam) && !byes.has(p.nflTeam);
  const locked = (p: Player) => {
    const game = playerGame(state, p);
    return game && (game.startsAt <= now || game.status !== 'scheduled');
  };

  const candidates: { player: Player; from?: Slot }[] = [];
  let holes = 0, movable = 0;
  for (const slot of SLOTS) {
    const id = team.lineup[slot];
    const player = id && players.get(id);
    if (player && locked(player)) continue;
    if (!player || !playing(player)) holes |= bit(slot);
    else if (slot === 'FLEX' || slot === 'SFLEX') {
      movable |= bit(slot);
      candidates.push({ player, from: slot });
    }
  }
  if (!holes) return null;

  const pool = new Set(team.playerIds);
  const sharedClosed = state.rules.assignmentLock === 'round-start' &&
    (state.games.some(g => g.round === state.round && (g.startsAt <= now || g.status !== 'scheduled'))
      || (state.roundFirstKickoffAt?.[state.round] ?? Infinity) <= now);
  if (state.rules.benchAllocation === 'manager' && !sharedClosed) {
    const manager = state.managers.find(m => m.id === team.managerId);
    const assigned = new Set(state.teams.flatMap(t => t.playerIds));
    for (const id of manager?.benchPlayerIds ?? []) if (!assigned.has(id)) pool.add(id);
  }
  const starting = new Set(Object.values(team.lineup));
  for (const id of [...pool].sort()) {
    const player = players.get(id);
    if (player && !starting.has(id) && playing(player) && !locked(player)) candidates.push({ player });
  }

  // Keep the best assignment for each subset of the six positions. A greedy
  // fill can strand a QB when a WR could have moved from SFLEX to WR.
  let options = new Map<number, Option>([[0, {
    lineup: { ...team.lineup }, additions: 0, moves: 0, inactive: 0, points: 0, rank: 0,
  }]]);
  for (const { player, from } of candidates) {
    // Incumbent flex players must start somewhere. Reserves may be skipped.
    const next = from ? new Map<number, Option>() : new Map(options);
    const slots = eligibleSlots(player).filter(slot => (holes | movable) & bit(slot));
    for (const [filled, choice] of options) {
      for (const slot of slots) {
        if (filled & bit(slot)) continue;
        const mask = filled | bit(slot);
        const option: Option = {
          lineup: { ...choice.lineup, [slot]: player.id },
          additions: choice.additions + (from ? 0 : 1),
          moves: choice.moves + (from && slot !== from ? 1 : 0),
          inactive: choice.inactive + (player.inactive ? 1 : 0),
          points: choice.points + (player.pprPerGame ?? 0),
          rank: choice.rank + player.rank,
        };
        if (better(option, next.get(mask))) next.set(mask, option);
      }
    }
    options = next;
  }
  let best: Option | undefined;
  for (const [filled, option] of options) {
    // A moved starter's old slot must be covered, too.
    if ((filled & movable) === movable && option.additions && better(option, best)) best = option;
  }
  if (!best || !canAssignLineup(state, teamId, best.lineup, now).ok) return null;
  const { lineup } = best;
  const changes: LineupPlan['changes'] = [];
  const unfilled: Slot[] = [];
  for (const slot of SLOTS) {
    const before = players.get(team.lineup[slot] ?? '');
    const after = players.get(lineup[slot] ?? '');
    if (!after || !playing(after)) unfilled.push(slot);
    if (before?.id !== after?.id) changes.push({ slot, before, after });
  }
  return { lineup, changes, unfilled };
}
