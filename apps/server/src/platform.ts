import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { query, type Steps } from './platform-db.ts';
import { catchUpDraft, forgetDraftQueue, seasonDraftRequest } from './season-draft.ts';
import { RequestError } from './validation.ts';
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

type Actor = { role: Identity['role']; account?: string; name?: string; football?: string };
type Result = { data: object; guestCookie?: string; viewerTag?: string };

function invalid(message = 'Check the fields and try again.'): never {
  throw new RequestError(400, 'INVALID_REQUEST', message);
}
function requireFields(body: Input, ...fields: string[]) {
  if (Object.keys(body).length !== fields.length + 1 || fields.some(k => !Object.hasOwn(body, k))) invalid();
}
function label(value: unknown, max = 64) {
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

function* authenticate(identity: Identity, now: number, linking: boolean): Steps<Actor> {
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
      const [row] = yield query('SELECT id,display_name FROM platform_accounts WHERE session_hash=$1 AND expires_at>$2', digest(identity.token), now);
      return row ? { role: 'guest', account: String(row.id), name: String(row.display_name) } : { role: 'signed-out' };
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
  yourPick?: boolean;
  id: string; name: string; mode: string; year: number | null; phase: string; href?: string;
  capacity: number; count: number; members?: { id: string; name: string }[]; inviteExpiresAt?: number;
};
interface Group { id: string; name: string; seasons: Season[] }

// Join through an active membership before projecting any private competition or
// member data. The only football information visible to a guest is the group name.
const games = `SELECT s.id, s.season_year, s.capacity, s.invite_expires,
  d.status AS draft_status,d.turn_id,d.next_event_at,
  c.group_id, c.name, c.mode, COALESCE(l.state_json->>'name',g.name) AS group_name
  FROM platform_seasons s JOIN platform_competitions c ON s.competition_id=c.id
  JOIN platform_groups g ON g.id=c.group_id LEFT JOIN leagues l ON g.football_id=l.id
  LEFT JOIN season_drafts d ON d.season_id=s.id`;
const allowed = ` EXISTS (SELECT 1 FROM platform_memberships mine WHERE mine.season_id=s.id AND mine.account_id=$1 AND mine.removed_at IS NULL)`;

// Both engines support JSON -> and ->>. Avoid loading player pools, scores and
// private queues for every league just to render the switcher.
const footballRooms = `SELECT l.id, state_json->>'name' AS name, state_json->>'phase' AS phase,
    state_json->>'rehearsal' AS rehearsal, state_json->>'liveWeek' AS live_week,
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
      groups.set(id, { id, name: String(row.name), seasons: [{ id, mode: 'playoffs', name: title,
        year: row.season_year == null ? null : Number(row.season_year), phase: String(row.phase), href: '/?league=' + encodeURIComponent(id),
        capacity: managers.length, count: Number(row.claims) + 1 }] });
    }
  }
  if (admin || actor.account) {
    const rows = yield query(games + (admin ? '' : ' WHERE' + allowed) + ' ORDER BY s.season_year DESC,c.name,s.id',
      ...(admin ? [] : [actor.account!]));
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
      const { phase, turn } = row.next_event_at != null && Number(row.next_event_at) <= now
        ? yield* catchUpDraft(id, now) : { phase: String(row.draft_status ?? 'lobby'), turn: row.turn_id };
      group.seasons.push({ id, name: String(row.name), year: Number(row.season_year), mode: String(row.mode),
        phase, ...(phase === 'running' && mine.has(turn) && { yourPick: true }), capacity: Number(row.capacity), members, count: members.length,
        ...(admin && Number(row.invite_expires) > now && { inviteExpiresAt: Number(row.invite_expires) }) });
      groups.set(groupId, group);
    }
  }
  return { role: actor.role, name, groups: [...groups.values()] };
}

function* createSeason(body: Input): Steps<object> {
  const existing = Object.hasOwn(body, 'groupId');
  requireFields(body, existing ? 'groupId' : 'groupName', 'mode', 'name', 'year', 'capacity');
  const { mode, year, capacity } = body;
  const name = label(body.name);
  if (mode !== 'bracket' && mode !== 'season-long') invalid('Choose a game.');
  if (typeof year !== 'number' || !Number.isInteger(year) || year < 2000 || year > 2100) invalid('Choose a valid season year.');
  if (typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 2 ||
      (mode === 'bracket' ? ![2,4,8,16,32,64].includes(capacity) : capacity > 32)) invalid('Choose a supported number of managers.');
  const groupId = existing ? identifier(body.groupId) : randomUUID();
  if (!existing) {
    yield query('INSERT INTO platform_groups(id,name) VALUES($1,$2)', groupId, label(body.groupName));
  } else {
    const [known] = yield query('SELECT id FROM platform_groups WHERE id=$1', groupId);
    if (!known) {
      const [league] = yield query("SELECT state_json->>'name' AS name FROM leagues WHERE id=$1 AND id<>$2", groupId, DEFAULT_LEAGUE_ID);
      if (!league) throw new RequestError(404, 'GROUP_NOT_FOUND', 'Select an existing league.');
      yield query('INSERT INTO platform_groups(id,name,football_id) VALUES($1,$2,$1)', groupId, String(league.name));
    }
  }
  // Same named game in this group recurs each year. Never copy the old roster.
  const [previous] = yield query('SELECT id FROM platform_competitions WHERE group_id=$1 AND mode=$2 AND name_key=$3', groupId, mode, key(name));
  const competitionId = previous ? String(previous.id) : randomUUID();
  if (!previous) yield query('INSERT INTO platform_competitions(id,group_id,mode,name,name_key) VALUES($1,$2,$3,$4,$5)',
    competitionId, groupId, mode, name, key(name));
  const seasonId = randomUUID();
  const [inserted] = yield query(`INSERT INTO platform_seasons(id,competition_id,season_year,capacity)
    VALUES($1,$2,$3,$4) ON CONFLICT(competition_id,season_year) DO NOTHING RETURNING id`, seasonId, competitionId, year, capacity);
  if (!inserted) throw new RequestError(409, 'SEASON_EXISTS', 'This game already has a season for that year.');
  return { seasonId };
}

function* organize(body: Input, now: number): Steps<object> {
  if (body.action === 'create') return yield* createSeason(body);
  const id = identifier(body.seasonId);
  if (body.action === 'remove') {
    requireFields(body, 'seasonId', 'memberId', ...(Object.hasOwn(body, 'draftStarted') ? ['draftStarted'] : []));
    const [started] = yield query('SELECT 1 FROM season_drafts WHERE season_id=$1', id);
    if (!!started !== (body.draftStarted === true)) {
      throw new RequestError(409, 'DRAFT_CHANGED', 'The draft changed. Refresh the season before removing a member.');
    }
    const [removed] = yield query(`UPDATE platform_memberships SET removed_at=$1
      WHERE id=$2 AND season_id=$3 AND removed_at IS NULL RETURNING id`, now, identifier(body.memberId), id);
    if (!removed) throw new RequestError(409, 'MEMBER_CHANGED', 'Refresh this season and check the manager list.');
    yield* forgetDraftQueue(id, String(removed.id), now);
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

function* acceptInvite(actor: Actor, body: Input, now: number): Steps<Result> {
  const joining = body.action === 'join';
  if (joining) requireFields(body, 'token', 'name');
  else requireFields(body, 'token');
  if (typeof body.token !== 'string' || !/^[\w-]{43}$/.test(body.token)) invalid('Check your invitation link.');
  const [season] = yield query(games + ' WHERE s.invite_hash=$1 AND s.invite_expires>$2', digest(body.token), now);
  if (!season) throw new RequestError(410, 'INVALID_INVITE', 'This invitation expired or was replaced. Ask for a new link.');
  const seasonId = String(season.id);
  const [active] = yield query(`SELECT COUNT(*) AS n, COUNT(CASE WHEN account_id=$1 THEN 1 END) AS mine
    FROM platform_memberships WHERE season_id=$2 AND removed_at IS NULL`, actor.account ?? null, seasonId);
  const count = Number(active.n), joined = Number(active.mine) > 0;
  if (!joining) return { data: {
    groupName: season.group_name, mode: season.mode, name: season.name, year: Number(season.season_year),
    count, capacity: Number(season.capacity), joined,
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

// Each action runs to completion inside a storage transaction. A guest credential
// only identifies a platform account and is never accepted by the football API.
export function* platformRequest(identity: Identity, input: unknown, clock: () => number, expectedViewer?: string): Steps<Result> {
  const now = clock();
  if (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input))) invalid();
  const body = input as Input;
  const actor = yield* authenticate(identity, now, body?.action === 'join');
  // Cookies can change in a different tab after the player sees the invite.
  // This precondition protects a stale form. It never grants permissions.
  const session = actor.role === 'signed-out' ? '' : identity.role === 'guest' ? identity.token
    : identity.role === 'signed-out' ? '' : identity.sessionHash ?? '';
  const viewerTag = digest('directory:' + actor.role + ':' + session);
  if (input === undefined) return { data: yield* directory(actor, identity, now), viewerTag };
  if (expectedViewer !== undefined && expectedViewer !== viewerTag) {
    throw new RequestError(409, 'VIEWER_CHANGED', 'Your sign-in changed. Reload and check your account before continuing.');
  }
  switch (body.action) {
    case 'draft':
      return { data: yield* seasonDraftRequest(identifier(body.seasonId), actor.role === 'commissioner', actor.account, body, now) };
    case 'preview':
    case 'join':
      return yield* acceptInvite(actor, body, now);
    case 'recover': {
      requireFields(body, 'code');
      if (actor.role !== 'signed-out') throw new RequestError(409, 'ACTIVE_SESSION', 'Sign out before restoring another account.');
      const raw = typeof body.code === 'string' ? body.code.replace(/[-\s]/g, '').toUpperCase() : '';
      const session = newSession(now);
      const [recovered] = yield query(`UPDATE platform_accounts SET session_hash=$1, expires_at=$2, recovery_hash=$3
        WHERE recovery_hash=$4 RETURNING id`, session.sessionHash, session.expires, session.recovery, digest(raw));
      if (!recovered) throw new RequestError(401, 'INVALID_CODE', 'Enter your current guest backup code.');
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
      yield query('UPDATE platform_accounts SET session_hash=NULL,expires_at=NULL WHERE id=$1', actor.account!);
      return { data: { ok: true }, guestCookie: '' };
    case 'create':
    case 'invite':
    case 'disable':
    case 'remove':
      if (actor.role !== 'commissioner') throw new RequestError(403, 'FORBIDDEN', 'Only commissioners can manage seasons.');
      return { data: yield* organize(body, now) };
    default: invalid();
  }
}
