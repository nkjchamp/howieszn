import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { createFixtureLeague } from '@howieszn/domain';
import type { LeagueState } from '@howieszn/domain';
import { PostgresLeagueStore } from '../src/postgres-store.ts';
import type { PostgresStoreOptions } from '../src/postgres-store.ts';
import { RequestError } from '../src/validation.ts';

// These are real PostgreSQL tests, never an in-memory SQL substitute. The caller
// owns TEST_DATABASE_URL; each test owns only a randomized disposable schema.
const databaseUrl = process.env.TEST_DATABASE_URL;
const pgOptions = { skip: !databaseUrl ? 'Set TEST_DATABASE_URL to run real PostgreSQL integration tests.' : false };
const NOW = 1_800_000_000_000;

async function fixture(seed?: LeagueState) {
  assert.ok(databaseUrl);
  const schema = `howieszn_test_${randomUUID().replaceAll('-', '')}`;
  const quoted = `"${schema}"`;
  const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
  const stores = new Set<PostgresLeagueStore>();
  const open = async (options: PostgresStoreOptions = {}) => {
    const store = await PostgresLeagueStore.open(databaseUrl, { now: () => NOW, ...options, schema });
    stores.add(store);
    return store;
  };
  const close = async (store: PostgresLeagueStore) => { if (stores.delete(store)) await store.close(); };
  try {
    const store = await open({ seed });
    return {
      store, schema, quoted, admin, open, close,
      async counts() {
        const result = await admin.query<{ receipts: string; events: string }>(`SELECT
          (SELECT COUNT(*) FROM ${quoted}.command_receipts) AS receipts,
          (SELECT COUNT(*) FROM ${quoted}.events) AS events`);
        return { receipts: Number(result.rows[0].receipts), events: Number(result.rows[0].events) };
      },
      async cleanup() {
        try { await Promise.all([...stores].map(close)); }
        finally {
          try { await admin.query(`DROP SCHEMA IF EXISTS ${quoted} CASCADE`); }
          finally { await admin.end(); }
        }
      },
    };
  } catch (error) {
    try { await admin.query(`DROP SCHEMA IF EXISTS ${quoted} CASCADE`); }
    finally { await admin.end(); }
    throw error;
  }
}

function isCode(code: string) { return (error: unknown) => error instanceof RequestError && error.code === code; }

