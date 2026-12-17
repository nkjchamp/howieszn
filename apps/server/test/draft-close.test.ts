import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  applyCommand, createFixtureLeague, createNflLeague, draftCutoff, scoreTeam,
  type Command, type Game, type LeagueState, type NflField,
} from '@howieszn/domain';
import { createDraftClock } from '../src/draft-clock.ts';
import { LeagueStore } from '../src/store.ts';
import { validateCommandRequest } from '../src/validation.ts';

const kickoff = Date.UTC(2027, 0, 16, 21);
const game: Game = {
  id: 'game-1', nflTeams: ['BAL', 'KC'], round: 1, status: 'scheduled',
  winner: null, startsAt: kickoff, sourceRevision: 1,
};
function league() {
  const { players } = createFixtureLeague();
  const codes = [...new Set(players.map(player => player.nflTeam))];
  const field: NflField = {
    season: 2026, source: 'Test', projected: false, asOf: kickoff - 1000,
    teams: codes.map((code, i) => ({ code, name: code, conference: i < 7 ? 'AFC' : 'NFC', seed: i % 7 + 1 })),
    players: players.map(p => ({ ...p, fixture: false })),
  };
  return createNflLeague({ id: 'playoffs', name: 'Playoffs', field, now: kickoff - 1000, managerNames: ['Lee', 'Noor'] });
}
function act(state: LeagueState, command: Command, now = kickoff - 100, actorId = 'alex') {
  return applyCommand(state, command, { now, actorId });
}
const close = { type: 'draft.close' } as const;

test('kickoff closure is internal, skips fixture drafts and lobbies and rejects all late draft changes under the write lock', () => {
  assert.throws(() => validateCommandRequest({ commandId: 'forced', expectedRevision: 0, command: close }), { code: 'INVALID_REQUEST' });
  const lobby = act(league(), { type: 'nfl.sync', games: [game], stats: [] });
  const fixture = act(createFixtureLeague(), { type: 'draft.start' });
  for (const state of [lobby, fixture]) {
    assert.equal(draftCutoff(state), null);
    assert.throws(() => act(state, close, kickoff), { code: 'DRAFT_NOT_DUE' });
  }
  assert.throws(() => act(lobby, { type: 'draft.start' }, kickoff), { code: 'DRAFT_CLOSED' });
  const running = act(lobby, { type: 'draft.start' });
  const paused = act(running, { type: 'draft.pause' });
  for (const state of [running, paused]) {
    assert.equal(draftCutoff(state), kickoff);
    assert.throws(() => act(state, close, kickoff - 1), { code: 'DRAFT_NOT_DUE' });
    assert.throws(() => act(state, close, kickoff, 'jordan'), { code: 'FORBIDDEN' });
    const late: Command[] = [
      { type: 'draft.pick', teamId: 'alex-1', playerId: 'player-2', expectedPickIndex: 0 },
      { type: 'draft.queue', teamId: 'alex-1', playerIds: ['player-3'] },
      { type: 'draft.undo', expectedPickIndex: 0, expectedPlayerId: 'player-2', reason: 'Mistap' },
      { type: 'draft.autopick' }, { type: 'draft.expire' }, { type: 'draft.clock', seconds: 0 },
      { type: 'draft.pause' }, { type: 'draft.resume' },
    ];
    for (const command of late) assert.throws(() => act(state, command, kickoff), { code: 'DRAFT_CLOSED' });
  }
});

