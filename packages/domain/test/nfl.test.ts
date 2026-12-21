import assert from 'node:assert/strict';
import test from 'node:test';
import { playPractice, restorePractice, savePractice, startPractice, undoPractice } from '../src/practice.ts';
import {
  applyCommand, canAssignLineup, computeMatchup, createFixtureLeague, createNflLeague, draftPositionLimits, draftScheduleCutoff,
  getCurrentDraftTeam, getPublicView, nflAlive, scorePlayer,
  type Command, type Game, type LeagueState, type NflField, type Player, type Position, type StatFact,
} from '../src/index.ts';

// This intentionally tight test pool can fill exactly 16 lineups. The first
// 16 ranks are TEs, so a rank-only autopicker would strand the later teams.
function pool(): NflField {
  const teams: NflField['teams'] = [];
  for (const conference of ['AFC', 'NFC'] as const) {
    for (let seed = 1; seed <= 7; seed++) teams.push({ code: conference[0] + seed, name: conference + seed, conference, seed });
  }
  const players: Player[] = [];
  for (const [position, count] of [['TE', 16], ['WR', 32], ['RB', 16], ['QB', 16], ['DEF', 14], ['K', 2]] as [Position, number][]) {
    for (let i = 0; i < count; i++) {
      const nflTeam = teams[i % teams.length].code;
      players.push({
        id: position === 'DEF' ? 'def-' + nflTeam : position + i, name: position + ' ' + i, position,
        nflTeam, rank: players.length + 1, fixture: false,
      });
    }
  }
  return { season: 2026, asOf: 1, projected: true, source: 'Test standings', teams, players };
}
function league(field = pool(), managerNames = ['  Kai   Reed ', 'River']) {
  return createNflLeague({ id: 'league-x', name: '  Snow Bowl ', field, managerNames, now: 2 });
}
function send(state: LeagueState, command: Command, now = 100, actorId = 'alex') {
  return applyCommand(state, command, { actorId, now });
}
function sync(state: LeagueState, games: Game[] = [], stats: StatFact[] = [], field?: NflField, now = 1000) {
  return send(state, { type: 'nfl.sync', games, stats, field }, now);
}
function fullDraft(initial: LeagueState) {
  let state = send(initial, { type: 'draft.start' });
  while (state.draft.status === 'running') {
    state = send(state, { type: 'draft.expire' }, state.draft.clock!.deadlineAt!);
  }
  return state;
}
function schedule(round: number, teams: string[]): Game[] {
  return Array.from({ length: teams.length / 2 }, (_, i) => ({
    id: 'nfl-' + round + '-' + i, round, nflTeams: [teams[2 * i], teams[2 * i + 1]],
    status: 'scheduled', startsAt: round * 100_000_000 + i, winner: null, sourceRevision: 1,
  }));
}
function defenseStats(game: Game): StatFact[] {
  return game.nflTeams.map(team => ({
    gameId: game.id, playerId: 'def-' + team, stats: { sacks: 2 },
    sourceRevision: game.sourceRevision, winBonusEligible: true,
  }));
}

