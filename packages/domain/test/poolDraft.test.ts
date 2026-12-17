import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DomainError, SLOTS, applyCommand, canArrangePool, canAssignLineup, canFitDraftPlayer, computeMatchup,
  createFixtureLeague, createNflLeague, draftPool, draftPositionLimits, draftQueueKey, draftedRoster,
  eligibleSlots, getCurrentDraftTeam, getPublicView, poolAssignmentDeadline, remainingPoolSlots, scoreTeam,
  type Command, type Game, type LeagueState, type ManagerCount, type NflField, type Position,
} from '../src/index.ts';

function send(state: LeagueState, command: Command, actorId = 'alex', now = 100) {
  return applyCommand(state, command, { actorId, now });
}

function lobby(managerCount: ManagerCount = 4, initial = createFixtureLeague({ managerCount, now: 0 })) {
  // Group each manager’s picks and reverse their team numbers. The queue must
  // still belong to the manager even when Team 01 isn't their first seat.
  const draftOrder = initial.managers.flatMap(manager =>
    initial.teams.filter(t => t.managerId === manager.id).map(t => t.id).reverse());
  return send(initial, {
    type: 'league.configure', managerCount, draftOrder, name: initial.name,
    rules: { ...initial.rules, draftDestination: 'pool' }, seconds: 0,
  });
}

function complete(managerCount: ManagerCount = 4) {
  const draft = send(lobby(managerCount), { type: 'draft.start' });
  return send(draft, { type: 'fixture.draftRemaining' });
}

function rosters(state: LeagueState, managerId = 'alex') {
  return Object.fromEntries(state.teams.filter(t => t.managerId === managerId).map(t => [t.id, [...t.playerIds]]));
}

function assertDivided(state: LeagueState) {
  assert.equal(state.phase, 'active');
  assert.equal(state.draft.status, 'complete');
  assert.equal(state.draft.picks.length, 96);
  assert.equal(new Set(state.teams.flatMap(t => t.playerIds)).size, 96);
  for (const manager of state.managers) {
    const own = rosters(state, manager.id);
    const picks = state.draft.picks.filter(p => Object.hasOwn(own, p.teamId)).map(p => p.playerId);
    assert.equal(picks.length, 96 / state.managers.length);
    assert.deepEqual(draftPool(state, manager.id).map(p => p.id), picks);
    assert.deepEqual(new Set(Object.values(own).flat()), new Set(picks));
    assert.deepEqual(manager.benchPlayerIds, []);
  }
  for (const team of state.teams) {
    assert.equal(team.playerIds.length, 6);
    assert.deepEqual(new Set(team.playerIds), new Set(state.draft.assignments?.[team.id]));
    assert.deepEqual(new Set(team.playerIds), new Set(Object.values(team.lineup)));
    assert.deepEqual(team.lineup, team.lineups[1]);
    for (const slot of SLOTS) {
      const player = state.players.find(p => p.id === team.lineup[slot]);
      assert.ok(player && eligibleSlots(player).includes(slot), team.id + ' needs an eligible ' + slot);
    }
  }
}

test('pool mode has one snake seat per manager and gives each manager complete starter groups at every league size', () => {
  for (const count of [2, 4, 8, 16] as const) {
    const state = complete(count);
    assertDivided(state);
    const order = state.managers.map(m => m.id);
    for (let round = 1; round <= 96 / count; round++) {
      const seats = state.draft.picks.filter(p => p.round === round).map(p =>
        state.teams.find(t => t.id === p.teamId)!.managerId);
      assert.deepEqual(seats, round % 2 ? order : [...order].reverse());
    }
  }
});

test('suggested teams spread first-round byes evenly within each manager’s pool', () => {
  for (const count of [2, 4, 8] as const) {
    const state = complete(count);
    const byes = new Set(state.players.filter(p => state.byeTeams!['1'].includes(p.nflTeam)).map(p => p.id));
    for (const manager of state.managers) {
      const counts = state.teams.filter(t => t.managerId === manager.id)
        .map(team => team.playerIds.filter(id => byes.has(id)).length);
      assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
    }
  }
});

