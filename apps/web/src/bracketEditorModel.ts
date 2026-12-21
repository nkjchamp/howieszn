import { bracketOrderIssue, type LeagueState } from '@howieszn/domain';

export function openingOrder(state: LeagueState) {
  return state.matchups.filter(game => game.round === 1).flatMap(game => game.teamIds);
}

// A friend claiming a seat can change who the commissioner is matching up.
// Private queues and background NFL updates do not change the draw.
export function drawKey(state: LeagueState) {
  return JSON.stringify([state.id, openingOrder(state), state.teams.map(t => [t.id, t.managerId, t.name])]);
}

export function swapOptions(state: LeagueState, order: string[], from: number) {
  return order.map((id, to) => {
    const teamIds = order.slice();
    teamIds[from] = id;
    teamIds[to] = order[from];
    return { teamIds, issue: bracketOrderIssue(state, teamIds) };
  });
}