test('creation preserves stable identities, evenly assigns seats and accepts setup edits', () => {
  for (const count of [2, 4, 8, 16] as const) {
    const names = Array.from({ length: count }, (_, i) => 'Friend ' + (i + 1));
    const state = league(pool(), names);
    assert.equal(state.name, 'Snow Bowl');
    assert.equal(state.fixture, false);
    assert.equal(state.games.length, 0);
    assert.deepEqual(state.byeTeams?.[1], ['A1', 'N1']);
    assert.equal(state.managers[0].id, 'alex');
    assert.equal(state.managers[0].commissioner, true);
    assert.deepEqual(state.managers.map(m => m.name), names);
    assert.deepEqual(state.matchups, createFixtureLeague({ managerCount: count }).matchups);
    assert.ok(state.teams.every(t => t.name.startsWith(state.managers.find(m => m.id === t.managerId)!.name)));
    assert.equal(state.draft.clock?.seconds, 90);
    const configure = {
      type: 'league.configure', name: 'New league', rules: { ...state.rules, fractionalYardage: false },
      seconds: 30, managerCount: count, draftOrder: state.draft.order.slice().reverse(),
    } as const;
    const updated = send(state, configure);
    assert.deepEqual(updated.matchups, state.matchups);
    assert.equal(updated.draft.clock?.seconds, 30);
    assert.equal(updated.rules.fractionalYardage, false);
    assert.equal(getCurrentDraftTeam(updated)?.id, state.teams[15].id);
    assert.throws(() => send(state, { ...configure, managerCount: count === 2 ? 4 : 2 }), { code: 'MANAGER_COUNT_LOCKED' });
  }
  assert.equal(league().managers[0].name, 'Kai Reed');
  assert.throws(() => league(pool(), ['River', ' river ']), { code: 'DUPLICATE_MANAGER' });
  assert.throws(() => league(pool(), ['Kai', '  ']), { code: 'INVALID_MANAGER_NAME' });
  assert.throws(() => league(pool(), ['Kai', 'x'.repeat(33)]), { code: 'INVALID_MANAGER_NAME' });
  assert.throws(() => league(pool(), ['Kai', 'Rey', 'Joe']), { code: 'INVALID_MANAGER_COUNT' });
  const short = pool();
  short.players.pop();
  assert.throws(() => league(short), { code: 'POOL_TOO_SMALL' });
  const invalid = pool();
  invalid.teams[3].seed = 1;
  assert.throws(() => league(invalid), { code: 'INVALID_FIELD' });
});

test('scheduling respects the known NFL cutoff without blocking a late manual start after a schedule change', () => {
  const original = league();
  assert.equal(draftScheduleCutoff(original), null);
  const games = schedule(1, original.nfl!.teams.filter(t => t.seed !== 1).map(t => t.code));
  const kickoff = games[0].startsAt;
  const save = (state: LeagueState, draftAt: number | null) =>
    send(state, { type: 'rules.update', rules: { ...state.rules, draftAt } }, 1_001);
  const saved = save(original, kickoff + 60_000);
  const scheduled = sync(saved, games.slice().reverse());
  assert.equal(draftScheduleCutoff(scheduled), kickoff);
  for (const time of [kickoff, kickoff + 1]) {
    assert.throws(() => save(scheduled, time), { code: 'INVALID_DRAFT_TIME' });
  }
  assert.equal(save(scheduled, kickoff - 1).rules.draftAt, kickoff - 1);
  assert.equal(save(scheduled, null).rules.draftAt, null);
  assert.equal(send(scheduled, { type: 'draft.start' }, kickoff - 1).draft.status, 'running');
  assert.throws(() => send(scheduled, { type: 'draft.start' }, kickoff), { code: 'DRAFT_CLOSED' });
  const live = sync(scheduled, [{ ...games[0], status: 'live', sourceRevision: 2 }]);
  assert.equal(draftScheduleCutoff(live), 0);
  assert.throws(() => save(live, kickoff - 1), { code: 'INVALID_DRAFT_TIME' });
});

test('ready starts require the exact league members and never override kickoff', () => {
  const original = league();
  const games = schedule(1, original.nfl!.teams.filter(t => t.seed !== 1).map(t => t.code));
  const lobby = sync(original, games);
  const kickoff = games[0].startsAt;
  const command = { type: 'draft.start', requireReady: true } as const;
  const start = (now: number, ids?: string[], actorId = 'alex') =>
    applyCommand(lobby, command, { now, actorId, draftReady: ids && new Set(ids) });
  const all = lobby.managers.map(m => m.id);
  assert.throws(() => start(1_000), { code: 'DRAFT_NOT_READY' });
  assert.throws(() => start(1_000, ['alex', 'unknown']), { code: 'DRAFT_NOT_READY' });
  assert.throws(() => start(1_000, all, 'jordan'), { code: 'FORBIDDEN' });
  assert.throws(() => start(kickoff, all), { code: 'DRAFT_CLOSED' });
  assert.equal(start(kickoff - 1, all).draft.status, 'running');
  assert.equal(send(lobby, { type: 'draft.start' }).draft.status, 'running');
});

