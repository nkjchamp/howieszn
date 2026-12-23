import assert from 'node:assert/strict';
import test from 'node:test';
import type { Game, NflField, Player } from '@howieszn/domain';
import { wildCardMatchups } from '../src/index.ts';

function field(projected = true): Omit<NflField, 'players'> {
  const seeds = { AFC: 'BUF DEN KC BAL HOU PIT CIN', NFC: 'PHI WSH SF SEA MIN LAR GB' };
  return {
    projected, season: 2026, asOf: 1, source: 'Test',
    teams: (['AFC', 'NFC'] as const).flatMap(conference =>
      seeds[conference].split(' ').map((code, i) => ({ code, name: code, conference, seed: i + 1 }))).reverse(),
  };
}

function scheduled(away: string, home: string, round = 1): Game {
  return { id: away + home, round, nflTeams: [away, home], startsAt: 1000, status: 'scheduled', winner: null, sourceRevision: 10 };
}

test('each conference has one bye and three reciprocal Wild Card pairings, with no invented kickoff', () => {
  for (const projected of [true, false]) {
    const nfl = field(projected);
    const matches = wildCardMatchups({ nfl, games: [], players: [] });
    assert.equal(matches.size, 14);
    for (const code of ['BUF', 'PHI']) assert.deepEqual(matches.get(code), { kind: 'bye', projected });
    for (const [home, away] of [['DEN', 'CIN'], ['KC', 'PIT'], ['BAL', 'HOU'], ['WSH', 'GB'], ['SF', 'LAR'], ['SEA', 'MIN']]) {
      assert.deepEqual(matches.get(home), { kind: 'game', opponent: away, home: true, projected });
      assert.deepEqual(matches.get(away), { kind: 'game', opponent: home, home: false, projected });
    }
  }
});

test('published Wild Card games override projections without double booking opponents or using later rounds', () => {
  const game = scheduled('DEN', 'PIT');
  const matches = wildCardMatchups({ nfl: field(), games: [scheduled('MIN', 'PHI', 2), game], players: [] });
  assert.deepEqual(matches.get('DEN'), { kind: 'game', opponent: 'PIT', home: false, projected: false, game });
  assert.deepEqual(matches.get('PIT'), { kind: 'game', opponent: 'DEN', home: true, projected: false, game });
  for (const code of ['KC', 'CIN']) assert.equal(matches.get(code)?.kind, 'unknown');
  assert.equal(matches.get('BAL')?.opponent, 'HOU');
  assert.equal(matches.get('PHI')?.kind, 'bye');
  assert.equal(matches.get('MIN')?.opponent, 'SEA');
});

test('a frozen club outside the field is out only when the field is final and fixtures never imply NFL opponents', () => {
  const players: Player[] = [{ id: 'p', name: 'Player', nflTeam: 'DAL', position: 'QB', rank: 1, fixture: false }];
  assert.equal(wildCardMatchups({ players, games: [scheduled('DAL', 'MIN')] }).size, 0);
  assert.equal(wildCardMatchups({ players, nfl: field(), games: [] }).get('DAL')?.kind, 'unknown');
  const games = [scheduled('DAL', 'WSH')];
  const projected = wildCardMatchups({ players, nfl: field(), games });
  assert.equal(projected.get('DAL')?.opponent, 'WSH');
  assert.equal(projected.get('GB')?.kind, 'unknown');
  const confirmed = wildCardMatchups({ players, nfl: field(false), games });
  assert.deepEqual(confirmed.get('DAL'), { kind: 'out', projected: false });
  assert.equal(confirmed.get('WSH')?.kind, 'unknown');
  assert.equal(confirmed.get('GB')?.kind, 'unknown');
});

test('a multiplayer rehearsal locks the projection in its own league without changing the source', () => {
  const nfl = field();
  const games = wildCardMatchups({ nfl, games: [], players: [], rehearsal: true });
  assert.deepEqual(games.get('BUF'), { kind: 'bye', projected: false });
  assert.deepEqual(games.get('CIN'), { kind: 'game', home: false, opponent: 'DEN', projected: false });
  assert.equal(wildCardMatchups({ nfl, games: [], players: [] }).get('BUF')?.projected, true);
});

test('Week 16 uses the regular-season schedule for top seeds and clubs outside the draft pool', () => {
  const east = scheduled('DAL', 'BUF');
  const south = scheduled('PHI', 'JAX');
  const games = [east, south, scheduled('DEN', 'CIN', 2)];
  const players: Player[] = [{ id: 'p', name: 'Player', nflTeam: 'TEN', position: 'QB', rank: 1, fixture: false }];
  for (const projected of [true, false]) {
    const matches = wildCardMatchups({ nfl: field(projected), players, games, liveWeek: 16 });
    assert.deepEqual(matches.get('BUF'), { kind: 'game', liveWeek: 16, opponent: 'DAL', home: true, projected: false, game: east });
    assert.deepEqual(matches.get('PHI'), { kind: 'game', liveWeek: 16, opponent: 'JAX', home: false, projected: false, game: south });
    assert.equal(matches.get('DAL')?.opponent, 'BUF');
    for (const code of ['DEN', 'CIN', 'TEN']) {
      assert.deepEqual(matches.get(code), { kind: 'unknown', liveWeek: 16, projected: false });
    }
    assert.ok([...matches.values()].every(m => m.kind !== 'bye' && m.kind !== 'out'));
  }
});
