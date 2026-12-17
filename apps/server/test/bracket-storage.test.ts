import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Pool } from 'pg';
import { createFixtureLeague, createNflLeague, type LeagueState } from '@howieszn/domain';
import { fallbackField } from '../src/nfl-field.ts';
import { PostgresLeagueStore } from '../src/postgres-store.ts';
import { LeagueStore } from '../src/store.ts';

const now = () => Date.UTC(2026, 11, 17);
type Store = LeagueStore | PostgresLeagueStore;

function adjacent(state: LeagueState) {
  const old = structuredClone(state);
  old.matchups.forEach((m, i) => { m.teamIds = [old.teams[2 * i].id, old.teams[2 * i + 1].id]; });
  return old;
}

async function exercise(open: () => Promise<Store>, restore: (state: LeagueState) => Promise<void>) {
  const root = await open();
  const demo = await root.load();
  const nfl = createNflLeague({
    id: randomUUID(), name: 'Playoffs', field: fallbackField(), now: now(),
    managerNames: ['Host', 'Samira', 'Juan', 'Morgan', 'Chris', 'Val', 'Brian', 'André'],
  });
  const custom = adjacent(createFixtureLeague({ id: randomUUID(), now: now() }));
  custom.matchups[0].teamIds.reverse();
  const live = adjacent(createFixtureLeague({ id: randomUUID(), now: now() }));
  const queue = {
    commandId: 'private', expectedRevision: 0,
    command: { type: 'draft.queue' as const, teamId: 'jordan-1', playerIds: [nfl.players[1].id] },
  };
  let before: LeagueState;
  let started: LeagueState;
  try {
    nfl.draft.order.reverse();
    const league = await root.createLeague(nfl);
    await league.issueInvite('jordan', 'token', now() + 60_000);
    await league.redeemInvite('token', 'session', now() + 60_000);
    await league.command(queue, 'jordan', 'session');
    before = await league.load();
    await root.createLeague(custom);
    const drafting = await root.createLeague(live);
    await drafting.command({ commandId: 'start', expectedRevision: 0, command: { type: 'draft.start' } });
    started = await drafting.load();
  } finally { await root.close(); }
  // Restore both legacy snapshots as an old build would have left them.
  await restore(adjacent(demo));
  await restore(adjacent(before));
  const [first, second] = await Promise.all([open(), open()]);
  try {
    for (const registry of [first, second]) {
      const league = await registry.openLeague(nfl.id);
      assert.ok(league);
      for (const [store, original] of [[registry, demo], [league, before]] as const) {
        const state = await store.load();
        const revision = original.revision + 1;
        const event = { revision, at: now(), type: 'bracket.updated', summary: state.audit.at(-1)!.summary };
        assert.match(event.summary, /Wild Card/);
        assert.deepEqual(state, {
          ...original, revision,
          audit: [...original.audit, { ...event, actorId: 'system', id: original.id + '-event-' + revision }],
        });
        assert.deepEqual((await store.events(original.revision)).events.map(row => ({ ...row })), [event]);
      }
      const retry = await league.command(queue, 'jordan', 'session');
      assert.equal(retry.envelope.duplicate, true);
      assert.equal(retry.envelope.committedRevision, before.revision);
      assert.deepEqual(retry.envelope.state.matchups, nfl.matchups);
      assert.equal((await league.envelope()).state.draft.queues['jordan-1'], undefined);
      await assert.rejects(async () => league.command({
        commandId: 'stale', expectedRevision: before.revision, command: { type: 'draft.start' },
      }), { code: 'REVISION_CONFLICT' });
      assert.deepEqual(await (await registry.openLeague(custom.id))?.load(), custom);
      assert.deepEqual(await (await registry.openLeague(live.id))?.load(), started);
    }
  } finally { await Promise.all([first.close(), second.close()]); }
}

test('SQLite upgrades only legacy lobby pairings once, preserving seats, queues and receipts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-bracket-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'league.sqlite');
  await exercise(async () => new LeagueStore(path, { now }), async state => {
    const db = new DatabaseSync(path);
    try { db.prepare('UPDATE leagues SET state_json = ? WHERE id = ?').run(JSON.stringify(state), state.id); }
    finally { db.close(); }
  });
});

const databaseUrl = process.env.TEST_DATABASE_URL;
test('PostgreSQL upgrades only legacy lobby pairings once across simultaneous boots',
  { skip: !databaseUrl && 'Set TEST_DATABASE_URL to run real PostgreSQL integration tests.' }, async () => {
    assert.ok(databaseUrl);
    const schema = 'howieszn_test_' + randomUUID().replaceAll('-', '');
    const admin = new Pool({ connectionString: databaseUrl });
    try {
      await exercise(() => PostgresLeagueStore.open(databaseUrl, { schema, now }), async state => {
        await admin.query(`UPDATE "${schema}".leagues SET state_json = $1::jsonb WHERE id = $2`, [JSON.stringify(state), state.id]);
      });
    } finally {
      try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
      finally { await admin.end(); }
    }
  });
