import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCommand, canAssignLineup, computeMatchup, createFixtureLeague, SLOTS,
  type Game, type Player, type Position, type Team,
} from '@howieszn/domain';
import { planLineup } from '../src/lineupPlan.ts';

const now = 1_000;
function player(id: string, position: Position, nflTeam = 'NEXT', points = 5, rank = 10): Player {
  const stats = position === 'DEF' ? { sacks: points } : position === 'K' ? { extraPoints: points }
    : position === 'QB' ? { passingYards: points * 25 } : position === 'RB' ? { rushingYards: points * 10 }
    : { receivingYards: points * 10 };
  return { id, position, nflTeam, name: id, fixture: false, regularSeason: { games: 1, stats }, rank };
}
function roster(lineup: Team['lineup'], players: Player[]) {
  const state = createFixtureLeague({ now: 0 });
  const team = state.teams[0];
  state.phase = 'active';
  state.round = 2;
  state.players = players;
  state.matchups = [{ ...state.matchups[0], round: 2 }];
  state.byeTeams = { '2': ['BYE'] };
  const previous: Game = {
    id: 'past', round: 1, nflTeams: ['OUT', 'NEXT'], status: 'final', winner: 'NEXT', startsAt: 100, sourceRevision: 1,
  };
  const upcoming: Game = {
    id: 'future', round: 2, nflTeams: ['NEXT', 'A'], status: 'scheduled', winner: null, startsAt: now + 1, sourceRevision: 1,
  };
  state.games = [previous, upcoming];
  state.roundFirstKickoffAt = { '2': upcoming.startsAt };
  team.lineup = { ...lineup };
  team.lineups['2'] = { ...lineup };
  team.playerIds = players.map(p => p.id);
  return { state, team };
}

test('replace eliminated and bye starters, keep uncovered slots intact and leave the league untouched', () => {
  const { state, team } = roster({ SFLEX: 'qb', WR: 'out', 'DEF/K': 'bye', TE: 'old' }, [
    player('qb', 'QB'), player('out', 'WR', 'OUT'), player('bye', 'DEF', 'BYE'), player('old', 'TE', 'OUT'),
    player('receiver', 'WR'), player('kicker', 'K'), player('rusher', 'RB'),
    player('dead', 'TE', 'OUT', 40), player('idle', 'TE', 'BYE', 30),
  ]);
  const saved = structuredClone(state);
  const plan = planLineup(state, team.id, now)!;
  assert.deepEqual(plan.lineup, { SFLEX: 'qb', WR: 'receiver', 'DEF/K': 'kicker', RB: 'rusher', TE: 'old' });
  assert.deepEqual(plan.changes.map(c => [c.slot, c.before?.id, c.after?.id]), [
    ['WR', 'out', 'receiver'], ['RB', undefined, 'rusher'], ['DEF/K', 'bye', 'kicker'],
  ]);
  assert.deepEqual(plan.unfilled, ['TE', 'FLEX']);
  assert.ok(canAssignLineup(state, team.id, plan.lineup, now).ok);
  assert.deepEqual(state, saved);
  assert.notEqual(plan.lineup, team.lineup);
  const accepted = applyCommand(state, { type: 'lineup.set', teamId: team.id, lineup: plan.lineup }, { actorId: team.managerId, now });
  assert.equal(planLineup(accepted, team.id, now), null);
});

test('filling an empty slot favors last-game active, then regular-season per-game points, then rank', () => {
  const { state, team } = roster({}, [
    { ...player('inactive', 'DEF', 'NEXT', 30), inactive: true },
    player('low', 'K', 'NEXT', 5, 1), player('best', 'K', 'NEXT', 9, 3), player('tie', 'DEF', 'NEXT', 9, 10),
  ]);
  assert.equal(planLineup(state, team.id, now)?.lineup['DEF/K'], 'best');
  team.playerIds.reverse();
  assert.equal(planLineup(state, team.id, now)?.lineup['DEF/K'], 'best');
  team.playerIds = ['inactive'];
  assert.equal(planLineup(state, team.id, now)?.lineup['DEF/K'], 'inactive');
});

