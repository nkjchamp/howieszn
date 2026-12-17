import { benchSpots, draftRounds, isBenchRound } from './bench.ts';
import { SLOTS } from './fixtures.ts';
import { fitDraftRoster, fitRoster } from './roster.ts';
import { check, player, sameData } from './shared.ts';
import type { LeagueRules, LeagueState, Player, Slot, Team } from './types.ts';

// The seat remains the authority for turn order. The immutable picks are also
// the source of pool ownership, even once a team has inherited more players.
export function draftPool(state: LeagueState, managerId: string): Player[] {
  const seats = new Set(state.teams.filter(t => t.managerId === managerId).map(t => t.id));
  const players = new Map(state.players.map(p => [p.id, p]));
  return state.draft.picks.flatMap(pick =>
    pick.playerId && seats.has(pick.teamId) ? [players.get(pick.playerId)!] : []);
}

// Keep the same private queue keys used by stored leagues, independent of
// seat swaps. Never merge priorities belonging to different managers.
export function draftQueueKey(state: LeagueState, teamId: string): string {
  if (state.rules.draftDestination !== 'pool') return teamId;
  const seat = state.teams.find(t => t.id === teamId);
  return state.teams.find(t => t.managerId === seat?.managerId)?.id ?? teamId;
}

export function configureDraftQueues(state: LeagueState, rules: LeagueRules) {
  const pooled = rules.draftDestination === 'pool';
  if (pooled === (state.rules.draftDestination === 'pool')) return;
  const queues = state.draft.queues;
  for (const manager of state.managers) {
    const teams = state.teams.filter(t => t.managerId === manager.id);
    const merged = [...new Set(teams.flatMap(t => queues[t.id] ?? []))];
    teams.forEach((t, index) => { queues[t.id] = pooled && index > 0 ? [] : [...merged]; });
  }
}

// All teams have the same six slots. Fill dedicated positions first, then
// FLEX, and only then use the remaining SFLEX capacity for skill players.
// Bench rounds never displace the players drafted as starters.
function buckets(pool: Player[], size: number) {
  const slots: Record<Slot, Player[]> = { SFLEX: [], WR: [], RB: [], TE: [], 'DEF/K': [], FLEX: [] };
  const extras: Player[] = [];
  for (const p of pool.slice(0, size * SLOTS.length)) {
    const pos = p.position;
    if (pos === 'K' || pos === 'DEF') slots['DEF/K'].push(p);
    else if (pos === 'QB') slots.SFLEX.push(p);
    else if (slots[pos].length < size) slots[pos].push(p);
    else extras.push(p);
  }
  slots.FLEX = extras.slice(0, size);
  slots.SFLEX.push(...extras.slice(size));
  return slots;
}

export function remainingPoolSlots(state: LeagueState, managerId: string): Record<Slot, number> {
  const size = state.teams.filter(t => t.managerId === managerId).length;
  const filled = buckets(draftPool(state, managerId), size);
  return Object.fromEntries(SLOTS.map(slot => [slot, size - filled[slot].length])) as Record<Slot, number>;
}

export function canFitDraftPlayer(state: LeagueState, teamId: string, candidate: Player): boolean {
  const team = state.teams.find(t => t.id === teamId);
  if (!team || state.draft.status === 'complete') return false;
  if (isBenchRound(state)) {
    const rounds = draftRounds(state.rules);
    if (state.rules.draftDestination === 'pool') {
      const count = state.teams.filter(t => t.managerId === team.managerId).length;
      return draftPool(state, team.managerId).length < count * rounds;
    }
    return state.draft.picks.filter(p => p.teamId === teamId).length < rounds;
  }
  if (state.rules.draftDestination !== 'pool') {
    return fitRoster([...team.playerIds.map(id => player(state, id)), candidate]) !== null;
  }
  const slots = remainingPoolSlots(state, team.managerId);
  switch (candidate.position) {
    case 'K': case 'DEF': return slots['DEF/K'] > 0;
    case 'QB': return slots.SFLEX > 0;
    default: return slots[candidate.position] + slots.FLEX + slots.SFLEX > 0;
  }
}

function assignTeam(team: Team, ids: string[], lineup: Team['lineup']) {
  team.playerIds = [...ids];
  team.lineup = { ...lineup };
  team.lineups['1'] = { ...lineup };
}

/** Every team has a playable starting lineup even if a manager is offline
 * when the draft ends. Spread first-round byes evenly, then pair early
 * picks in each position group with teams that have mostly later picks. */
