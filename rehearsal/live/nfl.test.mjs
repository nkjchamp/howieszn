import test from 'node:test';
import assert from 'node:assert/strict';
import { createProvider } from './nfl.mjs';
import { kicking, offense } from '../../apps/server/src/nfl-production.ts';
import { defaultScoring as customRules } from './scoring.mjs';

const afc = 'DEN NE JAX PIT HOU BUF LAC IND BAL MIA CIN KC CLE LV NYJ TEN'.split(' ');
const nfc = 'SEA CHI PHI CAR LAR SF WSH GB MIN DET TB ATL DAL NO NYG ARI'.split(' ');
const clubs = [...afc, ...nfc];
const json = data => new Response(JSON.stringify(data));
const start = Date.UTC(2026, 11, 27);

function tables(weekly = false) {
  const field = weekly ? ',week' : '';
  const rosters = ['season,team,status,position,espn_id,gsis_id,full_name' + field];
  const players = ['season,player_id,season_type,fantasy_points_ppr,receptions,games' + field];
  let id = 0;
  for (const club of clubs) {
    const code = club === 'WSH' ? 'WAS' : club === 'LAR' ? 'LA' : club;
    for (const pos of ['QB', 'WR', 'WR', 'RB', 'RB', 'TE', 'TE', 'QB']) {
      id++;
      rosters.push('2026,' + code + ',ACT,' + pos + ',' + id + ',p' + id + ',"Name, ' + id + '"' + (weekly ? ',16' : ''));
      players.push('2026,p' + id + ',REG,' + (id === 2 ? 200 : 150) + ',20,10' + (weekly ? ',16' : ''));
    }
  }
  rosters.push('2026,DEN,INA,WR,501,p501,Reserve' + (weekly ? ',16' : ''));
  rosters.push('2026,DEN,CUT,RB,502,p502,Released' + (weekly ? ',16' : ''));
  if (weekly) rosters.push('2026,DEN,ACT,WR,999,p999,Incomplete update,17');
  return [rosters.join('\n'), players.join('\n')];
}

test('draft pool covers all 32 clubs with linked ESPN IDs, half-PPR production and weekly backup', async () => {
  for (const weekly of [false, true]) {
    const [rosters, players] = tables(weekly);
    let hits = 0;
    const provider = createProvider({ request: async (url, { signal }) => {
      hits++;
      assert.ok(signal instanceof AbortSignal);
      if (weekly && !url.includes('weekly_') && !url.includes('_week_')) return new Response('', { status: 503 });
      return new Response(url.includes('roster') ? rosters : players);
    } });
    const [pool, again] = await Promise.all([provider.fetchPool(), provider.fetchPool()]);
    assert.equal(pool, again);
    assert.equal(hits, weekly ? 5 : 3);
    assert.equal(new Set(pool.map(p => p.team)).size, 32);
    assert.ok(pool.some(p => p.team === 'WSH'));
    assert.ok(pool.some(p => p.team === 'LAR'));
    assert.equal(pool.length, 257 + 32);
    assert.equal(pool.filter(p => p.position === 'K').length, 0);
    assert.ok(pool.filter(p => p.position === 'DEF').every(p => p.average === null));
    assert.deepEqual(pool[0], {
      id: 'espn-2', team: 'DEN', name: 'Name, 2', position: 'WR',
      rank: 1, average: weekly ? 190 : 19, inactive: false,
    });
    assert.equal(pool.at(-1).id, 'espn-501');
    assert.equal(pool.at(-1).inactive, true);
    assert.equal(pool.at(-1).average, null);
  }
});

