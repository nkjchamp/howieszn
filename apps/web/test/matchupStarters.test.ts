import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague, type Game, type Player, type StatFact } from '@howieszn/domain';
import { matchupStarters } from '../src/matchupStartersModel.ts';

function matchup() {
  const state = createFixtureLeague({ now: 0 });
  state.fixture = false;
  state.phase = 'active';
  state.draft.status = 'complete';
  state.round = 2;
  state.matchups[0].round = 2;
  const teams = state.teams.slice(0, 2);
  function player(id: string, nflTeam: string, position: Player['position']): Player {
    return { id, name: id, nflTeam, position, rank: 1, fixture: false };
  }
  function game(a: string, b: string, status: Game['status'], round = 2): Game {
    return {
      id: a + '-' + b, nflTeams: [a, b], round, status, winner: status === 'final' ? a : null,
      startsAt: status === 'scheduled' ? 300_000 : 100, sourceRevision: 1, boxScoreComplete: status === 'final',
    };
  }
  function fact(gameId: string, playerId: string, stats: StatFact['stats']): StatFact {
    return { gameId, playerId, sourceRevision: 1, stats, winBonusEligible: false };
  }
  state.players = [
    player('pass', 'A', 'QB'), player('catch', 'B', 'WR'), player('run', 'C', 'RB'), player('tight', 'D', 'TE'),
    player('bye', 'E', 'K'), player('out', 'F', 'WR'), player('missing', 'G', 'RB'), player('noGame', 'H', 'TE'),
  ];
  teams[0].lineups['2'] = { SFLEX: 'pass', WR: 'catch', RB: 'run', TE: 'tight', 'DEF/K': 'bye', FLEX: 'out' };
  teams[1].lineups['2'] = { RB: 'missing', TE: 'noGame' };
  state.games = [game('A', 'F', 'final', 1), game('A', 'B', 'live'), game('G', 'C', 'final'), game('D', 'X', 'scheduled')];
  state.stats = [fact('A-B', 'pass', { passingYards: 101 }), fact('A-B', 'catch', { receptions: 1 }), fact('G-C', 'run', {})];
  state.byeTeams = { '2': ['E'] };
  const feed = { lastSuccess: 1_000, lastAttempt: 1_000, unavailable: false };
  const view = (now = 2_000) => matchupStarters(state, teams, 2, now, feed);
  return { state, teams, feed, view };
}

test('head-to-head counts only NFL starters still to play, preserving missing lines, confirmed zero and position rules', () => {
  const { state, view } = matchup();
  state.rules.scoring.positions.WR = { receptions: { value: 2, enabled: true, mode: 'points' } };
  const { sides, delayed, next, live } = view();
  assert.equal(live, true);
  assert.equal(delayed, false);
  assert.equal(next, 300_000);
  assert.equal(sides[0].progress, '2 live · 1 to play');
  assert.equal(sides[1].progress, '1 time TBD');
  const [qb, wr, rb, te, kicker, flex] = sides[0].starters;
  assert.equal(qb.status, 'live');
  assert.equal(qb.opponent, 'B');
  assert.equal(qb.points, 4.04);
  assert.equal(wr.opponent, 'A');
  assert.equal(wr.score?.parts[0].value, 2);
  assert.equal(wr.points, 2);
  assert.equal(rb.status, 'final');
  assert.equal(rb.points, 0);
  assert.equal(te.status, 'scheduled');
  assert.equal(te.opponent, 'X');
  assert.equal(te.points, undefined);
  assert.equal(kicker.status, 'bye');
  assert.equal(kicker.points, 0);
  assert.equal(flex.status, 'out');
  assert.equal(flex.points, 0);
  const [empty, , missing, noGame] = sides[1].starters;
  assert.equal(empty.status, 'empty');
  assert.equal(missing.status, 'final');
  assert.equal(missing.points, undefined);
  assert.equal(noGame.status, 'unscheduled');
});

test('stale live feeds keep the most recent score, with no false live clock or counts', () => {
  const { view, feed, state } = matchup();
  assert.equal(view(121_000).live, true);
  const stale = view(121_001);
  assert.equal(stale.delayed, true);
  assert.equal(stale.live, false);
  assert.equal(stale.sides[0].starters[0].status, 'stale');
  assert.equal(stale.sides[0].starters[0].points, 4.04);
  assert.equal(stale.sides[0].progress, '1 to play · 2 pending');
  feed.unavailable = true;
  assert.equal(view().live, false);
  assert.equal(view().sides[0].starters[2].status, 'final');
  state.fixture = true;
  assert.equal(view().delayed, false);
});

test('kickoff, delays and suspensions stop stale countdowns without predicting a game start', () => {
  const { view, state, feed } = matchup();
  feed.lastSuccess = 300_000;
  assert.equal(view(299_999).sides[0].starters[3].status, 'scheduled');
  const kickoff = view(300_000);
  assert.equal(kickoff.sides[0].starters[3].status, 'waiting');
  assert.equal(kickoff.sides[0].progress, '2 live · 1 pending');
  assert.equal(kickoff.next, Infinity);
  state.games[1].detail = 'Suspended';
  state.games[3].detail = 'Postponed';
  const paused = view();
  assert.equal(paused.live, false);
  assert.equal(paused.waiting, true);
  assert.equal(paused.sides[0].starters[0].status, 'paused');
  assert.equal(paused.sides[0].starters[3].status, 'paused');
});

test('a correction uses the published starter snapshot with current facts and leaves the official result intact', () => {
  const { state, teams, view } = matchup();
  const published = state.matchups[0];
  published.status = 'review';
  published.winnerTeamId = teams[0].id;
  published.lineupsAtSettlement = [{ ...teams[0].lineups['2'] }, { ...teams[1].lineups['2'] }];
  published.scoreAtSettlement = [4.54, 0];
  state.round = 3;
  state.stats[0].stats.passingYards = 50;
  teams[0].lineup = { SFLEX: 'missing' };
  teams[0].lineups['2'] = {};
  teams[1].playerIds = [];
  const result = view();
  assert.equal(result.sides[0].starters[0].player?.id, 'pass');
  assert.equal(result.sides[0].starters[0].points, 2);
  assert.deepEqual(published.scoreAtSettlement, [4.54, 0]);
});
