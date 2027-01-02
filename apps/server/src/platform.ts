import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { query, type Steps } from './platform-db.ts';
import { catchUpDraft, forgetDraftQueue, seasonDraftRequest } from './season-draft.ts';
import { followGroup, leaveGroup, revokeIfLast, friendOpenings, opening, setOpening, sharedHistory } from './friends.ts';
import { RequestError } from './validation.ts';
import { leagueArchive } from './archive.ts';
import { DEFAULT_LEAGUE_ID } from './store.ts';

const DAY = 86_400_000;
export const GUEST_SECONDS = 90 * DAY / 1000;
const randomToken = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
type Input = Record<string, unknown>;
export type Identity =
  | { role: 'commissioner'; sessionHash?: string }
  | { role: 'manager'; room: string; managerId: string; sessionHash: string }
  | { role: 'guest'; token: string }
  | { role: 'signed-out' };

export type Actor = { phoneOnly?: true; username?: string; role: Identity['role']; account?: string; name?: string; football?: string };
export type Result = { data: object; guestCookie?: string; viewerTag?: string };

function invalid(message = 'Check the fields and try again.'): never {
  throw new RequestError(400, 'INVALID_REQUEST', message);
}
function requireFields(body: Input, ...fields: string[]) {
  if (Object.keys(body).length !== fields.length + 1 || fields.some(k => !Object.hasOwn(body, k))) invalid();
}
export function label(value: unknown, max = 64) {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cs}\p{Bidi_Control}\u200b\u2060\ufeff]/u.test(value)) invalid();
  const name = value.normalize().trim().replace(/\s+/gu, ' ');
  if (name.length > max || !/[\p{L}\p{N}\p{S}]/u.test(name.replace(/\p{Default_Ignorable_Code_Point}/gu, ''))) {
    invalid('Enter a name of 1 to ' + max + ' characters.');
  }
  return name;
}
const key = (name: string) => name.replace(/\p{Default_Ignorable_Code_Point}/gu, '').trim().replace(/\s+/gu, ' ').toLowerCase();
function identifier(id: unknown) {
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) invalid();
  return id;
}

export function* authenticate(identity: Identity, now: number, linking: boolean): Steps<Actor> {
  switch (identity.role) {
    case 'signed-out': return identity;
    case 'commissioner': {
      if (identity.sessionHash) {
        const [active] = yield query('SELECT 1 FROM commissioner_sessions WHERE session_hash=$1 AND expires_at>$2 AND league_id=$3', identity.sessionHash, now, DEFAULT_LEAGUE_ID);
        if (!active) throw new RequestError(401, 'INVALID_SESSION', 'Please sign in again.');
      }
      return { role: 'commissioner' };
    }
    case 'guest': {
      const [row] = yield query(`SELECT a.id,a.display_name,c.username,c.password_hash='!' AS phone_only FROM platform_accounts a
        LEFT JOIN platform_credentials c ON c.account_id=a.id WHERE
        (a.session_hash=$1 AND a.expires_at>$2) OR a.id IN
          (SELECT account_id FROM platform_sessions WHERE session_hash=$1 AND expires_at>$2)`, digest(identity.token), now);
      return row ? { role: 'guest', account: String(row.id), name: String(row.display_name),
        ...(row.phone_only && { phoneOnly: true as const }), ...(row.username && { username: String(row.username) }) } : { role: 'signed-out' };
    }
    case 'manager': {
      // A verified football session can link one account on explicit acceptance.
      // No joining by display name, email, invitation preview or league membership.
      const { room, managerId, sessionHash } = identity;
      const filter = 'league_id=$1 AND manager_id=$2 AND session_hash=$3 AND session_expires_at>$4';
      const [row] = yield (linking
        ? query('UPDATE manager_access SET football_account_id=COALESCE(football_account_id,$5) WHERE ' + filter + ' RETURNING football_account_id',
          room, managerId, sessionHash, now, randomUUID())
        : query('SELECT football_account_id FROM manager_access WHERE ' + filter, room, managerId, sessionHash, now));
      if (!row) throw new RequestError(401, 'INVALID_SESSION', 'Please sign in again.');
      const account = row.football_account_id ? String(row.football_account_id) : undefined;
      return { role: 'manager', account, football: room };
    }
  }
}