function specialists(weekly = false) {
  const [rosters, players] = tables(weekly);
  const week = weekly ? ',16' : '';
  const names = [rosters,
    '2026,WAS,ACT,K,10003,k1,Starter' + week,
    '2026,LA,INA,K,10013,k2,Reserve' + week,
    '2026,DEN,CUT,K,10023,k3,Released' + week,
    '2026,SEA,ACT,K,10033,k4,New signing' + week,
  ];
  const stats = players.split('\n').map((r, i) => r + (i ? ',WR,0,0' : ',position,pat_made,fg_made'));
  stats.push('2026,k1,REG,0,0,10' + week + ',K,25,23', '2026,k2,REG,0,0,3' + week + ',K,0,0');
  if (weekly) stats.push('2026,k1,REG,0,0,1,15,K,1,1');
  return [names.join('\n'), stats.join('\n')];
}

test('kicker and defense IDs use ESPN conventions and season rates count made kicks and defensive totals', async () => {
  for (const weekly of [false, true]) {
    const [rosters, players] = specialists(weekly);
    const teams = [
      'season,team,season_type,games,def_sacks,def_interceptions,def_tds',
      '2026,WAS,REG,10,22,8,1',
      '2026,LA,REG,3,0,0,0',
      '2026,BUF,POST,1,5,1,1',
    ].join('\n');
    const provider = createProvider({ request: async url => {
      if (url.includes('stats_team/')) return new Response(teams);
      if (weekly && !url.includes('weekly_') && !url.includes('_week_')) return new Response('', { status: 503 });
      return new Response(url.includes('roster') ? rosters : players);
    } });
    const pool = await provider.fetchPool();
    const byId = new Map(pool.map(p => [p.id, p]));
    assert.equal(byId.size, pool.length);
    assert.equal(pool.length, 257 + 3 + 32);
    assert.equal(byId.get('espn-10003').position, 'K');
    assert.equal(byId.get('espn-10003').team, 'WSH');
    assert.equal(byId.get('espn-10003').average, weekly ? 49 : 9.4);
    assert.equal(byId.get('espn-10013').team, 'LAR');
    assert.equal(byId.get('espn-10013').inactive, true);
    assert.equal(byId.get('espn-10013').average, 0);
    assert.ok(!byId.has('espn-10023'));
    assert.equal(byId.get('espn-10033').average, null);
    for (const team of clubs) {
      const def = byId.get('def-' + team);
      assert.equal(def.name, team + ' Defense');
      assert.equal(def.position, 'DEF');
      assert.equal(def.team, team);
      assert.equal(def.inactive, false);
      assert.equal(def.average, team === 'WSH' ? 4.4 : team === 'LAR' ? 0 : null);
    }
    assert.ok(byId.get('espn-10003').rank < byId.get('def-WSH').rank);
  }
});

test('missing rankings, malformed specialist totals and conflicting kicker IDs preserve playable rosters', async () => {
  const [rosters, players] = specialists();
  const mixed = [rosters,
    '2026,ARI,ACT,K,2,k5,Conflicting with WR',
    '2026,DEN,ACT,K,999,k6,First',
    '2026,CIN,ACT,K,999,k6,Second',
  ].join('\n');
  for (const unavailable of [true, false]) {
    const { fetchPool } = createProvider({ request: async url => {
      if (url.includes('stats_team/')) {
        if (unavailable) throw Error('Team stats offline');
        return new Response('season,team,season_type,games,def_sacks,def_interceptions,def_tds\n' +
          '2026,WAS,REG,10,22,,1\n2026,BUF,REG,10,2,0,-1\n2026,LA,REG,1,2,0,0\n2026,LAR,REG,1,2,0,0');
      }
      return new Response(url.includes('roster') ? mixed : players.replace(',K,25,23', ',K,,23'));
    } });
    const pool = await fetchPool();
    assert.equal(pool.filter(p => p.position === 'DEF').length, 32);
    assert.ok(pool.filter(p => p.position === 'DEF').every(p => p.average === null));
    assert.equal(pool.filter(p => p.position === 'K').length, 3);
    assert.equal(pool.find(p => p.id === 'espn-10003').average, null);
    assert.equal(pool.find(p => p.id === 'espn-2').position, 'WR');
    assert.equal(pool.find(p => p.id === 'espn-2').average, 19);
    assert.ok(!pool.some(p => p.id === 'espn-999'));
  }
});

