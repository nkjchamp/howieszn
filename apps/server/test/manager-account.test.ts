import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Pool } from 'pg';
import { createNflLeague } from '@howieszn/domain';
import { fallbackField } from '../src/nfl-field.ts';
import { LeagueStore } from '../src/store.ts';
import { PostgresLeagueStore } from '../src/postgres-store.ts';

const url = process.env.TEST_DATABASE_URL;
for (const pg of [false, true]) test((pg ? 'PostgreSQL' : 'SQLite') + ' manager sign-in preserves claims, invalidates stale credentials and serializes recovery',
  { skip: pg && !url }, async t => {
    const schema = 'howieszn_login_' + randomUUID().replaceAll('-', '');
    const start = Date.UTC(2026, 11, 21), end = start + 3600000;
    const now = () => start;
    const open = () => pg ? PostgresLeagueStore.open(url!, { schema, now }) : new LeagueStore(':memory:', { now });
    const root = await open(), other = pg ? await open() : root;
    t.after(async () => {
      await root.close();
      if (pg) {
        await other.close();
        const admin = new Pool({ connectionString: url });
        try { await admin.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); }
        finally { await admin.end(); }
      }
    });
    const id = randomUUID();
    const league = await root.createLeague(createNflLeague({
      name: 'League night', id, managerNames: ['Neil', 'Jo'], field: fallbackField(), now: start,
    }));
    await league.issueGroupInvite('group', end);
    const { managerId } = await league.redeemGroupInvite('group', 'Jo', 'original', end);
    const same = await other.openLeague(id);
    assert.ok(same);
    await league.managerAccount(managerId, 'original', { type: 'register', id: 'test-id', data: 'first' });
    const proof = { type: 'passkey' as const, id: 'test-id', previous: 'first', data: 'next' };
    assert.equal((await root.lookupAccount({ passkeyId: proof.id }))?.league_id, id);
    await same.resumeAccount(managerId, proof, 'replacement', end);
    assert.equal(await league.resolveSession('original'), null);
    await assert.rejects(async () => league.resumeAccount(managerId, proof, 'stale', end), { code: 'ACCOUNT_UNAVAILABLE' });
    await league.managerAccount(managerId, 'replacement', { type: 'backup', hash: 'used' });
    const attempts = await Promise.allSettled([league, same].map(async (store, i) =>
      store.resumeAccount(managerId, { type: 'recover', hash: 'used' }, 'winner' + i, end)));
    assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1);
    const winner = 'winner' + attempts.findIndex(r => r.status === 'fulfilled');
    assert.equal(await league.resolveSession(winner), managerId);
    assert.equal(await root.lookupAccount({ passkeyId: proof.id }), null);
    assert.equal(await root.lookupAccount({ backupHash: 'used' }), null);
    await league.managerAccount(managerId, winner, { type: 'backup', hash: 'obsolete' });
    await league.issueInvite(managerId, 'private', end);
    await league.redeemInvite('private', 'private-session', end);
    assert.equal(await root.lookupAccount({ backupHash: 'obsolete' }), null);
    await league.managerAccount(managerId, 'private-session', { type: 'backup', hash: 'revoked' });
    await league.endSession('private-session');
    assert.equal((await league.accessList())[0].hasLogin, true);
    await league.revokeAccess(managerId);
    assert.equal(await root.lookupAccount({ backupHash: 'revoked' }), null);
    assert.equal((await league.groupMembership()).group.openCount, 0);
    await assert.rejects(async () => same.resumeAccount(managerId, { type: 'recover', hash: 'revoked' }, 'late', end),
      { code: 'ACCOUNT_UNAVAILABLE' });
  });
