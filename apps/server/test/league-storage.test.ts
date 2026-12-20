import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Pool } from 'pg';
import { createFixtureLeague, createNflLeague, type Game, type NflField } from '@howieszn/domain';
import { LeagueStore, DEFAULT_LEAGUE_ID, VIEWER_ID } from '../src/store.ts';
import { PostgresLeagueStore } from '../src/postgres-store.ts';

const now = () => Date.UTC(2026, 11, 16);
type Store = LeagueStore | PostgresLeagueStore;

function newLeague(id: string, name: string, rehearsal = false) {
  const { players } = createFixtureLeague({ now: now() });
  const codes = [...new Set(players.map(player => player.nflTeam))];
  const field: NflField = {
    season: 2026, projected: true, source: 'storage test', asOf: now(),
    teams: codes.map((code, index) => ({ code, name: code, seed: index % 7 + 1, conference: index < 7 ? 'AFC' : 'NFC' })),
    players: players.map(player => ({ ...player, fixture: false })),
  };
  return createNflLeague({ id, name, managerNames: ['Taylor', 'Noor'], field, now: now(), rehearsal });
}

async function exerciseStores(open: () => Promise<Store>, countReceipts: () => Promise<number>) {
  const registry = await open();
  const before = await registry.load();
  const alpha = newLeague('playoffs-a', 'Alpha');
  const beta = newLeague('playoffs-b', 'Beta');
  const rehearsal = newLeague('rehearsal', 'Rehearsal', true);
  const sessionExpiry = now() + 1_000_000;
  try {
    await registry.createCommissionerSession('commissioner', sessionExpiry);
    await registry.issueInvite('jordan', 'demo-invite', sessionExpiry);
    await registry.redeemInvite('demo-invite', 'demo-session', sessionExpiry);
    assert.equal(await registry.openLeague(alpha.id), null);
    const a = await registry.createLeague(alpha);
    const b = await registry.createLeague(beta);
    const practice = await registry.createLeague(rehearsal);
    await assert.rejects(async () => registry.createLeague({ ...beta, id: alpha.id }), { code: 'LEAGUE_EXISTS' });
    await assert.rejects(async () => a.createLeague({ ...beta, id: DEFAULT_LEAGUE_ID }), { code: 'LEAGUE_EXISTS' });
    assert.deepEqual(await a.load(), alpha);
    assert.deepEqual(await registry.listLeagues(), [
      { id: alpha.id, name: alpha.name, fixture: false, phase: 'setup', season: 2026 },
      { id: beta.id, name: beta.name, fixture: false, phase: 'setup', season: 2026 },
      { id: rehearsal.id, name: rehearsal.name, fixture: false, phase: 'setup', season: 2026, rehearsal: true },
      { id: DEFAULT_LEAGUE_ID, name: before.name, fixture: true, phase: 'setup' },
    ]);
    assert.equal((await a.envelope()).capabilities.liveProvider, true);
    assert.equal((await b.envelope()).capabilities.fixture, false);
    assert.equal((await practice.envelope()).capabilities.liveProvider, false);
    await practice.close();
    assert.equal((await registry.envelope()).capabilities.liveProvider, false);
    assert.equal(await a.commissionerSessionExpiry('commissioner'), sessionExpiry);
    assert.equal(await a.resolveSession('demo-session'), null);
    await a.issueInvite('jordan', 'join-alpha', sessionExpiry);
    await assert.rejects(async () => b.redeemInvite('join-alpha', 'leak', sessionExpiry), { code: 'INVALID_INVITE' });
    assert.equal(await a.redeemInvite('join-alpha', 'manager-a', sessionExpiry), 'jordan');
    await b.issueInvite('jordan', 'join-beta', sessionExpiry);
    assert.equal(await b.redeemInvite('join-beta', 'manager-b', sessionExpiry), 'jordan');
    assert.equal(await b.resolveSession('manager-a'), null);
    assert.equal(await registry.resolveSession('manager-a'), null);
    assert.equal(await a.endSession('manager-b'), false);

    const queue = (playerId: string) => ({
      commandId: 'same-id', expectedRevision: 0, command: { type: 'draft.queue' as const, teamId: 'jordan-1', playerIds: [playerId] },
    });
    const first = queue(alpha.players[0].id);
    const second = queue(beta.players[1].id);
    await assert.rejects(async () => b.command(first, 'jordan', 'manager-a'), { code: 'INVALID_SESSION' });
    assert.equal((await a.command(first, 'jordan', 'manager-a')).changed, true);
    assert.equal((await b.command(second, 'jordan', 'manager-b')).changed, true);
    assert.equal((await a.envelope()).state.draft.queues['jordan-1'], undefined);
    assert.equal((await b.envelope()).state.draft.queues['jordan-1'], undefined);
    await a.command({ commandId: 'start', expectedRevision: 1, command: { type: 'draft.start' } }, VIEWER_ID, 'commissioner');
    assert.deepEqual((await a.events(0)).events.map(event => event.type), ['draft.queue', 'draft.start']);
    assert.deepEqual((await b.events(0)).events.map(event => event.type), ['draft.queue']);
    assert.equal((await registry.events(0)).events.length, 0);
    assert.equal(await countReceipts(), 3);

    const teams = alpha.nfl!.teams;
    const game: Game = {
      id: 'game-1', round: 1, nflTeams: [teams[1].code, teams[6].code], startsAt: Date.UTC(2027, 0, 16),
      status: 'scheduled', winner: null, sourceRevision: 1,
    };
    const poll = { commandId: 'poll', expectedRevision: 2, command: { type: 'nfl.sync' as const, games: [game], stats: [] } };
    assert.equal((await a.command(poll)).changed, true);
    assert.equal((await a.command(poll)).envelope.duplicate, true);
    assert.equal((await a.command({ ...poll, commandId: 'poll-2', expectedRevision: 3 })).changed, false);
    assert.equal(await countReceipts(), 4);
    assert.deepEqual((await a.events(2)).events.map(event => event.type), ['nfl.sync']);
    assert.equal((await b.load()).games.length, 0);
    await a.close();
    await b.close();
    assert.deepEqual(await registry.load(), before);
  } finally { await registry.close(); }

  const restored = await open();
  try {
    const a = await restored.openLeague(alpha.id);
    const b = await restored.openLeague(beta.id);
    const practice = await restored.openLeague(rehearsal.id);
    assert.ok(practice);
    assert.deepEqual(await practice.load(), rehearsal);
    assert.equal((await practice.envelope()).capabilities.liveProvider, false);
    await practice.close();
    assert.ok(a && b);
    assert.equal((await restored.listLeagues())[0].phase, 'draft');
    assert.deepEqual((await a.load()).draft.queues['jordan-1'], [alpha.players[0].id]);
    assert.deepEqual((await b.load()).draft.queues['jordan-1'], [beta.players[1].id]);
    assert.equal(await restored.resolveSession('demo-session'), 'jordan');
    assert.equal(await a.resolveSession('manager-a'), 'jordan');
    assert.equal(await b.resolveSession('manager-b'), 'jordan');
    assert.equal((await a.command({ commandId: 'start', expectedRevision: 1, command: { type: 'draft.start' } }, VIEWER_ID, 'commissioner')).envelope.duplicate, true);

    await a.revokeAccess('jordan');
    assert.equal(await a.resolveSession('manager-a'), null);
    assert.equal((await a.accessList())[0].sessionExpiresAt, null);
    assert.equal((await b.accessList())[0].sessionExpiresAt, sessionExpiry);
    await b.endCommissionerSession('commissioner');
    assert.equal(await restored.commissionerSessionExpiry('commissioner'), null);
    await assert.rejects(async () => a.command({
      commandId: 'start', expectedRevision: 1, command: { type: 'draft.start' },
    }, VIEWER_ID, 'commissioner'), { code: 'INVALID_SESSION' });
    assert.equal(await countReceipts(), 4);
  } finally { await restored.close(); }
}

test('SQLite isolates leagues, invites, events and receipts and shares only the commissioner sign-in after restart', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'howieszn-leagues-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let store: LeagueStore;
  await exerciseStores(async () => {
    store = new LeagueStore(join(dir, 'leagues.sqlite'), { now });
    return store;
  }, async () => Number(store.db.prepare('SELECT COUNT(*) AS n FROM command_receipts').get()!.n));
});

const databaseUrl = process.env.TEST_DATABASE_URL;
test('PostgreSQL isolates leagues, invites, events and receipts and shares only the commissioner sign-in after restart',
  { skip: !databaseUrl && 'Set TEST_DATABASE_URL to run real PostgreSQL integration tests.' }, async () => {
    assert.ok(databaseUrl);
    const schema = 'howieszn_test_' + randomUUID().replaceAll('-', '');
    const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
    try {
      await exerciseStores(() => PostgresLeagueStore.open(databaseUrl, { schema, now }), async () => {
        const result = await admin.query(`SELECT COUNT(*) AS n FROM "${schema}".command_receipts`);
        return Number(result.rows[0].n);
      });
    } finally {
      try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
      finally { await admin.end(); }
    }
  });
