import assert from 'node:assert/strict';
import test from 'node:test';
import { createNflLeague } from '@howieszn/domain';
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
  league.players.forEach((p, i) => {
    assert.equal(p.rank, i + 1);
    assert.match(p.id, p.position === 'DEF' ? /^def-[A-Z]{2,3}$/ : /^espn-\d+$/);
    assert.doesNotMatch(p.name, /^Sample/);
    assert.ok(p.pprPerGame === undefined || Number.isFinite(p.pprPerGame));
  });
  field.players.length = 0;
  assert.deepEqual(fallbackField().players, league.players);
});