test('pool reserve rounds accept surplus positions and split evenly without displacing starters or scoring', () => {
  const base = lobby();
  const configured = send(base, { type: 'rules.update', rules: { ...base.rules, benchSpots: 2 } });
  let draft = send(configured, { type: 'draft.start' });
  while (draft.draft.picks.length < 96) draft = send(draft, { type: 'draft.autopick' });
  assert.equal(draft.phase, 'draft');
  const unavailable = new Set(draft.draft.picks.map(pick => pick.playerId));
  const defense = draft.players.find(p => p.position === 'DEF' && !unavailable.has(p.id))!;
  const teamId = draft.draft.order[0];
  assert.ok(canFitDraftPlayer(draft, teamId, defense));
  draft = send(draft, { type: 'draft.pick', teamId, playerId: defense.id, expectedPickIndex: 96 });
  assert.deepEqual(Object.values(remainingPoolSlots(draft, 'alex')), [0, 0, 0, 0, 0, 0]);
  const state = send(draft, { type: 'fixture.draftRemaining' });
  const startersOnly = complete();
  assert.equal(state.draft.picks.length, 128);
  assert.equal(new Set(state.teams.flatMap(t => t.playerIds)).size, 128);
  assert.deepEqual(state.teams.map(t => t.lineup), startersOnly.teams.map(t => t.lineup));
  const reserves = new Set(state.draft.picks.slice(96).map(pick => pick.playerId));
  for (const team of state.teams) {
    assert.equal(team.playerIds.length, 8);
    assert.equal(team.playerIds.filter(id => reserves.has(id)).length, 2);
    assert.deepEqual(team.playerIds, state.draft.assignments?.[team.id]);
  }
  for (const manager of state.managers) {
    assert.deepEqual(new Set(Object.values(rosters(state, manager.id)).flat()), new Set(draftPool(state, manager.id).map(p => p.id)));
  }
  const played = send(state, { type: 'fixture.playRound' });
  const starters = { ...played, stats: played.stats.filter(fact => !reserves.has(fact.playerId)) };
  assert.ok(starters.stats.length < played.stats.length);
  for (const team of state.teams) assert.deepEqual(scoreTeam(played, team.id), scoreTeam(starters, team.id));
});

test('a custom bench size applies to every team and swapping reserves keeps the current starters', () => {
  const base = lobby(8);
  base.rules.benchSpots = 3;
  const state = send(send(base, { type: 'draft.start' }), { type: 'fixture.draftRemaining' });
  const own = rosters(state);
  const [a, b] = Object.keys(own);
  const short = own[a].slice(0, -1);
  const extra = own[a].at(-1)!;
  const assign = (rosters: Record<string, string[]>) => send(state, { type: 'draft.assign', rosters });
  assert.throws(() => assign({ [a]: short, [b]: [...own[b], extra] }), DomainError);
  assert.throws(() => assign({ [a]: short.slice(0, 6), [b]: own[b].slice(0, 6) }), DomainError);
  const swapped = { [a]: [...short, own[b].at(-1)!], [b]: [...own[b].slice(0, -1), extra] };
  const saved = assign(swapped);
  assert.deepEqual(rosters(saved), swapped);
  assert.deepEqual(saved.teams.map(t => t.lineup), state.teams.map(t => t.lineup));
  assert.deepEqual(saved.teams.map(t => t.lineups[1]), state.teams.map(t => t.lineups[1]));
});

test('the two existing bench choices keep separate drafts and reject pool assignment', () => {
  const base = createFixtureLeague({ now: 0 });
  for (const benchAllocation of ['team', 'manager'] as const) {
    const configured = send(base, { type: 'rules.update', rules: { ...base.rules, benchAllocation } });
    assert.notEqual(draftQueueKey(configured, 'alex-1'), draftQueueKey(configured, 'alex-2'));
    const started = send(configured, { type: 'draft.start' });
    const state = send(started, { type: 'fixture.draftRemaining' });
    assert.equal(canArrangePool(state, 'alex', 101), false);
    assert.throws(() => send(state, { type: 'draft.assign', rosters: rosters(state) }), DomainError);
  }
  const pool = { ...base.rules, draftDestination: 'pool' } as const;
  assert.throws(() => send(base, { type: 'rules.update', rules: { ...pool, benchAllocation: 'manager' } }), DomainError);
  assert.throws(() => send(base, { type: 'rules.update', rules: { ...pool, assignmentLock: 'player-kickoff' } }), DomainError);
});

