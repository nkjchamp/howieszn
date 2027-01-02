import { SLOTS } from './fixtures.ts';
import { eligibleSlots, fitDraftRoster, fitRoster } from './roster.ts';
import { scoreFixturePerformance } from './scoring.ts';
import type { Player, Position, Slot, StatFact } from './types.ts';
import type { DraftAsset, SeasonDraft } from './seasonDraft.ts';
import type { SampleResult } from './rehearsalResults.ts';
import type { WaiverRules } from './acquisition.mjs';

export const SEASON_WEEKS = 14;
export const LINEUP_ROUNDS = SLOTS.length + 2;
type Lineup = Record<Slot, string>;
type Lineups = Record<string, Lineup>;
type LineupWeek = {
  week: number;
  lineups: Lineups;
  /** New simulations include the whole pool. Team totals only include starters. */
  scores: Record<string, number>;
  totals: Record<string, number>;
};
export type LineupPickups = Extract<WaiverRules['mode'], 'free' | 'off'>;
export type LineupTransaction = { week: number; memberId: string; addId: string; dropId: string };
export type LineupSeasonState = { lineups: Lineups; weeks: LineupWeek[]; transactions?: LineupTransaction[] };

/** Draft picks never change. Replay moves through the selected week to include
 * both the six starters and that week's reserves even after a later pickup. */
export function lineupOwners(draft: SeasonDraft, week = SEASON_WEEKS) {
  const owners = new Map(draft.picks.map(p => [p.assetId, p.memberId]));
  for (const move of draft.lineupSeason?.transactions ?? []) {
    if (move.week > week) break;
    owners.delete(move.dropId);
    owners.set(move.addId, move.memberId);
  }
  return owners;
}

export function lineupRoster(draft: SeasonDraft, memberId: string, week = SEASON_WEEKS): Player[] {
  const players = new Map(draft.assets.map(a => [a.id, a.player]));
  return [...lineupOwners(draft, week)].flatMap(([id, owner]) => owner === memberId ? players.get(id) ?? [] : []);
}

/** Compute the same outcome for the manager's review and the server commit.
 * Preserve every possible starter and slot, then prefer the incoming player
 * over a reserve in a tie. A bench drop never displaces a starter. */
export function pickupLineup(draft: SeasonDraft, move: LineupTransaction): Lineup | null {
  const { memberId, week, addId, dropId } = move;
  const season = draft.lineupSeason;
  if (!season || draft.mode !== 'season-long' || draft.seasonFormat !== 'lineup' ||
      draft.status !== 'complete' || draft.pickups !== 'free' ||
      week !== season.weeks.length + 1 || week > SEASON_WEEKS || !draft.members.some(m => m.id === memberId)) return null;
  const owners = lineupOwners(draft);
  const incoming = draft.assets.find(a => a.id === addId)?.player;
  if (owners.has(addId) || owners.get(dropId) !== memberId || !incoming || incoming.id !== addId) return null;
  const roster = lineupRoster(draft, memberId), current = season.lineups[memberId];
  if (!validLineup(roster, current)) return null;
  const after = [incoming, ...roster.filter(p => p.id !== dropId)];
  const lineup = fitDraftRoster(after, current);
  return lineup && validLineup(after, lineup as Lineup) ? lineup as Lineup : null;
}

// Preserve draft order. A later pick may move a starter to another slot,
// but a bench pick never silently displaces an earlier starter.
function startersFor(players: Player[]) {
  const starters: Player[] = [];
  let lineup: Partial<Lineup> = {};
  for (const player of players) {
    const fit = fitRoster([...starters, player]);
    if (fit) {
      starters.push(player);
      lineup = fit;
      if (starters.length === SLOTS.length) break;
    }
  }
  return { starters, lineup };
}

