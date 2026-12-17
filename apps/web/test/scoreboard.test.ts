import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, createFixtureLeague, playoffBracket, type Command } from '@howieszn/domain';
import { managerStandings, scoreStatus, startersLeft } from '../src/scoreboardModel.ts';

test('previews have no standings or scores and unsettled points never award wins', () => {
  const state = createFixtureLeague();
  const rounds = playoffBracket(state);
  const [first, second, third] = rounds[0];
  assert.equal(scoreStatus(first), 'Upcoming');
  assert.equal(scoreStatus(rounds[1][0]), 'Pending');
  const preview = managerStandings(state, rounds);
  assert.ok(preview.standings.every(row => row.points === null && !row.rank && row.alive === 4));
  assert.equal(preview.provisional, false);

  first.scores = [0.1, 0.3];
  third.scores = [0.2, 0];
  second.scores = [0, -2];
  assert.equal(scoreStatus(first), 'Provisional');
  first.matchup!.status = 'tied';
  assert.equal(scoreStatus(first), 'Tied');
  first.matchup!.status = 'ready';
  assert.equal(scoreStatus(first), 'Awaiting result');
  const review = managerStandings(state, rounds);
  assert.ok(review.standings.every(row => !row.wins && !row.losses && row.alive === 4));
  assert.ok(review.provisional);
  assert.deepEqual(review.standings.map(row => [row.rank, row.points]), [[1, .3], [1, .3], [3, 0], [4, -2]]);
});

test('under review keeps published totals and winners until an applied correction replaces them', () => {
  const state = createFixtureLeague({ managerCount: 16 });
  const match = state.matchups[0];
  const [first, second] = match.teamIds;
  match.status = 'review';
  match.winnerTeamId = first;
  match.scoreAtSettlement = [20, 19];
  match.correction = {
    status: 'pending', reason: 'Review', detectedAt: 1, previousWinnerTeamId: first, previousScores: [20, 19],
    proposedWinnerTeamId: second, proposedScores: [20, 21], windowClosesAt: 2, nextRoundStarted: false, requiresLineupReview: false,
  };
  const snapshot = () => managerStandings(state, playoffBracket(state)).standings;
  assert.equal(scoreStatus(playoffBracket(state)[0][0]), 'Under review');
  assert.equal(snapshot()[0].points, 20);
  assert.equal(snapshot()[0].reached, 'Divisional');
  assert.equal(snapshot().at(-1)?.points, 19);
  assert.equal(snapshot().at(-1)?.alive, 0);
  match.status = 'settled';
  match.correction.status = 'kept';
  assert.equal(scoreStatus(playoffBracket(state)[0][0]), 'Result kept');
  match.correction.status = 'applied';
  match.winnerTeamId = second;
  match.scoreAtSettlement = [20, 21];
  assert.equal(scoreStatus(playoffBracket(state)[0][0]), 'Corrected');
  assert.equal(snapshot()[0].id, state.teams[1].managerId);
  assert.equal(snapshot()[0].points, 21);
  assert.equal(snapshot().at(-1)?.points, 20);
});

test('starter counts exclude reserves, byes and finished games', () => {
  const state = createFixtureLeague();
  const team = state.teams[0];
  const [live, later, finished] = state.games;
  live.status = 'live';
  finished.status = 'final';
  const player = (code: string) => state.players.find(p => p.nflTeam === code)!.id;
  team.lineups['1'] = {
    SFLEX: player('BUF'), RB: player(live.nflTeams[0]), WR: player(finished.nflTeams[1]), TE: player(later.nflTeams[0]),
  };
  team.playerIds = [...Object.values(team.lineups['1']), player(later.nflTeams[1])];
  assert.deepEqual(startersLeft(state, team, 1), { live: 1, scheduled: 1 });
});

test('published playoff results count both sides of a same-manager game and crown only the champion', () => {
  let state = createFixtureLeague({ managerCount: 2, now: 0 });
  const send = (command: Command) => { state = applyCommand(state, command, { now: 100, actorId: 'alex' }); };
  send({ type: 'draft.start' });
  send({ type: 'fixture.draftRemaining' });
  for (let round = 1; round <= 4; round++) {
    send({ type: 'fixture.playRound' });
    for (const match of state.matchups.filter(m => m.round === round)) {
      send({ type: 'matchup.settle', matchupId: match.id, reason: 'Test', ...(match.status === 'tied' ? { winnerTeamId: match.teamIds[0] } : {}) });
    }
    const leading = managerStandings(state, playoffBracket(state)).standings[0];
    assert.notEqual(leading.reached, 'Champion');
    if (round === 4) assert.equal(leading.reached, 'Won Super Bowl');
    send({ type: 'round.advance' });
  }

  const { standings, provisional } = managerStandings(state, playoffBracket(state));
  const manager = (id: string) => state.teams.find(team => team.id === id)!.managerId;
  assert.ok(state.matchups.some(m => manager(m.teamIds[0]) === manager(m.teamIds[1])));
  assert.equal(provisional, false);
  assert.equal(standings[0].reached, 'Champion');
  assert.equal(standings[0].id, manager(state.matchups.at(-1)!.winnerTeamId!));
  assert.deepEqual(standings.map(row => row.alive), [1, 0]);
  assert.equal(standings[0].wins + standings[1].wins, 15);
  assert.equal(standings[0].losses + standings[1].losses, 15);
  for (const row of standings) {
    assert.equal(row.alive, state.teams.filter(team => team.managerId === row.id && !team.eliminatedRound).length);
    const points = state.matchups.flatMap(m => m.teamIds.map((id, i) =>
      manager(id) === row.id ? m.scoreAtSettlement![i] : 0));
    assert.equal(row.points, Number(points.reduce((a, b) => a + b, 0).toFixed(2)));
  }
});
