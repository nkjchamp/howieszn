import assert from 'node:assert/strict';
import test from 'node:test';
import { nflAlive, scoreTeam, type LeagueState } from '@howieszn/domain';
import { championshipRun, inheritedStarters } from '../src/playoffImpactModel.ts';
import {
  autoLineups, changeLineup, fillPlan, finishRound, nextRound, openPlayoffs, playHalf, transfers,
} from '../src/playoffRunModel.ts';

const roundGames = (s: LeagueState) => s.matchups.filter(m => m.round === s.round);

test('Winter Classic controls Lee’s teams only, locks all slots at kickoff and auto-fills the other managers', () => {
  const league = openPlayoffs();
  assert.equal(league.phase, 'active');
  assert.equal(league.rehearsal, true);
  assert.equal(league.liveWeek, undefined);
  assert.equal(league.teams.length, 16);
  assert.equal(league.draft.picks.length, 128);
  const [lee, other] = league.teams;
  assert.equal(lee.name, 'Lee · Team 01');
  assert.throws(() => changeLineup(league, other.id, {}), { code: 'FORBIDDEN' });
  assert.throws(() => changeLineup(league, lee.id, other.lineup), { code: 'FOREIGN_PLAYER' });
  for (const t of league.teams.filter(t => t.managerId !== lee.managerId)) assert.equal(fillPlan(league, t), null);
  const plan = fillPlan(league, lee);
  assert.ok(plan);
  const all = autoLineups(league, 'mine');
  for (const t of all.teams) assert.equal(fillPlan(all, t), null);
  assert.deepEqual(all.teams[1], other);
  const edited = changeLineup(league, lee.id, plan.lineup);
  const half = playHalf(edited);
  assert.ok(roundGames(half).every(m => m.status === 'provisional' && !m.capturedPlayerIds.length));
  assert.throws(() => changeLineup(half, lee.id, {}), { code: 'PLAYER_LOCKED' });
  assert.deepEqual(half.teams[0].lineup, plan.lineup);
});

test('a full defeated roster transfers, available players can start and earlier rounds keep their original scores', () => {
  let state = finishRound(playHalf(openPlayoffs()));
  const first = roundGames(state)[0];
  const [lee, other] = state.teams;
  assert.equal(first.winnerTeamId, lee.id);
  const moved = transfers(state, first);
  assert.equal(moved.length, 8);
  assert.deepEqual(new Set(moved.map(t => t.player.id)), new Set(first.rostersAtSettlement![1]));
  assert.ok(moved.some(t => t.available));
  assert.ok(moved.some(t => !t.available));
  assert.deepEqual(other.playerIds, []);
  assert.equal(lee.playerIds.length, 16);
  const alive = nflAlive(state, 1);
  for (const t of moved) assert.equal(t.available, alive.has(t.player.nflTeam));
  state = nextRound(state);
  const plan = fillPlan(state, state.teams[0]);
  assert.ok(plan);
  assert.ok(plan.changes.some(c => moved.some(t => t.available && t.player.id === c.after?.id)));
  state = changeLineup(state, lee.id, plan.lineup);
  state = finishRound(playHalf(state));
  assert.deepEqual(state.matchups[0], first);
  assert.deepEqual(first.teamIds.map(id => scoreTeam(state, id, 1).total), first.scoreAtSettlement);
  assert.deepEqual(transfers(state, state.matchups[0]), moved);
});

test('all four rounds can finish after Lee is out and a restart creates an independent season', () => {
  const fresh = openPlayoffs();
  let state = fresh;
  for (const count of [8, 4, 2, 1]) {
    if (count < 8) state = nextRound(state);
    state = finishRound(playHalf(state));
    assert.equal(roundGames(state).length, count);
    assert.ok(roundGames(state).every(m => m.status === 'settled' && m.capturedPlayerIds.length === 64 / count));
    const owners = state.teams.flatMap(t => t.playerIds);
    assert.equal(owners.length, 128);
    assert.equal(new Set(owners).size, owners.length);
  }
  assert.equal(state.phase, 'archived');
  const champ = state.teams.find(t => !t.eliminatedRound)!;
  assert.equal(champ.id, roundGames(state)[0].winnerTeamId);
  assert.equal(champ.playerIds.length, 128);
  assert.ok(transfers(state, roundGames(state)[0]).every(t => !t.available));
  assert.deepEqual(openPlayoffs(), fresh);
});

test('an exact tie uses the rehearsal commissioner fallback and records why', () => {
  const state = openPlayoffs();
  const match = roundGames(state)[0];
  for (const id of match.teamIds) {
    const t = state.teams.find(t => t.id === id)!;
    t.lineup = t.lineups['1'] = {};
  }
  const result = roundGames(finishRound(playHalf(state)))[0];
  assert.ok(result.manualResolution);
  assert.equal(result.winnerTeamId, state.draft.order.find(id => match.teamIds.includes(id)));
  assert.match(result.settlementReason!, /Earlier draft pick/);
  assert.equal(result.capturedPlayerIds.length, 8);
});

function championSeason() {
  let state = openPlayoffs();
  for (let round = 1; round <= 4; round++) {
    if (round > 1) state = nextRound(state);
    assert.equal(championshipRun(state), null);
    state = finishRound(playHalf(autoLineups(state, 'mine')));
  }
  return state;
}

test('the title run counts only starters inherited before each game and survives a reload', () => {
  const state = championSeason();
  const path = championshipRun(state)!;
  assert.deepEqual(path.games.map(g => g.match.round), [1, 2, 3, 4]);
  assert.deepEqual(path.games.map(g => g.impact?.total), [0, 41.8, 45.7, 58.5]);
  assert.equal(path.total, 146);
  assert.equal(path.games[3].scored, 66.5);
  assert.equal(path.games[3].against, 65.06);
  const starters = path.games[3].impact!.rows;
  assert.equal(starters.length, 5);
  assert.deepEqual(new Set(starters.map(row => row.round)), new Set([1, 2, 3]));
  for (const row of starters) {
    assert.equal(row.from.id, path.games[row.round - 1].opponent.id);
    assert.ok(path.games[row.round - 1].match.capturedPlayerIds.includes(row.player.id));
    assert.equal(path.games[3].match.lineupsAtSettlement![1][row.slot], row.player.id);
  }
  const reloaded: LeagueState = JSON.parse(JSON.stringify(state));
  reloaded.matchups.reverse();
  for (const team of reloaded.teams) {
    team.lineup = {};
    team.lineups = {};
    team.playerIds = [];
  }
  const again = championshipRun(reloaded)!;
  assert.equal(again.total, path.total);
  assert.deepEqual(again.games.map(g => g.impact?.rows.map(r => r.player.id)),
    path.games.map(g => g.impact?.rows.map(r => r.player.id)));
});

test('corrections and old saves never misattribute points to the published champion', () => {
  const state = championSeason();
  const { champion, games } = championshipRun(state)!;
  const { match } = games[3];
  match.status = 'review';
  assert.equal(championshipRun(state)?.total, null);
  assert.ok(inheritedStarters(state, match, champion)?.rows.every(r => r.points == null));
  match.status = 'settled';
  match.scoreAtSettlement![1] += 10;
  assert.equal(inheritedStarters(state, match, champion)?.total, null);
  assert.equal(championshipRun(state)?.games[3].scored, 76.5);
  match.lineupsAtSettlement = null;
  assert.equal(inheritedStarters(state, match, champion), null);
  assert.equal(championshipRun(state)?.total, null);
  state.matchups.splice(0, 8);
  assert.equal(championshipRun(state), null);
});
