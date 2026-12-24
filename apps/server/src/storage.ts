import type { AccountEdit, AccountLookup, AccountLogin, ManagerAccount } from './manager-account.ts';
import type { LeagueState } from '@howieszn/domain';
import type { CommandEnvelope, LeagueEnvelope, PublicEvent } from './store.ts';
import type { CommandRequest } from './validation.ts';
import type { Steps } from './platform-db.ts';

export type Awaitable<T> = T | Promise<T>;
export interface EventPage { events: PublicEvent[]; revision: number; truncated: boolean }
export interface CommandResult { envelope: CommandEnvelope; changed: boolean }
export interface LeagueSummary {
  id: string;
  name: string;
  fixture: boolean;
  rehearsal?: true;
  liveWeek?: 16;
  phase: LeagueState['phase'];
  season?: number;
}
export interface ManagerAccess {
  managerId: string;
  inviteExpiresAt: number | null;
  sessionExpiresAt: number | null;
  /** A real league membership outlives all browser sessions. */
  claimed?: boolean;
  hasLogin?: true;
}
export interface GroupInfo {
  name: string;
  draftAt?: number;
  managerCount: number;
  openCount: number;
  claimedCount: number;
  expiresAt: number | null;
  closed: boolean;
}

/** Both local SQLite and managed PostgreSQL expose the same committed view. */
export interface LeagueStorage {
  /** Server-owned queries only. A single transaction spans the entire operation across memberships. */
  platformTransaction?<T>(steps: Steps<T>): Awaitable<T>;
  /** Only the root store owns the connection. Each returned store is bound to one league. */
  listLeagues?(): Awaitable<LeagueSummary[]>;
  createLeague?(state: LeagueState): Awaitable<LeagueStorage>;
  openLeague?(id: string): Awaitable<LeagueStorage | null>;
  load(): Awaitable<LeagueState>;
  envelope(state?: LeagueState, actorId?: string): Awaitable<LeagueEnvelope>;
  /** Avoid a second upstream fetch on retry. command still verifies the receipt under the write lock. */
  hasReceipt?(actorId: string, commandId: string): Awaitable<boolean>;
  /** Read the schedule and live check-ins under the write lock, after the receipt lookup. */
  command(request: CommandRequest, actorId?: string, sessionHash?: string,
    checkSchedule?: () => void, readDraftReady?: () => ReadonlySet<string>): Awaitable<CommandResult>;
  createCommissionerSession?(sessionHash: string, expiresAt: number): Awaitable<void>;
  commissionerSessionExpiry?(sessionHash: string): Awaitable<number | null>;
  endCommissionerSession?(sessionHash: string): Awaitable<void>;
  issueInvite?(managerId: string, inviteHash: string, expiresAt: number, expectedClaimed?: boolean): Awaitable<void>;
  redeemInvite?(inviteHash: string, sessionHash: string, expiresAt: number): Awaitable<string>;
  redeemInviteWithStatus?(inviteHash: string, sessionHash: string, expiresAt: number): Awaitable<{ managerId: string; firstJoin: boolean }>;
  groupMembership?(hash?: string): Awaitable<{ group: GroupInfo; access: ManagerAccess[] }>;
  groupInviteHash?(): Awaitable<string | null>;
  issueGroupInvite?(hash: string, expiresAt: number): Awaitable<void>;
  revokeGroupInvite?(): Awaitable<void>;
  redeemGroupInvite?(hash: string, name: string, sessionHash: string, expiresAt: number): Awaitable<{ managerId: string; revision: number }>;
  lookupAccount?(key: AccountLookup): Awaitable<ManagerAccount | null>;
  managerAccount?(managerId: string, sessionHash: string, edit?: AccountEdit): Awaitable<ManagerAccount>;
  resumeAccount?(managerId: string, proof: AccountLogin, sessionHash: string, expiresAt: number): Awaitable<void>;
  resolveSession?(sessionHash: string): Awaitable<string | null>;
  endSession?(sessionHash: string): Awaitable<boolean>;
  revokeAccess?(managerId: string, expectedClaimed?: boolean): Awaitable<void>;
  accessList?(): Awaitable<ManagerAccess[]>;
  events(since: number, limit?: number): Awaitable<EventPage>;
  close(): Awaitable<void>;
}
