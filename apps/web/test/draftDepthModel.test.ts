import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCommand, createFixtureLeague, createNflLeague, getCurrentDraftTeam, SLOTS,
  type LeagueState, type NflField,
} from '@howieszn/domain';
import { draftDepth } from '../src/draftDepthModel.ts';

const actor = { actorId: 'alex', now: 1 };
function start(state: LeagueState) {
  return applyCommand(state, { type: 'draft.start' }, actor);
}
function nflLeague() {
  const { players } = createFixtureLeague();
  const clubs = Array.from(new Set(players.map(p => p.nflTeam)));
  const field: NflField = {
    season: 2026, asOf: 0, projected: true, source: 'sample',
    teams: clubs.map((code, i) => ({ code, name: code, conference: i < 7 ? 'AFC' : 'NFC', seed: i % 7 + 1 })),
    players: players.map(player => ({ ...player, fixture: false })),
  };
  return createNflLeague({ field, managerNames: ['Ana', 'Ben', 'Jo', 'Lou'], id: 'nfl', name: 'League', now: 0 });
}

test('position supply excludes drafted players and separates byes from Wild Card opponents', () => {
  const state = nflLeague();
  const depth = draftDepth(state, 'alex', 'alex-1')!;
  const def = depth.rows.find(row => row.position === 'DEF')!;
  assert.deepEqual(def, { position: 'DEF', left: 14, games: 12, fit: 'DEF/K' });
  const bye = state.players.find(p => p.position === 'DEF' && state.byeTeams?.[1].includes(p.nflTeam))!;
  const picked = applyCommand(start(state), {
    type: 'draft.pick', playerId: bye.id, teamId: 'alex-1', expectedPickIndex: 0,
  }, actor);
  const first = draftDepth(picked, 'alex', 'alex-1')!;
  assert.equal(first.openStarters, 5);
  assert.deepEqual(first.rows.find(r => r.position === 'DEF'), { position: 'DEF', left: 13, games: 12, fit: undefined });
  assert.equal(first.rows.find(r => r.position === 'K')?.fit, undefined);
  const other = draftDepth(picked, 'alex', 'alex-2')!;
  assert.equal(other.rows.find(r => r.position === 'K')?.fit, 'DEF/K');
  assert.equal(other.openStarters, 6);
  assert.equal(draftDepth(picked, 'alex', 'jordan-1')?.team.id, 'alex-1');
  assert.equal(draftDepth(picked, 'unclaimed', 'alex-1'), null);
});

test('scarce tight ends are reserved even if a FLEX opening remains', () => {
  const state = nflLeague();
  let count = 0;
  state.players = state.players.filter(p => p.position !== 'TE' || ++count <= 16);
  const player = state.players.find(p => p.position === 'TE')!;
  const picked = applyCommand(start(state), {
    type: 'draft.pick', playerId: player.id, teamId: 'alex-1', expectedPickIndex: 0,
  }, actor);
  const team = draftDepth(picked, 'alex', 'alex-1')!;
  assert.equal(team.rows.find(r => r.position === 'TE')?.fit, 'Reserved');
  assert.deepEqual(team.openings.find(o => o.slot === 'FLEX'), { slot: 'FLEX', count: 1 });
  assert.equal(draftDepth(picked, 'alex', 'alex-2')?.rows.find(r => r.position === 'TE')?.fit, 'TE');
});

test('a pooled manager sees openings across their teams without counting flex slots twice', () => {
  const state = createFixtureLeague({ managerCount: 4 });
  state.rules.draftDestination = 'pool';
  state.rules.benchSpots = 2;
  const depth = draftDepth(state, 'alex', 'alex-1')!;
  assert.deepEqual(depth.openings, SLOTS.map(slot => ({ slot, count: 4 })));
  assert.equal(depth.openStarters, 24);
  assert.equal(depth.reservesLeft, 8);
  const receivers = state.players.filter(p => p.position === 'WR');
  // The first four fill the required WR slots. The fifth fills one FLEX.
  state.draft.picks = receivers.slice(0, 5).map((p, index) => ({
    index, teamId: 'alex-' + (index % 4 + 1), playerId: p.id, source: 'manager', round: index + 1,
  }));
  const picks = draftDepth(state, 'alex', 'alex-2')!;
  assert.equal(picks.openStarters, 19);
  assert.equal(picks.rows.find(r => r.position === 'WR')?.fit, 'FLEX');
  assert.equal(picks.openings.find(o => o.slot === 'FLEX')?.count, 3);
  assert.equal(picks.openings.find(o => o.slot === 'SFLEX')?.count, 4);
  assert.equal(picks.reservesLeft, 8);
});

test('reserve counts follow the actual destination in team, shared and pooled drafts', () => {
  for (const mode of ['team', 'shared', 'pool']) {
    let state = createFixtureLeague({ managerCount: 4 });
    state.rules.benchSpots = 2;
    if (mode === 'shared') state.rules.benchAllocation = 'manager';
    if (mode === 'pool') state.rules.draftDestination = 'pool';
    state = start(state);
    for (let i = 0; i < 96; i++) state = applyCommand(state, { type: 'draft.autopick' }, actor);
    const target = getCurrentDraftTeam(state)!;
    const own = draftDepth(state, target.managerId, target.id)!;
    assert.equal(own.benchRound, true);
    assert.equal(own.openStarters, 0);
    assert.equal(own.capacity, mode === 'team' ? 2 : 8);
    assert.ok(own.rows.every(r => r.left === 0 || r.fit === 'Bench'));
    state = applyCommand(state, { type: 'draft.autopick' }, actor);
    assert.equal(draftDepth(state, target.managerId, target.id)?.reservesLeft, own.capacity - 1);
    const sibling = own.teams.find(t => t.id !== target.id)!;
    assert.equal(draftDepth(state, target.managerId, sibling.id)?.reservesLeft, mode === 'team' ? 2 : 7);
  }
});

test('Week 16 counts the full scheduled pool with no postseason byes', () => {
  const state = nflLeague();
  state.liveWeek = 16;
  state.games = state.nfl!.teams.map(({ code }, index) => ({
    id: 'week16-' + index, startsAt: 10, status: 'scheduled', winner: null, round: 1, sourceRevision: 1,
    nflTeams: [code, 'outside-' + index],
  }));
  const depth = draftDepth(state, 'alex', 'alex-1')!;
  assert.equal(depth.rows.find(row => row.position === 'DEF')?.games, 14);
  assert.ok(depth.rows.every(row => row.left === row.games));
});
