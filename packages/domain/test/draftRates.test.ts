import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixtureLeague, createNflLeague, draftRates, recentForm, scorePlayer, type NflField, type Player } from '../src/index.ts';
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

test('a legacy full-PPR average never replaces a missing league average or changes another player’s FPPG', () => {
  const { rules } = createFixtureLeague();
  const legacy = sample('QB', undefined, 23);
  const wr = sample('WR', { games: 2, stats: { receptions: 4 } }, 2);
  assert.deepEqual(draftRates({ players: [legacy, wr], rules }), { basis: 'league', rates: new Map([['WR', 1]]) });
  assert.deepEqual(draftRates({ players: [legacy], rules }), { basis: 'missing', rates: new Map() });
});

test('whole yards truncate toward zero per game and missing game logs only affect players who need them', () => {
  const { rules } = createFixtureLeague();
  rules.fractionalYardage = false;
  const players = [
    sample('WR', { games: 2, stats: { receivingYards: 28 }, lines: [{ receivingYards: 19 }, { receivingYards: 9 }] }),
    sample('RB', { games: 2, stats: { rushingYards: -18 }, lines: [{ rushingYards: -9 }, { rushingYards: -9 }] }),
    sample('TE', { games: 2, stats: { receptions: 4, receivingYards: 28 } }, 3.4),
    sample('DEF', { games: 2, stats: { sacks: 5 } }),
    sample('K', { games: 2, stats: { fieldGoals: 3 } }),
  ];
  const rates = () => Object.fromEntries(draftRates({ players, rules }).rates);
  assert.deepEqual(rates(), { WR: 0.5, RB: 0, DEF: 2.5, K: 4.5 });
  for (const key of ['passingYards', 'rushingYards', 'receivingYards'] as const) rules.scoring.base[key].enabled = false;
  assert.equal(rates().TE, 1);
  rules.scoring.positions.TE = { receivingYards: { ...rules.scoring.base.receivingYards, enabled: true } };
  assert.equal(rates().TE, undefined);
});

test('win bonuses distinguish a known loss from an unknown result and honor position overrides', () => {
  const { rules } = createFixtureLeague();
  const { base, positions } = rules.scoring;
  positions.QB = { nflTeamWins: { ...base.nflTeamWins, enabled: true } };
  const qb = sample('QB', { games: 2, stats: { passingYards: 500 },
    lines: [{ passingYards: 300, nflTeamWins: 1 }, { passingYards: 200, nflTeamWins: 0 }] }, 20);
  const players = [qb, sample('TE', { games: 2, stats: { receptions: 4 } }, 2)];
  const rates = () => Object.fromEntries(draftRates({ players, rules }).rates);
  assert.deepEqual(rates(), { QB: 12.5, TE: 1 });
  delete qb.regularSeason!.lines![1].nflTeamWins;
  assert.deepEqual(rates(), { TE: 1 });
  delete qb.regularSeason!.lines;
  assert.deepEqual(rates(), { TE: 1 });
  base.nflTeamWins.enabled = true;
  positions.QB.nflTeamWins!.enabled = false;
  assert.deepEqual(rates(), { QB: 10 });
});

test('a historical game matches live scoring for a credited win, whole yards and a position override', () => {
  const state = createFixtureLeague();
  state.rules.fractionalYardage = false;
  const { base, positions } = state.rules.scoring;
  base.nflTeamWins.enabled = true;
  positions.WR = { receptions: { ...base.receptions, value: 0.75 } };
  const stats = { receivingYards: 39, receptions: 2 };
  const wr = sample('WR', { games: 1, stats, lines: [{ ...stats, nflTeamWins: 1 }] }, 5.9);
  state.players.push(wr);
  state.games = [{ id: 'g', round: 1, nflTeams: ['BUF', 'BAL'], startsAt: 1, status: 'final', winner: 'BUF', sourceRevision: 1 }];
  state.stats = [{ gameId: 'g', playerId: wr.id, sourceRevision: 1, stats, winBonusEligible: true }];
  const score = scorePlayer(state, wr.id);
  assert.equal(score.total, 9.5);
  assert.equal(draftRates(state).rates.get(wr.id), score.total);
});

test('FPPG rounds each game to cents before averaging and rounding to one decimal', () => {
  const { rules } = createFixtureLeague();
  rules.scoring.base.receptions.value = 0.045;
  rules.scoring.base.fumblesLost.value = -0.045;
  const players = [
    sample('WR', { games: 2, stats: { receptions: 2 }, lines: [{ receptions: 1 }, { receptions: 1 }] }),
    sample('RB', { games: 2, stats: { fumblesLost: 2 }, lines: [{ fumblesLost: 1 }, { fumblesLost: 1 }] }),
  ];
  assert.deepEqual(Object.fromEntries(draftRates({ players, rules }).rates), { WR: 0.1, RB: -0.1 });
  for (const p of players) delete p.regularSeason!.lines;
  assert.equal(draftRates({ players, rules }).basis, 'missing');
});

