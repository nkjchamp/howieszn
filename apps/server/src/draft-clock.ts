import { randomUUID } from 'node:crypto';
import { draftCutoff, type LeagueState } from '@howieszn/domain';
import type { LeagueStorage } from './storage.ts';

/** One wake-up for the current league. The stored deadline survives a restart. */
export function createDraftClock(store: LeagueStorage, now: () => number, notify: (revision: number) => void) {
  let timer: NodeJS.Timeout | undefined;
  let closed = false;
  let latestRevision = -1;
  const pending = new Set<Promise<void>>();

  function wakeIn(ms: number) {
    clearTimeout(timer);
    if (closed) return;
    // Kickoff may be months away. Longer delays overflow Node's timer and
    // otherwise cause an immediate retry loop. Re-read on each wake-up.
    const delay = Math.max(0, Math.min(ms, 2_000_000_000));
    timer = setTimeout(() => {
      const task = resolveDeadline();
      pending.add(task);
      void task.finally(() => pending.delete(task));
    }, delay).unref();
  }

  function schedule(state: LeagueState) {
    // Two HTTP requests may finish out of commit order.
    if (closed || state.revision < latestRevision) return;
    latestRevision = state.revision;
    clearTimeout(timer);
    const pick = state.draft.status === 'running' ? state.draft.clock?.deadlineAt : null;
    const next = Math.min(pick ?? Infinity, draftCutoff(state) ?? Infinity);
    if (Number.isFinite(next)) wakeIn(next - now());
  }

  async function resolveDeadline() {
    try {
      const state = await store.load();
      if (closed || state.revision < latestRevision) return;
      // Recover a missed acknowledgement after an ambiguous storage error.
      if (state.revision > latestRevision) notify(state.revision);
      const deadline = state.draft.clock?.deadlineAt;
      const cutoff = draftCutoff(state);
      const time = now();
      const close = cutoff !== null && time >= cutoff;
      if (!close && (state.draft.status !== 'running' || deadline == null || time < deadline)) {
        schedule(state);
        return;
      }
      // The database checks revision and time again under the league write lock.
      // A concurrent queue edit, pause or pick cannot expire a different turn.
      const { envelope, changed } = await store.command({
        commandId: randomUUID(), expectedRevision: state.revision, command: { type: close ? 'draft.close' : 'draft.expire' },
      });
      schedule(envelope.state);
      if (changed && !closed) notify(envelope.state.revision);
    } catch {
      // Always reread the durable turn before retrying. Never replay a timeout blindly.
      wakeIn(1000);
    }
  }

  return {
    schedule,
    async close() {
      closed = true;
      clearTimeout(timer);
      await Promise.allSettled(pending);
    },
  };
}
