// This drill never connects to a supplied server. The only optional input is a
// trusted custom dump or extracted Render database directory. See docs/deployment/rollout.md.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { lstat, mkdir, mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { Client } from 'pg';
import { PostgresLeagueStore } from '../apps/server/src/postgres-store.ts';
import { checkFootballContinuity, withV6 } from './check-football-continuity.mjs';

const legacy = ['schema_migrations', 'leagues', 'events', 'command_receipts', 'manager_access',
  'commissioner_sessions', 'group_invites'];
const additions = ['platform_accounts', 'platform_groups', 'platform_competitions', 'platform_seasons',
  'platform_memberships', 'season_drafts', 'season_draft_receipts', 'friend_groups', 'group_friends',
  'friend_openings', 'league_archives', 'season_progress', 'platform_credentials', 'platform_sessions',
  'league_organizers', 'platform_push_links'];

function check(ok, message) {
  if (!ok) throw new Error(message);
}
async function connected(url, work) {
  const db = new Client({ connectionString: url, statement_timeout: 60_000 });
  await db.connect();
  try { return await work(db); } finally { await db.end(); }
}

// Reject a partial, wrong or already-migrated backup before opening any app.
// Compare full values, including invitation, passkey and session material, but
// never print them. Ignore only the known v12 additions.
async function inspect(url, schema, version) {
  check(/^[a-z_][a-z_0-9]{0,62}$/.test(schema), 'Invalid schema');
  return connected(url, async db => {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await db.query('SET LOCAL search_path TO pg_catalog, "' + schema + '"');
    const tables = await db.query('SELECT tablename FROM pg_tables WHERE schemaname=$1', [schema]);
    const expected = version === 6 ? legacy : [...legacy, ...additions];
    check(tables.rows.map(r => r.tablename).sort().join() === [...expected].sort().join(), 'Unexpected tables');
    const applied = (await db.query('SELECT version FROM schema_migrations ORDER BY version')).rows;
    check(applied.length === version && applied.every((r, i) => r.version === i + 1), 'Incomplete version history');
    const result = {};
    for (const table of legacy) {
      const value = table === 'manager_access' && version > 6 ? "to_jsonb(t) - 'football_account_id'" : 'to_jsonb(t)';
      const condition = table === 'schema_migrations' ? 'WHERE version <= 6' : '';
      // Compare the original v6 data independent of row order and DB collation.
      // Pull only small batches, even if the event history is large.
      await db.query(`DECLARE batch NO SCROLL CURSOR FOR SELECT (${value})::text AS row FROM ${table} t ${condition}`);
      const records = [];
      for (;;) {
        const { rows } = await db.query('FETCH 100 FROM batch');
        for (const { row } of rows) records.push(createHash('sha256').update(row).digest('hex'));
        if (rows.length < 100) break;
      }
      await db.query('CLOSE batch');
      records.sort();
      result[table] = { count: records.length, digest: createHash('sha256').update(records.join('')).digest('hex') };
    }
    check(result.leagues.count > 0, 'Expected a populated database');
    const invalid = await db.query(`SELECT 1 FROM leagues WHERE state_json->>'id' IS DISTINCT FROM id
      OR (state_json->>'revision')::bigint IS DISTINCT FROM revision LIMIT 1`);
    check(!invalid.rowCount, 'Invalid league snapshot');
    const { rows: [sequence] } = await db.query(`SELECT last_value, is_called,
      last_value + is_called::int > (SELECT COALESCE(max(seq), 0) FROM events) AS usable FROM events_seq_seq`);
    check(sequence.usable, 'Event sequence does not cover restored history');
    result.sequence = sequence;
    if (version > 6) {
      check(!(await db.query('SELECT 1 FROM manager_access WHERE football_account_id IS NOT NULL LIMIT 1')).rowCount,
        'Unexpected account association');
      for (const name of additions) {
        check(!(await db.query('SELECT 1 FROM ' + name + ' LIMIT 1')).rowCount, 'Unexpected platform data');
      }
    }
    return result;
  });
}

function compare(original, restored) {
  for (const table of Object.keys(original)) {
    check(JSON.stringify(original[table]) === JSON.stringify(restored[table]), 'Unexpected change in ' + table);
  }
}

async function withCluster(work) {
  // A dedicated cluster with an ephemeral port, password authentication and
  // a non-superuser app role. No production environment variables reach libpq.
  const tools = { PATH: process.env.PATH, LANG: 'C', ...(process.env.LD_LIBRARY_PATH && { LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH }) };
  for (const name of ['pg_ctl', 'initdb', 'pg_dump', 'pg_restore']) {
    check(/PostgreSQL\) 18\./.test(execFileSync(name, ['--version'], { env: tools, encoding: 'utf8' })),
      'Expected PostgreSQL 18 client and server tools');
  }
  const root = resolve(import.meta.dirname, '..', '.local');
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(join(root, 'rollout-'));
  const data = join(dir, 'data');
  const admin = randomBytes(32).toString('hex');
  const password = randomBytes(32).toString('hex');
  const ctl = args => execFileSync('pg_ctl', ['-D', data, '-w', ...args], { env: tools, stdio: 'pipe' });
  let running = false;
  try {
    const probe = createServer();
    probe.listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const port = probe.address().port;
    await new Promise(done => probe.close(done));
    const auth = join(dir, 'auth');
    await writeFile(auth, admin + '\n', { mode: 0o600 });
    execFileSync('initdb', ['-D', data, '-U', 'bootstrap', '--pwfile', auth, '--auth=scram-sha-256',
      '--encoding=UTF8', '--no-locale'], { env: tools, stdio: 'pipe' });
    ctl(['-l', join(dir, 'postgres.log'), '-o', `-h 127.0.0.1 -p ${port} -c unix_socket_directories=''`, 'start']);
    running = true;
    const endpoint = '127.0.0.1:' + port;
    const names = ['fixture', 'candidate', 'rollback'];
    await connected('postgresql://bootstrap:' + admin + '@' + endpoint + '/postgres', async db => {
      await db.query("CREATE ROLE rehearsal LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '" + password + "'");
      for (const name of names) await db.query('CREATE DATABASE ' + name + ' OWNER rehearsal');
    });
    await writeFile(auth, endpoint + ':*:rehearsal:' + password + '\n', { mode: 0o600 });
    const url = name => 'postgresql://rehearsal:' + password + '@' + endpoint + '/' + name;
    const command = (tool, database, args) => {
      check(names.includes(database), 'Unexpected database name');
      execFileSync(tool, ['--host', '127.0.0.1', '--port', String(port), '--username', 'rehearsal', '--no-password',
        '--dbname', database, ...args], { env: { ...tools, PGPASSFILE: auth }, stdio: 'pipe' });
    };
    await work({ dir, url, command });
  } finally {
    if (running) ctl(['-m', 'fast', 'stop']);
    await rm(dir, { recursive: true, force: true });
  }
}

