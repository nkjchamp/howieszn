import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, createFixtureLeague, DomainError } from '../src/index.ts';
import type { Command, LeagueState } from '../src/index.ts';

const expire = { type: 'draft.expire' } as const;
const pick = { type: 'draft.pick', teamId: 'alex-1', expectedPickIndex: 0, playerId: 'player-1' } as const;
const queue: Command = { type: 'draft.queue', teamId: 'alex-1', playerIds: ['player-3', 'player-4'] };

function run(state: LeagueState, command: Command, now: number, actorId = 'alex') {
  return applyCommand(state, command, { now, actorId });
}

function reject(state: LeagueState, command: Command, now: number, code: string, actorId = 'alex') {
  assert.throws(() => run(state, command, now, actorId), error => error instanceof DomainError && error.code === code);
}

function running() {
  const lobby = run(createFixtureLeague({ now: 0 }), { type: 'draft.clock', seconds: 30 }, 0);
  return run(lobby, { type: 'draft.start' }, 100);
}

test('untimed drafts stay untimed by default and only commissioners can configure supported clocks', () => {
  const lobby = createFixtureLeague({ now: 0 });
  assert.equal(lobby.draft.clock, undefined);
  assert.equal(run(lobby, { type: 'draft.clock', seconds: 0 }, 0), lobby);
  reject(lobby, { type: 'draft.clock', seconds: 30 }, 0, 'FORBIDDEN', 'jordan');
  // @ts-expect-error Unsupported durations must also be rejected at runtime.
  reject(lobby, { type: 'draft.clock', seconds: 45 }, 0, 'INVALID_CLOCK');
  for (const seconds of [30, 60, 90, 120, 3600] as const) {
    const timed = run(lobby, { type: 'draft.clock', seconds }, 0);
    assert.deepEqual(timed.draft.clock, { seconds, deadlineAt: null, remainingMs: null });
    reject(timed, expire, 100_000, 'DRAFT_NOT_RUNNING');
    const started = run(timed, { type: 'draft.start' }, 500);
    assert.deepEqual(started.draft.clock, { seconds, deadlineAt: 500 + seconds * 1000, remainingMs: null });
    reject(started, { type: 'draft.clock', seconds: 0 }, 501, 'CLOCK_LOCKED');
    reject(started, { type: 'draft.autopick' }, 501, 'CLOCK_ENABLED');
    reject(started, { type: 'fixture.draftRemaining' }, 501, 'CLOCK_ENABLED');
  }
  const untimed = run(lobby, { type: 'draft.start' }, 500);
  reject(untimed, expire, 500_000, 'CLOCK_DISABLED');
  assert.equal(run(untimed, pick, 500_000).draft.clock, undefined);
});

test('a last-millisecond manager pick starts a new full turn, invalidating the old timeout', () => {
  const state = running();
  reject(state, pick, 30_099, 'FORBIDDEN', 'jordan');
  const next = run(state, pick, 30_099);
  assert.equal(next.draft.clock?.deadlineAt, 60_099);
  assert.equal(next.audit.at(-1)?.actorId, 'alex');
  reject(next, expire, 30_100, 'PICK_NOT_EXPIRED');
  const second = run(next, { ...pick, expectedPickIndex: 1, teamId: 'jordan-1', playerId: 'player-2' }, 30_150, 'jordan');
  assert.equal(second.draft.clock?.deadlineAt, 60_150);
  assert.equal(second.audit.at(-1)?.actorId, 'jordan');
});

test('at and after the deadline only system expiry can resolve the pick, using the last accepted queue', () => {
  const state = run(running(), queue, 30_099);
  assert.equal(state.draft.clock?.deadlineAt, 30_100);
  reject(state, expire, 30_099, 'PICK_NOT_EXPIRED');
  for (const now of [30_100, 300_100]) {
    reject(state, pick, now, 'PICK_EXPIRED');
    reject(state, { ...queue, playerIds: [] }, now, 'PICK_EXPIRED');
    reject(state, { ...queue, teamId: 'jordan-1' }, now, 'PICK_EXPIRED', 'jordan');
    reject(state, { type: 'draft.pause' }, now, 'PICK_EXPIRED');
    reject(state, expire, now, 'FORBIDDEN', 'jordan');
    const next = run(state, expire, now);
    assert.equal(next.draft.picks.length, 1);
    assert.equal(next.draft.picks[0].source, 'autopick');
    assert.equal(next.draft.picks[0].playerId, 'player-3');
    assert.deepEqual(next.draft.queues['alex-1'], ['player-4']);
    assert.equal(next.draft.clock?.deadlineAt, now + 30_000);
    assert.equal(next.audit.at(-1)?.actorId, 'system');
    assert.equal(next.audit.at(-1)?.type, 'draft.expire');
    assert.equal(next.audit.at(-1)?.at, now);
    reject(next, expire, now, 'PICK_NOT_EXPIRED');
  }
});

