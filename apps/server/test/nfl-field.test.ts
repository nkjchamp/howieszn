import assert from 'node:assert/strict';
import test from 'node:test';
import { createNflLeague, draftRates, recentForm } from '@howieszn/domain';
import { fallbackField, fetchField } from '../src/nfl-field.ts';

function feeds() {
  const afc = 'DEN NE JAX PIT HOU BUF LAC IND BAL MIA CIN KC CLE LV NYJ TEN'.split(' ');
  const nfc = 'SEA CHI PHI CAR LAR SF WSH GB MIN DET TB ATL DAL NO NYG ARI'.split(' ');
  const standings = {
    season: { year: 2026 },
    children: [afc, nfc].map((codes, i) => ({
      abbreviation: i ? 'NFC' : 'AFC',
      standings: {
        season: 2026, seasonType: 2,
        entries: codes.map((abbreviation, index) => ({
          team: { abbreviation, displayName: abbreviation + ' Club' },
          stats: [
            { name: 'playoffSeed', value: index + 1 },
            { name: 'wins', value: 16 - index },
            { name: 'losses', value: index },
            { name: 'ties', value: 1 },
          ],
        })).reverse(),
      },
    })),
  };
  const rosters = ['season,team,status,position,espn_id,gsis_id,full_name'];
  const players = ['season,player_id,season_type,fantasy_points_ppr,pat_made,fg_made,games'];
  const teams = ['season,team,season_type,def_sacks,def_interceptions,def_tds,games'];
  let id = 0;
  for (const code of [...afc, ...nfc]) {
    const team = code === 'WSH' ? 'WAS' : code === 'LAR' ? 'LA' : code;
    teams.push('2026,' + team + ',REG,21,12,1,17');
    for (const pos of ['QB', 'WR', 'WR', 'RB', 'RB', 'TE', 'TE', 'K']) {
      id++;
      rosters.push(`2026,${team},ACT,${pos},${id},player-${id},"Name, ${id}"`);
      players.push(`2026,player-${id},REG,180,32,20,${id === 1 ? 18 : 17}`);
    }
  }
  rosters.push('2026,DEN,INA,WR,777,player-777,Inactive', '2026,DEN,CUT,RB,778,player-778,Released',
    '2026,DEN,RES,QB,779,player-779,Reserve', '2026,DEN,DEV,TE,780,player-780,Practice');
  players.push('2026,player-777,REG,255,0,0,12');
  const request: typeof fetch = async input => {
    const url = String(input);
    if (url.endsWith('/standings?season=2026')) return new Response(JSON.stringify(standings));
    if (url.endsWith('/rosters/roster_2026.csv')) return new Response(rosters.join('\r\n'));
    if (url.endsWith('/stats_player/stats_player_reg_2026.csv')) return new Response(players.join('\n'));
    if (url.endsWith('/stats_team/stats_team_reg_2026.csv')) return new Response(teams.join('\n'));
    throw new Error('Unexpected NFL source ' + url);
  };
  return { standings, rosters, teams, players, request };
}

test('the 14-team field uses seeded standings, stable box score IDs and full-season reference stats', async () => {
  const { standings, request } = feeds();
  const field = await fetchField(2026, request);
  assert.equal(field.projected, false);
  assert.deepEqual(field.teams.map(t => t.code), 'DEN NE JAX PIT HOU BUF LAC SEA CHI PHI CAR LAR SF WSH'.split(' '));
  assert.deepEqual(field.teams.filter(t => t.seed === 1).map(t => t.code), ['DEN', 'SEA']);
  assert.deepEqual(field.players.find(p => p.id === 'espn-1'), {
    fixture: false, id: 'espn-1', name: 'Name, 1', position: 'QB', nflTeam: 'DEN', pprPerGame: 10, rank: 1,
  });
  assert.equal(field.players.find(p => p.id === 'espn-8')?.pprPerGame, 5.4);
  assert.equal(field.players.find(p => p.id === 'def-WSH')?.pprPerGame, 3);
  assert.equal(field.players.at(-1)?.id, 'espn-777');
  assert.equal(field.players.at(-1)?.inactive, true);
  assert.equal(field.players.length, 14 * 9 + 1);
  standings.children[0].standings.entries[0].stats[3].value = 0;
  assert.equal((await fetchField(2026, request)).projected, true, 'even one unfinished season record keeps the field projected');
});

