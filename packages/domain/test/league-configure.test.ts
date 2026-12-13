import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, createFixtureLeague, getPublicView, type Command, type LeagueState, type ManagerCount } from '../src/index.ts';

const commissioner = { actorId: 'alex', now: 1000 };
type Config = Extract<Command, { type: 'league.configure' }>;

function setup(state: LeagueState, changes: Partial<Config> = {}): Config {
  return {
    type: 'league.configure', name: state.name, managerCount: state.managers.length as ManagerCount,
    rules: structuredClone(state.rules), seconds: state.draft.clock?.seconds ?? 0, ...changes,
  };
}

test('a single setup save applies the name, seating, scoring, reserves and timer with one audit entry', () => {
  const seed = createFixtureLeague({ id: 'friends', now: 17 });
  const state = applyCommand(seed, { type: 'feed.game', game: { ...seed.games[0], startsAt: 5000, sourceRevision: 1 } }, commissioner);
  const before = structuredClone(state);
  const command = setup(state, { name: '  Postseason  ', managerCount: 8, seconds: 60 });
  command.rules.benchAllocation = 'manager';
  command.rules.assignmentLock = 'player-kickoff';
  command.rules.correctionWindowHours = 24;
  command.rules.scoring.positions.QB = { nflTeamWins: { enabled: true, mode: 'points', value: 3 } };
  const saved = applyCommand(state, command, commissioner);
  assert.deepEqual(state, before);
  assert.equal(saved.revision, state.revision + 1);
  assert.equal(saved.audit.length, state.audit.length + 1);
  assert.deepEqual(saved.audit.slice(0, -1), state.audit);
  assert.equal(saved.audit.at(-1)?.type, 'league.configure');
  assert.equal(saved.audit.at(-1)?.actorId, 'alex');
  assert.equal(saved.name, 'Postseason');
  assert.equal(saved.managers.length, 8);
  assert.deepEqual(saved.managers[0], state.managers[0]);
  for (const key of ['id', 'players', 'games', 'roundFirstKickoffAt', 'byeTeams', 'stats', 'phase'] as const) {
    assert.deepEqual(saved[key], state[key]);
  }
  assert.deepEqual(saved.rules, command.rules);
  assert.deepEqual(saved.draft.clock, { seconds: 60, deadlineAt: null, remainingMs: null });
  assert.equal(applyCommand(saved, command, commissioner), saved);
  command.rules.correctionWindowHours = 48;
  assert.equal(saved.rules.correctionWindowHours, 24);
  const started = applyCommand(saved, { type: 'draft.start' }, commissioner);
  assert.equal(started.draft.clock?.deadlineAt, 61000);
});

test('every supported resize gives equal team ownership, empty queues and a playable 96-pick bracket', () => {
  let state = createFixtureLeague({ now: 0 });
  for (const managerCount of [2, 16, 8, 4] as const) {
    state = applyCommand(state, setup(state, { managerCount }), commissioner);
    const order = state.teams.map(team => team.id);
    assert.equal(new Set(order).size, 16);
    assert.deepEqual(state.draft.order, order);
    assert.deepEqual(state.draft.queues, Object.fromEntries(order.map(id => [id, []])));
    assert.deepEqual(state.matchups.flatMap(m => m.teamIds), order);
    assert.equal(state.managers.length, managerCount);
    for (const manager of state.managers) {
      assert.equal(state.teams.filter(team => team.managerId === manager.id).length, 16 / managerCount);
    }
    const draft = applyCommand(state, { type: 'draft.start' }, commissioner);
    const finished = applyCommand(draft, { type: 'fixture.draftRemaining' }, commissioner);
    assert.equal(finished.draft.picks.length, 96);
    assert.ok(finished.teams.every(team => team.playerIds.length === 6));
  }
});

test('setup accepts reordered JSON object keys and retains the selected clock across resizing', () => {
  const state = applyCommand(createFixtureLeague(), { type: 'draft.clock', seconds: 90 }, commissioner);
  const reordered = JSON.parse(JSON.stringify(state), (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).reverse()) : value) as LeagueState;
  assert.equal(applyCommand(reordered, setup(state), commissioner), reordered);
  const resized = applyCommand(reordered, setup(state, { managerCount: 2 }), commissioner);
  assert.deepEqual(resized.draft.clock, state.draft.clock);
  const off = applyCommand(resized, setup(resized, { seconds: 0 }), commissioner);
  assert.equal(off.draft.clock, undefined);
  assert.equal(off.revision, resized.revision + 1);
});

