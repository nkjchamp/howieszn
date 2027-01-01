// The same short transaction runs synchronously in SQLite and asynchronously
// in Postgres. Never hold a transaction open while waiting on a network client.
export type PlatformQuery = { sql: string; values: (string | number | null)[] };
export type PlatformRows = Record<string, string | number | null>[];
export type Steps<T> = Generator<PlatformQuery, T, PlatformRows>;
export function query(sql: string, ...values: PlatformQuery['values']): PlatformQuery {
  return { sql, values };
}

// Legacy NFL rooms keep their IDs and snapshots. A group can be rooted in an
// existing room or stand alone. No synthetic football state for other games.
export const platformSchema = [
  `CREATE TABLE IF NOT EXISTS platform_accounts (
    id TEXT PRIMARY KEY, display_name TEXT NOT NULL,
    session_hash TEXT UNIQUE, expires_at BIGINT, recovery_hash TEXT UNIQUE
  )`,
  `CREATE TABLE IF NOT EXISTS platform_groups (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, football_id TEXT UNIQUE REFERENCES leagues(id)
  )`,
  `CREATE TABLE IF NOT EXISTS platform_competitions (
    id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES platform_groups(id),
    mode TEXT NOT NULL CHECK(mode IN ('bracket','season-long')),
    name TEXT NOT NULL, name_key TEXT NOT NULL, UNIQUE(group_id,mode,name_key)
  )`,
  `CREATE TABLE IF NOT EXISTS platform_seasons (
    id TEXT PRIMARY KEY, competition_id TEXT NOT NULL REFERENCES platform_competitions(id),
    season_year INTEGER NOT NULL, capacity INTEGER NOT NULL CHECK(capacity BETWEEN 2 AND 64),
    invite_hash TEXT UNIQUE, invite_expires BIGINT, UNIQUE(competition_id,season_year)
  )`,
  `CREATE TABLE IF NOT EXISTS platform_memberships (
    id TEXT PRIMARY KEY, season_id TEXT NOT NULL REFERENCES platform_seasons(id),
    account_id TEXT NOT NULL REFERENCES platform_accounts(id), name TEXT NOT NULL,
    name_key TEXT NOT NULL, joined_at BIGINT NOT NULL, removed_at BIGINT
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS platform_active_account ON platform_memberships(account_id,season_id) WHERE removed_at IS NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS platform_active_name ON platform_memberships(season_id,name_key) WHERE removed_at IS NULL`,
];

// Distinct from the NFL snapshots and command history. A retry is meaningful
// only for the signed-in participant within the named season.
export const seasonDraftSchema = [
  `CREATE TABLE IF NOT EXISTS season_drafts (
    season_id TEXT PRIMARY KEY REFERENCES platform_seasons(id),
    state_json TEXT NOT NULL, status TEXT NOT NULL, turn_id TEXT, next_event_at BIGINT
  )`,
  `CREATE TABLE IF NOT EXISTS season_draft_receipts (
    season_id TEXT NOT NULL REFERENCES season_drafts(season_id),
    actor_id TEXT NOT NULL, command_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
    PRIMARY KEY (season_id,actor_id,command_id)
  )`,
];

// Plan revisions are their own receipts. A season_drafts row would freeze
// invitations. This auxiliary table is safe to install on every v12 boot,
// leaving the existing schema version readable by the previous release.
export const seasonPlanSchema = `CREATE TABLE IF NOT EXISTS season_draft_plans (
  season_id TEXT NOT NULL REFERENCES platform_seasons(id), revision INTEGER NOT NULL,
  plan_json TEXT NOT NULL, command_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
  PRIMARY KEY(season_id,revision), UNIQUE(season_id,command_id)
)`;

// A legacy storage group (including any rooted in an NFL room) conveys no
// social permissions. Only explicitly created groups acquire a row here.
export const friendSchema = [
  `CREATE TABLE IF NOT EXISTS friend_groups (
    group_id TEXT PRIMARY KEY REFERENCES platform_groups(id)
  )`,
  `CREATE TABLE IF NOT EXISTS group_friends (
    id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES friend_groups(group_id),
    account_id TEXT NOT NULL REFERENCES platform_accounts(id), name TEXT NOT NULL,
    UNIQUE(account_id,group_id)
  )`,
  `CREATE INDEX IF NOT EXISTS friends_by_group ON group_friends(group_id,account_id)`,
  `CREATE TABLE IF NOT EXISTS friend_openings (
    season_id TEXT PRIMARY KEY REFERENCES platform_seasons(id)
  )`,
];

// One private, independently versioned archive per Season Long league.
// Stored separately from drafts, social records and the legacy football pilot.
export const archiveSchema = `CREATE TABLE IF NOT EXISTS league_archives (
  competition_id TEXT PRIMARY KEY REFERENCES platform_competitions(id),
  revision INTEGER NOT NULL, batches_json TEXT NOT NULL
)`;

// A small index for My leagues. Rebuild from the current draft on every
// accepted change. No projected scores, roster details or queues belong here.
export const progressSchema = `CREATE TABLE IF NOT EXISTS season_progress (
  season_id TEXT PRIMARY KEY REFERENCES season_drafts(season_id),
  format TEXT NOT NULL, picks INTEGER NOT NULL, rounds INTEGER NOT NULL, finals INTEGER NOT NULL
)`;

// A registered user can run one competition and play in a different organizer's
// league. Never infer either permission from the user's name or shared group.
export const homeSchema = [
  `CREATE TABLE IF NOT EXISTS league_organizers (
    competition_id TEXT PRIMARY KEY REFERENCES platform_competitions(id),
    account_id TEXT NOT NULL REFERENCES platform_accounts(id)
  )`,
  `CREATE TABLE IF NOT EXISTS platform_push_links (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES platform_accounts(id),
    seat_hash TEXT NOT NULL UNIQUE, room_hash TEXT NOT NULL, UNIQUE(account_id,room_hash)
  )`,
];
