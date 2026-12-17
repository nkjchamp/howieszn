import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canUndoPractice, createFixtureLeague, DomainError, fitRoster, getCurrentDraftTeam, maxBenchSpots, playPractice,
  restorePractice, savePractice, startPractice, undoPractice,
} from '../src/public.ts';
import type { Command, PracticeConfig, PracticeDraft } from '../src/public.ts';

const auto = { type: 'draft.autopick' } as const;
const finish = { type: 'fixture.draftRemaining' } as const;
const config: PracticeConfig = { teams: 1, seat: 1, seed: 42 };

function play(draft: PracticeDraft, command: Command): PracticeDraft {
  return playPractice(draft, command, draft.state.revision);
}

test('practice starts at every selected seat, with fresh untimed teams and the correct viewer', () => {
  for (const teams of [1, 4] as const) {
    for (let seat = 1; seat <= 16 / teams; seat++) {
      const { state, viewerId } = startPractice({ teams, seat, seed: 0 });
      assert.equal(state.name, 'Solo practice');
      assert.equal(state.managers.length, 16 / teams);
      assert.equal(state.managers.find(manager => manager.id === viewerId)?.name, 'You');
      assert.equal(state.draft.status, 'running');
      assert.equal(state.draft.clock, undefined);
      assert.equal(state.draft.picks.length, seat - 1);
      assert.equal(getCurrentDraftTeam(state)?.managerId, viewerId);
      const owned = state.teams.filter(team => team.managerId === viewerId);
      assert.deepEqual(owned.map(team => state.draft.order.indexOf(team.id) + 1),
        teams === 1 ? [seat] : [seat, seat + 4, seat + 8, seat + 12]);
      assert.deepEqual(owned.map(team => team.name),
        teams === 1 ? ['Your team'] : ['Your team 01', 'Your team 02', 'Your team 03', 'Your team 04']);
    }
  }
});

test('practice mixes generated players by position while preserving featured players and shared fixture ranks', () => {
  const league = createFixtureLeague();
  const { state: { players } } = startPractice(config);
  assert.deepEqual(players.slice(0, 18), league.players.slice(0, 18));
  assert.deepEqual(players.map(p => p.rank), league.players.map(p => p.rank));
  assert.deepEqual(players.map(p => p.id).sort(), league.players.map(p => p.id).sort());
  for (const start of [18, 32, 48]) {
    const positions = new Set(players.slice(start, start + 14).map(p => p.position));
    assert.deepEqual(positions, new Set(['QB', 'RB', 'TE', 'WR']));
  }
  for (const position of ['K', 'DEF']) {
    assert.ok(players.slice(64, 80).some(p => p.position === position));
  }
});

test('opponents vary by seed without changing the displayed ranks or the viewer’s autopick order', () => {
  const setup: PracticeConfig = { teams: 1, seat: 16, seed: 0 };
  const initial = startPractice(setup);
  const same = startPractice(setup);
  const other = startPractice({ ...setup, seed: 0xffffffff });
  assert.deepEqual(initial, same);
  assert.notDeepEqual(initial.state.draft.picks, other.state.draft.picks);
  assert.deepEqual(initial.state.players, other.state.players);
  const available = initial.state.players.find(p => !initial.state.draft.picks.some(pick => pick.playerId === p.id))!;
  const result = play(initial, auto);
  assert.equal(result.state.draft.picks[15].playerId, available.id);
  assert.equal(result.state.draft.picks.length, 16);
  assert.equal(getCurrentDraftTeam(result.state)?.id, getCurrentDraftTeam(initial.state)?.id);
});