test('a lobby refresh keeps surviving private queues, then freezes eligibility at draft start', () => {
  const source = pool();
  const state = send(league(source), { type: 'draft.queue', teamId: 'jordan-1', playerIds: ['TE0', 'TE1'] }, 5, 'jordan');
  assert.equal(sync(state, [], [], { ...source, asOf: 5 }), state);
  source.players[0].id = 'other';
  const refreshed = sync(state, [], [], { ...source, asOf: 2 });
  assert.equal(state.players[0].id, 'TE0');
  assert.equal(refreshed.players[0].id, 'other');
  assert.deepEqual(refreshed.draft.queues['jordan-1'], ['TE1']);
  assert.equal(getPublicView(refreshed, 'alex').draft.queues['jordan-1'], undefined);
  assert.equal(sync(refreshed, [], [], pool()), refreshed);
  const started = send(refreshed, { type: 'draft.start' });
  const confirmed = pool();
  confirmed.teams[0].code = 'NEW';
  confirmed.players.forEach(p => { if (p.nflTeam === 'A1') p.nflTeam = 'NEW'; });
  confirmed.asOf = 3;
  assert.equal(sync(started, [], [], confirmed), started);
  confirmed.projected = false;
  const official = sync(started, [], [], confirmed);
  assert.equal(official.nfl!.projected, false);
  assert.deepEqual(official.draftField, started.nfl);
  assert.deepEqual(official.players, started.players);
  assert.deepEqual(official.byeTeams?.[1], ['NEW', 'N1']);
  assert.equal(nflAlive(official, 0).has('A1'), false);
  assert.equal(nflAlive(official, 0).has('NEW'), true);
  assert.equal(scorePlayer(official, 'other').provisional, false);
  assert.equal(scorePlayer(official, 'TE7').provisional, false);
  assert.equal(scorePlayer(official, 'TE1').provisional, true);
  assert.equal(sync(official, [], [], { ...pool(), asOf: 4 }), official);
});

test('scheduled NFL games close new drafts at kickoff and fixture edits cannot alter NFL leagues', () => {
  const games = schedule(1, ['A2', 'A7']);
  const state = sync(league(), games);
  const start = { type: 'draft.start' } as const;
  const draft = send(state, start, games[0].startsAt - 1);
  assert.throws(() => send(state, start, games[0].startsAt), { code: 'DRAFT_CLOSED' });
  assert.throws(() => send(sync(state, [{ ...games[0], status: 'live', sourceRevision: 2 }]), start), { code: 'DRAFT_CLOSED' });
  for (const command of [
    { type: 'fixture.draftRemaining' }, { type: 'fixture.playRound' },
    { type: 'feed.game', game: games[0] }, { type: 'feed.stats', fact: defenseStats(games[0])[0] },
  ] as Command[]) assert.throws(() => send(draft, command), { code: 'FIXTURE_ONLY' });
  assert.throws(() => send(state, { type: 'nfl.sync', games, stats: [] }, 1, 'jordan'), { code: 'FORBIDDEN' });
  assert.throws(() => sync(createFixtureLeague(), games), { code: 'NOT_NFL' });
});

