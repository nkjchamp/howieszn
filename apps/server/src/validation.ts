import type { Command, LeagueRules, Position, StatKey } from '@howieszn/domain';
import { DRAFT_CLOCK_SECONDS, SLOTS } from '@howieszn/domain';

export class RequestError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message); this.name = 'RequestError'; this.status = status; this.code = code; this.details = details;
  }
}

const positions = new Set<Position>(['QB', 'RB', 'WR', 'TE', 'K', 'DEF']);
const slots = new Set<string>(SLOTS);
const statKeys = new Set<StatKey>(['passingYards', 'passingTouchdowns', 'interceptions', 'rushingYards', 'rushingTouchdowns', 'receptions', 'receivingYards', 'receivingTouchdowns', 'fumblesLost', 'extraPoints', 'fieldGoals', 'sacks', 'defensiveInterceptions', 'defensiveTouchdowns', 'nflTeamWins']);
const unsafe = new Set(['__proto__', 'constructor', 'prototype']);

function invalid(message: string): never { throw new RequestError(400, 'INVALID_REQUEST', message); }
function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(`${label} must be an object.`);
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, required: string[], optional: string[] = []): void {
  for (const key of required) if (!Object.hasOwn(value, key)) invalid(`Missing ${key}.`);
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(value)) if (!allowed.has(key)) invalid(`Unsupported field: ${key}.`);
}
function string(value: unknown, label: string, max = 160): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) invalid(`${label} must be a nonempty string of at most ${max} characters.`);
}
function number(value: unknown, label: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) invalid(`${label} must be a finite number within the safe numeric range.`);
}
function integer(value: unknown, label: string): asserts value is number {
  number(value, label);
  if (!Number.isSafeInteger(value) || value < 0) invalid(`${label} must be a nonnegative integer.`);
}
function boolean(value: unknown, label: string): asserts value is boolean {
  if (typeof value !== 'boolean') invalid(`${label} must be true or false.`);
}
function pickClock(value: unknown): void {
  if (!DRAFT_CLOCK_SECONDS.some(seconds => seconds === value)) invalid('Choose an available pick clock duration.');
}
function strings(value: unknown, label: string, max = 512): asserts value is string[] {
  if (!Array.isArray(value) || value.length > max) invalid(`${label} must be an array with at most ${max} items.`);
  for (const item of value) string(item, label);
}
function rejectUnsafe(value: unknown, depth = 0): void {
  if (depth > 20) invalid('Request nesting is too deep.');
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    if (unsafe.has(key)) invalid('Unsafe object field.');
    rejectUnsafe(item, depth + 1);
  }
}
function scoringRule(value: unknown): void {
  const rule = object(value, 'Scoring rule'); keys(rule, ['enabled', 'value', 'mode']);
  boolean(rule.enabled, 'enabled'); number(rule.value, 'Scoring value');
  if (rule.mode !== 'points' && rule.mode !== 'yardsPerPoint') invalid('Unsupported scoring mode.');
  if (rule.mode === 'yardsPerPoint' && rule.value <= 0) invalid('Yards per point must be positive.');
}
function scoringMap(value: unknown, all: boolean): void {
  const map = object(value, 'Scoring map');
  if (all) for (const key of statKeys) if (!Object.hasOwn(map, key)) invalid(`Missing scoring rule: ${key}.`);
  for (const [key, rule] of Object.entries(map)) {
    if (!statKeys.has(key as StatKey)) invalid(`Unsupported statistic: ${key}.`);
    scoringRule(rule);
    if ((rule as { mode: string }).mode === 'yardsPerPoint' && !key.endsWith('Yards')) invalid('Yardage ratios can only score yardage statistics.');
  }
}
function validateRules(value: unknown): asserts value is LeagueRules {
  const rules = object(value, 'Rules');
  keys(rules, ['ownership', 'benchAllocation', 'assignmentLock', 'fractionalYardage', 'correctionWindowHours', 'scoring'], ['draftDestination', 'draftStyle', 'benchSpots', 'draftAt']);
  if (Object.hasOwn(rules, 'draftAt') && rules.draftAt !== null) integer(rules.draftAt, 'Scheduled draft time');
  if (Object.hasOwn(rules, 'draftStyle') && rules.draftStyle !== 'snake' && rules.draftStyle !== 'linear') {
    invalid('Choose a snake or linear draft.');
  }
  if (Object.hasOwn(rules, 'benchSpots')) integer(rules.benchSpots, 'Bench spots per team');
  if (Object.hasOwn(rules, 'draftDestination') && rules.draftDestination !== 'team' && rules.draftDestination !== 'pool') {
    invalid('Choose whether to draft by team or into one pool per manager.');
  }
  if (!['team', 'manager'].includes(rules.ownership as string)) invalid('Unsupported ownership mode.');
  if (!['team', 'manager'].includes(rules.benchAllocation as string)) invalid('Unsupported bench allocation.');
  if (!['round-start', 'player-kickoff'].includes(rules.assignmentLock as string)) invalid('Unsupported assignment lock.');
  boolean(rules.fractionalYardage, 'fractionalYardage');
  number(rules.correctionWindowHours, 'correctionWindowHours');
  if (rules.correctionWindowHours < 24 || rules.correctionWindowHours > 48) invalid('Correction window must be between 24 and 48 hours.');
  const scoring = object(rules.scoring, 'Scoring'); keys(scoring, ['base', 'positions']); scoringMap(scoring.base, true);
  for (const [position, map] of Object.entries(object(scoring.positions, 'Position scoring'))) {
    if (!positions.has(position as Position)) invalid(`Unsupported position: ${position}.`);
    scoringMap(map, false);
  }
}

