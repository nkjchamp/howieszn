import assert from 'node:assert/strict';
import test from 'node:test';
import { readPickTimer } from './pickTimer.ts';

test('native pick time follows the server offset and rounds up until the exact deadline', () => {
  const draft = { status: 'running', clock: { seconds: 90, deadlineAt: 100_000, remainingMs: null } } as const;
  assert.deepEqual(readPickTimer(draft, 9_000, 1_000), { seconds: 90, display: '1:30', nextTickMs: 1000 });
  assert.deepEqual(readPickTimer(draft, 100_999, -1_000), { seconds: 1, display: '0:01', nextTickMs: 1 });
  assert.deepEqual(readPickTimer(draft, 99_000, 1_000), { seconds: 0, display: '0:00', nextTickMs: null });
  assert.equal(readPickTimer(draft, 150_000, 1_000)?.seconds, 0);
});

test('a slow pick shows the full hour before counting down in minutes', () => {
  const draft = { status: 'running', clock: { seconds: 3600, deadlineAt: 3_600_000, remainingMs: null } } as const;
  assert.equal(readPickTimer(draft, 0, 0)?.display, '1:00:00');
  assert.equal(readPickTimer(draft, 1000, 0)?.display, '59:59');
});

test('paused pick time stays frozen and untimed drafts, the lobby and completed drafts never tick', () => {
  const clock = { seconds: 60, remainingMs: 12_345, deadlineAt: null } as const;
  const paused = { status: 'paused', clock } as const;
  assert.deepEqual(readPickTimer(paused, 0, 0), { seconds: 13, display: '0:13', nextTickMs: null });
  assert.deepEqual(readPickTimer(paused, 0, 0), readPickTimer(paused, 120_000, -5000));
  assert.equal(readPickTimer({ status: 'running' }, 0, 0), null);
  assert.equal(readPickTimer({ status: 'lobby', clock }, 0, 0), null);
  assert.equal(readPickTimer({ status: 'complete', clock }, 0, 0), null);
});