test('same-count saves preserve private queues, while resizing cannot discard a different manager’s queue', () => {
  const queued = applyCommand(createFixtureLeague(), { type: 'draft.queue', teamId: 'casey-4', playerIds: ['player-3'] },
    { actorId: 'casey', now: 5 });
  const saved = applyCommand(queued, setup(queued, { name: 'Test league' }), commissioner);
  assert.deepEqual(saved.draft, queued.draft);
  assert.equal(getPublicView(saved, 'alex').draft.queues['casey-4'], undefined);
  assert.throws(() => applyCommand(saved, setup(saved, { managerCount: 2 }), commissioner), { code: 'MANAGER_COUNT_LOCKED' });
  assert.deepEqual(saved.draft.queues['casey-4'], ['player-3']);
});

test('resizing protects existing teams, lineups, custom seats and the commissioner identity', () => {
  const changes: ((state: LeagueState) => void)[] = [
    s => { s.managers[0].id = 'custom'; },
    s => { s.managers[2].name = 'Taylor'; },
    s => { s.managers[3].benchPlayerIds.push('player-1'); },
    s => { s.teams[4].playerIds.push('player-2'); },
    s => { s.teams[6].lineups['1'].RB = 'player-3'; },
    s => { s.matchups[1].winnerTeamId = s.teams[2].id; },
    s => { s.draft.order.reverse(); },
  ];
  for (const change of changes) {
    const state = createFixtureLeague();
    change(state);
    const actor = { ...commissioner, actorId: state.managers[0].id };
    assert.throws(() => applyCommand(state, setup(state, { managerCount: 16 }), actor), { code: 'MANAGER_COUNT_LOCKED' });
    const saved = applyCommand(state, setup(state, { seconds: 30 }), actor);
    assert.deepEqual(saved.managers, state.managers);
    assert.deepEqual(saved.teams, state.teams);
    assert.deepEqual(saved.matchups, state.matchups);
    assert.deepEqual(saved.draft.order, state.draft.order);
  }
});

test('only a commissioner can configure a league before the draft begins', () => {
  const state = createFixtureLeague();
  const cmd = setup(state, { name: 'New league' });
  assert.throws(() => applyCommand(state, cmd, { actorId: 'jordan', now: 1 }), { code: 'FORBIDDEN' });
  const started = applyCommand(state, { type: 'draft.start' }, commissioner);
  const paused = applyCommand(started, { type: 'draft.pause' }, commissioner);
  const picked = applyCommand(started, { type: 'draft.autopick' }, commissioner);
  for (const locked of [started, paused, picked, { ...state, draft: { ...state.draft, picks: picked.draft.picks } }]) {
    assert.throws(() => applyCommand(locked, cmd, commissioner), { code: 'RULES_LOCKED' });
  }
});

test('invalid setup fields fail atomically, including disabled position rules and unsupported ownership', () => {
  const state = createFixtureLeague();
  const before = structuredClone(state);
  const cmd = setup(state, { managerCount: 2, name: 'New league', seconds: 120 });
  const invalid: [Partial<Config>, string][] = [
    [{ name: '    ' }, 'INVALID_NAME'],
    [{ name: 'a'.repeat(81) }, 'INVALID_NAME'],
    [{ managerCount: 3 as ManagerCount }, 'INVALID_MANAGER_COUNT'],
    [{ seconds: 42 as Config['seconds'] }, 'INVALID_CLOCK'],
    [{ rules: { ...state.rules, ownership: 'manager' } }, 'UNSUPPORTED_MODE'],
    [{ rules: { ...state.rules, correctionWindowHours: 23 } }, 'INVALID_RULE'],
    [{ rules: { ...state.rules, scoring: { ...state.rules.scoring, positions: {
      QB: { passingYards: { enabled: false, mode: 'yardsPerPoint', value: 0 } },
    } } } }, 'INVALID_RULE'],
  ];
  for (const [change, code] of invalid) {
    assert.throws(() => applyCommand(state, { ...cmd, ...change }, commissioner), { code });
    assert.deepEqual(state, before);
  }
});
