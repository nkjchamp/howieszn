import { SLOTS } from './fixtures.ts';
import { reviewHistory } from './history.ts';
import type { HistoryBatch, HistoryRow } from './history.ts';
import { eligibleSlots, fitRoster } from './roster.ts';
import { baseScoring, scorePerformance } from './scoring.ts';
import { seasonPlayers, weeklyStats } from './season-fixtures.ts';
import { DomainError } from './types.ts';
import type { Player, Score, Slot } from './types.ts';

type Lineup = Record<Slot, string>;
type Pair = [string, string];

export interface SeasonTeam {
  id: string;
  name: string;
  manager: string;
  playerIds: string[];
  lineup: Partial<Lineup>;
}

export interface SeasonWeek {
  lineups: Record<string, Lineup>;
  totals: Record<string, number>;
  scores: Record<string, Score>;
}

export interface SeasonState {
  revision: number;
  name: string;
  phase: 'setup' | 'draft' | 'lineup' | 'results' | 'complete';
  week: number;
  players: Player[];
  teams: SeasonTeam[];
  picks: string[];
  schedule: Pair[][];
  results: SeasonWeek[];
  history?: HistoryBatch[];
}

export interface SeasonStanding {
  teamId: string;
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  pointsAgainst: number;
}

export type SeasonCommand =
  | { type: 'start'; name: string; teamName: string; teamCount?: number }
  | { type: 'pick'; playerId: string }
  | { type: 'autodraft' }
  | { type: 'lineup'; lineup: Lineup }
  | { type: 'simulate' }
  | { type: 'advance' }
  | { type: 'history.import'; rows: HistoryRow[] }
  | { type: 'history.undo'; batchId: number }
  | { type: 'reset' };

const BENCH_SIZE = 2;
const SEASON_WEEKS = 14;
export const SEASON_TEAM_COUNTS: readonly number[] = Object.freeze([4, 6, 8, 10, 12, 14, 16, 32]);
export const SEASON_TEAM_COUNT_ERROR = `Choose a supported team count (${SEASON_TEAM_COUNTS.join(', ')}).`;
export const DEFAULT_SEASON_TEAM_COUNT = 12;
export const SEASON_DRAFT_ROUNDS = SLOTS.length + BENCH_SIZE;
const TEAMS = [
  ['Alex', 'Harbor Hawks'], ['Jordan', 'Lake Effect'], ['Sam', 'North Stars'],
  ['Casey', 'Redwood Rush'], ['Morgan', 'Bay Blitz'], ['Riley', 'Eastside Owls'],
  ['Taylor', 'Iron Wolves'], ['Cameron', 'Capitol Foxes'],
  ['Drew', 'Desert Comets'], ['Jamie', 'Union City'], ['Avery', 'Golden Bears'],
  ['Parker', 'West End'], ['Reese', 'Silver Spurs'], ['Quinn', 'Maple Kings'],
  ['Skyler', 'Prairie Thunder'], ['Rowan', 'Falcon Heights'],
  ['Blake', 'Coastal Kings'], ['Hayden', 'River Otters'], ['Charlie', 'Sunset Strikers'],
  ['Finley', 'Mountain Lions'], ['Jules', 'Summit Storm'], ['Devin', 'Harbor Lights'],
  ['Lane', 'Copper Canyon'], ['Reagan', 'Metro Jets'], ['Harper', 'Valley Vipers'],
  ['Robin', 'Pine Ridge'], ['Sydney', 'Cedar Rapids'], ['Kai', 'Island Waves'],
  ['Dakota', 'Gulf Coast'], ['Kendall', 'Racing Falcons'], ['Elliot', 'Alpine Foxes'],
  ['Emery', 'Ocean City'],
];

// Keep one seat fixed and rotate the others through all possible opponents.
function schedule(teams: SeasonTeam[]): Pair[][] {
  const seats = teams.map(team => team.id);
  const cycle = seats.length - 1;
  const partial = SEASON_WEEKS % cycle;
  const weeks: Pair[][] = [];
  for (let week = 0; week < SEASON_WEEKS; week++) {
    const lap = Math.floor(week / cycle);
    const pairs: Pair[] = [];
    for (let i = 0; i < seats.length / 2; i++) {
      const a = seats[i], b = seats[seats.length - 1 - i];
      // Reverse each rematch. Align the fixed seat with the partial cycle
      // so the weeks without a return match still split home and away evenly.
      const home = i === 0 ? week % 2 === partial % 2 : (i + lap) % 2 === 1;
      pairs.push(home ? [a, b] : [b, a]);
    }
    weeks.push(pairs);
    seats.splice(1, 0, seats.pop()!);
  }
  return weeks;
}

