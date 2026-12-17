import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague, playoffBracket } from '@howieszn/domain';
import { scoreMessage } from '../src/scoreShareModel.ts';
import { matchupUrl } from '../src/matchupLinks.ts';

const origin = 'https://example.org/draft?invite=private#secret';

test('round shares include every matchup and a clean signed-in link without private league data', () => {
  const state = createFixtureLeague({ name: 'Friends\nLeague' });
  state.draft.queues['alex-1'] = ['private-queue'];
  state.audit.push({ id: 'private-entry', revision: 1, at: 123, actorId: 'private-actor', type: 'event', summary: 'private-note' });
  const games = playoffBracket(state)[0];
  const url = matchupUrl(state.id, 1, undefined, origin);
  const { title, subtitle, lines, text } = scoreMessage(state, games, url, true);
  assert.equal(title, 'Friends League · Howieszn demo');
  assert.equal(subtitle, 'Wild Card · Upcoming');
  assert.equal(lines.length, 8);
  assert.equal(lines[0], '1. Alex #1 vs Jordan #1');
  assert.equal(lines.at(-1), '8. Sam #4 vs Casey #4');
  assert.doesNotMatch(text, /private|invite|secret|0\.00|winner/i);
  assert.ok(text.endsWith('https://example.org/matchups/scores/1?league=fourth-and-friends'));
});

test('future round shares show the source of each open slot and switch to a published qualifier', () => {
  const state = createFixtureLeague();
  const url = matchupUrl(state.id, 2, 1, origin);
  const preview = () => scoreMessage(state, [playoffBracket(state)[1][0]], url, false);
  assert.equal(preview().subtitle, 'Divisional · Matchup 1 · Pending');
  assert.equal(preview().lines[0], 'Winner of Wild Card matchup 1 vs Winner of Wild Card matchup 2');
  Object.assign(state.matchups[0], { status: 'settled', winnerTeamId: 'alex-1', scoreAtSettlement: [70, 68] });
  assert.equal(preview().lines[0], 'Alex #1 vs Winner of Wild Card matchup 2');
  assert.ok(preview().text.endsWith('https://example.org/matchups/2/1?league=fourth-and-friends'));
  assert.equal(scoreMessage(state, playoffBracket(state)[3], matchupUrl(state.id, 4, undefined, origin), true).lines[0],
    'Winner of Conference matchup 1 vs Winner of Conference matchup 2');
});

test('mixed round shares distinguish provisional scores, ties, corrections and results under review', () => {
  const state = createFixtureLeague();
  state.draft.status = 'complete';
  state.games[0].status = 'live';
  state.matchups[1].status = 'ready';
  state.matchups[2].status = 'tied';
  for (const [index, status] of ['pending', 'applied', 'kept'].entries()) {
    const match = state.matchups[3 + index];
    Object.assign(match, {
      status: index === 0 ? 'review' : 'settled', scoreAtSettlement: [-2, 9.45], winnerTeamId: match.teamIds[1],
      settlementReason: 'private settlement', correction: { status, proposedScores: [1234, 0], reason: 'private reason' },
    });
  }
  const games = playoffBracket(state)[0];
  const message = scoreMessage(state, games, matchupUrl(state.id, 1, undefined, origin), true);
  assert.equal(message.subtitle, 'Wild Card');
  assert.match(message.lines[0], /0\.00 – 0\.00 .*Provisional/);
  assert.match(message.lines[1], /Awaiting result/);
  assert.match(message.lines[2], /Tied/);
  assert.match(message.lines[3], /-2\.00 – 9\.45 ✓ Casey #2 · Under review/);
  assert.match(message.lines[4], /Corrected/);
  assert.match(message.lines[5], /Result kept/);
  assert.doesNotMatch(message.text, /private|1234/);
  assert.equal(message.text.match(/✓ /g)?.length, 4);
  const one = scoreMessage(state, [games[3]], matchupUrl(state.id, 1, 4, origin), false);
  assert.equal(one.subtitle, 'Wild Card · Matchup 4 · Under review');
  assert.equal(one.lines[1], 'Published winner · Casey #2');
});

test('equal names stay distinct even when a manager name contains line breaks', () => {
  const state = createFixtureLeague({ managerCount: 16 });
  state.teams[0].name = 'Neil';
  state.teams[1].name = 'Neil\n';
  const games = playoffBracket(state)[0];
  const { lines } = scoreMessage(state, games, matchupUrl(state.id, 1, undefined, origin), true);
  assert.equal(lines.length, 8);
  assert.match(lines[0], /^1. Neil \(N[A-Z]1\) vs Neil \(N[A-Z]1\)$/);
  assert.notEqual(lines[0].split(' vs ')[0].slice(3), lines[0].split(' vs ')[1]);
});
