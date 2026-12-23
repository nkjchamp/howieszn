import { canFitDraftPlayer, draftLayout, draftPositionLimits, draftQueueKey, getCurrentDraftTeam, type LeagueState } from '@howieszn/domain';
import { pickLabel } from './pickScheduleModel.ts';

// Read the accepted pick, never a pending local selection or an audit entry.
// Undo, a fast-forward and a reconnect all give the same answer.
export function latestPick(state: LeagueState) {
  const pick = state.draft.picks.at(-1);
  if (!pick) return null;
  const team = state.teams.find(team => team.id === pick.teamId);
  const manager = state.managers.find(manager => manager.id === team?.managerId);
  const player = state.players.find(player => player.id === pick.playerId);
  return {
    label: pickLabel(pick.index, draftLayout(state).width),
    manager: manager?.name ?? team?.name,
    player: pick.playerId === null ? 'Passed' : player?.name ?? 'Unavailable player',
    automatic: pick.source === 'autopick',
  };
}

// Moving a player to the top preserves everyone else's relative priority.
export function movePriority(queue: readonly string[], index: number, direction: 'first' | 'up' | 'down') {
  const destination = direction === 'first' ? 0 : index + (direction === 'up' ? -1 : 1);
  if (index === destination || index < 0 || index >= queue.length || destination < 0 || destination >= queue.length) return null;
  const next = [...queue];
  next.splice(destination, 0, ...next.splice(index, 1));
  return next;
}

// A later pick can have different eligibility. Only preview the active
// manager's own queue and keep blocked players for the bench rounds.
export function queuePreview(state: LeagueState, viewerId: string, queueId: string) {
  if (state.draft.status !== 'running' && state.draft.status !== 'paused') return null;
  const target = getCurrentDraftTeam(state);
  if (!target || target.managerId !== viewerId || draftQueueKey(state, target.id) !== queueId) return null;
  const queue = state.draft.queues[queueId];
  if (!queue?.length) return null;
  const blocked = draftPositionLimits(state, target.id);
  const byId = new Map(state.players.map(player => [player.id, player]));
  const skipped = new Map<string, string>();
  for (const id of queue) {
    const player = byId.get(id);
    if (!player) continue;
    if (blocked.has(player.position)) skipped.set(id, 'Position reserved');
    else if (!canFitDraftPlayer(state, target.id, player)) skipped.set(id, 'No open slot');
    else return { first: id, skipped };
  }
  return { first: null, skipped };
}

// My ranks may still include players from a previous field or a practice draft.
// Only a manager's explicit add should change the live autopick order.
export function rankedAdditions(ranks: readonly string[], players: LeagueState['players'], taken: ReadonlySet<string | null>, queue: readonly string[]) {
  if (!ranks.length) return [];
  const available = new Set(players.map(player => player.id));
  for (const id of queue) available.delete(id);
  return ranks.filter(id => !taken.has(id) && available.delete(id));
}
