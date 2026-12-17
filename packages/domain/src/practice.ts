import { validSeason } from './draftRates.ts';
import { applyCommand, benchSpots, draftLayout, draftQueueKey, draftRounds, getCurrentDraftTeam, maxBenchSpots } from './index.ts';
import { createNflLeague } from './nfl.ts';
import { copy } from './scoring.ts';
import { createFixtureLeague, FEATURED_PLAYER_COUNT, fixtureSeats, isManagerCount } from './fixtures.ts';
import { DomainError } from './types.ts';
import type { Command, LeagueRules, LeagueState, ManagerCount, NflField, Player, Position } from './types.ts';

// The manager and team indexes refer to the original fixture arrays, starting
// at zero. Swapping seats preserves team numbers without copying league data.
type PracticeRules = Pick<LeagueRules, 'benchSpots' | 'draftStyle'> & { benchAllocation?: 'manager' };
export type PracticeOrder = { managerCount: ManagerCount; managerIndex: number; order: number[] } & PracticeRules;
export type PracticeLayout = (({ teams: 1 | 4; seat: number } & PracticeRules) | PracticeOrder) & { draftDestination?: 'pool' };
export type PracticeConfig = PracticeLayout & { seed: number };
type PracticeInput = Extract<Command, { type: 'draft.pick' | 'draft.queue' | 'draft.autopick' | 'fixture.draftRemaining' | 'draft.assign' }>;
export type PracticeDraft = {
  config: PracticeConfig;
  state: LeagueState;
  viewerId: string;
  inputs: readonly PracticeInput[];
  // Only pick boundaries keep an in-memory snapshot. Queue edits share the same undo target.
  previous?: PracticeDraft;
};

const PRACTICE_ID = 'solo-practice';
const MAX_SAVE_LENGTH = 1_000_000;

function maxInputs(config: PracticeConfig) {
  // Keep the final value of each queue per turn and one optional post-draft split.
  const teams = 'teams' in config ? config.teams : 16 / config.managerCount;
  const turns = draftRounds(config) * teams;
  return config.draftDestination === 'pool' ? turns * 2 + 1 : turns * (teams + 1);
}

function hasFields<Key extends string>(value: unknown, fields: Key[]): value is Record<Key, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
}

