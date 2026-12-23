import { draftScheduleCutoff, type LeagueState } from '@howieszn/domain';
import type { GroupInfo, ManagerAccess } from './storage.ts';
import { RequestError } from './validation.ts';

export interface GroupInviteRow {
  invite_hash: string;
  expires_at: string | number;
}

/** A commissioner acting on a stale list must not replace a newly joined friend. */
export function checkMembership(access: ManagerAccess[], managerId: string, expected: boolean): void {
  if (Boolean(access.find(row => row.managerId === managerId)?.claimed) !== expected) {
    throw new RequestError(409, 'MEMBERSHIP_CHANGED', 'This spot has changed. Refresh the manager list and try again.');
  }
}

function open(row: ManagerAccess) {
  return !row.claimed && row.inviteExpiresAt === null;
}

export function groupStatus(state: LeagueState, access: ManagerAccess[], invite: GroupInviteRow | undefined, now: number, hash?: string): GroupInfo {
  const expiresAt = invite && Number(invite.expires_at) > now ? Number(invite.expires_at) : null;
  if (hash !== undefined && (!expiresAt || invite?.invite_hash !== hash)) {
    throw new RequestError(410, 'INVALID_INVITE', 'This group link has expired or been replaced. Ask for a new link.');
  }
  if (state.fixture || !state.nfl) throw new RequestError(409, 'GROUP_CLOSED', 'Group links are available for NFL leagues.');
  // A Week 16 lobby can miss kickoff without starting a draft. Check
  // inside the signup lock even if the friend opened the link beforehand.
  const cutoff = draftScheduleCutoff(state) ?? Infinity;
  const closed = state.phase !== 'setup' || state.draft.status !== 'lobby' || (state.liveWeek === 16 && now >= cutoff);
  const info: GroupInfo = {
    name: state.name, managerCount: state.managers.length, closed,
    claimedCount: 1 + access.filter(row => row.claimed).length,
    openCount: closed ? 0 : access.filter(open).length,
    expiresAt: closed ? null : expiresAt,
  };
  if (hash !== undefined) {
    requireOpening(info);
    const at = state.rules.draftAt;
    if (at && at > now && at < cutoff) info.draftAt = at;
  }
  return info;
}

export function requireOpening(info: GroupInfo) {
  if (info.closed) throw new RequestError(409, 'GROUP_CLOSED', 'Group signup has closed for this league.');
  if (!info.openCount) {
    const reserved = info.claimedCount < info.managerCount;
    throw new RequestError(409, 'LEAGUE_FULL', reserved ? 'All remaining spots are reserved.' : 'All manager spots are taken.', { reserved });
  }
}

const nameKey = (name: string) => name.normalize().replace(/\p{Default_Ignorable_Code_Point}/gu, '').trim().replace(/\s+/gu, ' ').toLowerCase();

/** Recheck the link and capacity inside the same league write lock as signup. */
export function claimSpot(state: LeagueState, access: ManagerAccess[], invite: GroupInviteRow | undefined,
  now: number, hash: string, name: string) {
  groupStatus(state, access, invite, now, hash ?? '');
  // Respect prefilled names when possible. Otherwise follow manager order,
  // independent of the commissioner’s draft order.
  const key = nameKey(name);
  const match = state.managers.find(entry => nameKey(entry.name) === key);
  const next = access.find(entry => open(entry) && (!match || entry.managerId === match.id));
  if (match && !next) {
    throw new RequestError(409, 'NAME_TAKEN', 'That name is already in the league. Try adding a last initial.');
  }
  const manager = state.managers.find(entry => entry.id === next?.managerId);
  if (!manager || manager.commissioner) throw new Error('Open manager spot is missing.');
  manager.name = name;
  const teams = state.teams.filter(team => team.managerId === manager.id);
  teams.forEach((team, index) => {
    team.name = teams.length === 1 ? name : name + ' · Team ' + String(index + 1).padStart(2, '0');
  });
  const revision = ++state.revision;
  state.audit.push({
    id: state.id + '-event-' + revision, revision, at: now, actorId: manager.id,
    type: 'manager.join', summary: name + ' joined the league.',
  });
  return { managerId: manager.id, revision };
}
