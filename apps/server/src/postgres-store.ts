import { changeAccount, invalidLogin, type AccountLookup, type AccountEdit, type AccountLogin, type ManagerAccount } from './manager-account.ts';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { applyCommand, getPublicView } from '@howieszn/domain';
import type { LeagueState } from '@howieszn/domain';
import { accessSummary, addCorrectionDefault, commandHash, DEFAULT_LEAGUE_ID, hasMembership, invalidInvite, invalidSession, leagueExists, leagueSummary, managerAccessActive, newDemoLeague, publicSummary, receiptKey, requireGrant, requireManager, updateLobbyBracket, verifyCommandRevision, VIEWER_ID } from './store.ts';
import type { AccessRow, LeagueEnvelope, LeagueSummaryRow, PublicEvent } from './store.ts';
import type { CommandResult, GroupInfo, LeagueSummary, ManagerAccess } from './storage.ts';
import { checkMembership, claimSpot, groupStatus, requireOpening, type GroupInviteRow } from './group-invites.ts';
import { RequestError } from './validation.ts';
import type { CommandRequest } from './validation.ts';
import { memberSchema } from './member-login.ts';
import { homeSchema, platformSchema, seasonDraftSchema, seasonPlanSchema, friendSchema, archiveSchema, progressSchema, type Steps, type PlatformRows } from './platform-db.ts';

const SCHEMA_VERSION = 12;

export interface PostgresStoreOptions {
  now?: () => number;
  seed?: LeagueState;
  /** Isolates this application's tables; tests use their own disposable schema. */
  schema?: string;
  onPoolError?: (error: Error) => void;
}

function schemaIdentifier(schema: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) throw new Error('PostgreSQL schema must be a lowercase SQL identifier of at most 63 characters.');
  return `"${schema}"`;
}

function integer(value: number | string): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error('Database integer is outside the supported range.');
  return result;
}

interface LeagueRow { revision: string; state_json: LeagueState }
interface ReceiptRow { payload_hash: string; revision: string }
interface EventRow { revision: string; type: string; summary: string; at: string }

/** PostgreSQL keeps the same snapshot/receipt/event boundary as the local store. */
export class PostgresLeagueStore {
  private readonly pool: Pool;
  private readonly namespace: string;
  readonly now: () => number;

  private readonly leagueId: string;
  private readonly ownsPool: boolean;

  private constructor(pool: Pool, namespace: string, now: () => number, leagueId?: string) {
    this.leagueId = leagueId ?? DEFAULT_LEAGUE_ID;
    this.ownsPool = leagueId === undefined;
    this.pool = pool;
    this.namespace = namespace;
    this.now = now;
  }

  static async open(databaseUrl: string, options: PostgresStoreOptions = {}): Promise<PostgresLeagueStore> {
    const schema = options.schema ?? 'howieszn';
    const namespace = schemaIdentifier(schema);
    const pool = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
    // pg removes failed idle clients; subsequent operations acquire a replacement.
    // Keep an error listener so an idle transport failure cannot crash Node.
    pool.on('error', options.onPoolError ?? (() => { console.error('PostgreSQL idle connection failed.'); }));
    const store = new PostgresLeagueStore(pool, namespace, options.now ?? Date.now);
    try {
      await store.initialize(schema, options.seed);
      return store;
    } catch (error) {
      await pool.end();
      throw error;
    }
  }

