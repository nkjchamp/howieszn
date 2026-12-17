import assert from 'node:assert/strict';
import test from 'node:test';
import type { DraftPick, Player } from '@howieszn/domain';
import { nextDraftSort, sortDraftPlayers, type DraftSort, type DraftSortKey } from '../src/index.ts';

const players: readonly Player[] = Object.freeze([
  { id: 'a', name: 'Éli Smith', position: 'WR', nflTeam: 'SEA', rank: 10, fixture: false },
  { id: 'b', name: 'eli Smith', position: 'QB', nflTeam: 'LAR', rank: 2, fixture: false },
  { id: 'c', name: 'Zoë Hill', position: 'WR', nflTeam: 'SEA', rank: 1, fixture: false },
  { id: 'd', name: 'Aaron Jones', position: 'RB', nflTeam: 'DEN', rank: 4, fixture: false },
  { id: 'e', name: 'Pat Long', position: 'TE', nflTeam: 'DEN', rank: 4, fixture: false },
] satisfies Player[]);
const context = {
  rates: new Map([['a', 2], ['b', 10], ['c', 0], ['d', -1], ['e', 2]]),
  queue: Object.freeze(['a', 'd', 'b']),
  picks: Object.freeze([pick(10, 'c'), pick(1, null), pick(0, 'a'), pick(2, 'b')]),
};
function pick(index: number, playerId: string | null): DraftPick {
  return { index, playerId, round: 1, teamId: 'team', source: 'manager' };
}
function ids(key: DraftSortKey, direction: DraftSort['direction'], data = context) {
  return sortDraftPlayers(players, { key, direction }, data).map(p => p.id).join('');
}

test('changing columns defaults to highest FPPG or ascending order and repeats toggle', () => {
  let sort: DraftSort = { key: 'rank', direction: 'ascending' };
  for (const key of ['fppg', 'position', 'team', 'player', 'queue', 'pick', 'rank'] as const) {
    sort = nextDraftSort(sort, key);
    assert.deepEqual(sort, { key, direction: key === 'fppg' ? 'descending' : 'ascending' });
    const reversed = nextDraftSort(sort, key);
    assert.notEqual(reversed.direction, sort.direction);
    assert.deepEqual(nextDraftSort(reversed, key), sort);
  }
});

test('ranks are numeric, names ignore case and accents, and ties keep rank then ID', () => {
  assert.equal(ids('rank', 'ascending'), 'cbdea');
  assert.equal(ids('rank', 'descending'), 'adebc');
  assert.equal(ids('player', 'ascending'), 'dbaec');
  assert.equal(ids('player', 'descending'), 'cebad');
  assert.equal(ids('position', 'ascending'), 'bdeca');
  assert.equal(ids('position', 'descending'), 'caedb');
  assert.equal(ids('team', 'ascending'), 'debca');
  assert.equal(ids('team', 'descending'), 'cabde');
});

test('FPPG keeps zero and negative scores in numeric order, with unknown rates last', () => {
  assert.equal(ids('fppg', 'ascending'), 'dceab');
  assert.equal(ids('fppg', 'descending'), 'beacd');
  const data = { ...context, rates: new Map([['a', NaN], ['b', Infinity], ['d', -1], ['e', 0]]) };
  assert.equal(ids('fppg', 'ascending', data), 'decba');
  assert.equal(ids('fppg', 'descending', data), 'edcba');
});

test('queue order uses private priority and pick order uses overall index, skipping passes', () => {
  assert.equal(ids('queue', 'ascending'), 'adbce');
  assert.equal(ids('queue', 'descending'), 'cebda');
  assert.equal(ids('pick', 'ascending'), 'abcde');
  assert.equal(ids('pick', 'descending'), 'cbade');
  assert.equal(players.map(p => p.id).join(''), 'abcde');
});
