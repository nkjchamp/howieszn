import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCommand, createFixtureLeague, computeMatchup,
  type LeagueState, type Player, type Position, type Team,
} from '@howieszn/domain';
import { homeGames } from '../src/homeGames.ts';

const commissioner = { actorId: 'alex', now: 1_000 };

function league() {
  const state = createFixtureLeague({ now: 0 });
  state.phase = 'active';
  state.draft.status = 'complete';
  state.games = [
    { ...state.games[0], nflTeams: ['A', 'B'], startsAt: 2_000 },
    { ...state.games[1], nflTeams: ['C', 'D'], startsAt: 3_000 },
  ];
  state.roundFirstKickoffAt = { '1': 2_000 };
  state.byeTeams = { '1': ['BYE'] };
  state.players = [];
  function player(id: string, position: Position, nflTeam: string): Player {
    const entry = { id, position, nflTeam, fixture: false, name: id, rank: state.players.length + 1 };
    state.players.push(entry);
    return entry;
  }
  function roster(team: Team, lineup: Team['lineup'], ...bench: string[]) {
    team.lineup = { ...lineup };
    team.lineups['1'] = { ...lineup };
    team.playerIds = [...Object.values(lineup), ...bench];
  }
  const mine = state.teams.filter(team => team.managerId === 'alex');
  return { state, player, roster, mine };
}

test('show my matchups in team order and send me to the most urgent eligible swap, including a flex move', () => {
  const { state, mine, roster, player } = league();
  const [first, second, third] = mine;
  roster(first, { WR: player('idle', 'WR', 'BYE').id }, player('backup', 'WR', 'C').id);
  roster(second, { SFLEX: player('flex', 'WR', 'A').id }, player('reserve', 'QB', 'D').id);
  roster(third, { TE: player('last', 'TE', 'B').id });
  state.players.at(-1)!.inactive = true;
  const before = structuredClone(state);
  const start = homeGames(state, 'alex', 1_000);
  assert.deepEqual(start.matchups.map(m => m.teams[0]), mine);
  assert.deepEqual(start.available.map(c => [c.team.id, c.swapDeadline]), [[second.id, 2_000], [first.id, 3_000]]);
  assert.ok(start.lineups.get(first.id)?.issues.includes('WR bye'));
  assert.equal(start.lineups.get(third.id)?.inactive, 1);
  assert.equal(start.next, 2_000);
  const locked = homeGames(state, 'alex', start.next);
  assert.equal(locked.lineups.get(second.id)?.locked, 1);
  assert.equal(locked.lineups.get(third.id)?.inactive, 0);
  assert.deepEqual(locked.available.map(c => c.team.id), [first.id]);
  assert.equal(locked.next, 3_000);
  assert.deepEqual(homeGames(state, 'alex', 3_000).available, []);
  assert.deepEqual(state, before);
});

test('shared bench moves respect both assignment policies and the earlier first kickoff', () => {
  const { state, player } = league();
  state.rules.benchAllocation = 'manager';
  state.managers[0].benchPlayerIds = [player('shared', 'QB', 'D').id];
  state.roundFirstKickoffAt!['1'] = 1_200;
  const shared = homeGames(state, 'alex', 1_000);
  assert.equal(shared.available.length, 4);
  assert.equal(shared.available[0].swapDeadline, 1_200);
  assert.equal(shared.next, 1_200);
  assert.equal(homeGames(state, 'jordan', 1_000).available.length, 0);
  assert.equal(homeGames(state, 'alex', 1_200).available.length, 0);
  state.rules.assignmentLock = 'player-kickoff';
  assert.equal(homeGames(state, 'alex', 1_200).available[0].swapDeadline, 3_000);
  state.games[1].status = 'live';
  assert.equal(homeGames(state, 'alex', 1_200).available.length, 0);
});

