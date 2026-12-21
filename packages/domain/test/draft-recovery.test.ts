import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCommand, createFixtureLeague, draftPickCount, getCurrentDraftTeam, getPublicView,
  type Command, type LeagueState,
} from '../src/index.ts';

function send(state: LeagueState, command: Command, now = 1_000, actorId = 'alex') {
  return applyCommand(state, command, { now, actorId });
}
function undo(state: LeagueState) {
  const pick = state.draft.picks.at(-1)!;
  return { type: 'draft.undo' as const, expectedPickIndex: pick.index, expectedPlayerId: pick.playerId, reason: '  Wrong player  ' };
}

test('only the commissioner can undo the exact last paused pick with a public reason', () => {
  const started = send(createFixtureLeague(), { type: 'draft.start' });
  const picked = send(started, { type: 'draft.pick', expectedPickIndex: 0, teamId: 'alex-1', playerId: 'player-1' });
  const command = undo(picked);
  assert.throws(() => send(picked, command), { code: 'DRAFT_NOT_PAUSED' });
  assert.throws(() => send(send(started, { type: 'draft.pause' }), command), { code: 'TURN_CHANGED' });
  const paused = send(picked, { type: 'draft.pause' });
  assert.throws(() => send(paused, command, 2_000, 'jordan'), { code: 'FORBIDDEN' });
  for (const reason of ['', ' ', 'x'.repeat(161), '\0']) {
    assert.throws(() => send(paused, { ...command, reason }), { code: 'REASON_REQUIRED' });
  }
  for (const change of [{ expectedPlayerId: 'player-2' }, { expectedPlayerId: null }, { expectedPickIndex: 1 }]) {
    assert.throws(() => send(paused, { ...command, ...change }), { code: 'TURN_CHANGED' });
  }
  const fixed = send(paused, command, 2_000);
  assert.equal(fixed.revision, paused.revision + 1);
  assert.deepEqual(fixed.audit.slice(0, -1), paused.audit);
  const event = getPublicView(fixed, 'jordan').audit.at(-1)!;
  assert.equal(event.type, 'draft.undo');
  assert.equal(event.at, 2_000);
  assert.equal(event.actorId, 'alex');
  assert.match(event.summary, /Pick 1 undone.*Josh Allen.*Alex.*Wrong player$/);
  assert.equal(fixed.draft.status, 'paused');
  assert.equal(fixed.draft.clock, undefined);
  assert.equal(paused.draft.picks.length, 1);
  assert.throws(() => send(fixed, command), { code: 'TURN_CHANGED' });
  const resumed = send(fixed, { type: 'draft.resume' });
  const replacement = send(resumed, { type: 'draft.pick', teamId: 'alex-1', playerId: 'player-2', expectedPickIndex: 0 });
  assert.throws(() => send(send(replacement, { type: 'draft.pause' }), command), { code: 'TURN_CHANGED' });
  const finished = send(replacement, { type: 'fixture.draftRemaining' });
  assert.equal(finished.draft.queueRemovals, undefined);
  assert.throws(() => send(finished, undo(finished)), { code: 'DRAFT_NOT_PAUSED' });
});

test('undoing an expired turn restores untouched private rankings and a fresh clock only upon resume', () => {
  let state = send(createFixtureLeague(), { type: 'draft.clock', seconds: 60 });
  const queued = ['player-2', 'player-1'];
  for (const actorId of ['alex', 'jordan', 'sam']) {
    state = send(state, { type: 'draft.queue', teamId: actorId + '-1', playerIds: actorId === 'alex' ? queued : queued.slice().reverse() }, 300, actorId);
  }
  const started = send(state, { type: 'draft.start' });
  const expired = send(started, { type: 'draft.expire' }, 61_000);
  assert.equal(expired.draft.picks[0].playerId, 'player-2');
  assert.deepEqual(expired.draft.queues['jordan-1'], ['player-1']);
  assert.deepEqual(started.draft.queues['jordan-1'], queued.slice().reverse());
  for (const viewer of ['alex', 'jordan', 'sam']) {
    const view = getPublicView(expired, viewer);
    assert.ok(!Object.hasOwn(view.draft, 'queueRemovals'));
    assert.ok(Object.keys(view.draft.queues).every(id => id.startsWith(viewer)));
  }
  const paused = send(expired, { type: 'draft.pause' }, 100_000);
  assert.equal(paused.draft.clock?.remainingMs, 21_000);
  const edited = send(paused, { type: 'draft.queue', teamId: 'sam-1', playerIds: [] }, 101_000, 'sam');
  const fixed = send(edited, undo(edited), 110_000);
  assert.deepEqual(fixed.draft.queues['alex-1'], queued);
  assert.deepEqual(fixed.draft.queues['jordan-1'], queued.slice().reverse());
  assert.deepEqual(fixed.draft.queues['sam-1'], []);
  assert.equal(fixed.draft.queueRemovals, undefined);
  assert.deepEqual(fixed.draft.clock, { seconds: 60, remainingMs: 60_000, deadlineAt: null });
  const resumed = send(fixed, { type: 'draft.resume' }, 200_000);
  assert.equal(resumed.draft.clock?.deadlineAt, 260_000);
  assert.equal(send(resumed, { type: 'draft.expire' }, 260_000).draft.picks[0].playerId, 'player-2');
});