test('a failed provider cannot substitute rehearsal players or a partial league', async () => {
  const [rosters, players] = tables();
  const provider = createProvider({ request: async url => new Response(url.includes('roster') ?
    rosters.replaceAll('2026,DEN,', '2026,FA,') : players) });
  await assert.rejects(provider.fetchPool());
  await assert.rejects(createProvider({ request: async () => { throw Error('Offline'); } }).fetchWeek(17));
});

// Season totals and individual stat lines deliberately differ from the
// provider's precomputed fantasy numbers, which apply only to the base pool.
function scoringFeed({ missingLogs = false, missingResults = false } = {}) {
  const [rosters] = specialists();
  const keys = [...Object.keys(offense), ...Object.keys(kicking)];
  const counts = stats => keys.map(key => stats[key] ?? 0).join(',');
  const players = ['season,player_id,season_type,games,position,fantasy_points_ppr,' + keys.join(',')];
  for (let i = 1; i <= 256; i++) {
    const line = i === 1 ? { passing_yards: 620 } : i === 2 ? { receiving_yards: 200, receptions: 20 } : {};
    players.push('2026,p' + i + ',REG,2,' + (i === 1 ? 'QB' : 'WR') + ',' + (i === 1 ? 90 : i === 2 ? 30 : 0) + ',' + counts(line));
  }
  players.push('2026,k1,REG,2,K,0,' + counts({ fg_made: 2, pat_made: 2 }));
  const weekly = ['season,season_type,week,game_id,team,player_id,targets,' + keys.join(',')];
  for (const week of [1, 2]) {
    weekly.push('2026,REG,' + week + ',g' + week + ',DEN,p1,0,' + counts({ passing_yards: 310 }));
    // This player was on NE during DEN's win, then moved to DEN for a tie.
    weekly.push('2026,REG,' + week + ',g' + week + (week === 1 ? ',NE' : ',DEN') + ',p2,10,' +
      counts({ receptions: 10, receiving_yards: week === 1 ? 109 : 91 }));
    weekly.push('2026,REG,' + week + ',g' + week + ',DEN,p3,1,' + counts({}));
    weekly.push('2026,REG,' + week + ',k' + week + ',WAS,k1,0,' + counts({ fg_made: 1, pat_made: 1 }));
  }
  const teams = 'season,team,season_type,games,def_sacks,def_interceptions,def_tds\n2026,DEN,REG,2,2,1,0';
  const teamWeeks = 'season,season_type,week,game_id,team,def_sacks,def_interceptions,def_tds\n' +
    '2026,REG,1,g1,DEN,1,1,0\n2026,REG,2,g2,DEN,1,0,0';
  const results = 'season,game_id,game_type,home_team,away_team,home_score,away_score\n' +
    '2026,g1,REG,DEN,NE,14,7\n2026,g2,REG,NE,DEN,7,7\n2026,k1,REG,WAS,LA,21,14\n2026,k2,REG,LA,WAS,14,7';
  const hits = [];
  const api = createProvider({ request: async url => {
    hits.push(url);
    if (url.endsWith('games.csv')) {
      if (missingResults) throw Error('Results unavailable');
      return new Response(results);
    }
    if (url.includes('rosters/')) return new Response(rosters);
    const games = url.includes('_week_');
    if (missingLogs && games) return new Response('', { status: 503 });
    if (url.includes('stats_team/')) return new Response(games ? teamWeeks : teams);
    return new Response((games ? weekly : players).join('\n'));
  } });
  return { ...api, hits };
}

const findPlayer = (pool, id) => pool.find(p => p.id === id);