test('only legal picks and private queue edits for owned seats can change a practice draft', () => {
  const draft = startPractice({ teams: 4, seat: 2, seed: 17 });
  const { order, picks } = draft.state.draft;
  const pick = { type: 'draft.pick', teamId: order[1], expectedPickIndex: 1, playerId: 'player-30' } as const;
  const saved = savePractice(draft);
  for (const command of [
    { type: 'draft.pause' }, { type: 'draft.expire' }, { type: 'draft.clock', seconds: 30 },
    { type: 'fixture.playRound' }, { type: 'league.rename', name: 'Another league' },
    { type: 'draft.queue', teamId: order[0], playerIds: [] },
    { type: 'draft.queue', teamId: order[1], playerIds: ['player-30', 'player-30'] },
    { ...pick, teamId: order[0] }, { ...pick, teamId: order[5] }, { ...pick, expectedPickIndex: 0 },
    { ...pick, playerId: picks[0].playerId! }, { ...pick, playerId: '' },
  ] satisfies Command[]) {
    assert.throws(() => play(draft, command), DomainError);
  }
  assert.equal(savePractice(draft), saved);
  const queued = play(draft, { type: 'draft.queue', teamId: order[5], playerIds: ['player-30', 'player-80'] });
  assert.throws(() => playPractice(queued, pick, draft.state.revision), { code: 'REVISION_CONFLICT' });
  const picked = play(queued, pick);
  assert.deepEqual(picked.state.draft.queues[order[5]], ['player-80']);
  assert.equal(picked.state.draft.picks[1].source, 'manager');
  assert.equal(picked.state.draft.picks.length, 5);
  const next = play(picked, auto);
  assert.equal(next.state.draft.picks[5].playerId, 'player-80');
  assert.deepEqual(undoPractice(next), picked);
  assert.deepEqual(undoPractice(picked), queued);
  assert.equal(canUndoPractice(queued), false);
});

test('queue-first automatic picks skip ineligible players at the snake turn', () => {
  const initial = startPractice({ ...config, seat: 16 });
  const teamId = getCurrentDraftTeam(initial.state)!.id;
  const [first, second] = initial.state.players.filter(p => p.position === 'K');
  const tightEnd = initial.state.players.filter(p => p.position === 'TE').at(-1)!;
  const queued = play(initial, { type: 'draft.queue', teamId, playerIds: [first.id, second.id, tightEnd.id] });
  const picked = play(queued, auto);
  assert.equal(picked.state.draft.picks[15].playerId, first.id);
  assert.throws(() => play(picked, {
    type: 'draft.pick', teamId, expectedPickIndex: 16, playerId: second.id,
  }), { code: 'ROSTER_FULL' });
  const next = play(picked, auto);
  assert.equal(next.state.draft.picks[16].playerId, tightEnd.id);
});

test('undo restores simulated turns and all queue entries before the last pick', () => {
  const initial = startPractice(config);
  const playerIds = ['player-1', 'player-2', 'player-5', 'player-80'];
  const queued = play(initial, { type: 'draft.queue', teamId: 'alex-1', playerIds });
  playerIds.length = 0;
  const next = play(queued, auto);
  assert.equal(next.state.draft.picks[0].playerId, 'player-1');
  assert.equal(next.state.draft.picks.length, 31);
  assert.deepEqual(next.state.draft.queues['alex-1'], ['player-80']);
  const another = play(next, { type: 'draft.queue', teamId: 'alex-1', playerIds: [] });
  assert.deepEqual(undoPractice(another), queued);
  assert.equal(undoPractice(queued), queued);
  assert.deepEqual(play(undoPractice(another), auto), next);
});

test('repeated edits across team queues keep the last version per turn for reload and undo', () => {
  let draft = startPractice({ ...config, teams: 4 });
  for (let index = 0; index < 128; index++) {
    const teamId = index % 2 ? 'alex-1' : 'alex-2';
    draft = play(draft, { type: 'draft.queue', teamId, playerIds: ['player-' + (index + 1)] });
  }
  const before = draft.state.draft;
  const after = play(draft, auto);
  const edited = play(after, { type: 'draft.queue', teamId: 'alex-2', playerIds: ['player-90'] });
  const saved = savePractice(edited);
  assert.equal(JSON.parse(saved).inputs.length, 4);
  const restored = restorePractice(saved)!;
  assert.deepEqual(restored.state.draft, edited.state.draft);
  assert.deepEqual(undoPractice(restored).state.draft, before);
});

test('auto-finish is a single undo step, including after restoring the tab', () => {
  const initial = startPractice({ ...config, seat: 3 });
  const teamId = getCurrentDraftTeam(initial.state)!.id;
  const before = play(initial, { type: 'draft.queue', teamId, playerIds: ['player-80'] });
  const done = play(before, finish);
  assert.equal(done.state.draft.picks[2].playerId, 'player-80');
  assert.equal(done.state.draft.status, 'complete');
  assert.equal(done.state.draft.picks.length, 96);
  assert.throws(() => play(done, auto), { code: 'DRAFT_COMPLETE' });
  const saved = savePractice(done);
  assert.ok(saved.length < 512);
  assert.deepEqual(Object.keys(JSON.parse(saved)).sort(), ['config', 'inputs', 'version']);
  const restored = restorePractice(saved)!;
  assert.deepEqual(restored.state, done.state);
  assert.deepEqual(undoPractice(restored), before);
});

