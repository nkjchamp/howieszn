import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague, scorePlayer, type Game, type StatFact } from '@howieszn/domain';
import { feedDelayed, playerLines, starterTeams, type NflWeek } from '../src/nflScoresModel.ts';

const checked = { unavailable: false, lastSuccess: 10, lastAttempt: 10 };
const game: Game = { id: 'g1', status: 'live', startsAt: 1, round: 1, nflTeams: ['BUF', 'BAL'], winner: null, sourceRevision: 1 };
const stat = (id: string, stats: StatFact['stats']): StatFact => ({
  gameId: game.id, sourceRevision: 1, playerId: id, stats, winBonusEligible: true,
});

test('live badges expire offline, provider failures are visible and idle dates can remain scheduled', () => {
  assert.equal(feedDelayed(checked, [game], 100_000), false);
  assert.equal(feedDelayed(checked, [game], 130_000), true);
  assert.equal(feedDelayed(undefined, [game], 100), true);
  assert.equal(feedDelayed({ ...checked, unavailable: true }, [], 100), true);
  assert.equal(feedDelayed(checked, [{ ...game, status: 'scheduled' }], 130_000), false);
});

test('week look-in uses the league’s scoring rules without replacing playoff byes, stats or standings', () => {
  const state = createFixtureLeague();
  const qb = state.players[0];
  state.rules.scoring.positions.QB = { passingTouchdowns: { enabled: true, value: 6, mode: 'points' } };
  const week: NflWeek = { feed: checked, week: 14, games: [game], stats: [stat(qb.id, { passingTouchdowns: 2, interceptions: 1 })] };
  const before = structuredClone(state);
  const board = playerLines(state, 1, week);
  assert.equal(board[0].player.id, qb.id);
  assert.equal(board[0].score?.total, 10);
  assert.equal(board[0].score?.provisional, true);
  assert.ok(board.every(line => game.nflTeams.includes(line.player.nflTeam)));
  assert.equal(playerLines(state, 1).find(line => line.player.id === qb.id)?.status, 'bye');
  assert.equal(scorePlayer(state, qb.id).total, 0);
  assert.deepEqual(state, before);
});

test('confirmed zero and negative points rank above missing statistics and future kickoffs', () => {
  const state = createFixtureLeague();
  const [a, b] = state.players.filter(player => player.nflTeam === 'BUF');
  state.games = [game];
  state.stats = [stat(a.id, { interceptions: 1 }), stat(b.id, {})];
  const lines = playerLines(state, 1);
  assert.equal(lines[0].score?.total, 0);
  assert.equal(lines[1].score?.total, -2);
  const waiting = lines.find(line => line.player.nflTeam === 'BAL')!;
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.score, undefined);
  const unlisted = playerLines(state, 1, {
    feed: checked, week: 14, games: [{ ...game, status: 'final', boxScoreComplete: true, winner: 'BUF' }], stats: state.stats,
  }).find(line => line.player.id === waiting.player.id)!;
  assert.equal(unlisted.status, 'unlisted');
  state.games[0].status = 'scheduled';
  assert.equal(playerLines(state, 1).find(line => line.player.id === a.id)?.score, undefined);
});

test('historical starters remain with their original team after a winner captures them', () => {
  const state = createFixtureLeague();
  const player = state.players[0], [winner, loser] = state.teams;
  Object.assign(state.matchups[0], {
    status: 'settled', winnerTeamId: winner.id, lineupsAtSettlement: [{}, { SFLEX: player.id }],
  });
  loser.eliminatedRound = 1;
  winner.lineups['2'] = { SFLEX: player.id };
  assert.equal(starterTeams(state, 1).get(player.id)?.id, loser.id);
  assert.equal(starterTeams(state, 2).get(player.id)?.id, winner.id);
});