test('custom season totals rerank fresh copies with position overrides, no leaked history or provider averages', async () => {
  const { fetchPool, hits } = scoringFeed();
  const reference = await fetchPool();
  const rules = customRules();
  rules.positions.WR = { receptions: { ...rules.base.receptions, value: 2 } };
  rules.base.fieldGoals.value = 5;
  rules.base.sacks.value = 3;
  const pool = await fetchPool(rules);
  assert.equal(hits.length, 3);
  assert.equal(reference[0].id, 'espn-1');
  assert.equal(reference[0].average, 45);
  assert.equal(pool[0].id, 'espn-2');
  assert.equal(pool[0].average, 30);
  assert.equal(findPlayer(pool, 'espn-1').average, 12.4);
  assert.equal(findPlayer(pool, 'espn-10003').average, 6);
  assert.equal(findPlayer(pool, 'def-DEN').average, 4);
  assert.equal(findPlayer(pool, 'espn-3').average, 0);
  assert.equal(findPlayer(pool, 'def-NE').average, null);
  assert.deepEqual(Object.keys(pool[0]).sort(), Object.keys(reference[0]).sort());
  assert.ok(pool.every((p, i) => p.rank === i + 1));
  pool[0].average = -1;
  assert.equal((await fetchPool(rules))[0].average, 30);
  assert.equal(await fetchPool(), reference);
  assert.equal(findPlayer(reference, 'espn-2').average, 10);
});

test('weekly custom ranking shares logs across leagues and verifies the participant club for team wins', async () => {
  const { fetchPool, hits } = scoringFeed();
  const wins = customRules(), whole = customRules();
  wins.base.nflTeamWins.enabled = true;
  whole.fractionalYardage = false;
  const [bonus, yardage] = await Promise.all([fetchPool(wins), fetchPool(whole)]);
  assert.equal(hits.length, 6);
  assert.equal(findPlayer(bonus, 'espn-1').average, 14.9);
  assert.equal(findPlayer(bonus, 'espn-2').average, 15);
  assert.equal(findPlayer(bonus, 'espn-3').average, 2.5); // Target without a catch.
  assert.equal(findPlayer(bonus, 'espn-10003').average, 6.5);
  assert.equal(findPlayer(bonus, 'def-DEN').average, 4.5);
  assert.equal(findPlayer(yardage, 'espn-2').average, 14.5); // 109 + 91 becomes 10 + 9, not 20.
  assert.equal(findPlayer(yardage, 'espn-1').average, 12);
  assert.equal(findPlayer(bonus, 'espn-4').average, null);
});

test('unavailable optional logs leave only affected averages blank and keep the original ranking for unknown scores', async () => {
  for (const missing of [{ missingResults: true }, { missingLogs: true }]) {
    const { fetchPool } = scoringFeed(missing);
    const reference = await fetchPool();
    const wins = customRules();
    wins.base.nflTeamWins.enabled = true;
    const custom = await fetchPool(wins);
    assert.ok(custom.every(p => p.average === null));
    assert.deepEqual(custom.map(p => p.id), reference.map(p => p.id));
    const whole = await fetchPool({ ...customRules(), fractionalYardage: false });
    assert.equal(findPlayer(whole, 'espn-2').average, missing.missingLogs ? null : 14.5);
    assert.equal(findPlayer(whole, 'def-DEN').average, 2);
    assert.equal(findPlayer(await fetchPool(customRules()), 'espn-2').average, 15);
  }
});

test('yardage bonuses use each game independently, honor verified team wins and require complete logs', async () => {
  const rules = customRules();
  Object.assign(rules.bonuses, { receiving100: 2, receiving200: 7, passing300: 3, combined100: 1 });
  const { fetchPool } = scoringFeed();
  const base = await fetchPool(rules);
  assert.equal(findPlayer(base, 'espn-2').average, 16.5); // One 109-yard game, one 91-yard game.
  assert.equal(findPlayer(base, 'espn-1').average, 15.4); // Two 310-yard games.
  rules.base.nflTeamWins.enabled = true;
  const wins = await fetchPool(rules);
  assert.equal(findPlayer(wins, 'espn-1').average, 17.9);
  assert.equal(findPlayer(wins, 'espn-2').average, 16.5);
  const noResults = await scoringFeed({ missingResults: true }).fetchPool(rules);
  assert.equal(findPlayer(noResults, 'espn-1').average, null);
  rules.base.nflTeamWins.enabled = false;
  const missing = await scoringFeed({ missingLogs: true }).fetchPool(rules);
  assert.equal(findPlayer(missing, 'espn-2').average, null);
  assert.equal(findPlayer(missing, 'def-DEN').average, 2);
});

