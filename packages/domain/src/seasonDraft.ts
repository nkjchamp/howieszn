import { draftSeatIndex } from './draftLayout.ts';
import type { DraftStyle } from './types.ts';
import { rehearsalPool } from './seasonDraftPools.ts';

export type SeasonDraftMode = 'bracket' | 'season-long';
export type DraftAsset = { id: string; name: string; detail: string };
export type SeasonDrafter = { id: string; name: string };
export type SeasonPick = {
  memberId: string; assetId: string; at: number;
  source: 'manual' | 'queue' | 'auto' | 'commissioner';
};
type Setup = { seconds: number; deadline: number | null; autoFinish: boolean; style: DraftStyle };
export type SeasonDraftCommand =
  | ({ type: 'start' } & Setup)
  | { type: 'pick'; revision: number; assetId: string }
  | { type: 'queue'; revision: number; expectedQueue: string[]; assetIds: string[] }
  | { type: 'pause' | 'resume' | 'auto'; revision: number };

export type SeasonDraft = Setup & {
  mode: SeasonDraftMode;
  members: SeasonDrafter[];
  assets: DraftAsset[];
  rounds: number;
  picks: SeasonPick[];
  queues: Record<string, string[]>;
  revision: number;
  status: 'running' | 'paused' | 'complete' | 'closed';
  turnEndsAt: number | null;
  remainingMs: number | null;
};

export class SeasonDraftError extends Error {
  name = 'SeasonDraftError';
}

function requireDraft(ok: unknown, message: string): asserts ok {
  if (!ok) throw new SeasonDraftError(message);
}

function turnEnd(seconds: number, now: number) {
  return seconds ? now + seconds * 1000 : null;
}

/** Freeze the join order and ranked sample pool for this rehearsal. */
export function startSeasonDraft(mode: SeasonDraftMode, members: readonly SeasonDrafter[],
  command: Extract<SeasonDraftCommand, { type: 'start' }>, now: number): SeasonDraft {
  const { seconds, deadline, autoFinish, style } = command;
  requireDraft(mode === 'bracket' || mode === 'season-long', 'Choose a supported game.');
  requireDraft(mode === 'bracket' ? [2, 4, 8, 16, 32, 64].includes(members.length)
    : members.length >= 2 && members.length <= 32, 'Check the manager count for this game.');
  requireDraft(members.every(m => typeof m.id === 'string' && m.id && typeof m.name === 'string' && m.name.trim())
    && new Set(members.map(m => m.id)).size === members.length, 'Each seat needs a distinct member.');
  requireDraft(style === 'snake' || style === 'linear', 'Choose a snake or linear draft.');
  requireDraft([0, 30, 60, 120, 3600, 86400].includes(seconds), 'Choose a supported pick clock.');
  requireDraft(typeof autoFinish === 'boolean', 'Choose how to handle an unfinished draft.');
  requireDraft(deadline === null || (Number.isSafeInteger(deadline) && deadline > now && deadline < Date.UTC(10000, 0, 1)),
    'Choose a future competition deadline.');

  const { assets, rounds } = rehearsalPool(mode, members.length);
  return {
    mode, members: members.map(({ id, name }) => ({ id, name })), assets, rounds,
    picks: [], queues: Object.fromEntries(members.map(m => [m.id, []])),
    revision: 1, status: 'running', seconds, deadline, autoFinish, style,
    turnEndsAt: turnEnd(seconds, now), remainingMs: null,
  };
}

/** Scheduled member for a zero-based pick, including past and upcoming rounds. */
export function seasonDraftMemberAt(draft: SeasonDraft, index: number): string | null {
  const width = draft.members.length;
  if (!Number.isInteger(index) || index < 0 || index >= width * draft.rounds) return null;
  return draft.members[draftSeatIndex(index, width, draft.style)].id;
}

export function seasonDraftTurn(draft: SeasonDraft): string | null {
  if (draft.status === 'closed' || draft.status === 'complete') return null;
  return seasonDraftMemberAt(draft, draft.picks.length);
}

/** The caller authorizes the seat. Other viewers see the result of an automatic
 * pick, without any indication of whether a private queue determined it. */
export function seasonDraftView(draft: SeasonDraft, memberId: string | null): SeasonDraft {
  return {
    ...draft,
    queues: memberId ? { [memberId]: draft.queues[memberId] ?? [] } : {},
    picks: draft.picks.map(pick => pick.source !== 'manual' && pick.memberId !== memberId
      ? { ...pick, source: 'auto' } : pick),
  };
}

function available(draft: SeasonDraft) {
  const taken = new Set(draft.picks.map(p => p.assetId));
  return new Set(draft.assets.filter(a => !taken.has(a.id)).map(a => a.id));
}

