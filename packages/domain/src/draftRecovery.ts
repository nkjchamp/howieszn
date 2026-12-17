import { isBenchRound } from './bench.ts';
import { fitRoster } from './roster.ts';
import { check, player } from './shared.ts';
import type { Command, Draft, LeagueState, Team } from './types.ts';

// Save only the positions touched by this pick. Earlier removals work in
// reverse pick order, even if several teams queued the same players.
export function removeFromQueues(draft: Draft, playerId: string) {
  for (const [id, queue] of Object.entries(draft.queues)) {
    const position = queue.indexOf(playerId);
    if (position < 0) continue;
    const history = draft.queueRemovals ??= {};
    const removed = history[id] ??= {};
    removed[draft.picks.length] = position;
    queue.splice(position, 1);
  }
}

function restoreQueues(draft: Draft, index: number, playerId: string) {
  const history = draft.queueRemovals;
  if (!history) return; // Existing drafts may predate queue recovery.
  for (const [id, removed] of Object.entries(history)) {
    const position = removed[index];
    if (position === undefined) continue;
    draft.queues[id].splice(position, 0, playerId);
    delete removed[index];
    if (!Object.keys(removed).length) delete history[id];
  }
  if (!Object.keys(history).length) delete draft.queueRemovals;
}

function releasePlayer(state: LeagueState, team: Team, playerId: string) {
  // Pool ownership is entirely derived from the picks until the draft ends.
  if (state.rules.draftDestination === 'pool') return;
  const reserve = isBenchRound(state); // The pick has already been removed.
  const roster = reserve && state.rules.benchAllocation === 'manager'
    ? state.managers.find(m => m.id === team.managerId)!.benchPlayerIds
    : team.playerIds;
  check(roster.at(-1) === playerId, 'INVALID_ROSTER', 'The latest pick does not match its roster.');
  roster.pop();
  if (reserve) return;

  // Restore the exact slot assignment from the original pick order.
  const lineup = fitRoster(roster.map(id => player(state, id)));
  check(lineup, 'INVALID_ROSTER', 'Unable to restore the previous starting lineup.');
  team.lineup = lineup;
  team.lineups['1'] = { ...lineup };
}

export function undoLatestPick(state: LeagueState, command: Extract<Command, { type: 'draft.undo' }>): string {
  const { draft } = state;
  check(state.phase === 'draft' && draft.status === 'paused',
    'DRAFT_NOT_PAUSED', 'Pause an in-progress draft to undo the latest pick.');
  const pick = draft.picks.at(-1);
  check(pick && pick.index === command.expectedPickIndex && pick.playerId === command.expectedPlayerId,
    'TURN_CHANGED', 'The latest pick changed. Check the draft board before trying again.');
  check(typeof command.reason === 'string' && command.reason.trim() && command.reason.length <= 160 && !command.reason.includes('\0'),
    'REASON_REQUIRED', 'Give the league a reason for this undo in 160 characters or fewer.');

  const team = state.teams.find(t => t.id === pick.teamId)!;
  draft.picks.pop();
  if (pick.playerId !== null) {
    releasePlayer(state, team, pick.playerId);
    restoreQueues(draft, pick.index, pick.playerId);
  }
  if (draft.clock) {
    draft.clock.remainingMs = draft.clock.seconds * 1000;
    draft.clock.deadlineAt = null;
  }
  const selected = pick.playerId === null ? 'Skipped pick' : player(state, pick.playerId).name;
  const reason = command.reason.trim().replace(/\s+/g, ' ');
  return `Pick ${pick.index + 1} undone · ${selected} · ${team.name} · ${reason}`;
}