test('scarce positions and FLEX remain available for every team across 96 picks', () => {
  const state = send(league(), { type: 'draft.queue', teamId: 'jordan-8', playerIds: ['TE15', 'TE14'] }, 5, 'jordan');
  let draft = send(state, { type: 'draft.start' });
  draft = send(draft, { type: 'draft.pick', teamId: 'alex-1', playerId: 'TE0', expectedPickIndex: 0 });
  assert.deepEqual([...draftPositionLimits(draft, 'alex-1')], ['TE']);
  const secondPick = { type: 'draft.pick', teamId: 'jordan-1', playerId: 'TE0', expectedPickIndex: 1 } as const;
  assert.throws(() => send(draft, secondPick, 100, 'jordan'), { code: 'PLAYER_UNAVAILABLE' });
  const finished = fullDraft(state);
  assert.equal(finished.phase, 'active');
  assert.equal(finished.draft.picks.length, 96);
  assert.equal(new Set(finished.draft.picks.map(p => p.playerId)).size, 96);
  assert.ok(finished.draft.picks.every(p => p.playerId && p.source === 'autopick'));
  assert.deepEqual(finished.draft.picks.slice(16, 32).map(p => p.teamId), [...state.draft.order].reverse());
  assert.ok(finished.teams.every(t => t.playerIds.length === 6 && Object.keys(t.lineup).length === 6));
  assert.ok(finished.teams.every(t => t.lineup.SFLEX?.startsWith('QB')));
});

test('live scoring, incomplete finals, zero production, stale polls and revisions are distinct', () => {
  const base = league();
  base.rules.scoring.base.nflTeamWins.enabled = true;
  const [scheduled] = schedule(1, ['A2', 'A3']);
  const live: Game = { ...scheduled, status: 'live', sourceRevision: 2, scores: [7, 0], detail: '1st' };
  const stat: StatFact = {
    gameId: live.id, playerId: 'TE1', sourceRevision: 2, winBonusEligible: true,
    stats: { receptions: 1, receivingYards: 45, receivingTouchdowns: 1 },
  };
  const initial = sync(base, [live], [stat, { ...stat, playerId: 'non-draftable' }]);
  assert.equal(initial.stats.length, 1);
  assert.equal(initial.audit.at(-1)!.actorId, 'system');
  assert.equal(scorePlayer(initial, 'TE1').total, 11);
  assert.equal(sync(initial, [live], [stat]), initial);
  assert.equal(sync(initial, [{ ...live, sourceRevision: 3 }], [{ ...stat, sourceRevision: 3 }]), initial);
  assert.equal(sync(initial, [scheduled], [{ ...stat, sourceRevision: 1, stats: {} }]), initial);
  const final: Game = { ...live, status: 'final', winner: 'A2', sourceRevision: 4, boxScoreComplete: false };
  const t = live.startsAt + 1000;
  const pending = sync(initial, [final], [], undefined, t);
  assert.equal(scorePlayer(pending, 'TE1').provisional, true);
  assert.equal(scorePlayer(pending, 'RB1').provisional, true);
  const complete: Game = { ...final, boxScoreComplete: true, sourceRevision: 5 };
  const finished = sync(pending, [complete], [...defenseStats(complete), { ...stat, sourceRevision: 5 }], undefined, t + 10);
  assert.equal(finished.games[0].completedAt, t);
  assert.equal(scorePlayer(finished, 'TE1').total, 16);
  assert.equal(scorePlayer(finished, 'TE1').provisional, false);
  assert.equal(scorePlayer(finished, 'RB1').total, 0);
  assert.equal(scorePlayer(finished, 'RB1').provisional, false);
  assert.equal(scorePlayer(finished, 'def-A2').total, 7);
  assert.equal(sync(finished, [{ ...final, sourceRevision: 6 }], [], undefined, t + 20), finished);
  assert.equal(sync(finished, [], []), finished);
  const corrected = { ...complete, sourceRevision: 6 };
  const result = sync(finished, [corrected], defenseStats(corrected), undefined, t + 30);
  assert.equal(scorePlayer(result, 'TE1').total, 0);
  assert.equal(result.games[0].completedAt, t);
  assert.equal(result.audit.length, 1);
  assert.equal(result.audit[0].revision, result.revision);
  assert.equal(sync(result, [], [stat]), result);
});

