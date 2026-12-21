import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, bracketOrderIssue, createFixtureLeague, defaultBracketOrder, playoffBracket, upgradeLobbyBracket, type LeagueState } from '../src/index.ts';

const counts = [2, 4, 8, 16] as const;
const actor = { actorId: 'alex', now: 1 };

test('Wild Card maximizes distinct opponents and separates teams of the same manager', () => {
  for (const managerCount of counts) {
    const { teams, managers, matchups } = createFixtureLeague({ managerCount });
    const owner = new Map(teams.map(t => [t.id, t.managerId]));
    assert.equal(matchups.length, 8);
    assert.deepEqual(matchups.flatMap(m => m.teamIds).sort(), [...owner.keys()].sort());
    const pairs = matchups.map(m => m.teamIds.map(id => owner.get(id)!));
    for (const manager of managers) {
      const opponents = pairs.filter(pair => pair.includes(manager.id)).flat().filter(id => id !== manager.id);
      assert.equal(opponents.length, 16 / managerCount);
      assert.equal(new Set(opponents).size, Math.min(managerCount - 1, 16 / managerCount));
    }
    // Each group of 2, 4, 8 or 16 consecutive teams represents a separate
    // subtree. Even if every team wins, no manager can face themselves inside it.
    const slots = pairs.flat();
    for (let start = 0; start < slots.length; start += managerCount) {
      assert.equal(new Set(slots.slice(start, start + managerCount)).size, managerCount);
    }
    if (managerCount === 4) {
      for (const half of [pairs.slice(0, 4), pairs.slice(4)]) {
        assert.equal(new Set(half.map(pair => pair.slice().sort().join('/'))).size, 4);
      }
    }
  }
});

function legacyLobby(managerCount: 2 | 4 | 8 | 16 = 4) {
  const state = createFixtureLeague({ managerCount });
  state.matchups.forEach((matchup, i) => {
    matchup.teamIds = [state.teams[i * 2].id, state.teams[i * 2 + 1].id];
  });
  return state;
}

test('upgrading old lobbies preserves custom seats, clock, names and queues and can run twice', () => {
  for (const managerCount of counts) {
    const state = legacyLobby(managerCount);
    state.managers[0].name = 'Rae';
    state.teams[0].name = 'Rae · Team 01';
    state.draft.order.reverse();
    state.draft.clock = { seconds: 60, deadlineAt: null, remainingMs: null };
    const queued = applyCommand(state, { type: 'draft.queue', teamId: 'alex-1', playerIds: ['player-1'] }, actor);
    const expected = { ...structuredClone(queued), matchups: createFixtureLeague({ managerCount }).matchups };
    assert.equal(upgradeLobbyBracket(queued), managerCount === 4 || managerCount === 8);
    assert.deepEqual(queued, expected);
    assert.equal(upgradeLobbyBracket(queued), false);
    assert.deepEqual(queued, expected);
  }
});

test('upgrades leave started drafts, custom brackets and results untouched', () => {
  const running = applyCommand(legacyLobby(), { type: 'draft.start' }, actor);
  const edits: ((state: LeagueState) => void)[] = [
    s => { s.matchups[4].teamIds.reverse(); },
    s => { s.matchups[0].status = 'review'; },
    s => { s.matchups[1].winnerTeamId = s.matchups[1].teamIds[1]; },
    s => { s.teams[2].managerId = 'alex'; },
    s => { s.teams[0].playerIds.push('player-1'); },
    s => { s.draft.picks = applyCommand(running, { type: 'draft.autopick' }, actor).draft.picks; },
    s => { s.round = 2; },
  ];
  const custom = edits.map(edit => { const state = legacyLobby(); edit(state); return state; });
  for (const state of [
    ...custom, running, applyCommand(running, { type: 'draft.pause' }, actor),
    applyCommand(running, { type: 'fixture.draftRemaining' }, actor),
  ]) {
    const before = structuredClone(state);
    assert.equal(upgradeLobbyBracket(state), false);
    assert.deepEqual(state, before);
  }
});

test('custom first-round matchups are separate from seat order, survive upgrades and restore the balanced draw', () => {
  for (const managerCount of counts) {
    const seed = createFixtureLeague({ managerCount });
    seed.draft.order.reverse();
    const lobby = applyCommand(seed, { type: 'draft.queue', teamId: 'alex-1', playerIds: ['player-1'] }, actor);
    const balanced = defaultBracketOrder(lobby);
    assert.deepEqual(balanced, lobby.matchups.flatMap(m => m.teamIds));
    const teamIds = managerCount === 4 || managerCount === 8 ? lobby.teams.map(t => t.id) : balanced.slice().reverse();
    const action = { type: 'bracket.set', teamIds } as const;
    const saved = applyCommand(lobby, action, actor);
    assert.equal(saved.customBracket, true);
    assert.equal(saved.revision, lobby.revision + 1);
    assert.equal(saved.audit.at(-1)?.type, 'bracket.set');
    assert.deepEqual(saved.draft, lobby.draft);
    assert.deepEqual(saved.teams, lobby.teams);
    assert.deepEqual(playoffBracket(saved)[0].flatMap(game => game.teams.map(t => t?.id)), teamIds);
    assert.equal(upgradeLobbyBracket(saved), false);
    assert.equal(applyCommand(saved, action, actor), saved);
    const updated = applyCommand(saved, {
      type: 'league.configure', managerCount, rules: saved.rules, name: 'New name', seconds: 30,
    }, actor);
    assert.deepEqual(updated.matchups, saved.matchups);
    const restored = applyCommand(updated, { type: 'bracket.set', teamIds: balanced }, actor);
    assert.equal(restored.customBracket, undefined);
    assert.deepEqual(restored.matchups, lobby.matchups);
  }
});

test('bracket edits require all sixteen teams exactly once, different owners in each game and a commissioner in the lobby', () => {
  const lobby = createFixtureLeague();
  const order = defaultBracketOrder(lobby);
  const self = order.slice();
  [self[1], self[4]] = [self[4], self[1]];
  for (const teamIds of [order.slice(1), [...order, order[0]], [...order.slice(1), order[1]], [...order.slice(1), 'outside'],
    Array<string>(16), self]) {
    assert.ok(bracketOrderIssue(lobby, teamIds));
    assert.throws(() => applyCommand(lobby, { type: 'bracket.set', teamIds }, actor), { code: 'INVALID_BRACKET' });
  }
  const action = { type: 'bracket.set', teamIds: order.reverse() } as const;
  assert.throws(() => applyCommand(lobby, action, { actorId: 'jordan', now: 1 }), { code: 'FORBIDDEN' });
  const running = applyCommand(lobby, { type: 'draft.start' }, actor);
  for (const state of [running, applyCommand(running, { type: 'draft.pause' }, actor),
    applyCommand(running, { type: 'fixture.draftRemaining' }, actor)]) {
    assert.throws(() => applyCommand(state, action, actor), { code: 'RULES_LOCKED' });
  }
});
