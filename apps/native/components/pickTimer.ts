import type { Draft } from '@howieszn/domain';

// A display estimate only. Each tick starts from the server deadline, including
// the first tick after this device wakes up or changes its clock offset.
export function readPickTimer(draft: Pick<Draft, 'clock' | 'status'>, localNow: number, serverOffsetMs: number) {
  const { clock, status } = draft;
  if (!clock || (status !== 'running' && status !== 'paused')) return null;
  const ms = status === 'paused' ? clock.remainingMs
    : clock.deadlineAt === null ? null : clock.deadlineAt - (localNow + serverOffsetMs);
  if (ms === null || !Number.isFinite(ms)) return null;
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const display = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const nextTickMs = status === 'running' && ms > 0 ? ms % 1000 || 1000 : null;
  return { seconds, display, nextTickMs };
}