test('playoff games lock lineups, transfer defeated rosters and produce one champion without fabricated schedules', () => {
  let state = fullDraft(league());
  for (let round = 1; round <= 4; round++) {
    const playing = [...nflAlive(state, round - 1)].filter(code => !state.byeTeams?.[round]?.includes(code));
    const games = schedule(round, playing);
    state = sync(state, games);
    const starter = state.teams.find(t => t.eliminatedRound === null &&
      Object.values(t.lineup).some(id => playing.includes(state.players.find(p => p.id === id)!.nflTeam)));
    if (round === 1) {
      assert.ok(starter);
      assert.equal(canAssignLineup(state, starter.id, {}, games[0].startsAt - 1).ok, true);
      assert.equal(canAssignLineup(state, starter.id, {}, games.at(-1)!.startsAt).code, 'PLAYER_LOCKED');
    }
    const results = games.map((game): Game => ({
      ...game, status: 'final', boxScoreComplete: true, winner: game.nflTeams[0], sourceRevision: 2,
    }));
    const now = games[0].startsAt + 1_000_000;
    state = sync(state, results, results.flatMap(defenseStats), undefined, now);
    for (const matchup of state.matchups.filter(m => m.round === round)) {
      const result = computeMatchup(state, matchup.id);
      assert.notEqual(result.status, 'provisional');
      state = send(state, {
        type: 'matchup.settle', matchupId: matchup.id,
        winnerTeamId: result.winnerTeamId ?? matchup.teamIds[0], reason: 'Verified score or tie vote',
      }, now + 1);
    }
    state = send(state, { type: 'round.advance' }, now + 2);
    assert.ok(state.games.every(g => g.round <= round && g.id.startsWith('nfl-')));
  }
  assert.equal(state.phase, 'archived');
  assert.equal(state.games.length, 13);
  assert.equal(state.matchups.length, 15);
  assert.equal(state.teams.filter(t => t.eliminatedRound === null).length, 1);
  assert.equal(state.teams.find(t => t.eliminatedRound === null)!.playerIds.length, 96);
});

test('NFL practice keeps its starting pool and private turns across refresh and undo without league data', () => {
  const field = pool();
  const original = send(league(field), { type: 'draft.queue', teamId: 'alex-1', playerIds: ['TE1'] });
  const setup = { managerCount: 2, managerIndex: 1, order: Array.from({ length: 16 }, (_, i) => 15 - i), seed: 15 } as const;
  const initial = startPractice(setup, field);
  const team = getCurrentDraftTeam(initial.state)!;
  assert.equal(team.managerId, initial.viewerId);
  assert.equal(initial.state.draft.clock, undefined);
  assert.deepEqual(initial.state.players, original.players);
  assert.ok(Object.values(initial.state.draft.queues).every(queue => !queue.length));
  field.players[0].rank = 99;
  assert.equal(initial.state.players[0].rank, 1);
  const queued = playPractice(initial, {
    type: 'draft.queue', teamId: team.id, playerIds: ['RB3'],
  }, initial.state.revision);
  const complete = playPractice(queued, { type: 'fixture.draftRemaining' }, queued.state.revision);
  assert.equal(complete.state.draft.picks.length, 96);
  assert.equal(complete.state.draft.picks[0].playerId, 'RB3');
  const serialized = savePractice(complete);
  assert.equal(serialized.includes(original.managers[0].name), false);
  assert.equal(serialized.includes(original.name), false);
  assert.equal(serialized.includes('queues'), false);
  const restored = restorePractice(serialized)!;
  assert.deepEqual(restored.state, complete.state);
  assert.deepEqual(undoPractice(restored), queued);
  assert.equal(original.draft.picks.length, 0);
  assert.deepEqual(original.draft.queues['alex-1'], ['TE1']);
  const saved = JSON.parse(serialized);
  for (const invalidField of [
    { ...saved.field, managers: original.managers }, { ...saved.field, teams: [] },
    { ...saved.field, players: saved.field.players.slice(1) },
    { ...saved.field, players: saved.field.players.map((p: Player) => ({ ...p, pprPerGame: {} })) },
    { ...saved.field, players: saved.field.players.map((p: Player) => ({ ...p, leagueId: original.id })) },
  ]) assert.equal(restorePractice(JSON.stringify({ ...saved, field: invalidField })), null);
});

