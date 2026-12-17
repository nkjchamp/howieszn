import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague, createNflLeague, draftRates, type NflField, type Player } from '../src/index.ts';
import { restorePractice, savePractice, startPractice } from '../src/practice.ts';

function sample(position: Player['position'], regularSeason?: Player['regularSeason'], pprPerGame?: number): Player {
  return { id: position, name: position, position, rank: 1, fixture: false, nflTeam: 'BUF', regularSeason, pprPerGame };
}

test('FPPG applies half PPR, yardage, turnovers and position overrides to season totals before dividing by games', () => {
  const { rules } = createFixtureLeague();
  const receiving = { games: 2, stats: { receptions: 10, receivingYards: 151, receivingTouchdowns: 1, fumblesLost: 1 } };
  const players = [
    sample('WR', receiving, 14.6), sample('TE', receiving, 14.6),
    sample('QB', { games: 3, stats: { passingYards: 750, passingTouchdowns: 5, interceptions: 1, rushingYards: 21 } }),
    sample('K', { games: 2, stats: { extraPoints: 4, fieldGoals: 3 } }),
    sample('DEF', { games: 4, stats: { sacks: 5, defensiveInterceptions: 2, defensiveTouchdowns: 1 } }),
  ];
  const rates = draftRates({ players, rules });
  assert.equal(rates.basis, 'league');
  assert.deepEqual(Object.fromEntries(rates.rates), { WR: 12.1, TE: 12.1, QB: 16.7, K: 6.5, DEF: 3.8 });
  const { base, positions } = rules.scoring;
  positions.TE = { receptions: { ...base.receptions, value: 1 } };
  positions.QB = { interceptions: { ...base.interceptions, enabled: false } };
  assert.deepEqual(Object.fromEntries(draftRates({ players, rules }).rates), { WR: 12.1, TE: 14.6, QB: 17.4, K: 6.5, DEF: 3.8 });
});

test('missing FPPG stays distinct from zero, with half-tenths rounded away from zero', () => {
  const { rules } = createFixtureLeague();
  const players = [
    sample('WR', { games: 2, stats: { receivingYards: 1 } }),
    sample('RB', { games: 2, stats: { rushingYards: -1 } }),
    sample('TE', { games: 1, stats: {} }), sample('QB'),
  ];
  assert.deepEqual(Object.fromEntries(draftRates({ players, rules }).rates), { WR: 0.1, RB: -0.1, TE: 0 });
  assert.deepEqual(draftRates({ players: [sample('QB')], rules }), { basis: 'missing', rates: new Map() });
});

test('all players use the same reference system when a rule or missing totals prevent comparable league averages', () => {
  const { rules } = createFixtureLeague();
  const players = [sample('WR', { games: 1, stats: { receptions: 4 } }, 4), sample('QB', { games: 1, stats: {} }, 0)];
  const reference = { rates: new Map([['WR', 4], ['QB', 0]]), basis: 'reference' };
  rules.fractionalYardage = false;
  assert.deepEqual(draftRates({ players, rules }), { ...reference, reason: 'wholeYards' });
  const yards = ['passingYards', 'rushingYards', 'receivingYards'] as const;
  for (const key of yards) rules.scoring.base[key].enabled = false;
  assert.equal(draftRates({ players, rules }).basis, 'league');
  rules.scoring.positions.WR = { receivingYards: { ...rules.scoring.base.receivingYards, enabled: true } };
  assert.deepEqual(draftRates({ players, rules }), { ...reference, reason: 'wholeYards' });
  delete rules.scoring.positions.WR;
  for (const key of yards) rules.scoring.base[key].enabled = true;
  rules.fractionalYardage = true;
  rules.scoring.positions.QB = { nflTeamWins: { ...rules.scoring.base.nflTeamWins, enabled: true } };
  assert.deepEqual(draftRates({ players, rules }), { ...reference, reason: 'winBonus' });
  delete rules.scoring.positions.QB;
  delete players[1].regularSeason;
  assert.deepEqual(draftRates({ players, rules }), { ...reference, reason: 'totals' });
});

test('season stats survive practice restoration and malformed data is rejected at both entry points', () => {
  const teams = (['AFC', 'NFC'] as const).flatMap(conference =>
    Array.from({ length: 7 }, (_, i) => ({ conference, code: conference[0] + i, name: conference + i, seed: i + 1 })));
  const field: NflField = { season: 2026, asOf: 1, source: 'Test', projected: true, teams,
    players: createFixtureLeague().players.map((p, i) => ({ ...p, fixture: false, nflTeam: teams[i % teams.length].code })) };
  field.players[0].regularSeason = { games: 18, stats: { rushingYards: -18 } };
  const serialized = savePractice(startPractice({ teams: 1, seat: 1, seed: 1 }, field));
  const restored = restorePractice(serialized)!;
  assert.equal(draftRates(restored.state).rates.get(field.players[0].id), -0.1);
  const saved = JSON.parse(serialized);
  for (const bad of [null, { games: 0, stats: {} }, { games: 19, stats: {} }, { games: 2.5, stats: {} },
    { games: 2, stats: [] }, { games: 2, stats: {}, extra: true },
    ...[{ receptions: -1 }, { receptions: '1' }, { rushingYards: 1.5 }, { nflTeamWins: 1 }, { unknown: 3 }]
      .map(stats => ({ games: 2, stats }))]) {
    saved.field.players[0].regularSeason = bad;
    assert.equal(restorePractice(JSON.stringify(saved)), null);
    assert.throws(() => createNflLeague({ id: 'league', name: 'Snow', managerNames: ['A', 'B'], field: saved.field, now: 2 }),
      { code: 'INVALID_FIELD' });
  }
});
