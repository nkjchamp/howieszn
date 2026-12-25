import { draftRounds } from './bench.ts';
import { SLOTS } from './fixtures.ts';
import type { Draft, DraftStyle, LeagueRules, LeagueState } from './types.ts';

type LayoutInput = Pick<LeagueState, 'teams' | 'managers'> & {
  rules: Partial<LeagueRules>;
  draft: Pick<Draft, 'order'> & Partial<Pick<Draft, 'status' | 'roundSize'>>;
};

// The persisted permutation still includes all teams. A manager's first
// appearance gives their seat and later appearances give their team rotation.
// This also preserves the commissioner's full custom order across mode changes.
function columns({ rules, draft, managers, teams }: LayoutInput) {
  const pooled = rules.draftDestination === 'pool' || rules.benchAllocation === 'manager';
  // A started draft without a recorded width predates manager rounds. Never
  // change its upcoming turns, even when paused before the first pick.
  const width = draft.roundSize ?? (draft.status && draft.status !== 'lobby' ? draft.order.length : managers.length);
  if (!pooled || width !== managers.length) return null;
  const owners = new Map(teams.map(team => [team.id, team.managerId]));
  const groups = new Map<string, string[]>();
  for (const teamId of draft.order) {
    const owner = owners.get(teamId);
    if (!owner) return null;
    const group = groups.get(owner);
    if (group) group.push(teamId);
    else groups.set(owner, [teamId]);
  }
  return groups.size === width ? [...groups.values()] : null;
}

export function draftLayout(state: LayoutInput) {
  const groups = columns(state);
  const order = groups ? groups.map(group => group[0]) : state.draft.order;
  const teamsPerSeat = groups ? state.teams.length / state.managers.length : 1;
  const style: DraftStyle = state.rules.draftStyle ?? 'snake';
  return {
    width: order.length, rounds: draftRounds(state.rules) * teamsPerSeat,
    starterRounds: SLOTS.length * teamsPerSeat, style, managerRounds: !!groups, order,
  };
}

/** First-round slot, independent of the direction or the current team. */
export function draftSeat(state: LayoutInput, teamId: string): number {
  const groups = columns(state);
  return 1 + (groups ? groups.findIndex(group => group.includes(teamId)) : state.draft.order.indexOf(teamId));
}

/** Zero-based overall pick to a seat, shared by team and member drafts. */
export function draftSeatIndex(index: number, width: number, style: DraftStyle = 'snake') {
  const position = index % width;
  return style !== 'linear' && Math.floor(index / width) % 2 ? width - 1 - position : position;
}

/** Zero-based overall pick to a team. In pools the team identifies the owner only. */
export function draftTeamIdAt(state: LayoutInput, index: number): string | null {
  const { order } = state.draft;
  if (!Number.isInteger(index) || index < 0 || index >= order.length * draftRounds(state.rules)) return null;
  const groups = columns(state);
  const width = groups?.length ?? order.length;
  const seat = draftSeatIndex(index, width, state.rules.draftStyle);
  if (!groups) return order[seat];
  const rotation = groups[seat];
  return rotation[Math.floor(index / width) % rotation.length];
}