export interface CommandRequest { commandId: string; expectedRevision: number; command: Command }
export const MAX_COMMAND_ID_LENGTH = 160;

export function validateCommandRequest(value: unknown): CommandRequest {
  rejectUnsafe(value);
  const envelope = object(value, 'Request'); keys(envelope, ['commandId', 'expectedRevision', 'command']);
  string(envelope.commandId, 'commandId', MAX_COMMAND_ID_LENGTH); integer(envelope.expectedRevision, 'expectedRevision');
  const command = object(envelope.command, 'Command'); string(command.type, 'Command type');
  switch (command.type) {
    case 'league.configure':
      keys(command, ['type', 'name', 'managerCount', 'rules', 'seconds'], ['draftOrder']);
      string(command.name, 'League name', 80);
      if (![2, 4, 8, 16].some(count => count === command.managerCount)) invalid('Choose 2, 4, 8 or 16 managers.');
      if (Object.hasOwn(command, 'draftOrder')) {
        strings(command.draftOrder, 'Draft order', 16);
        if (command.draftOrder.length !== 16) invalid('Include all 16 teams in the draft order.');
        if (new Set(command.draftOrder).size !== 16) invalid('Each team must appear exactly once in the draft order.');
      }
      validateRules(command.rules);
      pickClock(command.seconds);
      break;
    case 'league.rename': keys(command, ['type', 'name']); string(command.name, 'League name', 100); break;
    case 'rules.update': keys(command, ['type', 'rules']); validateRules(command.rules); break;
    // Only the server clock can issue draft.expire.
    case 'draft.clock':
      keys(command, ['type', 'seconds']);
      pickClock(command.seconds);
      break;
    // The server alone supplies the provider field after checking access.
    case 'nfl.refresh': case 'draft.reset': keys(command, ['type']); break;
    case 'bracket.set':
      keys(command, ['type', 'teamIds']);
      strings(command.teamIds, 'Bracket teams', 16);
      if (command.teamIds.length !== 16 || new Set(command.teamIds).size !== 16) invalid('Include each of the 16 teams exactly once.');
      break;
    case 'draft.start':
      keys(command, ['type'], ['requireReady']);
      if (Object.hasOwn(command, 'requireReady') && command.requireReady !== true) invalid('requireReady must be true when provided.');
      break;
    case 'draft.pause': case 'draft.resume': case 'draft.autopick': case 'fixture.draftRemaining': case 'fixture.playRound': case 'round.advance': keys(command, ['type']); break;
    case 'rehearsal.draft':
      keys(command, ['type', 'through']);
      if (command.through !== 'round' && command.through !== 'end') invalid('Choose this round or the remaining draft.');
      break;
    case 'rehearsal.play':
      keys(command, ['type', 'stage']);
      if (command.stage !== 'halftime' && command.stage !== 'final') invalid('Choose halftime or final scores.');
      break;
    case 'rehearsal.ready':
      keys(command, ['type', 'ready']);
      boolean(command.ready, 'Lineup readiness');
      break;
    case 'rehearsal.settle': keys(command, ['type']); break;
    case 'draft.pick':
      keys(command, ['type', 'teamId', 'playerId', 'expectedPickIndex']);
      string(command.teamId, 'teamId'); string(command.playerId, 'playerId'); integer(command.expectedPickIndex, 'expectedPickIndex'); break;
    case 'draft.undo':
      keys(command, ['type', 'expectedPickIndex', 'expectedPlayerId', 'reason']);
      integer(command.expectedPickIndex, 'expectedPickIndex');
      if (command.expectedPlayerId !== null) string(command.expectedPlayerId, 'expectedPlayerId');
      string(command.reason, 'Undo reason');
      break;
    case 'draft.queue':
      keys(command, ['type', 'teamId', 'playerIds']); string(command.teamId, 'teamId'); strings(command.playerIds, 'playerIds');
      if (new Set(command.playerIds).size !== command.playerIds.length) invalid('Queue players must be unique.'); break;
    case 'draft.assign': {
      keys(command, ['type', 'rosters']);
      const teams = Object.entries(object(command.rosters, 'Team rosters'));
      // The league checks team IDs, ownership and the exact configured bench
      // size under its write lock. All teams must carry the same roster size.
      if (!teams.length || teams.length > 8) invalid('Send the roster for each of your teams.');
      const assigned = new Set<string>();
      let rosterSize: number | undefined;
      for (const [teamId, ids] of teams) {
        string(teamId, 'Team ID');
        strings(ids, 'Roster players');
        rosterSize ??= ids.length;
        if (ids.length < SLOTS.length || ids.length !== rosterSize) invalid('Give every team six starters and the same number of reserves.');
        for (const id of ids) {
          if (assigned.has(id)) invalid('Assign each player only once.');
          assigned.add(id);
        }
      }
      break;
    }
    case 'lineup.set': {
      keys(command, ['type', 'teamId', 'lineup']); string(command.teamId, 'teamId');
      const lineup = object(command.lineup, 'Lineup');
      for (const [slot, player] of Object.entries(lineup)) { if (!slots.has(slot)) invalid(`Unsupported slot: ${slot}.`); string(player, 'Lineup player'); }
      if (new Set(Object.values(lineup)).size !== Object.values(lineup).length) invalid('A player cannot start in two slots.'); break;
    }
    case 'feed.game': {
      keys(command, ['type', 'game']); const game = object(command.game, 'Game');
      keys(game, ['id', 'round', 'nflTeams', 'startsAt', 'status', 'winner', 'sourceRevision'], ['completedAt']);
      string(game.id, 'Game id'); integer(game.round, 'Game round'); if (game.round < 1 || game.round > 4) invalid('Game round must be 1–4.');
      strings(game.nflTeams, 'NFL teams', 2); if (game.nflTeams.length !== 2 || game.nflTeams[0] === game.nflTeams[1]) invalid('A game needs two distinct NFL teams.');
      number(game.startsAt, 'Game start'); integer(game.sourceRevision, 'Source revision');
      if (Object.hasOwn(game, 'completedAt')) {
        number(game.completedAt, 'Game completion');
        if (game.completedAt < game.startsAt) invalid('Game completion cannot precede its start.');
      }
      if (!['scheduled', 'live', 'final'].includes(game.status as string)) invalid('Unsupported game status.');
      if (game.winner !== null && !game.nflTeams.includes(game.winner as string)) invalid('Winner must belong to the game.'); break;
    }
    case 'feed.stats': {
      keys(command, ['type', 'fact']); const fact = object(command.fact, 'Stat fact');
      keys(fact, ['gameId', 'playerId', 'sourceRevision', 'stats', 'winBonusEligible']);
      string(fact.gameId, 'gameId'); string(fact.playerId, 'playerId'); integer(fact.sourceRevision, 'Source revision');
      if (fact.winBonusEligible !== null) boolean(fact.winBonusEligible, 'winBonusEligible');
      for (const [key, amount] of Object.entries(object(fact.stats, 'Statistics'))) { if (!statKeys.has(key as StatKey)) invalid(`Unsupported statistic: ${key}.`); number(amount, key); } break;
    }
    case 'matchup.settle':
      keys(command, ['type', 'matchupId', 'reason'], ['winnerTeamId']); string(command.matchupId, 'matchupId'); string(command.reason, 'Settlement reason', 1000);
      if (command.winnerTeamId !== undefined) string(command.winnerTeamId, 'winnerTeamId'); break;
    case 'matchup.keepPublished':
      keys(command, ['type', 'matchupId', 'reason']); string(command.matchupId, 'matchupId'); string(command.reason, 'Review decision reason', 1000); break;
    default: invalid('Unsupported command type.');
  }
  return value as CommandRequest;
}

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

export function validateCreation(input: unknown) {
  rejectUnsafe(input);
  const value = object(input, 'League');
  keys(value, ['name', 'managerNames'], ['rehearsal', 'liveWeek']);
  if (Object.hasOwn(value, 'liveWeek') && (value.liveWeek !== 16 || value.rehearsal === true)) {
    invalid('Choose either Week 16 live scoring or a simulated rehearsal.');
  }
  if (Object.hasOwn(value, 'rehearsal')) boolean(value.rehearsal, 'Rehearsal');
  string(value.name, 'League name', 80);
  strings(value.managerNames, 'Manager names', 16);
  return { name: value.name, managerNames: value.managerNames, rehearsal: value.rehearsal === true,
    ...(value.liveWeek === 16 && { liveWeek: 16 as const }) };
}
