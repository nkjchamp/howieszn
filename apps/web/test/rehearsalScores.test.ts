import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCommand, createFixtureLeague, createNflLeague, playoffBracket, type Command, type NflField,
} from '@howieszn/domain';
import { draftProgress, lineupCheckIn, rehearsalStage } from '../src/rehearsalModel.ts';
import { homeGames } from '../src/homeGames.ts';
import { matchupStarters } from '../src/matchupStartersModel.ts';
import { playerLines, regularSeasonLeagueId, usesScoreFeed, type NflWeek } from '../src/nflScoresModel.ts';
import { managerStandings } from '../src/scoreboardModel.ts';
import { scoreMessage } from '../src/scoreShareModel.ts';

function league(rehearsal = true) {
  const { players } = createFixtureLeague();
  const teams = [...new Set(players.map(p => p.nflTeam))];
  const field: NflField = {
    season: 2026, asOf: 1, projected: true, source: 'Test field',
    teams: teams.map((code, i) => ({ code, name: code, conference: i < 7 ? 'AFC' : 'NFC', seed: i % 7 + 1 })),
    players: players.map(player => ({ ...player, fixture: false })),
  };
  return createNflLeague({ now: 10, id: 'test', name: 'First game', managerNames: ['A', 'B', 'C', 'D'], field, rehearsal });
}

test('a rehearsal never polls or displays regular-season scores while a real NFL lobby can', () => {
  const state = league();
  const nfl = league(false);
  assert.equal(usesScoreFeed(nfl), true);
  assert.equal(regularSeasonLeagueId(nfl, 1), nfl.id);
  assert.equal(regularSeasonLeagueId(nfl, 2), undefined);
  assert.equal(usesScoreFeed(state), false);
  assert.equal(regularSeasonLeagueId(state, 1), undefined);

  const week: NflWeek = {
    feed: { unavailable: false, lastAttempt: 1, lastSuccess: 1 }, week: 15,
    games: [{ id: 'reg', status: 'live', startsAt: 1, round: 1, nflTeams: ['BUF', 'BAL'], winner: null, sourceRevision: 1 }],
    stats: [{ gameId: 'reg', playerId: state.players[0].id, stats: { passingYards: 100 }, sourceRevision: 1, winBonusEligible: true }],
  };
  assert.equal(playerLines(nfl, 1, week)[0].score?.total, 4);
  assert.deepEqual(playerLines(state, 1, week), playerLines(state, 1));
  assert.ok(playerLines(state, 1).every(line => !line.score));
  assert.match(scoreMessage(state, playoffBracket(state)[0], 'url', true).text, /Simulated scores/);
  assert.doesNotMatch(scoreMessage(nfl, playoffBracket(nfl)[0], 'url', true).text, /rehearsal|simulated/i);
});

test('home, starter stats, standings and shares follow a rehearsal from fixed byes to published results', () => {
  let state = league();
  const actorId = state.managers[0].id;
  const send = (command: Command) => {
    state = applyCommand(state, command, { actorId, now: 100 + state.revision });
  };
  send({ type: 'draft.start' });
  send({ type: 'rehearsal.draft', through: 'end' });
  const home = () => homeGames(state, actorId, 1_000_000);
  const game = () => playoffBracket(state)[0][0];
  const starters = () => matchupStarters(state, state.teams, 1, 1_000_000);
  assert.equal(home().next, Infinity);
  assert.ok(starters().sides.some(side => side.starters.some(s => s.status === 'bye')));
  assert.ok(starters().sides.every(side => !side.progress.includes('TBD')));
  assert.ok(home().matchups.every(m => m.game.scores === null));

  send({ type: 'rehearsal.play', stage: 'halftime' });
  const half = starters();
  assert.equal(half.delayed, false);
  assert.equal(half.live, true);
  assert.ok(half.sides.some(side => side.progress.includes('halftime')));
  assert.ok(half.sides.every(side => !side.progress.includes('live')));
  const lines = playerLines(state, 1);
  for (const side of half.sides) {
    for (const starter of side.starters.filter(s => s.game)) {
      const line = lines.find(line => line.player.id === starter.player?.id)!;
      assert.equal(line.score?.total, starter.points);
    }
  }
  const text = scoreMessage(state, [game()], 'url', false).text;
  assert.match(text, /Howieszn rehearsal/);
  assert.match(text, /Simulated scores · Halftime/);
  assert.doesNotMatch(text, /live|delayed/i);
  assert.ok(managerStandings(state, playoffBracket(state)).standings.every(row => row.points !== null && !row.wins));
  assert.ok(home().matchups.every(m => m.game.scores !== null));

  send({ type: 'rehearsal.play', stage: 'final' });
  assert.equal(starters().live, false);
  assert.equal(home().waiting.length, 8);
  send({ type: 'rehearsal.settle' });
  const round = scoreMessage(state, playoffBracket(state)[0], 'url', true);
  assert.match(round.text, /Simulated scores/);
  assert.match(round.text, /Published winner/);
  assert.doesNotMatch(round.text, /Halftime/);
  assert.ok(managerStandings(state, playoffBracket(state)).standings.some(row => row.wins > 0));
});

