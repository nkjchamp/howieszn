import { benchSpots, draftOrderIssue, draftScheduleCutoff, maxBenchSpots, type LeagueState } from '@howieszn/domain';

export function everyoneReady(state: LeagueState, ids?: readonly string[]) {
  return state.phase === 'setup' && state.draft.status === 'lobby' &&
    !!ids?.length && ids.length === state.managers.length && state.managers.every(m => ids.includes(m.id));
}

// The scheduled meeting is advisory. The first actual kickoff closes the room.
export function draftStartIssue(state: LeagueState, setupDirty: boolean, now: number) {
  const cutoff = draftScheduleCutoff(state);
  if (cutoff !== null && now >= cutoff) return 'The first ' + (state.liveWeek ? 'Week 16' : 'playoff') + ' game has started. Drafting is closed.';
  if (state.nfl && state.draftField) return 'Refresh playoff teams before starting the draft.';
  if (benchSpots(state.rules) > maxBenchSpots(state.players)) return 'Reduce the bench size in Set Up before drafting.';
  if (setupDirty) return 'Save or discard your setup changes before starting the draft.';
  return draftOrderIssue(state.draft.order, state.teams, state.managers);
}
