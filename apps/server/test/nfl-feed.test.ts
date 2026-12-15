import assert from 'node:assert/strict';
import test from 'node:test';
import { createScoreFeed } from '../src/nfl-feed.ts';

const now = Date.parse('2026-02-10T00:00:00Z');
// Compact ESPN-shaped records. Columns are intentionally shuffled and the
// individual lines include a passer who also rushed and lost a fumble.
function event(id: string, week: number, status = 'post', headline = 'Wild Card Playoffs', type = 3) {
  const final = status === 'post';
  const date = '2026-02-08T23:30Z';
  const competition = {
    id, date, timeValid: true, notes: [{ headline }],
    status: { type: {
      name: final ? 'STATUS_FINAL' : 'STATUS_IN_PROGRESS', state: status,
      completed: final, shortDetail: final ? 'Final' : '6:20 - 2nd',
    } },
    competitors: [
      { homeAway: 'home', team: { abbreviation: 'NE' }, score: '13', winner: final ? false : undefined },
      { homeAway: 'away', team: { abbreviation: 'SEA' }, score: '29', winner: final ? true : undefined },
    ],
  };
  return { id, date, week: { number: week }, season: { year: 2025, type }, competitions: [competition] };
}

function side(abbreviation: string, base: number) {
  function group(name: string, keys: string[], totals: string[], player?: number, stats = totals) {
    const athletes = player ? [{ athlete: { id: String(base + player) }, stats }] : [];
    return { name, keys, totals, athletes };
  }
  return { team: { abbreviation }, statistics: [
    group('passing', ['interceptions', 'passingYards', 'passingTouchdowns'], ['2', '80', '1'], 1, ['2', '90', '1']),
    group('rushing', ['rushingYards', 'rushingTouchdowns'], ['-4', '0'], 1),
    group('receiving', ['receptions', 'receivingYards', 'receivingTouchdowns'], ['5', '90', '1'], 2),
    group('kicking', ['fieldGoalsMade/fieldGoalAttempts', 'extraPointsMade/extraPointAttempts'], ['3/4', '1/2'], 3),
    group('fumbles', ['fumblesLost'], ['1'], 1),
    group('interceptions', ['interceptions', 'interceptionTouchdowns'], ['2', '1']),
    group('defensive', ['sacks', 'defensiveTouchdowns'], ['4', '1']),
    group('kickReturns', ['kickReturns'], ['1'], 4),
  ] };
}

function summary(match: ReturnType<typeof event>) {
  return { header: match, boxscore: { players: [side('SEA', 0), side('NE', 10)] },
    meta: { lastPlayWallClock: '2026-02-09T03:26:00Z' } };
}

test('playoff feed uses confirmed NFL teams and times, both Super Bowl week numbers and no Pro Bowl', async () => {
  for (const finalWeek of [4, 5]) {
    const tbd = event('4', 1, 'pre');
    tbd.competitions[0].competitors[0].team.abbreviation = 'TBD';
    const unknownTime = event('5', 2, 'pre');
    unknownTime.competitions[0].timeValid = false;
    const events = [
      event('1', 1, 'pre'), event('2', 2, 'pre'), event('3', 3, 'pre'),
      tbd, unknownTime, event('6', 4, 'post', 'Pro Bowl'), event('7', finalWeek, 'pre', 'Super Bowl LX'),
      event('8', 1, 'pre', 'Regular', 2),
    ];
    const feed = createScoreFeed(async path => {
      assert.match(path, /^scoreboard\?dates=2025&seasontype=3&week=[1-5]$/);
      return { events };
    });
    const result = await feed.fetchScores(2025, now);
    assert.deepEqual(result.games.map(game => game.round), [1, 2, 3, 4]);
    assert.ok(result.games.every(g => g.status === 'scheduled' && !g.scores && !g.winner));
    assert.deepEqual(result.stats, []);
    assert.equal(result.partial, undefined);
  }
});

