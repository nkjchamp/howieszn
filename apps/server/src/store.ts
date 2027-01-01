import { changeAccount, invalidLogin, type AccountLookup, type AccountEdit, type AccountLogin, type ManagerAccount } from './manager-account.ts';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { applyCommand, createFixtureLeague, DEFAULT_BENCH_SPOTS, getPublicView, upgradeLobbyBracket } from '@howieszn/domain';
import type { LeagueState } from '@howieszn/domain';
import { canonical, MAX_COMMAND_ID_LENGTH, RequestError } from './validation.ts';
import type { CommandRequest } from './validation.ts';
import type { CommandResult, GroupInfo, LeagueSummary, ManagerAccess } from './storage.ts';
import { checkMembership, claimSpot, groupStatus, requireOpening, type GroupInviteRow } from './group-invites.ts';
import { memberSchema } from './member-login.ts';
import { homeSchema, platformSchema, seasonDraftSchema, seasonPlanSchema, friendSchema, archiveSchema, progressSchema, type Steps, type PlatformRows } from './platform-db.ts';

export const VIEWER_ID = 'alex';

const independentEdits = new Set(['draft.assign', 'lineup.set', 'rehearsal.ready']);

// Called inside the write lock, after session and command receipt checks.
// Before simulated kickoff, these edits can only touch the actor's own teams.
// Require a complete, contiguous audit trail of edits by *other* managers.
// Every command still runs the normal ownership, eligibility and lock checks.
export function verifyCommandRevision(current: LeagueState, request: CommandRequest, actorId: string) {
  const { expectedRevision, command } = request;
  if (expectedRevision === current.revision) return;
  const gap = current.revision - expectedRevision;
  if (current.rehearsal && current.phase === 'active' && !current.games.some(g => g.round === current.round)
      && independentEdits.has(command.type) && gap > 0 && gap <= current.audit.length) {
    const later = current.audit.slice(-gap);
    if (later.every((event, i) => event.revision === expectedRevision + i + 1 &&
      event.actorId !== actorId && independentEdits.has(event.type))) return;
  }
  throw new RequestError(409, 'REVISION_CONFLICT', 'The league changed. Review its current state before trying again.',
    { expectedRevision, actualRevision: current.revision });
}

// Only a newly seeded demo gets the current defaults. Stored leagues and
// explicitly supplied fixtures retain their original draft length.
export function newDemoLeague(id: string, now: number) {
  const demo = createFixtureLeague({ id, now });
  demo.rules.benchSpots = DEFAULT_BENCH_SPOTS;
  return demo;
}

// The original preview league remains the home of the shared commissioner sign-in.
export const DEFAULT_LEAGUE_ID = 'demo-league';
export interface PublicEvent { revision: number; type: string; summary: string; at: number }
export interface LeagueEnvelope {
  state: LeagueState;
  viewerId: string;
  serverTime: number;
  capabilities: { fixture: boolean; liveProvider: boolean; storage: 'sqlite' | 'postgres' };
}
export interface CommandEnvelope extends LeagueEnvelope { duplicate: boolean; committedRevision: number }

export interface LeagueSummaryRow {
  id: string;
  name: string;
  phase: LeagueState['phase'];
  fixture: number | boolean;
  rehearsal: number | boolean | null;
  live_week: number | null;
  season: number | null;
}

export function leagueSummary(row: LeagueSummaryRow): LeagueSummary {
  const { id, name, phase, fixture, rehearsal, season } = row;
  return { id, name, phase, fixture: Boolean(fixture), ...(rehearsal && { rehearsal: true }), ...(row.live_week === 16 && { liveWeek: 16 }), ...(season == null ? {} : { season }) };
}

export function leagueExists(): RequestError {
  return new RequestError(409, 'LEAGUE_EXISTS', 'This league already exists.');
}

// Pairings are visible to everyone. Record a revision so reconnecting clients
// see the change and old commands keep their original receipt revisions.
export function updateLobbyBracket(state: LeagueState, now: number): PublicEvent | null {
  if (!upgradeLobbyBracket(state)) return null;
  const revision = ++state.revision;
  const type = 'bracket.updated';
  const event = { revision, type, at: now, summary: publicSummary(type, state.rules.draftDestination, state.liveWeek) };
  state.audit.push({ ...event, id: state.id + '-event-' + revision, actorId: 'system' });
  return event;
}

