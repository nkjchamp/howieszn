import { draftSeatIndex } from './draftLayout.ts';
import { activeMs, clockEnd, quietEnd, slowSeconds, validQuietHours, type QuietHours } from './draft-time.mjs';
import type { DraftStyle, Player } from './types.ts';
import {
  initialLineups, lineupChoices, pickupLineup, SEASON_WEEKS, simulateWeek, swappedLineup,
  type LineupPickups, type LineupSeasonState, type LineupTransaction,
} from './lineupSeason.ts';
import { rehearsalPool } from './seasonDraftPools.ts';

export type SeasonDraftMode = 'bracket' | 'season-long';
export type DraftAsset = { id: string; name: string; detail: string; player?: Player };
export type SeasonDrafter = { id: string; name: string };
export type SeasonPick = {
  memberId: string; assetId: string; at: number;
  source: 'manual' | 'queue' | 'auto' | 'commissioner' | 'random';
};
export type SeasonDraftSetup = {
  seconds: number; deadline: number | null; autoFinish: boolean; style: DraftStyle;
  assignment?: 'random'; seasonFormat?: 'lineup'; autopick?: true; quietHours?: QuietHours;
  pickups?: LineupPickups;
  /** Meeting time only. A commissioner starts the draft explicitly. */
  scheduledAt?: number | null;
};
export type SeasonDraftPlan = SeasonDraftSetup & { revision: number };
export type SeasonDraftCommand =
  | ({ type: 'plan' } & SeasonDraftPlan)
  | ({ type: 'start'; planRevision?: number; confirmAutopick?: true } & SeasonDraftSetup)
  | { type: 'pick'; revision: number; assetId: string }
  | { type: 'queue'; revision: number; expectedQueue: string[]; assetIds: string[] }
  | { type: 'swap'; revision: number; week: number; starterId: string; reserveId: string }
  | ({ type: 'pickup'; revision: number } & LineupTransaction)
  | { type: 'pickup-policy'; revision: number; week: number; pickups: LineupPickups }
  | { type: 'simulate'; revision: number; week: number }
  | { type: 'pause' | 'resume' | 'auto'; revision: number };

export type SeasonDraft = SeasonDraftSetup & {
  mode: SeasonDraftMode;
  members: SeasonDrafter[];
  assets: DraftAsset[];
  rounds: number;
  picks: SeasonPick[];
  queues: Record<string, string[]>;
  revision: number;
  status: 'running' | 'paused' | 'complete' | 'closed';
  turnEndsAt: number | null;
  remainingMs: number | null;
  lineupSeason?: LineupSeasonState;
};

export class SeasonDraftError extends Error {
  name = 'SeasonDraftError';
}

function requireDraft(ok: unknown, message: string): asserts ok {
  if (!ok) throw new SeasonDraftError(message);
}

function turnEnd({ seconds, quietHours }: SeasonDraftSetup, now: number) {
  return seconds ? clockEnd(now, seconds * 1000, quietHours) : null;
}