test('switching formats in the lobby preserves each manager’s own queue priorities', () => {
  let state = createFixtureLeague({ managerCount: 8, now: 0 });
  const [a, b, c, d] = state.players.map(p => p.id);
  state = send(state, { type: 'draft.queue', teamId: 'alex-1', playerIds: [b, a] });
  state = send(state, { type: 'draft.queue', teamId: 'alex-2', playerIds: [a, c] });
  state = send(state, { type: 'draft.queue', teamId: 'jordan-2', playerIds: [d] }, 'jordan');
  const pooled = lobby(8, state);
  const key = draftQueueKey(pooled, 'alex-2');
  assert.deepEqual(pooled.draft.queues[key], [b, a, c]);
  assert.deepEqual(pooled.draft.queues[draftQueueKey(pooled, 'jordan-1')], [d]);
  const separate = send(pooled, { type: 'rules.update', rules: state.rules });
  for (const teamId of ['alex-1', 'alex-2']) assert.deepEqual(separate.draft.queues[teamId], [b, a, c]);
  assert.deepEqual(separate.draft.queues['jordan-2'], [d]);
});

test('one private queue follows the manager across seats, expires on time and skips a full position', () => {
  const state = send(lobby(4), { type: 'draft.clock', seconds: 30 });
  const key = draftQueueKey(state, 'alex-2');
  assert.equal(key, draftQueueKey(state, 'alex-4'));
  const [first, second, third, fourth, extra] = state.players.filter(p => p.position === 'QB').reverse();
  const receiver = state.players.filter(p => p.position === 'WR').at(-1)!;
  const playerIds = [first.id, second.id, third.id, fourth.id, extra.id, receiver.id];
  const queued = send(state, { type: 'draft.queue', teamId: 'alex-3', playerIds });
  assert.deepEqual(getPublicView(queued, 'alex').draft.queues[key], playerIds);
  assert.equal(getPublicView(queued, 'jordan').draft.queues[key], undefined);
  assert.throws(() => send(queued, { type: 'draft.queue', teamId: 'alex-1', playerIds: [] }, 'jordan'), DomainError);
  let draft = send(queued, { type: 'draft.start' });
  assert.throws(() => send(draft, { type: 'draft.assign', rosters: {} }), DomainError);
  assert.throws(() => send(draft, { type: 'draft.queue', teamId: 'alex-1', playerIds: [] }, 'alex', 30_100), DomainError);
  function expireOthers() {
    while (getCurrentDraftTeam(draft)?.managerId !== 'alex' && draft.phase === 'draft') {
      draft = send(draft, { type: 'draft.expire' }, 'alex', draft.draft.clock!.deadlineAt!);
    }
  }
  for (const player of [first, second, third, fourth]) {
    expireOthers();
    draft = send(draft, { type: 'draft.expire' }, 'alex', draft.draft.clock!.deadlineAt!);
    assert.equal(draft.draft.picks.at(-1)?.playerId, player.id);
    assert.equal(draft.draft.queues[key].includes(player.id), false);
  }
  assert.equal(canFitDraftPlayer(draft, 'alex-4', extra), false);
  assert.deepEqual(draft.draft.queues[key], [extra.id, receiver.id]);
  assert.ok(draft.teams.every(t => !t.playerIds.length && !Object.keys(t.lineup).length));
  assert.deepEqual(draftPool(draft, 'alex'), [first, second, third, fourth]);
  expireOthers();
  const taken = { type: 'draft.pick', teamId: getCurrentDraftTeam(draft)!.id, playerId: first.id,
    expectedPickIndex: draft.draft.picks.length } as const;
  assert.throws(() => send(draft, taken, 'alex', draft.draft.clock!.deadlineAt! - 1), { code: 'PLAYER_UNAVAILABLE' });
  draft = send(draft, { type: 'draft.expire' }, 'alex', draft.draft.clock!.deadlineAt!);
  assert.equal(draft.draft.picks.at(-1)?.playerId, receiver.id);
});

test('two picks at the same snake turn may both be quarterbacks if they fit different teams', () => {
  let draft = send(lobby(8), { type: 'draft.start' });
  for (let i = 0; i < 7; i++) draft = send(draft, { type: 'draft.autopick' });
  const { id: teamId, managerId: manager } = getCurrentDraftTeam(draft)!;
  const [a, b, c] = draft.players.filter(p =>
    p.position === 'QB' && !draft.draft.picks.some(pick => pick.playerId === p.id));
  const pick = (playerId: string) => send(draft, { type: 'draft.pick', teamId: getCurrentDraftTeam(draft)!.id,
    playerId, expectedPickIndex: draft.draft.picks.length }, manager);
  assert.ok(canFitDraftPlayer(draft, teamId, a));
  draft = pick(a.id);
  assert.ok(canFitDraftPlayer(draft, teamId, b));
  draft = pick(b.id);
  assert.equal(canFitDraftPlayer(draft, teamId, c), false);
  const final = send(draft, { type: 'fixture.draftRemaining' });
  assertDivided(final);
  assert.deepEqual(new Set(final.teams.filter(t => t.managerId === manager).map(t => t.lineup.SFLEX)), new Set([a.id, b.id]));
});

