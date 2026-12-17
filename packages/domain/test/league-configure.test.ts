import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCommand, createFixtureLeague, draftOrderIssue, draftScheduleCutoff, fixtureSeats, getCurrentDraftTeam, getPublicView,
  type Command, type LeagueState, type ManagerCount,
} from '../src/index.ts';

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

test('the optional meeting survives legacy and late setup saves, allows clearing and leaves starts manual', () => {
  const fixture = createFixtureLeague({ now: 0 });
  assert.equal(draftScheduleCutoff(fixture), null);
  const draftAt = Date.UTC(2027, 0, 14, 21);
  const saved = applyCommand(fixture, setup(fixture, { rules: { ...fixture.rules, draftAt } }), commissioner);
  assert.equal(getPublicView(saved, 'jordan').rules.draftAt, draftAt);
  const early = applyCommand(saved, { type: 'draft.start' }, commissioner);
  assert.equal(early.draft.status, 'running');
  const late = { ...commissioner, now: draftAt + 1 };
  const renamed = applyCommand(saved, setup(fixture, { name: 'Still waiting' }), late);
  assert.equal(renamed.rules.draftAt, draftAt);
  assert.equal(renamed.draft.status, 'lobby');
  assert.equal(applyCommand(renamed, setup(renamed), late), renamed);
  assert.equal(applyCommand(renamed, { type: 'draft.start' }, late).draft.status, 'running');
  const cleared = applyCommand(renamed, { type: 'rules.update', rules: { ...saved.rules, draftAt: null } }, late);
  assert.equal(cleared.rules.draftAt, null);
  assert.throws(() => applyCommand(early, setup(cleared), late), { code: 'RULES_LOCKED' });
  for (const value of [-1, 0, commissioner.now, 1250.5, NaN, Infinity, Date.UTC(10000, 0, 1)]) {
    const rules = { ...fixture.rules, draftAt: value };
    assert.throws(() => applyCommand(fixture, setup(fixture, { rules }), commissioner), { code: 'INVALID_DRAFT_TIME' });
    assert.throws(() => applyCommand(fixture, { type: 'rules.update', rules }, commissioner), { code: 'INVALID_DRAFT_TIME' });
  }
});