/** Plans do not lock seats, freeze pools or start a timer. */
export function validateSeasonDraftSetup(mode: SeasonDraftMode, command: SeasonDraftSetup, now: number,
  planning = false): SeasonDraftSetup {
  const { seconds, deadline, autoFinish, style, seasonFormat, scheduledAt, quietHours, autopick, pickups } = command;
  requireDraft(mode === 'bracket' || mode === 'season-long', 'Choose a supported game.');
  requireDraft(style === 'snake' || style === 'linear', 'Choose a snake or linear draft.');
  requireDraft([0, 30, 60, 120, ...slowSeconds].includes(seconds), 'Choose a supported pick clock.');
  requireDraft(quietHours === undefined || (slowSeconds.includes(seconds) && validQuietHours(quietHours)),
    'Choose different pause and resume times and a time zone for a slow draft.');
  requireDraft(autopick === undefined || (autopick === true && seconds === 0), 'Autopick does not use a pick clock.');
  requireDraft(typeof autoFinish === 'boolean', 'Choose how to handle an unfinished draft.');
  requireDraft(deadline === null || (Number.isSafeInteger(deadline) && deadline > now && deadline < Date.UTC(10000, 0, 1)),
    'Choose a future competition deadline.');
  requireDraft(scheduledAt == null || (Number.isSafeInteger(scheduledAt) && scheduledAt > (planning ? now : 0)
    && scheduledAt < (deadline ?? Date.UTC(10000, 0, 1))), 'Choose a future meeting time before the competition deadline.');
  requireDraft(command.assignment === undefined, 'Use random assignment for this draw.');
  requireDraft(seasonFormat === undefined || (mode === 'season-long' && seasonFormat === 'lineup'),
    'Use weekly lineups only for Season Long.');
  requireDraft(pickups === undefined || (seasonFormat === 'lineup' && (pickups === 'free' || pickups === 'off')),
    'Choose free agency or turn pickups off for Season Long lineups.');
  return { seconds, deadline, autoFinish, style, ...(seasonFormat && { seasonFormat }), ...(autopick && { autopick }),
    ...(pickups && { pickups }),
    ...(scheduledAt !== undefined && { scheduledAt }), ...(quietHours && { quietHours: { ...quietHours } }) };
}

/** Freeze the join order and ranked sample pool for this rehearsal. */
export function startSeasonDraft(mode: SeasonDraftMode, members: readonly SeasonDrafter[],
  command: Extract<SeasonDraftCommand, { type: 'start' }>, now: number): SeasonDraft {
  const setup = validateSeasonDraftSetup(mode, command, now);
  requireDraft(command.confirmAutopick === setup.autopick, 'Confirm that Autopick will draft for every manager.');
  requireDraft(mode === 'bracket' ? [2, 4, 8, 16, 32, 64].includes(members.length)
    : members.length >= 2 && members.length <= 32, 'Check the manager count for this game.');
  requireDraft(members.every(m => typeof m.id === 'string' && m.id && typeof m.name === 'string' && m.name.trim())
    && new Set(members.map(m => m.id)).size === members.length, 'Each seat needs a distinct member.');
  const { assets, rounds } = rehearsalPool(mode, members.length, setup.seasonFormat);
  let draft: SeasonDraft = {
    ...setup, mode, members: members.map(({ id, name }) => ({ id, name })), assets, rounds,
    picks: [], queues: Object.fromEntries(members.map(m => [m.id, []])),
    revision: 1, status: 'running', turnEndsAt: turnEnd(setup, now), remainingMs: null,
  };
  if (setup.autopick) {
    do { draft = autoPick(draft, now, 'auto'); } while (draft.status !== 'complete');
  }
  return draft;
}

/** Scheduled member for a zero-based pick, including past and upcoming rounds. */
export function seasonDraftMemberAt(draft: SeasonDraft, index: number): string | null {
  const width = draft.members.length;
  if (!Number.isInteger(index) || index < 0 || index >= width * draft.rounds) return null;
  return draft.members[draftSeatIndex(index, width, draft.style)].id;
}

export function seasonDraftTurn(draft: SeasonDraft): string | null {
  if (draft.status === 'closed' || draft.status === 'complete') return null;
  return seasonDraftMemberAt(draft, draft.picks.length);
}

/** The caller authorizes the seat. Other viewers see the result of an automatic
 * pick, without any indication of whether a private queue determined it. */
export function seasonDraftView(draft: SeasonDraft, memberId: string | null): SeasonDraft {
  return {
    ...draft,
    queues: memberId ? { [memberId]: draft.queues[memberId] ?? [] } : {},
    picks: draft.picks.map(pick => pick.source !== 'manual' && pick.source !== 'random' && pick.memberId !== memberId
      ? { ...pick, source: 'auto' } : pick),
  };
}

function available(draft: SeasonDraft) {
  const taken = new Set(draft.picks.map(p => p.assetId));
  return draft.assets.filter(a => !taken.has(a.id));
}

function choices(draft: SeasonDraft, memberId: string) {
  const pool = available(draft);
  if (draft.seasonFormat === 'lineup') return lineupChoices(draft, memberId, pool);
  return { eligible: new Set(pool.map(a => a.id)), fallback: pool[0]?.id };
}