export function createSeason(teamCount = DEFAULT_SEASON_TEAM_COUNT): SeasonState {
  if (!SEASON_TEAM_COUNTS.includes(teamCount)) {
    throw new DomainError('INVALID_TEAM_COUNT', SEASON_TEAM_COUNT_ERROR);
  }
  const teams = TEAMS.slice(0, teamCount).map(([manager, name]) => ({
    id: manager.toLowerCase(), manager, name, playerIds: [], lineup: {},
  }));
  return {
    name: 'Sunday League', phase: 'setup', revision: 0, week: 1, teams,
    players: seasonPlayers(teamCount), picks: [], schedule: schedule(teams), results: [],
  };
}

// Keep the highest-ranked subset that fits. Re-fit after each addition so
// a flexible starter can move slots to make room for a specialist.
export function seasonDraftLineup(players: Player[]): Partial<Lineup> {
  const starters: Player[] = [];
  let lineup: Partial<Lineup> = {};
  for (const player of [...players].sort((a, b) => a.rank - b.rank)) {
    const fit = fitRoster([...starters, player]);
    if (fit) {
      starters.push(player);
      lineup = fit;
      if (starters.length === SLOTS.length) break;
    }
  }
  return lineup;
}

function draftTeam(state: SeasonState): SeasonTeam {
  const count = state.teams.length;
  const round = Math.floor(state.picks.length / count);
  const seat = state.picks.length % count;
  return state.teams[round % 2 ? count - 1 - seat : seat];
}

function roster(state: SeasonState, team: SeasonTeam): Player[] {
  return state.players.filter(p => team.playerIds.includes(p.id));
}

export function canPickSeasonPlayer(state: SeasonState, playerId: string): boolean {
  if (state.phase !== 'draft' || state.picks.includes(playerId)) return false;
  const player = state.players.find(p => p.id === playerId);
  if (!player) return false;
  const team = draftTeam(state);
  const next = [...roster(state, team), player];
  return next.length - Object.keys(seasonDraftLineup(next)).length <= BENCH_SIZE;
}

function autoPick(state: SeasonState, team: SeasonTeam): Player {
  const players = roster(state, team);
  const available = state.players.filter(p => !state.picks.includes(p.id));
  const filled = Object.keys(team.lineup).length;
  if (filled < SLOTS.length) {
    // Reserve superflex for a QB, unless the manager already filled it manually.
    const starter = available.find(p => {
      const next = seasonDraftLineup([...players, p]);
      if (!team.lineup.SFLEX && next.SFLEX && p.position !== 'QB') return false;
      return Object.keys(next).length > filled;
    });
    if (starter) return starter;
  }
  // Leave useful options for a bench substitution.
  const bench = players.filter(p => !Object.values(team.lineup).includes(p.id));
  const pick = available.find(p => (p.position === 'RB' || p.position === 'WR')
    && !bench.some(b => b.position === p.position) && canPickSeasonPlayer(state, p.id))
    ?? available.find(p => canPickSeasonPlayer(state, p.id));
  if (!pick) throw new DomainError('ROSTER_FULL', 'No eligible draft pick remains.');
  return pick;
}

function draft(state: SeasonState, manualId?: string) {
  const auto = manualId === undefined;
  while (state.picks.length < SEASON_DRAFT_ROUNDS * state.teams.length) {
    const team = draftTeam(state);
    if (!auto && manualId === undefined && team === state.teams[0]) return;
    const playerId = manualId ?? autoPick(state, team).id;
    team.playerIds.push(playerId);
    // An automatic bench pick should not displace an existing starter.
    if (manualId !== undefined || Object.keys(team.lineup).length < SLOTS.length) {
      team.lineup = seasonDraftLineup(roster(state, team));
    }
    state.picks.push(playerId);
    manualId = undefined;
  }
  state.phase = 'lineup';
}

function validateLineup(state: SeasonState, team: SeasonTeam, lineup: Partial<Lineup>): asserts lineup is Lineup {
  if (!lineup || Object.keys(lineup).length !== SLOTS.length || !SLOTS.every(slot => Object.hasOwn(lineup, slot))) {
    throw new DomainError('INVALID_LINEUP', 'Fill all six starting slots.');
  }
  if (new Set(Object.values(lineup)).size !== SLOTS.length) {
    throw new DomainError('DUPLICATE_PLAYER', 'Each player can start only once.');
  }
  const players = roster(state, team);
  for (const slot of SLOTS) {
    const player = players.find(p => p.id === lineup[slot]);
    if (!player) throw new DomainError('FOREIGN_PLAYER', 'Choose players on your roster.');
    if (!eligibleSlots(player).includes(slot)) throw new DomainError('INELIGIBLE_POSITION', `${player.name} cannot start at ${slot}.`);
  }
}