export function lineupChoices(draft: SeasonDraft, memberId: string, pool: DraftAsset[]) {
  const eligible = new Set<string>();
  const players = lineupRoster(draft, memberId);
  if (players.length >= draft.rounds) return { eligible, fallback: undefined };
  const { starters, lineup } = startersFor(players);
  const bench = players.filter(p => !starters.includes(p));
  const fits = new Map<Position, Partial<Lineup> | null>();
  let starter, reserve;
  for (const { player } of pool) {
    if (!player) continue;
    // All undrafted players at one position have the same impact on slot coverage.
    if (!fits.has(player.position)) fits.set(player.position, fitRoster([...starters, player]));
    const fit = fits.get(player.position);
    if (!fit && bench.length >= draft.rounds - SLOTS.length) continue;
    eligible.add(player.id);
    // Keep SFLEX open for a QB when possible and diversify the two reserves.
    if (fit && (lineup.SFLEX || !fit.SFLEX || player.position === 'QB')) starter ??= player.id;
    if ((player.position === 'RB' || player.position === 'WR')
      && !bench.some(p => p.position === player.position)) reserve ??= player.id;
  }
  return { eligible, fallback: starter ?? reserve ?? eligible.values().next().value };
}

export function initialLineups(draft: SeasonDraft): Lineups | null {
  const teams: [string, Lineup][] = [];
  for (const { id } of draft.members) {
    const { lineup, starters } = startersFor(lineupRoster(draft, id));
    if (starters.length !== SLOTS.length) return null;
    teams.push([id, lineup as Lineup]);
  }
  return Object.fromEntries(teams);
}

/** Return a complete legal replacement, including any necessary flex moves. */
export function swappedLineup(draft: SeasonDraft, memberId: string, starterId: string, reserveId: string) {
  const current = draft.lineupSeason?.lineups[memberId];
  if (!current) return null;
  const ids = new Set(Object.values(current));
  if (!ids.delete(starterId) || reserveId === starterId || ids.has(reserveId)) return null;
  ids.add(reserveId);
  const players = lineupRoster(draft, memberId).filter(p => ids.has(p.id));
  return fitDraftRoster(players, current) as Lineup | null;
}

// Seed each performance independently, so a bench swap or replay never rerolls the slate.
export function weeklyStats(player: Player, week: number): StatFact['stats'] {
  let seed = week * 1009 + player.rank * 9173;
  function roll(max: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * max);
  }
  const bonus = Math.max(0, 18 - Math.floor(player.rank / 4));
  switch (player.position) {
    case 'QB':
      return { passingYards: 140 + bonus + roll(215), passingTouchdowns: roll(5), interceptions: roll(3), rushingYards: roll(50) };
    case 'RB': {
      const rushingYards = 20 + bonus + roll(95), rushingTouchdowns = roll(3), receptions = roll(6);
      return { rushingYards, rushingTouchdowns, receptions, receivingYards: receptions ? roll(30) : 0 };
    }
    case 'WR':
    case 'TE':
      return { receptions: 2 + roll(8), receivingYards: 12 + bonus + roll(100), receivingTouchdowns: roll(2) };
    case 'K':
      return { extraPoints: 1 + roll(4), fieldGoals: roll(5) };
    case 'DEF':
      return { sacks: 1 + roll(6), defensiveInterceptions: roll(3), defensiveTouchdowns: Number(roll(6) === 0) };
  }
}

// Sum hundredths so fractional points do not turn a tie into a win.
function lineupHundredths(lineup: Lineup, scores: LineupWeek['scores']) {
  return Object.values(lineup).reduce((n, id) => n + Math.round(scores[id] * 100), 0);
}

function validLineup(roster: Player[], lineup: Lineup) {
  return roster.length === LINEUP_ROUNDS && lineup && Object.keys(lineup).length === SLOTS.length
    && new Set(Object.values(lineup)).size === SLOTS.length && SLOTS.every(slot =>
      roster.some(p => p.id === lineup[slot] && eligibleSlots(p).includes(slot)));
}