test('reserve suggestions use league FPPG and follow position overrides in FLEX', () => {
  const receiver = { ...player('receiver', 'WR'), pprPerGame: 10, regularSeason: { games: 2, stats: { receptions: 20 } } };
  const back = { ...player('back', 'RB'), pprPerGame: 7, regularSeason: { games: 2, stats: { rushingYards: 140 } } };
  const { state, team } = roster({ SFLEX: 'qb', WR: 'wr', RB: 'rb' }, [
    player('qb', 'QB'), player('wr', 'WR'), player('rb', 'RB'), receiver, back,
  ]);
  const flex = () => planLineup(state, team.id, now)?.lineup.FLEX;
  assert.equal(flex(), 'back'); // Half PPR gives the receiver 5 FPPG.
  const { positions, base } = state.rules.scoring;
  positions.WR = { receptions: { ...base.receptions, value: 1 } };
  assert.equal(flex(), 'receiver');
  positions.WR.receptions!.enabled = false;
  assert.equal(flex(), 'back');
});

test('a missing league average never supplies reference points or outranks a measured negative', () => {
  const missing = { ...player('unknown', 'DEF', 'NEXT', 20, 1), regularSeason: undefined, pprPerGame: 20 };
  const { state, team } = roster({}, [missing, player('rated', 'K', 'NEXT', 2)]);
  state.rules.scoring.base.extraPoints.value = -1;
  assert.equal(planLineup(state, team.id, now)?.lineup['DEF/K'], 'rated');
  delete state.players[1].regularSeason;
  state.players[1].pprPerGame = 50;
  assert.equal(planLineup(state, team.id, now)?.lineup['DEF/K'], 'unknown');
});

test('move a FLEX starter only if it increases coverage, keeping both moves visible', () => {
  const { state, team } = roster({ SFLEX: 'receiver', RB: 'back', TE: 'tight', FLEX: 'flex', 'DEF/K': 'k' }, [
    player('receiver', 'WR'), player('back', 'RB'), player('tight', 'TE'), player('flex', 'TE'),
    player('k', 'K'), player('quarterback', 'QB', 'NEXT', 32),
  ]);
  const plan = planLineup(state, team.id, now)!;
  assert.deepEqual(plan.changes.map(c => [c.slot, c.before?.id, c.after?.id]), [
    ['SFLEX', 'receiver', 'quarterback'], ['WR', undefined, 'receiver'],
  ]);
  assert.deepEqual(plan.unfilled, []);
  state.players.push(player('alternative', 'WR', 'NEXT', 3));
  team.playerIds.push('alternative');
  const direct = planLineup(state, team.id, now)!;
  assert.equal(direct.changes.length, 1);
  assert.equal(direct.lineup.SFLEX, 'receiver');
  assert.equal(direct.lineup.WR, 'alternative');
});

test('a two-step shift can preserve both flex starters and make room for a quarterback', () => {
  const { state, team } = roster({ SFLEX: 'back', FLEX: 'wide', RB: 'starter', TE: 'tight', 'DEF/K': 'k' }, [
    player('back', 'RB'), player('wide', 'WR'), player('starter', 'RB'),
    player('tight', 'TE'), player('k', 'K'), player('qb', 'QB'),
  ]);
  const plan = planLineup(state, team.id, now)!;
  assert.deepEqual(plan.lineup, { RB: 'starter', SFLEX: 'qb', FLEX: 'back', WR: 'wide', TE: 'tight', 'DEF/K': 'k' });
  assert.equal(new Set(Object.values(plan.lineup)).size, SLOTS.length);
});

test('closed picks and live players stay locked, including a flex player needed to free SFLEX', () => {
  const { state, team } = roster({ SFLEX: 'current' }, [
    player('current', 'WR'), player('quarterback', 'QB', 'LATER'), player('finished', 'TE'), player('back', 'RB', 'LATER'),
  ]);
  state.games.push({ ...state.games[1], id: 'later', nflTeams: ['LATER', 'B'], startsAt: now + 200 });
  assert.deepEqual(planLineup(state, team.id, now + 1)?.lineup, { SFLEX: 'current', RB: 'back' });
  state.games[1].status = 'live';
  assert.deepEqual(planLineup(state, team.id, now)?.lineup, { SFLEX: 'current', RB: 'back' });
  assert.equal(planLineup(state, team.id, now + 200), null);
});