export function eligibleSeasonAssets(draft: SeasonDraft, memberId: string): Set<string> {
  return choices(draft, memberId).eligible;
}

/** The caller must use a viewer's private queue, never another player's queue. */
export function autoSeasonAsset(draft: SeasonDraft, memberId = seasonDraftTurn(draft)): string | null {
  if (!memberId || !draft.members.some(m => m.id === memberId) || !seasonDraftTurn(draft)) return null;
  const { eligible, fallback } = choices(draft, memberId);
  return draft.queues[memberId]?.find(id => eligible.has(id)) ?? fallback ?? null;
}

function pick(draft: SeasonDraft, at: number, source: SeasonPick['source'], assetId: string): SeasonDraft {
  const memberId = seasonDraftTurn(draft);
  requireDraft(memberId, 'There are no more picks.');
  const picks = [...draft.picks, { memberId, assetId, at, source }];
  const done = picks.length === draft.rounds * draft.members.length;
  // Remove the selection from everyone's queue, never just the picking manager's.
  const queues = Object.fromEntries(Object.entries(draft.queues).map(([id, ids]) => [id, ids.filter(a => a !== assetId)]));
  const next: SeasonDraft = {
    ...draft, picks, queues, revision: draft.revision + 1, remainingMs: null,
    status: done ? 'complete' : 'running', turnEndsAt: done ? null : turnEnd(draft, at),
  };
  if (done && draft.seasonFormat === 'lineup') {
    const lineups = initialLineups(next);
    requireDraft(lineups, 'Every team needs six eligible starters.');
    next.lineupSeason = { lineups, weeks: [] };
  }
  return next;
}

function autoPick(draft: SeasonDraft, at: number, source: 'commissioner' | 'auto'): SeasonDraft {
  const memberId = seasonDraftTurn(draft);
  requireDraft(memberId, 'There are no more picks.');
  const assetId = autoSeasonAsset(draft, memberId);
  requireDraft(assetId, 'No eligible choices remain.');
  return pick(draft, at, draft.queues[memberId]?.includes(assetId) ? 'queue' : source, assetId);
}

/**
 * Reconcile from the scheduled expiry, even after a restart or a long gap.
 * A competition deadline wins ties with a pick clock and applies during pauses.
 */
export function advanceSeasonDraft(draft: SeasonDraft, now: number): SeasonDraft {
  const end = draft.deadline;
  let next = draft;
  while (next.status === 'running' && next.turnEndsAt !== null && next.turnEndsAt <= now
    && (end === null || next.turnEndsAt < end)) {
    next = autoPick(next, next.turnEndsAt, 'auto');
  }
  if (end === null || now < end || next.status === 'complete' || next.status === 'closed') return next;
  if (!next.autoFinish) {
    return { ...next, status: 'closed', revision: next.revision + 1, turnEndsAt: null, remainingMs: null };
  }
  do { next = autoPick(next, end, 'auto'); } while (next.status !== 'complete');
  return next;
}

