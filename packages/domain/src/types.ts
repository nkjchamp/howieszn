export type Position = 'QB' | 'RB' | 'WR' | 'TE' | 'K' | 'DEF';
export type Slot = 'SFLEX' | 'WR' | 'RB' | 'TE' | 'DEF/K' | 'FLEX';
export type ManagerCount = 2 | 4 | 8 | 16;
export type StatKey = 'passingYards' | 'passingTouchdowns' | 'interceptions' | 'rushingYards' | 'rushingTouchdowns' | 'receptions' | 'receivingYards' | 'receivingTouchdowns' | 'fumblesLost' | 'extraPoints' | 'fieldGoals' | 'sacks' | 'defensiveInterceptions' | 'defensiveTouchdowns' | 'nflTeamWins';
export interface ScoringRule { enabled: boolean; value: number; mode: 'points' | 'yardsPerPoint' }
export type DraftStyle = 'snake' | 'linear';
export interface LeagueRules {
  /** Snake reverses on even rounds. Linear repeats the initial order. */
  draftStyle?: DraftStyle;
  /** Optional meeting time in epoch milliseconds. The commissioner still starts the draft. */
  draftAt?: number | null;
  /** Legacy leagues draft straight to each team. The pool is divided once, before play. */
  draftDestination?: 'team' | 'pool';
  ownership: 'team' | 'manager';
  /** Initial non-scoring draft spots per team. Captures may grow a bench later. */
  benchSpots?: number;
  benchAllocation: 'team' | 'manager';
  assignmentLock: 'round-start' | 'player-kickoff';
  fractionalYardage: boolean;
  correctionWindowHours: number;
  scoring: { base: Record<StatKey, ScoringRule>; positions: Partial<Record<Position, Partial<Record<StatKey, ScoringRule>>>> };
}
export interface Manager { id: string; name: string; commissioner: boolean; benchPlayerIds: string[] }
export interface Player {
  id: string; name: string; position: Position; nflTeam: string; rank: number;
  fixture: boolean; inactive?: boolean;
  /** Reference points per game. Offense uses full PPR, independent of league settings. */
  pprPerGame?: number;
  /** Draft research only. Older fields may have just the totals. */
  regularSeason?: {
    games: number;
    stats: Partial<Record<StatKey, number>>;
    /** One sparse stat line per game. nflTeamWins is 1 for an eligible win,
     * 0 for a known non-bonus and absent when the result is unknown. */
    lines?: Partial<Record<StatKey, number>>[];
    /** NFL weeks in chronological order, one per line. Gaps are normal. */
    weeks?: number[];
  };
}
export interface NflField {
  season: number;
  asOf: number;
  source: string;
  projected: boolean;
  teams: {code: string; name: string; conference: 'AFC' | 'NFC'; seed: number}[];
  players: Player[];
}
export interface Team { id: string; name: string; managerId: string; playerIds: string[]; lineup: Partial<Record<Slot, string>>; lineups: Record<string, Partial<Record<Slot, string>>>; eliminatedRound: number | null }
export interface DraftPick { index: number; round: number; teamId: string; playerId: string | null; source: 'manager' | 'autopick' | 'fixture' }
export const DRAFT_CLOCK_SECONDS = [0, 30, 60, 90, 120, 3600] as const;
export type DraftClockSeconds = typeof DRAFT_CLOCK_SECONDS[number];
export interface DraftClock {
  seconds: Exclude<DraftClockSeconds, 0>;
  deadlineAt: number | null;
  remainingMs: number | null;
}
export interface Draft {
  /** Survives re-drafting so connected managers can discard stale local selections. */
  resetRevision?: number;
  /** Frozen at start. Older drafts have one pick per team. */
  roundSize?: number;
  status: 'lobby' | 'running' | 'paused' | 'complete';
  order: string[];
  picks: DraftPick[];
  queues: Record<string, string[]>;
  /** Server-only positions removed from each queue by pick index. Never sent to clients. */
  queueRemovals?: Record<string, Record<number, number>>;
  /** Immutable after Wild Card kickoff. Original pick seat IDs remain in picks. */
  assignments?: Record<string, string[]>;
  arrangedBy?: string[];
  clock?: DraftClock;
  /** Retain only the setting after the last pick. A reset starts a fresh clock. */
  completedClockSeconds?: DraftClockSeconds;
}
export interface Game { boxScoreComplete?: boolean; scores?: [number, number]; detail?: string; id: string; round: number; nflTeams: [string, string]; startsAt: number; completedAt?: number; status: 'scheduled' | 'live' | 'final'; winner: string | null; sourceRevision: number }
export interface StatFact { gameId: string; playerId: string; sourceRevision: number; stats: Partial<Record<StatKey, number>>; winBonusEligible: boolean | null }
export interface ScorePart { key: StatKey | 'roundingAdjustment'; label: string; raw: number; value: number; points: number }
export interface Score { total: number; parts: ScorePart[]; provisional: boolean; issues: string[] }
export interface Matchup {
  id: string; round: number; teamIds: [string, string]; status: 'provisional' | 'ready' | 'tied' | 'settled' | 'review';
  winnerTeamId: string | null; capturedPlayerIds: string[]; settlementReason: string | null; settledAt: number | null;
  scoreAtSettlement: [number, number] | null;
  manualResolution: boolean;
  rostersAtSettlement?: [string[], string[]] | null;
  lineupsAtSettlement?: [Partial<Record<Slot,string>>, Partial<Record<Slot,string>>] | null;
  correction?: CorrectionMetadata | null;
}
export interface CorrectionMetadata {
  status: 'applied' | 'pending' | 'kept';
  reason: string;
  detectedAt: number;
  previousWinnerTeamId: string | null;
  previousScores: [number, number];
  proposedWinnerTeamId: string | null;
  proposedScores: [number, number];
  windowClosesAt: number | null;
  nextRoundStarted: boolean;
  requiresLineupReview: boolean;
  decisionReason?: string;
}
export interface MatchupComputation { matchupId: string; scores: [number, number]; survivingStarters: [number, number]; winnerTeamId: string | null; status: 'provisional' | 'ready' | 'tied'; issues: string[] }
export interface AuditEvent { id: string; revision: number; at: number; actorId: string; type: string; summary: string }
export interface LeagueState {
  id: string; name: string; revision: number; phase: 'setup' | 'draft' | 'active' | 'archived'; round: number;
  managers: Manager[]; teams: Team[]; players: Player[]; rules: LeagueRules; draft: Draft;
  games: Game[]; stats: StatFact[]; matchups: Matchup[]; audit: AuditEvent[];
  /** Distinguish deliberate pairings from the original adjacent-seat bracket. */
  customBracket?: true;
  byeTeams?: Record<string, string[]>;
  roundFirstKickoffAt?: Record<string, number>;
  fixture: boolean;
  /** One live regular-season exhibition with the projected playoff draft pool. */
  liveWeek?: 16;
  /** Independent multiplayer league with a commissioner-selected NFL snapshot and simulated playoffs. */
  rehearsal?: true;
  /** Managers who have reviewed their lineups for this rehearsal round. */
  rehearsalReady?: string[];
  nfl?: Omit<NflField, 'players'>;
  draftField?: Omit<NflField, 'players'>;
}
export interface CommandContext {
  actorId: string;
  now: number;
  /** Live, authenticated lobby check-ins. Never part of a saved league or client command. */
  draftReady?: ReadonlySet<string>;
}
export type Command =
  | { type: 'league.configure'; name: string; managerCount: ManagerCount; rules: LeagueRules; seconds: DraftClockSeconds; draftOrder?: string[] }
  | { type: 'league.rename'; name: string }
  | { type: 'rules.update'; rules: LeagueRules }
  | { type: 'bracket.set'; teamIds: string[] }
  | { type: 'draft.clock'; seconds: DraftClockSeconds }
  | { type: 'draft.start'; requireReady?: true }
  | { type: 'draft.reset' }
  | { type: 'draft.pick'; teamId: string; playerId: string; expectedPickIndex: number }
  | { type: 'draft.queue'; teamId: string; playerIds: string[] }
  | { type: 'draft.assign'; rosters: Record<string, string[]> }
  | { type: 'draft.pause' }
  | { type: 'draft.undo'; expectedPickIndex: number; expectedPlayerId: string | null; reason: string }
  | { type: 'draft.resume' }
  | { type: 'draft.expire' } // Internal server command only.
  | { type: 'draft.close' } // Internal server command at first playoff kickoff.
  | { type: 'draft.autopick' }
  | { type: 'rehearsal.draft'; through: 'round' | 'end' }
  | { type: 'rehearsal.ready'; ready: boolean }
  | { type: 'rehearsal.play'; stage: 'halftime' | 'final' }
  | { type: 'rehearsal.settle' }
  | { type: 'fixture.draftRemaining' }
  | { type: 'lineup.set'; teamId: string; lineup: Partial<Record<Slot, string>> }
  | { type: 'nfl.refresh'; field?: NflField } // Only the server can supply the field.
  | { type: 'nfl.sync'; liveWeek?: 16; games: Game[]; stats: StatFact[]; field?: NflField } // Internal server command only.
  | { type: 'feed.game'; game: Game }
  | { type: 'feed.stats'; fact: StatFact }
  | { type: 'fixture.playRound' }
  | { type: 'matchup.settle'; matchupId: string; winnerTeamId?: string; reason: string }
  | { type: 'matchup.keepPublished'; matchupId: string; reason: string }
  | { type: 'round.advance' };
export class DomainError extends Error {
  code: string;
  details: Record<string, unknown>;
  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(message); this.name = 'DomainError'; this.code = code; this.details = details;
  }
}