test('practice keeps starters through the bench rounds, undo and reload', () => {
  let run = startPractice({ ...config, benchSpots: 2 });
  for (let round = 0; round < 6; round++) run = play(run, auto);
  assert.equal(run.state.draft.picks.length, 96);
  const team = getCurrentDraftTeam(run.state)!;
  const starters = team.lineup;
  assert.equal(Object.keys(starters).length, 6);
  const taken = new Set(run.state.draft.picks.map(pick => pick.playerId));
  const extra = run.state.players.find(p => p.position === 'K' && !taken.has(p.id))!;
  const picked = play(run, { type: 'draft.pick', expectedPickIndex: 96, teamId: team.id, playerId: extra.id });
  const done = play(picked, auto);
  const restored = restorePractice(savePractice(done))!;
  assert.deepEqual(restored.state, done.state);
  assert.equal(restored.state.draft.picks.length, 128);
  const own = restored.state.teams.find(t => t.id === team.id)!;
  assert.deepEqual(own.lineup, starters);
  assert.equal(own.playerIds.length, 8);
  assert.equal(own.playerIds[6], extra.id);
  assert.deepEqual(undoPractice(undoPractice(restored)).state, run.state);
});

test('practice saves full pool assignments including reserves and rejects invalid bench sizes', () => {
  const options = { teams: 4, seat: 4, seed: 7, draftDestination: 'pool', benchSpots: 1 } as const;
  const done = play(startPractice(options), finish);
  const teams = done.state.teams.filter(t => t.managerId === done.viewerId);
  const rosters = Object.fromEntries(teams.map(t => [t.id, [...t.playerIds]]));
  const [first, second] = Object.values(rosters);
  [first[6], second[6]] = [second[6], first[6]];
  const changed = play(done, { type: 'draft.assign', rosters });
  const saved = savePractice(changed);
  const restored = restorePractice(saved)!;
  assert.equal(restored.state.draft.picks.length, 112);
  assert.deepEqual(restored.state.teams, changed.state.teams);
  assert.equal(restored.state.teams.find(t => t.id === teams[0].id)!.playerIds[6], teams[1].playerIds[6]);
  const truncated = JSON.parse(saved);
  truncated.inputs.at(-1).rosters[teams[0].id].pop();
  assert.equal(restorePractice(JSON.stringify(truncated)), null);
  for (const benchSpots of [-1, 0.5, maxBenchSpots(done.state.players) + 1, '1', null]) {
    const config = { ...options, benchSpots };
    assert.throws(() => startPractice(config as PracticeConfig), { code: 'INVALID_PRACTICE' });
    assert.equal(restorePractice(JSON.stringify({ version: 1, config, inputs: [] })), null);
  }
});

test('all 24 turns finish in snake order with legal rosters and can be undone repeatedly after reload', () => {
  const initial = startPractice({ teams: 4, seat: 4, seed: 77 });
  let draft = initial;
  const history = [];
  while (draft.state.draft.status === 'running') {
    history.push(draft);
    assert.equal(getCurrentDraftTeam(draft.state)!.managerId, draft.viewerId);
    draft = play(draft, auto);
  }
  assert.equal(history.length, 24);
  const { picks, order } = draft.state.draft;
  assert.equal(picks.length, 96);
  assert.equal(new Set(picks.map(pick => pick.playerId)).size, 96);
  assert.deepEqual(picks.slice(16, 32).map(pick => pick.teamId), order.slice().reverse());
  for (const team of draft.state.teams) {
    assert.equal(team.playerIds.length, 6);
    assert.ok(fitRoster(draft.state.players.filter(p => team.playerIds.includes(p.id))));
  }
  let restored = restorePractice(savePractice(draft))!;
  for (const expected of history.reverse()) {
    assert.equal(canUndoPractice(restored), true);
    restored = undoPractice(restored);
    assert.deepEqual(restored.state, expected.state);
  }
  assert.deepEqual(restored, initial);
});