// Exactly enough players. Spending a TE on FLEX or a second extra WR on
// SFLEX would leave another manager unable to complete a legal starting six.
function narrowField(): NflField {
  const teams = (['AFC', 'NFC'] as const).flatMap(conference =>
    Array.from({ length: 7 }, (_, i) => ({ conference, seed: i + 1, name: conference + i, code: conference[0] + i })));
  const players: NflField['players'] = [];
  const counts: [Position, number][] = [['TE', 16], ['WR', 32], ['RB', 16], ['QB', 16], ['DEF', 14], ['K', 2]];
  for (const [position, count] of counts) {
    for (let i = 0; i < count; i++) players.push({ position, id: position + i, name: position + i, fixture: false,
      nflTeam: teams[i % teams.length].code, rank: players.length + 1 });
  }
  return { season: 2026, asOf: 1, source: 'Tight field', projected: true, teams, players };
}

test('NFL scarcity protects everyone’s required slots and paused drafts split safely at kickoff', () => {
  const initial = createNflLeague({ id: 'nfl', name: 'Snow', managerNames: ['Kai', 'Rory'], field: narrowField(), now: 0 });
  const game: Game = { id: 'g1', nflTeams: ['A1', 'A6'], round: 1, status: 'scheduled', startsAt: 500, sourceRevision: 1, winner: null };
  const configured = lobby(2, initial);
  assert.equal(poolAssignmentDeadline(configured), null);
  const scheduled = send(configured, { type: 'nfl.sync', games: [game], stats: [] });
  let draft = send(scheduled, { type: 'draft.start' });
  assert.equal(draftPositionLimits(draft, 'alex-1').has('TE'), false);
  // Jordan gets the eighth TE on the turn while Alex still needs one.
  while (draft.draft.picks.length < 15) draft = send(draft, { type: 'draft.autopick' });
  assert.equal(draftPositionLimits(draft, 'alex-1').has('TE'), false);
  assert.equal(draftPositionLimits(draft, 'jordan-1').has('TE'), true);
  // Eight WR starters and eight FLEX are legal, but no WR can take SFLEX here.
  while (draft.draft.picks.length < 48) draft = send(draft, { type: 'draft.autopick' });
  assert.equal(draftPositionLimits(draft, 'alex-1').has('WR'), true);
  assert.equal(draftPool(draft, 'alex').filter(p => p.position === 'WR').length, 16);
  draft = send(draft, { type: 'draft.pause' });
  const complete = send(draft, { type: 'draft.close' }, 'alex', 500);
  assertDivided(complete);
  assert.ok(complete.teams.every(t => t.lineup.SFLEX?.startsWith('QB')));
  assert.equal(poolAssignmentDeadline(complete), 500);
  assert.equal(canArrangePool(complete, 'alex', 500), false);
  assert.throws(() => send(complete, { type: 'draft.assign', rosters: rosters(complete) }, 'alex', 500), DomainError);
});

