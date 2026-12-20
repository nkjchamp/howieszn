import assert from 'node:assert/strict';
import test from 'node:test';
import type { Player } from '@howieszn/domain';
import { comparisonOptions, openerCaution, openerLabel } from '../src/draftResearchModel.ts';

test('research distinguishes projections, real games, byes and clubs outside the field', () => {
  assert.equal(openerLabel({ kind: 'game', home: false, opponent: 'GB', projected: true }), 'Proj. at GB');
  assert.equal(openerLabel({ kind: 'game', home: true, opponent: 'KC', projected: false }), 'vs KC');
  assert.equal(openerLabel({ kind: 'bye', projected: true }), 'Projected bye');
  assert.equal(openerLabel(undefined), 'TBD');
  assert.match(openerCaution({ kind: 'bye', projected: true })!, /If the seeds hold/);
  assert.match(openerCaution({ kind: 'bye', projected: false })!, /zero in round one/);
  assert.match(openerCaution({ kind: 'out', projected: false })!, /zero in every round/);
  assert.equal(openerCaution({ kind: 'unknown', projected: true }), undefined);
});

test('compare keeps the first player out, ranks same-position alternatives and includes drafted players on search', () => {
  const players: Player[] = ['A','B','C','D','E','F'].map((id, i) => ({
    id, name: id + ' Test', position: id === 'C' ? 'QB' : 'WR', rank: i + 1, nflTeam: 'NYG', fixture: false,
  }));
  const rates = new Map([['B', -1], ['C', 30], ['D', 0], ['F', 12]]);
  const taken = new Set(['F']);
  const search = (term: string) => comparisonOptions(players, players[0], taken, rates, term).map(p => p.id);
  assert.deepEqual(search(' '), ['D', 'B', 'E', 'C']);
  assert.deepEqual(search(' nyg '), ['D', 'B', 'E', 'C', 'F']);
  assert.deepEqual(search('F test'), ['F']);
  assert.deepEqual(search('qb'), ['C']);
  assert.deepEqual(search('A Test'), []);
  assert.equal(players[1].id, 'B');
  assert.deepEqual([...taken], ['F']);
});