for (const scenario of ['paused', 'untimed', 'restart with expired pick', 'late live feed', 'shared pools', 'shared bench', 'zero reserves']) {
  test('first kickoff fills the remaining snake draft once with private queues and rankings — ' + scenario, async () => {
    let time = kickoff - 40;
    let state = league();
    if (scenario === 'shared pools') {
      state = act(state, { type: 'rules.update', rules: { ...state.rules, draftDestination: 'pool' } });
    } else if (scenario === 'shared bench') {
      state = act(state, { type: 'rules.update', rules: { ...state.rules, benchAllocation: 'manager' } });
    } else if (scenario === 'zero reserves') {
      state = act(state, { type: 'rules.update', rules: { ...state.rules, benchSpots: 0 } });
    }
    if (scenario !== 'late live feed') state = act(state, { type: 'nfl.sync', games: [game], stats: [] });
    if (scenario === 'untimed') state = act(state, { type: 'draft.clock', seconds: 0 });
    state = act(state, { type: 'draft.start' });
    state = act(state, { type: 'draft.pick', teamId: 'alex-1', playerId: 'player-1', expectedPickIndex: 0 });
    state = act(state, { type: 'draft.queue', teamId: 'jordan-1', playerIds: ['player-3'] }, time, 'jordan');
    if (scenario === 'paused' || scenario === 'late live feed') state = act(state, { type: 'draft.pause' }, time);
    const now = () => time;
    const root = new LeagueStore(':memory:', { now });
    const store = root.createLeague(state);
    const notifications: number[] = [];
    const clock = createDraftClock(store, now, revision => notifications.push(revision));
    try {
      if (scenario === 'restart with expired pick') time = kickoff + 120_000;
      clock.schedule(state);
      time = Math.max(time, kickoff);
      if (scenario === 'late live feed') {
        assert.equal(draftCutoff(state), null);
        const synced = store.command({
          commandId: 'live', expectedRevision: state.revision,
          command: {
            type: 'nfl.sync', games: [{ ...game, status: 'live' }],
            stats: [{ gameId: game.id, playerId: 'player-3', stats: { passingYards: 250 }, sourceRevision: 1, winBonusEligible: true }],
          },
        });
        state = synced.envelope.state;
        clock.schedule(state);
      }
      for (let i = 0; i < 200 && !notifications.length; i++) await delay(10);
      assert.deepEqual(notifications, [state.revision + 1]);
      const final = store.load();
      assert.equal(final.phase, 'active');
      assert.equal(final.draft.status, 'complete');
      assert.equal(final.draft.clock, undefined);
      const reserves = scenario === 'zero reserves' ? 0 : 2;
      const allPicks = new Set(final.draft.picks.map(p => p.playerId));
      assert.equal(allPicks.size, 16 * (6 + reserves));
      assert.equal(final.draft.picks.length, allPicks.size);
      const shared = scenario === 'shared bench';
      for (const manager of final.managers) assert.equal(manager.benchPlayerIds.length, shared ? 8 * reserves : 0);
      for (const team of final.teams) {
        assert.equal(team.playerIds.length, shared ? 6 : 6 + reserves);
        assert.equal(Object.keys(team.lineup).length, 6);
        assert.ok(Object.values(team.lineup).every(player => team.playerIds.includes(player)));
      }
      assert.deepEqual(new Set([
        ...final.teams.flatMap(team => team.playerIds),
        ...final.managers.flatMap(manager => manager.benchPlayerIds),
      ]), allPicks);
      assert.deepEqual(final.draft.picks.slice(0, 3).map(p => p.playerId), ['player-1', 'player-3', 'player-2']);
      assert.equal(final.draft.picks[0].source, 'manager');
      assert.ok(final.draft.picks.slice(1).every(p => p.source === 'autopick' && p.playerId));
      if (shared || scenario === 'shared pools') {
        assert.deepEqual(final.draft.picks.slice(0, 6).map(p => [p.round, p.teamId]), [
          [1, 'alex-1'], [1, 'jordan-1'], [2, 'jordan-2'], [2, 'alex-2'], [3, 'alex-3'], [3, 'jordan-3'],
        ]);
        assert.equal(final.draft.picks.at(-1)?.round, 64);
      } else {
        assert.deepEqual(final.draft.picks.slice(16, 32).map(p => p.teamId), final.draft.order.toReversed());
      }
      assert.equal(final.audit.at(-1)?.actorId, 'system');
      if (scenario === 'shared pools') {
        for (const team of final.teams) {
          assert.deepEqual(new Set(team.playerIds), new Set(final.draft.assignments?.[team.id]));
        }
      }
      assert.deepEqual(store.events(state.revision).events.map(e => e.type), ['draft.close']);
      assert.throws(() => act(final, close, time), { code: 'DRAFT_NOT_DUE' });
      if (scenario === 'late live feed') assert.equal(scoreTeam(final, 'jordan-1').total, 10);
    } finally { await clock.close(); root.close(); }
  });
}