test('matching weekly data can complete frozen draft research without adding later games or losing history in an outage', () => {
  const early = pool();
  for (const p of early.players.slice(0, 3)) p.regularSeason = { games: 2, stats: { receptions: 3 } };
  early.players[2].regularSeason!.lines = [{ receptions: 1 }, { receptions: 2, nflTeamWins: 0 }];
  const started = send(league(early), { type: 'draft.start' });
  const fresh = structuredClone(early);
  fresh.asOf = 7;
  fresh.players[0].regularSeason!.lines = [{ receptions: 1, nflTeamWins: 0 }, { receptions: 2, nflTeamWins: 1 }];
  fresh.players[0].rank = 101;
  fresh.players[1].regularSeason = { games: 3, stats: { receptions: 3 },
    lines: [{ receptions: 1, nflTeamWins: 0 }, { receptions: 2, nflTeamWins: 1 }, { nflTeamWins: 1 }] };
  fresh.players[2].regularSeason!.lines![0].nflTeamWins = 1;
  const enriched = sync(started, [], [], fresh);
  assert.deepEqual(enriched.players[0].regularSeason, fresh.players[0].regularSeason);
  assert.deepEqual(enriched.players[2].regularSeason, fresh.players[2].regularSeason);
  assert.equal(enriched.players[0].rank, 1);
  assert.equal(started.players[0].regularSeason!.lines, undefined);
  assert.deepEqual(enriched.players[1], started.players[1]);
  assert.deepEqual(enriched.nfl, started.nfl);
  assert.deepEqual(enriched.draft, started.draft);
  assert.equal(sync(enriched, [], [], fresh), enriched);
  const lobby = league(fresh);
  const outage = structuredClone(fresh);
  outage.asOf++;
  delete outage.players[0].regularSeason!.lines;
  assert.equal(sync(lobby, [], [], outage), lobby);
});

test('frozen logs gain matching week labels exactly once without replacing known wins or admitting changed stats', () => {
  const original = pool();
  for (const p of original.players.slice(0, 3)) p.regularSeason = { games: 2, stats: { receptions: 3 },
    lines: [{ receptions: 1, nflTeamWins: 0 }, { receptions: 2, nflTeamWins: 1 }] };
  const started = send(league(original), { type: 'draft.start' });
  const fresh = structuredClone(original);
  fresh.asOf++;
  for (const player of fresh.players.slice(0, 3)) player.regularSeason!.weeks = [1, 4];
  delete fresh.players[0].regularSeason!.lines![1].nflTeamWins;
  fresh.players[1].regularSeason!.lines![0].nflTeamWins = 1;
  fresh.players[2].regularSeason!.lines![0].receptions = 0;
  fresh.players[2].regularSeason!.lines![1].receptions = 3;
  const updated = sync(started, [], [], fresh);
  assert.deepEqual(updated.players[0].regularSeason, { ...original.players[0].regularSeason, weeks: [1, 4] });
  assert.deepEqual(updated.players.slice(1), started.players.slice(1));
  assert.deepEqual(updated.draft, started.draft);
  assert.equal(sync(updated, [], [], fresh), updated);
});