export function simulateWeek(draft: SeasonDraft, lineups: Lineups, week: number): LineupWeek | null {
  // Recheck persisted rosters at lock, including after a restart or an upgrade.
  for (const { id } of draft.members) {
    if (!validLineup(lineupRoster(draft, id), lineups[id])) return null;
  }
  // Save free-agent performances too. Browsing the market may use these
  // scores only after the week locks, and never fills in missing old data.
  const scores = Object.fromEntries(draft.assets.flatMap(({ player }) =>
    player ? [[player.id, scoreFixturePerformance(player, weeklyStats(player, week)).total]] : []));
  const totals = Object.fromEntries(draft.members.map(({ id }) => [
    id, lineupHundredths(lineups[id], scores) / 100,
  ]));
  return { week, lineups: structuredClone(lineups), scores, totals };
}

/** Compare only the locked week's scores. Never project stats or change a saved lineup. */
export function lineupReplay(draft: SeasonDraft, memberId: string, week: number) {
  const final = draft.lineupSeason?.weeks[week - 1];
  if (draft.seasonFormat !== 'lineup' || !final || final.week !== week) return null;
  const saved = final.lineups[memberId];
  const roster = lineupRoster(draft, memberId, week);
  if (!validLineup(roster, saved) || !roster.every(p => Number.isFinite(final.scores[p.id]))) return null;
  const starters = new Set(Object.values(saved));
  const actual = Math.round(final.totals[memberId] * 100);
  if (lineupHundredths(saved, final.scores) !== actual) return null;

  // Exactly two reserves. Check all 28 bench pairs, including both reserves
  // starting together, and let the draft's slot solver handle flex moves.
  const choices = [];
  for (let i = 0; i < roster.length; i++) {
    for (let j = i + 1; j < roster.length; j++) {
      const six = roster.filter((_, index) => index !== i && index !== j);
      const lineup = fitDraftRoster(six, saved) as Lineup | null;
      if (!lineup) continue;
      const score = lineupHundredths(lineup, final.scores);
      const incoming = six.filter(p => !starters.has(p.id));
      const outgoing = [roster[i], roster[j]].filter(p => starters.has(p.id));
      choices.push({ lineup, total: score / 100, change: (score - actual) / 100, incoming, outgoing });
    }
  }
  // Prefer the recorded six when tied, then the fewest substitutions.
  choices.sort((a, b) => b.change - a.change || a.incoming.length - b.incoming.length);
  return choices.length ? { best: choices[0], swaps: choices.filter(c => c.incoming.length === 1) } : null;
}

// Circle schedule. Fix the last team (a vacant position for odd leagues)
// and rotate the rest. Reverse venues on the next pass through the draw.
export function footballSchedule<T>(teams: T[]) {
  const schedule: { id: string; round: number; home: T; away: T | null }[] = [];
  const cycle = teams.length % 2 ? teams.length : teams.length - 1;
  for (let week = 0; week < SEASON_WEEKS; week++) {
    const pivot = week % cycle;
    for (let i = 0; i <= Math.floor(cycle / 2); i++) {
      const left = teams[(pivot + i) % cycle];
      const right = i ? teams[(pivot - i + cycle) % cycle] : teams[cycle] ?? null;
      const swap = right && ((i || pivot) + Math.floor(week / cycle)) % 2;
      const home = swap ? right : left, away = swap ? left : right;
      schedule.push({ id: 'week-' + (week + 1) + '-' + (i + 1), round: week + 1, home, away });
    }
  }
  return schedule;
}

/** Only settled matchups enter the shared standings and rivalry history. */
export function lineupResults(draft: SeasonDraft): SampleResult[] {
  const weeks = draft.lineupSeason?.weeks;
  if (!weeks?.length) return [];
  return footballSchedule(draft.members).flatMap(({ id, round, home, away }) => {
    const snapshot = weeks[round - 1];
    if (!snapshot || !away) return [];
    return [{ gameId: id, homeScore: snapshot.totals[home.id], awayScore: snapshot.totals[away.id] }];
  });
}
