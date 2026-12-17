import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, computeMatchup, createFixtureLeague, playoffBracket, type LeagueState, type Command } from '../src/index.ts';

function send(state: LeagueState, command: Command) {
  return applyCommand(state, command, { actorId: 'alex', now: 100 });
}

test('bracket preview follows stored pairings and never creates phantom results', () => {
  const state = createFixtureLeague({ now: 0 });
  // A previously drawn league need not follow today's seeding policy.
  state.matchups.reverse();
  const before = structuredClone(state);
  const tree = playoffBracket(state);
  assert.deepEqual(tree.map(r => r.length), [8, 4, 2, 1]);
  assert.deepEqual(tree[0].flatMap(m => m.teams.map(t => t?.id)), state.matchups.flatMap(m => m.teamIds));
  assert.ok(tree.flat().every(m => !m.scores && !m.winnerId));
  assert.ok(tree.slice(1).flat().every(m => !m.matchup && m.teams.every(t => !t)));
  assert.deepEqual(state, before);
});

test('the preview follows the actual playoff from kickoff to champion, one published winner at a time', () => {
  let state = send(createFixtureLeague({ now: 0 }), { type: 'draft.start' });
  state = send(state, { type: 'fixture.draftRemaining' });
  for (let round = 1; round <= 4; round++) {
    const open = playoffBracket(state)[round - 1];
    assert.ok(open.every(m => m.matchup && !m.scores));
    state = send(state, { type: 'fixture.playRound' });
    for (const game of playoffBracket(state)[round - 1]) {
      const matchupId = game.matchup!.id;
      const calc = computeMatchup(state, matchupId);
      assert.deepEqual(game.scores, calc.scores);
      assert.equal(game.winnerId, null);
      const winnerTeamId = calc.winnerTeamId ?? game.teams[0]!.id;
      state = send(state, { type: 'matchup.settle', matchupId, winnerTeamId, reason: 'Confirm fixture' });
      const tree = playoffBracket(state);
      assert.equal(tree[round - 1][game.number - 1].winnerId, winnerTeamId);
      if (round < 4) {
        const next = tree[round][Math.floor((game.number - 1) / 2)];
        assert.equal(next.teams[(game.number - 1) % 2]?.id, winnerTeamId);
        if (game.number % 2 === 1) assert.equal(next.teams[1], null);
        assert.equal(next.matchup, null);
      }
    }
    const preview = playoffBracket(state)[round];
    state = send(state, { type: 'round.advance' });
    if (round < 4) assert.deepEqual(playoffBracket(state)[round].flatMap(m => m.teams.map(t => t?.id)), preview.flatMap(m => m.teams.map(t => t?.id)));
  }
  const result = playoffBracket(state).flat();
  assert.equal(state.phase, 'archived');
  assert.ok(result.every(m => m.winnerId));
  assert.deepEqual(result.map(m => m.scores), state.matchups.map(m => m.scoreAtSettlement));
});

test('a score under review still shows the published result and advancement', () => {
  const state = createFixtureLeague({ now: 0 });
  const match = state.matchups[1];
  match.status = 'review';
  match.scoreAtSettlement = [30, 31];
  match.winnerTeamId = match.teamIds[1];
  const tree = playoffBracket(state);
  assert.deepEqual(tree[0][1].scores, [30, 31]);
  assert.equal(tree[1][0].teams[1]?.id, match.winnerTeamId);
});
