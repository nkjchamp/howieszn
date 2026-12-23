import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCommand, computeMatchup, createFixtureLeague, createNflLeague, getPublicView, playoffBracket, type Command,
  type LeagueState, type NflField,
} from '@howieszn/domain';
import { leagueActivity } from '../src/leagueActivityModel.ts';
import { advancement, margin, scoreChanges, topStarter } from '../src/scoreChangesModel.ts';
import { matchupStarters } from '../src/matchupStartersModel.ts';

function rehearsal() {
  const { players } = createFixtureLeague();
  const field: NflField = {
    season: 2026, asOf: 1, projected: true, source: 'Local test field',
    teams: [...new Set(players.map(p => p.nflTeam))].map((code, index) => ({
      code, name: code, conference: index < 7 ? 'AFC' : 'NFC', seed: index % 7 + 1,
    })),
    players: players.map(p => ({ ...p, fixture: false })),
  };
  let state = createNflLeague({ id: 'practice', name: 'Our season', managerNames: ['A', 'B', 'C', 'D'], now: 1, field, rehearsal: true });
  state.rules.draftDestination = 'pool';
  state.rules.benchAllocation = 'team';
  state.rules.benchSpots = 2;
  return {
    get state() { return state; },
    send(command: Command) {
      state = applyCommand(state, command, { actorId: state.managers[0].id, now: 100 + state.revision });
      return state;
    },
  };
}

test('activity shows the same public picks for each viewer without queues, internal syncs or unknown events', () => {
  const league = rehearsal();
  const teamId = league.state.draft.order[0];
  const playerId = league.state.players[0].id;
  league.send({ type: 'draft.queue', teamId, playerIds: [playerId] });
  const [owner, guest] = league.state.managers.map(manager => getPublicView(league.state, manager.id));
  assert.notDeepEqual(owner.draft.queues, guest.draft.queues);
  assert.deepEqual(leagueActivity(owner), []);
  assert.deepEqual(leagueActivity(guest), []);
  league.send({ type: 'draft.start' });
  league.send({ type: 'draft.pick', expectedPickIndex: 0, teamId, playerId });
  league.send({ type: 'rehearsal.draft', through: 'round' });
  league.send({ type: 'rehearsal.draft', through: 'end' });
  const { state } = league;
  for (const type of ['draft.queue', 'nfl.sync', 'private.test']) {
    state.audit.push({ id: type, at: 999, actorId: 'system', revision: 300, summary: 'hidden', type });
  }
  const items = leagueActivity(getPublicView(state, state.managers[0].id));
  assert.deepEqual(items, leagueActivity(getPublicView(state, state.managers[1].id)));
  assert.doesNotMatch(JSON.stringify(items), /private queue|hidden/i);
  const picks = items.filter(item => item.title.startsWith('Pick '));
  assert.equal(picks.length, 128);
  assert.match(picks[0].title, /^Pick 32\.04/);
  assert.match(picks[0].detail!, /Pool.*Autopick/);
  assert.match(picks.at(-1)!.title, /^Pick 1\.01 · Josh Allen/);
  assert.equal(picks.at(-1)!.at, 102);
  assert.equal(picks.at(-4)!.at, 103);
  assert.equal(picks.at(-5)!.at, 104);
  assert.ok(items.some(item => item.detail === 'A · Commissioner'));
});

test('an undo separates the old pick from its replacement and a reset starts a fresh feed', () => {
  const league = rehearsal();
  const teamId = league.state.draft.order[0];
  const [first, second] = league.state.players;
  league.send({ type: 'draft.start' });
  league.send({ type: 'draft.pick', expectedPickIndex: 0, teamId, playerId: first.id });
  league.send({ type: 'draft.pause' });
  league.send({ type: 'draft.undo', expectedPickIndex: 0, expectedPlayerId: first.id, reason: 'Misclick' });
  league.send({ type: 'draft.resume' });
  league.send({ type: 'draft.pick', expectedPickIndex: 0, teamId, playerId: second.id });
  const items = leagueActivity(league.state);
  assert.match(items[0].title, /Ja’Marr Chase/);
  assert.equal(items[0].at, 105);
  assert.ok(items.some(item => item.title.includes('undone') && item.title.includes('Misclick')));
  assert.equal(items.filter(item => item.title.startsWith('Pick 1.01')).length, 1);
  const reset = leagueActivity(league.send({ type: 'draft.reset' }));
  assert.equal(reset.length, 1);
  assert.match(reset[0].title, /reset the draft/);
});