/** null denotes the organizer. Active season membership is verified by the caller. */
export function actSeasonDraft(draft: SeasonDraft, command: Exclude<SeasonDraftCommand, { type: 'start' | 'plan' }>,
  actor: string | null, now: number): SeasonDraft {
  const current = advanceSeasonDraft(draft, now);
  if (command.type === 'swap' || command.type === 'simulate' ||
      command.type === 'pickup' || command.type === 'pickup-policy') {
    const season = current.lineupSeason;
    requireDraft(current.mode === 'season-long' && current.seasonFormat === 'lineup' && current.status === 'complete'
      && season, 'Finish a Season Long lineup draft first.');
    requireDraft(command.revision === current.revision, 'The season changed. Check the latest lineups.');
    requireDraft(command.week === season.weeks.length + 1 && command.week <= SEASON_WEEKS,
      'Choose the current open week.');
    const revision = current.revision + 1;
    if (command.type === 'pickup-policy') {
      requireDraft(actor === null, 'Only the commissioner can change pickup rules.');
      requireDraft(command.pickups === 'free' || command.pickups === 'off', 'Choose free agency or turn pickups off.');
      return { ...current, revision, pickups: command.pickups };
    }
    if (command.type === 'simulate') {
      requireDraft(actor === null, 'Only the commissioner can simulate a week.');
      const week = simulateWeek(current, season.lineups, command.week);
      requireDraft(week, 'Check the six starters on each team before locking this week.');
      return { ...current, revision, lineupSeason: { ...season, weeks: [...season.weeks, week] } };
    }
    requireDraft(actor !== null && current.members.some(m => m.id === actor), 'Only a player can change their lineup.');
    if (command.type === 'pickup') {
      requireDraft(command.memberId === actor, 'Reopen your team for this season.');
      requireDraft(current.pickups === 'free', 'The commissioner has turned off pickups.');
      const move = { memberId: actor, week: command.week, addId: command.addId, dropId: command.dropId };
      const lineup = pickupLineup(current, move);
      requireDraft(lineup, 'Choose an available player and a drop that keeps six eligible starters.');
      return { ...current, revision, lineupSeason: { ...season,
        lineups: { ...season.lineups, [actor]: lineup }, transactions: [...(season.transactions ?? []), move] } };
    }
    const lineup = swappedLineup(current, actor, command.starterId, command.reserveId);
    requireDraft(lineup, 'Choose one of your starters and a reserve who fits the lineup.');
    return { ...current, revision, lineupSeason: { ...season, lineups: { ...season.lineups, [actor]: lineup } } };
  }
  requireDraft(current.status === 'running' || current.status === 'paused', 'The draft has ended.');
  requireDraft(command.revision === current.revision, 'The draft changed. Refresh and check the latest pick.');
  const running = current.status === 'running';
  if (command.type === 'queue') {
    requireDraft(actor !== null && current.members.some(m => m.id === actor), 'Only a player can set their queue.');
    // Private edits share a draft revision. Compare this player's saved order
    // before replacing it so a stale tab cannot overwrite a more recent edit.
    const saved = current.queues[actor];
    const expected = command.expectedQueue;
    requireDraft(Array.isArray(expected) && saved?.length === expected.length && saved.every((id, i) => id === expected[i]),
      'Your queue changed. Refresh and check its order before editing.');
    const ids = command.assetIds;
    const pool = new Set(available(current).map(a => a.id));
    requireDraft(Array.isArray(ids) && ids.length <= pool.size && new Set(ids).size === ids.length
      && ids.every(id => pool.has(id)), 'Choose each available option only once.');
    // A private preference must not invalidate a pending pick from another player.
    return { ...current, queues: { ...current.queues, [actor]: [...ids] } };
  }
  if (command.type === 'pick') {
    requireDraft(running, 'Wait for the commissioner to resume the draft.');
    requireDraft(actor !== null && actor === seasonDraftTurn(current), 'Wait for your turn.');
    requireDraft(eligibleSeasonAssets(current, actor).has(command.assetId), current.seasonFormat === 'lineup'
      ? 'Choose an available player who leaves room for six starters.'
      : 'That choice is unavailable. Check the latest board.');
    return pick(current, now, 'manual', command.assetId);
  }
  requireDraft(actor === null, 'Only the commissioner can manage this draft.');
  const revision = current.revision + 1;
  switch (command.type) {
    case 'pause':
      requireDraft(running, 'The draft is already paused.');
      return { ...current, status: 'paused', revision, turnEndsAt: null,
        remainingMs: current.turnEndsAt === null ? null : activeMs(now, current.turnEndsAt, current.quietHours) };
    case 'resume':
      requireDraft(!running, 'The draft is already running.');
      return { ...current, status: 'running', revision, remainingMs: null,
        turnEndsAt: current.remainingMs === null ? null : current.remainingMs === 0
          ? quietEnd(now, current.quietHours) ?? now : clockEnd(now, current.remainingMs, current.quietHours) };
    case 'auto':
      requireDraft(running, 'Resume the draft before making an automatic pick.');
      return autoPick(current, now, 'commissioner');
    default:
      throw new SeasonDraftError('Choose a supported draft action.');
  }
}