type Season = {
  organizer?: boolean; mySeat?: string; draftAt?: number; pickDueAt?: number;
  leagueId: string; playoffRound?: number; footballType?: 'postseason' | 'rehearsal' | 'week'; yourPick?: boolean; open?: boolean; friendName?: string;
  id: string; name: string; mode: string; year: number | null; phase: string; href?: string;
  capacity: number; count: number; members?: { id: string; name: string }[]; inviteExpiresAt?: number;
};
interface Group { id: string; name: string; seasons: Season[]; social?: boolean; joined?: boolean; friendName?: string }

// Join through an active membership before projecting any private competition or
// member data. The only football information visible to a guest is the group name.
const games = `SELECT s.id, s.competition_id, s.season_year, s.capacity, s.invite_expires,
  f.group_id AS social, o.season_id AS opening,
  d.status AS draft_status,d.turn_id,d.next_event_at,p.format,p.picks,p.rounds,p.finals,
  CASE WHEN d.season_id IS NULL THEN (SELECT sp.plan_json FROM season_draft_plans sp
    WHERE sp.season_id=s.id ORDER BY sp.revision DESC LIMIT 1) END AS draft_plan,
  c.group_id, c.name, c.mode, COALESCE(l.state_json->>'name',g.name) AS group_name
  FROM platform_seasons s JOIN platform_competitions c ON s.competition_id=c.id
  JOIN platform_groups g ON g.id=c.group_id LEFT JOIN leagues l ON g.football_id=l.id
  LEFT JOIN friend_groups f ON f.group_id=c.group_id LEFT JOIN friend_openings o ON o.season_id=s.id
  LEFT JOIN season_drafts d ON d.season_id=s.id LEFT JOIN season_progress p ON p.season_id=s.id`;
const allowed = ` EXISTS (SELECT 1 FROM platform_memberships mine WHERE mine.season_id=s.id AND mine.account_id=$1 AND mine.removed_at IS NULL)`;

// Both engines support JSON -> and ->>. Avoid loading player pools, scores and
// private queues for every league just to render the switcher.
const footballRooms = `SELECT l.id, state_json->>'name' AS name, state_json->>'phase' AS phase,
    state_json->>'rehearsal' AS rehearsal, state_json->>'liveWeek' AS live_week, state_json->>'round' AS playoff_round,
    state_json->'nfl'->>'season' AS season_year, CAST(state_json->'managers' AS TEXT) AS managers,
    (SELECT COUNT(*) FROM manager_access ma WHERE ma.league_id=l.id AND ma.claimed) AS claims
  FROM leagues l WHERE CAST(state_json->>'fixture' AS TEXT) IN ('false','0') AND `;

