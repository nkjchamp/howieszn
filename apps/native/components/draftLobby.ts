import { draftStartIssue, everyoneReady } from '@howieszn/client';
import {
  draftCutoff, draftScheduleCutoff,
  type Command, type DraftPick, type LeagueState,
} from '@howieszn/domain';

export function lobbyStart(state: LeagueState, viewerId: string, checkIns: readonly string[] | undefined, now: number) {
  if (state.phase !== 'setup' || state.draft.status !== 'lobby') return null;
  const ready = state.managers.filter(m => checkIns?.includes(m.id));
  const allReady = everyoneReady(state, checkIns);
  const commissioner = state.managers.some(m => m.id === viewerId && m.commissioner);
  const cutoff = draftScheduleCutoff(state);
  const issue = draftStartIssue(state, false, now);
  const allowed = commissioner && !issue;
  // The scheduled meeting never blocks a unanimous start. Ask the server to
  // recheck the room in case someone left after the last check-in update.
  const command: Extract<Command, { type: 'draft.start' }> | null = !allowed ? null
    : allReady ? { type: 'draft.start', requireReady: true } : { type: 'draft.start' };
  return { ready, allReady, cutoff, issue, command };
}

export function localDraftTime(at: number) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(at);
}

export interface Schedule {
  day: number;
  hour: string;
  minute: string;
  period: 'AM' | 'PM';
}

// Work in local calendar days. Adding 24 hours drifts across DST boundaries.
export function localDay(at: number, offset = 0) {
  const date = new Date(at);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return date.getTime();
}

export function initialSchedule(now: number, draftAt?: number | null): Schedule {
  const date = new Date(now);
  date.setHours(20, 0, 0, 0);
  if (date.getTime() <= now) date.setDate(date.getDate() + 1);
  if (draftAt != null && draftAt > now) date.setTime(draftAt);
  return {
    day: localDay(date.getTime()), hour: String(date.getHours() % 12 || 12),
    minute: String(date.getMinutes()).padStart(2, '0'), period: date.getHours() >= 12 ? 'PM' : 'AM',
  };
}

export function readSchedule({ day, hour, minute, period }: Schedule, now: number, cutoff: number | null, saved?: number | null) {
  if (!/^(0?[1-9]|1[0-2])$/.test(hour) || !/^[0-5]\d$/.test(minute)) {
    return { error: 'Enter an hour from 1 to 12 and minutes from 00 to 59.' } as const;
  }
  const hours = Number(hour) % 12 + (period === 'PM' ? 12 : 0);
  // Keep the exact instant when re-opening a saved time during the fall overlap.
  if (saved != null && localDay(saved) === day && new Date(saved).getHours() === hours &&
      new Date(saved).getMinutes() === Number(minute)) return { at: saved } as const;
  const date = new Date(day);
  const at = date.setHours(hours, Number(minute), 0, 0);
  if (!Number.isFinite(at) || at >= Date.UTC(10000, 0, 1)) return { error: 'Choose a valid draft date.' } as const;
  if (date.getHours() !== hours || date.getMinutes() !== Number(minute)) {
    return { error: 'The clocks change then. Choose another local time.' } as const;
  }
  if (at <= now) return { error: 'Choose a time in the future.' } as const;
  if (cutoff !== null && at >= cutoff) {
    return { error: cutoff <= now ? 'The playoffs have started.' : 'Choose a time before ' + localDraftTime(cutoff) + '.' } as const;
  }
  return { at } as const;
}

export function pickLabel(pick: { index: number; round?: number }, seats: number) {
  return (pick.round ?? Math.floor(pick.index / seats) + 1) + '.' + String(pick.index % seats + 1).padStart(2, '0');
}

export interface UndoReview {
  pick: DraftPick;
  revision: number;
}

export function reviewUndo(state: LeagueState, viewerId: string, now: number): UndoReview | null {
  const pick = state.draft.picks.at(-1);
  const cutoff = draftCutoff(state);
  if (!pick || state.draft.status !== 'paused' || state.phase !== 'draft' ||
      (cutoff !== null && cutoff <= now) || !state.managers.some(m => m.id === viewerId && m.commissioner)) return null;
  return { pick, revision: state.revision };
}

export function undoCommand(state: LeagueState, viewerId: string, now: number, review: UndoReview,
  reason: string): Extract<Command, { type: 'draft.undo' }> | null {
  const current = reviewUndo(state, viewerId, now);
  if (!current || review.revision !== current.revision || review.pick.index !== current.pick.index ||
      review.pick.teamId !== current.pick.teamId || review.pick.playerId !== current.pick.playerId ||
      !reason.trim() || reason.length > 160 || reason.includes('\0')) return null;
  return { type: 'draft.undo', expectedPickIndex: review.pick.index, expectedPlayerId: review.pick.playerId, reason: reason.trim() };
}