test('pause freezes the exact time remaining across queue edits and reapplying the same duration', () => {
  const state = running();
  reject(state, { type: 'draft.pause' }, 1_000, 'FORBIDDEN', 'jordan');
  const paused = run(state, { type: 'draft.pause' }, 30_099);
  assert.deepEqual(paused.draft.clock, { seconds: 30, deadlineAt: null, remainingMs: 1 });
  reject(paused, expire, 50_000, 'DRAFT_NOT_RUNNING');
  reject(paused, { type: 'draft.resume' }, 50_000, 'FORBIDDEN', 'jordan');
  const edited = run(paused, queue, 60_000);
  assert.equal(run(edited, { type: 'draft.clock', seconds: 30 }, 80_000), edited);
  const resumed = run(edited, { type: 'draft.resume' }, 100_000);
  assert.deepEqual(resumed.draft.clock, { seconds: 30, deadlineAt: 100_001, remainingMs: null });
  const next = run(resumed, expire, 100_001);
  assert.equal(next.draft.picks[0].playerId, 'player-3');
  assert.equal(next.draft.clock?.deadlineAt, 130_001);
});

test('changing the paused clock resets only the duration and disabling it restores replay controls', () => {
  const paused = run(running(), { type: 'draft.pause' }, 10_100);
  reject(paused, { type: 'draft.clock', seconds: 60 }, 10_200, 'FORBIDDEN', 'jordan');
  const changed = run(paused, { type: 'draft.clock', seconds: 60 }, 10_200);
  assert.deepEqual(changed.draft.clock, { seconds: 60, deadlineAt: null, remainingMs: 60_000 });
  assert.equal(run(changed, { type: 'draft.resume' }, 15_000).draft.clock?.deadlineAt, 75_000);
  const disabled = run(changed, { type: 'draft.clock', seconds: 0 }, 15_000);
  assert.ok(!Object.hasOwn(disabled.draft, 'clock'));
  const resumed = run(disabled, { type: 'draft.resume' }, 20_000);
  const next = run(resumed, { type: 'draft.autopick' }, 20_001);
  assert.equal(next.draft.clock, undefined);
  assert.equal(next.draft.picks.length, 1);
  const reenabled = run(run(next, { type: 'draft.pause' }, 25_000), { type: 'draft.clock', seconds: 90 }, 25_500);
  assert.deepEqual(reenabled.draft.picks, next.draft.picks);
  assert.equal(reenabled.draft.clock?.remainingMs, 90_000);
});

test('expiry skips ineligible queued players on consecutive snake turns and clears the clock on completion', () => {
  let state = running();
  const teamId = state.draft.order[15];
  const [first, second] = state.players.filter(p => p.position === 'K');
  const tightEnd = state.players.filter(p => p.position === 'TE').at(-1)!;
  state = run(state, { type: 'draft.queue', teamId, playerIds: [first.id, second.id, tightEnd.id] }, 200, 'casey');
  for (let i = 0; i < 96; i++) state = run(state, expire, state.draft.clock!.deadlineAt!);
  assert.equal(state.draft.picks[0].playerId, 'player-1');
  assert.deepEqual(state.draft.picks.slice(15, 17).map(p => p.playerId), [first.id, tightEnd.id]);
  assert.equal(new Set(state.draft.picks.map(p => p.playerId)).size, 96);
  assert.equal(state.phase, 'active');
  assert.equal(state.draft.status, 'complete');
  assert.equal(state.draft.clock, undefined);
  reject(state, expire, 3_000_000, 'DRAFT_NOT_RUNNING');
  reject(state, { type: 'draft.clock', seconds: 90 }, 3_000_000, 'CLOCK_LOCKED');
});
