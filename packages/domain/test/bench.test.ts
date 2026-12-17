import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCommand, benchSpots, createFixtureLeague, draftNote, draftPickCount, draftRounds,
  draftTeamIdAt, eligibleSlots, getCurrentDraftTeam, isBenchRound, maxBenchSpots, scoreTeam,
  type Command, type LeagueState,
} from '../src/public.ts';

function act(state: LeagueState, command: Command, actorId = 'alex') {
  return applyCommand(state, command, { actorId, now: 10 });
}

function configure(state: LeagueState, count: number, actor = 'alex') {
  return act(state, { type: 'league.configure', name: state.name, managerCount: 4,
    rules: { ...state.rules, benchSpots: count }, seconds: 0 }, actor);
}

test('bench size is a pre-draft commissioner setting bounded by full rounds in the current field', () => {
  const initial = createFixtureLeague({ now: 0 });
  const limit = maxBenchSpots(initial.players);
  assert.equal(limit, 5);
  assert.throws(() => configure(initial, 1, 'jordan'), { code: 'FORBIDDEN' });
  for (const count of [-1, 1.5, NaN, Infinity, limit + 1, null, '2', true] as number[]) {
    assert.throws(() => configure(initial, count), { code: 'INVALID_RULE' });
    assert.throws(() => act(initial, { type: 'rules.update', rules: { ...initial.rules, benchSpots: count } }), { code: 'INVALID_RULE' });
  }
  const saved = configure(initial, limit);
  assert.equal(draftPickCount(saved), 176);
  const started = act(saved, { type: 'draft.start' });
  assert.throws(() => configure(started, 0), { code: 'RULES_LOCKED' });
  assert.throws(() => act(started, { type: 'rules.update', rules: initial.rules }), { code: 'RULES_LOCKED' });
  const smaller = { ...saved, players: initial.players.slice(0, 175) };
  assert.throws(() => act(smaller, { type: 'draft.start' }), { code: 'INVALID_RULE' });
  assert.equal(configure(smaller, 4).rules.benchSpots, 4);
});

test('old drafts and older settings payloads keep their original draft length', () => {
  const legacy = createFixtureLeague({ now: 0 });
  assert.equal(benchSpots(legacy.rules), 0);
  assert.equal(draftRounds(legacy.rules), 6);
  const saved = configure(legacy, 2);
  const updated = act(saved, { type: 'rules.update', rules: { ...legacy.rules, fractionalYardage: false } });
  assert.equal(updated.rules.benchSpots, 2);
  const renamed = act(updated, { type: 'league.configure', name: 'Renamed', managerCount: 4, seconds: 0, rules: legacy.rules });
  assert.equal(draftPickCount(renamed), 128);
  assert.equal(draftPickCount(configure(renamed, 0)), 96);
  assert.equal(draftTeamIdAt(legacy, 96), null);
});

test('bench rounds continue a custom snake and take any position without refitting starters', () => {
  const initial = configure(createFixtureLeague({ now: 0 }), 2);
  initial.draft.order.reverse();
  let state = act(initial, { type: 'draft.start' });
  while (state.draft.picks.length < 96) state = act(state, { type: 'draft.autopick' });
  const starters = state.teams.map(team => team.lineup);
  const drafted = new Set(state.draft.picks.map(p => p.playerId));
  assert.equal(isBenchRound(state), true);
  assert.equal(state.draft.status, 'running');
  assert.equal(draftTeamIdAt(state, 96), initial.draft.order[0]);
  assert.equal(draftTeamIdAt(state, 111), draftTeamIdAt(state, 112));
  assert.equal(draftTeamIdAt(state, 127), initial.draft.order[0]);
  assert.equal(draftTeamIdAt(state, 128), null);
  const first = getCurrentDraftTeam(state)!;
  const choice = state.players.find(p => p.position === 'DEF' && !drafted.has(p.id))!;
  const pick = { type: 'draft.pick', playerId: choice.id, teamId: first.id, expectedPickIndex: 96 } as const;
  state = act(state, pick, first.managerId);
  assert.equal(draftNote(state, first), 'Seat 1 · 7 of 8 drafted');
  const second = getCurrentDraftTeam(state)!;
  assert.throws(() => act(state, { ...pick, expectedPickIndex: 97, teamId: second.id }, second.managerId),
    { code: 'PLAYER_UNAVAILABLE' });
  const queued = state.players.find(p => p.position === 'DEF' && p.id !== choice.id && !drafted.has(p.id))!;
  state = act(state, { type: 'draft.queue', teamId: second.id, playerIds: [queued.id] }, second.managerId);
  state = act(state, { type: 'fixture.draftRemaining' });
  assert.equal(state.draft.picks[97].playerId, queued.id);
  assert.equal(isBenchRound(state), false);
  assert.equal(new Set(state.draft.picks.map(p => p.playerId)).size, 128);
  assert.ok(state.teams.every(team => team.playerIds.length === 8));
  assert.deepEqual(state.teams.map(team => team.lineup), starters);
  assert.deepEqual(state.draft.picks.slice(112).map(p => p.teamId), [...initial.draft.order].reverse());
});

for (const benchAllocation of ['team', 'manager'] as const) {
  test(benchAllocation + ' reserves can start before kickoff and survive settlement under the right owner', () => {
    const initial = configure(createFixtureLeague({ now: 0 }), 2);
    initial.rules.benchAllocation = benchAllocation;
    const shared = benchAllocation === 'manager';
    let state = act(act(initial, { type: 'draft.start' }), { type: 'fixture.draftRemaining' });
    const team = state.teams[0];
    const firstReserve = state.draft.picks[96].playerId!;
    const reserve = state.players.find(p => p.id === firstReserve)!;
    const slot = eligibleSlots(reserve)[0];
    assert.equal(state.managers[0].benchPlayerIds.length, shared ? 8 : 0);
    assert.equal(team.playerIds.includes(firstReserve), !shared);
    assert.ok(!Object.values(team.lineup).includes(firstReserve));
    assert.throws(() => act(state, { type: 'lineup.set', teamId: team.id,
      lineup: { ...team.lineup, BN: firstReserve } as typeof team.lineup }), { code: 'INVALID_SLOT' });
    state = act(state, { type: 'lineup.set', teamId: team.id, lineup: { ...team.lineup, [slot]: firstReserve } });
    assert.equal(state.teams[0].lineup[slot], firstReserve);
    assert.equal(state.managers[0].benchPlayerIds.includes(team.lineup[slot]!), shared);
    state = act(state, { type: 'fixture.playRound' });
    const matchup = state.matchups[0];
    const before = scoreTeam(state, team.id).total;
    state = act(state, { type: 'matchup.settle', matchupId: matchup.id, reason: 'Fixture final' });
    assert.equal(scoreTeam(state, team.id).total, before);
    assert.equal(state.matchups[0].capturedPlayerIds.length, shared ? 6 : 8);
    const owned = [...state.teams.flatMap(t => t.playerIds), ...state.managers.flatMap(m => m.benchPlayerIds)];
    assert.equal(owned.length, 128);
    assert.equal(new Set(owned).size, 128);
  });
}
