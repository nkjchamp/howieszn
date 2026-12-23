import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Pool } from 'pg';
import { createNflLeague } from '@howieszn/domain';
import { fallbackField } from '../src/nfl-field.ts';
import { LeagueStore } from '../src/store.ts';
import { PostgresLeagueStore } from '../src/postgres-store.ts';

type Store = LeagueStore | PostgresLeagueStore;
const start = Date.UTC(2026, 11, 15);
const end = start + 1000;

async function exercise(open: (now: () => number) => Promise<Store>, restoreV4: () => Promise<void>) {
  let time = start;
  const now = () => time;
  const legacy = await open(now);
  const state = createNflLeague({
    id: randomUUID(), name: 'Last spot', field: fallbackField(), now: start,
    managerNames: ['Host', 'Signed in', 'Expired', 'Signed out', 'Queued', 'Reserved', 'Friend', 'René'],
  });
  try {
    const league = await legacy.createLeague(state);
    for (const id of ['jordan', 'sam', 'casey', 'morgan']) {
      await league.issueInvite(id, 'invite-' + id, end);
      const joined = await league.redeemInviteWithStatus('invite-' + id, 'session-' + id, id === 'sam' ? start + 1 : end);
      assert.deepEqual(joined, { managerId: id, firstJoin: true });
    }
    await league.endSession('session-casey');
    await league.command({
      expectedRevision: 0, commandId: 'legacy-queue',
      command: { type: 'draft.queue', teamId: 'morgan-1', playerIds: [state.players[0].id] },
    }, 'morgan', 'session-morgan');
    await league.issueInvite('riley', 'reservation', start + 10);
  } finally { await legacy.close(); }

  // V4 discarded the entire access row on revoke, even for a private queue owner.
  await restoreV4();
  time++;
  const first = await open(now);
  try {
    const a = await first.openLeague(state.id);
    assert.ok(a);
    assert.deepEqual((await a.accessList()).map(row => row.claimed), [true, true, true, true, false, false, false]);
    assert.equal(await a.resolveSession('session-jordan'), 'jordan');
    await a.issueGroupInvite('old', end);
    await a.issueGroupInvite('group', end);
    await assert.rejects(async () => a.redeemGroupInvite('old', 'Stale', 'session', end), { code: 'INVALID_INVITE' });
    assert.deepEqual((await a.groupMembership('group')).group, {
      name: state.name, managerCount: 8, claimedCount: 5, openCount: 2, closed: false, expiresAt: end,
    });
    for (const name of ['reserved', 'Queued', 'Signed out', 'Host']) {
      await assert.rejects(async () => a.redeemGroupInvite('group', name, 'session', end), { code: 'NAME_TAKEN' });
    }
    // A prefilled, unreserved name keeps its intended seats even when they join first.
    assert.deepEqual(await a.redeemGroupInvite('group', 'RENE\u0301', 'rene', end), { managerId: 'cameron', revision: 2 });
    assert.equal((await a.envelope(undefined, 'cameron')).state.draft.queues['morgan-1'], undefined);
    await a.endSession('rene');
    await a.revokeAccess('cameron', true);
    await assert.rejects(async () => a.issueInvite('cameron', 'stale', end, false), { code: 'MEMBERSHIP_CHANGED' });

    const second = await open(now);
    try {
      const b = await second.openLeague(state.id);
      assert.ok(b);
      assert.equal(await b.groupInviteHash(), 'group');
      const race = await Promise.allSettled([a, b].map(async (league, index) =>
        league.redeemGroupInvite('group', 'New ' + index, 'browser-' + index, end)));
      assert.deepEqual(race.filter(result => result.status === 'fulfilled').map(result => result.value), [
        { managerId: 'taylor', revision: 3 },
      ]);
      assert.deepEqual(race.filter(result => result.status === 'rejected').map(result => result.reason.code), ['LEAGUE_FULL']);
      const winner = race.findIndex(result => result.status === 'fulfilled');
      await assert.rejects(async () => b.revokeAccess('taylor', false), { code: 'MEMBERSHIP_CHANGED' });
      assert.equal(await a.resolveSession('browser-' + winner), 'taylor');
      assert.equal(await b.resolveSession('browser-' + (1 - winner)), null);
      assert.equal((await b.groupMembership()).group.openCount, 0);
      assert.equal((await b.load()).managers[6].name, 'New ' + winner);
      assert.deepEqual((await a.events(1)).events.map(event => event.type), ['manager.join', 'manager.join']);

      // Only the unused private reservation reopens, even after logout or revoke.
      time = start + 10;
      assert.equal((await a.groupMembership('group')).group.openCount, 1);
      assert.equal((await b.redeemGroupInvite('group', 'Last', 'last', end)).managerId, 'riley');
      await assert.rejects(async () => a.redeemInvite('reservation', 'late', end), { code: 'INVALID_INVITE' });
      await a.issueInvite('cameron', 'recovery', end, true);
      assert.deepEqual(await b.redeemInviteWithStatus('recovery', 'new-browser', end), { managerId: 'cameron', firstJoin: false });
      await a.issueInvite('morgan', 'legacy', end, true);
      assert.deepEqual(await b.redeemInviteWithStatus('legacy', 'legacy-browser', end), { managerId: 'morgan', firstJoin: false });
      time = end;
      assert.equal((await b.groupMembership()).group.claimedCount, 8);
      assert.equal(await a.groupInviteHash(), null);
      assert.equal(await b.resolveSession('new-browser'), null);
    } finally { await second.close(); }
  } finally { await first.close(); }
}

test('SQLite v5 preserves existing managers and arbitrates the last signup across connections', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-signup-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'league.sqlite');
  await exercise(async now => new LeagueStore(path, { now }), async () => {
    const store = new LeagueStore(path);
    try {
      store.db.exec(`DELETE FROM manager_access WHERE manager_id = 'morgan';
        DROP TABLE group_invites;
        ALTER TABLE manager_access DROP COLUMN claimed;
        PRAGMA user_version = 4;`);
    } finally { store.close(); }
  });
});

const databaseUrl = process.env.TEST_DATABASE_URL;
test('PostgreSQL v5 preserves existing managers and arbitrates the last signup across independent pools',
  { skip: !databaseUrl && 'Set TEST_DATABASE_URL to run real PostgreSQL integration tests.' }, async () => {
    assert.ok(databaseUrl);
    const schema = 'howieszn_test_' + randomUUID().replaceAll('-', '');
    const admin = new Pool({ connectionString: databaseUrl });
    try {
      await exercise(now => PostgresLeagueStore.open(databaseUrl, { schema, now }), async () => {
        await admin.query(`DELETE FROM "${schema}".manager_access WHERE manager_id = 'morgan';
          DROP TABLE "${schema}".group_invites;
          ALTER TABLE "${schema}".manager_access DROP COLUMN claimed;
          DELETE FROM "${schema}".schema_migrations WHERE version = 5;`);
      });
    } finally {
      try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
      finally { await admin.end(); }
    }
  });
