import test from 'node:test';
import assert from 'node:assert/strict';
import { createFixtureLeague } from '@howieszn/domain';
import { draftStartIssue, everyoneReady } from '../src/draftStart.ts';

test('readiness requires all current managers, regardless of connection order', () => {
  const state = createFixtureLeague({ managerCount: 4 });
  const ids = state.managers.map(m => m.id);
  assert.ok(everyoneReady(state, [...ids].reverse()));
  for (const incomplete of [undefined, [], ids.slice(1), [...ids.slice(1), 'unrelated'], [...ids, 'extra'], [...ids.slice(1), ids[1]]]) {
    assert.equal(everyoneReady(state, incomplete), false);
  }
  state.phase = 'draft';
  assert.equal(everyoneReady(state, ids), false);
});

test('unanimous readiness makes a future meeting optional, while setup issues still need review', () => {
  const state = createFixtureLeague({ now: 0 });
  state.rules.draftAt = 60_000;
  assert.equal(draftStartIssue(state, false, 1), null);
  assert.match(draftStartIssue(state, true, 1)!, /setup changes/);
  state.rules.benchSpots = 100;
  assert.match(draftStartIssue(state, false, 1)!, /bench size/);
});

test('the first Week 16 kickoff closes the draft even when neither club is in the projected field', () => {
  const state = createFixtureLeague({ now: 0 });
  state.liveWeek = 16;
  state.fixture = false;
  state.nfl = { projected: true, asOf: 0, season: 2026, source: 'test',
    teams: [{ code: 'BUF', name: 'Buffalo', conference: 'AFC', seed: 1 }] };
  state.games = [{ id: 'opener', round: 1, nflTeams: ['DAL', 'WSH'], startsAt: 1_000, status: 'scheduled', winner: null, sourceRevision: 1 }];
  state.roundFirstKickoffAt = { 1: 1_000 };
  assert.equal(draftStartIssue(state, false, 999), null);
  assert.match(draftStartIssue(state, false, 1_000)!, /Week 16 game has started/);
  state.games[0].status = 'live';
  assert.match(draftStartIssue(state, false, 999)!, /Week 16 game has started/);
});