test('only a commissioner can re-pull a current NFL field, retaining valid queue priorities and the live schedule', () => {
  const original = pool();
  const queued = send(league(original), { type: 'draft.queue', teamId: 'jordan-1', playerIds: ['TE2', 'TE0', 'TE1'] }, 5, 'jordan');
  const lobby = sync(queued, schedule(1, ['A2', 'A7']));
  const field = { ...pool(), asOf: 100 };
  const action = { type: 'nfl.refresh', field } as const;
  assert.throws(() => send(lobby, action, 100, 'jordan'), { code: 'FORBIDDEN' });
  assert.throws(() => send(lobby, { type: 'nfl.refresh' }), { code: 'INVALID_FIELD' });
  assert.throws(() => send(createFixtureLeague(), action), { code: 'NOT_NFL' });
  const verified = send(lobby, action);
  assert.equal(verified.nfl?.asOf, 100);
  assert.equal(verified.audit.at(-1)?.actorId, 'alex');
  assert.equal(verified.audit.at(-1)?.type, 'nfl.refresh');
  assert.deepEqual(verified.players, lobby.players);
  assert.deepEqual(verified.draft, lobby.draft);
  [field.teams[0].seed, field.teams[2].seed] = [3, 1];
  field.players[0].id = 'new-player';
  field.asOf = 200;
  field.projected = false;
  const updated = send(verified, action, 200);
  assert.deepEqual(updated.byeTeams?.['1'], ['A3', 'N1']);
  assert.deepEqual(updated.draft.queues['jordan-1'], ['TE2', 'TE1']);
  assert.deepEqual(updated.games, lobby.games);
  assert.deepEqual(updated.roundFirstKickoffAt, lobby.roundFirstKickoffAt);
  assert.deepEqual(updated.players, field.players);
  const before = structuredClone(updated);
  for (const change of [{ asOf: 1 }, { season: 2027 }, { projected: true }]) {
    assert.throws(() => send(updated, { type: 'nfl.refresh', field: { ...field, ...change } }), { code: 'STALE_FIELD' });
  }
  field.teams.pop();
  assert.throws(() => send(updated, action), { code: 'INVALID_FIELD' });
  assert.deepEqual(updated, before);
});

test('a live reset preserves kickoff protections and never restarts with players from a stale projection', () => {
  const reset = { type: 'draft.reset' } as const;
  const games = schedule(1, ['A2', 'A7']);
  const lobby = sync(league(), games);
  const kickoff = games[0].startsAt;
  const confirmed = { ...pool(), projected: false, asOf: 300 };
  confirmed.players[0].id = 'replacement';
  const refresh = { type: 'nfl.refresh', field: confirmed } as const;
  const started = send(lobby, { type: 'draft.start' });
  const complete = fullDraft(lobby);
  for (const state of [started, send(started, { type: 'draft.pause' }), complete]) {
    assert.throws(() => send(state, refresh), { code: 'RULES_LOCKED' });
    assert.throws(() => send(state, reset, kickoff), { code: 'DRAFT_CLOSED' });
    const early = sync(state, [{ ...games[0], status: 'live', sourceRevision: 2 }]);
    assert.throws(() => send(early, reset), { code: 'DRAFT_CLOSED' });
    const restored = send(state, reset, kickoff - 1);
    assert.deepEqual(restored.games, games);
    assert.deepEqual(restored.roundFirstKickoffAt, lobby.roundFirstKickoffAt);
    assert.deepEqual(restored.draft.clock, lobby.draft.clock);
    assert.throws(() => send(restored, refresh, kickoff), { code: 'DRAFT_CLOSED' });
    assert.throws(() => send(restored, { type: 'draft.start' }, kickoff), { code: 'DRAFT_CLOSED' });
  }
  const finalized = sync(complete, [], [], confirmed);
  const restored = send(finalized, reset, kickoff - 10);
  assert.equal(restored.nfl?.projected, false);
  assert.throws(() => send(restored, { type: 'draft.start' }, kickoff - 5), { code: 'STALE_FIELD' });
  for (const updated of [send(restored, refresh, kickoff - 8), sync(restored, [], [], confirmed, kickoff - 8)]) {
    assert.equal(updated.draftField, undefined);
    assert.equal(updated.players[0].id, 'replacement');
    assert.equal(send(updated, { type: 'draft.start' }, kickoff - 5).draft.status, 'running');
  }
});

test('an otherwise valid field with too few reserves leaves the lobby unchanged under manual or automatic refresh', () => {
  const field = pool();
  const enough = { ...field, players: [...field.players, ...field.players.slice(0, 32).map(p => ({ ...p, id: p.id + '-extra' }))] };
  const s = league(enough);
  assert.equal(s.rules.benchSpots, 2);
  assert.throws(() => send(s, { type: 'nfl.refresh', field }), { code: 'POOL_TOO_SMALL' });
  assert.equal(sync(s, [], [], field), s);
});