export function splitDraftPools(state: LeagueState) {
  const assignments: Record<string, string[]> = {};
  const byes = new Set(state.byeTeams?.['1']);
  const onBye = (p: Player) => byes.has(p.nflTeam);
  for (const manager of state.managers) {
    const teams = state.teams.filter(t => t.managerId === manager.id);
    const pool = draftPool(state, manager.id);
    const grouped = buckets(pool, teams.length);
    const weights = new Map(pool.map((p, i) => [p.id, pool.length - i]));
    const allocations = teams.map(team => ({ team, byes: 0, weight: 0, ids: [] as string[] }));
    const groups = SLOTS.map(slot => grouped[slot]);
    // Spread each round of reserves across the teams with the same bye
    // and pick-order balancing as starters, irrespective of position.
    for (let i = 0; i < benchSpots(state.rules); i++) {
      const start = (SLOTS.length + i) * teams.length;
      groups.push(pool.slice(start, start + teams.length));
    }
    for (const group of groups) {
      check(group.length === teams.length, 'INCOMPLETE_POOL', 'The pool must fill each team’s starters and bench.');
      const resting = group.filter(onBye);
      const playing = group.filter(p => !onBye(p));
      const ordered = [...allocations].sort((a, b) => a.byes - b.byes || a.weight - b.weight);
      const targets = [
        ...ordered.slice(0, resting.length),
        ...ordered.slice(resting.length).sort((a, b) => a.weight - b.weight),
      ];
      [...resting, ...playing].forEach((p, i) => {
        if (onBye(p)) targets[i].byes++;
        targets[i].ids.push(p.id);
        targets[i].weight += weights.get(p.id)!;
      });
    }
    for (const { team, ids } of allocations) {
      const lineup = fitRoster(ids.slice(0, SLOTS.length).map(id => player(state, id)));
      check(lineup, 'INVALID_ROSTER', 'Each team needs six eligible starters.');
      assignTeam(team, ids, lineup);
      assignments[team.id] = ids;
    }
  }
  state.draft.assignments = assignments;
  state.draft.arrangedBy = [];
}

export function poolAssignmentDeadline(state: LeagueState): number | null {
  const first = Math.min(state.roundFirstKickoffAt?.['1'] ?? Infinity,
    ...state.games.filter(game => game.round === 1).map(game => game.startsAt));
  return Number.isFinite(first) ? first : null;
}

export function canArrangePool(state: LeagueState, managerId: string, now: number): boolean {
  const deadline = poolAssignmentDeadline(state);
  return state.rules.draftDestination === 'pool' && state.phase === 'active' && state.round === 1
    && state.draft.status === 'complete' && !!state.draft.assignments
    && state.teams.some(t => t.managerId === managerId)
    && (deadline === null || now < deadline)
    && !state.games.some(game => game.round === 1 && game.status !== 'scheduled')
    && !state.matchups.some(m => m.winnerTeamId || m.settledAt != null || m.status === 'review');
}

/** Validate the entire manager allocation as one transaction. No intermediate
 * empty or double-owned slots may be visible to a second client. */
export function assignPool(state: LeagueState, managerId: string, now: number, rosters: Record<string, string[]>) {
  check(canArrangePool(state, managerId, now), 'ASSIGNMENT_LOCKED',
    'Arrange teams after the pool draft and before the first playoff kickoff.');
  const teams = state.teams.filter(t => t.managerId === managerId);
  check(rosters && typeof rosters === 'object' && !Array.isArray(rosters), 'INVALID_ROSTER', 'Provide your team rosters.');
  check(Object.keys(rosters).every(id => teams.some(t => t.id === id)), 'FORBIDDEN', 'Only arrange teams you own.');
  const remaining = new Set(draftPool(state, managerId).map(p => p.id));
  const proposals = teams.map(team => {
    const ids = rosters[team.id];
    check(Object.hasOwn(rosters, team.id) && Array.isArray(ids) && ids.length === draftRounds(state.rules),
      'INVALID_ROSTER', 'Assign ' + draftRounds(state.rules) + ' players to every team you own.');
    for (const id of ids) {
      check(remaining.delete(id), 'INVALID_ROSTER', 'Use each player from your pool exactly once.');
    }
    const lineup = fitDraftRoster(ids.map(id => player(state, id)), team.lineup);
    check(lineup, 'INVALID_ROSTER', team.name + ' needs six eligible starters.');
    return { team, ids, lineup };
  });
  check(remaining.size === 0, 'INVALID_ROSTER', 'Assign every player from your draft pool.');
  let changed = false;
  for (const { team, ids, lineup } of proposals) {
    if (sameData([...ids].sort(), [...team.playerIds].sort())) continue;
    assignTeam(team, ids, lineup);
    state.draft.assignments![team.id] = [...ids];
    changed = true;
  }
  const confirmed = state.draft.arrangedBy ??= [];
  if (!confirmed.includes(managerId)) {
    confirmed.push(managerId);
    changed = true;
  }
  return changed;
}