test('corrupt tab storage cannot supply league state, identities or forbidden commands', () => {
  const saved = JSON.parse(savePractice(startPractice(config)));
  for (const invalid of [
    { ...config, seat: 17 }, { ...config, seat: 0 }, { ...config, teams: 4, seat: 5 },
    { ...config, seed: 0x100000000 }, { ...config, seed: -1 }, { ...config, seed: 1.5 },
  ] as PracticeConfig[]) {
    assert.throws(() => startPractice(invalid), DomainError);
    assert.equal(restorePractice(JSON.stringify({ ...saved, config: invalid })), null);
  }
  for (const value of [
    null, {}, { ...saved, version: 2 }, { ...saved, viewerId: 'jordan' }, { ...saved, config: { ...config, teams: 2 } },
    { ...saved, state: createFixtureLeague() }, { ...saved, inputs: [null] }, { ...saved, inputs: [{ type: 'draft.start' }] },
    { ...saved, inputs: [finish, auto] }, { ...saved, inputs: [{ ...finish, state: {} }] },
    { ...saved, inputs: [{ type: 'draft.queue', teamId: 'jordan-1', playerIds: ['player-1'] }] },
    { ...saved, inputs: [{ type: 'draft.pick', teamId: 'alex-1', expectedPickIndex: 0, playerId: null }] },
  ]) assert.equal(restorePractice(JSON.stringify(value)), null);
  assert.equal(restorePractice('{'), null);
});

// The last manager picks first with their last team, then picks again at
// seats that are not evenly spaced. This separates team numbers from seats.
const customOrder = [15, 5, 9, 13, 14, 2, 6, 11, 0, 1, 10, 12, 8, 3, 4, 7];

test('league practice uses the exact team sequence for all six rounds at each supported league size', () => {
  for (const managerCount of [2, 4, 8, 16] as const) {
    const managerIndex = managerCount - 1;
    const order = [...customOrder];
    const initial = startPractice({ managerCount, managerIndex, order, seed: 14 });
    order.reverse();
    assert.deepEqual(initial.config, { managerCount, managerIndex, order: customOrder, seed: 14 });
    const { state, viewerId } = initial;
    const teamCount = 16 / managerCount;
    assert.equal(state.managers.length, managerCount);
    assert.equal(state.managers[managerIndex].id, viewerId);
    assert.equal(state.draft.clock, undefined);
    assert.ok(Object.values(state.draft.queues).every(queue => !queue.length));
    const expected = customOrder.map(index => state.teams[index]);
    assert.deepEqual(state.draft.order, expected.map(team => team.id));
    assert.equal(getCurrentDraftTeam(state)?.name, teamCount === 1 ? 'Your team' : 'Your team 0' + teamCount);
    const rounds = Array.from({ length: 6 }, (_, i) => i % 2 ? expected.slice().reverse() : expected).flat();
    let draft = initial;
    const turns: number[] = [];
    while (draft.state.draft.status === 'running') {
      turns.push(draft.state.draft.picks.length);
      assert.equal(getCurrentDraftTeam(draft.state)?.managerId, viewerId);
      draft = play(draft, auto);
    }
    assert.equal(turns.length, teamCount * 6);
    assert.deepEqual(turns, rounds.flatMap((team, index) => team.managerId === viewerId ? [index] : []));
    assert.deepEqual(draft.state.draft.picks.map(pick => pick.teamId), rounds.map(team => team.id));
    const restored = restorePractice(savePractice(draft))!;
    assert.deepEqual(restored.state, draft.state);
    assert.deepEqual(undoPractice(restored).state, undoPractice(draft).state);
  }
});

test('custom practice controls only the selected manager, even when simulated opponents open the draft', () => {
  const setup = { managerCount: 4, managerIndex: 0, order: customOrder, seed: 0xffffffff } as const;
  const draft = startPractice(setup);
  assert.equal(draft.state.draft.picks.length, 8);
  const saved = JSON.parse(savePractice(draft));
  assert.deepEqual(saved, { version: 1, config: setup, inputs: [] });
  const { queues, order } = draft.state.draft;
  assert.throws(() => play(draft, { type: 'draft.queue', teamId: order[0], playerIds: [] }), { code: 'FORBIDDEN' });
  const queued = play(draft, { type: 'draft.queue', teamId: order[11], playerIds: ['player-99'] });
  assert.deepEqual(queues[order[11]], []);
  const picked = play(queued, { type: 'draft.pick', teamId: order[8], expectedPickIndex: 8, playerId: 'player-100' });
  assert.equal(getCurrentDraftTeam(picked.state)?.id, order[11]);
  const done = play(picked, finish);
  assert.equal(done.state.draft.picks[11].playerId, 'player-99');
  const restored = restorePractice(savePractice(done))!;
  assert.deepEqual(undoPractice(restored), picked);
  assert.deepEqual(undoPractice(undoPractice(restored)), queued);
});