function integerIn(value: unknown, min: number, max: number) {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function validConfig(value: unknown): value is PracticeConfig {
  if (value && typeof value === 'object' && 'draftStyle' in value) {
    const { draftStyle, ...layout } = value;
    return (draftStyle === 'snake' || draftStyle === 'linear') && validConfig(layout);
  }
  if (value && typeof value === 'object' && 'benchAllocation' in value) {
    const { benchAllocation, ...layout } = value;
    return benchAllocation === 'manager' && !('draftDestination' in layout) && validConfig(layout);
  }
  if (value && typeof value === 'object' && 'benchSpots' in value) {
    const { benchSpots, ...layout } = value;
    return integerIn(benchSpots, 0, Number.MAX_SAFE_INTEGER) && validConfig(layout);
  }
  if (value && typeof value === 'object' && 'draftDestination' in value) {
    const { draftDestination, ...layout } = value;
    // Older saved practices omit this field and retain per-team drafts.
    return draftDestination === 'pool' && validConfig(layout)
      && ('teams' in layout ? layout.teams > 1 : layout.managerCount < 16);
  }
  if (hasFields(value, ['teams', 'seat', 'seed'])) {
    return (value.teams === 1 || value.teams === 4)
      && integerIn(value.seat, 1, 16 / value.teams) && integerIn(value.seed, 0, 0xffffffff);
  }
  if (!hasFields(value, ['managerCount', 'managerIndex', 'order', 'seed'])) return false;
  const { managerCount, managerIndex, order, seed } = value;
  if (typeof managerCount !== 'number' || !isManagerCount(managerCount)
    || !integerIn(managerIndex, 0, managerCount - 1) || !integerIn(seed, 0, 0xffffffff)
    || !Array.isArray(order) || order.length !== 16) return false;
  for (let i = 0; i < order.length; i++) {
    if (!Object.hasOwn(order, i) || !integerIn(order[i], 0, 15)) return false;
  }
  return new Set(order).size === 16;
}

function validInput(value: unknown, config: PracticeConfig): value is PracticeInput {
  if (!value || typeof value !== 'object' || !('type' in value)) return false;
  switch (value.type) {
    case 'draft.pick':
      return hasFields(value, ['type', 'teamId', 'playerId', 'expectedPickIndex'])
        && typeof value.teamId === 'string' && typeof value.playerId === 'string'
        && value.playerId.length > 0 && Number.isInteger(value.expectedPickIndex);
    case 'draft.queue':
      return hasFields(value, ['type', 'teamId', 'playerIds']) && typeof value.teamId === 'string'
        && Array.isArray(value.playerIds) && value.playerIds.every(id => typeof id === 'string');
    case 'draft.assign':
      return hasFields(value, ['type', 'rosters']) && !!value.rosters && typeof value.rosters === 'object'
        && !Array.isArray(value.rosters) && Object.keys(value.rosters).length <= 8
        && Object.values(value.rosters).every(ids => Array.isArray(ids) && ids.length === draftRounds(config)
          && ids.every(id => typeof id === 'string'));
    case 'draft.autopick':
    case 'fixture.draftRemaining':
      return hasFields(value, ['type']);
    default:
      return false;
  }
}

function commissioner(state: LeagueState): string {
  return state.managers.find(manager => manager.commissioner)!.id;
}

// Preserve the featured players. The rest of the fixture is generated by
// position, so mix those groups to avoid entire rounds of one position.
// Defenses and kickers enter the sample rankings in the fifth round.
function practiceRanks(players: Player[]) {
  const ranked = players.slice(0, FEATURED_PLAYER_COUNT);
  const pool = players.slice(FEATURED_PLAYER_COUNT);
  const cycle: Position[] = ['RB', 'WR', 'TE', 'QB', 'RB', 'WR', 'TE', 'DEF', 'K'];
  while (pool.length) {
    const before = pool.length;
    for (const position of cycle) {
      if (ranked.length < 64 && (position === 'DEF' || position === 'K')) continue;
      const index = pool.findIndex(player => player.position === position);
      if (index >= 0) ranked.push(pool.splice(index, 1)[0]);
    }
    if (before === pool.length) { ranked.push(...pool); break; }
  }
  return ranked.map((player, index) => ({ ...player, rank: index + 1 }));
}

// Vary opponents' rankings by fewer than eight places. A pick-specific seed keeps
// undo and reload deterministic without storing random state or changing the visible ranks.
function simulate(state: LeagueState, viewerId: string, seed: number, finish = false): LeagueState {
  const actorId = commissioner(state);
  for (;;) {
    const team = getCurrentDraftTeam(state);
    if (!team || (team.managerId === viewerId && !finish)) return state;
    let random = seed + Math.imul(state.draft.picks.length, 0x9e3779b9);
    const players = team.managerId === viewerId ? state.players : state.players.map(player => {
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      return { ...player, rank: player.rank + 8 * random / 0x100000000 };
    });
    const next = applyCommand({ ...state, players }, { type: 'draft.autopick' }, { actorId, now: state.revision });
    next.players = state.players;
    state = next;
  }
}

export function startPractice(options: PracticeConfig, field?: NflField): PracticeDraft {
  return createPractice(options, field, false);
}

function createPractice(options: PracticeConfig, field: NflField | undefined, legacyPool: boolean): PracticeDraft {
  if (!validConfig(options)) throw new DomainError('INVALID_PRACTICE', 'Choose a valid manager and draft order.');
  const config = { ...options };
  if ('order' in config) config.order = [...config.order];
  const { managerCount, managerIndex } = 'order' in config ? config
    : { managerCount: config.teams === 1 ? 16 : 4, managerIndex: config.seat - 1 } as const;
  // Always start with empty teams and fresh CPU identities. The public NFL
  // field is the only data that carries over from a user's actual league.
  const optionsForRoom = { id: PRACTICE_ID, name: 'Solo practice', now: 0 };
  const fixture = field
    ? createNflLeague({ ...optionsForRoom, managerNames: fixtureSeats(managerCount).managers.map(m => m.name), field })
    : createFixtureLeague({ ...optionsForRoom, managerCount });
  // A saved draft keeps the length it started with, including old six-round saves.
  if (benchSpots(config) > maxBenchSpots(fixture.players)) {
    throw new DomainError('INVALID_PRACTICE', 'This player pool cannot fill that many bench spots.');
  }
  fixture.rules.benchSpots = benchSpots(config);
  delete fixture.draft.clock;
  if (config.draftStyle) fixture.rules.draftStyle = config.draftStyle;
  if (config.benchAllocation) fixture.rules.benchAllocation = config.benchAllocation;
  if (config.draftDestination === 'pool') fixture.rules.draftDestination = 'pool';
  // Earlier pooled practices used all 16 seats each round. Replay those exact
  // turns so saved manual picks and queued selections still belong to the user.
  if (legacyPool) fixture.draft.roundSize = 16;
  if ('order' in config) fixture.draft.order = config.order.map(index => fixture.teams[index].id);
  if (!field) fixture.players = practiceRanks(fixture.players);
  const viewerId = fixture.managers[managerIndex].id;
  const host = fixture.managers.find(manager => manager.id !== viewerId)!;
  for (const manager of fixture.managers) {
    manager.commissioner = manager === host;
    manager.name = manager.id === viewerId ? 'You' : manager.name + ' (CPU)';
  }
  for (const [index, team] of fixture.teams.entries()) {
    const manager = fixture.managers.find(m => m.id === team.managerId)!;
    const name = manager.id === viewerId ? 'Your team' : manager.name;
    const number = Math.floor(index / fixture.managers.length) + 1;
    team.name = managerCount === 16 ? name : name + ' ' + String(number).padStart(2, '0');
  }
  const started = applyCommand(fixture, { type: 'draft.start' }, { actorId: host.id, now: 0 });
  return { config, viewerId, state: simulate(started, viewerId, config.seed), inputs: [] };
}

export function playPractice(draft: PracticeDraft, command: Command, expectedRevision: number): PracticeDraft {
  const { state, config, viewerId } = draft;
  if (state.id !== PRACTICE_ID || !validInput(command, config)) {
    throw new DomainError('INVALID_PRACTICE', 'Only draft picks, queue edits and team assignments are available in practice.');
  }
  if (expectedRevision !== state.revision) {
    throw new DomainError('REVISION_CONFLICT', 'The practice draft changed. Review your pick and try again.');
  }
  if (command.type === 'draft.assign') {
    // Save just the latest complete split. Undo still restores the previous
    // draft turn, even after making several changes in the recap.
    const next = applyCommand(state, command, { actorId: viewerId, now: state.revision });
    const inputs = draft.inputs.filter(input => input.type !== 'draft.assign');
    return { ...draft, state: next, inputs: [...inputs, copy(command)] };
  }

  const current = getCurrentDraftTeam(state);
  if (!current) throw new DomainError('DRAFT_COMPLETE', 'Practice is complete. Undo a pick or start another draft.');
  if (current.managerId !== viewerId) throw new DomainError('TURN_CHANGED', 'It is not your turn.');

  const input = command.type === 'draft.queue' ? { ...command, playerIds: [...command.playerIds] } : { ...command };
  const inputs = [...draft.inputs];
  if (input.type === 'draft.queue') {
    const queued = applyCommand(state, input, { actorId: viewerId, now: state.revision });
    // Queue edits replace the whole list. Only its last value before each pick
    // affects replay or undo. Keep live revisions distinct for pending confirmations.
    for (let i = inputs.length - 1; i >= 0; i--) {
      const prior = inputs[i];
      if (prior.type !== 'draft.queue') break;
      if (draftQueueKey(state, prior.teamId) === draftQueueKey(state, input.teamId)) {
        inputs.splice(i, 1);
        break;
      }
    }
    inputs.push(input);
    return { ...draft, state: queued, inputs };
  }

  let picked = state;
  const finish = input.type === 'fixture.draftRemaining';
  if (!finish) {
    const actorId = input.type === 'draft.autopick' ? commissioner(state) : viewerId;
    picked = applyCommand(state, input, { actorId, now: state.revision });
  }
  inputs.push(input);
  return { config, viewerId, state: simulate(picked, viewerId, config.seed, finish), inputs, previous: draft };
}

export function canUndoPractice(draft: PracticeDraft): boolean {
  return draft.previous !== undefined;
}

export function undoPractice(draft: PracticeDraft): PracticeDraft {
  return draft.previous ?? draft;
}

export function savePractice({ config, inputs, state }: PracticeDraft): string {
  // Preserve ranks and the exact pool even when the standings change between
  // visits. Never save a league, manager identity or shared draft history.
  const version = draftLayout(state).managerRounds ? 3 : state.nfl ? 2 : 1;
  const saved = JSON.stringify({ version, config, inputs,
    ...(state.nfl && { field: { ...state.nfl, players: state.players } }),
  });
  if (saved.length > MAX_SAVE_LENGTH || inputs.length > maxInputs(config)) {
    throw new DomainError('PRACTICE_TOO_LARGE', 'This practice draft is too large to save in this tab.');
  }
  return saved;
}

function practiceField(value: unknown): value is NflField {
  // createNflLeague validates player IDs, positions, team seeds and coverage.
  // Also bound the work for untrusted tab data and reject unrelated fields.
  return hasFields(value, ['season', 'source', 'asOf', 'teams', 'players', 'projected'])
    && Array.isArray(value.teams) && value.teams.length === 14
    && value.teams.every(t => hasFields(t, ['code', 'name', 'conference', 'seed']))
    && Array.isArray(value.players) && value.players.length <= 1000
    && value.players.every((p: Player) => p && typeof p === 'object'
      && Object.keys(p).every(k => ['id', 'name', 'position', 'nflTeam', 'rank', 'fixture', 'pprPerGame', 'regularSeason', 'inactive'].includes(k))
      && validSeason(p.regularSeason)
      && (p.inactive === undefined || typeof p.inactive === 'boolean')
      && (p.pprPerGame === undefined || Number.isFinite(p.pprPerGame)));
}

export function restorePractice(serialized: string): PracticeDraft | null {
  // Limit work before parsing or replaying untrusted tab storage. League snapshots,
  // identities, opponent picks and undo history are always rebuilt locally.
  if (typeof serialized !== 'string' || serialized.length > MAX_SAVE_LENGTH) return null;
  try {
    const saved: unknown = JSON.parse(serialized);
    let field: NflField | undefined;
    if (hasFields(saved, ['version', 'config', 'inputs', 'field']) && (saved.version === 2 || saved.version === 3) && practiceField(saved.field)) {
      field = saved.field;
    } else if (!hasFields(saved, ['version', 'config', 'inputs']) || (saved.version !== 1 && saved.version !== 3)) return null;
    const config = saved.config;
    if (!validConfig(config) || !Array.isArray(saved.inputs)
      || saved.inputs.length > maxInputs(config) || !saved.inputs.every(input => validInput(input, config))) return null;
    const legacyPool = saved.version !== 3 && config.draftDestination === 'pool';
    let draft = createPractice(config, field, legacyPool);
    if ((saved.version === 3) !== draftLayout(draft.state).managerRounds) return null;
    for (const input of saved.inputs) draft = playPractice(draft, input, draft.state.revision);
    return draft;
  } catch {
    return null;
  }
}