function* directory(actor: Actor, identity: Identity, now: number): Steps<object> {
  const admin = actor.role === 'commissioner';
  const groups = new Map<string, Group>();
  let name = actor.name;
  if (admin || actor.football) {
    const rooms = yield (admin
      ? query(footballRooms + 'l.id<>$1 ORDER BY name,l.id', DEFAULT_LEAGUE_ID)
      : query(footballRooms + 'l.id=$1', actor.football!));
    for (const row of rooms) {
      const managers: {id: string; name: string}[] = JSON.parse(String(row.managers));
      const id = String(row.id);
      if (identity.role === 'manager') name = managers.find(m => m.id === identity.managerId)?.name;
      const title = row.live_week ? 'Week 16 live rehearsal' : row.rehearsal ? 'Multiplayer rehearsal' : 'Fantasy Playoff Absorption';
      groups.set(id, { id, name: String(row.name), seasons: [{ id, leagueId: id, mode: 'playoffs', name: title,
        year: row.season_year == null ? null : Number(row.season_year), phase: String(row.phase), href: '/?league=' + encodeURIComponent(id),
        footballType: row.live_week ? 'week' : row.rehearsal ? 'rehearsal' : 'postseason',
        ...(!row.live_week && row.phase === 'active' && { playoffRound: Number(row.playoff_round) }),
        capacity: managers.length, count: Number(row.claims) + 1 }] });
    }
  }
  if (admin || actor.account) {
    const owned = actor.username && actor.account ? new Set((yield query(
      'SELECT competition_id FROM league_organizers WHERE account_id=$1', actor.account)).map(r => String(r.competition_id))) : new Set<string>();
    const rows = yield query(games + (admin ? '' : ' WHERE' + allowed) + ' ORDER BY s.season_year DESC,c.name,s.id',
      ...(admin ? [] : [actor.account!]));
    const friends = actor.account ? yield query('SELECT group_id,name FROM group_friends WHERE account_id=$1', actor.account) : [];
    const aliases = new Map(friends.map(friend => [String(friend.group_id), String(friend.name)]));
    const seats = yield query(`SELECT m.season_id,m.id,m.name,CASE WHEN m.account_id=$1 THEN 1 ELSE 0 END AS mine FROM platform_memberships m
      JOIN platform_seasons s ON m.season_id=s.id WHERE m.removed_at IS NULL` +
      (admin ? '' : ' AND' + allowed) + ' ORDER BY m.joined_at,m.id', actor.account ?? null);
    const mine = new Set(seats.filter(seat => seat.mine === 1).map(seat => seat.id));
    const rosters = new Map<string, { id: string; name: string }[]>();
    for (const seat of seats) {
      const id = String(seat.season_id), list = rosters.get(id) ?? [];
      list.push({ id: String(seat.id), name: String(seat.name) });
      rosters.set(id, list);
    }
    for (const row of rows) {
      const groupId = String(row.group_id);
      const group: Group = groups.get(groupId) ?? { id: groupId, name: String(row.group_name), seasons: [] };
      const id = String(row.id), members = rosters.get(id) ?? [];
      const organizer = owned.has(String(row.competition_id));
      if (row.social) {
        group.social = true;
        group.joined = aliases.has(groupId);
        group.friendName = aliases.get(groupId);
      }
      const { phase, turn, summary, nextEventAt } = row.next_event_at != null && Number(row.next_event_at) <= now
        ? yield* catchUpDraft(id, now) : {
          phase: String(row.draft_status ?? 'lobby'), turn: row.turn_id,
          nextEventAt: row.next_event_at == null ? Infinity : Number(row.next_event_at),
          summary: row.format ? { format: String(row.format), picks: Number(row.picks),
            rounds: Number(row.rounds), finals: Number(row.finals) } : undefined,
        };
      const draftAt = row.draft_plan && JSON.parse(String(row.draft_plan)).scheduledAt;
      group.seasons.push({ id, leagueId: String(row.competition_id), name: String(row.name), year: Number(row.season_year), mode: String(row.mode),
        ...summary, ...(organizer && { organizer: true, mySeat: members.find(m => mine.has(m.id))?.id }),
        ...(row.social && (admin || organizer) && { open: !!row.opening }),
        ...(row.social && !admin && !group.joined && { friendName: members.find(member => mine.has(member.id))?.name }),
        phase, ...(phase === 'lobby' && Number.isSafeInteger(draftAt) && { draftAt }),
        ...(phase === 'running' && mine.has(turn) && { yourPick: true, ...(Number.isFinite(nextEventAt) && { pickDueAt: nextEventAt }) }),
        capacity: Number(row.capacity), members, count: members.length,
        ...((admin || organizer) && Number(row.invite_expires) > now && { inviteExpiresAt: Number(row.invite_expires) }) });
      groups.set(groupId, group);
    }
  }
  const openings = actor.account ? yield* friendOpenings(actor.account) : [];
  return { role: actor.role, name, ...(actor.phoneOnly && { phoneOnly: true }), ...(actor.username && { username: actor.username }), groups: [...groups.values()], ...(openings.length && { openings }) };
}

function* addSeason(leagueId: string, mode: string, year: unknown, capacity: unknown): Steps<object> {
  if (typeof year !== 'number' || !Number.isInteger(year) || year < 2000 || year > 2100) invalid('Choose a valid season year.');
  if (typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 2 ||
      (mode === 'bracket' ? ![2,4,8,16,32,64].includes(capacity) : capacity > 32)) invalid('Choose a supported number of managers.');
  const seasonId = randomUUID();
  const [inserted] = yield query(`INSERT INTO platform_seasons(id,competition_id,season_year,capacity)
    VALUES($1,$2,$3,$4) ON CONFLICT(competition_id,season_year) DO NOTHING RETURNING id`, seasonId, leagueId, year, capacity);
  if (!inserted) throw new RequestError(409, 'SEASON_EXISTS', 'This league already has a season for that year.');
  return { seasonId };
}

