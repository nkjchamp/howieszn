import test from 'node:test';
import assert from 'node:assert/strict';
import { createFixtureLeague, playoffBracket } from '@howieszn/domain';
import { matchupUrl, matchupPath, matchupTarget } from '../src/matchupLinks.ts';

test('a shared URL opens exactly one playoff game or a complete round, independent of the sender’s session', () => {
  const rounds = playoffBracket(createFixtureLeague({ now: 0, managerCount: 4 }));
  const origin = 'https://user:password@league.example.test/api/join?invitation=stale#token';
  const urls = new Set<string>();
  for (const [index, games] of rounds.entries()) {
    const round = index + 1;
    const scores = matchupUrl('demo-league', round, undefined, origin);
    assert.equal(scores, 'https://league.example.test/matchups/scores/' + round);
    assert.deepEqual(matchupTarget(new URL(scores).pathname), { round });
    urls.add(scores);
    for (const { number } of games) {
      const url = matchupUrl('private', round, number, origin);
      assert.equal(url, 'https://league.example.test/matchups/' + round + '/' + number + '?league=private');
      assert.deepEqual(matchupTarget(new URL(url).pathname), { round, game: { round, number } });
      urls.add(url);
    }
  }
  assert.equal(urls.size, 19);
});

test('unrecognized or malformed paths never choose a different matchup', () => {
  for (const path of ['/matchups', '/matchups/1/9', '/matchups/2/5', '/matchups/3/3', '/matchups/4/2',
    '/matchups/1/-1', '/matchups/4/01', '/matchups/scores/0', '/matchups/scores/5', '//example.org/matchups/1/1']) {
    assert.equal(matchupTarget(path), undefined);
  }
  for (const number of [0, 1.1, NaN, Infinity, -1, 5]) assert.throws(() => matchupPath(2, number), RangeError);
  assert.throws(() => matchupPath(5), RangeError);
});