function standings() {
  return {
    season: { year: 2026 },
    children: [afc, nfc].map((group, i) => ({
      abbreviation: i ? 'NFC' : 'AFC',
      standings: {
        season: 2026, seasonType: 2, entries: group.map((abbreviation, index) => ({
          team: { abbreviation }, stats: [
            { name: 'wins', value: 16 - index }, { name: 'losses', value: index },
            { name: 'ties', value: 1 }, { name: 'playoffSeed', value: index + 1 },
          ],
        })).reverse(),
      },
    })),
  };
}

test('the official field waits for every club to finish Week 18 and follows seeds, not row order', async () => {
  const board = standings();
  const last = board.children[1].standings.entries[0].stats;
  let time = start;
  const { fetchField } = createProvider({ request: async () => json(board), now: () => time });
  last[2].value = 0;
  assert.equal(await fetchField(), null);
  time += 31_000;
  last[2].value = 1;
  assert.deepEqual(await fetchField(), { teams: [...afc.slice(0, 7), ...nfc.slice(0, 7)], byes: ['DEN', 'SEA'] });
  time += 31_000;
  last[3].value = 1;
  await assert.rejects(fetchField());
});

const out = { name: 'clincher', displayValue: 'e', description: 'Eliminated from Playoff Contention' };
const clinched = { name: 'clincher', displayValue: 'x', description: 'Clinched Playoff Berth' };

test('draft filtering uses explicit ESPN eliminations even while playoff seeds are unsettled', async () => {
  const data = standings();
  const [afcEntries, nfcEntries] = data.children.map(c => c.standings.entries);
  afcEntries[0].stats[2].value = 0; // An unfinished regular season.
  afcEntries[0].stats.push(out, { name: 'eliminatedDate', displayValue: '2026-12-21' });
  nfcEntries[1].stats.push(out);
  nfcEntries.at(-1).stats.push(clinched);
  let time = start, hits = 0;
  const provider = createProvider({ now: () => time, request: async url => {
    assert.ok(url.endsWith('/standings?season=2026&seasontype=2'));
    hits++;
    return json(data);
  } });
  const [eliminated, field] = await Promise.all([provider.fetchEliminated(), provider.fetchField()]);
  assert.equal(field, null);
  assert.deepEqual(eliminated, [afc[15], nfc[14]]);
  assert.equal(hits, 1);
  afcEntries[8].stats.push(out); // Seed eight was still alive at first.
  assert.deepEqual(await provider.fetchEliminated(), eliminated);
  time += 31_000;
  assert.deepEqual(await provider.fetchEliminated(), [afc[15], afc[7], nfc[14]]);
  assert.equal(hits, 2);
});

test('missing or conflicting elimination metadata never excludes an unverified club', async () => {
  const data = standings();
  const read = () => createProvider({ request: async () => json(data) }).fetchEliminated();
  const entries = data.children[0].standings.entries;
  assert.equal(await read(), null);
  entries.at(-1).stats.push(clinched);
  assert.deepEqual(await read(), []);
  const checkUnavailable = async (entry, ...flags) => {
    entry.stats.push(...flags);
    assert.equal(await read(), null);
    entry.stats.splice(-flags.length);
  };
  await checkUnavailable(entries[0], { name: 'eliminatedDate', displayValue: '2026-12-21' });
  await checkUnavailable(entries[0], { ...out, description: 'Eliminated from division race' });
  await checkUnavailable(entries[0], { ...out, displayValue: '?' });
  await checkUnavailable(entries[0], out, clinched);
  await checkUnavailable(entries[0], out, { name: 'clinchPlayoffDate', displayValue: '2026-12-20' });
  await checkUnavailable(entries.at(-2), out); // A seeded contender cannot also be eliminated.
});