// Legacy Alex receipts keep their original keys. The HTTP contract limits command
// IDs to 160 characters, so a longer JSON tuple cannot alias any legacy ID.
export function receiptKey(actorId: string, commandId: string): string {
  if (commandId.length > MAX_COMMAND_ID_LENGTH) throw new RequestError(400, 'INVALID_REQUEST', 'Command ID is too long.');
  return actorId === VIEWER_ID ? commandId : JSON.stringify([actorId, commandId]).padStart(MAX_COMMAND_ID_LENGTH + 1, '#');
}

// The fetched field is an input from the provider. A retry only carries the
// original commissioner request and must work even if that provider is down.
export function commandHash(command: CommandRequest['command']): string {
  const payload = command.type === 'nfl.refresh' ? { type: command.type } : command;
  return createHash('sha256').update(canonical(payload)).digest('hex');
}

function eligibleManagers(state: LeagueState) {
  return state.managers.filter(manager => !manager.commissioner && manager.id !== VIEWER_ID
    && state.teams.some(team => team.managerId === manager.id));
}
export function requireManager(state: LeagueState, managerId: string): void {
  if (!eligibleManagers(state).some(manager => manager.id === managerId)) {
    throw new RequestError(400, 'INVALID_MANAGER', 'Choose a non-commissioner manager in this league.');
  }
}
export function requireGrant(hash: string, expiresAt: number, now: number): void {
  if (!hash || !Number.isSafeInteger(expiresAt) || expiresAt <= now) {
    throw new RequestError(400, 'INVALID_INVITE', 'Access must have a valid token and a future expiration.');
  }
}
export function invalidInvite(): RequestError {
  return new RequestError(400, 'INVALID_INVITE', 'This invitation is invalid or has expired.');
}
export function managerAccessActive(): RequestError {
  return new RequestError(409, 'MANAGER_ACCESS_ACTIVE', 'Keep the current manager count or revoke active invitations and sessions in Manager access before changing it.');
}
export function invalidSession(actorId?: string): RequestError {
  return new RequestError(401, 'INVALID_SESSION', actorId === VIEWER_ID
    ? 'Your commissioner session has ended. Sign in again.'
    : 'Your manager session is no longer active. Ask the commissioner for a new invitation.');
}

export interface AccessRow {
  manager_id: string;
  claimed: number | boolean;
  has_login?: number | boolean;
  invite_expires_at: number | string | null;
  session_expires_at: number | string | null;
}
// Older revocations deleted the row, but a manager with draft history
// (including private queues) still owns that spot. Demo actions can be simulated.
export function hasMembership(state: LeagueState, id: string, row?: Pick<AccessRow, 'claimed' | 'session_expires_at'>) {
  if (row?.claimed || row?.session_expires_at) return true;
  return !state.fixture && (state.audit.some(event => event.actorId === id)
    || state.teams.some(team => team.managerId === id && state.draft.queues[team.id]?.length));
}
export function accessSummary(state: LeagueState, rows: AccessRow[], now: number): ManagerAccess[] {
  function active(value: number | string | null | undefined) {
    return value != null && Number(value) > now ? Number(value) : null;
  }
  return eligibleManagers(state).map(({ id }) => {
    const row = rows.find(entry => entry.manager_id === id);
    const membership = state.fixture ? {} : { claimed: hasMembership(state, id, row) };
    return { managerId: id, ...(row?.has_login && { hasLogin: true as const }), inviteExpiresAt: active(row?.invite_expires_at), sessionExpiresAt: active(row?.session_expires_at), ...membership };
  });
}

export class LeagueStore {
  readonly db: DatabaseSync;
  readonly now: () => number;
  private readonly leagueId: string;
  private readonly ownsDatabase: boolean;

