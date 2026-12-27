import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, computeMatchup, createFixtureLeague, nflAlive, scorePlayer, type LeagueState } from '@howieszn/domain';
import { draftReport, managerResults, roundReport, savedLineups } from '../src/managerRecapModel.ts';
import { inheritedStarters } from '../src/playoffImpactModel.ts';

const clock = { now: 5, actorId: 'alex' };

function draft(mode: 'pool' | 'team' | 'shared' = 'team') {
  let state = createFixtureLeague({ now: 0 });
  state.rules.benchSpots = 2;
  if (mode === 'pool') state.rules.draftDestination = 'pool';
  if (mode === 'shared') {
    state.rules.benchAllocation = 'manager';
  }
  for (const type of ['draft.start', 'fixture.draftRemaining'] as const) state = applyCommand(state, { type }, clock);
  return state;
}

function settle(state: LeagueState) {
  state = applyCommand(state, { type: 'fixture.playRound' }, clock);
  for (const game of state.matchups.filter(m => m.round === state.round)) {
    state = applyCommand(state, {
      type: 'matchup.settle', matchupId: game.id, reason: 'Verified',
      winnerTeamId: computeMatchup(state, game.id).winnerTeamId ?? game.teamIds[0],
    }, clock);
  }
  return state;
}

test('draft recap uses the latest split and original manager picks with league-specific FPPG', () => {
  const state = draft('pool');
  const { teams, latest } = managerResults(state, 'alex');
  assert.equal(latest, 0);
  const report = () => draftReport(state, 'alex', teams);
  const initial = report();
  assert.equal(initial.players, 32);
  assert.equal(initial.first.label, '1.01');
  assert.equal(initial.leader, undefined);
  const [first, second] = initial.picks;
  first.player.regularSeason = { games: 1, stats: { receivingTouchdowns: 1 } };
  second.player.regularSeason = { games: 1, stats: { receivingTouchdowns: 2 } };
  state.rules.scoring.base.receivingTouchdowns.value = 10;
  state.draft.picks[0].source = 'manager';
  const leader = report().leader;
  assert.equal(leader?.player.id, second.player.id);
  assert.equal(leader?.rate, 20);
  assert.equal(report().manual, 1);
  assert.equal(report().auto, 31);
  const rosters = Object.fromEntries(teams.map(team => [team.id, state.draft.assignments![team.id]]));
  [rosters[teams[0].id], rosters[teams[1].id]] = [rosters[teams[1].id], rosters[teams[0].id]];
  const changed = applyCommand(state, { type: 'draft.assign', rosters }, clock);
  const after = draftReport(changed, 'alex', teams);
  assert.deepEqual(after.picks.map(p => p.player.id), initial.picks.map(p => p.player.id));
  for (const pick of after.picks) assert.ok(rosters[pick.teamId!].includes(pick.player.id));
});

test('a shared bench stays separate from draft seats and inherits the defeated starters only', () => {
  let state = draft('shared');
  const [team] = state.teams;
  const before = draftReport(state, team.managerId, managerResults(state, team.managerId).teams);
  assert.equal(before.picks.filter(row => !row.teamId).length, 8);
  state = settle(state);
  for (const manager of state.managers) {
    const results = managerResults(state, manager.id);
    for (const game of roundReport(state, results, 1)) {
      assert.equal(game.inherited.length, game.won ? 6 : 0);
      assert.ok(game.inherited.every(row => manager.benchPlayerIds.includes(row.player.id)));
    }
  }
  assert.deepEqual(draftReport(state, team.managerId, managerResults(state, team.managerId).teams), before);
});

test('the win recap follows the published score, separates inactive NFL teams and preserves previous rounds', () => {
  let state = settle(draft());
  const game = state.matchups[0];
  game.status = 'review';
  const winner = state.teams.find(t => t.id === game.winnerTeamId)!;
  const loser = state.teams.find(t => game.teamIds.includes(t.id) && t.id !== winner.id)!;
  const results = managerResults(state, winner.managerId);
  const [win] = roundReport(state, results, 1);
  assert.equal(win.match.status, 'review');
  assert.equal(win.inherited.length, 8);
  const active = nflAlive(state, 1);
  assert.equal(win.inPlay, win.inherited.filter(row => active.has(row.player.nflTeam)).length);
  assert.equal(win.scores?.split(' – ')[0], game.scoreAtSettlement![game.teamIds.indexOf(winner.id)].toFixed(2));
  assert.equal(savedLineups(state, results.teams, clock.now).length, 0);
  const lost = roundReport(state, managerResults(state, loser.managerId), 1).find(row => row.match.id === game.id)!;
  assert.equal(lost.won, false);
  assert.equal(lost.inherited.length, 0);
  game.status = 'settled';
  state = applyCommand(state, { type: 'round.advance' }, clock);
  const advanced = managerResults(state, winner.managerId);
  assert.ok(savedLineups(state, advanced.teams, clock.now).some(row => row.team.id === winner.id));
  const later = settle(state);
  const semifinal = managerResults(later, winner.managerId);
  assert.deepEqual(semifinal.rounds, [0, 1, 2]);
  assert.deepEqual(roundReport(later, semifinal, 1)[0].inherited, win.inherited);
});

