import { isBenchRound } from './bench.ts';
import { setBracket } from './bracket.ts';
import { fixtureSchedule } from './fixtures.ts';
import { fitRoster } from './roster.ts';
import { check, player } from './shared.ts';
import type { Command, Draft, LeagueState, Team } from './types.ts';

/** Rebuild the lobby around the original seats and matchups. This also
 * clears every player transfer, including multiple rounds of captures. */
export function resetDraft(state: LeagueState, now: number) {
  const { draft } = state;
  check(draft.status !== 'lobby', 'DRAFT_NOT_STARTED', 'The draft is already in the lobby.');
  // Older completed drafts did not record a clock setting.
  const seconds = draft.status === 'complete' ? draft.completedClockSeconds ?? (state.fixture ? 0 : 90)
    : draft.clock?.seconds ?? 0;
  state.phase = 'setup';
  state.round = 1;
  state.draft = {
    status: 'lobby', resetRevision: state.revision + 1, order: draft.order, picks: [],
    queues: Object.fromEntries(state.teams.map(t => [t.id, []])),
    ...(seconds && { clock: { seconds, deadlineAt: null, remainingMs: null } }),
  };
  for (const manager of state.managers) manager.benchPlayerIds = [];
  for (const team of state.teams) {
    team.playerIds = [];
    team.lineup = {};
    team.lineups = { '1': {} };
    team.eliminatedRound = null;
  }
  setBracket(state, state.matchups.filter(m => m.round === 1).flatMap(m => m.teamIds));
  if (state.rehearsal) {
    state.games = [];
    state.stats = [];
    state.rehearsalReady = [];
    state.roundFirstKickoffAt = {};
  } else if (state.fixture) {
    Object.assign(state, fixtureSchedule(now));
  }
}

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