test('only a manager’s full legal partition can replace their suggested teams in one save', () => {
  const original = complete(8);
  const own = rosters(original, 'jordan');
  const [a, b] = Object.keys(own);
  const swapped = { [a]: own[b], [b]: own[a] };
  const foreign = original.teams.find(t => t.managerId !== 'jordan')!;
  const assign = (rosters: Record<string, string[]>, actor = 'jordan') => send(original, { type: 'draft.assign', rosters }, actor);
  const replace = (teamId: string, slot: 'WR' | 'DEF/K', replacement: string) => {
    const playerId = original.teams.find(t => t.id === teamId)!.lineup[slot];
    return own[teamId].map(id => id === playerId ? replacement : id);
  };
  const [first, second] = [a, b].map(id => original.teams.find(t => t.id === id)!);
  const snapshot = structuredClone(original);
  const invalid = [
    { [a]: own[a] },
    { ...own, [foreign.id]: foreign.playerIds },
    { ...own, [a]: own[a].slice(1), [b]: [...own[b], own[a][0]] },
    { ...own, [a]: replace(a, 'WR', foreign.lineup.WR!) },
    { ...own, [a]: replace(a, 'WR', second.lineup.WR!) },
    { [a]: replace(a, 'WR', second.lineup['DEF/K']!), [b]: replace(b, 'DEF/K', first.lineup.WR!) },
  ];
  for (const plan of invalid) assert.throws(() => assign(plan), DomainError);
  assert.throws(() => assign(swapped, 'alex'), DomainError);
  assert.deepEqual(original, snapshot);
  assert.equal(canArrangePool(original, 'jordan', 100), true);
  const changed = assign(swapped);
  assert.equal(changed.revision, original.revision + 1);
  assert.deepEqual(changed.draft.picks, original.draft.picks);
  assert.ok(changed.draft.arrangedBy?.includes('jordan'));
  assert.deepEqual(rosters(changed, 'alex'), rosters(original, 'alex'));
  assert.deepEqual(rosters(changed, 'jordan'), swapped);
  assertDivided(changed);
  const deadline = poolAssignmentDeadline(changed)!;
  const revise = { type: 'draft.assign', rosters: own } as const;
  assert.deepEqual(rosters(send(changed, revise, 'jordan', deadline - 1), 'jordan'), own);
  assert.equal(canArrangePool(changed, 'jordan', deadline), false);
  assert.throws(() => send(changed, revise, 'jordan', deadline), DomainError);
  const live = send(changed, { type: 'feed.game', game: { ...changed.games[0], status: 'live', sourceRevision: 1 } });
  assert.equal(canArrangePool(live, 'jordan', 101), false);
  assert.throws(() => send(live, revise, 'jordan', 101), DomainError);
});

test('once divided, scoring, bench ownership and playoff captures belong to the specific team', () => {
  const state = complete(8);
  const own = rosters(state);
  const [a, b] = Object.keys(own);
  const assigned = send(state, { type: 'draft.assign', rosters: { [a]: own[b], [b]: own[a] } });
  const teamA = assigned.teams.find(t => t.id === a)!;
  const teamB = assigned.teams.find(t => t.id === b)!;
  assert.equal(canAssignLineup(assigned, a, { WR: teamB.lineup.WR }, 100).ok, false);
  // Leave all six picks on A’s own bench. Their points must never count for B.
  const benched = send(assigned, { type: 'lineup.set', teamId: a, lineup: {} });
  assert.deepEqual(rosters(benched)[a], teamA.playerIds);
  assert.deepEqual(benched.managers[0].benchPlayerIds, []);
  // Revisiting the editor without changing the split leaves team edits intact.
  const saved = send(benched, { type: 'draft.assign', rosters: rosters(benched) });
  assert.deepEqual(saved, benched);
  let played = send(saved, { type: 'fixture.playRound' });
  assert.equal(scoreTeam(played, a).total, 0);
  assert.ok(scoreTeam(played, b).total > 0);
  const matchup = played.matchups.find(m => m.teamIds.includes(a))!;
  const winnerId = matchup.teamIds.find(id => id !== a)!;
  const before = played.teams.find(t => t.id === winnerId)!;
  assert.equal(computeMatchup(played, matchup.id).winnerTeamId, winnerId);
  played = send(played, { type: 'matchup.settle', matchupId: matchup.id, reason: 'Verified score' });
  const after = played.teams.find(t => t.id === winnerId)!;
  assert.deepEqual(new Set(after.playerIds), new Set([...before.playerIds, ...teamA.playerIds]));
  assert.deepEqual(rosters(played)[b], teamB.playerIds);
  assert.deepEqual(draftedRoster(played, a).map(p => p.id), teamA.playerIds);
  assert.deepEqual(draftedRoster(played, winnerId).map(p => p.id), before.playerIds);
  assert.ok(played.managers.every(m => m.benchPlayerIds.length === 0));
  for (const other of played.matchups.filter(m => m.status !== 'settled')) {
    const winner = computeMatchup(played, other.id).winnerTeamId ?? other.teamIds[0];
    played = send(played, { type: 'matchup.settle', matchupId: other.id, reason: 'Final or tiebreak', winnerTeamId: winner });
  }
  const next = send(played, { type: 'round.advance' });
  assert.equal(canArrangePool(next, 'alex', 101), false);
  assert.throws(() => send(next, { type: 'draft.assign', rosters: own }, 'alex', 101), DomainError);
  assert.deepEqual(next.draft.assignments, assigned.draft.assignments);
});
