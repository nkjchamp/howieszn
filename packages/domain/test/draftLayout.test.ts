import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCommand, createFixtureLeague, draftLayout, draftPickCount, draftPool, draftSeat,
  draftTeamIdAt, getCurrentDraftTeam, isBenchRound, type Command, type DraftStyle,
  type LeagueRules, type LeagueState, type ManagerCount,
} from '../src/index.ts';

function act(state: LeagueState, command: Command, actorId = 'alex') {
  return applyCommand(state, command, { actorId, now: 1 });
}

function lobby(managerCount: ManagerCount, mode: 'team' | 'manager' | 'pool', draftStyle?: DraftStyle, benchSpots = 2) {
  const state = createFixtureLeague({ managerCount, now: 0 });
  const rules: LeagueRules = {
    ...state.rules, benchSpots, ...(draftStyle && { draftStyle }),
    ...(mode === 'pool' && { draftDestination: 'pool' }),
    ...(mode === 'manager' && { benchAllocation: 'manager' }),
  };
  // Adjacent seats for the same manager, with both managers and team numbers
  // reversed, expose implementations that simply slice the first N seats.
  const draftOrder = state.managers.slice().reverse().flatMap(m =>
    state.teams.filter(t => t.managerId === m.id).map(t => t.id).reverse());
  return act(state, { type: 'league.configure', name: state.name, managerCount, draftOrder, rules, seconds: 0 });
}

for (const mode of ['team', 'manager', 'pool'] as const) {
  for (const style of ['snake', 'linear'] as const) {
    test(mode + ' · ' + style + ' follows custom order, round boundaries and bench ownership for every manager count', () => {
      for (const count of [2, 4, 8, 16] as const) {
        const setup = lobby(count, mode, style);
        const width = mode === 'team' ? 16 : count;
        const rounds = 128 / width;
        const order = setup.draft.order;
        const managers = setup.managers.slice().reverse();
        const rotation = managers.map(m => setup.teams.filter(t => t.managerId === m.id).slice().reverse());
        const layout = draftLayout(setup);
        assert.equal(layout.width, width);
        assert.equal(layout.rounds, rounds);
        assert.equal(layout.starterRounds, 96 / width);
        assert.equal(draftPickCount(setup), 128);
        assert.equal(layout.style, style);
        assert.equal(layout.managerRounds, mode !== 'team');
        assert.equal(draftSeat(setup, 'unknown'), 0);
        assert.equal(draftTeamIdAt(setup, -1), null);
        assert.equal(draftTeamIdAt(setup, 128), null);
        const active = act(setup, { type: 'draft.start' });
        assert.deepEqual(draftLayout(active), layout);
        const final = act(active, { type: 'fixture.draftRemaining' });
        assert.equal(final.draft.roundSize, width);
        assert.equal(final.phase, 'active');
        assert.equal(new Set(final.draft.picks.map(p => p.playerId)).size, 128);
        for (let r = 0; r < rounds; r++) {
          const seats = mode === 'team' ? order : rotation.map(teams => teams[r % teams.length].id);
          if (r === 0) assert.deepEqual(layout.order, seats);
          const ids = style === 'snake' && r % 2 ? seats.slice().reverse() : seats;
          const picks = final.draft.picks.filter(p => p.round === r + 1);
          assert.deepEqual(picks.map(p => p.teamId), ids);
          for (const pick of picks) {
            assert.equal(draftSeat(final, pick.teamId), seats.indexOf(pick.teamId) + 1);
            assert.equal(draftTeamIdAt(setup, pick.index), pick.teamId);
          }
        }
        for (const team of final.teams) {
          assert.equal(Object.keys(team.lineup).length, 6);
          assert.equal(team.playerIds.length, mode === 'manager' ? 6 : 8);
        }
        for (const m of managers) {
          assert.equal(final.managers.find(entry => entry.id === m.id)!.benchPlayerIds.length, mode === 'manager' ? 32 / count : 0);
          if (mode === 'pool') assert.equal(draftPool(final, m.id).length, rounds);
        }
      }
    });
  }
}

test('snake default, invalid or missing style, commissioner-only changes and post-start lock', () => {
  const state = lobby(4, 'manager');
  assert.equal(draftLayout(state).style, 'snake');
  const update = (draftStyle: DraftStyle) => ({ type: 'rules.update' as const, rules: { ...state.rules, draftStyle } });
  for (const invalid of ['fixed', '', false, 3, null]) {
    assert.throws(() => act(state, update(invalid as DraftStyle)), { code: 'INVALID_RULE' });
  }
  assert.throws(() => act(state, update('linear'), 'jordan'), { code: 'FORBIDDEN' });
  const linear = act(state, update('linear'));
  assert.equal(act(linear, { type: 'rules.update', rules: state.rules }).rules.draftStyle, 'linear');
  const started = act(linear, { type: 'draft.start' });
  assert.throws(() => act(started, update('snake')), { code: 'RULES_LOCKED' });
  assert.throws(() => act(act(started, { type: 'draft.pause' }), update('snake')), { code: 'RULES_LOCKED' });
});

test('four managers advance to 2.01 after four picks and 25.01 starts the bench, even after undo', () => {
  for (const style of ['snake', 'linear'] as const) {
    let draft = act(lobby(4, 'manager', style), { type: 'draft.start' });
    while (draft.draft.picks.length < 4) draft = act(draft, { type: 'draft.autopick' });
    const expected = style === 'snake' ? 'alex-3' : 'casey-3';
    assert.equal(getCurrentDraftTeam(draft)?.id, expected);
    while (draft.draft.picks.length < 96) {
      assert.equal(isBenchRound(draft), false);
      draft = act(draft, { type: 'draft.autopick' });
    }
    assert.equal(draft.draft.picks[4].round, 2);
    assert.equal(draft.draft.picks[95].round, 24);
    assert.equal(isBenchRound(draft), true);
    draft = act(draft, { type: 'draft.autopick' });
    const reserve = draft.draft.picks[96];
    assert.equal(reserve.round, 25);
    assert.deepEqual(draft.managers[3].benchPlayerIds, [reserve.playerId]);
    draft = act(act(draft, { type: 'draft.pause' }), { type: 'draft.undo',
      expectedPickIndex: 96, expectedPlayerId: reserve.playerId, reason: 'Pick correction' });
    assert.deepEqual(draft.managers[3].benchPlayerIds, []);
    assert.equal(getCurrentDraftTeam(draft)?.id, reserve.teamId);
    assert.equal(isBenchRound(draft), true);
  }
});

test('pre-upgrade shared and pool drafts keep all sixteen seats through pause, resume and completion', () => {
  for (const mode of ['manager', 'pool'] as const) {
    let legacy = act(lobby(4, mode), { type: 'draft.start' });
    delete legacy.draft.roundSize;
    legacy = act(legacy, { type: 'draft.pause' });
    assert.equal(draftLayout(legacy).width, 16);
    legacy = act(legacy, { type: 'draft.resume' });
    for (let i = 0; i < 5; i++) legacy = act(legacy, { type: 'draft.autopick' });
    assert.equal(getCurrentDraftTeam(legacy)?.id, legacy.draft.order[5]);
    const done = act(legacy, { type: 'fixture.draftRemaining' });
    assert.equal(draftLayout(done).rounds, 8);
    assert.equal(done.draft.picks[16].round, 2);
    assert.equal(done.draft.picks[16].teamId, done.draft.order[15]);
    assert.equal(done.draft.picks[127].round, 8);
  }
});
