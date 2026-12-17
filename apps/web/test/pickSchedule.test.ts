import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, createFixtureLeague, draftTeamIdAt } from '@howieszn/domain';
import { swapSeats, type Seating } from '../src/draftOrderModel.ts';
import { buildPickSchedule, homePicks } from '../src/pickScheduleModel.ts';

test('every schedule agrees with all 96 engine turns after a custom order at every league size', () => {
  for (const managerCount of [2, 4, 8, 16] as const) {
    const state = createFixtureLeague({ managerCount, now: 0 });
    const { teams, managers, draft } = state;
    const originalIds = teams.map(team => team.id);
    draft.order = swapSeats(swapSeats(swapSeats(draft.order, 1, 16), 2, 5), 4, 13);
    const order = draft.order.slice();
    const overall = new Set<number>();
    for (const manager of managers) {
      const schedule = buildPickSchedule({ teams, managers, order }, manager.id)!;
      assert.equal(schedule.total, 96 / managerCount);
      assert.equal(schedule.next, null);
      assert.equal(schedule.rounds.length, 6);
      let prior = 0;
      for (const { round, turns } of schedule.rounds) {
        assert.equal(turns.length, 16 / managerCount);
        for (const turn of turns) {
          assert.ok(turn.overall > prior);
          assert.equal(turn.consecutive, prior > 0 && turn.overall === prior + 1);
          assert.equal(turn.current, false);
          assert.equal(turn.team.managerId, manager.id);
          assert.equal(turn.team.id, draftTeamIdAt(state, turn.overall - 1));
          assert.equal(turn.team.id, order[turn.seat - 1]);
          assert.equal(turn.overall, (round - 1) * 16 + turn.position);
          overall.add(turn.overall);
          prior = turn.overall;
        }
      }
    }
    assert.equal(overall.size, 96);
    assert.deepEqual(teams.map(team => team.id), originalIds);
    assert.deepEqual(order, draft.order);
  }
});

test('flags back-to-backs in a round and at the turn, preserving the correct numbered team', () => {
  const { teams, managers, draft } = createFixtureLeague({ managerCount: 4, now: 0 });
  const order = swapSeats(swapSeats(draft.order, 1, 16), 5, 15);
  const schedule = buildPickSchedule({ teams, managers, order }, 'alex')!;
  // One adjacent pair per round plus the three turns at seat 16.
  assert.equal(schedule.backToBacks, 9);
  const turns = schedule.rounds.flatMap(round => round.turns).slice(2, 6);
  assert.deepEqual(turns.map(t => [t.label, t.overall, t.teamLabel, t.consecutive]), [
    ['1.15', 15, 'Team 02', false],
    ['1.16', 16, 'Team 01', true],
    ['2.01', 17, 'Team 01', true],
    ['2.02', 18, 'Team 02', true],
  ]);
  teams[0].name = 'Your team 01';
  assert.equal(buildPickSchedule({ teams, managers, order }, 'alex')!.rounds[0].turns[3].teamLabel, 'Team 01');
});

test('live schedules advance with accepted picks, passes and back-to-backs through the last turn', () => {
  const fixture = createFixtureLeague({ managerCount: 16, now: 0 });
  const { teams, managers, players, draft } = fixture;
  draft.order = swapSeats(draft.order, 1, 16);
  const context = { actorId: managers[0].id, now: 1 };
  const running = applyCommand(fixture, { type: 'draft.start' }, context);
  const { picks } = applyCommand(running, { type: 'fixture.draftRemaining' }, context).draft;
  const seating: Seating = { teams, managers, order: draft.order };
  const after = (count: number) => buildPickSchedule(seating, 'alex', picks.slice(0, count), players)!;
  assert.deepEqual(after(0).next, { overall: 16, away: 15 });
  assert.deepEqual(after(14).next, { overall: 16, away: 1 });
  assert.deepEqual(after(15).next, { overall: 16, away: 0 });
  assert.equal(after(15).rounds[0].turns[0].current, true);
  assert.equal(after(15).rounds[0].turns[0].result, null);
  assert.deepEqual(after(16).next, { overall: 17, away: 0 });
  assert.equal(after(16).rounds[1].turns[0].current, true);
  assert.equal(after(16).rounds[0].turns[0].result, players.find(p => p.id === picks[15].playerId)!.name);
  assert.deepEqual(after(17).next, { overall: 48, away: 30 });
  assert.equal(after(80).next?.overall, 81);
  assert.equal(after(81).next, null);
  assert.equal(after(96).next, null);
  assert.ok(after(96).rounds.every(r => r.turns.every(t => !t.current && t.result)));
  const passed = picks.with(15, { ...picks[15], playerId: null });
  const noNames = buildPickSchedule(seating, 'alex', passed)!;
  assert.equal(noNames.rounds[0].turns[0].result, 'Passed');
  assert.equal(noNames.rounds[1].turns[0].result, 'Picked');
});

test('a missing manager or invalid order produces no guessed pick schedule', () => {
  const { managers, teams, draft: { order } } = createFixtureLeague({ now: 0 });
  assert.equal(buildPickSchedule({ managers, teams, order }, 'absent'), null);
  assert.equal(buildPickSchedule({ managers, teams, order: order.with(1, order[0]) }, 'alex'), null);
});