test('a shared-bench player can contribute on another team and keeps the source of the transfer', () => {
  let state = applyCommand(settle(draft('shared')), { type: 'round.advance' }, clock);
  const first = state.matchups.find(m => m.winnerTeamId === 'alex-1')!;
  const player = state.players.find(p => p.position === 'RB' && first.capturedPlayerIds.includes(p.id) &&
    nflAlive(state, 1).has(p.nflTeam))!;
  const team = state.teams.find(t => t.id === 'alex-3')!;
  const lineup = { ...team.lineup, RB: player.id };
  state = applyCommand(state, { type: 'lineup.set', teamId: team.id, lineup }, clock);
  const match = () => state.matchups.find(m => m.round === 2 && m.teamIds.includes(team.id))!;
  assert.equal(inheritedStarters(state, match(), team), null);
  state = settle(state);
  const report = inheritedStarters(state, match(), team)!;
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].player.id, player.id);
  assert.equal(report.rows[0].from.id, first.teamIds.find(id => id !== first.winnerTeamId));
  assert.equal(report.total, scorePlayer(state, player.id, 2).total);
  assert.ok(report.total! > 0);
  state.rules.benchAllocation = 'team';
  assert.deepEqual(inheritedStarters(state, match(), team)?.rows, []);
});

test('the recap only offers valid swaps, and drops its lineup actions as soon as a rehearsal starts', () => {
  const state = draft();
  const results = managerResults(state, 'alex');
  const team = results.teams[0];
  const flex = team.lineup.FLEX!;
  const starter = state.players.find(p => p.id === flex)!;
  const reserve = state.players.find(p => p.id === team.playerIds[6])!;
  reserve.position = 'WR';
  reserve.nflTeam = 'CIN';
  starter.nflTeam = 'BUF';
  const first = () => savedLineups(state, results.teams, clock.now)[0];
  assert.ok(first().gaps.some(gap => gap.slot === 'FLEX' && gap.reason === 'Bye'));
  assert.ok(first().plan);
  state.rehearsal = true;
  assert.equal(first(), undefined);
  state.games = [];
  reserve.inactive = true;
  assert.ok(!Object.values(first().plan?.lineup ?? {}).includes(reserve.id));
});

test('a head-to-head between my own teams counts one win and one transfer', () => {
  const state = settle(draft());
  const game = state.matchups[0];
  const winner = state.teams.find(t => t.id === game.winnerTeamId)!;
  const loser = state.teams.find(t => game.teamIds.includes(t.id) && t.id !== winner.id)!;
  loser.managerId = winner.managerId;
  const ownGames = roundReport(state, managerResults(state, winner.managerId), 1);
  const rows = ownGames.filter(row => row.match.id === game.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mine.id, winner.id);
  assert.equal(rows[0].opponent.id, loser.id);
  assert.equal(rows[0].inherited.length, 8);
});

test('a champion can revisit every result and the original draft without next-round actions', () => {
  let state = draft();
  for (let r = 1; r <= 4; r++) state = applyCommand(settle(state), { type: 'round.advance' }, clock);
  const champion = state.teams.find(t => t.id === state.matchups.at(-1)!.winnerTeamId)!;
  const history = managerResults(state, champion.managerId);
  assert.deepEqual(history.rounds, [0, 1, 2, 3, 4]);
  assert.equal(history.summary, 'League champion');
  assert.equal(roundReport(state, history, 4)[0].nextRound, null);
  assert.equal(draftReport(state, champion.managerId, history.teams).players, 32);
  assert.deepEqual(savedLineups(state, history.teams, clock.now), []);
});
