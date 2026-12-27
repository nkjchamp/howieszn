import test from 'node:test';
import assert from 'node:assert/strict';
import { createProvider } from './nfl.mjs';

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
    assert.equal(hits, weekly ? 4 : 2);
    assert.equal(new Set(pool.map(p => p.team)).size, 32);
    assert.ok(pool.some(p => p.team === 'WSH'));
    assert.ok(pool.some(p => p.team === 'LAR'));
    assert.equal(pool.length, 257);
    assert.deepEqual(pool[0], {
      id: 'espn-2', team: 'DEN', name: 'Name, 2', position: 'WR',
      rank: 1, average: weekly ? 190 : 19, inactive: false,
    });
    assert.equal(pool.at(-1).id, 'espn-501');
    assert.equal(pool.at(-1).inactive, true);
    assert.equal(pool.at(-1).average, null);
  }
});

test('a failed provider cannot substitute rehearsal players or a partial league', async () => {
  const [rosters, players] = tables();
  const provider = createProvider({ request: async url => new Response(url.includes('roster') ?
    rosters.replaceAll('2026,DEN,', '2026,FA,') : players) });
  await assert.rejects(provider.fetchPool());
  await assert.rejects(createProvider({ request: async () => { throw Error('Offline'); } }).fetchWeek(17));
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
