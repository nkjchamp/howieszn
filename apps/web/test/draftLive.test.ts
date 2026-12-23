import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, createFixtureLeague, getCurrentDraftTeam, type LeagueState } from '@howieszn/domain';
import { latestPick, movePriority, queuePreview, rankedAdditions } from '../src/draftLiveModel.ts';
import { buildPickSchedule, personalTurn } from '../src/pickScheduleModel.ts';

const context = { actorId: 'alex', now: 1000 };

function draft(pool = true, linear = false) {
  const league = createFixtureLeague({ now: 0, managerCount: 4 });
  league.rules.draftDestination = pool ? 'pool' : 'team';
  league.rules.draftStyle = linear ? 'linear' : 'snake';
  league.rules.benchSpots = 2;
  return applyCommand(league, { type: 'draft.start' }, context);
}

function advance(state: LeagueState, picks: number) {
  for (let i = 0; i < picks; i++) state = applyCommand(state, { type: 'draft.autopick' }, context);
  return state;
}

function cue({ draft, teams, managers, rules }: LeagueState, managerId: string, paused = false, resolving = false) {
  const schedule = buildPickSchedule({ draft, teams, managers, rules, order: draft.order }, managerId, draft.picks)!;
  return personalTurn(schedule, paused, resolving);
}

test('the room shows an upcoming double turn, changing to the exact current picks on the way back', () => {
  let state = draft();
  const last = state.managers[3].id;
  assert.deepEqual(cue(state, last), { heading: null, detail: '1.04 · 3 picks away' });
  state = advance(state, 2);
  assert.deepEqual(cue(state, last), { heading: 'You’re next', detail: '1.04 + 2.01' });
  assert.equal(cue(state, last, true)?.heading, null);
  state = advance(state, 1);
  assert.deepEqual(cue(state, last), { heading: 'Back-to-back', detail: '1.04 + 2.01' });
  assert.deepEqual(cue(state, last, true), { heading: null, detail: '1.04 · Paused' });
  assert.deepEqual(cue(state, last, false, true), { heading: null, detail: '1.04 · Resolving' });
  state = advance(state, 1);
  assert.deepEqual(cue(state, last), { heading: null, detail: '2.01 · Your turn' });
  assert.deepEqual(cue(state, state.managers[2].id), { heading: 'You’re next', detail: '2.02 · #6 overall' });
  assert.equal(cue(advance(state, 128 - 4), last), null);
});

test('a linear manager draft has no snake turn and custom team seats can be adjacent', () => {
  const state = advance(draft(true, true), 3);
  assert.deepEqual(cue(state, state.managers[3].id), { heading: null, detail: '1.04 · Your turn' });
  const teams = draft(false);
  [teams.draft.order[1], teams.draft.order[4]] = [teams.draft.order[4], teams.draft.order[1]];
  assert.deepEqual(cue(teams, 'alex'), { heading: 'Back-to-back', detail: '1.01 + 1.02' });
});

test('latest pick follows accepted picks and original manager across back-to-backs, passes and a rollback', () => {
  let state = draft();
  assert.equal(latestPick(state), null);
  const first = state.players[0];
  state = applyCommand(state, { type: 'draft.pick', teamId: getCurrentDraftTeam(state)!.id,
    expectedPickIndex: 0, playerId: first.id }, context);
  assert.deepEqual(latestPick(state), { label: '1.01', manager: 'Alex', player: first.name, automatic: false });
  state = advance(state, 4);
  assert.equal(latestPick(state)?.label, '2.01');
  assert.equal(latestPick(state)?.manager, state.managers[3].name);
  assert.equal(latestPick(state)?.automatic, true);
  state.draft.picks.at(-1)!.playerId = null;
  assert.equal(latestPick(state)?.player, 'Passed');
  state.draft.picks.pop();
  assert.equal(latestPick(state)?.label, '1.04');
});

test('promoting a lower priority player keeps all other ranks stable and leaves saved queues untouched', () => {
  const queue = Object.freeze(['a', 'b', 'c', 'd']);
  assert.deepEqual(movePriority(queue, 3, 'first'), ['d', 'a', 'b', 'c']);
  assert.deepEqual(movePriority(queue, 1, 'down'), ['a', 'c', 'b', 'd']);
  assert.deepEqual(movePriority(queue, 2, 'up'), ['a', 'c', 'b', 'd']);
  assert.equal(movePriority(queue, 0, 'up'), null);
  assert.equal(movePriority(queue, 3, 'down'), null);
  assert.equal(movePriority(queue, 4, 'first'), null);
});

test('autopick preview follows the manager queue across team rotation and excludes private or unrelated queues', () => {
  const state = advance(draft(), 7);
  const queue = state.draft.order[0];
  assert.notEqual(getCurrentDraftTeam(state)?.id, queue);
  state.draft.queues[queue] = [state.players.at(-1)!.id, state.players.at(-2)!.id];
  const first = queuePreview(state, 'alex', queue)?.first;
  assert.ok(first);
  assert.equal(queuePreview(state, state.managers[1].id, queue), null);
  assert.equal(queuePreview(state, 'alex', state.draft.order[1]), null);
  assert.equal(advance(state, 1).draft.picks.at(-1)!.playerId, first);
});

test('an unavailable starting slot skips a player without removing them from a team queue', () => {
  const state = draft(false);
  const team = getCurrentDraftTeam(state)!;
  const [starter, reserve] = state.players.filter(p => p.position === 'QB');
  const fallback = state.players.find(p => p.position === 'RB')!;
  team.playerIds.push(starter.id);
  state.draft.queues[team.id] = [reserve.id, fallback.id];
  const preview = queuePreview(state, 'alex', team.id)!;
  assert.equal(preview.skipped.get(reserve.id), 'No open slot');
  assert.equal(preview.first, fallback.id);
  const next = advance(state, 1);
  assert.equal(next.draft.picks.at(-1)?.playerId, preview.first);
  assert.deepEqual(next.draft.queues[team.id], [reserve.id]);
  state.draft.queues[team.id] = [reserve.id];
  assert.equal(queuePreview(state, 'alex', team.id)?.first, null);
});

test('adding from My ranks appends just the available favorites in priority order', () => {
  const { players } = draft();
  const [a, b, c, d] = players.map(player => player.id);
  const queue = Object.freeze([a]);
  const ranks = Object.freeze([c, a, 'missing', d, c, b]);
  const taken = new Set([d]);
  const next = [...queue, ...rankedAdditions(ranks, players, taken, queue)];
  assert.deepEqual(next, [a, c, b]);
  assert.deepEqual(rankedAdditions(ranks, players, taken, next), []);
});