function withTotals() {
  const source = feeds();
  const { players } = source;
  players[0] += ',passing_yards,passing_tds,passing_interceptions,rushing_yards,rushing_tds,receptions,receiving_yards,receiving_tds,sack_fumbles_lost,rushing_fumbles_lost,receiving_fumbles_lost';
  for (let i = 1; i < players.length; i++) {
    players[i] = players[i].replace(',32,20,', i % 8 === 0 ? ',32,20,' : ',0,0,') + ',0,0,0,0,0,0,0,0,0,0,0';
  }
  return source;
}

test('league scoring inputs use regular-season totals and games without changing rank or full-PPR reference', async () => {
  const { players, rosters, request } = withTotals();
  players[1] = '2026,player-1,REG,180,0,0,18,3000,24,8,-9,4,1,16,1,1,2,3';
  players[2] = '2026,player-2,REG,180,0,0,12,0,0,0,0,0,60,900,5,0,0,0';
  players[3] = '2026,player-3,REG,0,0,0,2,0,0,0,0,0,0,0,0,0,0,0';
  rosters.push('2026,DEN,ACT,RB,800,missing,No production');
  const field = await fetchField(2026, request);
  const player = (id: string) => field.players.find(p => p.id === id)!;
  assert.deepEqual(player('espn-1').regularSeason, {
    games: 18, stats: {
      passingYards: 3000, passingTouchdowns: 24, interceptions: 8, rushingYards: -9, rushingTouchdowns: 4,
      receptions: 1, receivingYards: 16, receivingTouchdowns: 1, fumblesLost: 6,
    },
  });
  assert.deepEqual(player('espn-8').regularSeason, { games: 17, stats: { extraPoints: 32, fieldGoals: 20 } });
  assert.deepEqual(player('def-WSH').regularSeason, { games: 17, stats: { sacks: 21, defensiveInterceptions: 12, defensiveTouchdowns: 1 } });
  assert.deepEqual(player('espn-3').regularSeason, { games: 2, stats: {} });
  assert.equal(player('espn-800').pprPerGame, undefined);
  assert.equal(player('espn-800').regularSeason, undefined);
  const league = createNflLeague({ field, id: 'test', name: 'Test', managerNames: ['A', 'B'], now: 0 });
  const { basis, rates } = draftRates(league);
  assert.equal(basis, 'league');
  assert.equal(rates.get('espn-2'), 12.5); // 60 half-point catches, 900 yards, 5 TDs over 12 games.
  assert.equal(rates.get('espn-3'), 0);
  assert.equal(rates.has('espn-800'), false);
  assert.equal(rates.get('espn-8'), 5.4);
  assert.equal(rates.get('def-WSH'), 3);
  assert.equal(player('espn-1').rank, 1);
  assert.equal(player('espn-2').pprPerGame, 15);
});

test('incomplete scoring inputs leave only the affected league average blank', async () => {
  for (const invalid of ['', ' ', 'NaN', '-3', '0.5']) {
    const { players, request } = withTotals();
    players[1] = players[1].slice(0, -1) + invalid;
    const field = await fetchField(2026, request);
    const first = field.players.find(p => p.id === 'espn-1')!;
    assert.equal(first.regularSeason, undefined);
    assert.equal(first.pprPerGame, 10);
    const league = createNflLeague({ field, id: 'test', name: 'Test', managerNames: ['A', 'B'], now: 0 });
    const { basis, rates } = draftRates(league);
    assert.equal(basis, 'league');
    assert.equal(rates.has(first.id), false);
    assert.equal(rates.get('espn-2'), 0);
  }
  const missingReference = feeds();
  missingReference.players[1] = missingReference.players[1].replace(',180,', ',,');
  await assert.rejects(fetchField(2026, missingReference.request), /production/);
});

test('reject invalid responses without publishing an incomplete or mismatched player pool', async () => {
  const invalidSeeds = feeds();
  invalidSeeds.standings.children[1].standings.entries[0].stats[0].value = 1;
  await assert.rejects(fetchField(2026, invalidSeeds.request), /standings/);
  const wrongSeason = feeds();
  wrongSeason.standings.season.year = 2025;
  await assert.rejects(fetchField(2026, wrongSeason.request), /season/);
  const noRosters = feeds();
  noRosters.rosters.length = 5;
  await assert.rejects(fetchField(2026, noRosters.request), /roster/);
  const duplicatePlayer = feeds();
  duplicatePlayer.rosters.push(duplicatePlayer.rosters[1]);
  await assert.rejects(fetchField(2026, duplicatePlayer.request), /Duplicate/);
  const truncated = feeds();
  truncated.teams[1] = '2026,DEN,REG';
  await assert.rejects(fetchField(2026, truncated.request), /row/);
  await assert.rejects(fetchField(2026, async () => new Response('offline', { status: 503 })), /unavailable/);
});