test('Home and My picks carry the custom snake order through all bench rounds', () => {
  const state = createFixtureLeague({ managerCount: 16, now: 0 });
  state.rules.benchSpots = 2;
  const { draft, teams, managers, players } = state;
  draft.order = swapSeats(draft.order, 1, 3);
  const context = { actorId: managers[0].id, now: 1 };
  const running = applyCommand(state, { type: 'draft.start' }, context);
  const { picks } = applyCommand(running, { type: 'fixture.draftRemaining' }, context).draft;
  const seating = { order: draft.order, managers, teams, benchSpots: state.rules.benchSpots };
  const before = buildPickSchedule(seating, 'alex', picks.slice(0, 96), players)!;
  assert.equal(before.total, 8);
  assert.equal(before.rounds[5].bench, false);
  assert.equal(before.rounds[6].bench, true);
  assert.deepEqual(before.next, { overall: 99, away: 2 });
  draft.picks = picks.slice(0, 96);
  assert.equal(homePicks(state, 'alex').next, '7.03');
  draft.picks = picks.slice(0, 99);
  assert.equal(homePicks(state, 'alex').next, '8.14');
  draft.picks = picks;
  assert.equal(homePicks(state, 'alex').next, undefined);
  const done = buildPickSchedule(seating, 'alex', picks, players)!;
  assert.equal(done.rounds[7].turns[0].result, players.find(p => p.id === picks[125].playerId)!.name);
});

test('home tracks each manager and team through a custom snake order and clears finished teams', () => {
  for (const managerCount of [2, 4, 8, 16] as const) {
    const state = createFixtureLeague({ managerCount, now: 0 });
    const { draft, teams, managers } = state;
    draft.order = swapSeats(swapSeats(draft.order, 1, 16), 5, 15);
    for (let cursor = 0; cursor <= 96; cursor++) {
      const upcoming = new Map<string, string>();
      for (let i = cursor; i < 96; i++) {
        const team = draftTeamIdAt(state, i)!;
        if (!upcoming.has(team)) upcoming.set(team, (1 + Math.floor(i / 16)) + '.' + String(i % 16 + 1).padStart(2, '0'));
      }
      for (const manager of managers) {
        const mine = new Set(teams.filter(t => t.managerId === manager.id).map(t => t.id));
        const expected = [...upcoming].filter(([id]) => mine.has(id));
        const picks = homePicks(state, manager.id);
        assert.deepEqual([...picks.byTeam], expected);
        assert.equal(picks.next, expected[0]?.[1]);
      }
      if (cursor < 96) draft.picks.push({ index: cursor, round: 1 + Math.floor(cursor / 16),
        teamId: draftTeamIdAt(state, cursor)!, playerId: null, source: 'fixture' });
    }
  }
});

test('shared and pooled schedules follow one seat per manager through the bench rounds', () => {
  for (const managerCount of [2, 4, 8, 16] as const) {
    for (const draftStyle of ['snake', 'linear'] as const) {
      for (const format of [{ benchAllocation: 'manager' }, { draftDestination: 'pool' }] as const) {
        const state = createFixtureLeague({ managerCount, now: 0 });
        const { teams, managers, draft } = state;
        draft.order = swapSeats(swapSeats(draft.order, 1, 16), 2, 5);
        state.rules = { ...state.rules, ...format, benchSpots: 2, draftStyle };
        const all = new Set<number>();
        for (const manager of managers) {
          const schedule = buildPickSchedule({ teams, managers, order: draft.order, rules: state.rules }, manager.id)!;
          assert.equal(schedule.width, managerCount);
          assert.equal(schedule.total, 128 / managerCount);
          assert.equal(schedule.rounds.length, schedule.total);
          const seat = schedule.rounds[0].turns[0].position;
          for (const { round, turns, bench } of schedule.rounds) {
            assert.equal(turns.length, 1);
            const [turn] = turns;
            assert.equal(turn.seat, seat);
            assert.equal(turn.team.id, draftTeamIdAt(state, turn.overall - 1));
            assert.equal(turn.team.managerId, manager.id);
            assert.equal(bench, turn.overall > 96);
            const position = draftStyle === 'snake' && round % 2 === 0 ? managerCount + 1 - seat : seat;
            assert.equal(turn.label, round + '.' + String(position).padStart(2, '0'));
            assert.equal(turn.overall, (round - 1) * managerCount + position);
            all.add(turn.overall);
          }
        }
        assert.equal(all.size, 128);
      }
    }
  }
});

test('home follows the round transition and old drafts retain their original schedule', () => {
  const state = createFixtureLeague({ managerCount: 4, now: 0 });
  state.rules.draftDestination = 'pool';
  const { teams, managers, draft } = state;
  draft.picks = draft.order.slice(0, 4).map((teamId, index) => ({ index, round: 1, playerId: null, source: 'fixture', teamId }));
  draft.status = 'running';
  assert.equal(homePicks(state, 'alex').next, '1.05');
  draft.roundSize = 4;
  assert.equal(homePicks(state, 'alex').next, '2.04');
  const schedule = buildPickSchedule({ teams, managers, order: draft.order, draft, rules: state.rules }, 'alex', draft.picks)!;
  assert.equal(schedule.rounds[0].turns[0].result, 'Passed');
  assert.deepEqual(schedule.next, { overall: 8, away: 3 });
  state.rules.draftStyle = 'linear';
  assert.equal(homePicks(state, 'alex').next, '2.01');
});