function* createSeason(body: Input): Steps<object> {
  const { year, capacity, mode } = body;
  if (body.action === 'renew') {
    requireFields(body, 'leagueId', 'year', 'capacity');
    const leagueId = identifier(body.leagueId);
    const [league] = yield query('SELECT mode FROM platform_competitions WHERE id=$1', leagueId);
    if (!league) throw new RequestError(404, 'LEAGUE_NOT_FOUND', 'Choose an existing league.');
    return yield* addSeason(leagueId, String(league.mode), year, capacity);
  }
  const existing = Object.hasOwn(body, 'groupId'), social = Object.hasOwn(body, 'friendGroupName');
  const scope = existing ? ['groupId'] : social ? ['friendGroupName'] : Object.hasOwn(body, 'groupName') ? ['groupName'] : [];
  requireFields(body, ...scope, 'mode', 'name', 'year', 'capacity');
  const name = label(body.name);
  if (mode !== 'bracket' && mode !== 'season-long') invalid('Choose a game.');
  const groupId = existing ? identifier(body.groupId) : randomUUID();
  if (!existing) {
    // A standalone league gets its own private namespace. Only friendGroupName
    // creates a social group. Legacy groups never acquire access implicitly.
    const groupName = scope.length ? label(body[scope[0]]) : name;
    yield query('INSERT INTO platform_groups(id,name) VALUES($1,$2)', groupId, groupName);
    if (social) yield query('INSERT INTO friend_groups(group_id) VALUES($1)', groupId);
  } else {
    const [known] = yield query('SELECT id FROM platform_groups WHERE id=$1', groupId);
    if (!known) {
      const [league] = yield query("SELECT state_json->>'name' AS name FROM leagues WHERE id=$1 AND id<>$2", groupId, DEFAULT_LEAGUE_ID);
      if (!league) throw new RequestError(404, 'GROUP_NOT_FOUND', 'Select an existing league.');
      yield query('INSERT INTO platform_groups(id,name,football_id) VALUES($1,$2,$1)', groupId, String(league.name));
    }
  }
  // Keep the old name-based renewal route only for legacy clients. New
  // social leagues must renew by ID, even if a different year was entered.
  const [previous] = yield query(`SELECT c.id,f.group_id AS social FROM platform_competitions c
    LEFT JOIN friend_groups f ON f.group_id=c.group_id WHERE c.group_id=$1 AND c.mode=$2 AND c.name_key=$3`, groupId, mode, key(name));
  if (previous?.social) throw new RequestError(409, 'LEAGUE_EXISTS', 'This league already exists. Choose New season on the league or use a different name.');
  const competitionId = previous ? String(previous.id) : randomUUID();
  if (!previous) yield query('INSERT INTO platform_competitions(id,group_id,mode,name,name_key) VALUES($1,$2,$3,$4,$5)',
    competitionId, groupId, mode, name, key(name));
  return yield* addSeason(competitionId, mode, year, capacity);
}