  private async initialize(schema: string, initial?: LeagueState): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // A pooler or DNS alias can make two URLs refer to the same pilot.
      // Coordinate with its first-boot check and stop before any platform DDL.
      await client.query('SELECT pg_advisory_xact_lock(71017, 1)');
      const pilot = await client.query(`SELECT 1 WHERE to_regclass('public.howie_push_rooms_v1') IS NOT NULL
        OR to_regclass('public.howie_push_seats_v1') IS NOT NULL`);
      if (pilot.rowCount) throw new Error('The Playoff Push database cannot host the platform tables.');
      // Serialize boot migrations and first seed across independent API processes.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`howieszn:migrations:${schema}`]);
      await client.query(`CREATE SCHEMA IF NOT EXISTS ${this.namespace}`);
      await client.query(`CREATE TABLE IF NOT EXISTS ${this.namespace}.schema_migrations (version INTEGER PRIMARY KEY, applied_at BIGINT NOT NULL)`);
      const versions = await client.query<{ version: number }>(`SELECT version FROM ${this.namespace}.schema_migrations ORDER BY version`);
      if (versions.rows.some(row => row.version > SCHEMA_VERSION)) throw new Error('PostgreSQL schema is newer than this application.');
      const applied = new Set(versions.rows.map(row => row.version));
      if (!applied.has(1)) {
        await client.query(`CREATE TABLE IF NOT EXISTS ${this.namespace}.leagues (
          id TEXT PRIMARY KEY, revision BIGINT NOT NULL CHECK (revision >= 0), state_json JSONB NOT NULL
        )`);
        await client.query(`CREATE TABLE IF NOT EXISTS ${this.namespace}.command_receipts (
          league_id TEXT NOT NULL REFERENCES ${this.namespace}.leagues(id), command_id TEXT NOT NULL,
          payload_hash TEXT NOT NULL, revision BIGINT NOT NULL, created_at BIGINT NOT NULL,
          PRIMARY KEY (league_id, command_id)
        )`);
        await client.query(`CREATE TABLE IF NOT EXISTS ${this.namespace}.events (
          seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          league_id TEXT NOT NULL REFERENCES ${this.namespace}.leagues(id), revision BIGINT NOT NULL,
          type TEXT NOT NULL, summary TEXT NOT NULL, created_at BIGINT NOT NULL,
          UNIQUE (league_id, revision)
        )`);
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [1, this.now()]);
      }
      if (!applied.has(2)) {
        const leagues = await client.query<LeagueRow & { id: string }>(`SELECT id, revision, state_json FROM ${this.namespace}.leagues FOR UPDATE`);
        for (const row of leagues.rows) {
          if (addCorrectionDefault(row.state_json)) await client.query(`UPDATE ${this.namespace}.leagues SET state_json = $1::jsonb WHERE id = $2`, [JSON.stringify(row.state_json), row.id]);
        }
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [2, this.now()]);
      }
      if (!applied.has(3)) {
        await client.query(`CREATE TABLE IF NOT EXISTS ${this.namespace}.manager_access (
          league_id TEXT NOT NULL REFERENCES ${this.namespace}.leagues(id), manager_id TEXT NOT NULL,
          invite_hash TEXT, invite_expires_at BIGINT, session_hash TEXT, session_expires_at BIGINT,
          PRIMARY KEY (league_id, manager_id), UNIQUE (league_id, invite_hash), UNIQUE (league_id, session_hash)
        )`);
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [3, this.now()]);
      }
      if (!applied.has(4)) {
        await client.query(`CREATE TABLE IF NOT EXISTS ${this.namespace}.commissioner_sessions (
          league_id TEXT NOT NULL REFERENCES ${this.namespace}.leagues(id), session_hash TEXT NOT NULL, expires_at BIGINT NOT NULL,
          PRIMARY KEY (league_id, session_hash)
        )`);
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [4, this.now()]);
      }
      if (!applied.has(5)) {
        await client.query(`CREATE TABLE IF NOT EXISTS ${this.namespace}.group_invites (
          league_id TEXT PRIMARY KEY REFERENCES ${this.namespace}.leagues(id), invite_hash TEXT NOT NULL, expires_at BIGINT NOT NULL
        )`);
        await client.query(`ALTER TABLE ${this.namespace}.manager_access ADD COLUMN IF NOT EXISTS claimed BOOLEAN NOT NULL DEFAULT FALSE`);
        // A session (even expired) or a signed-out v4 row represents a member.
        await client.query(`UPDATE ${this.namespace}.manager_access SET claimed = TRUE WHERE session_hash IS NOT NULL OR invite_hash IS NULL`);
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [5, this.now()]);
      }
      if (!applied.has(6)) {
        await client.query(`ALTER TABLE ${this.namespace}.manager_access
          ADD COLUMN IF NOT EXISTS passkey_id TEXT, ADD COLUMN IF NOT EXISTS passkey_data TEXT,
          ADD COLUMN IF NOT EXISTS backup_hash TEXT`);
        await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS manager_passkey ON ${this.namespace}.manager_access(passkey_id)`);
        await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS manager_backup ON ${this.namespace}.manager_access(backup_hash)`);
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [6, this.now()]);
      }
      const seed = structuredClone(initial ?? newDemoLeague(this.leagueId, this.now()));
      addCorrectionDefault(seed);
      await client.query(`INSERT INTO ${this.namespace}.leagues (id, revision, state_json) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO NOTHING`, [this.leagueId, seed.revision, JSON.stringify(seed)]);
      // A concurrent draft start and a bracket update must take the same lock.
      const lobbies = await client.query<LeagueRow & { id: string }>(`SELECT id, revision, state_json FROM ${this.namespace}.leagues
        WHERE state_json->>'phase' = 'setup' AND state_json#>>'{draft,status}' = 'lobby' FOR UPDATE`);
      for (const row of lobbies.rows) {
        const state = stateFrom(row);
        const event = updateLobbyBracket(state, this.now());
        if (event) {
          const league = new PostgresLeagueStore(this.pool, this.namespace, this.now, row.id);
          await league.publish(client, state, event.type, event.at);
        }
      }
      if (!applied.has(7)) {
        // Old binaries cannot safely replace seats once an account spans multiple competitions.
        await client.query(`ALTER TABLE ${this.namespace}.manager_access ADD COLUMN IF NOT EXISTS football_account_id TEXT`);
        await client.query(`UPDATE ${this.namespace}.manager_access SET football_account_id = NULL WHERE football_account_id IS NOT NULL`);
        await client.query(`SET LOCAL search_path TO ${this.namespace}, pg_catalog`);
        for (const statement of platformSchema) await client.query(statement);
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [7, this.now()]);
      }
      if (!applied.has(8)) {
        await client.query(`SET LOCAL search_path TO ${this.namespace}, pg_catalog`);
        for (const statement of seasonDraftSchema) await client.query(statement);
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [8, this.now()]);
      }
      if (!applied.has(9)) {
        await client.query(`SET LOCAL search_path TO ${this.namespace}, pg_catalog`);
        for (const statement of friendSchema) await client.query(statement);
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [9, this.now()]);
      }
      if (!applied.has(10)) {
        await client.query(`SET LOCAL search_path TO ${this.namespace}, pg_catalog`);
        await client.query(archiveSchema);
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [10, this.now()]);
      }
      if (!applied.has(11)) {
        await client.query(`SET LOCAL search_path TO ${this.namespace}, pg_catalog`);
        await client.query(progressSchema);
        await client.query(`INSERT INTO season_progress(season_id,format,picks,rounds,finals)
          SELECT season_id, CASE WHEN state->>'mode'='bracket' THEN 'draft' ELSE 'quick' END,
            json_array_length(state->'picks'), (state->>'rounds')::integer,
            COALESCE(json_array_length(state->'scorebook'->'results'),0)
          FROM (SELECT season_id, state_json::json AS state FROM season_drafts) saved`);
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [11, this.now()]);
      }
      if (!applied.has(12)) {
        await client.query(`SET LOCAL search_path TO ${this.namespace}, pg_catalog`);
        for (const statement of [...memberSchema, ...homeSchema]) await client.query(statement);
        await client.query(`INSERT INTO ${this.namespace}.schema_migrations (version, applied_at) VALUES ($1, $2)`, [12, this.now()]);
      }
      await client.query(`SET LOCAL search_path TO ${this.namespace}, pg_catalog`);
      await client.query(seasonPlanSchema);
      await client.query('COMMIT');
    } catch (error) {
      await rollback(client);
      throw error;
    } finally { client.release(); }
  }

  async listLeagues(): Promise<LeagueSummary[]> {
    const result = await this.pool.query<LeagueSummaryRow>(`SELECT id, state_json->>'name' AS name,
      (state_json->>'fixture')::boolean AS fixture, state_json->>'phase' AS phase,
      (state_json->>'rehearsal')::boolean AS rehearsal, (state_json->>'liveWeek')::integer AS live_week,
      (state_json#>>'{nfl,season}')::integer AS season FROM ${this.namespace}.leagues ORDER BY fixture, name, id`);
    return result.rows.map(leagueSummary);
  }

  async openLeague(id: string): Promise<PostgresLeagueStore | null> {
    const result = await this.pool.query(`SELECT 1 FROM ${this.namespace}.leagues WHERE id = $1`, [id]);
    return result.rowCount ? new PostgresLeagueStore(this.pool, this.namespace, this.now, id) : null;
  }

  async createLeague(state: LeagueState): Promise<PostgresLeagueStore> {
    const result = await this.pool.query(`INSERT INTO ${this.namespace}.leagues (id, revision, state_json)
      VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO NOTHING`, [state.id, state.revision, JSON.stringify(state)]);
    if (!result.rowCount) throw leagueExists();
    return new PostgresLeagueStore(this.pool, this.namespace, this.now, state.id);
  }

  async load(): Promise<LeagueState> {
    const result = await this.pool.query<LeagueRow>(`SELECT revision, state_json FROM ${this.namespace}.leagues WHERE id = $1`, [this.leagueId]);
    return stateFrom(result.rows[0]);
  }

  async envelope(state?: LeagueState, actorId = VIEWER_ID): Promise<LeagueEnvelope> {
    const current = state ?? await this.load();
    return {
      state: getPublicView(current, actorId), viewerId: actorId, serverTime: this.now(),
      capabilities: { fixture: current.fixture, liveProvider: !current.fixture && !current.rehearsal, storage: 'postgres' },
    };
  }

  private async transaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally { client.release(); }
  }

  // Commands and changes to session access all lock this row first. A writer
  // waiting for a revocation or session replacement must see the new identity.
  private write<T>(operation: (client: PoolClient, state: LeagueState) => Promise<T>): Promise<T> {
    return this.transaction(async client => {
      const locked = await client.query<LeagueRow>(`SELECT revision, state_json FROM ${this.namespace}.leagues WHERE id = $1 FOR UPDATE`, [this.leagueId]);
      return operation(client, stateFrom(locked.rows[0]));
    });
  }

  platformTransaction<T>(steps: Steps<T>): Promise<T> {
    return this.transaction(async client => {
      await client.query(`SET LOCAL search_path TO ${this.namespace}, pg_catalog`);
      // Serialize membership changes across API processes without locking football league snapshots.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`howieszn:platform:${this.namespace}`]);
      let step = steps.next();
      while (!step.done) {
        const { sql, values } = step.value;
        const result = await client.query<PlatformRows[number]>(sql, values);
        step = steps.next(result.rows);
      }
      return step.value;
    });
  }

  async createCommissionerSession(sessionHash: string, expiresAt: number): Promise<void> {
    await this.write(async client => {
      const now = this.now();
      if (!sessionHash || !Number.isSafeInteger(expiresAt) || expiresAt <= now) throw invalidSession(VIEWER_ID);
      await client.query(`DELETE FROM ${this.namespace}.commissioner_sessions WHERE league_id = $1 AND expires_at <= $2`, [DEFAULT_LEAGUE_ID, now]);
      await client.query(`INSERT INTO ${this.namespace}.commissioner_sessions (league_id, session_hash, expires_at) VALUES ($1, $2, $3)`,
        [DEFAULT_LEAGUE_ID, sessionHash, expiresAt]);
    });
  }

  private async commissionerExpiry(client: Pool | PoolClient, sessionHash: string): Promise<number | null> {
    // A command in any league must serialize with revocation of this shared sign-in.
    const lock = client === this.pool ? '' : ' FOR SHARE';
    const result = await client.query<{ expires_at: string }>(`SELECT expires_at FROM ${this.namespace}.commissioner_sessions
      WHERE league_id = $1 AND session_hash = $2 AND expires_at > $3${lock}`, [DEFAULT_LEAGUE_ID, sessionHash, this.now()]);
    return result.rows[0] ? integer(result.rows[0].expires_at) : null;
  }

  async commissionerSessionExpiry(sessionHash: string): Promise<number | null> {
    return this.commissionerExpiry(this.pool, sessionHash);
  }

  async endCommissionerSession(sessionHash: string): Promise<void> {
    await this.write(async client => {
      await client.query(`DELETE FROM ${this.namespace}.commissioner_sessions WHERE league_id = $1 AND session_hash = $2`, [DEFAULT_LEAGUE_ID, sessionHash]);
    });
  }

  async issueInvite(managerId: string, inviteHash: string, expiresAt: number, expectedClaimed?: boolean): Promise<void> {
    await this.write(async (client, state) => {
      requireManager(state, managerId);
      if (expectedClaimed !== undefined) checkMembership(await this.accessRows(client, state, this.now()), managerId, expectedClaimed);
      requireGrant(inviteHash, expiresAt, this.now());
      await client.query(`INSERT INTO ${this.namespace}.manager_access (league_id, manager_id, invite_hash, invite_expires_at)
        VALUES ($1, $2, $3, $4) ON CONFLICT (league_id, manager_id) DO UPDATE SET
        invite_hash = excluded.invite_hash, invite_expires_at = excluded.invite_expires_at`,
        [this.leagueId, managerId, inviteHash, expiresAt]);
    });
  }

  async redeemInvite(inviteHash: string, sessionHash: string, expiresAt: number): Promise<string> {
    return (await this.redeemInviteWithStatus(inviteHash, sessionHash, expiresAt)).managerId;
  }

  async redeemInviteWithStatus(inviteHash: string, sessionHash: string, expiresAt: number) {
    return this.write(async (client, state) => {
      const now = this.now();
      requireGrant(sessionHash, expiresAt, now);
      const result = await client.query<Omit<AccessRow, 'invite_expires_at'>>(`SELECT manager_id, claimed, session_expires_at
        FROM ${this.namespace}.manager_access WHERE league_id = $1 AND invite_hash = $2 AND invite_expires_at > $3 FOR UPDATE`,
        [this.leagueId, inviteHash, now]);
      const row = result.rows[0];
      if (!row) throw invalidInvite();
      const managerId = row.manager_id;
      requireManager(state, managerId);
      await client.query(`UPDATE ${this.namespace}.manager_access
        SET claimed = TRUE, invite_hash = NULL, invite_expires_at = NULL,
        passkey_id = NULL, passkey_data = NULL, backup_hash = NULL, football_account_id = NULL,
        session_hash = $1, session_expires_at = $2
        WHERE league_id = $3 AND manager_id = $4`, [sessionHash, expiresAt, this.leagueId, managerId]);
      return { managerId, firstJoin: !hasMembership(state, managerId, row) };
    });
  }

  async lookupAccount(key: AccountLookup): Promise<ManagerAccount | null> {
    const [field, value] = 'passkeyId' in key ? ['passkey_id', key.passkeyId] : ['backup_hash', key.backupHash];
    const result = await this.pool.query<ManagerAccount>(`SELECT league_id, manager_id, passkey_id, passkey_data, backup_hash
      FROM ${this.namespace}.manager_access WHERE ${field} = $1 AND claimed`, [value]);
    return result.rows[0] ?? null;
  }

  async managerAccount(managerId: string, sessionHash: string, edit?: AccountEdit) {
    return this.write(async (client, state) => {
      requireManager(state, managerId);
      const result = await client.query<ManagerAccount>(`SELECT league_id, manager_id, passkey_id, passkey_data, backup_hash
        FROM ${this.namespace}.manager_access WHERE league_id = $1 AND manager_id = $2 AND claimed
        AND session_hash = $3 AND session_expires_at > $4`, [this.leagueId, managerId, sessionHash, this.now()]);
      const row = result.rows[0];
      if (!row) throw invalidSession();
      if (!edit) return row;
      const next = changeAccount(row, edit);
      await client.query(`UPDATE ${this.namespace}.manager_access SET passkey_id = $1, passkey_data = $2, backup_hash = $3
        WHERE league_id = $4 AND manager_id = $5`, [next.passkey_id, next.passkey_data, next.backup_hash, this.leagueId, managerId]);
      return next;
    });
  }

  async resumeAccount(managerId: string, proof: AccountLogin, sessionHash: string, expiresAt: number) {
    await this.write(async (client, state) => {
      requireManager(state, managerId);
      requireGrant(sessionHash, expiresAt, this.now());
      const result = await client.query<ManagerAccount>(`SELECT league_id, manager_id, passkey_id, passkey_data, backup_hash
        FROM ${this.namespace}.manager_access WHERE league_id = $1 AND manager_id = $2 AND claimed`, [this.leagueId, managerId]);
      if (!result.rows[0]) throw invalidLogin();
      const next = changeAccount(result.rows[0], proof);
      await client.query(`UPDATE ${this.namespace}.manager_access SET passkey_id = $1, passkey_data = $2, backup_hash = $3,
        session_hash = $4, session_expires_at = $5 WHERE league_id = $6 AND manager_id = $7`,
        [next.passkey_id, next.passkey_data, next.backup_hash, sessionHash, expiresAt, this.leagueId, managerId]);
    });
  }

  private async sessionActor(client: Pool | PoolClient, sessionHash: string): Promise<string | null> {
    const result = await client.query<{ manager_id: string }>(`SELECT manager_id FROM ${this.namespace}.manager_access
      WHERE league_id = $1 AND session_hash = $2 AND session_expires_at > $3`, [this.leagueId, sessionHash, this.now()]);
    return result.rows[0]?.manager_id ?? null;
  }

  async resolveSession(sessionHash: string): Promise<string | null> {
    return this.sessionActor(this.pool, sessionHash);
  }

  async endSession(sessionHash: string): Promise<boolean> {
    return this.write(async client => {
      const result = await client.query(`UPDATE ${this.namespace}.manager_access SET session_hash = NULL, session_expires_at = NULL
        WHERE league_id = $1 AND session_hash = $2`, [this.leagueId, sessionHash]);
      return result.rowCount === 1;
    });
  }

  async revokeAccess(managerId: string, expectedClaimed?: boolean): Promise<void> {
    await this.write(async (client, state) => {
      requireManager(state, managerId);
      if (expectedClaimed !== undefined) checkMembership(await this.accessRows(client, state, this.now()), managerId, expectedClaimed);
      await client.query(`UPDATE ${this.namespace}.manager_access SET invite_hash = NULL, invite_expires_at = NULL,
        passkey_id = NULL, passkey_data = NULL, backup_hash = NULL, football_account_id = NULL,
        session_hash = NULL, session_expires_at = NULL WHERE league_id = $1 AND manager_id = $2`, [this.leagueId, managerId]);
    });
  }

  private async accessRows(client: Pool | PoolClient, state: LeagueState, now: number): Promise<ManagerAccess[]> {
    const result = await client.query<AccessRow>(`SELECT manager_id, claimed, invite_expires_at, session_expires_at, (passkey_id IS NOT NULL OR backup_hash IS NOT NULL) AS has_login
      FROM ${this.namespace}.manager_access WHERE league_id = $1`, [this.leagueId]);
    return accessSummary(state, result.rows, now);
  }

  async accessList(): Promise<ManagerAccess[]> {
    return this.accessRows(this.pool, await this.load(), this.now());
  }

  private async groupRow(client: Pool | PoolClient): Promise<GroupInviteRow | undefined> {
    const result = await client.query<GroupInviteRow>(`SELECT invite_hash, expires_at FROM ${this.namespace}.group_invites
      WHERE league_id = $1`, [this.leagueId]);
    return result.rows[0];
  }

  async groupInviteHash(): Promise<string | null> {
    const row = await this.groupRow(this.pool);
    return row && integer(row.expires_at) > this.now() ? row.invite_hash : null;
  }

  async groupMembership(hash?: string): Promise<{ group: GroupInfo; access: ManagerAccess[] }> {
    return this.write(async (client, state) => {
      const now = this.now();
      const access = await this.accessRows(client, state, now);
      return { group: groupStatus(state, access, await this.groupRow(client), now, hash), access };
    });
  }

  async issueGroupInvite(hash: string, expiresAt: number): Promise<void> {
    await this.write(async (client, state) => {
      const now = this.now();
      requireGrant(hash, expiresAt, now);
      requireOpening(groupStatus(state, await this.accessRows(client, state, now), undefined, now));
      await client.query(`INSERT INTO ${this.namespace}.group_invites (league_id, invite_hash, expires_at) VALUES ($1, $2, $3)
        ON CONFLICT (league_id) DO UPDATE SET invite_hash = excluded.invite_hash, expires_at = excluded.expires_at`,
        [this.leagueId, hash, expiresAt]);
    });
  }

  async revokeGroupInvite(): Promise<void> {
    await this.write(async client => {
      await client.query(`DELETE FROM ${this.namespace}.group_invites WHERE league_id = $1`, [this.leagueId]);
    });
  }

  async redeemGroupInvite(hash: string, name: string, sessionHash: string, expiresAt: number) {
    return this.write(async (client, state) => {
      const now = this.now();
      requireGrant(sessionHash, expiresAt, now);
      const access = await this.accessRows(client, state, now);
      const result = claimSpot(state, access, await this.groupRow(client), now, hash, name);
      await client.query(`INSERT INTO ${this.namespace}.manager_access (league_id, manager_id, claimed, session_hash, session_expires_at)
        VALUES ($1, $2, TRUE, $3, $4) ON CONFLICT (league_id, manager_id) DO UPDATE SET
        claimed = TRUE, invite_hash = NULL, invite_expires_at = NULL,
        passkey_id = NULL, passkey_data = NULL, backup_hash = NULL, football_account_id = NULL,
        session_hash = excluded.session_hash, session_expires_at = excluded.session_expires_at`,
        [this.leagueId, result.managerId, sessionHash, expiresAt]);
      await this.publish(client, state, 'manager.join', now);
      return result;
    });
  }

  private async publish(client: PoolClient, state: LeagueState, type: string, now: number) {
    const update = await client.query(`UPDATE ${this.namespace}.leagues SET revision = $1, state_json = $2::jsonb WHERE id = $3 AND revision = $4`,
      [state.revision, JSON.stringify(state), this.leagueId, state.revision - 1]);
    if (update.rowCount !== 1) throw new Error('The locked league snapshot changed unexpectedly.');
    await client.query(`INSERT INTO ${this.namespace}.events (league_id, revision, type, summary, created_at) VALUES ($1, $2, $3, $4, $5)`,
      [this.leagueId, state.revision, type, publicSummary(type, state.rules.draftDestination, state.liveWeek), now]);
  }

  async hasReceipt(actorId: string, commandId: string) {
    const result = await this.pool.query(`SELECT 1 FROM ${this.namespace}.command_receipts WHERE league_id = $1 AND command_id = $2`,
      [this.leagueId, receiptKey(actorId, commandId)]);
    return !!result.rowCount;
  }

  async command(request: CommandRequest, actorId = VIEWER_ID, sessionHash?: string,
    checkSchedule?: () => void, readDraftReady?: () => ReadonlySet<string>): Promise<CommandResult> {
    const hash = commandHash(request.command);
    const key = receiptKey(actorId, request.commandId);
    return this.write(async (client, current) => {
      if (actorId === VIEWER_ID) {
        if (sessionHash !== undefined && await this.commissionerExpiry(client, sessionHash) === null) throw invalidSession(actorId);
      } else {
        if (!sessionHash || await this.sessionActor(client, sessionHash) !== actorId) throw invalidSession();
        requireManager(current, actorId);
      }
      // Check the actor's receipt before checking stale revisions.
      const receipt = await client.query<ReceiptRow>(`SELECT payload_hash, revision FROM ${this.namespace}.command_receipts WHERE league_id = $1 AND command_id = $2`, [this.leagueId, key]);
      const previous = receipt.rows[0];
      if (previous) {
        if (previous.payload_hash !== hash) throw new RequestError(409, 'IDEMPOTENCY_CONFLICT', 'This command ID was already used for a different action.');
        const envelope = await this.envelope(current, actorId);
        return { envelope: { ...envelope, duplicate: true, committedRevision: integer(previous.revision) }, changed: false };
      }
      verifyCommandRevision(current, request, actorId);
      checkSchedule?.();
      const commandTime = this.now();
      const next = applyCommand(current, request.command, { actorId, now: commandTime, draftReady: readDraftReady?.() });
      if (next.managers.length !== current.managers.length) {
        // The league row lock also serializes issuing and redeeming invitations.
        const active = await client.query(`SELECT 1 FROM ${this.namespace}.manager_access
          WHERE league_id = $1 AND (invite_expires_at > $2 OR session_expires_at > $2) LIMIT 1`,
          [this.leagueId, commandTime]);
        if (active.rows.length) throw managerAccessActive();
      }
      const changed = next.revision !== current.revision;
      if (changed) await this.publish(client, next, request.command.type, commandTime);
      // The internal poller may deliver the same scoreboard all day. Persist
      // receipts for actual feed changes and every user command.
      if (changed || request.command.type !== 'nfl.sync') {
        await client.query(`INSERT INTO ${this.namespace}.command_receipts (league_id, command_id, payload_hash, revision, created_at) VALUES ($1, $2, $3, $4, $5)`, [this.leagueId, key, hash, next.revision, commandTime]);
      }
      const envelope = await this.envelope(next, actorId);
      return { envelope: { ...envelope, duplicate: false, committedRevision: next.revision }, changed };
    });
  }

  async events(since: number, limit = 200): Promise<{ events: PublicEvent[]; revision: number; truncated: boolean }> {
    const client = await this.pool.connect();
    try {
      // The cursor page and advertised revision must describe one database snapshot.
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const page = await client.query<EventRow>(`SELECT revision, type, summary, created_at AS at FROM ${this.namespace}.events WHERE league_id = $1 AND revision > $2 ORDER BY revision LIMIT $3`, [this.leagueId, since, limit + 1]);
      const league = await client.query<{ revision: string }>(`SELECT revision FROM ${this.namespace}.leagues WHERE id = $1`, [this.leagueId]);
      if (!league.rows[0]) throw new Error('PostgreSQL league is missing.');
      const events = page.rows.slice(0, limit).map(row => ({ ...row, revision: integer(row.revision), at: integer(row.at) }));
      const revision = integer(league.rows[0].revision);
      await client.query('COMMIT');
      return { events, revision, truncated: page.rows.length > limit };
    } catch (error) {
      await rollback(client);
      throw error;
    } finally { client.release(); }
  }

  async close(): Promise<void> { if (this.ownsPool) await this.pool.end(); }
}

function stateFrom(row: LeagueRow | undefined): LeagueState {
  if (!row) throw new Error('PostgreSQL league is missing.');
  if (row.state_json.revision !== integer(row.revision)) throw new Error('PostgreSQL league revision does not match its snapshot.');
  return row.state_json;
}

async function rollback(client: PoolClient): Promise<void> {
  try { await client.query('ROLLBACK'); } catch { /* Preserve the original failure. */ }
}
