import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { on } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { createServer } from '../src/server.ts';
import type { LeagueEnvelope } from '../src/store.ts';

const start = 1_800_000_000_000;
const queue = { type: 'draft.queue', teamId: 'alex-1', playerIds: ['player-3', 'player-4'] };

async function fixture(now: () => number, dbPath = ':memory:') {
  const app = createServer({ dbPath, now, host: '127.0.0.1', port: 0 });
  const { port } = await app.listen();
  const base = `http://127.0.0.1:${port}`;
  const post = (expectedRevision: number, command: unknown) => fetch(base + '/api/commands', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commandId: randomUUID(), expectedRevision, command }),
  });
  async function send(expectedRevision: number, command: unknown) {
    const response = await post(expectedRevision, command);
    assert.equal(response.status, 200);
    return (await response.json() as LeagueEnvelope).state;
  }
  async function reject(expectedRevision: number, command: unknown, code: string, status = 400) {
    const response = await post(expectedRevision, command);
    assert.equal(response.status, status);
    assert.equal((await response.json() as { error: { code: string } }).error.code, code);
  }
  async function read() {
    const response = await fetch(base + '/api/league');
    assert.equal(response.status, 200);
    return (await response.json() as LeagueEnvelope).state;
  }
  return { ...app, reject, send, read, endpoint: `ws://127.0.0.1:${port}/events` };
}

test('HTTP permits only supported clock durations and blocks forced expiry and replay shortcuts', async t => {
  const app = await fixture(() => start);
  t.after(app.close);
  for (const command of [
    { type: 'draft.clock', seconds: 45 }, { type: 'draft.clock', seconds: '60' },
    { type: 'draft.clock', seconds: 30, deadlineAt: start }, { type: 'draft.expire' },
  ]) {
    await app.reject(0, command, 'INVALID_REQUEST');
  }
  const lobby = await app.send(0, { type: 'draft.clock', seconds: 90 });
  assert.deepEqual(lobby.draft.clock, { seconds: 90, deadlineAt: null, remainingMs: null });
  const running = await app.send(1, { type: 'draft.start' });
  assert.equal(running.draft.clock?.deadlineAt, start + 90_000);
  await app.reject(2, { type: 'draft.clock', seconds: 0 }, 'CLOCK_LOCKED');
  await app.reject(2, { type: 'draft.expire' }, 'INVALID_REQUEST');
  await app.reject(2, { type: 'draft.autopick' }, 'CLOCK_ENABLED');
  await app.reject(2, { type: 'fixture.draftRemaining' }, 'CLOCK_ENABLED');
  assert.deepEqual(await app.read(), running);
  await app.send(2, { type: 'draft.pause' });
  await app.send(3, { type: 'draft.clock', seconds: 0 });
  await app.send(4, { type: 'draft.resume' });
  const untimed = await app.send(5, { type: 'draft.autopick' });
  assert.equal(untimed.draft.picks.length, 1);
});

test('a pick received exactly at the deadline cannot beat a pending timer callback', async t => {
  let now = start;
  const app = await fixture(() => now);
  t.after(app.close);
  await app.send(0, { type: 'draft.clock', seconds: 60 });
  await app.send(1, { type: 'draft.start' });
  // The actual timer is still sleeping. The write must check authoritative time itself.
  now += 60_000;
  await app.reject(2, { type: 'draft.pick', expectedPickIndex: 0, teamId: 'alex-1', playerId: 'player-7' }, 'PICK_EXPIRED');
  assert.ok((await app.read()).draft.picks.every(pick => pick.source !== 'manager'));
});