async function rehearse(input) {
  const directory = input && (await lstat(input)).isDirectory();
  if (input) {
    // Accept only the extracted database folder. Never unpack tar files here.
    if (directory) {
      const entries = await readdir(input, { withFileTypes: true });
      check(entries.every(entry => entry.isFile()), 'Expected a flat PostgreSQL dump');
    }
    const header = directory ? join(input, 'toc.dat') : input;
    check((await lstat(header)).isFile(), 'Expected a regular file');
    const file = await open(header, 'r');
    try {
      const { buffer } = await file.read(Buffer.alloc(5));
      check(buffer.toString() === 'PGDMP', 'Expected a PostgreSQL archive');
    } finally { await file.close(); }
  }
  await withCluster(async ({dir, url, command}) => {
    const schema = input ? 'howieszn' : 'howieszn_check_' + randomBytes(12).toString('hex');
    const archive = input ?? join(dir, 'before.dump');
    const folder = input ?? join(dir, 'export');
    let baseline;
    const restore = async name => {
      // A Render export covers the whole database. Select only the application
      // schema. pg_restore --schema excludes CREATE SCHEMA, so create it first.
      const fromFolder = input ? directory : name === 'rollback';
      if (fromFolder) {
        await connected(url(name), db => db.query('CREATE SCHEMA "' + schema + '"'));
      }
      command('pg_restore', name, ['--no-owner', '--no-privileges', '--single-transaction', '--exit-on-error',
        ...(fromFolder ? ['--format=directory', '--schema', schema, '--strict-names', folder] : [archive])]);
    };
    const afterSeed = async () => {
      baseline = await inspect(url('fixture'), schema, 6);
      if (!input) {
        command('pg_dump', 'fixture', ['--schema', schema, '--format=custom', '--file', archive]);
        command('pg_dump', 'fixture', ['--format=directory', '--file', folder]);
      }
      await restore('candidate');
      const target = url('candidate');
      compare(baseline, await inspect(target, schema, 6));
      for (let i = 0; i < 2; i++) {
        const store = await PostgresLeagueStore.open(target, { schema });
        await store.close();
        compare(baseline, await inspect(target, schema, 12));
      }
      console.log('PASS · v6 restored, upgraded to v12 and reopened with unchanged football data and event sequence');
    };
    const afterUpgrade = async () => {
      await restore('rollback');
      const restored = url('rollback');
      compare(baseline, await inspect(restored, schema, 6));
      return restored;
    };
    if (input) {
      // Never start a web server, a game timer or a feed on real backup data.
      await restore('fixture');
      await afterSeed();
      const restored = await afterUpgrade();
      await withV6(async ({ PostgresLeagueStore: Previous }) => {
        // The version fence is part of the cutover plan. Prove the old
        // release rejects the newer copy, leaving its data unchanged.
        let refused = false;
        try {
          const incompatible = await Previous.open(url('candidate'), { schema });
          await incompatible.close();
        } catch (error) {
          if (!/schema is newer than this application/.test(error.message)) throw error;
          refused = true;
        }
        check(refused, 'Older release unexpectedly opened upgraded data');
        compare(baseline, await inspect(url('candidate'), schema, 12));
        const old = await Previous.open(restored, { schema });
        await old.close();
      });
      compare(baseline, await inspect(restored, schema, 6));
      const sql = await readFile(join(import.meta.dirname, 'football-inventory.sql'), 'utf8');
      const inventory = await connected(restored, async db => (await db.query(sql)).rows[0]);
      check(legacy.slice(1).every(name => Number(inventory[name]) === baseline[name].count), 'Inventory mismatch');
      console.log('PASS · separate restore opened on v6. Compare with the source inventory before release.');
      console.log(JSON.stringify(inventory));
    } else {
      const result = await checkFootballContinuity({ databaseUrl: url('fixture'), schema, afterSeed, afterUpgrade });
      check(result.rollback, 'Rollback not exercised');
      console.log('PASS · synthetic draft, receipts, recovery, live-week updates and reconnect on v12 and restored v6');
    }
  });
}

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--archive' || !args[1])) {
  console.error('Usage: node scripts/check-postgres-rollout.mjs [--archive PATH_TO_DUMP_OR_DATABASE_DIRECTORY]');
  process.exitCode = 1;
} else {
  // Never expose a real dump's contents, file path or connection material.
  try { await rehearse(args.length ? resolve(args[1]) : undefined); }
  catch (error) {
    if (!args.length) throw error;
    console.error('FAIL · private restore, validation or cleanup incomplete. Keep the current release in place.');
    process.exitCode = 1;
  }
}
