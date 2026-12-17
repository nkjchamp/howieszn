import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, createFixtureLeague, draftLayout, draftOrderIssue, draftTeamIdAt } from '@howieszn/domain';
import { draftSettings, moveSeat, orderCommand, previewDraft, readDraftSeats } from './draftSeats.ts';
import { pickLabel } from './draftLobby.ts';
import { draftDestination } from './draftPool.ts';

test('native seat numbers follow the saved snake order while ownership stays with each team', () => {
  const state = createFixtureLeague({ managerCount: 4 });
  const { order } = state.draft;
  const originalTeams = state.teams.map(team => team.id);
  const myTeams = () => readDraftSeats(state, 'alex').filter(row => row.mine)
    .map(row => [row.seat, row.team?.id]);
  assert.deepEqual(myTeams(), [[1, 'alex-1'], [5, 'alex-2'], [9, 'alex-3'], [13, 'alex-4']]);
  [order[0], order[15]] = [order[15], order[0]];
  [order[4], order[8]] = [order[8], order[4]];
  assert.deepEqual(myTeams(), [[5, 'alex-3'], [9, 'alex-2'], [13, 'alex-4'], [16, 'alex-1']]);
  const rows = readDraftSeats(state, 'casey');
  assert.equal(rows.length, 16);
  assert.equal(rows[0].mine, true);
  assert.equal(rows[15].mine, false);
  for (const { seat, team } of rows) {
    assert.equal(team?.id, draftTeamIdAt(state, seat - 1));
    assert.equal(team?.id, draftTeamIdAt(state, 32 - seat));
  }
  assert.deepEqual(state.teams.map(team => team.id), originalTeams);
});

const ctx = { actorId: 'alex', now: 2 };

test('shared and pool setup move a manager once, retaining a custom team rotation', () => {
  const league = createFixtureLeague();
  league.rules.benchSpots = 2;
  league.rules.assignmentLock = 'player-kickoff';
  const state = applyCommand(league, { type: 'draft.clock', seconds: 30 }, ctx);
  const initial = draftSettings(state);
  const { order } = initial;
  [order[0], order[12]] = [order[12], order[0]];
  [order[1], order[4]] = [order[4], order[1]];
  const existing = order.slice();
  assert.equal(orderCommand(state, initial), null);
  assert.equal(orderCommand(state, { ...initial, order: order.slice(1) }), null);
  assert.equal(orderCommand(state, { ...initial, order: order.map(() => order[0]) }), null);
  for (const mode of ['manager', 'pool'] as const) {
    const settings = { ...initial, mode, style: 'linear' as const };
    const preview = previewDraft(state, settings);
    const moved = moveSeat(preview, 0, 2);
    assert.equal(draftOrderIssue(moved, state.teams, state.managers), null);
    const command = orderCommand(state, { ...settings, order: moved })!;
    assert.equal(command.seconds, 30);
    const saved = applyCommand(state, command, ctx);
    assert.equal(saved.rules.assignmentLock, mode === 'pool' ? 'round-start' : 'player-kickoff');
    assert.equal(saved.draft.clock?.seconds, 30);
    assert.deepEqual(readDraftSeats(saved, 'alex').map(row => row.label), ['Sam', 'Casey', 'Alex', 'Jordan']);
    assert.deepEqual(readDraftSeats(saved, 'alex').filter(row => row.mine).map(row => row.seat), [3]);
    assert.deepEqual(moveSeat(saved, 2, 0), existing);
    assert.deepEqual(state.draft.order, existing);
    const live = applyCommand(saved, { type: 'draft.start' }, ctx);
    assert.equal(orderCommand(live, initial), null);
    const { rounds, width, starterRounds } = draftLayout(live);
    assert.deepEqual([rounds, width, starterRounds], [32, 4, 24]);
    assert.equal(draftTeamIdAt(live, 2), 'alex-4');
    assert.equal(draftTeamIdAt(live, 6), 'alex-2');
    assert.equal(pickLabel({ index: 6 }, width), '2.03');
    assert.equal(pickLabel({ index: 96 }, width), '25.01');
    assert.equal(draftDestination(live, state.teams[0], 24), mode === 'pool' ? 'Alex’s pool' : 'Alex · Team 01');
    assert.equal(draftDestination(live, state.teams[0], 25), mode === 'pool' ? 'Alex’s pool · Bench' : 'Alex’s shared bench');
  }
});

test('draft order previews and accepted pick labels match across manager counts and styles', () => {
  for (const managerCount of [2, 4, 8, 16] as const) {
    const state = createFixtureLeague({ managerCount });
    for (const mode of ['manager', 'pool', 'team'] as const) {
      for (const style of ['snake', 'linear'] as const) {
        const settings = { ...draftSettings(state), mode, style };
        const width = mode === 'team' ? 16 : managerCount;
        const preview = previewDraft(state, settings);
        const moved = moveSeat(preview, 0, width - 1);
        assert.equal(moveSeat(preview, 0, -1), state.draft.order);
        assert.equal(moveSeat(preview, width - 1, width), state.draft.order);
        const saved = applyCommand(state, orderCommand(state, { ...settings, order: moved })!, ctx);
        const rows = readDraftSeats(saved, 'alex');
        assert.equal(rows.length, width);
        assert.equal(rows.at(-1)?.mine, true);
        let live = applyCommand(saved, { type: 'draft.start' }, ctx);
        const firstInSecondRound = style === 'linear' ? rows[0] : rows.at(-1);
        for (let i = 0; i <= width; i++) live = applyCommand(live, { type: 'draft.autopick' }, ctx);
        const pick = live.draft.picks.at(-1)!;
        assert.equal(pickLabel(pick, draftLayout(live).width), '2.01');
        assert.equal(live.teams.find(t => t.id === pick.teamId)?.managerId, firstInSecondRound?.team?.managerId);
      }
    }
  }
});
