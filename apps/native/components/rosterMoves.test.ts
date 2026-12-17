import assert from 'node:assert/strict';
import test from 'node:test';
import { startOptions } from '@howieszn/client';
import { applyCommand, createFixtureLeague, type Player } from '@howieszn/domain';
import { playerStatus, startCommand } from './rosterMoves.ts';

function lineup() {
  const state = createFixtureLeague({ now: 0 });
  const player = (id: string, position: Player['position'], nflTeam: string): Player =>
    ({ name: id, id, position, nflTeam, rank: 1, fixture: true });
  const reserve = player('qb', 'QB', 'B');
  const starter = player('back', 'RB', 'A');
  const bye = player('bye', 'RB', 'C');
  state.phase = 'active';
  state.draft.status = 'complete';
  state.players = [reserve, starter, bye];
  state.byeTeams = { '1': ['C'] };
  state.games = [
    { id: 'first', nflTeams: ['A', 'D'], round: 1, status: 'scheduled', winner: null, startsAt: 5, sourceRevision: 1 },
    { id: 'late', nflTeams: ['B', 'E'], round: 1, status: 'scheduled', winner: null, startsAt: 10, sourceRevision: 1 },
  ];
  const team = state.teams[0];
  team.lineup = { SFLEX: starter.id, RB: bye.id };
  team.lineups['1'] = { ...team.lineup };
  team.playerIds = [starter.id, bye.id, reserve.id];
  const selected = startOptions(state, team.id, team.lineup, reserve.id, 1).find(move => move.sit?.id === bye.id);
  const review = { selected, revision: state.revision, teamId: team.id, playerId: reserve.id };
  return { state, review, starter, reserve, bye, actorId: team.managerId };
}

test('a native start preview retains the exact flex moves and checks the server time before saving', () => {
  const { state, review, actorId } = lineup();
  assert.equal(startCommand(state, actorId, 5, review), null);
  assert.equal(startCommand(state, actorId, 1, { ...review, revision: -1 }), null);
  assert.equal(startCommand(state, 'other', 1, review), null);
  const command = startCommand(state, actorId, 4, review)!;
  const saved = applyCommand(state, command, { now: 4, actorId });
  assert.deepEqual(saved.teams[0].lineup, { SFLEX: 'qb', RB: 'back' });
  assert.equal(startCommand(saved, actorId, 4, review), null);
});

test('native starter and bench status distinguish byes, games awaiting schedule, locks and elimination', () => {
  const { state, starter, reserve, bye } = lineup();
  assert.match(playerStatus(state, starter, 1).label, /vs D/);
  assert.equal(playerStatus(state, starter, 1).locked, false);
  assert.equal(playerStatus(state, starter, 5).locked, true);
  assert.equal(playerStatus(state, reserve, 5).locked, false);
  state.games[0].status = 'live';
  assert.equal(playerStatus(state, starter, 1).locked, true);
  assert.match(playerStatus(state, starter, 5).label, /Live/);
  assert.match(playerStatus(state, bye, 5).label, /Bye/);
  state.games[0].status = 'final';
  state.games[0].winner = 'D';
  state.round = 2;
  assert.match(playerStatus(state, starter, 5).label, /Eliminated/);
  assert.match(playerStatus(state, reserve, 5).label, /Awaiting schedule/);
});