test('draft elimination data requires both complete current-season tables and tolerates outages', async () => {
  for (const change of [
    data => { data.season.year--; },
    data => { data.children[0].standings.seasonType = 3; },
    data => { data.children[1].standings.entries.pop(); },
    data => { data.children[0].standings.entries[0].team.abbreviation = nfc[0]; },
  ]) {
    const data = standings();
    data.children[0].standings.entries[0].stats.push(out);
    change(data);
    await assert.rejects(createProvider({ request: async () => json(data) }).fetchEliminated());
  }
  let offline = true, time = start;
  const data = standings();
  data.children[0].standings.entries[0].stats.push(out);
  const provider = createProvider({ now: () => time, request: async () =>
    offline ? new Response('', { status: 503 }) : json(data) });
  await assert.rejects(provider.fetchEliminated());
  offline = false;
  time += 5_001;
  assert.deepEqual(await provider.fetchEliminated(), [afc[15]]);
});

function board(week, type, count, state = 'pre', headline = '') {
  const season = { type, year: 2026 };
  const events = Array.from({ length: count }, (_, i) => {
    const id = String(100 + i);
    const competition = {
      id, timeValid: true, notes: [{ headline }],
      status: { type: { state, name: state === 'post' ? 'STATUS_FINAL' : 'STATUS_IN_PROGRESS', completed: state === 'post' } },
      competitors: [
        { homeAway: 'away', team: { abbreviation: clubs[i * 2] }, score: '21', winner: true },
        { homeAway: 'home', team: { abbreviation: clubs[i * 2 + 1] }, score: '7', winner: false },
      ],
    };
    return { id, date: '2027-01-03T18:00:00Z', week: { number: week }, season, competitions: [competition] };
  });
  return { events, season, week: { number: week } };
}

function summary(event) {
  const players = event.competitions[0].competitors.map(({ team }, index) => {
    const base = Number(event.id) * 100 + index * 10;
    const group = (name, keys, totals, player) => ({
      name, keys, totals, athletes: player ? [{ athlete: { id: String(base + player) }, stats: totals }] : [],
    });
    return { team, statistics: [
      group('passing', ['passingYards', 'passingTouchdowns', 'interceptions'], ['101', '1', '1'], 1),
      group('rushing', ['rushingYards', 'rushingTouchdowns'], ['-3', '0'], 1),
      group('receiving', ['receptions', 'receivingYards', 'receivingTouchdowns'], ['5', '90', '1'], 2),
      group('fumbles', ['fumblesLost'], ['1'], 1),
      group('kicking', ['fieldGoalsMade/fieldGoalAttempts', 'extraPointsMade/extraPointAttempts'], ['0/0', '3/3'], 3),
      group('interceptions', ['interceptions'], ['0']),
      group('defensive', ['sacks', 'defensiveTouchdowns'], ['2', '0']),
    ] };
  });
  return { header: event, boxscore: { players } };
}