function* organize(body: Input, now: number): Steps<object> {
  if (body.action === 'create' || body.action === 'renew') return yield* createSeason(body);
  const id = identifier(body.seasonId);
  if (body.action === 'open' || body.action === 'close') {
    requireFields(body, 'seasonId');
    return yield* setOpening(id, body.action === 'open');
  }
  if (body.action === 'remove') {
    requireFields(body, 'seasonId', 'memberId', ...(Object.hasOwn(body, 'draftStarted') ? ['draftStarted'] : []));
    const [started] = yield query('SELECT 1 FROM season_drafts WHERE season_id=$1', id);
    if (!!started !== (body.draftStarted === true)) {
      throw new RequestError(409, 'DRAFT_CHANGED', 'The draft changed. Refresh the season before removing a member.');
    }
    const [removed] = yield query(`UPDATE platform_memberships SET removed_at=$1
      WHERE id=$2 AND season_id=$3 AND removed_at IS NULL RETURNING id,account_id`, now, identifier(body.memberId), id);
    if (!removed) throw new RequestError(409, 'MEMBER_CHANGED', 'Refresh this season and check the manager list.');
    yield* forgetDraftQueue(id, String(removed.id), now);
    yield* revokeIfLast(id, String(removed.account_id));
    // Close the link in the same transaction so the removed seat cannot rejoin with it.
  } else requireFields(body, 'seasonId');
  const token = body.action === 'invite' ? randomToken() : null;
  if (token && (yield query('SELECT 1 FROM season_drafts WHERE season_id=$1', id)).length) {
    throw new RequestError(409, 'DRAFT_STARTED', 'Invitations close when the draft starts.');
  }
  const expiresAt = token ? now + 7 * DAY : null;
  const [updated] = yield query('UPDATE platform_seasons SET invite_hash=$1,invite_expires=$2 WHERE id=$3 RETURNING id',
    token && digest(token), expiresAt, id);
  if (!updated) throw new RequestError(404, 'SEASON_NOT_FOUND', 'Select a season lobby.');
  return token ? { token, expiresAt } : { ok: true };
}

function newBackup() {
  const raw = randomBytes(16).toString('hex').toUpperCase();
  return { code: raw.match(/.{4}/g)!.join('-'), recovery: digest(raw) };
}

function newSession(now: number) {
  const token = randomToken();
  return { token, sessionHash: digest(token), expires: now + GUEST_SECONDS * 1000, ...newBackup() };
}

export function* checkGuestSession(token: string, clock: () => number): Steps<void> {
  const actor = yield* authenticate({ role: 'guest', token }, clock(), false);
  if (actor.role === 'guest') {
    throw new RequestError(409, 'ACTIVE_GUEST', 'Sign out of My leagues before opening another account.');
  }
}

function playerAccount(actor: Actor) {
  if (!actor.account) throw new RequestError(403, 'FORBIDDEN', 'Sign in as a player first.');
  return actor.account;
}

function* authorizedLobby(actor: Actor, body: Input, now: number): Steps<Record<string, string | number | null>> {
  if (body.action === 'enroll') {
    requireFields(body, 'seasonId', 'name');
    const id = identifier(body.seasonId);
    return { id, capacity: yield* opening(id, playerAccount(actor)) };
  }
  requireFields(body, 'token', ...(body.action === 'join' ? ['name'] : []));
  if (typeof body.token !== 'string' || !/^[\w-]{43}$/.test(body.token)) invalid('Check your invitation link.');
  const [season] = yield query(games + ' WHERE s.invite_hash=$1 AND s.invite_expires>$2', digest(body.token), now);
  if (!season) throw new RequestError(410, 'INVALID_INVITE', 'This invitation expired or was replaced. Ask for a new link.');
  return season;
}

function* acceptInvite(actor: Actor, body: Input, now: number): Steps<Result> {
  const season = yield* authorizedLobby(actor, body, now);
  const seasonId = String(season.id);
  const [active] = yield query(`SELECT COUNT(*) AS n, COUNT(CASE WHEN account_id=$1 THEN 1 END) AS mine
    FROM platform_memberships WHERE season_id=$2 AND removed_at IS NULL`, actor.account ?? null, seasonId);
  const count = Number(active.n), joined = Number(active.mine) > 0;
  if (body.action === 'preview') return { data: {
    groupName: season.group_name, mode: season.mode, name: season.name, year: Number(season.season_year),
    count, capacity: Number(season.capacity), joined, ...(season.social && { social: true }),
  } };
  if (actor.role === 'commissioner') throw new RequestError(403, 'ORGANIZER', 'Open this link as a player in another browser.');
  const name = label(body.name, 32);
  if (joined) return { data: { seasonId } };
  if (count >= Number(season.capacity)) throw new RequestError(409, 'SEASON_FULL', 'All spots are taken.');
  const [taken] = yield query('SELECT id FROM platform_memberships WHERE season_id=$1 AND name_key=$2 AND removed_at IS NULL',
    seasonId, key(name));
  if (taken) throw new RequestError(409, 'NAME_TAKEN', 'That name is already taken. Try adding a last initial.');

  const accountId = actor.account ?? randomUUID();
  const session = actor.role === 'signed-out' ? newSession(now) : undefined;
  if (session) {
    yield query(`INSERT INTO platform_accounts(id,display_name,session_hash,expires_at,recovery_hash)
      VALUES($1,$2,$3,$4,$5)`, accountId, name, session.sessionHash, session.expires, session.recovery);
  } else if (actor.role === 'manager') {
    yield query('INSERT INTO platform_accounts(id,display_name) VALUES($1,$2) ON CONFLICT(id) DO NOTHING', accountId, name);
  }
  yield query(`INSERT INTO platform_memberships(id,season_id,account_id,name,name_key,joined_at)
    VALUES($1,$2,$3,$4,$5,$6)`, randomUUID(), seasonId, accountId, name, key(name), now);
  return { data: { seasonId, code: session?.code }, guestCookie: session?.token };
}