test('rehearsal controls track the current turn, halftime, ties and archive without enabling live leagues', () => {
  assert.equal(rehearsalStage(league(false)), null);
  assert.equal(rehearsalStage(createFixtureLeague()), null);
  let state = league();
  const actorId = state.managers[0].id;
  function send(command: Command) {
    state = applyCommand(state, command, { actorId, now: 100 + state.revision });
  }
  assert.equal(rehearsalStage(state), 'lobby');
  send({ type: 'rules.update', rules: { ...state.rules, draftDestination: 'pool' } });
  send({ type: 'draft.clock', seconds: 0 });
  send({ type: 'draft.start' });
  send({ type: 'draft.autopick' });
  assert.deepEqual(draftProgress(state), { number: 1, made: 1, total: 128, left: 127, inRound: 3 });
  send({ type: 'draft.pause' });
  assert.equal(rehearsalStage(state), 'paused');
  send({ type: 'draft.resume' });
  send({ type: 'rehearsal.draft', through: 'round' });
  assert.equal(draftProgress(state).number, 2);
  assert.equal(rehearsalStage(state), 'running');
  send({ type: 'rehearsal.draft', through: 'end' });
  assert.equal(rehearsalStage(state), 'lineups');
  send({ type: 'rehearsal.ready', ready: true });
  assert.equal(lineupCheckIn(state, actorId).ready, 1);
  const before = lineupCheckIn(state, actorId).mine!.empty;
  const first = state.teams.find(t => t.managerId === actorId)!;
  const player = state.players.find(p => Object.values(first.lineup).includes(p.id) && !state.byeTeams![1].includes(p.nflTeam))!;
  player.inactive = true;
  assert.equal(lineupCheckIn(state, actorId).mine!.empty, before + 1);
  assert.ok(matchupStarters(state, [first], 1, 1_000).sides[0].starters.some(s => s.status === 'inactive'));
  send({ type: 'rehearsal.play', stage: 'halftime' });
  assert.equal(rehearsalStage(state), 'halftime');
  send({ type: 'rehearsal.play', stage: 'final' });
  assert.equal(rehearsalStage(state), 'results');
  state.matchups[0].status = 'tied';
  assert.equal(rehearsalStage(state), 'results');
  state.matchups.slice(1).forEach(m => { m.status = 'settled'; });
  assert.equal(rehearsalStage(state), 'tie');
  state.matchups[0].status = 'settled';
  assert.equal(rehearsalStage(state), 'advance');
  assert.equal(rehearsalStage({ ...state, phase: 'archived' }), 'champion');
});

test('only managers with a surviving team count towards the next rehearsal check-in', () => {
  const state = league();
  const owner = state.teams[0].managerId;
  state.rehearsalReady = [owner];
  for (const team of state.teams) if (team.managerId === owner) team.eliminatedRound = 1;
  const summary = lineupCheckIn(state, owner);
  assert.equal(summary.mine, undefined);
  assert.equal(summary.ready, 0);
  assert.equal(summary.entrants.length, 3);
});