test('the dated offline field is a full draft pool, including fourteen defenses and no sample players', () => {
  const field = fallbackField();
  const league = createNflLeague({
    field, id: 'snap', name: 'Offline pool', managerNames: ['One', 'Two'], now: Date.now(),
  });
  assert.equal(league.players.filter(p => p.position === 'DEF').length, 14);
  assert.equal(draftRates(league).basis, 'league');
  league.rules.fractionalYardage = false;
  league.rules.scoring.base.nflTeamWins.enabled = true;
  assert.equal(draftRates(league).rates.size, field.players.filter(p => !!p.regularSeason).length);
  league.players.forEach((p, i) => {
    assert.equal(p.rank, i + 1);
    assert.match(p.id, p.position === 'DEF' ? /^def-[A-Z]{2,3}$/ : /^espn-\d+$/);
    assert.doesNotMatch(p.name, /^Sample/);
    assert.ok(p.pprPerGame === undefined || Number.isFinite(p.pprPerGame));
    assert.equal(Boolean(p.regularSeason), p.pprPerGame !== undefined);
    if (p.regularSeason) assert.equal(recentForm(p, league.rules)?.games.length, Math.min(3, p.regularSeason.games));
  });
  field.players.length = 0;
  assert.deepEqual(fallbackField().players, league.players);
});

function history() {
  const source = withTotals();
  const { players, teams } = source;
  players[2] = '2026,player-2,REG,18,0,0,5,0,0,0,0,0,2,28,0,0,0,0';
  players[0] += ',fumbles_lost_total';
  for (let i = 1; i < players.length; i++) players[i] += i === 2 ? ',1' : ',0';
  teams[1] = '2026,DEN,REG,2,0,0,2';
  const weekly = [
    players[0] + ',game_id,team,attempts,sacks_suffered,carries,targets,fumbles_total,fg_att,pat_att,kickoff_returns,punt_returns',
    // Player now in Denver played the opener for LA. A return fumble counts, too.
    '2026,player-2,REG,0,0,0,1,0,0,0,0,0,1,19,0,0,0,0,1,g1,LA,0,0,0,2,1,0,0,1,0',
    '2026,player-2,REG,0,0,0,1,0,0,0,0,0,1,9,0,0,0,0,0,g2,DEN,0,0,0,1,0,0,0,0,0',
    '2026,player-2,REG,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,g3,DEN,0,0,0,1,0,0,0,0,0',
    '2026,player-2,REG,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,g4,DEN,0,0,0,0,0,0,0,0,0',
    '2026,player-2,REG,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,g5,DEN,0,0,0,0,0,0,0,0,1',
    '2026,player-2,POST,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,g6,DEN,0,0,0,0,0,0,0,0,1',
  ];
  const defenses = [
    'season,game_id,team,season_type,def_sacks,def_interceptions,def_tds',
    '2026,g1,DEN,REG,1,0,0', '2026,g3,DEN,REG,1,0,0',
  ];
  const schedule = ['season,game_type,game_id,home_team,away_team,home_score,away_score',
    '2025,REG,g1,DEN,LAR,21,0', '2026,REG,g1,DEN,LAR,10,21', '2026,REG,g2,DEN,WAS,14,14',
    '2026,REG,g3,KC,DEN,0,7', '2026,REG,g4,DEN,BUF,14,7', '2026,REG,g5,DEN,PIT,20,10'];
  const request: typeof fetch = async input => {
    const url = String(input);
    if (url.endsWith('/stats_player_week_2026.csv')) return new Response(weekly.join('\n'));
    if (url.endsWith('/stats_team_week_2026.csv')) return new Response(defenses.join('\n'));
    if (url.endsWith('/games.csv')) return new Response(schedule.join('\n'));
    return source.request(input);
  };
  return { weekly, defenses, schedule, request };
}

