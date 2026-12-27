import assert from 'node:assert/strict';
import test from 'node:test';
import { nflAlive, scoreTeam, type LeagueState } from '@howieszn/domain';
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
