import type { LeagueState } from '@howieszn/domain';
import type { CommandEnvelope, LeagueEnvelope, PublicEvent } from './store.ts';
import type { CommandRequest } from './validation.ts';

export type Awaitable<T> = T | Promise<T>;
export interface EventPage { events: PublicEvent[]; revision: number; truncated: boolean }
export interface CommandResult { envelope: CommandEnvelope; changed: boolean }
export interface ManagerAccess {
  managerId: string;
  inviteExpiresAt: number | null;
  sessionExpiresAt: number | null;
}

/** Both local SQLite and managed PostgreSQL expose the same committed view. */
export interface LeagueStorage {
  load(): Awaitable<LeagueState>;
  envelope(state?: LeagueState, actorId?: string): Awaitable<LeagueEnvelope>;
  command(request: CommandRequest, actorId?: string, sessionHash?: string): Awaitable<CommandResult>;
  createCommissionerSession?(sessionHash: string, expiresAt: number): Awaitable<void>;
  commissionerSessionExpiry?(sessionHash: string): Awaitable<number | null>;
  endCommissionerSession?(sessionHash: string): Awaitable<void>;
  issueInvite?(managerId: string, inviteHash: string, expiresAt: number): Awaitable<void>;
  redeemInvite?(inviteHash: string, sessionHash: string, expiresAt: number): Awaitable<string>;
  resolveSession?(sessionHash: string): Awaitable<string | null>;
  endSession?(sessionHash: string): Awaitable<boolean>;
  revokeAccess?(managerId: string): Awaitable<void>;
  accessList?(): Awaitable<ManagerAccess[]>;
  events(since: number, limit?: number): Awaitable<EventPage>;
  close(): Awaitable<void>;
}