test('live and final specialist scores map to draft IDs, including missed kicks and corrected defense totals', async () => {
  const [rosters, players] = specialists();
  let time = start, state = 'in', sacks = '3';
  const { fetchPool, fetchWeek } = createProvider({ now: () => time, request: async url => {
    if (url.includes('nflverse')) return new Response(url.includes('roster') ? rosters : players);
    const data = board(17, 2, 16, state);
    const swap = (a, b) => { [a.team, b.team] = [b.team, a.team]; };
    const sides = data.events.flatMap(e => e.competitions[0].competitors);
    swap(sides[0], sides.find(c => c.team.abbreviation === 'WSH'));
    swap(sides[1], sides.find(c => c.team.abbreviation === 'LAR'));
    if (url.includes('scoreboard')) return json(data);
    const event = data.events.find(e => e.id === url.split('event=')[1]);
    const box = summary(event);
    if (event.id === '100') {
      const [away, home] = box.boxscore.players;
      const kicking = away.statistics.find(g => g.name === 'kicking');
      kicking.totals = kicking.athletes[0].stats = ['2/3', '3/4'];
      const missed = home.statistics.find(g => g.name === 'kicking');
      missed.totals = missed.athletes[0].stats = ['0/1', '0/0'];
      away.statistics.find(g => g.name === 'defensive').totals = [sacks, '1'];
      away.statistics.find(g => g.name === 'interceptions').totals = ['2'];
    }
    return json(box);
  } });
  const pool = await fetchPool();
  const id = (position, team) => pool.find(p => p.position === position && p.team === team).id;
  const live = await fetchWeek(17);
  assert.equal(live.points[id('K', 'WSH')], 9);
  assert.equal(live.points[id('K', 'LAR')], 0);
  assert.equal(live.points[id('DEF', 'WSH')], 13);
  assert.equal(live.points[id('DEF', 'LAR')], 2);
  assert.deepEqual(live.facts[id('K', 'WSH')], {
    team: 'WSH', winBonusEligible: true, stats: { fieldGoals: 2, extraPoints: 3 },
  });
  assert.deepEqual(live.facts[id('K', 'LAR')], { team: 'LAR', winBonusEligible: true, stats: {} });
  assert.deepEqual(live.facts[id('DEF', 'WSH')], {
    team: 'WSH', winBonusEligible: true, stats: { sacks: 3, defensiveTouchdowns: 1, defensiveInterceptions: 2 },
  });
  time += 21_000;
  state = 'post';
  sacks = '2';
  const final = await fetchWeek(17);
  assert.equal(final.complete, true);
  assert.equal(final.points[id('DEF', 'WSH')], 12);
  assert.equal(final.facts[id('DEF', 'WSH')].stats.sacks, 2);
  assert.equal(live.facts[id('DEF', 'WSH')].stats.sacks, 3);
  assert.equal(final.points[id('K', 'WSH')], 9);
  assert.equal(final.points['espn-10002'], 17.5);
});

test('weekly live points, missing finals, recovery and later corrections replace rather than accumulate', async () => {
  let time = start, fail = false, calls = 0;
  let data = board(17, 2, 16, 'in');
  const { fetchWeek } = createProvider({ now: () => time, request: async url => {
    if (url.includes('scoreboard')) return json(data);
    const id = url.split('event=')[1];
    calls++;
    if (fail && id === '100') return new Response('', { status: 502 });
    return json(summary(data.events.find(e => e.id === id)));
  } });
  const live = await fetchWeek(17);
  assert.equal(live.period, 17);
  assert.equal(live.asOf, start);
  assert.equal(live.complete, false);
  assert.equal(live.partial, false);
  assert.equal(live.points['espn-10001'], 3.74);
  assert.equal(live.points['espn-10002'], 17.5);
  assert.deepEqual(Object.keys(live.facts), Object.keys(live.points));
  assert.deepEqual(live.facts['espn-10001'], {
    team: 'DEN', winBonusEligible: true,
    stats: { passingYards: 101, passingTouchdowns: 1, interceptions: 1, rushingYards: -3, fumblesLost: 1 },
  });
  assert.equal(live.facts['espn-10012'].team, 'NE');
  assert.equal(live.games[0].status, 'live');
  await fetchWeek(17);
  assert.equal(calls, 16);

  time += 21_000;
  data = board(17, 2, 16, 'post');
  fail = true;
  const pending = await fetchWeek(17);
  assert.equal(pending.complete, false);
  assert.equal(pending.partial, true);
  assert.equal(pending.games[0].complete, false);
  assert.equal(pending.points['espn-10001'], 3.74);
  assert.deepEqual(pending.facts['espn-10001'], live.facts['espn-10001']);
  assert.equal(calls, 32);
  time += 6_000;
  fail = false;
  const final = await fetchWeek(17);
  assert.equal(calls, 33);
  assert.equal(final.complete, true);
  assert.equal(final.games[0].winner, 'DEN');
  assert.equal(final.points['espn-10002'], 17.5);
  time += 31_000;
  data.events[0].competitions[0].competitors[0].score = '27';
  assert.deepEqual((await fetchWeek(17)).games[0].scores, [27, 7]);
  assert.equal(calls, 34);
});

