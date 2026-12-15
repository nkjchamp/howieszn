import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { applyCommand, createFixtureLeague, getPublicView } from '@howieszn/domain';
import type { LeagueState } from '@howieszn/domain';
import { canonical, MAX_COMMAND_ID_LENGTH, RequestError } from './validation.ts';
import type { CommandRequest } from './validation.ts';
import type { CommandResult, LeagueSummary, ManagerAccess } from './storage.ts';

export const VIEWER_ID = 'alex';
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
  season: number | null;
}

export function leagueSummary(row: LeagueSummaryRow): LeagueSummary {
  const { id, name, phase, fixture, season } = row;
  return { id, name, phase, fixture: Boolean(fixture), ...(season == null ? {} : { season }) };
}

export function leagueExists(): RequestError {
  return new RequestError(409, 'LEAGUE_EXISTS', 'This league already exists.');
}

// Legacy Alex receipts keep their original keys. The HTTP contract limits command
// IDs to 160 characters, so a longer JSON tuple cannot alias any legacy ID.
export function receiptKey(actorId: string, commandId: string): string {
  if (commandId.length > MAX_COMMAND_ID_LENGTH) throw new RequestError(400, 'INVALID_REQUEST', 'Command ID is too long.');
  return actorId === VIEWER_ID ? commandId : JSON.stringify([actorId, commandId]).padStart(MAX_COMMAND_ID_LENGTH + 1, '#');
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
  invite_expires_at: number | string | null;
  session_expires_at: number | string | null;
}
export function accessSummary(state: LeagueState, rows: AccessRow[], now: number): ManagerAccess[] {
  function active(value: number | string | null | undefined) {
    return value != null && Number(value) > now ? Number(value) : null;
  }
  return eligibleManagers(state).map(({ id }) => {
    const row = rows.find(entry => entry.manager_id === id);
    return { managerId: id, inviteExpiresAt: active(row?.invite_expires_at), sessionExpiresAt: active(row?.session_expires_at) };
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
    const version = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version.user_version > 4) { this.db.close(); throw new Error('Local database schema is newer than this application.'); }
    this.db.exec(`
      BEGIN IMMEDIATE;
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
      COMMIT;
    `);
    // Preserve local fixture history and receipts when introducing the selected
    // correction window. Existing explicit values are never overwritten.
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const rows = this.db.prepare(`SELECT id, state_json FROM leagues
        WHERE json_extract(state_json, '$.fixture') = 1
        AND json_type(state_json, '$.rules.correctionWindowHours') IS NULL`).all() as unknown as { id: string; state_json: string }[];
      for (const row of rows) {
        const state = JSON.parse(row.state_json) as LeagueState;
        if (addCorrectionDefault(state)) this.db.prepare('UPDATE leagues SET state_json = ? WHERE id = ?').run(JSON.stringify(state), row.id);
      }
      this.db.exec('PRAGMA user_version = 4; COMMIT;');
    } catch (error) { this.db.exec('ROLLBACK'); this.db.close(); throw error; }
    if (!this.db.prepare('SELECT id FROM leagues WHERE id = ?').get(this.leagueId)) {
      const seed = structuredClone(options.seed ?? createFixtureLeague({ id: this.leagueId, name: 'Fourth & Friends', managerCount: 4, now: this.now() }));
      addCorrectionDefault(seed);
      this.db.prepare('INSERT INTO leagues (id, revision, state_json) VALUES (?, ?, ?)').run(this.leagueId, seed.revision, JSON.stringify(seed));
    }
  }
  listLeagues(): LeagueSummary[] {
    const rows = this.db.prepare(`SELECT id, json_extract(state_json, '$.name') AS name,
      json_extract(state_json, '$.fixture') AS fixture, json_extract(state_json, '$.phase') AS phase,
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
    return { state: getPublicView(state, actorId), viewerId: actorId, serverTime: this.now(), capabilities: { fixture: state.fixture, liveProvider: !state.fixture, storage: 'sqlite' } };
  }
  private write<T>(operation: (state: LeagueState) => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation(this.load());
      this.db.exec('COMMIT');
      return result;
    } catch (error) { try { this.db.exec('ROLLBACK'); } catch { /* Preserve the original transaction failure. */ } throw error; }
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
  issueInvite(managerId: string, inviteHash: string, expiresAt: number): void {
    this.write(state => {
      requireManager(state, managerId);
      requireGrant(inviteHash, expiresAt, this.now());
      this.db.prepare(`INSERT INTO manager_access (league_id, manager_id, invite_hash, invite_expires_at)
        VALUES (?, ?, ?, ?) ON CONFLICT (league_id, manager_id) DO UPDATE SET
        invite_hash = excluded.invite_hash, invite_expires_at = excluded.invite_expires_at`)
        .run(this.leagueId, managerId, inviteHash, expiresAt);
    });
  }
  redeemInvite(inviteHash: string, sessionHash: string, expiresAt: number): string {
    return this.write(state => {
      const now = this.now();
      requireGrant(sessionHash, expiresAt, now);
      const row = this.db.prepare(`UPDATE manager_access SET invite_hash = NULL, invite_expires_at = NULL,
        session_hash = ?, session_expires_at = ? WHERE league_id = ? AND invite_hash = ? AND invite_expires_at > ?
        RETURNING manager_id`).get(sessionHash, expiresAt, this.leagueId, inviteHash, now);
      if (!row) throw invalidInvite();
      const managerId = row.manager_id as string;
      requireManager(state, managerId);
      return managerId;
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
  revokeAccess(managerId: string): void {
    this.write(state => {
      requireManager(state, managerId);
      this.db.prepare('DELETE FROM manager_access WHERE league_id = ? AND manager_id = ?').run(this.leagueId, managerId);
    });
  }
  accessList(): ManagerAccess[] {
    const rows = this.db.prepare('SELECT manager_id, invite_expires_at, session_expires_at FROM manager_access WHERE league_id = ?').all(this.leagueId);
    return accessSummary(this.load(), rows as unknown as AccessRow[], this.now());
  }
  command(request: CommandRequest, actorId = VIEWER_ID, sessionHash?: string): CommandResult {
    const hash = createHash('sha256').update(canonical(request.command)).digest('hex');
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
      if (request.expectedRevision !== current.revision) throw new RequestError(409, 'REVISION_CONFLICT', 'The league changed. Review its current state before trying again.', { expectedRevision: request.expectedRevision, actualRevision: current.revision });
      const commandTime = this.now();
      const next = applyCommand(current, request.command, { actorId, now: commandTime });
      // Invitations and sessions can change without advancing the league revision.
      // Check them within the same BEGIN IMMEDIATE as the proposed seat change.
      if (next.managers.length !== current.managers.length) {
        const active = this.db.prepare(`SELECT 1 FROM manager_access
          WHERE league_id = ? AND (invite_expires_at > ? OR session_expires_at > ?) LIMIT 1`)
          .get(this.leagueId, commandTime, commandTime);
        if (active) throw managerAccessActive();
      }
      const changed = next.revision !== current.revision;
      if (changed) {
        this.db.prepare('UPDATE leagues SET revision = ?, state_json = ? WHERE id = ? AND revision = ?').run(next.revision, JSON.stringify(next), this.leagueId, current.revision);
        // Public summaries intentionally omit command payloads and private queue contents.
        this.db.prepare('INSERT INTO events (league_id, revision, type, summary, created_at) VALUES (?, ?, ?, ?, ?)').run(this.leagueId, next.revision, request.command.type, publicSummary(request.command.type), this.now());
      }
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

export function publicSummary(type: string): string {
  const summaries: Record<string, string> = {
    'league.configure': 'League setup saved.', 'league.rename': 'League name updated.', 'rules.update': 'League rules updated.',
    'draft.start': 'Draft started.', 'draft.pick': 'Draft pick confirmed.', 'draft.queue': 'A private team queue was updated.',
    'draft.clock': 'Pick clock updated.', 'draft.expire': 'Time expired. The server resolved the pick.',
    'draft.close': 'Remaining picks completed at playoff kickoff.',
    'draft.pause': 'Draft paused.', 'draft.resume': 'Draft resumed.', 'draft.autopick': 'Draft autopick confirmed.',
    'fixture.draftRemaining': 'Remaining fixture picks simulated.', 'lineup.set': 'Team lineup updated.',
    'nfl.sync': 'NFL field, games or player stats updated.',
    'feed.game': 'Game fact revised.', 'feed.stats': 'Player statistics revised.', 'fixture.playRound': 'Fixture round replayed.',
    'matchup.settle': 'Matchup settled with an explicit reason.', 'matchup.keepPublished': 'Commissioner reviewed a correction and retained the published outcome.',
    'round.advance': 'League advanced to the next round.',
  };
  return summaries[type] ?? 'League updated.';
}
