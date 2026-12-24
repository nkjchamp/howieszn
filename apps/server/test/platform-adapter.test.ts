import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Pool } from 'pg';
import { createFixtureLeague } from '@howieszn/domain';
import type { Steps } from '../src/platform-db.ts';
import { PostgresLeagueStore } from '../src/postgres-store.ts';
import { DEFAULT_LEAGUE_ID, LeagueStore } from '../src/store.ts';

const now = () => Date.UTC(2026, 11, 23);

function* binding(leagueId: string, account?: string): Steps<string | number | null> {
  if (account) {
    yield {
      sql: 'UPDATE manager_access SET football_account_id = $2 WHERE league_id = $1 AND manager_id = $3',
      values: [leagueId, account, 'jordan'],
    };
  }
  const rows = yield {
    sql: 'SELECT football_account_id FROM manager_access WHERE league_id = $1 AND manager_id = $2',
    values: [leagueId, 'jordan'],
  };
  assert.equal(rows.length, 1);
  return rows[0].football_account_id;
}

async function exerciseBinding(store: LeagueStore | PostgresLeagueStore) {
  const expires = now() + 100_000;
  const football = await store.createLeague(createFixtureLeague({ id: 'football', now: now() }));
  await football.issueInvite('jordan', 'join', expires);
  await football.redeemInvite('join', 'phone', expires);
  assert.equal(await store.platformTransaction(binding('football')), null);
  assert.equal(await store.platformTransaction(binding('football', 'first')), 'first');

  function* cancel(): Steps<never> {
    assert.equal(yield* binding('football', 'cancelled'), 'cancelled');
    throw new Error('Cancelled');
  }
  await assert.rejects(async () => store.platformTransaction(cancel()), /Cancelled/);
  assert.equal(await store.platformTransaction(binding('football')), 'first');

  await football.managerAccount('jordan', 'phone', { type: 'register', id: 'device', data: 'old' });
  await football.managerAccount('jordan', 'phone', { type: 'backup', hash: 'backup' });
  await football.endSession('phone');
  assert.equal(await store.platformTransaction(binding('football')), 'first');
  await football.resumeAccount('jordan', { type: 'passkey', id: 'device', previous: 'old', data: 'new' }, 'laptop', expires);
  assert.equal(await store.platformTransaction(binding('football')), 'first');
  await football.resumeAccount('jordan', { type: 'recover', hash: 'backup' }, 'tablet', expires);
  assert.equal(await football.resolveSession('laptop'), null);
  assert.equal(await store.resolveSession('tablet'), null);
  assert.equal(await store.platformTransaction(binding('football')), 'first');

  await football.issueInvite('jordan', 'replace', expires);
  assert.equal(await store.platformTransaction(binding('football')), 'first');
  await football.redeemInvite('replace', 'replacement', expires);
  assert.equal(await football.resolveSession('tablet'), null);
  assert.equal(await store.platformTransaction(binding('football')), null);
  assert.equal(await store.platformTransaction(binding('football', 'second')), 'second');
  await football.revokeAccess('jordan');
  assert.equal(await football.resolveSession('replacement'), null);
  assert.equal(await store.platformTransaction(binding('football')), null);
}

type Store = LeagueStore | PostgresLeagueStore;
async function exerciseMigration(open: () => Promise<Store>) {
  const legacy = await open();
  try {
    const expires = now() + 100_000;
    await legacy.issueInvite('jordan', 'original', expires);
    await legacy.redeemInvite('original', 'browser', expires);
    await legacy.platformTransaction(binding(DEFAULT_LEAGUE_ID, 'unverified'));
    // Simulate a pre-v7 writer which did not detach a previous seat holder's account.
    if (legacy instanceof LeagueStore) legacy.db.exec('PRAGMA user_version = 6');
    else await legacy.platformTransaction((function* (): Steps<void> {
      yield { sql: 'DELETE FROM schema_migrations WHERE version = 7', values: [] };
    })());
  } finally { await legacy.close(); }

  const upgraded = await open();
  try {
    assert.equal(await upgraded.resolveSession('browser'), 'jordan');
    assert.equal(await upgraded.platformTransaction(binding(DEFAULT_LEAGUE_ID)), null);
    await upgraded.platformTransaction(binding(DEFAULT_LEAGUE_ID, 'verified'));
  } finally { await upgraded.close(); }

  const restored = await open();
  try {
    assert.equal(await restored.platformTransaction(binding(DEFAULT_LEAGUE_ID)), 'verified');
    await exerciseBinding(restored);
  } finally { await restored.close(); }
}

test('SQLite v7 clears untrusted links once, preserves recovery and detaches replaced or revoked seats', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-platform-db-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await exerciseMigration(async () => new LeagueStore(join(dir, 'league.sqlite'), { now }));
});

const databaseUrl = process.env.TEST_DATABASE_URL;
test('PostgreSQL v7 clears untrusted links once, preserves recovery and detaches replaced or revoked seats',
  { skip: !databaseUrl && 'Set TEST_DATABASE_URL to run real PostgreSQL integration tests.' }, async () => {
    assert.ok(databaseUrl);
    const schema = 'howieszn_test_' + randomUUID().replaceAll('-', '');
    const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
    try {
      await exerciseMigration(() => PostgresLeagueStore.open(databaseUrl, { schema, now }));
    } finally {
      try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
      finally { await admin.end(); }
    }
  });