test('every supported resize gives equal team ownership, empty queues and a playable 96-pick bracket', () => {
  let state = createFixtureLeague({ now: 0 });
  for (const managerCount of [2, 16, 8, 4] as const) {
    state = applyCommand(state, setup(state, { managerCount }), commissioner);
    const order = state.teams.map(team => team.id);
    assert.equal(new Set(order).size, 16);
    assert.deepEqual(state.draft.order, order);
    assert.deepEqual(state.draft.queues, Object.fromEntries(order.map(id => [id, []])));
    assert.deepEqual(state.matchups, fixtureSeats(managerCount).matchups);
    assert.deepEqual(state.matchups.flatMap(m => m.teamIds).sort(), order.slice().sort());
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
    s => {
      s.managers[0].id = 'custom';
      for (const team of s.teams) if (team.managerId === 'alex') team.managerId = 'custom';
    },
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
  const cmd = setup(state, { name: 'New league', draftOrder: [...state.draft.order].reverse() });
  assert.throws(() => applyCommand(state, cmd, { actorId: 'jordan', now: 1 }), { code: 'FORBIDDEN' });
  const started = applyCommand(state, { type: 'draft.start' }, commissioner);
  const paused = applyCommand(started, { type: 'draft.pause' }, commissioner);
  const picked = applyCommand(started, { type: 'draft.autopick' }, commissioner);
  for (const locked of [started, paused, picked, { ...state, draft: { ...state.draft, picks: picked.draft.picks } }]) {
    assert.throws(() => applyCommand(locked, cmd, commissioner), { code: 'RULES_LOCKED' });
  }
});

test('custom seats preserve team ownership, bracket, clock and private queues and survive older clients', () => {
  const lobby = applyCommand(createFixtureLeague(), { type: 'draft.clock', seconds: 60 }, commissioner);
  const queued = applyCommand(lobby, { type: 'draft.queue', teamId: 'casey-4', playerIds: ['player-12'] },
    { actorId: 'casey', now: 50 });
  const draftOrder = [...queued.draft.order].reverse();
  const command = setup(queued, { draftOrder });
  const saved = applyCommand(queued, command, commissioner);
  assert.equal(saved.revision, queued.revision + 1);
  assert.equal(saved.audit.length, queued.audit.length + 1);
  assert.deepEqual(saved.draft, { ...queued.draft, order: draftOrder });
  assert.deepEqual(saved.managers, queued.managers);
  assert.deepEqual(saved.teams, queued.teams);
  assert.deepEqual(saved.matchups, queued.matchups);
  assert.equal(getPublicView(saved, 'alex').draft.queues['casey-4'], undefined);
  assert.equal(applyCommand(saved, command, commissioner), saved);
  assert.equal(applyCommand(saved, setup(saved), commissioner), saved);
  draftOrder.reverse();
  assert.equal(queued.draft.order[0], 'alex-1');
  assert.equal(saved.draft.order[0], 'casey-4');
  const renamed = applyCommand(saved, setup(saved, { name: 'New name' }), commissioner);
  assert.deepEqual(renamed.draft.order, saved.draft.order);
  const started = applyCommand(renamed, { type: 'draft.start' }, commissioner);
  assert.equal(getCurrentDraftTeam(started)?.id, 'casey-4');
  const expired = applyCommand(started, { type: 'draft.expire' }, { actorId: 'alex', now: 61000 });
  assert.equal(expired.draft.picks[0].teamId, 'casey-4');
  assert.equal(expired.draft.picks[0].playerId, 'player-12');
  const reset = applyCommand(saved, setup(saved, { draftOrder: queued.draft.order }), commissioner);
  assert.deepEqual(reset.draft, queued.draft);
});

test('all manager counts support custom seats, consecutive picks and all six snake rounds', () => {
  for (const managerCount of [2, 4, 8, 16] as const) {
    const league = createFixtureLeague({ managerCount });
    const draftOrder = league.managers.slice().reverse().flatMap(manager =>
      league.teams.filter(team => team.managerId === manager.id).map(team => team.id));
    assert.equal(draftOrderIssue(draftOrder, league.teams, league.managers), null);
    const saved = applyCommand(league, setup(league, { draftOrder }), commissioner);
    const started = applyCommand(saved, { type: 'draft.start' }, commissioner);
    const player = { type: 'draft.pick', teamId: draftOrder[0], playerId: 'player-1', expectedPickIndex: 0 } as const;
    assert.throws(() => applyCommand(started, player, commissioner), { code: 'FORBIDDEN' });
    assert.throws(() => applyCommand(started, { ...player, teamId: 'alex-1' }, commissioner), { code: 'TURN_CHANGED' });
    const picked = applyCommand(started, player, { actorId: league.managers.at(-1)!.id, now: 1001 });
    const finished = applyCommand(picked, { type: 'fixture.draftRemaining' }, { actorId: 'alex', now: 1002 });
    const pair = [...draftOrder, ...draftOrder.slice().reverse()];
    assert.deepEqual(finished.draft.picks.map(p => p.teamId), [...pair, ...pair, ...pair]);
    assert.ok(finished.teams.every(team => team.playerIds.length === 6));
  }
});

test('missing, duplicate, unknown and malformed seats fail before saving or starting a draft', () => {
  const league = createFixtureLeague();
  const original = structuredClone(league);
  const order = league.draft.order;
  const sparse = [...order];
  delete sparse[15];
  for (const invalid of [
    null, undefined, {}, order.join(','), [], order.slice(1), [...order, 'alex-1'], sparse,
    ...[order[1], 'unknown', 'alex', '', ' ', 42, null, {}, [order[0]]].map(id => [id, ...order.slice(1)]),
  ]) {
    const draftOrder = invalid as string[];
    assert.ok(draftOrderIssue(draftOrder, league.teams, league.managers));
    const changed = setup(league, { name: 'Should fail', draftOrder, seconds: 30 });
    assert.throws(() => applyCommand(league, changed, commissioner), { code: 'INVALID_DRAFT_ORDER' });
    const broken = { ...league, draft: { ...league.draft, order: draftOrder } };
    assert.throws(() => applyCommand(broken, setup(broken), commissioner), { code: 'INVALID_DRAFT_ORDER' });
    assert.throws(() => applyCommand(broken, { type: 'draft.start' }, commissioner), { code: 'INVALID_DRAFT_ORDER' });
  }
  assert.deepEqual(league, original);
});

test('a valid order requires sixteen distinct teams evenly owned by known, distinct managers', () => {
  const changes: ((state: LeagueState) => void)[] = [
    s => { s.managers[0].id = 'custom'; },
    s => { s.managers[2].id = s.managers[1].id; },
    s => { s.managers.pop(); },
    s => { s.teams[3].managerId = s.managers[0].id; },
    s => { s.teams[1].id = s.teams[0].id; },
    s => { s.teams.pop(); },
    s => { delete s.teams[5]; },
  ];
  for (const change of changes) {
    const state = createFixtureLeague();
    change(state);
    const actor = { ...commissioner, actorId: state.managers[0].id };
    assert.ok(draftOrderIssue(state.draft.order, state.teams, state.managers));
    assert.throws(() => applyCommand(state, setup(state, { managerCount: 16 }), actor), { code: 'MANAGER_COUNT_LOCKED' });
    assert.throws(() => applyCommand(state, setup(state, { managerCount: 4 }), actor),
      { code: state.managers.length === 4 ? 'INVALID_DRAFT_ORDER' : 'MANAGER_COUNT_LOCKED' });
    assert.throws(() => applyCommand(state, { type: 'draft.start' }, actor), { code: 'INVALID_DRAFT_ORDER' });
  }
});

test('resizing a custom order requires a replacement valid for the new manager count and keeps queue protections', () => {
  const seed = createFixtureLeague();
  const league = applyCommand(seed, setup(seed, { draftOrder: seed.draft.order.slice().reverse() }), commissioner);
  const defaults = fixtureSeats(8).draft.order;
  assert.throws(() => applyCommand(league, setup(league, { managerCount: 8 }), commissioner), { code: 'MANAGER_COUNT_LOCKED' });
  const explicit = setup(league, { managerCount: 8, draftOrder: defaults });
  assert.throws(() => applyCommand(league, { ...explicit, draftOrder: league.draft.order }, commissioner),
    { code: 'INVALID_DRAFT_ORDER' });
  for (const draftOrder of [defaults, defaults.slice().reverse()]) {
    const resized = applyCommand(league, { ...explicit, draftOrder }, commissioner);
    assert.equal(resized.managers.length, 8);
    assert.deepEqual(resized.draft.order, draftOrder);
    assert.deepEqual(resized.teams.map(t => t.id), defaults);
    assert.equal(resized.revision, league.revision + 1);
  }
  const queued = applyCommand(league, { type: 'draft.queue', teamId: 'casey-4', playerIds: ['player-12'] },
    { actorId: 'casey', now: 1001 });
  assert.throws(() => applyCommand(queued, explicit, commissioner), { code: 'MANAGER_COUNT_LOCKED' });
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
