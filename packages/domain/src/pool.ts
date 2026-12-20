import { benchSpots, draftRounds, isBenchRound } from './bench.ts';
import { draftRates } from './draftRates.ts';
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

// Plan one bench pick per roster at a time. A reserve that could fill a
// FLEX vacancy may be the only one that can replace a TE on another team.
// Match the whole group before committing anyone. There are at most eight
// teams per manager, so at most 256 subsets of available reserves.
function matchBackups(teams: { covered: Player[]; missing: number }[], reserves: Player[], absent: (p: Player) => boolean) {
  const gaps = teams.map(({ covered: starters }) => reserves.map(p => {
    if (absent(p) || p.inactive) return -1;
    const fits = (i: number) => fitRoster(starters.map((s, j) => i === j ? p : s));
    const missing = starters.findIndex((s, i) => absent(s) && fits(i));
    return missing >= 0 ? missing : starters.findIndex((s, i) => s.inactive && fits(i));
  }));
  type Plan = { overlap: number; cover: number; order: number[] };
  const best: Plan[] = [{ overlap: 0, cover: 0, order: [] }];
  const full = (1 << reserves.length) - 1;
  for (let mask = 0; mask < full; mask++) {
    const { overlap, cover, order } = best[mask];
    const team = order.length;
    for (let i = 0; i < reserves.length; i++) {
      if (mask & (1 << i)) continue;
      const next = mask | (1 << i);
      const gap = gaps[team][i];
      // Put byes on the teams with the fewest first. Among equally balanced
      // choices, cover definite absences before last week's inactives.
      const stacked = overlap + (absent(reserves[i]) ? teams[team].missing : 0);
      const score = cover + (gap < 0 ? 0 : absent(teams[team].covered[gap]) ? reserves.length + 1 : 1);
      const prior = best[next];
      if (!prior || stacked < prior.overlap || (stacked === prior.overlap && score > prior.cover)) {
        best[next] = { overlap: stacked, cover: score, order: [...order, i] };
      }
    }
  }
  return best[full].order.map((i, team) => {
    const gap = gaps[team][i];
    // Update only the planning copy so another reserve can fill a different
    // gap. Managers still decide which bench players to start.
    if (gap >= 0) teams[team].covered[gap] = reserves[i];
    return reserves[i];
  });
}

/** Every team gets a legal starting six even when the manager is offline.
 * Balance Wild Card availability first, then league FPPG and pick order.
 * A reserve can provide cover without automatically changing the lineup. */
export function splitDraftPools(state: LeagueState) {
  const assignments: Record<string, string[]> = {};
  const byes = new Set(state.byeTeams?.['1']);
  const field = state.nfl && !state.nfl.projected && new Set(state.nfl.teams.map(t => t.code));
  const absent = (p: Player) => byes.has(p.nflTeam) || (!!field && !field.has(p.nflTeam)) ||
    !!(state.rehearsal && p.inactive);
  const drafted = new Set(state.draft.picks.map(p => p.playerId));
  const { rates } = draftRates({ players: state.players.filter(p => drafted.has(p.id)), rules: state.rules });
  const bestFirst = (a: Player, b: Player) =>
    (rates.get(b.id) ?? -Infinity) - (rates.get(a.id) ?? -Infinity) || 0;
  for (const manager of state.managers) {
    const teams = state.teams.filter(t => t.managerId === manager.id);
    const pool = draftPool(state, manager.id);
    const grouped = buckets(pool, teams.length);
    const weights = new Map(pool.map((p, i) => [p.id, pool.length - i]));
    const allocations = teams.map(team => ({
      team, missing: 0, inactive: 0, tenths: 0, weight: 0, ids: [] as string[], covered: [] as Player[],
    }));
    const groups = SLOTS.map(slot => grouped[slot]);
    // Spread each round of reserves across the teams with the same bye
    // and pick-order balancing as starters, irrespective of position.
    for (let i = 0; i < benchSpots(state.rules); i++) {
      const start = (SLOTS.length + i) * teams.length;
      groups.push(pool.slice(start, start + teams.length));
    }
    for (const [index, group] of groups.entries()) {
      check(group.length === teams.length, 'INCOMPLETE_POOL', 'The pool must fill each team’s starters and bench.');
      const reserve = index >= SLOTS.length;
      const resting = group.filter(absent);
      const playing = group.filter(p => !absent(p));
      const inactive = playing.filter(p => p.inactive);
      const active = playing.filter(p => !p.inactive).sort(bestFirst);
      // Give first choice of starters to the lowest scoring team. Zero-game
      // players go to teams with the fewest already missing that round.
      const ordered = [...allocations].sort((a, b) => a.missing - b.missing
        || a.inactive - b.inactive || b.tenths - a.tenths || a.weight - b.weight);
      const available = ordered.slice(resting.length).sort((a, b) =>
        a.inactive - b.inactive || a.missing - b.missing || b.tenths - a.tenths || a.weight - b.weight);
      const targets = [
        ...ordered.slice(0, resting.length),
        ...available.slice(0, inactive.length),
        ...available.slice(inactive.length).sort((a, b) => a.tenths - b.tenths || a.weight - b.weight),
      ];
      const picks = [...resting, ...inactive, ...active];
      const assigned = reserve && state.nfl ? matchBackups(targets, picks, absent) : picks;
      assigned.forEach((p, i) => {
        const target = targets[i];
        if (absent(p)) target.missing++;
        else if (p.inactive) target.inactive++;
        else target.tenths += Math.round((rates.get(p.id) ?? 0) * 10);
        target.ids.push(p.id);
        target.weight += weights.get(p.id)!;
        if (!reserve) target.covered.push(p);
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
