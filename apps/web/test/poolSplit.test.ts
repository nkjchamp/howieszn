import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, createFixtureLeague, fitRoster, SLOTS, type Player, type Position } from '@howieszn/domain';
import { sameRoster, splitRows, swapInPool } from '../src/poolSplitModel.ts';

function roster(ids: string[]) {
  return ids.map((id, rank): Player => ({
    rank, id, name: id, position: id.split('-')[0] as Position, fixture: true, nflTeam: 'SEA',
  }));
}

test('pool editor considers FLEX moves in both directions and preserves the draft during preview', () => {
  const a = ['QB-a', 'WR-a', 'RB-a', 'TE-a', 'K-a', 'WR-b'];
  const b = ['QB-b', 'WR-c', 'RB-b', 'TE-b', 'DEF-b', 'RB-c'];
  const players = new Map(roster([...a, ...b]).map(player => [player.id, player]));
  const original = { a: [...a], b: [...b] };
  const swap = (first: string, second: string) => swapInPool(original, players,
    { teamId: 'a', playerId: first }, { teamId: 'b', playerId: second });
  assert.equal(swap('WR-a', 'TE-b'), null); // A fits, B would lose its only TE.
  assert.equal(swap('K-a', 'WR-c'), null);
  assert.equal(swap('WR-c', 'WR-a'), null);
  assert.ok(swap('K-a', 'DEF-b'));
  const preview = swap('WR-a', 'RB-b')!;
  assert.deepEqual(original, { a, b });
  assert.ok(sameRoster(preview.a, ['QB-a', 'WR-b', 'TE-a', 'RB-a', 'RB-b', 'K-a']));
  assert.ok(sameRoster(preview.b, ['WR-a', 'WR-c', 'QB-b', 'TE-b', 'RB-c', 'DEF-b']));
  assert.equal(new Set([...preview.a, ...preview.b]).size, 12);
});

test('preview mirrors saved starters and keeps existing bench edits on untouched teams', () => {
  const state = createFixtureLeague({ managerCount: 4, now: 0 });
  state.rules.draftDestination = 'pool';
  const user = { actorId: 'alex', now: 1 };
  const started = applyCommand(state, { type: 'draft.start' }, user);
  const completed = applyCommand(started, { type: 'fixture.draftRemaining' }, user);
  const owned = completed.teams.filter(team => team.managerId === user.actorId);
  const [a, b, c] = owned;
  const bench = c.lineup.WR!;
  const lineup = { ...c.lineup };
  delete lineup.WR;
  const edited = applyCommand(completed, { type: 'lineup.set', lineup, teamId: c.id }, user);
  const rosters = Object.fromEntries(owned.map(t => [t.id, t.playerIds]));
  const players = new Map(edited.players.map(p => [p.id, p]));
  const proposal = swapInPool(rosters, players,
    { teamId: a.id, playerId: a.lineup.WR! }, { teamId: b.id, playerId: b.lineup.WR! })!;
  const saved = applyCommand(edited, { type: 'draft.assign', rosters: proposal }, user);
  for (const team of edited.teams.filter(t => t.managerId === user.actorId)) {
    const rows = splitRows(team, proposal[team.id], players);
    const actual = saved.teams.find(t => t.id === team.id)!;
    assert.equal(rows.length, SLOTS.length);
    assert.deepEqual(Object.fromEntries(rows.filter(row => row.slot !== 'Bench')
      .map(row => [row.slot, row.player.id])), actual.lineup);
    if (team.id === c.id) assert.equal(rows.find(row => row.slot === 'Bench')?.player.id, bench);
    else assert.ok(fitRoster(rows.map(row => row.player)));
  }
});