test('eight teams can save every turn and all eight queued teams through the final pick', () => {
  let draft = startPractice({ managerCount: 2, managerIndex: 1, order: customOrder, seed: 9 });
  const teams = draft.state.teams.filter(team => team.managerId === draft.viewerId);
  while (draft.state.draft.status === 'running') {
    const drafted = new Set(draft.state.draft.picks.map(pick => pick.playerId));
    const playerIds = draft.state.players.map(player => player.id).filter(id => !drafted.has(id));
    for (const team of teams) draft = play(draft, { type: 'draft.queue', teamId: team.id, playerIds });
    draft = play(draft, auto);
  }
  assert.equal(draft.inputs.length, 48 * 9);
  const saved = savePractice(draft);
  assert.deepEqual(restorePractice(saved)?.state, draft.state);
  const tooLong = { ...draft, inputs: [...draft.inputs, auto] };
  assert.throws(() => savePractice(tooLong), { code: 'PRACTICE_TOO_LARGE' });
  assert.equal(restorePractice(JSON.stringify({ ...JSON.parse(saved), inputs: tooLong.inputs })), null);
});

test('league practice rejects incomplete permutations, extra league data and invalid manager choices', () => {
  const setup = { managerCount: 8, managerIndex: 2, order: customOrder, seed: 1 };
  const sparse = [...customOrder];
  delete sparse[3];
  const invalidOrders = [
    null, '1,2,3', [], customOrder.slice(1), [...customOrder, 0], sparse,
    ...[-1, 16, 0.5, '15', 'alex-1', customOrder[1], null].map(index => [index, ...customOrder.slice(1)]),
  ];
  for (const invalid of [
    ...invalidOrders.map(order => ({ ...setup, order })),
    ...[-1, 8, 1.5, '0'].map(managerIndex => ({ ...setup, managerIndex })),
    ...[1, 3, 17, '4'].map(managerCount => ({ ...setup, managerCount })),
    ...[-1, 0x100000000, 1.5, '1'].map(seed => ({ ...setup, seed })),
    { ...setup, teams: 4, seat: 1 }, { ...setup, queues: {} }, { ...setup, viewerId: 'alex' },
  ]) {
    assert.throws(() => startPractice(invalid as PracticeConfig), { code: 'INVALID_PRACTICE' });
    assert.equal(restorePractice(JSON.stringify({ version: 1, config: invalid, inputs: [] })), null);
  }
  const legacy = '{"version":1,"config":{"teams":4,"seat":3,"seed":1},"inputs":[{"type":"draft.autopick"}]}';
  assert.equal(savePractice(restorePractice(legacy)!), legacy);
});

test('draft pool practice follows custom seats with a single queue and a private, editable team split', () => {
  for (const managerCount of [2, 4, 8] as const) {
    const setup = { managerCount, managerIndex: managerCount - 1, order: customOrder, seed: 21, draftDestination: 'pool' } as const;
    const initial = startPractice(setup);
    const { viewerId, state } = initial;
    const mine = state.teams.filter(t => t.managerId === viewerId);
    const [first, second] = state.players.filter(player => player.position === 'K').slice(-2);
    const earlier = play(initial, { type: 'draft.queue', teamId: mine[0].id, playerIds: [first.id] });
    const queued = play(earlier, { type: 'draft.queue', teamId: mine[1].id, playerIds: [second.id, first.id] });
    assert.equal(queued.inputs.length, 1);
    const picked = play(queued, auto);
    assert.equal(picked.state.draft.picks[0].playerId, second.id);
    assert.ok(picked.state.teams.every(t => t.playerIds.length === 0));
    assert.throws(() => play(picked, { type: 'draft.assign', rosters: {} }), DomainError);
    const done = play(picked, finish);
    const teams = done.state.teams.filter(t => t.managerId === viewerId);
    const rosters = Object.fromEntries(teams.map(team => [team.id, [...team.playerIds]]));
    assert.ok(teams.every(t => t.playerIds.length === 6));
    assert.equal(new Set(Object.values(rosters).flat()).size, 96 / managerCount);
    const [a, b] = teams;
    const swap = (slot: 'TE' | 'WR') => {
      const ra = rosters[a.id], rb = rosters[b.id];
      const ia = ra.indexOf(a.lineup[slot]!), ib = rb.indexOf(b.lineup[slot]!);
      [ra[ia], rb[ib]] = [rb[ib], ra[ia]];
    };
    swap('TE');
    const edited = play(done, { type: 'draft.assign', rosters });
    assert.ok(edited.state.teams.find(t => t.id === a.id)!.playerIds.includes(b.lineup.TE!));
    const savedOnce = savePractice(edited);
    swap('WR');
    assert.equal(savePractice(edited), savedOnce);
    const adjusted = play(edited, { type: 'draft.assign', rosters });
    assert.equal(adjusted.inputs.filter(cmd => cmd.type === 'draft.assign').length, 1);
    const restored = restorePractice(savePractice(adjusted))!;
    assert.deepEqual(restored.config, setup);
    assert.deepEqual(restored.state.draft, adjusted.state.draft);
    assert.deepEqual(restored.state.teams, adjusted.state.teams);
    assert.deepEqual(undoPractice(restored).state.draft, picked.state.draft);
  }
});

