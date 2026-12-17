import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague, playoffBracket } from '@howieszn/domain';
import { gameStatus, personalGames } from './personalGames.ts';

test('home shows a manager’s latest actual matchups once, retaining published results during review', () => {
  const state = createFixtureLeague();
  const first = state.matchups[0];
  const [left, right] = first.teamIds.map(id => state.teams.find(team => team.id === id)!);
  right.managerId = left.managerId;
  first.winnerTeamId = left.id;
  first.status = 'review';
  first.scoreAtSettlement = [82.12, 81.09];
  const rounds = playoffBracket(state);
  const games = personalGames(rounds, left.managerId);
  assert.equal(rounds[1][0].teams[0]?.id, left.id);
  assert.equal(games.filter(game => game.matchup === first).length, 1);
  assert.ok(games.every(game => game.round === 1));
  assert.deepEqual(games[0].scores, first.scoreAtSettlement);
  assert.equal(gameStatus(games[0]), 'Under review');
  assert.deepEqual(personalGames(rounds, 'spectator'), []);
});