test('a projected bye is labeled and an unknown game time never invents a lock', () => {
  const { state, player, roster, mine } = league();
  state.games = [];
  state.roundFirstKickoffAt = undefined;
  state.nfl = {
    season: 2026, projected: true, source: 'sample', asOf: 0,
    teams: ['A', 'BYE'].map((code, i) => ({ code, name: code, conference: 'NFC', seed: i + 1 })),
  };
  roster(mine[0], { TE: player('idle', 'TE', 'BYE').id, SFLEX: player('missed', 'QB', 'OUT').id },
    player('reserve', 'TE', 'A').id);
  const data = homeGames(state, 'alex', 1_000);
  assert.ok(data.available[0].issues.includes('TE projected bye'));
  assert.ok(data.available[0].issues.includes('SFLEX out'));
  assert.equal(data.available[0].swapDeadline, Infinity);
  assert.equal(data.next, Infinity);
});

test('pool review appears only before the first kickoff and before my confirmation', () => {
  const { state } = league();
  state.rules.draftDestination = 'pool';
  state.draft.assignments = {};
  assert.equal(homeGames(state, 'alex', 1_000).poolDeadline, 2_000);
  assert.equal(homeGames(state, 'alex', 2_000).pool, false);
  state.draft.arrangedBy = ['alex'];
  assert.equal(homeGames(state, 'alex', 1_000).pool, false);
  assert.equal(homeGames(state, 'jordan', 1_000).pool, true);
});

test('a head-to-head between my teams appears once with both rosters', () => {
  const { state, mine } = league();
  const [a, b] = mine;
  const first = state.matchups.find(m => m.teamIds.includes(a.id))!;
  const second = state.matchups.find(m => m.teamIds.includes(b.id))!;
  const opponent = first.teamIds.find(id => id !== a.id)!;
  second.teamIds[second.teamIds.indexOf(b.id)] = opponent;
  first.teamIds = [b.id, a.id];
  const data = homeGames(state, 'alex', 1_000);
  assert.equal(data.matchups.length, 3);
  assert.deepEqual(data.matchups[0].teams, [a, b]);
  assert.equal(data.lineups.size, 4);
});

function settle(state: LeagueState) {
  for (const game of state.matchups.filter(m => m.round === state.round)) {
    state = applyCommand(state, {
      type: 'matchup.settle', matchupId: game.id, reason: 'Reviewed final score',
      winnerTeamId: computeMatchup(state, game.id).winnerTeamId ?? game.teamIds[0],
    }, commissioner);
  }
  return state;
}

test('published and reviewed scores remain visible after transfers and throughout the archive', () => {
  let state = createFixtureLeague({ now: 0 });
  for (const type of ['draft.start', 'fixture.draftRemaining'] as const) state = applyCommand(state, { type }, commissioner);
  for (let round = 1; round <= 4; round++) {
    const open = homeGames(state, 'alex', commissioner.now);
    assert.equal(open.matchups.flatMap(m => m.teams).length, 4);
    assert.ok(open.matchups.every(({ game }) => game.round < round || game.scores === null));
    state = applyCommand(state, { type: 'fixture.playRound' }, commissioner);
    assert.equal(homeGames(state, 'alex', commissioner.now).waiting.length, 16 >> round);
    state = settle(state);
    const result = homeGames(state, 'alex', commissioner.now);
    assert.equal(result.posted, true);
    assert.equal(result.lineups.size, 0);
    assert.ok(result.matchups.every(({ game }) => game.scores && game.winnerId));
    state = applyCommand(state, { type: 'round.advance' }, commissioner);
  }
  const archived = homeGames(state, 'alex', commissioner.now);
  assert.equal(archived.champion?.id, state.matchups.at(-1)?.winnerTeamId);
  assert.equal(archived.lineups.size, 0);
  const first = state.matchups[0];
  first.status = 'review';
  first.scoreAtSettlement = [7.75, 9];
  state.stats = [];
  const review = homeGames(state, 'alex', commissioner.now);
  assert.equal(review.posted, false);
  const loser = first.teamIds.find(id => id !== first.winnerTeamId)!;
  const manager = state.teams.find(t => t.id === loser)!.managerId;
  const published = homeGames(state, manager, commissioner.now).matchups.find(m => m.game.matchup?.id === first.id);
  assert.deepEqual(published?.game.scores, [7.75, 9]);
  assert.equal(published?.game.winnerId, first.winnerTeamId);
});