test('pool practice restores only legal team assignments and never changes older individual practice saves', () => {
  const setup = { teams: 4, seat: 2, seed: 60, draftDestination: 'pool' } as const;
  const done = play(startPractice(setup), finish);
  const saved = JSON.parse(savePractice(done));
  assert.deepEqual(restorePractice(savePractice(done))!.state, done.state);
  for (const draftDestination of ['invalid', null, {}, true]) {
    assert.equal(restorePractice(JSON.stringify({ ...saved, config: { ...setup, draftDestination } })), null);
  }
  assert.throws(() => startPractice({ ...setup, teams: 1 }), DomainError);
  for (const rosters of [null, [], {}, { 'jordan-1': ['bogus'] }, { 'alex-1': Array(6).fill('player-5') }]) {
    const input = { type: 'draft.assign', rosters };
    assert.equal(restorePractice(JSON.stringify({ ...saved, inputs: [...saved.inputs, input] })), null);
  }
  const individual = play(startPractice({ teams: 4, seat: 2, seed: 60 }), finish);
  const rosters = Object.fromEntries(individual.state.teams.filter(team => team.managerId === individual.viewerId)
    .map(team => [team.id, team.playerIds]));
  assert.throws(() => play(individual, { type: 'draft.assign', rosters }), DomainError);
  assert.deepEqual(restorePractice(savePractice(individual)), individual);
});

test('one pick per manager, shared reserves and style survive practice reload and undo', () => {
  for (const draftStyle of ['snake', 'linear'] as const) {
    const initial = startPractice({ teams: 4, seat: 4, seed: 24, benchAllocation: 'manager', draftStyle, benchSpots: 2 });
    const second = play(initial, auto);
    assert.equal(second.state.draft.picks.length, draftStyle === 'snake' ? 4 : 7);
    assert.equal(getCurrentDraftTeam(second.state)?.name, 'Your team 02');
    const done = play(second, finish);
    assert.equal(done.state.draft.picks.at(-1)!.round, 32);
    assert.ok(done.state.managers.every(manager => manager.benchPlayerIds.length === 8));
    assert.ok(done.state.teams.every(team => team.playerIds.length === 6));
    const restored = restorePractice(savePractice(done))!;
    assert.deepEqual(restored.state, done.state);
    assert.deepEqual(undoPractice(restored).state, second.state);
  }
});

test('older pool practices keep 16-seat rounds through reload while new drafts use manager rounds', () => {
  const config = { teams: 4, seat: 1, seed: 18, draftDestination: 'pool' } as const;
  const old = JSON.stringify({ version: 1, config, inputs: [auto] });
  const legacy = restorePractice(old)!;
  assert.equal(legacy.state.draft.picks.length, 4);
  assert.equal(savePractice(legacy), old);
  const resumed = play(legacy, auto);
  assert.equal(resumed.state.draft.picks.at(-1)!.round, 1);
  assert.equal(resumed.state.draft.picks.length, 8);
  assert.deepEqual(restorePractice(savePractice(resumed))!.state, resumed.state);
  const next = play(startPractice(config), auto);
  assert.equal(next.state.draft.picks.length, 7);
  assert.equal(next.state.draft.picks.at(-1)!.round, 2);
  assert.deepEqual(restorePractice(savePractice(next))!.state, next.state);
});

test('invalid draft styles and incompatible practice formats cannot be started or restored', () => {
  const base = { teams: 4, seat: 1, seed: 18 };
  for (const config of [
    ...['invalid', true, 0, null, {}].map(draftStyle => ({ ...base, draftStyle })),
    { ...base, benchAllocation: 'manager', draftDestination: 'pool' },
    { ...base, benchAllocation: 'other' },
  ]) {
    assert.throws(() => startPractice(config as PracticeConfig), { code: 'INVALID_PRACTICE' });
    assert.equal(restorePractice(JSON.stringify({ version: 3, config, inputs: [] })), null);
  }
});