test('a simulation publishes all eight results with deep links and only published points during review', () => {
  const league = rehearsal();
  league.send({ type: 'draft.start' });
  league.send({ type: 'rehearsal.draft', through: 'end' });
  const { id: teamId, lineup } = league.state.teams[0];
  league.send({ type: 'lineup.set', teamId, lineup });
  assert.match(leagueActivity(league.state)[0].title, /Lineup updated/);
  league.send({ type: 'rehearsal.ready', ready: true });
  assert.equal(leagueActivity(league.state)[0].kind, 'Lineups');
  league.send({ type: 'rehearsal.play', stage: 'halftime' });
  league.send({ type: 'rehearsal.play', stage: 'final' });
  assert.ok(!leagueActivity(league.state).some(item => item.game));
  const state = league.send({ type: 'rehearsal.settle' });
  const published = leagueActivity(state).filter(item => item.game);
  assert.equal(published.length, 8);
  assert.deepEqual(published[0].game, { round: 1, number: 8 });
  const last = state.matchups[7];
  last.status = 'review';
  last.correction = {
    status: 'pending', reason: 'Internal review', detectedAt: 200, previousWinnerTeamId: last.winnerTeamId,
    previousScores: last.scoreAtSettlement!, proposedWinnerTeamId: last.teamIds.find(id => id !== last.winnerTeamId)!,
    proposedScores: [700, 710], windowClosesAt: null, nextRoundStarted: true, requiresLineupReview: false,
  };
  const current = leagueActivity(state)[0];
  assert.equal(current.title, published[0].title);
  assert.match(current.detail!, /Under review/);
  assert.doesNotMatch(JSON.stringify(current), /Internal review|700|710/);
});

function frame(state: LeagueState) { return { state, rounds: playoffBracket(state) }; }

test('score observations use real starter deltas and exclude repeated, older, reset and unrelated snapshots', () => {
  const league = rehearsal();
  league.send({ type: 'draft.start' });
  const before = frame(league.send({ type: 'rehearsal.draft', through: 'end' }));
  const half = frame(league.send({ type: 'rehearsal.play', stage: 'halftime' }));
  const final = frame(league.send({ type: 'rehearsal.play', stage: 'final' }));
  const first = scoreChanges(before, half, 10);
  assert.equal(first.length, 8);
  assert.ok(first.every(item => !item.player && !item.leadChange && item.title.includes('First scores')));
  const updates = scoreChanges(half, final, 20);
  assert.ok(updates.some(item => item.player?.includes('+')));
  assert.ok(updates.every(item => item.at === 20 && item.round === 1));
  assert.deepEqual(scoreChanges(final, half, 30), []);
  assert.deepEqual(scoreChanges(final, final, 30), []);
  assert.deepEqual(scoreChanges(half, frame({ ...final.state, id: 'other' }), 30), []);
  assert.deepEqual(scoreChanges(half, frame({ ...final.state, draft: { ...final.state.draft, resetRevision: 5 } }), 30), []);
  const settled = frame(league.send({ type: 'rehearsal.settle' }));
  assert.deepEqual(scoreChanges(final, settled, 40), []);
});

test('lead changes, score ties and survival decisions use league rounding and never declare a provisional winner', () => {
  const state = createFixtureLeague();
  const a = frame(state);
  const b = frame({ ...state, revision: 1 });
  const c = frame({ ...state, revision: 2 });
  a.rounds[0][0].scores = [0.1 + 0.2, 0.29];
  b.rounds[0][0].scores = [0.29, 0.3];
  c.rounds[0][0].scores = [0.3, 0.1 + 0.2];
  assert.equal(scoreChanges(a, b, 1)[0].leadChange, true);
  assert.equal(scoreChanges(b, c, 2)[0].label, 'Game tied');
  assert.equal(margin([0.3, 0.29], ['A', 'B']), 'A leads by 0.01');
  const teams = state.teams.slice(0, 2);
  const result = computeMatchup(state, state.matchups[0].id);
  assert.match(advancement([2, 1], teams, 3, result), /Winner advances to the Super Bowl/);
  assert.match(advancement([2, 2], teams, 4, { ...result, status: 'tied' }), /Commissioner decision needed/);
  assert.match(advancement([2, 2], teams, 4, { ...result, status: 'ready', winnerTeamId: teams[1].id }),
    /Tiebreak.*Jordan.*wins the championship if confirmed/);
  assert.equal(topStarter(matchupStarters(state, teams, 1, 1).sides.flatMap(side => side.starters)), undefined);
});