test('complete boxes reconcile totals, combine individual rows, derive DEF once, and refresh corrections', async () => {
  const match = event('20', 5, 'post', 'Super Bowl LX');
  let hits = 0;
  const data = summary(match);
  const feed = createScoreFeed(async path => {
    if (path !== 'summary?event=20') return { events: [match] };
    hits++;
    return data;
  });
  const result = await feed.fetchScores(2025, now);
  const game = result.games[0];
  assert.equal(game.id, 'espn-game-20');
  assert.equal(game.round, 4);
  assert.equal(game.status, 'final');
  assert.equal(game.winner, 'SEA');
  assert.equal(game.completedAt, Date.parse(data.meta.lastPlayWallClock));
  assert.equal(game.boxScoreComplete, true);
  assert.deepEqual(game.nflTeams, ['SEA', 'NE']);
  assert.deepEqual(game.scores, [29, 13]);
  assert.equal(result.stats.length, 10);
  const stats = (id: string) => result.stats.find(f => f.playerId === id)?.stats;
  assert.deepEqual(stats('espn-1'), { interceptions: 2, passingYards: 90, passingTouchdowns: 1, rushingYards: -4, fumblesLost: 1 });
  assert.deepEqual(stats('espn-2'), { receptions: 5, receivingYards: 90, receivingTouchdowns: 1 });
  assert.deepEqual(stats('espn-3'), { fieldGoals: 3, extraPoints: 1 });
  assert.deepEqual(stats('espn-4'), {});
  assert.deepEqual(stats('def-SEA'), { sacks: 4, defensiveInterceptions: 2, defensiveTouchdowns: 1 });
  assert.ok(result.stats.every(f => f.winBonusEligible && f.gameId === game.id && f.sourceRevision === now));
  assert.deepEqual(await feed.fetchScores(2025, now + 30_000), result);
  assert.equal(hits, 1);
  data.boxscore.players[0].statistics[0].athletes[0].stats[1] = '92';
  const correction = await feed.fetchScores(2025, now + 601_000);
  assert.equal(hits, 2);
  assert.equal(correction.stats[0].stats.passingYards, 92);
  assert.equal(correction.stats[0].sourceRevision, now + 601_000);
});

test('bad or mismatched summaries keep the game lock and score without publishing DNPs or blocking other games', async () => {
  const events = [event('31', 1), event('32', 2), event('33', 3), event('34', 4, 'post', 'Super Bowl')];
  const feed = createScoreFeed(async path => {
    if (path.startsWith('scoreboard')) return { events };
    const data = summary(events.find(e => path.endsWith(e.id))!);
    if (path.endsWith('31')) data.boxscore.players[0].statistics[2].athletes = [];
    if (path.endsWith('32')) data.header = events[0];
    if (path.endsWith('33')) throw new Error('Unavailable');
    return data;
  });
  const result = await feed.fetchScores(2025, now);
  assert.equal(result.partial, true);
  assert.deepEqual(result.games.map(g => g.boxScoreComplete), [false, false, false, true]);
  assert.ok(result.games.every(g => g.scores?.[0] === 29 && g.winner === 'SEA'));
  assert.equal(result.stats.length, 10);
  assert.ok(result.stats.every(f => f.gameId === 'espn-game-34'));
  const failed = createScoreFeed(async () => { throw new Error('Timeout'); });
  await assert.rejects(failed.fetchScores(2025, now), /unavailable/);
});

test('current regular week is isolated, updates running play, and ends when postseason starts', async () => {
  const match = event('40', 14, 'in', 'Week 14', 2);
  const feed = createScoreFeed(async path => path === 'scoreboard'
    ? { events: [match], season: match.season, week: match.week } : summary(match));
  const result = await feed.fetchWeek(2025, now);
  assert.equal(result.week, 14);
  assert.equal(result.games[0].round, 1);
  assert.equal(result.games[0].detail, '6:20 - 2nd');
  assert.equal(result.games[0].status, 'live');
  assert.equal(result.games[0].winner, null);
  assert.equal(result.games[0].boxScoreComplete, undefined);
  assert.equal(result.games[0].completedAt, undefined);
  assert.equal(result.stats.length, 10);
  match.competitions[0].competitors[0].score = '16';
  assert.deepEqual((await feed.fetchWeek(2025, now + 30_000)).games[0].scores, [29, 16]);
  match.season.type = 3;
  assert.deepEqual(await feed.fetchWeek(2025, now + 60_000), { week: 0, games: [], stats: [] });
});
