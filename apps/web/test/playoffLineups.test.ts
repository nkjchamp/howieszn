import assert from 'node:assert/strict';
import test from 'node:test';
import type { LeagueState } from '@howieszn/domain';
import {
  autoLineups, changeLineup, finishRound, nextRound, openPlayoffs, playHalf, reviewLineups,
} from '../src/playoffRunModel.ts';

test('Winter Classic previews only my available swaps, without committing or locking them', () => {
  const state = openPlayoffs();
  const before = structuredClone(state);
  const preview = reviewLineups(state)!;
  assert.deepEqual(state, before);
  assert.equal(preview.slots, 24);
  assert.ok(preview.added > 0);
  assert.ok(preview.suggestions.every(s => s.team.managerId === state.managers[0].id));
  assert.ok(preview.suggestions.every(s => s.changes.every(c => !c.source)));
  const first = preview.suggestions[0];
  const one = changeLineup(state, first.team.id, first.lineup);
  assert.equal(reviewLineups(one)!.ready, preview.ready + first.added);
  assert.ok(!reviewLineups(one)!.suggestions.some(s => s.team.id === first.team.id));
  for (const team of one.teams.filter(t => t.id !== first.team.id)) {
    assert.deepEqual(team.lineup, state.teams.find(t => t.id === team.id)!.lineup);
  }
  const all = preview.suggestions.reduce((s, item) => changeLineup(s, item.team.id, item.lineup), state);
  assert.deepEqual(all.teams, autoLineups(state, 'mine').teams);
  assert.equal(reviewLineups(all)!.ready, preview.ready + preview.added);
  assert.equal(reviewLineups(all)!.suggestions.length, 0);
  assert.equal(reviewLineups(playHalf(state)), null);
  assert.equal(reviewLineups(playHalf(all)), null);
  assert.equal(reviewLineups({ ...state, rehearsal: undefined }), null);
});

test('a flex move and a reserve fill one gap, not two', () => {
  const state = openPlayoffs();
  const team = state.teams[0];
  // A receiver occupies SFLEX, WR is open and the only reserve is a QB.
  team.playerIds = ['DEL-0', 'DEL-1', 'DEL-2', 'DEL-3', 'DEL-5', 'DEL-6'];
  team.lineup = team.lineups['1'] = { SFLEX: 'DEL-2', RB: 'DEL-1', TE: 'DEL-3', 'DEF/K': 'DEL-5', FLEX: 'DEL-6' };
  const suggestion = reviewLineups(state)!.suggestions.find(s => s.team.id === team.id)!;
  assert.equal(suggestion.added, 1);
  assert.equal(suggestion.changes.length, 2);
  assert.equal(suggestion.changes.find(c => c.slot === 'WR')!.fromSlot, 'SFLEX');
  assert.equal(suggestion.lineup.SFLEX, 'DEL-0');
  assert.equal(suggestion.lineup.WR, 'DEL-2');
  assert.deepEqual(suggestion.unfilled, []);
});

test('after a win the review identifies inherited reserves and respects published and past rounds', () => {
  const final = finishRound(playHalf(openPlayoffs()));
  assert.equal(reviewLineups(final), null);
  const state: LeagueState = JSON.parse(JSON.stringify(nextRound(final)));
  const match = state.matchups.find(m => m.round === 1 && m.winnerTeamId === state.teams[0].id)!;
  const preview = reviewLineups(state)!;
  assert.equal(preview.slots, state.teams.filter(t => t.managerId === state.managers[0].id && !t.eliminatedRound).length * 6);
  const suggestion = preview.suggestions.find(s => s.team.id === match.winnerTeamId)!;
  const inherited = suggestion.changes.filter(c => c.source);
  assert.ok(inherited.length > 0);
  for (const c of inherited) {
    assert.equal(c.source!.id, match.teamIds.find(id => id !== match.winnerTeamId));
    assert.ok(match.capturedPlayerIds.includes(c.after!.id));
    assert.equal(suggestion.lineup[c.slot], c.after!.id);
  }
  const applied = changeLineup(state, suggestion.team.id, suggestion.lineup);
  assert.deepEqual(applied.matchups.find(m => m.id === match.id), match);
  assert.equal(reviewLineups(playHalf(applied)), null);
  match.status = 'review';
  assert.ok(!reviewLineups(state)!.suggestions.some(s => s.changes.some(c => c.source?.id === inherited[0].source!.id)));
  for (const t of state.teams) if (t.managerId === state.managers[0].id) t.eliminatedRound = 1;
  assert.equal(reviewLineups(state), null);
});