export function viewerFor(actor: Actor, identity: Identity) {
  const session = actor.role === 'signed-out' ? '' : identity.role === 'guest' ? identity.token
    : identity.role === 'signed-out' ? '' : identity.sessionHash ?? '';
  return digest('directory:' + actor.role + ':' + session);
}

function forbidden(): never {
  throw new RequestError(403, 'FORBIDDEN', 'Only commissioners can manage seasons.');
}

// Personal organizer permissions require a current seat in this exact season.
function* requireOwner(actor: Actor, seasonId: string): Steps<string> {
  if (!actor.account || !actor.username) forbidden();
  const [owner] = yield query(`SELECT m.id FROM platform_memberships m
    JOIN platform_seasons s ON s.id=m.season_id
    JOIN league_organizers o ON s.competition_id=o.competition_id AND m.account_id=o.account_id
    WHERE m.account_id=$1 AND s.id=$2 AND m.removed_at IS NULL`, actor.account, seasonId);
  if (!owner) forbidden();
  return String(owner.id);
}

function* managePersonal(actor: Actor, body: Input, now: number): Steps<object> {
  if (!actor.username || !actor.account) forbidden();
  if (body.action === 'create' || body.action === 'renew') {
    if (body.action === 'renew') {
      const [owned] = yield query(`SELECT s.id FROM platform_seasons s JOIN platform_memberships m ON s.id=m.season_id
        WHERE m.account_id=$1 AND m.removed_at IS NULL AND s.competition_id=$2 LIMIT 1`, actor.account, identifier(body.leagueId));
      if (!owned) forbidden();
      yield* requireOwner(actor, String(owned.id));
    } else if (Object.hasOwn(body, 'groupId')) {
      const [friend] = yield query('SELECT 1 FROM group_friends WHERE account_id=$1 AND group_id=$2', actor.account, identifier(body.groupId));
      if (!friend) forbidden();
    }
    const created = (yield* createSeason(body)) as { seasonId: string };
    if (body.action === 'create') {
      yield query(`INSERT INTO league_organizers(competition_id,account_id)
        SELECT competition_id,$1 FROM platform_seasons WHERE id=$2`, actor.account, created.seasonId);
    }
    const name = label(actor.phoneOnly ? actor.name : actor.username, 32);
    yield query(`INSERT INTO platform_memberships(id,season_id,account_id,name,name_key,joined_at)
      VALUES($1,$2,$3,$4,$5,$6)`, randomUUID(), created.seasonId, actor.account, name, key(name), now);
    if (body.action === 'create' && Object.hasOwn(body, 'friendGroupName')) {
      yield* followGroup(created.seasonId, actor.account);
    }
    return created;
  }
  const mine = yield* requireOwner(actor, identifier(body.seasonId));
  if (body.action === 'remove' && body.memberId === mine) forbidden();
  return yield* organize(body, now);
}

