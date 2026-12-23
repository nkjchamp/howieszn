import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague, playoffBracket } from '@howieszn/domain';
import { howToPlay } from '../src/howToPlayModel.ts';
import { regularSeasonLeagueId, usesScoreFeed } from '../src/nflScoresModel.ts';
import { rehearsalStage } from '../src/rehearsalModel.ts';
import { scoreMessage } from '../src/scoreShareModel.ts';
import { managerStandings } from '../src/scoreboardModel.ts';

test('Week 16 uses the room feed, with neither simulated games nor playoff advancement', () => {
  const state = createFixtureLeague();
  state.liveWeek = 16;
  state.fixture = false;
  assert.ok(usesScoreFeed(state));
  assert.equal(regularSeasonLeagueId(state, 1), undefined);
  const guide = howToPlay(state, state.managers[0].id);
  assert.match(guide[2].title, /Week 16/);
  assert.doesNotMatch(JSON.stringify(guide), /inherit|simulated|bye/i);
  state.phase = 'draft';
  state.draft.status = 'running';
  assert.equal(rehearsalStage(state), 'running');
  state.phase = 'active';
  state.draft.status = 'complete';
  assert.equal(rehearsalStage(state), null);
});

test('a weekly tie stands and rankings sum all owned teams, even when a lower scorer has more wins', () => {
  const state = createFixtureLeague();
  state.liveWeek = 16;
  state.fixture = false;
  const games = playoffBracket(state)[0];
  const leader = games[0].teams[0]!.managerId;
  // Give each of the leader’s four teams 20 points. One loses, three tie.
  games.forEach((game, i) => {
    const side = game.teams.findIndex(team => team!.managerId === leader);
    game.scores = i === 0 ? [20, 21] : side >= 0 ? [20, 20] : [1, 1];
    game.matchup!.status = 'settled';
    game.winnerId = i === 0 ? game.teams[1]!.id : null;
  });
  const { standings, provisional } = managerStandings(state, [games]);
  assert.equal(provisional, false);
  assert.equal(standings[0].id, leader);
  assert.deepEqual([standings[0].wins, standings[0].losses, standings[0].ties, standings[0].points], [0, 1, 3, 80]);
  assert.equal(standings.reduce((n, row) => n + row.ties, 0), 14);
  const message = scoreMessage(state, games, 'https://example.com/', true);
  assert.match(message.text, /Week 16 rehearsal/);
  assert.match(message.text, /Final · Tie/);
  assert.doesNotMatch(message.text, /Wild Card|simulated|champion/i);
});