test('recent form scores the last three appearances in week order, skipping gaps but retaining zeros', () => {
  const { rules } = createFixtureLeague();
  const { base, positions } = rules.scoring;
  rules.fractionalYardage = false;
  base.nflTeamWins.enabled = true;
  positions.WR = { receptions: { ...base.receptions, value: 1.5 } };
  const player = sample('WR', { games: 4, weeks: [4, 8, 11, 12],
    stats: { receptions: 11, receivingYards: 28, fumblesLost: 1 }, lines: [
      { receptions: 10 }, { receptions: 1, receivingYards: 19, nflTeamWins: 1 },
      { receivingYards: 9, nflTeamWins: 0 }, { fumblesLost: 1, nflTeamWins: 0 },
    ] });
  // An unknown bonus in week 4 affects the season, not this sample.
  assert.equal(draftRates({ players: [player], rules }).rates.size, 0);
  assert.deepEqual(recentForm(player, rules), { average: 1.8,
    games: [{ week: 8, points: 7.5 }, { week: 11, points: 0 }, { week: 12, points: -2 }] });
  delete player.regularSeason!.lines![1].nflTeamWins;
  assert.equal(recentForm(player, rules), undefined);
  positions.WR.nflTeamWins = { ...base.nflTeamWins, enabled: false };
  assert.equal(recentForm(player, rules)?.average, 0.2);
});

test('one and two game samples use FPPG rounding and never infer weeks from array order', () => {
  const { rules } = createFixtureLeague();
  rules.scoring.base.fumblesLost.value = -0.045;
  for (const weeks of [[8], [8, 18]]) {
    const player = sample('RB', { games: weeks.length, weeks, stats: { fumblesLost: weeks.length },
      lines: weeks.map(() => ({ fumblesLost: 1 })) });
    const form = recentForm(player, rules);
    assert.deepEqual(form, { average: -0.1, games: weeks.map(week => ({ week, points: -0.05 })) });
    assert.equal(form?.average, draftRates({ players: [player], rules }).rates.get(player.id));
    delete player.regularSeason!.weeks;
    assert.equal(recentForm(player, rules), undefined);
  }
  assert.equal(recentForm(sample('QB'), rules), undefined);
  assert.equal(recentForm(sample('DEF', { games: 2, stats: { sacks: 1 } }), rules), undefined);
});

test('season stats survive practice restoration and malformed data is rejected at both entry points', () => {
  const teams = (['AFC', 'NFC'] as const).flatMap(conference =>
    Array.from({ length: 7 }, (_, i) => ({ conference, code: conference[0] + i, name: conference + i, seed: i + 1 })));
  const field: NflField = { season: 2026, asOf: 1, source: 'Test', projected: true, teams,
    players: createFixtureLeague().players.map((p, i) => ({ ...p, fixture: false, nflTeam: teams[i % teams.length].code })) };
  field.players[0].regularSeason = { games: 18, stats: { rushingYards: -18 },
    weeks: Array.from({ length: 18 }, (_, i) => i + 1),
    lines: Array.from({ length: 18 }, (_, i) => ({ rushingYards: -1, nflTeamWins: i % 2 })) };
  const serialized = savePractice(startPractice({ teams: 1, seat: 1, seed: 1 }, field));
  const restored = restorePractice(serialized)!;
  assert.deepEqual(restored.state.players[0].regularSeason, field.players[0].regularSeason);
  assert.equal(draftRates(restored.state).rates.get(field.players[0].id), -0.1);
  assert.deepEqual(recentForm(restored.state.players[0], restored.state.rules)?.games.map(g => g.week), [16, 17, 18]);
  const saved = JSON.parse(serialized);
  for (const bad of [null, { games: 0, stats: {} }, { games: 19, stats: {} }, { games: 2.5, stats: {} },
    { games: 2, stats: [] }, { games: 2, stats: {}, extra: true },
    { games: 2, stats: {}, weeks: [1, 2] },
    ...[null, {}, [], [2], [1, 2, 3], [1, 1], [12, 11], [0, 2], [1, 19], [1, 1.5], ['1', 2]]
      .map(weeks => ({ games: 2, stats: {}, lines: [{}, {}], weeks })),
    { games: 2, stats: { receptions: 3 }, lines: [{ receptions: 1 }, {}] },
    ...[{}, [{}], [{}, {}, {}], [null, {}], [[], {}], [{ rushingYards: 1 }, {}], [{ nflTeamWins: 2 }, {}],
      [{ nflTeamWins: -1 }, {}], [{ nflTeamWins: true }, {}], [{ unknown: 0 }, {}],
      [{ receptions: -1 }, { receptions: 1 }], [{ rushingYards: 1.5 }, { rushingYards: -1.5 }]]
      .map(lines => ({ games: 2, stats: {}, lines })),
    ...[{ receptions: -1 }, { receptions: '1' }, { rushingYards: 1.5 }, { nflTeamWins: 1 }, { unknown: 3 }]
      .map(stats => ({ games: 2, stats }))]) {
    saved.field.players[0].regularSeason = bad;
    assert.equal(restorePractice(JSON.stringify(saved)), null);
    assert.throws(() => createNflLeague({ id: 'league', name: 'Snow', managerNames: ['A', 'B'], field: saved.field, now: 2 }),
      { code: 'INVALID_FIELD' });
  }
});
