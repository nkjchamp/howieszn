import { draftLayout, draftOrderIssue, type Command, type LeagueState, type ManagerCount } from '@howieszn/domain';

export function readDraftSeats(state: LeagueState, viewerId: string) {
  const { order, managerRounds } = draftLayout(state);
  const byId = new Map(state.teams.map(team => [team.id, team]));
  return order.map((id, index) => {
    const team = byId.get(id);
    const name = managerRounds ? state.managers.find(manager => manager.id === team?.managerId)?.name : team?.name;
    return { seat: index + 1, team, mine: team?.managerId === viewerId, label: name ?? 'Unassigned' };
  });
}

export function draftSettings(state: LeagueState) {
  const { draftStyle, draftDestination, benchAllocation } = state.rules;
  return {
    order: state.draft.order,
    style: draftStyle ?? 'snake',
    mode: draftDestination === 'pool' ? 'pool' as const : benchAllocation,
  };
}

type Settings = ReturnType<typeof draftSettings>;

export function previewDraft(state: LeagueState, { order, style, mode }: Settings): LeagueState {
  return {
    ...state, draft: { ...state.draft, order },
    rules: {
      ...state.rules, draftStyle: style, draftDestination: mode === 'pool' ? 'pool' : 'team',
      benchAllocation: mode === 'manager' ? 'manager' : 'team',
      assignmentLock: mode === 'pool' ? 'round-start' : state.rules.assignmentLock,
    },
  };
}

export function orderCommand(state: LeagueState, settings: Settings): Extract<Command, { type: 'league.configure' }> | null {
  const { order, style, mode } = draftSettings(state);
  if (state.draft.status !== 'lobby' || draftOrderIssue(settings.order, state.teams, state.managers) ||
      (style === settings.style && mode === settings.mode && order.every((id, i) => settings.order[i] === id))) return null;
  return {
    type: 'league.configure', name: state.name, managerCount: state.managers.length as ManagerCount,
    rules: previewDraft(state, settings).rules, seconds: state.draft.clock?.seconds ?? 0, draftOrder: settings.order,
  };
}

// Move one displayed seat. A manager takes the other seat's positions in the
// underlying team order, keeping their own team rotation and queues intact.
export function moveSeat(state: LeagueState, from: number, to: number) {
  const { order } = state.draft;
  const layout = draftLayout(state);
  if (from === to || !layout.order[from] || !layout.order[to]) return order;
  const next = layout.order.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  if (!layout.managerRounds) return next;
  const owner = new Map(state.teams.map(team => [team.id, team.managerId]));
  const rotation = new Map(layout.order.map((id, index) => [
    owner.get(id), order.filter(teamId => owner.get(teamId) === owner.get(next[index])),
  ]));
  return order.map(id => rotation.get(owner.get(id))!.shift()!);
}