for (const mode of ['team', 'manager', 'pool']) {
  test('every starter and reserve turn can be reversed in snake order with ' + mode + ' ownership', () => {
    const seed = createFixtureLeague();
    if (mode === 'pool') seed.rules.draftDestination = 'pool';
    if (mode === 'manager') seed.rules.benchAllocation = 'manager';
    seed.rules.benchSpots = 2;
    seed.draft.order.reverse();
    const ranked = seed.players.map(p => p.id).reverse();
    const queued = send(seed, { type: 'draft.queue', teamId: 'alex-3', playerIds: ranked });
    const started = send(queued, { type: 'draft.start' });
    let state = started;
    const prior = [];
    while (state.draft.picks.length < draftPickCount(state) - 1) {
      prior.push({ teams: state.teams, managers: state.managers, queues: state.draft.queues });
      state = send(state, { type: 'draft.autopick' });
    }
    const finished = send(state, { type: 'draft.autopick' });
    assert.ok(!Object.hasOwn(finished.draft, 'queueRemovals'));
    state = send(state, { type: 'draft.pause' });
    while (state.draft.picks.length) {
      const last = state.draft.picks.at(-1)!;
      state = send(state, undo(state));
      assert.equal(getCurrentDraftTeam(state)?.id, last.teamId);
      assert.equal(state.draft.picks.length, last.index);
      assert.deepEqual({ teams: state.teams, managers: state.managers, queues: state.draft.queues }, prior.pop());
    }
    assert.deepEqual(send(state, { type: 'draft.resume' }).draft, started.draft);
  });
}

test('resetting a running or paused draft clears every pick and private queue and refills the timer only on restart', () => {
  const reset = { type: 'draft.reset' } as const;
  const seed = createFixtureLeague({ now: 0 });
  seed.rules.draftStyle = 'linear';
  seed.rules.draftAt = 8_000;
  seed.draft.order.reverse();
  const lobby = send(seed, { type: 'draft.clock', seconds: 30 });
  assert.throws(() => send(lobby, reset), { code: 'DRAFT_NOT_STARTED' });
  const queued = send(lobby, { type: 'draft.queue', teamId: 'jordan-1', playerIds: ['player-1', 'player-2'] }, 500, 'jordan');
  const started = send(queued, { type: 'draft.start' });
  const running = send(started, { type: 'draft.expire' }, 31_000);
  assert.ok(running.draft.queueRemovals);
  for (const state of [started, running, send(running, { type: 'draft.pause' }, 45_000)]) {
    assert.throws(() => send(state, reset, 50_000, 'jordan'), { code: 'FORBIDDEN' });
    const restored = send(state, reset, 50_000);
    assert.equal(restored.revision, state.revision + 1);
    assert.equal(restored.audit.at(-1)?.type, reset.type);
    assert.deepEqual(restored.audit.slice(0, -1), state.audit);
    assert.deepEqual(restored.teams, lobby.teams);
    assert.deepEqual(restored.draft, { ...lobby.draft, resetRevision: restored.revision });
    assert.deepEqual(restored.rules, lobby.rules);
    assert.deepEqual(restored.games, createFixtureLeague({ now: 50_000 }).games);
    const reopened = send(restored, { type: 'draft.start' }, 99_000);
    assert.equal(reopened.draft.clock?.deadlineAt, 129_000);
    assert.equal(getCurrentDraftTeam(reopened)!.id, seed.draft.order[0]);
    assert.equal(reopened.draft.resetRevision, restored.revision);
  }
});