  constructor(dbPath: string | { store: LeagueStore; id: string }, options: { now?: () => number; seed?: LeagueState } = {}) {
    this.ownsDatabase = typeof dbPath === 'string';
    if (typeof dbPath !== 'string') {
      this.db = dbPath.store.db;
      this.now = dbPath.store.now;
      this.leagueId = dbPath.id;
      return;
    }
    this.leagueId = DEFAULT_LEAGUE_ID;
    if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
    this.now = options.now ?? Date.now;
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    // Check the version under the migration lock so a second startup cannot reapply v7.
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const version = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
      if (version.user_version > 12) throw new Error('Local database schema is newer than this application.');
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS leagues (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, state_json TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS command_receipts (
          league_id TEXT NOT NULL, command_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
          revision INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (league_id, command_id)
        );
        CREATE TABLE IF NOT EXISTS events (
          seq INTEGER PRIMARY KEY AUTOINCREMENT, league_id TEXT NOT NULL, revision INTEGER NOT NULL,
          type TEXT NOT NULL, summary TEXT NOT NULL, created_at INTEGER NOT NULL,
          UNIQUE (league_id, revision)
        );
        CREATE TABLE IF NOT EXISTS manager_access (
          league_id TEXT NOT NULL REFERENCES leagues(id), manager_id TEXT NOT NULL,
          invite_hash TEXT, invite_expires_at INTEGER, session_hash TEXT, session_expires_at INTEGER,
          PRIMARY KEY (league_id, manager_id), UNIQUE (league_id, invite_hash), UNIQUE (league_id, session_hash)
        );
        CREATE TABLE IF NOT EXISTS commissioner_sessions (
          league_id TEXT NOT NULL REFERENCES leagues(id), session_hash TEXT NOT NULL, expires_at INTEGER NOT NULL,
          PRIMARY KEY (league_id, session_hash)
        );
      `);
      this.db.exec(`CREATE TABLE IF NOT EXISTS group_invites (
        league_id TEXT PRIMARY KEY REFERENCES leagues(id), invite_hash TEXT NOT NULL, expires_at INTEGER NOT NULL
      )`);
      if (!this.db.prepare("SELECT 1 FROM pragma_table_info('manager_access') WHERE name = 'claimed'").get()) {
        // V4 sign-out left both hashes null. A pending invitation alone does
        // not establish membership, so those spots stay held until expiry.
        this.db.exec(`ALTER TABLE manager_access ADD COLUMN claimed INTEGER NOT NULL DEFAULT 0;
          UPDATE manager_access SET claimed = 1 WHERE session_hash IS NOT NULL OR invite_hash IS NULL;`);
      }
      if (!this.db.prepare("SELECT 1 FROM pragma_table_info('manager_access') WHERE name = 'passkey_id'").get()) {
        this.db.exec(`ALTER TABLE manager_access ADD COLUMN passkey_id TEXT;
          ALTER TABLE manager_access ADD COLUMN passkey_data TEXT;
          ALTER TABLE manager_access ADD COLUMN backup_hash TEXT;
          CREATE UNIQUE INDEX manager_passkey ON manager_access(passkey_id);
          CREATE UNIQUE INDEX manager_backup ON manager_access(backup_hash);`);
      }
      if (version.user_version < 7) {
        // Earlier binaries can replace a seat without detaching a previous account.
        if (!this.db.prepare("SELECT 1 FROM pragma_table_info('manager_access') WHERE name = 'football_account_id'").get()) {
          this.db.exec('ALTER TABLE manager_access ADD COLUMN football_account_id TEXT');
        } else {
          this.db.exec('UPDATE manager_access SET football_account_id = NULL WHERE football_account_id IS NOT NULL');
        }
        for (const statement of platformSchema) this.db.exec(statement);
      }
      if (version.user_version < 8) for (const statement of seasonDraftSchema) this.db.exec(statement);
      if (version.user_version < 9) for (const statement of friendSchema) this.db.exec(statement);
      if (version.user_version < 10) this.db.exec(archiveSchema);
      if (version.user_version < 11) {
        this.db.exec(progressSchema);
        this.db.exec(`INSERT INTO season_progress(season_id,format,picks,rounds,finals)
          SELECT season_id, CASE WHEN state_json->>'mode'='bracket' THEN 'draft' ELSE 'quick' END,
            json_array_length(state_json,'$.picks'), json_extract(state_json,'$.rounds'),
            COALESCE(json_array_length(state_json,'$.scorebook.results'),0)
          FROM season_drafts`);
      }
      // Preserve existing fixture history and explicit settings when adding correction defaults.
      const rows = this.db.prepare(`SELECT id, state_json FROM leagues
        WHERE json_extract(state_json, '$.fixture') = 1
        AND json_type(state_json, '$.rules.correctionWindowHours') IS NULL`).all() as unknown as { id: string; state_json: string }[];
      for (const row of rows) {
        const state = JSON.parse(row.state_json) as LeagueState;
        if (addCorrectionDefault(state)) this.db.prepare('UPDATE leagues SET state_json = ? WHERE id = ?').run(JSON.stringify(state), row.id);
      }
      if (!this.db.prepare('SELECT id FROM leagues WHERE id = ?').get(this.leagueId)) {
        const seed = structuredClone(options.seed ?? newDemoLeague(this.leagueId, this.now()));
        addCorrectionDefault(seed);
        this.db.prepare('INSERT INTO leagues (id, revision, state_json) VALUES (?, ?, ?)').run(this.leagueId, seed.revision, JSON.stringify(seed));
      }
      const lobbies = this.db.prepare(`SELECT id, state_json FROM leagues
        WHERE json_extract(state_json, '$.phase') = 'setup' AND json_extract(state_json, '$.draft.status') = 'lobby'`)
        .all() as unknown as { id: string; state_json: string }[];
      for (const row of lobbies) {
        const state = JSON.parse(row.state_json) as LeagueState;
        const event = updateLobbyBracket(state, this.now());
        if (event) {
          const league = new LeagueStore({ store: this, id: row.id });
          league.publish(state, event.type, event.at);
        }
      }
      if (version.user_version < 12) {
        for (const statement of [...memberSchema, ...homeSchema]) this.db.exec(statement);
      }
      this.db.exec(seasonPlanSchema);
      this.db.exec('PRAGMA user_version = 12; COMMIT;');
    } catch (error) { this.db.exec('ROLLBACK'); this.db.close(); throw error; }
  }
  listLeagues(): LeagueSummary[] {
    const rows = this.db.prepare(`SELECT id, json_extract(state_json, '$.name') AS name,
      json_extract(state_json, '$.fixture') AS fixture, json_extract(state_json, '$.phase') AS phase,
      json_extract(state_json, '$.rehearsal') AS rehearsal, json_extract(state_json, '$.liveWeek') AS live_week,
      json_extract(state_json, '$.nfl.season') AS season FROM leagues ORDER BY fixture, name, id`).all();
    return (rows as unknown as LeagueSummaryRow[]).map(leagueSummary);
  }
  openLeague(id: string): LeagueStore | null {
    if (!this.db.prepare('SELECT 1 FROM leagues WHERE id = ?').get(id)) return null;
    return new LeagueStore({ store: this, id });
  }
  createLeague(state: LeagueState): LeagueStore {
    const result = this.db.prepare('INSERT INTO leagues (id, revision, state_json) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING')
      .run(state.id, state.revision, JSON.stringify(state));
    if (!result.changes) throw leagueExists();
    return new LeagueStore({ store: this, id: state.id });
  }
  load(): LeagueState {
    const row = this.db.prepare('SELECT state_json FROM leagues WHERE id = ?').get(this.leagueId) as { state_json: string } | undefined;
    if (!row) throw new Error('Local league is missing.');
    return JSON.parse(row.state_json) as LeagueState;
  }
  envelope(state = this.load(), actorId = VIEWER_ID): LeagueEnvelope {
    return { state: getPublicView(state, actorId), viewerId: actorId, serverTime: this.now(), capabilities: { fixture: state.fixture, liveProvider: !state.fixture && !state.rehearsal, storage: 'sqlite' } };
  }
  private transaction<T>(operation: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      this.db.exec('COMMIT');
      return result;
    } catch (error) { try { this.db.exec('ROLLBACK'); } catch { /* Preserve the original transaction failure. */ } throw error; }
  }
  private write<T>(operation: (state: LeagueState) => T): T {
    return this.transaction(() => operation(this.load()));
  }
  platformTransaction<T>(steps: Steps<T>): T {
    return this.transaction(() => {
      let step = steps.next();
      while (!step.done) {
        const { sql, values } = step.value;
        // SQLite treats $1, $2, ... as names, including repeated and out-of-order parameters.
        const params = Object.fromEntries(values.map((value, index) => [`$${index + 1}`, value]));
        step = steps.next(this.db.prepare(sql).all(params) as PlatformRows);
      }
      return step.value;
    });
  }
  createCommissionerSession(sessionHash: string, expiresAt: number): void {
    this.write(() => {
      const now = this.now();
      if (!sessionHash || !Number.isSafeInteger(expiresAt) || expiresAt <= now) throw invalidSession(VIEWER_ID);
      this.db.prepare('DELETE FROM commissioner_sessions WHERE league_id = ? AND expires_at <= ?').run(DEFAULT_LEAGUE_ID, now);
      this.db.prepare('INSERT INTO commissioner_sessions (league_id, session_hash, expires_at) VALUES (?, ?, ?)')
        .run(DEFAULT_LEAGUE_ID, sessionHash, expiresAt);
    });
  }
  commissionerSessionExpiry(sessionHash: string): number | null {
    const row = this.db.prepare(`SELECT expires_at FROM commissioner_sessions
      WHERE league_id = ? AND session_hash = ? AND expires_at > ?`).get(DEFAULT_LEAGUE_ID, sessionHash, this.now());
    return row ? row.expires_at as number : null;
  }
  endCommissionerSession(sessionHash: string): void {
    this.write(() => {
      this.db.prepare('DELETE FROM commissioner_sessions WHERE league_id = ? AND session_hash = ?').run(DEFAULT_LEAGUE_ID, sessionHash);
    });
  }
  issueInvite(managerId: string, inviteHash: string, expiresAt: number, expectedClaimed?: boolean): void {
    this.write(state => {
      requireManager(state, managerId);
      if (expectedClaimed !== undefined) checkMembership(this.accessRows(state, this.now()), managerId, expectedClaimed);
      requireGrant(inviteHash, expiresAt, this.now());
      this.db.prepare(`INSERT INTO manager_access (league_id, manager_id, invite_hash, invite_expires_at)
        VALUES (?, ?, ?, ?) ON CONFLICT (league_id, manager_id) DO UPDATE SET
        invite_hash = excluded.invite_hash, invite_expires_at = excluded.invite_expires_at`)
        .run(this.leagueId, managerId, inviteHash, expiresAt);
    });
  }
  redeemInvite(inviteHash: string, sessionHash: string, expiresAt: number): string {
    return this.redeemInviteWithStatus(inviteHash, sessionHash, expiresAt).managerId;
  }
  redeemInviteWithStatus(inviteHash: string, sessionHash: string, expiresAt: number) {
    return this.write(state => {
      const now = this.now();
      requireGrant(sessionHash, expiresAt, now);
      const row = this.db.prepare(`SELECT manager_id, claimed, session_expires_at FROM manager_access
        WHERE league_id = ? AND invite_hash = ? AND invite_expires_at > ?`)
        .get(this.leagueId, inviteHash, now) as unknown as Omit<AccessRow, 'invite_expires_at'> | undefined;
      if (!row) throw invalidInvite();
      const managerId = row.manager_id;
      requireManager(state, managerId);
      this.db.prepare(`UPDATE manager_access SET claimed = 1, invite_hash = NULL, invite_expires_at = NULL,
        passkey_id = NULL, passkey_data = NULL, backup_hash = NULL, football_account_id = NULL,
        session_hash = ?, session_expires_at = ? WHERE league_id = ? AND manager_id = ?`)
        .run(sessionHash, expiresAt, this.leagueId, managerId);
      return { managerId, firstJoin: !hasMembership(state, managerId, row) };
    });
  }
  lookupAccount(key: AccountLookup): ManagerAccount | null {
    const [field, value] = 'passkeyId' in key ? ['passkey_id', key.passkeyId] : ['backup_hash', key.backupHash];
    return this.db.prepare(`SELECT league_id, manager_id, passkey_id, passkey_data, backup_hash FROM manager_access
      WHERE ${field} = ? AND claimed = 1`).get(value) as unknown as ManagerAccount ?? null;
  }

  managerAccount(managerId: string, sessionHash: string, edit?: AccountEdit) {
    return this.write(state => {
      requireManager(state, managerId);
      const row = this.db.prepare(`SELECT league_id, manager_id, passkey_id, passkey_data, backup_hash FROM manager_access
        WHERE league_id = ? AND manager_id = ? AND claimed = 1 AND session_hash = ? AND session_expires_at > ?`)
        .get(this.leagueId, managerId, sessionHash, this.now()) as unknown as ManagerAccount;
      if (!row) throw invalidSession();
      if (!edit) return row;
      const next = changeAccount(row, edit);
      this.db.prepare(`UPDATE manager_access SET passkey_id = ?, passkey_data = ?, backup_hash = ?
        WHERE league_id = ? AND manager_id = ?`).run(next.passkey_id, next.passkey_data, next.backup_hash, this.leagueId, managerId);
      return next;
    });
  }

  resumeAccount(managerId: string, proof: AccountLogin, sessionHash: string, expiresAt: number) {
    this.write(state => {
      requireManager(state, managerId);
      requireGrant(sessionHash, expiresAt, this.now());
      const row = this.db.prepare(`SELECT league_id, manager_id, passkey_id, passkey_data, backup_hash FROM manager_access
        WHERE league_id = ? AND manager_id = ? AND claimed = 1`).get(this.leagueId, managerId) as unknown as ManagerAccount;
      if (!row) throw invalidLogin();
      const next = changeAccount(row, proof);
      this.db.prepare(`UPDATE manager_access SET passkey_id = ?, passkey_data = ?, backup_hash = ?,
        session_hash = ?, session_expires_at = ? WHERE league_id = ? AND manager_id = ?`)
        .run(next.passkey_id, next.passkey_data, next.backup_hash, sessionHash, expiresAt, this.leagueId, managerId);
    });
  }

  resolveSession(sessionHash: string): string | null {
    const row = this.db.prepare(`SELECT manager_id FROM manager_access
      WHERE league_id = ? AND session_hash = ? AND session_expires_at > ?`).get(this.leagueId, sessionHash, this.now());
    return row ? row.manager_id as string : null;
  }
  endSession(sessionHash: string): boolean {
    return this.write(() => this.db.prepare(`UPDATE manager_access SET session_hash = NULL, session_expires_at = NULL
      WHERE league_id = ? AND session_hash = ?`).run(this.leagueId, sessionHash).changes === 1);
  }
  revokeAccess(managerId: string, expectedClaimed?: boolean): void {
    this.write(state => {
      requireManager(state, managerId);
      if (expectedClaimed !== undefined) checkMembership(this.accessRows(state, this.now()), managerId, expectedClaimed);
      this.db.prepare(`UPDATE manager_access SET invite_hash = NULL, invite_expires_at = NULL,
        passkey_id = NULL, passkey_data = NULL, backup_hash = NULL, football_account_id = NULL,
        session_hash = NULL, session_expires_at = NULL WHERE league_id = ? AND manager_id = ?`).run(this.leagueId, managerId);
    });
  }
  private accessRows(state: LeagueState, now: number): ManagerAccess[] {
    const rows = this.db.prepare('SELECT manager_id, claimed, invite_expires_at, session_expires_at, (passkey_id IS NOT NULL OR backup_hash IS NOT NULL) AS has_login FROM manager_access WHERE league_id = ?').all(this.leagueId);
    return accessSummary(state, rows as unknown as AccessRow[], now);
  }
  accessList(): ManagerAccess[] {
    return this.accessRows(this.load(), this.now());
  }
  private groupRow(): GroupInviteRow | undefined {
    return this.db.prepare('SELECT invite_hash, expires_at FROM group_invites WHERE league_id = ?').get(this.leagueId) as unknown as GroupInviteRow | undefined;
  }
  groupInviteHash(): string | null {
    const row = this.groupRow();
    return row && Number(row.expires_at) > this.now() ? row.invite_hash : null;
  }
  groupMembership(hash?: string): { group: GroupInfo; access: ManagerAccess[] } {
    return this.write(state => {
      const now = this.now();
      const access = this.accessRows(state, now);
      return { group: groupStatus(state, access, this.groupRow(), now, hash), access };
    });
  }
  issueGroupInvite(hash: string, expiresAt: number): void {
    this.write(state => {
      const now = this.now();
      requireGrant(hash, expiresAt, now);
      requireOpening(groupStatus(state, this.accessRows(state, now), undefined, now));
      this.db.prepare(`INSERT INTO group_invites (league_id, invite_hash, expires_at) VALUES (?, ?, ?)
        ON CONFLICT (league_id) DO UPDATE SET invite_hash = excluded.invite_hash, expires_at = excluded.expires_at`)
        .run(this.leagueId, hash, expiresAt);
    });
  }
  revokeGroupInvite(): void {
    this.write(() => {
      this.db.prepare('DELETE FROM group_invites WHERE league_id = ?').run(this.leagueId);
    });
  }
  redeemGroupInvite(hash: string, name: string, sessionHash: string, expiresAt: number) {
    return this.write(state => {
      const now = this.now();
      requireGrant(sessionHash, expiresAt, now);
      const access = this.accessRows(state, now);
      const result = claimSpot(state, access, this.groupRow(), now, hash, name);
      this.db.prepare(`INSERT INTO manager_access (league_id, manager_id, claimed, session_hash, session_expires_at)
        VALUES (?, ?, 1, ?, ?) ON CONFLICT (league_id, manager_id) DO UPDATE SET
        claimed = 1, invite_hash = NULL, invite_expires_at = NULL,
        passkey_id = NULL, passkey_data = NULL, backup_hash = NULL, football_account_id = NULL,
        session_hash = excluded.session_hash, session_expires_at = excluded.session_expires_at`)
        .run(this.leagueId, result.managerId, sessionHash, expiresAt);
      this.publish(state, 'manager.join', now);
      return result;
    });
  }
  private publish(state: LeagueState, type: string, now: number) {
    const update = this.db.prepare('UPDATE leagues SET revision = ?, state_json = ? WHERE id = ? AND revision = ?')
      .run(state.revision, JSON.stringify(state), this.leagueId, state.revision - 1);
    if (update.changes !== 1) throw new Error('The locked league snapshot changed unexpectedly.');
    this.db.prepare('INSERT INTO events (league_id, revision, type, summary, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(this.leagueId, state.revision, type, publicSummary(type, state.rules.draftDestination, state.liveWeek), now);
  }
  hasReceipt(actorId: string, commandId: string) {
    return !!this.db.prepare('SELECT 1 FROM command_receipts WHERE league_id = ? AND command_id = ?')
      .get(this.leagueId, receiptKey(actorId, commandId));
  }
  command(request: CommandRequest, actorId = VIEWER_ID, sessionHash?: string,
    checkSchedule?: () => void, readDraftReady?: () => ReadonlySet<string>): CommandResult {
    const hash = commandHash(request.command);
    const key = receiptKey(actorId, request.commandId);
    return this.write(current => {
      if (actorId === VIEWER_ID) {
        if (sessionHash !== undefined && this.commissionerSessionExpiry(sessionHash) === null) throw invalidSession(actorId);
      } else {
        if (!sessionHash || this.resolveSession(sessionHash) !== actorId) throw invalidSession();
        requireManager(current, actorId);
      }
      const previous = this.db.prepare('SELECT payload_hash, revision FROM command_receipts WHERE league_id = ? AND command_id = ?').get(this.leagueId, key) as { payload_hash: string; revision: number } | undefined;
      if (previous) {
        if (previous.payload_hash !== hash) throw new RequestError(409, 'IDEMPOTENCY_CONFLICT', 'This command ID was already used for a different action.');
        const envelope = this.envelope(current, actorId);
        return { envelope: { ...envelope, duplicate: true, committedRevision: previous.revision }, changed: false };
      }
      verifyCommandRevision(current, request, actorId);
      checkSchedule?.();
      const commandTime = this.now();
      const next = applyCommand(current, request.command, { actorId, now: commandTime, draftReady: readDraftReady?.() });
      // Invitations and sessions can change without advancing the league revision.
      // Check them within the same BEGIN IMMEDIATE as the proposed seat change.
      if (next.managers.length !== current.managers.length) {
        const active = this.db.prepare(`SELECT 1 FROM manager_access
          WHERE league_id = ? AND (invite_expires_at > ? OR session_expires_at > ?) LIMIT 1`)
          .get(this.leagueId, commandTime, commandTime);
        if (active) throw managerAccessActive();
      }
      const changed = next.revision !== current.revision;
      if (changed) this.publish(next, request.command.type, commandTime);
      // The internal poller may deliver the same scoreboard all day. Persist
      // receipts for actual feed changes and every user command.
      if (changed || request.command.type !== 'nfl.sync') {
        this.db.prepare('INSERT INTO command_receipts (league_id, command_id, payload_hash, revision, created_at) VALUES (?, ?, ?, ?, ?)').run(this.leagueId, key, hash, next.revision, this.now());
      }
      const envelope = this.envelope(next, actorId);
      return { envelope: { ...envelope, duplicate: false, committedRevision: next.revision }, changed };
    });
  }
  events(since: number, limit = 200): { events: PublicEvent[]; revision: number; truncated: boolean } {
    const rows = this.db.prepare('SELECT revision, type, summary, created_at AS at FROM events WHERE league_id = ? AND revision > ? ORDER BY revision LIMIT ?').all(this.leagueId, since, limit + 1) as unknown as PublicEvent[];
    return { events: rows.slice(0, limit), revision: this.load().revision, truncated: rows.length > limit };
  }
  close(): void { if (this.ownsDatabase) this.db.close(); }
}

export function addCorrectionDefault(state: LeagueState): boolean {
  if (state.fixture !== true || !state.rules || Object.hasOwn(state.rules, 'correctionWindowHours')) return false;
  (state.rules as LeagueState['rules'] & { correctionWindowHours: number }).correctionWindowHours = 48;
  return true;
}

export function publicSummary(type: string, destination?: LeagueState['rules']['draftDestination'], liveWeek?: 16): string {
  const opening = liveWeek ? 'Week 16' : 'Wild Card';
  const summaries: Record<string, string> = {
    'manager.join': 'A manager joined the league.',
    'bracket.updated': opening + ' matchups updated so each manager faces more opponents.',
    'bracket.set': 'The commissioner updated the ' + opening + ' matchups.',
    'league.configure': 'League setup saved.', 'league.rename': 'League name updated.', 'rules.update': 'League rules updated.',
    'draft.start': 'Draft started.', 'draft.pick': 'Draft pick confirmed.', 'draft.undo': 'Latest draft pick undone.',
    'draft.queue': destination === 'pool' ? 'A private draft pool queue was updated.' : 'A private team queue was updated.',
    'draft.assign': 'A manager assigned drafted players to their teams.',
    'draft.clock': 'Pick clock updated.', 'draft.expire': 'Time expired. The server resolved the pick.',
    'draft.close': liveWeek ? 'Remaining picks completed at Week 16 kickoff.' : 'Remaining picks completed at playoff kickoff.',
    'draft.reset': 'The commissioner reset the draft and reopened the lobby.',
    'draft.pause': 'Draft paused.', 'draft.resume': 'Draft resumed.', 'draft.autopick': 'Draft autopick confirmed.',
    'fixture.draftRemaining': 'Remaining fixture picks simulated.', 'lineup.set': 'Team lineup updated.',
    'rehearsal.draft': 'Rehearsal picks completed from queues and draft ranks.',
    'rehearsal.ready': 'A manager updated lineup readiness for the rehearsal.',
    'rehearsal.play': 'Rehearsal scores and player stats published.',
    'rehearsal.settle': 'Rehearsal results confirmed and rosters transferred.',
    'nfl.sync': 'NFL field, games or player stats updated.',
    'nfl.refresh': 'The commissioner refreshed the NFL playoff teams and draft pool.',
    'feed.game': 'Game fact revised.', 'feed.stats': 'Player statistics revised.', 'fixture.playRound': 'Fixture round replayed.',
    'matchup.settle': 'Matchup settled with an explicit reason.', 'matchup.keepPublished': 'Commissioner reviewed a correction and retained the published outcome.',
    'round.advance': 'League advanced to the next round.',
  };
  return summaries[type] ?? 'League updated.';
}
