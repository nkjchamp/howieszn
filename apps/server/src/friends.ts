import { randomUUID } from 'node:crypto';
import { friendHistory, type HistorySeason } from '@howieszn/domain';
import { query, type Steps } from './platform-db.ts';
import type { SavedDraft } from './season-draft.ts';
import { RequestError } from './validation.ts';

function denied(): never {
  throw new RequestError(403, 'FORBIDDEN', 'Join a season and its friend group to use this feature.');
}

// A player chooses to share a single display name across this group's leagues.
// The group-facing ID is random and cannot be used to correlate other groups.
export function* followGroup(season: string, account: string): Steps<object> {
  const [seat] = yield query(`SELECT f.group_id,m.name FROM platform_memberships m
    JOIN platform_seasons s ON s.id=m.season_id
    JOIN platform_competitions c ON c.id=s.competition_id
    JOIN friend_groups f ON f.group_id=c.group_id
    WHERE m.season_id=$1 AND m.account_id=$2 AND m.removed_at IS NULL`, season, account);
  if (!seat) denied();
  yield query(`INSERT INTO group_friends(id,group_id,account_id,name) VALUES($1,$2,$3,$4)
    ON CONFLICT(account_id,group_id) DO NOTHING`, randomUUID(), seat.group_id, account, seat.name);
  return { ok: true };
}

export function* leaveGroup(group: string, account: string): Steps<object> {
  yield query('DELETE FROM group_friends WHERE account_id=$1 AND group_id=$2', account, group);
  return { ok: true };
}

// Removal from the last active seat ends social access in the same transaction.
// Scores and official seats remain intact when someone stops sharing.
export function* revokeIfLast(season: string, account: string): Steps<void> {
  yield query(`DELETE FROM group_friends WHERE account_id=$1 AND group_id=(
    SELECT c.group_id FROM platform_competitions c JOIN platform_seasons s ON c.id=s.competition_id WHERE s.id=$2
  ) AND NOT EXISTS (
    SELECT 1 FROM platform_memberships m JOIN platform_seasons s ON s.id=m.season_id
    JOIN platform_competitions c ON c.id=s.competition_id
    WHERE c.group_id=group_friends.group_id AND m.account_id=$1 AND m.removed_at IS NULL
  )`, account, season);
}

export function* setOpening(season: string, open: boolean): Steps<object> {
  const [lobby] = yield query(`SELECT d.status FROM platform_seasons s
    JOIN platform_competitions c ON c.id=s.competition_id JOIN friend_groups f ON f.group_id=c.group_id
    LEFT JOIN season_drafts d ON d.season_id=s.id WHERE s.id=$1`, season);
  if (!lobby) throw new RequestError(404, 'LOBBY_NOT_FOUND', 'Choose a season in a friend group.');
  if (lobby.status) throw new RequestError(409, 'DRAFT_STARTED', 'Group signup closes when the draft starts.');
  if (open) yield query('INSERT INTO friend_openings(season_id) VALUES($1) ON CONFLICT(season_id) DO NOTHING', season);
  else yield query('DELETE FROM friend_openings WHERE season_id=$1', season);
  return { ok: true };
}

// Both the directory and enrollment check the current invitation policy.
// Removed seats require a fresh explicit invitation from the commissioner.
const available = `SELECT s.id,c.id AS league_id,c.name,c.mode,s.season_year,s.capacity,g.id AS group_id,g.name AS group_name
  FROM friend_openings o JOIN platform_seasons s ON s.id=o.season_id
  JOIN platform_competitions c ON c.id=s.competition_id JOIN platform_groups g ON g.id=c.group_id
  JOIN group_friends f ON f.group_id=g.id AND f.account_id=$1
  WHERE NOT EXISTS (SELECT 1 FROM season_drafts d WHERE d.season_id=s.id)`;

export function* friendOpenings(account: string): Steps<object[]> {
  const rows = yield query(`SELECT a.*,
      (SELECT COUNT(*) FROM platform_memberships m WHERE m.season_id=a.id AND m.removed_at IS NULL) AS seats
    FROM (${available}) a
    WHERE NOT EXISTS (SELECT 1 FROM platform_memberships m WHERE m.account_id=$1 AND m.season_id=a.id)
    ORDER BY a.season_year DESC,a.name,a.id`, account);
  return rows.filter(row => Number(row.seats) < Number(row.capacity)).map(row => ({
    id: row.id, leagueId: row.league_id, name: row.name, mode: row.mode, year: Number(row.season_year),
    capacity: Number(row.capacity), count: Number(row.seats), groupId: row.group_id, groupName: row.group_name,
  }));
}

export function* opening(season: string, account: string): Steps<number> {
  const [row] = yield query(available + ` AND s.id=$2 AND NOT EXISTS (
    SELECT 1 FROM platform_memberships m WHERE m.season_id=s.id AND m.account_id=$1 AND m.removed_at IS NOT NULL
  )`, account, season);
  if (!row) throw new RequestError(403, 'FORBIDDEN', 'This opening is unavailable. Refresh My leagues.');
  return Number(row.capacity);
}

export function* sharedHistory(group: string, admin: boolean, account?: string): Steps<object> {
  const [allowed] = yield query(`SELECT 1 FROM friend_groups g WHERE g.group_id=$1
    AND ($2=1 OR EXISTS (SELECT 1 FROM group_friends f WHERE f.group_id=g.group_id AND f.account_id=$3))`,
    group, admin ? 1 : 0, account ?? null);
  if (!allowed) denied();

  // Derive the projection on demand. A withdrawal removes that person's
  // results immediately without modifying saved drafts or storing a second log.
  const seats = yield query(`SELECT m.season_id,m.id AS member,f.id,f.name FROM platform_memberships m
    JOIN platform_seasons s ON s.id=m.season_id JOIN platform_competitions c ON c.id=s.competition_id
    JOIN season_drafts d ON d.season_id=s.id AND d.status='complete'
    JOIN group_friends f ON f.group_id=c.group_id AND f.account_id=m.account_id
    WHERE c.group_id=$1 AND m.removed_at IS NULL`, group);
  const rosters = new Map<string, HistorySeason['people']>();
  for (const seat of seats) {
    const season = String(seat.season_id), people = rosters.get(season) ?? {};
    people[String(seat.member)] = { id: String(seat.id), name: String(seat.name) };
    rosters.set(season, people);
  }
  const seasons: HistorySeason[] = [];
  if (rosters.size) {
    const boards = yield query(`SELECT s.id,c.id AS league_id,c.name,s.season_year,d.state_json FROM season_drafts d
      JOIN platform_seasons s ON s.id=d.season_id JOIN platform_competitions c ON c.id=s.competition_id
      WHERE c.group_id=$1 AND d.status='complete' ORDER BY s.season_year DESC,c.name,s.id`, group);
    for (const row of boards) {
      const id = String(row.id), people = rosters.get(id);
      if (!people) continue;
      const { scorebook, ...draft }: SavedDraft = JSON.parse(String(row.state_json));
      if (!scorebook) continue;
      seasons.push({ id, leagueId: String(row.league_id), name: String(row.name),
        year: Number(row.season_year), draft, ...scorebook, people });
    }
  }
  return friendHistory(seasons);
}
