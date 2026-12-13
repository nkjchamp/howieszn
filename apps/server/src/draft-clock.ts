import { randomUUID } from 'node:crypto';
import type { LeagueState } from '@howieszn/domain';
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
    timer = setTimeout(() => {
      const task = resolveDeadline();
      pending.add(task);
      void task.finally(() => pending.delete(task));
    }, Math.max(0, ms)).unref();
  }

  function schedule(state: LeagueState) {
    // Two HTTP requests may finish out of commit order.
    if (closed || state.revision < latestRevision) return;
    latestRevision = state.revision;
    clearTimeout(timer);
    const deadline = state.draft.clock?.deadlineAt;
    if (state.draft.status === 'running' && deadline != null) wakeIn(deadline - now());
  }

  async function resolveDeadline() {
    try {
      const state = await store.load();
      if (closed || state.revision < latestRevision) return;
      // Recover a missed acknowledgement after an ambiguous storage error.
      if (state.revision > latestRevision) notify(state.revision);
      const deadline = state.draft.clock?.deadlineAt;
      if (state.draft.status !== 'running' || deadline == null || now() < deadline) {
        schedule(state);
        return;
      }
      // The database checks revision and time again under the league write lock.
      // A concurrent queue edit, pause or pick cannot expire a different turn.
      const { envelope, changed } = await store.command({
        commandId: randomUUID(), expectedRevision: state.revision, command: { type: 'draft.expire' },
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