test('return-only participation receives its verified club and a conflicting ESPN club cannot settle', async () => {
  let conflict = false;
  const data = board(17, 2, 16, 'post');
  const read = () => createProvider({ request: async url => {
    if (url.includes('scoreboard')) return json(data);
    const event = data.events.find(e => e.id === url.split('event=')[1]);
    const box = summary(event);
    if (event.id === '100') {
      const [away, home] = box.boxscore.players;
      const returns = { name: 'kickReturns', keys: [], totals: [], athletes: [{ athlete: { id: '999' }, stats: [] }] };
      away.statistics.push(returns);
      if (conflict) home.statistics.push(returns);
    }
    return json(box);
  } }).fetchWeek(17);
  const valid = await read();
  assert.equal(valid.complete, true);
  assert.deepEqual(valid.facts['espn-999'], { stats: {}, team: 'DEN', winBonusEligible: true });
  assert.equal(valid.points['espn-999'], 0);
  conflict = true;
  const pending = await read();
  assert.equal(pending.complete, false);
  assert.equal(pending.partial, true);
  assert.equal(pending.games[0].complete, false);
  assert.equal(pending.facts['espn-999'], undefined);
  assert.equal(pending.facts['espn-10101'].team, 'JAX');
});

test('regular-season queries pin the season and week, and ambiguous schedules cannot settle', async () => {
  for (const period of [16, 17, 18]) {
    const provider = createProvider({ request: async url => {
      assert.ok(url.endsWith('dates=2026&seasontype=2&week=' + period));
      return json(board(period, 2, 16));
    } });
    const game = (await provider.fetchWeek(period)).games[0];
    assert.deepEqual(game, {
      id: 'espn-game-100', status: 'scheduled', away: 'DEN', home: 'NE', startsAt: Date.parse('2027-01-03T18:00:00Z'),
      scores: null, complete: false, winner: null,
    });
  }
  const wrongWeek = createProvider({ request: async () => json(board(16, 2, 16)) });
  await assert.rejects(wrongWeek.fetchWeek(17));
  await assert.rejects(wrongWeek.fetchWeek(15));
  const duplicate = board(17, 2, 16);
  duplicate.events[0].competitions[0].competitors[0].team.abbreviation = 'BUF';
  await assert.rejects(createProvider({ request: async () => json(duplicate) }).fetchWeek(17));
  const short = board(18, 2, 15, 'post');
  const missing = await createProvider({ request: async url => {
    if (url.includes('scoreboard')) return json(short);
    return json(summary(short.events.find(e => e.id === url.split('event=')[1])));
  } }).fetchWeek(18);
  assert.ok(missing.games.every(game => game.complete));
  assert.equal(missing.partial, true);
  assert.equal(missing.complete, false);
});

test('all four playoff rounds use the 2026 postseason even in 2027 and skip the Pro Bowl', async () => {
  for (const superWeek of [4, 5]) {
    const title = board(superWeek, 3, 1, 'post', 'Super Bowl');
    const { fetchWeek } = createProvider({ request: async url => {
      if (url.includes('summary?event=')) return json(summary(title.events[0]));
      const week = Number(url.split('week=')[1]);
      assert.ok(url.includes('dates=2026&seasontype=3'));
      if (week === superWeek) return json(title);
      return json(board(week, 3, [0, 6, 4, 2, 1, 1][week], 'pre', week >= 4 ? 'Pro Bowl' : 'NFL Playoffs'));
    } });
    for (const period of [19, 20, 21, 22]) {
      const data = await fetchWeek(period);
      assert.equal(data.games.length, [6, 4, 2, 1][period - 19]);
      assert.equal(data.partial, false);
      assert.equal(data.complete, period === 22);
      if (period === 22) assert.equal(data.points['espn-10002'], 17.5);
    }
  }
});