test('honor manager assignment deadlines without hiding eligible team reserves or borrowing from other teams', () => {
  const { state, team } = roster({}, [
    player('shared', 'WR', 'LATER'), player('owned', 'RB', 'LATER'), player('anotherTeam', 'TE', 'LATER'),
    player('anotherManager', 'K', 'LATER'),
  ]);
  state.games.push({ ...state.games[1], id: 'later', nflTeams: ['LATER', 'B'], startsAt: now + 200 });
  team.playerIds = ['owned'];
  state.teams[4].playerIds = ['anotherTeam'];
  state.managers[0].benchPlayerIds = ['shared', 'anotherTeam'];
  state.managers[1].benchPlayerIds = ['anotherManager'];
  assert.deepEqual(planLineup(state, team.id, now)?.lineup, { RB: 'owned' });
  state.rules.benchAllocation = 'manager';
  assert.deepEqual(planLineup(state, team.id, now)?.lineup, { RB: 'owned', WR: 'shared' });
  const reserved = new Map([['shared', 'Another team']]);
  assert.deepEqual(planLineup(state, team.id, now, reserved)?.lineup, { RB: 'owned' });
  assert.deepEqual(planLineup(state, team.id, now + 1)?.lineup, { RB: 'owned' });
  state.rules.assignmentLock = 'player-kickoff';
  assert.deepEqual(planLineup(state, team.id, now + 1)?.lineup, { RB: 'owned', WR: 'shared' });
});

test('no suggestions for closed results, unsupported phases or zero coverage gain', () => {
  const { state, team } = roster({ 'DEF/K': 'k' }, [player('k', 'K', 'UPCOMING'), player('d', 'DEF', 'NEXT', 99)]);
  assert.equal(planLineup(state, team.id, now), null);
  assert.equal(planLineup(state, 'unknown', now), null);
  team.lineup = {};
  assert.ok(planLineup(state, team.id, now));
  for (const phase of ['draft', 'setup', 'archived'] as const) {
    assert.equal(planLineup({ ...state, phase }, team.id, now), null);
  }
  state.matchups[0].winnerTeamId = team.id;
  assert.equal(planLineup(state, team.id, now), null);
  state.matchups[0].winnerTeamId = null;
  state.matchups[0].status = 'review';
  assert.equal(planLineup(state, team.id, now), null);
  state.matchups[0].status = 'provisional';
  team.eliminatedRound = 1;
  assert.equal(planLineup(state, team.id, now), null);
});

test('actual round advancement makes inherited reserves eligible for a saved lineup', () => {
  const commissioner = { actorId: 'alex', now };
  let state = createFixtureLeague({ now: 0 });
  for (const type of ['draft.start', 'fixture.draftRemaining', 'fixture.playRound'] as const) {
    state = applyCommand(state, { type }, commissioner);
  }
  for (const m of state.matchups) {
    state = applyCommand(state, {
      type: 'matchup.settle', matchupId: m.id, winnerTeamId: computeMatchup(state, m.id).winnerTeamId ?? m.teamIds[0],
      reason: 'Published results',
    }, commissioner);
  }
  state = applyCommand(state, { type: 'round.advance' }, commissioner);
  let count = 0;
  for (const team of state.teams.filter(t => t.eliminatedRound === null)) {
    const plan = planLineup(state, team.id, now);
    if (!plan) continue;
    const captured = state.matchups.find(m => m.winnerTeamId === team.id)!.capturedPlayerIds;
    assert.ok(plan.changes.some(c => captured.includes(c.after!.id)));
    const saved = applyCommand(state, { type: 'lineup.set', teamId: team.id, lineup: plan.lineup }, { actorId: team.managerId, now });
    assert.deepEqual(saved.teams.find(t => t.id === team.id)?.lineup, plan.lineup);
    count++;
  }
  assert.ok(count > 0);
});