test('one-hour slow picks preserve the remaining time and the next manager gets a full hour', async t => {
  let now = start;
  const app = await fixture(() => now);
  t.after(app.close);
  const lobby = await app.send(0, { type: 'draft.clock', seconds: 3600 });
  assert.equal(lobby.audit.at(-1)?.summary, 'Draft clock set to 1 hour per pick');
  const running = await app.send(1, { type: 'draft.start' });
  assert.equal(running.draft.clock?.deadlineAt, start + 3_600_000);
  now += 1_800_000;
  const paused = await app.send(2, { type: 'draft.pause' });
  assert.equal(paused.draft.clock?.remainingMs, 1_800_000);
  now += 3_600_000;
  const resumed = await app.send(3, { type: 'draft.resume' });
  assert.equal(resumed.draft.clock?.deadlineAt, now + 1_800_000);
  now += 1_799_999;
  const next = await app.send(4, { type: 'draft.pick', teamId: 'alex-1', playerId: 'player-1', expectedPickIndex: 0 });
  assert.equal(next.draft.clock?.deadlineAt, now + 3_600_000);
});

test('resuming preserves the remaining clock and publishes the queued autopick over WebSocket', async t => {
  let now = start;
  const app = await fixture(() => now);
  t.after(app.close);
  await app.send(0, { type: 'draft.clock', seconds: 30 });
  await app.send(1, queue);
  await app.send(2, { type: 'draft.start' });
  now += 29_875;
  const paused = await app.send(3, { type: 'draft.pause' });
  assert.deepEqual(paused.draft.clock, { seconds: 30, deadlineAt: null, remainingMs: 125 });
  now += 120_000;
  const socket = new WebSocket(app.endpoint + '?since=4');
  const messages = on(socket, 'message', { signal: AbortSignal.timeout(4000) });
  async function nextFrame() {
    const message = await messages.next();
    assert.ok(!message.done);
    return JSON.parse(String(message.value[0]));
  }
  try {
    const snapshot = await nextFrame();
    assert.equal(snapshot.type, 'snapshot');
    assert.deepEqual(snapshot.state.draft, paused.draft);
    const resumed = await app.send(4, { type: 'draft.resume' });
    assert.equal(resumed.draft.clock?.deadlineAt, now + 125);
    now += 125;
    // Both notifications must arrive without an HTTP request driving expiry.
    for (const revision of [5, 6]) {
      const frame = await nextFrame();
      assert.equal(frame.type, 'changed');
      assert.equal(frame.revision, revision);
    }
    const state = await app.read();
    assert.equal(state.draft.picks.length, 1);
    assert.equal(state.draft.picks[0].source, 'autopick');
    assert.equal(state.draft.picks[0].playerId, 'player-3');
    assert.deepEqual(state.draft.queues['alex-1'], ['player-4']);
    assert.equal(state.draft.clock?.deadlineAt, now + 30_000);
    assert.equal(state.audit.at(-1)?.actorId, 'system');
    await app.reject(5, { type: 'draft.pick', expectedPickIndex: 0, teamId: 'alex-1', playerId: 'player-7' }, 'REVISION_CONFLICT', 409);
    assert.equal((await app.read()).draft.picks.length, 1);
  } finally { await messages.return?.(); socket.terminate(); }
});

test('restart resolves an overdue turn once, giving the next team a full clock despite extended downtime', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-clock-'));
  const path = join(dir, 'league.sqlite');
  let now = start;
  const open = () => fixture(() => now, path);
  let app = await open();
  try {
    await app.send(0, { type: 'draft.clock', seconds: 120 });
    await app.send(1, queue);
    await app.send(2, { type: 'draft.start' });
    await app.close();
    now += 600_000;
    app = await open();
    // Observe the store directly so a lazy HTTP read cannot satisfy the test.
    for (let i = 0; i < 200 && app.store.load().revision === 3; i++) await delay(10);
    const recovered = await app.read();
    assert.equal(recovered.revision, 4);
    assert.equal(recovered.draft.picks.length, 1);
    assert.equal(recovered.draft.picks[0].playerId, 'player-3');
    assert.equal(recovered.draft.clock?.deadlineAt, now + 120_000);
    await app.close();
    app = await open();
    assert.deepEqual(await app.read(), recovered);
    assert.equal(app.store.events(3).events.length, 1);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
