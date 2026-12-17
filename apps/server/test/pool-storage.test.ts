import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Pool } from 'pg';
import { PostgresLeagueStore } from '../src/postgres-store.ts';
import { LeagueStore } from '../src/store.ts';

const now = () => Date.UTC(2026, 11, 16);

async function arrange(open: () => Promise<LeagueStore | PostgresLeagueStore>) {
  const store = await open();
  async function race() {
    const { rules } = await store.load();
    await store.issueInvite('jordan', 'invite', now() + 60_000);
    await store.redeemInvite('invite', 'browser', now() + 60_000);
    await store.command({
      commandId: 'rules', expectedRevision: 0,
      command: { type: 'rules.update', rules: { ...rules, draftDestination: 'pool', draftStyle: 'linear', benchSpots: 3 } },
    });
    await store.command({ commandId: 'start', expectedRevision: 1, command: { type: 'draft.start' } });
    await store.command({ commandId: 'finish', expectedRevision: 2, command: { type: 'fixture.draftRemaining' } });
    const before = await store.load();
    const teams = before.teams.filter(t => t.managerId === 'jordan');
    // Two tabs try different valid splits of the same manager's picks.
    const requests = [1, 2].map(offset => ({
      commandId: 'split-' + offset, expectedRevision: before.revision,
      command: {
        type: 'draft.assign' as const,
        rosters: Object.fromEntries(teams.map((team, i) => [team.id, teams[(i + offset) % teams.length].playerIds])),
      },
    }));
    const second = await open();
    try {
      const results = await Promise.allSettled([store, second].map(async (connection, index) =>
        connection.command(requests[index], 'jordan', 'browser')));
      assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
      const lost = results.find(item => item.status === 'rejected');
      assert.equal(lost?.reason.code, 'REVISION_CONFLICT');
      return requests[results.findIndex(item => item.status === 'fulfilled')];
    } finally { await second.close(); }
  }
  const accepted = await race().finally(() => store.close());
  const restored = await open();
  try {
    const state = await restored.load();
    assert.equal(state.revision, accepted.expectedRevision + 1);
    assert.equal(state.rules.benchSpots, 3);
    assert.equal(state.rules.draftStyle, 'linear');
    assert.equal(state.draft.picks.length, 144);
    assert.equal(state.draft.picks.at(-1)?.round, 36);
    assert.deepEqual(state.draft.picks.slice(4, 8).map(p => p.teamId), ['alex-2', 'jordan-2', 'sam-2', 'casey-2']);
    assert.deepEqual(state.draft.arrangedBy, ['jordan']);
    for (const [id, roster] of Object.entries(accepted.command.rosters)) {
      const team = state.teams.find(t => t.id === id)!;
      assert.equal(roster.length, 9);
      assert.equal(Object.keys(team.lineup).length, 6);
      assert.ok(Object.values(team.lineup).every(player => roster.includes(player)));
      assert.deepEqual(new Set(state.draft.assignments?.[id]), new Set(roster));
      assert.deepEqual(new Set(team.playerIds), new Set(roster));
    }
    const receipt = await restored.command(accepted, 'jordan', 'browser', () => assert.fail('Receipt must precede kickoff check'));
    assert.equal(receipt.envelope.duplicate, true);
    const { events } = await restored.events(accepted.expectedRevision);
    assert.deepEqual(events.map(e => e.type), ['draft.assign']);
    assert.match(events[0].summary, /assigned drafted players/);
    await restored.revokeAccess('jordan');
    await assert.rejects(async () => restored.command(accepted, 'jordan', 'browser'), { code: 'INVALID_SESSION' });
  } finally { await restored.close(); }
}

test('SQLite commits one complete roster split and restores it with its receipt', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-pool-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await arrange(async () => new LeagueStore(join(dir, 'league.sqlite'), { now }));
});

const databaseUrl = process.env.TEST_DATABASE_URL;
test('PostgreSQL commits one complete roster split and restores it with its receipt',
  { skip: !databaseUrl && 'Set TEST_DATABASE_URL to run real PostgreSQL integration tests.' }, async () => {
    assert.ok(databaseUrl);
    const schema = 'howieszn_test_' + randomUUID().replaceAll('-', '');
    const admin = new Pool({ connectionString: databaseUrl });
    try {
      await arrange(() => PostgresLeagueStore.open(databaseUrl, { schema, now }));
    } finally {
      try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
      finally { await admin.end(); }
    }
  });