function pick(draft: SeasonDraft, at: number, source: SeasonPick['source'], assetId: string): SeasonDraft {
  const memberId = seasonDraftTurn(draft);
  requireDraft(memberId, 'There are no more picks.');
  const picks = [...draft.picks, { memberId, assetId, at, source }];
  const done = picks.length === draft.rounds * draft.members.length;
  // Remove the selection from everyone's queue, never just the picking manager's.
  const queues = Object.fromEntries(Object.entries(draft.queues).map(([id, ids]) => [id, ids.filter(a => a !== assetId)]));
  return {
    ...draft, picks, queues, revision: draft.revision + 1, remainingMs: null,
    status: done ? 'complete' : 'running', turnEndsAt: done ? null : turnEnd(draft.seconds, at),
  };
}

function autoPick(draft: SeasonDraft, at: number, source: 'commissioner' | 'auto'): SeasonDraft {
  const memberId = seasonDraftTurn(draft);
  requireDraft(memberId, 'There are no more picks.');
  const pool = available(draft);
  // Removed players retain their slot, but no longer have a queue.
  const queued = draft.queues[memberId]?.find(id => pool.has(id));
  const assetId = queued ?? pool.values().next().value;
  requireDraft(assetId, 'No eligible choices remain.');
  return pick(draft, at, queued ? 'queue' : source, assetId);
}

/**
 * Reconcile from the scheduled expiry, even after a restart or a long gap.
 * A competition deadline wins ties with a pick clock and applies during pauses.
 */
export function advanceSeasonDraft(draft: SeasonDraft, now: number): SeasonDraft {
  const end = draft.deadline;
  let next = draft;
  while (next.status === 'running' && next.turnEndsAt !== null && next.turnEndsAt <= now
    && (end === null || next.turnEndsAt < end)) {
    next = autoPick(next, next.turnEndsAt, 'auto');
  }
  if (end === null || now < end || next.status === 'complete' || next.status === 'closed') return next;
  if (!next.autoFinish) {
    return { ...next, status: 'closed', revision: next.revision + 1, turnEndsAt: null, remainingMs: null };
  }
  do { next = autoPick(next, end, 'auto'); } while (next.status !== 'complete');
  return next;
}

/** null denotes the organizer. Active season membership is verified by the caller. */
export function actSeasonDraft(draft: SeasonDraft, command: Exclude<SeasonDraftCommand, { type: 'start' }>,
  actor: string | null, now: number): SeasonDraft {
  const current = advanceSeasonDraft(draft, now);
  requireDraft(current.status === 'running' || current.status === 'paused', 'The draft has ended.');
  requireDraft(command.revision === current.revision, 'The draft changed. Refresh and check the latest pick.');
  const running = current.status === 'running';
  if (command.type === 'queue') {
    requireDraft(actor !== null && current.members.some(m => m.id === actor), 'Only a player can set their queue.');
    // Private edits share a draft revision. Compare this player's saved order
    // before replacing it so a stale tab cannot overwrite a more recent edit.
    const saved = current.queues[actor];
    const expected = command.expectedQueue;
    requireDraft(Array.isArray(expected) && saved?.length === expected.length && saved.every((id, i) => id === expected[i]),
      'Your queue changed. Refresh and check its order before editing.');
    const ids = command.assetIds;
    const pool = available(current);
    requireDraft(Array.isArray(ids) && ids.length <= pool.size && new Set(ids).size === ids.length
      && ids.every(id => pool.has(id)), 'Choose each available option only once.');
    // A private preference must not invalidate a pending pick from another player.
    return { ...current, queues: { ...current.queues, [actor]: [...ids] } };
  }
  if (command.type === 'pick') {
    requireDraft(running, 'Wait for the commissioner to resume the draft.');
    requireDraft(actor !== null && actor === seasonDraftTurn(current), 'Wait for your turn.');
    requireDraft(available(current).has(command.assetId), 'That choice is unavailable. Check the latest board.');
    return pick(current, now, 'manual', command.assetId);
  }
  requireDraft(actor === null, 'Only the commissioner can manage this draft.');
  const revision = current.revision + 1;
  switch (command.type) {
    case 'pause':
      requireDraft(running, 'The draft is already paused.');
      return { ...current, status: 'paused', revision, turnEndsAt: null,
        remainingMs: current.turnEndsAt === null ? null : current.turnEndsAt - now };
    case 'resume':
      requireDraft(!running, 'The draft is already running.');
      return { ...current, status: 'running', revision, remainingMs: null,
        turnEndsAt: current.remainingMs === null ? null : now + current.remainingMs };
    case 'auto':
      requireDraft(running, 'Resume the draft before making an automatic pick.');
      return autoPick(current, now, 'commissioner');
    default:
      throw new SeasonDraftError('Choose a supported draft action.');
  }
}