// Each action runs to completion inside a storage transaction. A guest credential
// only identifies a platform account and is never accepted by the football API.
export function* platformRequest(identity: Identity, input: unknown, clock: () => number, expectedViewer?: string): Steps<Result> {
  const now = clock();
  if (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input))) invalid();
  const body = input as Input;
  const actor = yield* authenticate(identity, now, body?.action === 'join');
  // Cookies can change in a different tab after the player sees the invite.
  // This precondition protects a stale form. It never grants permissions.
  const viewerTag = viewerFor(actor, identity);
  if (input === undefined) return { data: yield* directory(actor, identity, now), viewerTag };
  if (expectedViewer !== undefined && expectedViewer !== viewerTag) {
    throw new RequestError(409, 'VIEWER_CHANGED', 'Your sign-in changed. Reload and check your account before continuing.');
  }
  switch (body.action) {
    case 'archive':
    case 'archive-import':
    case 'archive-undo': {
      if (actor.role !== 'commissioner') throw new RequestError(403, 'FORBIDDEN', 'Only commissioners can review league archives.');
      const id = identifier(body.leagueId);
      if (body.action === 'archive') {
        requireFields(body, 'leagueId');
        return { data: yield* leagueArchive(id) };
      }
      const undo = body.action === 'archive-undo';
      requireFields(body, 'leagueId', 'revision', undo ? 'batchId' : 'rows');
      const { revision, batchId } = body;
      if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) invalid();
      if (undo && (typeof batchId !== 'number' || !Number.isSafeInteger(batchId) || batchId < 1)) invalid();
      const change = undo ? { batchId: Number(batchId) } : { rows: body.rows };
      return { data: yield* leagueArchive(id, { revision, change }) };
    }
    case 'draft': {
      const id = identifier(body.seasonId);
      if (body.manage === true) {
        yield* requireOwner(actor, id);
        const request = { ...body };
        delete request.manage;
        return { data: yield* seasonDraftRequest(id, true, undefined, request, now) };
      }
      return { data: yield* seasonDraftRequest(id, actor.role === 'commissioner', actor.account, body, now) };
    }
    case 'preview':
    case 'join':
    case 'enroll':
      return yield* acceptInvite(actor, body, now);
    case 'follow':
      requireFields(body, 'seasonId');
      return { data: yield* followGroup(identifier(body.seasonId), playerAccount(actor)) };
    case 'unfollow':
      requireFields(body, 'groupId');
      return { data: yield* leaveGroup(identifier(body.groupId), playerAccount(actor)) };
    case 'history':
      requireFields(body, 'groupId');
      return { data: yield* sharedHistory(identifier(body.groupId), actor.role === 'commissioner', actor.account) };
    case 'recover': {
      requireFields(body, 'code');
      if (actor.role !== 'signed-out') throw new RequestError(409, 'ACTIVE_SESSION', 'Sign out before restoring another account.');
      const raw = typeof body.code === 'string' ? body.code.replace(/[-\s]/g, '').toUpperCase() : '';
      const session = newSession(now);
      const [recovered] = yield query(`UPDATE platform_accounts SET session_hash=$1, expires_at=$2, recovery_hash=$3
        WHERE recovery_hash=$4 RETURNING id`, session.sessionHash, session.expires, session.recovery, digest(raw));
      if (!recovered) throw new RequestError(401, 'INVALID_CODE', 'Enter your current backup code.');
      yield query('DELETE FROM platform_sessions WHERE account_id=$1', String(recovered.id));
      return { data: { code: session.code }, guestCookie: session.token };
    }
    case 'backup': {
      requireFields(body);
      if (actor.role !== 'guest') throw new RequestError(403, 'GUEST_ONLY', 'Manage your account from your football home.');
      const { code, recovery } = newBackup();
      yield query('UPDATE platform_accounts SET recovery_hash=$1 WHERE id=$2', recovery, actor.account!);
      return { data: { code } };
    }
    case 'sign-out':
      requireFields(body);
      if (actor.role !== 'guest') throw new RequestError(403, 'GUEST_ONLY', 'Sign out from your football home.');
      if (identity.role !== 'guest') forbidden();
      const hash = digest(identity.token);
      yield query('DELETE FROM platform_sessions WHERE session_hash=$1 AND account_id=$2', hash, actor.account!);
      yield query('UPDATE platform_accounts SET session_hash=NULL,expires_at=NULL WHERE id=$1 AND session_hash=$2', actor.account!, hash);
      return { data: { ok: true }, guestCookie: '' };
    case 'create':
    case 'renew':
    case 'open':
    case 'close':
    case 'invite':
    case 'disable':
    case 'remove':
      return { data: actor.role === 'commissioner' ? yield* organize(body, now) : yield* managePersonal(actor, body, now) };
    default: invalid();
  }
}
