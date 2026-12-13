import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LeagueStore } from '../src/store.ts';

test('SQLite: atomic setup respects unexpired manager access, saves all changes once and survives restart', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-setup-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let now = 100;
  const open = () => new LeagueStore(join(dir, 'fixture.sqlite'), { now: () => now });
  const store = open();
  const before = store.load();
  const command = {
    type: 'league.configure', name: 'January League', managerCount: 8, seconds: 60,
    rules: { ...before.rules, correctionWindowHours: 33 },
  } as const;
  const request = { commandId: 'setup', expectedRevision: 0, command };
  try {
    store.createCommissionerSession('admin', 500);
    store.issueInvite('jordan', 'invite', 150);
    const save = () => store.command(request, 'alex', 'admin');
    assert.throws(save, { code: 'MANAGER_ACCESS_ACTIVE', status: 409 });
    store.redeemInvite('invite', 'manager', 200);
    assert.throws(save, { code: 'MANAGER_ACCESS_ACTIVE', status: 409 });
    assert.equal(store.resolveSession('manager'), 'jordan');
    assert.deepEqual(store.load(), before);
    assert.deepEqual(store.events(0).events, []);
    store.issueInvite('casey', 'unused', 200);
    now = 200;
    assert.equal(save().envelope.committedRevision, 1);
  } finally { store.close(); }
  const restored = open();
  try {
    const state = restored.load();
    assert.equal(state.name, command.name);
    assert.equal(state.managers.length, 8);
    assert.equal(state.draft.clock?.seconds, 60);
    assert.deepEqual(state.rules, command.rules);
    assert.equal(restored.accessList().length, 7);
    assert.equal(restored.resolveSession('manager'), null);
    assert.throws(() => restored.redeemInvite('unused', 'session', 400), { code: 'INVALID_INVITE' });
    restored.issueInvite('morgan', 'new', 400);
    assert.equal(restored.command(request, 'alex', 'admin').envelope.duplicate, true);
    assert.deepEqual(restored.events(0).events.map(event => ({ ...event })), [
      { revision: 1, type: 'league.configure', at: 200, summary: 'League setup saved.' },
    ]);
  } finally { restored.close(); }
});

test('SQLite: invitations and sessions expire, rotate and revoke independently of league history', () => {
  let now = 1_800_000_000_000;
  const store = new LeagueStore(':memory:', { now: () => now });
  try {
    const initial = store.load();
    const empty = store.accessList();
    assert.deepEqual(empty.map(row => row.managerId), ['jordan', 'sam', 'casey']);
    for (const id of ['alex', 'missing']) {
      assert.throws(() => store.issueInvite(id, 'invite', now + 10), { code: 'INVALID_MANAGER' });
      assert.throws(() => store.revokeAccess(id), { code: 'INVALID_MANAGER' });
    }
    store.issueInvite('jordan', 'invite-a', now + 10);
    store.issueInvite('jordan', 'invite-b', now + 10);
    assert.throws(() => store.redeemInvite('invite-a', 'unused', now + 20), { code: 'INVALID_INVITE' });
    assert.equal(store.redeemInvite('invite-b', 'first', now + 20), 'jordan');
    store.issueInvite('jordan', 'invite-c', now + 10);
    assert.equal(store.resolveSession('first'), 'jordan');
    assert.deepEqual(store.accessList()[0], { managerId: 'jordan', inviteExpiresAt: now + 10, sessionExpiresAt: now + 20 });
    now += 10;
    assert.throws(() => store.redeemInvite('invite-c', 'unused', now + 20), { code: 'INVALID_INVITE' });
    assert.equal(store.resolveSession('first'), 'jordan');
    assert.equal(store.accessList()[0].inviteExpiresAt, null);
    store.issueInvite('jordan', 'invite-d', now + 10);
    store.redeemInvite('invite-d', 'second', now + 20);
    assert.equal(store.resolveSession('first'), null);
    assert.equal(store.resolveSession('second'), 'jordan');
    now += 20;
    assert.equal(store.resolveSession('second'), null);
    assert.deepEqual(store.accessList(), empty);
    store.issueInvite('jordan', 'invite-e', now + 10);
    store.redeemInvite('invite-e', 'third', now + 20);
    store.issueInvite('jordan', 'invite-f', now + 10);
    store.revokeAccess('jordan');
    assert.equal(store.resolveSession('third'), null);
    assert.throws(() => store.redeemInvite('invite-f', 'unused', now + 20), { code: 'INVALID_INVITE' });
    assert.deepEqual(store.accessList(), empty);
    assert.deepEqual(store.load(), initial);
    assert.deepEqual(store.events(0).events, []);
  } finally { store.close(); }
});

