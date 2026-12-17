import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCommand, bracketCodes, bracketSections, createFixtureLeague, draftNote, gameLabel, gameSection,
  gameTitle, playoffBracket, sectionGames, sourceLabel, teamMarker,
} from '../src/public.ts';

test('compact team numbers stay distinct and accessible labels describe both future feeders and published results', () => {
  const state = createFixtureLeague({ now: 0 });
  const team = state.teams[0];
  team.name = 'Mika · Team 01';
  assert.deepEqual(teamMarker(team), { name: 'Mika', number: '1' });
  assert.deepEqual(teamMarker({ ...team, name: 'Mika' }), { name: 'Mika', number: '' });
  const tree = playoffBracket(state);
  const first = gameLabel(tree[0][0], team.managerId);
  assert.match(first, /Mika · Team 01, your team/);
  assert.doesNotMatch(first, /points|winner/);
  assert.equal(gameTitle(tree[3][0]), 'Super Bowl');
  assert.equal(sourceLabel(tree[1][3], 0), 'Winner of Wild Card matchup 7');
  assert.equal(sourceLabel(tree[1][3], 1), 'Winner of Wild Card matchup 8');
  assert.equal(gameLabel(tree[2][1], 'alex'),
    'Conference · Matchup 2. Winner of Divisional matchup 3 versus Winner of Divisional matchup 4');
  state.matchups[0].winnerTeamId = team.id;
  state.matchups[0].status = 'review';
  state.matchups[0].scoreAtSettlement = [43.2, 0];
  const reviewed = playoffBracket(state);
  assert.match(gameLabel(reviewed[0][0], team.managerId), /43\.20 points, winner.*0\.00 points\. Needs review/);
  assert.match(gameLabel(reviewed[1][0], team.managerId), /Mika · Team 01, your team versus Winner of Wild Card matchup 2/);
});

test('pregame notes follow custom draft order and show pool progress on every team belonging to the manager', () => {
  const state = createFixtureLeague({ now: 0 });
  const [first, , , , second] = state.teams;
  [state.draft.order[0], state.draft.order[4]] = [state.draft.order[4], state.draft.order[0]];
  assert.equal(draftNote(state, first), 'Seat 5 · 0 of 6 drafted');
  state.rules.draftDestination = 'pool';
  const ctx = { actorId: first.managerId, now: 100 };
  const drafting = applyCommand(state, { type: 'draft.start' }, ctx);
  const pick = applyCommand(drafting, { type: 'draft.autopick' }, ctx);
  assert.equal(draftNote(pick, second), 'Seat 1 · 1 of 24 drafted to pool');
  assert.equal(draftNote(pick, first), 'Seat 5 · 1 of 24 drafted to pool');
  assert.equal(draftNote(pick, state.teams[1]), 'Seat 2 · 0 of 24 drafted to pool');
});

test('each of the 15 games belongs to exactly one section with its two feeder games', () => {
  const rounds = playoffBracket(createFixtureLeague({ now: 0 }));
  const selected = bracketSections.flatMap(section => {
    const games = sectionGames(rounds, section);
    const [first, second, next] = games;
    assert.ok(games.every(game => gameSection(game) === section));
    assert.equal(first.round, next.round - 1);
    assert.equal(second.round, first.round);
    assert.equal(first.number, 2 * next.number - 1);
    assert.equal(second.number, 2 * next.number);
    return games;
  });
  assert.equal(selected.length, 15);
  assert.deepEqual(new Set(selected), new Set(rounds.flat()));
  assert.deepEqual(sectionGames(rounds, 'final'), [...rounds[2], rounds[3][0]]);
});

test('every team has a compact code with a stable team number at all league sizes', () => {
  for (const managerCount of [2, 4, 8, 16] as const) {
    const league = createFixtureLeague({ managerCount, now: 0 });
    // A single-team NFL manager has no explicit team-number suffix.
    if (managerCount === 16) league.teams.forEach(team => { team.name = teamMarker(team).name; });
    const codes = bracketCodes(playoffBracket(league));
    assert.equal(codes.size, 16);
    assert.equal(new Set(codes.values()).size, 16);
    for (const team of league.teams) {
      const code = codes.get(team.id)!;
      assert.match(code, /^[A-Z]{1,3}[1-8]$/);
      assert.ok(code.startsWith(team.name[0]));
      assert.ok(code.endsWith(teamMarker(team).number || '1'));
    }
  }
});

function namedLeague(names: string[]) {
  const league = createFixtureLeague({ managerCount: names.length === 16 ? 16 : 4, now: 0 });
  league.teams.forEach((team, i) => {
    team.name = names[i % names.length] + (names.length === 16 ? '' : ' · Team 0' + (Math.floor(i / names.length) + 1));
  });
  return league;
}

test('unique initials stay short and collisions use initials or more letters of the name', () => {
  const unique = namedLeague(['Neil', 'Maya', 'Taylor', 'Chris']);
  const codes = bracketCodes(playoffBracket(unique));
  assert.equal(codes.get('alex-1'), 'N1');
  assert.equal(codes.get('alex-4'), 'N4');
  const shared = namedLeague(['Neil', 'Nick', 'Alex Reid', 'Alex James']);
  const labels = bracketCodes(playoffBracket(shared));
  assert.equal(labels.get('alex-1'), 'NE1');
  assert.equal(labels.get('jordan-1'), 'NI1');
  assert.equal(labels.get('sam-3'), 'AR3');
  assert.equal(labels.get('casey-4'), 'AJ4');
});

test('identical names, placeholders and Unicode initials stay distinct across rounds and seat changes', () => {
  for (const names of [
    ['Taylor', 'Taylor S', 'Taylor S', 'Taylor A'],
    ['Heidi', 'Heidi', 'Heidi', 'Heidi'],
    ['李梅', '李强', 'Émile', 'E\u0301mile'],
    Array.from({ length: 16 }, (_, i) => 'Friend ' + (i + 1)),
    Array.from({ length: 16 }, () => '🏈'),
  ]) {
    const state = namedLeague(names);
    const first = bracketCodes(playoffBracket(state));
    assert.equal(new Set(first.values()).size, 16);
    for (const value of first.values()) assert.match(value, /^\p{L}{1,3}[1-8]$/u);
    state.draft.order.reverse();
    state.matchups.reverse();
    const winner = state.matchups[0].teamIds[1];
    state.matchups[0].status = 'settled';
    state.matchups[0].winnerTeamId = winner;
    const tree = playoffBracket(state);
    assert.deepEqual(bracketCodes(tree), first);
    assert.equal(tree[1][0].teams[0]?.id, winner);
  }
});