test('weekly FPPG follows trades, target-only games, return fumbles, ties, team defense and recorded zeros', async () => {
  const field = await fetchField(2026, history().request);
  const wr = field.players.find(p => p.id === 'espn-2')!;
  assert.equal(wr.regularSeason?.stats.fumblesLost, 1);
  assert.deepEqual(wr.regularSeason?.lines?.map(row => row.nflTeamWins), [1, 0, 1, 0, 1]);
  const league = createNflLeague({ field, id: 'test', name: 'Test', managerNames: ['A', 'B'], now: 0 });
  league.rules.fractionalYardage = false;
  league.rules.scoring.base.nflTeamWins.enabled = true;
  const { rates } = draftRates(league);
  assert.equal(rates.get(wr.id), 3); // (1 whole yardage pt + 1 reception pt − 2 lost fumble pts + 15 win pts) / 5
  assert.equal(rates.get('def-DEN'), 3.5);
});

test('an unknown win or partial weekly feed never substitutes a provider average or changes the draft pool', async () => {
  for (const kind of ['unplayed', 'missing', 'duplicate', 'mismatch', 'malformed']) {
    const { schedule, weekly, request } = history();
    if (kind === 'unplayed') schedule[2] = '2026,REG,g1,DEN,LAR,,';
    if (kind === 'missing') weekly.splice(1, 1);
    if (kind === 'duplicate') weekly[1] = weekly[1].replace('g1', 'g2');
    if (kind === 'mismatch') weekly[1] = weekly[1].replace(',19,', ',18,');
    if (kind === 'malformed') weekly[1] = '2026,partial';
    const field = await fetchField(2026, request);
    const league = createNflLeague({ field, id: 'test', name: 'Test', managerNames: ['A', 'B'], now: 0 });
    assert.equal(league.players.length, 14 * 9 + 1);
    assert.equal(draftRates(league).rates.get('espn-2'), 0.4);
    league.rules.fractionalYardage = false;
    assert.equal(draftRates(league).rates.get('espn-2'), kind === 'unplayed' ? 0 : undefined);
    league.rules.scoring.base.nflTeamWins.enabled = true;
    const { rates } = draftRates(league);
    assert.equal(rates.has('espn-2'), false);
    assert.equal(rates.has('def-DEN'), kind !== 'unplayed');
  }
});

test('weekly research sorts athlete and defense games by actual regular-season week, including trades and byes', async () => {
  const { weekly, defenses, request } = history();
  [0, 1, 3, 4, 5, 7, 19].forEach((week, i) => { weekly[i] += ',' + (week || 'week'); });
  [weekly[1], weekly[4]] = [weekly[4], weekly[1]];
  defenses[0] += ',week';
  defenses[1] += ',1';
  defenses[2] += ',4';
  [defenses[1], defenses[2]] = [defenses[2], defenses[1]];
  const field = await fetchField(2026, request);
  const wr = field.players.find(p => p.id === 'espn-2')!;
  const defense = field.players.find(p => p.id === 'def-DEN')!;
  const league = createNflLeague({ field, id: 'test', name: 'Test', managerNames: ['A', 'B'], now: 0 });
  league.rules.scoring.base.nflTeamWins.enabled = true;
  assert.deepEqual(wr.regularSeason?.weeks, [1, 3, 4, 5, 7]);
  assert.deepEqual(recentForm(wr, league.rules), { average: 3.3,
    games: [{ week: 4, points: 5 }, { week: 5, points: 0 }, { week: 7, points: 5 }] });
  assert.deepEqual(recentForm(defense, league.rules), { average: 3.5, games: [{ week: 1, points: 1 }, { week: 4, points: 6 }] });
});

test('missing or unreliable week numbers suppress recent form without dropping valid season rates', async () => {
  for (const last of [undefined, '', '0', '3', '12.2', '19']) {
    const { weekly, request } = history();
    if (last !== undefined) [0, 1, 3, 4, 5, last, 19].forEach((week, i) => { weekly[i] += ',' + (i ? week : 'week'); });
    const field = await fetchField(2026, request);
    const wr = field.players.find(p => p.id === 'espn-2')!;
    const league = createNflLeague({ field, id: 'test', name: 'Test', managerNames: ['A', 'B'], now: 0 });
    league.rules.scoring.base.nflTeamWins.enabled = true;
    assert.equal(recentForm(wr, league.rules), undefined);
    assert.equal(draftRates(league).rates.get(wr.id), 3.4);
  }
});