test('SQLite: sign-out preserves a pending invite and cannot end a replacement session', () => {
  const store = new LeagueStore(':memory:', { now: () => 100 });
  try {
    store.issueInvite('jordan', 'invite-a', 200);
    store.redeemInvite('invite-a', 'session-a', 300);
    store.issueInvite('jordan', 'invite-b', 200);
    assert.equal(store.endSession('session-a'), true);
    assert.equal(store.resolveSession('session-a'), null);
    assert.deepEqual(store.accessList()[0], { managerId: 'jordan', inviteExpiresAt: 200, sessionExpiresAt: null });
    assert.equal(store.redeemInvite('invite-b', 'session-b', 300), 'jordan');
    assert.equal(store.endSession('session-a'), false);
    assert.equal(store.resolveSession('session-b'), 'jordan');
  } finally { store.close(); }
});

test('SQLite: upgrades and restarts retain scoped receipts, single-use invites and private queues across connections', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-access-'));
  const now = 1_800_000_000_000;
  const open = () => new LeagueStore(join(dir, 'fixture.sqlite'), { now: () => now });
  const alex = { commandId: 'queue', expectedRevision: 0, command: { type: 'draft.queue' as const, teamId: 'alex-1', playerIds: ['player-1'] } };
  const jordan = { commandId: 'queue', expectedRevision: 1, command: { type: 'draft.queue' as const, teamId: 'jordan-1', playerIds: ['player-2'] } };
  try {
    const legacy = open();
    try {
      legacy.command(alex);
      legacy.db.exec('DROP TABLE manager_access; PRAGMA user_version = 2;');
    } finally { legacy.close(); }
    const issuer = open();
    try {
      assert.equal(issuer.command(alex).envelope.duplicate, true);
      issuer.issueInvite('jordan', 'invite', now + 10);
      const other = open();
      try {
        assert.equal(other.redeemInvite('invite', 'session', now + 20), 'jordan');
        assert.throws(() => issuer.redeemInvite('invite', 'unused', now + 30), { code: 'INVALID_INVITE' });
        assert.throws(() => issuer.command(jordan, 'jordan'), { code: 'INVALID_SESSION' });
        assert.throws(() => issuer.command(jordan, 'sam', 'session'), { code: 'INVALID_SESSION' });
        const accepted = issuer.command(jordan, 'jordan', 'session');
        assert.equal(accepted.envelope.viewerId, 'jordan');
        assert.equal(accepted.envelope.state.audit.at(-1)?.actorId, 'jordan');
        assert.equal(accepted.envelope.state.draft.queues['alex-1'], undefined);
        assert.equal(other.envelope().state.draft.queues['jordan-1'], undefined);
        // Even a commissioner ID that looks like a manager key remains independent.
        other.command({ ...alex, expectedRevision: 2, commandId: JSON.stringify(['jordan', 'queue']).padStart(160, '#') });
      } finally { other.close(); }
    } finally { issuer.close(); }
    const restored = open();
    try {
      assert.equal(restored.resolveSession('session'), 'jordan');
      const retry = restored.command(jordan, 'jordan', 'session');
      assert.equal(retry.envelope.duplicate, true);
      assert.equal(retry.envelope.committedRevision, 2);
      assert.equal(retry.envelope.state.revision, 3);
      assert.deepEqual(retry.envelope.state.draft.queues['jordan-1'], ['player-2']);
      assert.equal(retry.envelope.state.draft.queues['alex-1'], undefined);
      assert.equal(restored.command(alex).envelope.state.draft.queues['jordan-1'], undefined);
      assert.throws(() => restored.command({ ...jordan, command: alex.command }, 'jordan', 'session'), { code: 'IDEMPOTENCY_CONFLICT' });
      restored.revokeAccess('jordan');
      assert.throws(() => restored.command(jordan, 'jordan', 'session'), { code: 'INVALID_SESSION' });
      assert.equal(restored.events(0).events.length, 3);
    } finally { restored.close(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
