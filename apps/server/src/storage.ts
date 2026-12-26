import type { LeagueState, SeasonState } from '@howieszn/domain';
import type { CommandEnvelope, LeagueEnvelope, PublicEvent } from './store.ts';
import type { CommandRequest } from './validation.ts';

export type Awaitable<T> = T | Promise<T>;
export interface EventPage { events: PublicEvent[]; revision: number; truncated: boolean }
export interface CommandResult { envelope: CommandEnvelope; changed: boolean }
export const SEASON_ID = 'season-long';

/** Both local SQLite and managed PostgreSQL expose the same committed view. */
export interface LeagueStorage {
  load(): Awaitable<LeagueState>;
  loadSeason(): Awaitable<SeasonState>;
  /** One conditional write. A concurrent winner makes this return false. */
  saveSeason(expectedRevision: number, state: SeasonState): Awaitable<boolean>;
  envelope(state?: LeagueState): Awaitable<LeagueEnvelope>;
  command(request: CommandRequest): Awaitable<CommandResult>;
  events(since: number, limit?: number): Awaitable<EventPage>;
  close(): Awaitable<void>;
}