test('PostgreSQL: manager access serializes with changing the manager count across independent writers', pgOptions, async () => {
  const f = await fixture();
  try {
    const other = await f.open();
    const before = await f.store.load();
    const command = {
      type: 'league.configure', name: 'Postseason', managerCount: 2, rules: before.rules, seconds: 90,
    } as const;
    const request = { commandId: 'configure', expectedRevision: 0, command };
    await other.issueInvite('casey', 'pending', NOW + 100);
    await assert.rejects(f.store.command(request), isCode('MANAGER_ACCESS_ACTIVE'));
    await Promise.all([
      other.redeemInvite('pending', 'session', NOW + 200),
      assert.rejects(f.store.command(request), isCode('MANAGER_ACCESS_ACTIVE')),
    ]);
    await assert.rejects(f.store.command(request), isCode('MANAGER_ACCESS_ACTIVE'));
    assert.equal(await other.resolveSession('session'), 'casey');
    assert.deepEqual(await f.store.load(), before);
    assert.deepEqual(await f.counts(), { receipts: 0, events: 0 });
    await f.store.command({ ...request, commandId: 'keep-seats', command: { ...command, managerCount: 4 } });
    await other.revokeAccess('casey');

    const resize = { ...request, expectedRevision: 1 };
    const [setup, invite] = await Promise.allSettled([
      f.store.command(resize),
      other.issueInvite('casey', 'contender', NOW + 100),
    ]);
    if (setup.status === 'rejected') {
      assert.ok(isCode('MANAGER_ACCESS_ACTIVE')(setup.reason));
      assert.equal(invite.status, 'fulfilled');
      await other.revokeAccess('casey');
      await f.store.command(resize);
    } else {
      assert.equal(invite.status, 'rejected');
      assert.ok(isCode('INVALID_MANAGER')(invite.reason));
    }
    await assert.rejects(other.redeemInvite('contender', 'unused', NOW + 200), isCode('INVALID_INVITE'));
    const restored = await f.open();
    const state = await restored.load();
    assert.equal(state.managers.length, 2);
    assert.equal(state.name, 'Postseason');
    assert.equal(state.draft.clock?.seconds, 90);
    assert.equal((await restored.command(resize)).envelope.duplicate, true);
    assert.deepEqual(await f.counts(), { receipts: 2, events: 2 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: a custom order survives resizing, restart and retries and drives the first timed pick', pgOptions, async () => {
  const f = await fixture();
  try {
    const target = createFixtureLeague({ managerCount: 8, now: NOW });
    const draftOrder = target.draft.order.toReversed();
    const request = {
      commandId: 'new-order', expectedRevision: 0,
      command: { type: 'league.configure', name: target.name, managerCount: 8, rules: target.rules, seconds: 30, draftOrder },
    } as const;
    const saved = await f.store.command(request);
    assert.equal(saved.changed, true);
    await f.close(f.store);
    const restored = await f.open();
    const state = await restored.load();
    assert.deepEqual(state.draft.order, draftOrder);
    assert.deepEqual(state.teams, target.teams);
    assert.equal((await restored.command(request)).envelope.duplicate, true);
    await assert.rejects(restored.command({
      ...request, command: { ...request.command, draftOrder: target.draft.order },
    }), isCode('IDEMPOTENCY_CONFLICT'));
    await restored.command({ commandId: 'start', expectedRevision: 1, command: { type: 'draft.start' } });
    const clock = await f.open({ now: () => NOW + 30_000 });
    await clock.command({ commandId: 'expire', expectedRevision: 2, command: { type: 'draft.expire' } });
    const { draft } = await restored.load();
    assert.equal(draft.picks[0].teamId, draftOrder[0]);
    assert.equal(draft.picks[0].source, 'autopick');
    assert.deepEqual(await f.counts(), { receipts: 3, events: 3 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: concurrent undo requests restore the correct private ranking once across restarts', pgOptions, async () => {
  const f = await fixture();
  try {
    const rules = { ...(await f.store.load()).rules, draftAt: NOW + 100_000 };
    await f.store.command({ commandId: 'schedule', expectedRevision: 0, command: { type: 'rules.update', rules } });
    await f.store.command({ commandId: 'queue', expectedRevision: 1,
      command: { type: 'draft.queue', teamId: 'alex-1', playerIds: ['player-3', 'player-2'] } });
    await f.store.command({ commandId: 'start', expectedRevision: 2, command: { type: 'draft.start' } });
    await f.store.command({ commandId: 'auto', expectedRevision: 3, command: { type: 'draft.autopick' } });
    await f.store.command({ commandId: 'pause', expectedRevision: 4, command: { type: 'draft.pause' } });
    await f.close(f.store);
    const connections = [await f.open(), await f.open()];
    const before = (await connections[0].envelope()).state;
    assert.equal(before.rules.draftAt, rules.draftAt);
    assert.deepEqual(before.draft.queues['alex-1'], ['player-2']);
    assert.ok(!Object.hasOwn(before.draft, 'queueRemovals'));
    const attempts = connections.map((_, i) => ({
      commandId: 'undo-' + i, expectedRevision: 5,
      command: { type: 'draft.undo', expectedPickIndex: 0, expectedPlayerId: 'player-3', reason: 'Misclick' },
    } as const));
    const results = await Promise.allSettled(connections.map((store, i) => store.command(attempts[i])));
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    const rejected = results.find(result => result.status === 'rejected');
    assert.ok(isCode('REVISION_CONFLICT')(rejected?.reason));
    const accepted = attempts[results.findIndex(result => result.status === 'fulfilled')];
    const retry = await connections[0].command(accepted, 'alex', undefined, () => assert.fail('Replayed undo at kickoff'));
    assert.equal(retry.envelope.duplicate, true);
    assert.deepEqual(retry.envelope.state.draft.queues['alex-1'], ['player-3', 'player-2']);
    assert.equal(retry.envelope.state.draft.picks.length, 0);
    assert.deepEqual((await connections[1].events(5)).events.map(event => event.summary), ['Latest draft pick undone.']);
    assert.deepEqual(await f.counts(), { events: 6, receipts: 6 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: concurrent independent stores commit only one command for a revision', pgOptions, async () => {
  const f = await fixture();
  try {
    const second = await f.open();
    const before = await f.store.load();
    const outcomes = await Promise.allSettled([
      f.store.command({ commandId: 'contender-a', expectedRevision: before.revision, command: { type: 'league.rename', name: 'Contender A' } }),
      second.command({ commandId: 'contender-b', expectedRevision: before.revision, command: { type: 'league.rename', name: 'Contender B' } }),
    ]);
    const accepted = outcomes.filter(result => result.status === 'fulfilled');
    const rejected = outcomes.filter(result => result.status === 'rejected');
    assert.equal(accepted.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(isCode('REVISION_CONFLICT')(rejected[0].reason));
    const current = await second.load();
    assert.equal(current.revision, before.revision + 1);
    assert.equal(current.name, accepted[0].value.envelope.state.name);
    assert.deepEqual(await f.counts(), { receipts: 1, events: 1 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: a late manager pick and two expiry workers resolve just one turn', pgOptions, async () => {
  const f = await fixture();
  try {
    await f.store.command({ commandId: 'clock', expectedRevision: 0, command: { type: 'draft.clock', seconds: 30 } });
    await f.store.command({ commandId: 'start', expectedRevision: 1, command: { type: 'draft.start' } });
    await f.close(f.store);
    const deadline = NOW + 30_000;
    const [first, second] = await Promise.all([f.open({ now: () => deadline }), f.open({ now: () => deadline })]);
    const expiry = { expectedRevision: 2, command: { type: 'draft.expire' as const } };
    const [late, ...workers] = await Promise.allSettled([
      first.command({ commandId: 'late', expectedRevision: 2, command: {
        type: 'draft.pick', teamId: 'alex-1', playerId: 'player-3', expectedPickIndex: 0,
      } }),
      second.command({ ...expiry, commandId: 'worker-1' }),
      first.command({ ...expiry, commandId: 'worker-2' }),
    ]);
    assert.equal(late.status, 'rejected');
    assert.ok(['PICK_EXPIRED', 'REVISION_CONFLICT'].includes(late.reason.code));
    assert.equal(workers.filter(result => result.status === 'fulfilled').length, 1);
    assert.ok(workers.some(result => result.status === 'rejected' && isCode('REVISION_CONFLICT')(result.reason)));
    const state = await first.load();
    assert.equal(state.draft.picks.length, 1);
    assert.equal(state.draft.picks[0].source, 'autopick');
    assert.equal(state.draft.clock?.deadlineAt, deadline + 30_000);
    assert.equal(state.audit.at(-1)?.actorId, 'system');
    assert.deepEqual(await f.counts(), { receipts: 3, events: 3 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: concurrent duplicate deliveries share one durable receipt before revision checks', pgOptions, async () => {
  const f = await fixture();
  try {
    const second = await f.open();
    const initial = await f.store.load();
    const request = { commandId: 'same-delivery', expectedRevision: initial.revision, command: { type: 'league.rename' as const, name: 'Accepted once' } };
    const outcomes = await Promise.all([f.store.command(request), second.command(request)]);
    assert.deepEqual(outcomes.map(result => result.envelope.duplicate).sort(), [false, true]);
    assert.deepEqual(outcomes.map(result => result.envelope.committedRevision), [1, 1]);
    assert.deepEqual(await f.counts(), { receipts: 1, events: 1 });
    await second.command({ commandId: 'later', expectedRevision: 1, command: { type: 'league.rename', name: 'Latest state' } });
    const duplicate = await f.store.command({ ...request, command: { name: 'Accepted once', type: 'league.rename' } });
    assert.equal(duplicate.envelope.duplicate, true);
    assert.equal(duplicate.envelope.committedRevision, 1);
    assert.equal(duplicate.envelope.state.revision, 2);
    assert.equal(duplicate.envelope.state.name, 'Latest state');
    await assert.rejects(second.command({ ...request, command: { type: 'league.rename', name: 'Different payload' } }), isCode('IDEMPOTENCY_CONFLICT'));
    assert.deepEqual(await f.counts(), { receipts: 2, events: 2 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: accepted no-op facts retain receipts without events or revision changes', pgOptions, async () => {
  const f = await fixture();
  try {
    const state = await f.store.load();
    const command = { type: 'feed.game' as const, game: state.games[0] };
    for (const commandId of ['delivery-1', 'delivery-2']) {
      const result = await f.store.command({ commandId, expectedRevision: state.revision, command });
      assert.equal(result.changed, false);
      assert.equal(result.envelope.duplicate, false);
      assert.equal(result.envelope.committedRevision, state.revision);
    }
    const duplicate = await f.store.command({ commandId: 'delivery-1', expectedRevision: state.revision, command });
    assert.equal(duplicate.envelope.duplicate, true);
    assert.deepEqual(await f.counts(), { receipts: 2, events: 0 });
    assert.deepEqual(await f.store.events(0), { events: [], revision: state.revision, truncated: false });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: a late SQL failure rolls back snapshot, event and receipt together', pgOptions, async () => {
  const f = await fixture();
  try {
    const before = await f.store.load();
    await f.admin.query(`CREATE FUNCTION ${f.quoted}.reject_test_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Injected test receipt failure'; END $$`);
    await f.admin.query(`CREATE TRIGGER reject_test_receipt BEFORE INSERT ON ${f.quoted}.command_receipts FOR EACH ROW WHEN (NEW.command_id = 'injected-failure') EXECUTE FUNCTION ${f.quoted}.reject_test_receipt()`);
    const request = { commandId: 'injected-failure', expectedRevision: before.revision, command: { type: 'league.rename' as const, name: 'Must roll back' } };
    await assert.rejects(f.store.command(request), /Injected test receipt failure/);
    assert.deepEqual(await f.store.load(), before);
    assert.deepEqual(await f.counts(), { receipts: 0, events: 0 });
    await f.admin.query(`DROP TRIGGER reject_test_receipt ON ${f.quoted}.command_receipts`);
    const retried = await f.store.command(request);
    assert.equal(retried.envelope.duplicate, false);
    assert.equal(retried.envelope.state.name, 'Must roll back');
    assert.deepEqual(await f.counts(), { receipts: 1, events: 1 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: domain rejection has no receipt and values cannot alter SQL structure', pgOptions, async () => {
  const f = await fixture();
  try {
    const before = await f.store.load();
    await assert.rejects(f.store.command({ commandId: 'rejected-pick', expectedRevision: before.revision, command: { type: 'draft.pick', teamId: before.teams[0].id, playerId: before.players[0].id, expectedPickIndex: 99 } }));
    assert.deepEqual(await f.store.load(), before);
    assert.deepEqual(await f.counts(), { receipts: 0, events: 0 });
    const name = "Friends'); DROP TABLE leagues; --";
    const result = await f.store.command({ commandId: "id'); DROP TABLE command_receipts; --", expectedRevision: before.revision, command: { type: 'league.rename', name } });
    assert.equal(result.envelope.state.name, name);
    assert.deepEqual(await f.counts(), { receipts: 1, events: 1 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: restart preserves history and receipts; public views keep other queues private', pgOptions, async () => {
  const seed = createFixtureLeague({ now: NOW });
  const own = seed.teams.find(team => team.managerId === 'alex')!;
  const other = seed.teams.find(team => team.managerId !== 'alex')!;
  seed.draft.queues[other.id] = [seed.players[3].id];
  const f = await fixture(seed);
  try {
    await f.store.command({ commandId: 'queue', expectedRevision: 0, command: { type: 'draft.queue', teamId: own.id, playerIds: [seed.players[0].id] } });
    await f.store.command({ commandId: 'start', expectedRevision: 1, command: { type: 'draft.start' } });
    const before = await f.store.load();
    const initialPage = await f.store.events(0, 1);
    assert.equal(initialPage.truncated, true);
    assert.equal(initialPage.revision, 2);
    assert.deepEqual(initialPage.events.map(event => event.revision), [1]);
    assert.equal(initialPage.events[0].summary, 'A private team queue was updated.');
    await f.close(f.store);
    const restored = await f.open({ seed: createFixtureLeague({ name: 'Do not overwrite persisted league', now: NOW + 10 }) });
    assert.deepEqual(await restored.load(), before);
    const envelope = await restored.envelope();
    assert.equal(envelope.capabilities.storage, 'postgres');
    assert.deepEqual(envelope.state.draft.queues[own.id], [seed.players[0].id]);
    assert.equal(envelope.state.draft.queues[other.id], undefined);
    assert.deepEqual((await restored.load()).draft.queues[other.id], [seed.players[3].id]);
    assert.ok(Object.keys(envelope.state.draft.queues).every(id => seed.teams.find(team => team.id === id)?.managerId === 'alex'));
    const retry = await restored.command({ commandId: 'queue', expectedRevision: 0, command: { type: 'draft.queue', teamId: own.id, playerIds: [seed.players[0].id] } });
    assert.equal(retry.envelope.duplicate, true);
    assert.equal(retry.envelope.committedRevision, 1);
    assert.equal(retry.envelope.state.revision, 2);
    const nextPage = await restored.events(1, 1);
    assert.equal(nextPage.truncated, false);
    assert.deepEqual(nextPage.events.map(event => event.revision), [2]);
    assert.deepEqual(await f.counts(), { receipts: 2, events: 2 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: concurrent boot seeds once and existing settings are not overwritten', pgOptions, async () => {
  const seed = createFixtureLeague({ now: NOW, name: 'Keep my league' });
  seed.rules.correctionWindowHours = 24;
  const f = await fixture(seed);
  try {
    await f.store.command({ commandId: 'rename', expectedRevision: 0, command: { type: 'league.rename', name: 'Already in use' } });
    const before = await f.store.load();
    const competing = createFixtureLeague({ now: NOW + 1000, name: 'Replacement seed' });
    const stores = await Promise.all([f.open({ seed: competing }), f.open({ seed: competing })]);
    for (const store of stores) assert.deepEqual(await store.load(), before);
    assert.equal((await stores[0].load()).rules.correctionWindowHours, 24);
    assert.deepEqual(await f.counts(), { receipts: 1, events: 1 });
    const migrations = await f.admin.query<{ version: number }>(`SELECT version FROM ${f.quoted}.schema_migrations ORDER BY version`);
    assert.deepEqual(migrations.rows.map(row => row.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  } finally { await f.cleanup(); }
});

test('PostgreSQL: simultaneous first boot initializes an empty namespace without replacing either seed', pgOptions, async () => {
  const f = await fixture();
  try {
    await f.close(f.store);
    await f.admin.query(`DROP SCHEMA ${f.quoted} CASCADE`);
    const firstSeed = createFixtureLeague({ now: NOW, name: 'First proposed seed' });
    const secondSeed = createFixtureLeague({ now: NOW + 1000, name: 'Second proposed seed' });
    const stores = await Promise.all([f.open({ seed: firstSeed }), f.open({ seed: secondSeed })]);
    const first = await stores[0].load();
    const second = await stores[1].load();
    assert.deepEqual(first, second);
    assert.ok(['First proposed seed', 'Second proposed seed'].includes(first.name));
    assert.equal(first.revision, 0);
    assert.deepEqual(await f.counts(), { receipts: 0, events: 0 });
    const migrations = await f.admin.query<{ version: number }>(`SELECT version FROM ${f.quoted}.schema_migrations ORDER BY version`);
    assert.deepEqual(migrations.rows.map(row => row.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  } finally { await f.cleanup(); }
});

test('PostgreSQL: fixture migration adds only missing correction defaults and retains receipts', pgOptions, async () => {
  const f = await fixture();
  try {
    await f.store.command({ commandId: 'before-migration', expectedRevision: 0, command: { type: 'league.rename', name: 'Preserve legacy history' } });
    const before = await f.store.load();
    await f.admin.query(`UPDATE ${f.quoted}.leagues SET state_json = state_json #- '{rules,correctionWindowHours}'`);
    await f.admin.query(`DELETE FROM ${f.quoted}.schema_migrations WHERE version = 2`);
    const migrated = await f.open();
    assert.deepEqual(await migrated.load(), before);
    const duplicate = await migrated.command({ commandId: 'before-migration', expectedRevision: 0, command: { type: 'league.rename', name: 'Preserve legacy history' } });
    assert.equal(duplicate.envelope.duplicate, true);
    assert.deepEqual(await f.counts(), { receipts: 1, events: 1 });
    await f.admin.query(`INSERT INTO ${f.quoted}.schema_migrations (version, applied_at) VALUES (13, $1)`, [NOW]);
    await assert.rejects(f.open(), /newer than this application/);
    assert.deepEqual(await migrated.load(), before);
  } finally { await f.cleanup(); }
});

test('PostgreSQL: only one process can redeem an invite, and replacing or revoking access invalidates the old session', pgOptions, async () => {
  const f = await fixture();
  try {
    const second = await f.open();
    for (const id of ['alex', 'missing']) {
      await assert.rejects(f.store.issueInvite(id, 'invalid', NOW + 100), isCode('INVALID_MANAGER'));
    }
    await f.store.issueInvite('jordan', 'invite-a', NOW + 100);
    const attempts = await Promise.allSettled([
      f.store.redeemInvite('invite-a', 'session-a', NOW + 200),
      second.redeemInvite('invite-a', 'session-b', NOW + 200),
    ]);
    const rejected = attempts.filter(result => result.status === 'rejected');
    assert.equal(rejected.length, 1);
    assert.ok(isCode('INVALID_INVITE')(rejected[0].reason));
    const active = attempts[0].status === 'fulfilled' ? 'session-a' : 'session-b';
    await second.issueInvite('jordan', 'invite-b', NOW + 100);
    assert.equal(await f.store.resolveSession(active), 'jordan');
    assert.deepEqual((await f.store.accessList()).find(row => row.managerId === 'jordan'),
      { managerId: 'jordan', inviteExpiresAt: NOW + 100, sessionExpiresAt: NOW + 200 });
    assert.equal(await f.store.redeemInvite('invite-b', 'session-c', NOW + 200), 'jordan');
    assert.equal(await second.resolveSession(active), null);
    await f.store.issueInvite('jordan', 'invite-c', NOW + 100);
    const expired = await f.open({ now: () => NOW + 200 });
    assert.equal(await expired.resolveSession('session-c'), null);
    await assert.rejects(expired.redeemInvite('invite-c', 'expired', NOW + 300), isCode('INVALID_INVITE'));
    await second.revokeAccess('jordan');
    assert.equal(await f.store.resolveSession('session-c'), null);
    await assert.rejects(f.store.redeemInvite('invite-c', 'revoked', NOW + 300), isCode('INVALID_INVITE'));
    assert.deepEqual(await f.counts(), { receipts: 0, events: 0 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: sign-out preserves outstanding invites and cannot clear a newer session from another process', pgOptions, async () => {
  const f = await fixture();
  try {
    const second = await f.open();
    await f.store.issueInvite('jordan', 'invite-a', NOW + 100);
    await second.redeemInvite('invite-a', 'session-a', NOW + 200);
    await f.store.issueInvite('jordan', 'invite-b', NOW + 100);
    assert.equal(await second.endSession('session-a'), true);
    assert.equal(await f.store.resolveSession('session-a'), null);
    assert.deepEqual((await f.store.accessList())[0], { managerId: 'jordan', inviteExpiresAt: NOW + 100, sessionExpiresAt: null });
    assert.equal(await f.store.redeemInvite('invite-b', 'session-b', NOW + 200), 'jordan');
    assert.equal(await second.endSession('session-a'), false);
    assert.equal(await f.store.resolveSession('session-b'), 'jordan');
  } finally { await f.cleanup(); }
});

test('PostgreSQL: migrating and restarting preserve distinct manager receipts and private views', pgOptions, async () => {
  const f = await fixture();
  try {
    const alex = { commandId: 'queue', expectedRevision: 0, command: { type: 'draft.queue' as const, teamId: 'alex-1', playerIds: ['player-1'] } };
    await f.store.command(alex);
    await f.close(f.store);
    // Recreate the previous schema in this test's isolated namespace.
    await f.admin.query(`DROP TABLE ${f.quoted}.manager_access; DELETE FROM ${f.quoted}.schema_migrations WHERE version IN (3, 5, 6, 7)`);
    const migrated = await f.open();
    assert.equal((await migrated.command(alex)).envelope.duplicate, true);
    await migrated.issueInvite('jordan', 'invite', NOW + 10);
    await migrated.redeemInvite('invite', 'session', NOW + 100);
    const jordan = { commandId: 'queue', expectedRevision: 1, command: { type: 'draft.queue' as const, teamId: 'jordan-1', playerIds: ['player-2'] } };
    await assert.rejects(migrated.command(jordan, 'sam', 'session'), isCode('INVALID_SESSION'));
    const accepted = await migrated.command(jordan, 'jordan', 'session');
    assert.equal(accepted.envelope.viewerId, 'jordan');
    assert.equal(accepted.envelope.state.draft.queues['alex-1'], undefined);
    assert.equal(accepted.envelope.state.audit.at(-1)?.actorId, 'jordan');
    await f.close(migrated);
    const restored = await f.open();
    assert.equal(await restored.resolveSession('session'), 'jordan');
    const retry = await restored.command(jordan, 'jordan', 'session');
    assert.equal(retry.envelope.duplicate, true);
    assert.equal(retry.envelope.committedRevision, 2);
    assert.deepEqual(retry.envelope.state.draft.queues['jordan-1'], ['player-2']);
    assert.equal(retry.envelope.state.draft.queues['alex-1'], undefined);
    assert.equal((await restored.command(alex)).envelope.state.draft.queues['jordan-1'], undefined);
    await restored.revokeAccess('jordan');
    await assert.rejects(restored.command(jordan, 'jordan', 'session'), isCode('INVALID_SESSION'));
    assert.deepEqual(await f.counts(), { receipts: 2, events: 2 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: version 4 retains existing access and validates independent commissioner sessions across processes', pgOptions, async () => {
  const f = await fixture();
  try {
    const request = { commandId: 'legacy', expectedRevision: 0, command: { type: 'league.rename' as const, name: 'Saved league' } };
    await f.store.command(request);
    await f.store.issueInvite('jordan', 'invite', NOW + 100);
    await f.store.redeemInvite('invite', 'manager', NOW + 200);
    await f.close(f.store);
    await f.admin.query(`DROP TABLE ${f.quoted}.commissioner_sessions; DELETE FROM ${f.quoted}.schema_migrations WHERE version = 4`);
    const migrated = await f.open();
    assert.equal(await migrated.resolveSession('manager'), 'jordan');
    await assert.rejects(migrated.command(request, 'alex', 'manager'), isCode('INVALID_SESSION'));
    await migrated.createCommissionerSession('phone', NOW + 10);
    await migrated.createCommissionerSession('desktop', NOW + 20);
    await f.close(migrated);
    const restored = await f.open();
    const other = await f.open();
    assert.equal(await restored.commissionerSessionExpiry('phone'), NOW + 10);
    assert.equal((await restored.command(request, 'alex', 'phone')).envelope.duplicate, true);
    await other.endCommissionerSession('phone');
    await other.endCommissionerSession('phone');
    assert.equal(await restored.commissionerSessionExpiry('phone'), null);
    await assert.rejects(restored.command(request, 'alex', 'phone'), isCode('INVALID_SESSION'));
    assert.equal(await restored.commissionerSessionExpiry('desktop'), NOW + 20);
    const later = await f.open({ now: () => NOW + 20 });
    assert.equal(await later.commissionerSessionExpiry('desktop'), null);
    await assert.rejects(later.command(request, 'alex', 'desktop'), isCode('INVALID_SESSION'));
    await later.createCommissionerSession('tablet', NOW + 30);
    assert.equal((await f.admin.query(`SELECT COUNT(*) AS n FROM ${f.quoted}.commissioner_sessions`)).rows[0].n, '1');
    assert.equal(await later.resolveSession('manager'), 'jordan');
    assert.equal((await later.command(request)).envelope.state.name, 'Saved league');
    assert.deepEqual(await f.counts(), { receipts: 1, events: 1 });
  } finally { await f.cleanup(); }
});

test('PostgreSQL: schema names are validated before connecting', async () => {
  for (const schema of ['public; DROP SCHEMA public', '', 'MixedCase', 'a'.repeat(64), 'has-dash']) {
    await assert.rejects(PostgresLeagueStore.open('postgres://unused.invalid/unused', { schema }), /schema must be a lowercase SQL identifier/);
  }
});
