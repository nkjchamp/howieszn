import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCommand, canAssignLineup, createFixtureLeague,
  type Game, type Player, type Position, type Team,
} from '@howieszn/domain';
import { sharedBenchClosed, startOptions } from '../src/index.ts';

const now = 1_000;
function player(id: string, position: Position, nflTeam = 'NEXT'): Player {
  return { id, position, nflTeam, name: id, fixture: true, rank: 1 };
}
function roster(lineup: Team['lineup'], players: Player[]) {
  const state = createFixtureLeague({ now: 0 });
  state.phase = 'active';
  state.draft.status = 'complete';
  state.players = players;
  const team = state.teams[0];
  team.lineup = { ...lineup };
  team.lineups['1'] = { ...lineup };
  team.playerIds = players.map(p => p.id);
  state.byeTeams = { '1': ['BYE'] };
  const game: Game = {
    id: 'upcoming', round: 1, nflTeams: ['NEXT', 'A'], status: 'scheduled', winner: null, startsAt: now + 1, sourceRevision: 1,
  };
  state.games = [game, { ...game, id: 'later', nflTeams: ['LATER', 'B'], startsAt: now + 10 }];
  state.roundFirstKickoffAt = { '1': game.startsAt };
  return { state, team };
}

test('bench preview preserves unsaved edits, explores flex chains, fills empty slots before benching anyone', () => {
  const { state, team } = roster({ SFLEX: 'back', FLEX: 'receiver', RB: 'bye', WR: 'wide' }, [
    player('qb', 'QB'), player('back', 'RB'), player('receiver', 'WR'),
    player('bye', 'RB', 'BYE'), player('wide', 'WR'),
  ]);
  const saved = structuredClone(state);
  const draft: Team['lineup'] = { ...team.lineup };
  delete draft.WR;
  const moves = startOptions(state, team.id, draft, 'qb', now);
  assert.deepEqual(moves.map(m => m.sit?.id), [undefined, 'bye', 'back', 'receiver']);
  const fill = moves[0];
  assert.equal(fill.slot, 'SFLEX');
  assert.equal(fill.destination, 'WR');
  assert.deepEqual(fill.moves.map(m => [m.player.id, m.from, m.to]), [['back', 'SFLEX', 'FLEX'], ['receiver', 'FLEX', 'WR']]);
  assert.deepEqual(fill.lineup, { SFLEX: 'qb', FLEX: 'back', RB: 'bye', WR: 'receiver' });
  assert.deepEqual(draft, { SFLEX: 'back', FLEX: 'receiver', RB: 'bye' });
  assert.deepEqual(state, saved);
  for (const option of moves) assert.ok(canAssignLineup(state, team.id, option.lineup, now).ok);
  const result = applyCommand(state, { type: 'lineup.set', teamId: team.id, lineup: fill.lineup }, { now, actorId: team.managerId });
  assert.deepEqual(result.teams[0].lineup, fill.lineup);
});

test('one shortest preview per eligible slot, even with interchangeable FLEX players', () => {
  const { state, team } = roster({ SFLEX: 'receiver', FLEX: 'tight', RB: 'back', WR: 'wide', TE: 'starter' }, [
    player('next', 'RB'), player('receiver', 'WR'), player('tight', 'TE'), player('back', 'RB'),
    player('wide', 'WR'), player('starter', 'TE'), player('def', 'DEF'),
  ]);
  const moves = startOptions(state, team.id, team.lineup, 'next', now);
  assert.deepEqual(moves.map(m => [m.destination, m.slot, m.moves.length]), [
    ['RB', 'RB', 0], ['FLEX', 'FLEX', 0], ['SFLEX', 'SFLEX', 0], ['TE', 'FLEX', 1], ['WR', 'SFLEX', 1],
  ]);
  assert.deepEqual(startOptions(state, team.id, team.lineup, 'def', now).map(m => m.slot), ['DEF/K']);
  assert.deepEqual(startOptions(state, team.id, team.lineup, 'starter', now), []);
  assert.deepEqual(startOptions(state, 'other', team.lineup, 'def', now), []);
});

test('kickoff locks a reserve and prevents moving starters, including intermediate flex moves', () => {
  const { state, team } = roster({ SFLEX: 'back', FLEX: 'receiver', RB: 'wide' }, [
    player('qb', 'QB', 'LATER'), player('back', 'RB', 'LATER'), player('receiver', 'WR'),
    player('wide', 'RB', 'LATER'), player('k', 'K'),
  ]);
  assert.deepEqual(startOptions(state, team.id, team.lineup, 'qb', now + 1).map(m => m.sit?.id), ['back', 'wide']);
  assert.deepEqual(startOptions(state, team.id, team.lineup, 'k', now + 1), []);
  state.games[1].status = 'live';
  assert.deepEqual(startOptions(state, team.id, team.lineup, 'qb', now), []);
  state.games[1].status = 'final';
  assert.deepEqual(startOptions(state, team.id, team.lineup, 'qb', now), []);
  assert.deepEqual(startOptions(state, team.id, {}, 'k', now), []);
});

test('a shared starter returns to its manager after save, never available twice or past the assignment deadline', () => {
  const { state, team } = roster({ 'DEF/K': 'def' }, [
    player('def', 'DEF', 'LATER'), player('shared', 'K', 'LATER'), player('other', 'K', 'LATER'),
  ]);
  team.playerIds = ['def'];
  state.managers[0].benchPlayerIds = ['shared'];
  state.managers[1].benchPlayerIds = ['other'];
  assert.deepEqual(startOptions(state, team.id, team.lineup, 'shared', now), []);
  state.rules.benchAllocation = 'manager';
  assert.deepEqual(startOptions(state, team.id, team.lineup, 'other', now), []);
  assert.equal(startOptions(state, team.id, team.lineup, 'shared', now).length, 1);
  state.teams[2].playerIds.push('shared');
  assert.deepEqual(startOptions(state, team.id, team.lineup, 'shared', now), []);
  state.teams[2].playerIds = [];
  assert.ok(sharedBenchClosed(state, now + 1));
  assert.deepEqual(startOptions(state, team.id, team.lineup, 'shared', now + 1), []);
  state.rules.assignmentLock = 'player-kickoff';
  assert.ok(!sharedBenchClosed(state, now + 1));
  const [{ lineup }] = startOptions(state, team.id, team.lineup, 'shared', now + 1);
  const result = applyCommand(state, { type: 'lineup.set', teamId: team.id, lineup }, { now: now + 1, actorId: team.managerId });
  assert.deepEqual(result.teams[0].playerIds, ['shared']);
  assert.deepEqual(result.managers[0].benchPlayerIds, ['def']);
});

test('published, eliminated, invalid or archived lineups cannot swap', () => {
  const { state, team } = roster({}, [player('q', 'QB')]);
  assert.deepEqual(startOptions(state, team.id, { WR: 'q' }, 'q', now), []);
  assert.deepEqual(startOptions(state, team.id, {}, 'q', NaN), []);
  team.eliminatedRound = 1;
  assert.deepEqual(startOptions(state, team.id, {}, 'q', now), []);
  team.eliminatedRound = null;
  state.matchups[0].winnerTeamId = team.id;
  assert.deepEqual(startOptions(state, team.id, {}, 'q', now), []);
  state.matchups[0].winnerTeamId = null;
  state.phase = 'archived';
  assert.deepEqual(startOptions(state, team.id, {}, 'q', now), []);
});