function simulate(state: SeasonState): SeasonWeek {
  const rules = { scoring: { base: baseScoring(), positions: {} }, fractionalYardage: true };
  const week: SeasonWeek = { lineups: {}, scores: {}, totals: {} };
  for (const team of state.teams) {
    const lineup = team.lineup;
    validateLineup(state, team, lineup);
    week.lineups[team.id] = { ...lineup };
    for (const p of roster(state, team)) {
      week.scores[p.id] = scorePerformance(rules, p.position, weeklyStats(p, state.week), true, null);
    }
    const cents = Object.values(lineup).reduce((sum, id) => sum + Math.round(week.scores[id].total * 100), 0);
    week.totals[team.id] = cents / 100;
  }
  return week;
}

function requirePhase(state: SeasonState, phase: SeasonState['phase']) {
  if (state.phase !== phase) throw new DomainError('INVALID_PHASE', 'This action is unavailable at this stage of the season.');
}

function validateName(value: string, max: number, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new DomainError('INVALID_NAME', `Use a ${label} name between 1 and ${max} characters.`);
  }
  return value.trim();
}

export function applySeasonCommand(state: SeasonState, command: SeasonCommand): SeasonState {
  if (command.type === 'reset') {
    const season = createSeason();
    if (state.history?.length) {
      season.name = state.name;
      season.history = structuredClone(state.history);
    }
    season.revision = state.revision + 1;
    return season;
  }
  if (command.type === 'start') {
    requirePhase(state, 'setup');
    const season = createSeason(command.teamCount === undefined ? state.teams.length : command.teamCount);
    season.name = validateName(command.name, 60, 'league');
    season.teams[0].name = validateName(command.teamName, 40, 'team');
    if (state.history?.length) season.history = structuredClone(state.history);
    season.phase = 'draft';
    season.revision = state.revision + 1;
    return season;
  }
  const next = structuredClone(state);
  switch (command.type) {
    case 'history.import': {
      const { additions, conflicts } = reviewHistory(state, command.rows);
      if (conflicts.length) throw new DomainError('HISTORY_CONFLICT', conflicts[0]);
      if (!additions.length) return state;
      next.history ??= [];
      next.history.push({ id: state.revision + 1, rows: additions });
      break;
    }
    case 'history.undo': {
      const index = next.history?.findIndex(batch => batch.id === command.batchId) ?? -1;
      if (!next.history || index < 0) throw new DomainError('UNKNOWN_BATCH', 'Choose an existing import to undo.');
      next.history.splice(index, 1);
      break;
    }
    case 'pick':
      requirePhase(state, 'draft');
      if (!canPickSeasonPlayer(state, command.playerId)) {
        throw new DomainError('INVALID_PICK', 'Choose an available player who leaves room for all six starters.');
      }
      draft(next, command.playerId);
      break;
    case 'autodraft':
      requirePhase(state, 'draft');
      draft(next);
      break;
    case 'lineup':
      requirePhase(state, 'lineup');
      validateLineup(state, state.teams[0], command.lineup);
      next.teams[0].lineup = { ...command.lineup };
      break;
    case 'simulate':
      requirePhase(state, 'lineup');
      next.results.push(simulate(state));
      next.phase = state.week === state.schedule.length ? 'complete' : 'results';
      break;
    case 'advance':
      requirePhase(state, 'results');
      next.week++;
      next.phase = 'lineup';
      break;
    default:
      throw new DomainError('INVALID_COMMAND', 'Unknown season action.');
  }
  next.revision++;
  return next;
}

export function seasonStandings(state: SeasonState): SeasonStanding[] {
  const byTeam = new Map(state.teams.map(({ id }) => [id, {
    teamId: id, rank: 0, wins: 0, losses: 0, ties: 0, pointsFor: 0, pointsAgainst: 0,
  }]));
  state.results.forEach(({ totals }, index) => {
    for (const [a, b] of state.schedule[index]) {
      for (const [id, opponent] of [[a, b], [b, a]]) {
        const row = byTeam.get(id)!;
        if (totals[id] > totals[opponent]) row.wins++;
        else if (totals[id] === totals[opponent]) row.ties++;
        else row.losses++;
        row.pointsFor += Math.round(totals[id] * 100);
        row.pointsAgainst += Math.round(totals[opponent] * 100);
      }
    }
  });
  const points = (row: SeasonStanding) => 2 * row.wins + row.ties;
  const compare = (a: SeasonStanding, b: SeasonStanding) => points(b) - points(a) || b.pointsFor - a.pointsFor;
  const rows = [...byTeam.values()].sort(compare);
  return rows.map((row, i) => {
    row.rank = i > 0 && compare(row, rows[i - 1]) === 0 ? rows[i - 1].rank : i + 1;
    return { ...row, pointsFor: row.pointsFor / 100, pointsAgainst: row.pointsAgainst / 100 };
  });
}
