// Playoff Push follows the 2026 NFL season through February 2027.
// No sample players, projected playoff seeds, simulated games or credentialed feeds.
import { boxScore, schedule } from '../../apps/server/src/nfl-box.ts';
import { defense, gameLogs, kicking, numeric, offense, records, seasonStats, teamCode } from '../../apps/server/src/nfl-production.ts';
import { scoreFixturePerformance, seasonScore } from '../../packages/domain/src/scoring.ts';
import { scoreLine } from './scoring.mjs';

const season = 2026;
const nflverse = 'https://github.com/nflverse/nflverse-data/releases/download/';
const espn = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/';
const standings = 'https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season=2026&seasontype=2';
const clubs = new Set('ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WSH'.split(' '));
const positions = ['QB', 'RB', 'WR', 'TE'];
const expected = [16, 16, 16, 6, 4, 2, 1]; // Week 16 diagnostic through Super Bowl

function check(value, message = 'Incomplete NFL data.') {
  if (!value) throw new Error(message);
}

// Classic ranks kickers by made kicks and team defenses by the same three
// stats that ESPN reports live. Missing or conflicting totals mean no average.
function specialistStats(rows, position, weekly = false) {
  const totals = new Map(), seen = new Set();
  const columns = Object.entries(position === 'K' ? kicking : defense);
  for (const row of rows) {
    if (row.season_type !== 'REG' || (row.position && row.position !== position)) continue;
    const id = position === 'K' ? row.player_id : teamCode(row.team);
    if (!id || totals.get(id) === null) continue;
    const games = weekly ? 1 : numeric(row.games), week = weekly ? numeric(row.week) : 1;
    const key = id + '/' + week;
    const line = Object.fromEntries(columns.map(([column, stat]) => [stat, numeric(row[column])]));
    if (!Number.isInteger(games) || games < 1 || games > 18 ||
        !Number.isInteger(week) || week < 1 || week > 18 || seen.has(key) ||
        !Object.values(line).every(value => Number.isSafeInteger(value) && value >= 0)) {
      totals.set(id, null);
      continue;
    }
    seen.add(key);
    const prior = totals.get(id) ?? { games: 0, total: 0 };
    prior.games += games;
    prior.total += scoreFixturePerformance({ position }, line).total;
    totals.set(id, prior);
  }
  return totals;
}

// Keep scoring inputs private to the catalog. A provider fantasy total alone
// cannot establish a player's score under different league rules.
function seasonTotals(rows, weekly, teams = false) {
  const summaries = new Map(), seen = new Set();
  for (const row of rows) {
    const id = teams ? teamCode(row.team) : row.player_id;
    if (!id || row.season_type !== 'REG' || summaries.get(id) === null) continue;
    const stats = seasonStats(row, teams ? 'DEF' : row.position);
    const games = weekly ? 1 : numeric(row.games), week = weekly ? numeric(row.week) : 1;
    const key = id + '/' + week;
    if (!stats || !Number.isInteger(games) || games < 1 || games > 18 ||
        !Number.isInteger(week) || week < 1 || week > 18 || seen.has(key)) {
      summaries.set(id, null);
      continue;
    }
    seen.add(key);
    const summary = summaries.get(id) ?? { games: 0, stats: {} };
    summary.games += games;
    for (const [stat, value] of Object.entries(stats)) summary.stats[stat] = (summary.stats[stat] ?? 0) + value;
    summaries.set(id, summary);
  }
  return summaries;
}

function defenseStats(csv) {
  const rows = records(csv, season, ['team', 'season_type', 'games', ...Object.keys(defense)]);
  return { ranks: specialistStats(rows, 'DEF'), summaries: seasonTotals(rows, false, true) };
}

// NFLverse full PPR less half a point per catch. Use total production for
// draft rank and show the per-game rate separately. A missing rate isn't 0.
function production(csv, weekly) {
  const rows = records(csv, season, ['player_id', 'season_type', 'fantasy_points_ppr', 'receptions', weekly ? 'week' : 'games'],
    ['position', ...Object.keys(kicking), ...Object.keys(offense).filter(k => k !== 'receptions'), 'fumbles_lost_total']);
  const result = new Map();
  for (const r of rows) {
    if (r.season_type !== 'REG' || !r.player_id) continue;
    const games = weekly ? 1 : numeric(r.games);
    const points = numeric(r.fantasy_points_ppr) - numeric(r.receptions) / 2;
    if (!Number.isInteger(games) || games < 1 || games > 18 || !Number.isFinite(points)) continue;
    const prior = result.get(r.player_id);
    if (weekly && prior) {
      prior.games++;
      prior.total += points;
    } else result.set(r.player_id, { games, total: points });
  }
  check(result.size >= 256, 'NFL season statistics are incomplete.');
  return { offense: result, kickers: specialistStats(rows, 'K', weekly),
    summaries: seasonTotals(rows, weekly), weekly: weekly ? csv : undefined };
}

function roster(csv, weekly) {
  const columns = ['team', 'position', 'status', 'espn_id', 'gsis_id', 'full_name'];
  if (weekly) columns.push('week');
  const rows = records(csv, season, columns, ['season_type']);
  const weeks = new Map();
  for (const row of rows) {
    if (weekly && row.season_type && row.season_type !== 'REG') continue;
    const week = weekly ? numeric(row.week) : 18;
    const team = teamCode(row.team);
    if (!Number.isInteger(week) || week < 1 || week > 18 || !clubs.has(team)) continue;
    if ((!positions.includes(row.position) && row.position !== 'K') || !['ACT', 'INA'].includes(row.status)) continue;
    if (!/^\d+$/.test(row.espn_id) || !row.full_name.trim()) continue;
    if (!weeks.has(week)) weeks.set(week, []);
    weeks.get(week).push({
      id: 'espn-' + row.espn_id, name: row.full_name.trim(), position: row.position,
      team, inactive: row.status === 'INA', gsis: row.gsis_id,
    });
  }
  // The latest weekly file may be mid-update. Never mix weeks across clubs.
  for (const week of [...weeks.keys()].sort((a, b) => b - a)) {
    const group = weeks.get(week);
    const rows = group.filter(p => p.position !== 'K');
    const depth = new Set(rows.map(p => p.team + '/' + p.position));
    if (rows.length < 256 || depth.size !== 32 * positions.length ||
        new Set(rows.map(p => p.id)).size !== rows.length) continue;
    // A missing kicker or duplicate ID cannot invalidate a complete offense.
    const counts = new Map();
    for (const p of group) counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
    const kickers = group.filter(p => p.position === 'K' && counts.get(p.id) === 1);
    const defenses = Array.from(clubs, team => ({
      id: 'def-' + team, name: team + ' Defense', team, position: 'DEF', inactive: false,
    }));
    return [...rows, ...kickers, ...defenses];
  }
  throw new Error('No complete 32-team NFL roster is available.');
}

function rank(rows, stats, defenses) {
  const players = rows.map(({ gsis, ...p }) => {
    const s = p.position === 'DEF' ? defenses.get(p.team)
      : p.position === 'K' ? stats.kickers.get(gsis) : stats.offense.get(gsis);
    return { ...p, total: s?.total ?? null, average: s ? Math.round(s.total * 100 / s.games) / 100 : null };
  });
  check(players.filter(p => positions.includes(p.position) && p.average !== null).length >= 128, 'Missing NFL player rankings.');
  players.sort((a, b) => Number(a.inactive) - Number(b.inactive) ||
    (b.total ?? -Infinity) - (a.total ?? -Infinity) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return players.map(({ total, ...player }, index) => ({ ...player, rank: index + 1 }));
}

async function leaguePool(catalog, scoring, loadLogs) {
  const rules = { fractionalYardage: scoring.fractionalYardage, scoring: { base: scoring.base, positions: scoring.positions } };
  const milestones = Object.values(scoring.bonuses ?? {}).some(value => value !== 0);
  function evaluate(position, regularSeason) {
    // Team defense has no offensive yardage. Everyone else needs individual
    // games for milestones, even if two weeks sum to the same yardage.
    if (!milestones || position === 'DEF') return seasonScore({ position, regularSeason }, rules);
    const lines = regularSeason.lines ?? (regularSeason.games === 1 ? [regularSeason.stats] : null);
    const win = scoring.positions[position]?.nflTeamWins ?? scoring.base.nflTeamWins;
    if (!lines || (win.enabled && win.value && lines.some(line => line.nflTeamWins == null))) return;
    const cents = lines.reduce((sum, line) => sum + Math.round(scoreLine(line, position, scoring) * 100), 0);
    const average = Math.sign(cents) * Math.round(Math.abs(cents) / (10 * lines.length)) / 10 || 0;
    return { total: cents / 100, average };
  }
  const scored = new Map(), pending = [];
  for (const player of catalog.base) {
    const { source, summary } = catalog.history.get(player.id);
    if (!summary) continue;
    const score = evaluate(player.position, summary);
    if (score) scored.set(player.id, score);
    else pending.push({ player, source, summary });
  }
  // Whole increments, sub-cent contributions and team wins can require
  // individual games. Share the same logs across leagues, never their scores.
  if (pending.length) {
    catalog.logs ??= loadLogs(catalog.weekly);
    const logs = await catalog.logs;
    for (const { player, source, summary } of pending) {
      const regularSeason = logs(player.position, source, summary);
      const score = evaluate(player.position, regularSeason);
      if (score) scored.set(player.id, score);
    }
  }
  // Keep unknowns in their reference slots and break ties by reference rank.
  // Never expose a half-PPR average for an unverified custom score.
  const ordered = catalog.base.filter(p => scored.has(p.id)).sort((a, b) =>
    Number(a.inactive) - Number(b.inactive) || scored.get(b.id).total - scored.get(a.id).total || a.rank - b.rank);
  let next = 0;
  return catalog.base.map(original => {
    const player = scored.has(original.id) ? ordered[next++] : original;
    return { ...player, rank: original.rank, average: scored.get(player.id)?.average ?? null };
  });
}

function playoffPicture(board) {
  check(board.season?.year === season);
  const teams = [], byes = [], seen = new Set();
  const entries = [];
  let finished = true;
  for (const conference of ['AFC', 'NFC']) {
    const table = board.children.find(c => c.abbreviation === conference)?.standings;
    check(table?.season === season && table.seasonType === 2 && table.entries.length === 16);
    const ordered = new Map();
    for (const entry of table.entries) {
      const code = entry.team.abbreviation;
      const stat = key => {
        const n = entry.stats.find(s => s.name === key)?.value;
        check(Number.isInteger(n) && n >= 0);
        return n;
      };
      const seed = stat('playoffSeed');
      const games = stat('wins') + stat('losses') + stat('ties');
      check(clubs.has(code) && !seen.has(code) && !ordered.has(seed) && seed >= 1 && seed <= 16 && games <= 17);
      seen.add(code);
      ordered.set(seed, code);
      entries.push({ code, seed, stats: entry.stats });
      if (games < 17) finished = false;
    }
    for (let seed = 1; seed <= 7; seed++) teams.push(ordered.get(seed));
    byes.push(ordered.get(1));
  }
  return { field: finished ? { teams, byes } : null, entries };
}

// In ESPN's regular-season standings, a club can be seeded eighth or
// lower and still be alive. Only an explicit elimination can hide it.
// A missing or contradictory status feed must leave the full pool visible.
function eliminated({ entries }) {
  const out = [];
  let hasStatus = false;
  for (const { code, seed, stats } of entries) {
    const flags = stats.filter(s => s.name === 'clincher');
    if (flags.length > 1) return null;
    const flag = flags[0];
    if (flag?.displayValue !== 'e') {
      if (stats.some(s => s.name === 'eliminatedDate')) return null;
      if (!flag) continue;
      if (!flag.description?.startsWith('Clinched ')) return null;
      hasStatus = true;
      continue;
    }
    if (seed <= 7 || flag.description !== 'Eliminated from Playoff Contention' ||
        stats.some(s => s.name === 'clinchPlayoffDate' || s.name === 'clinchDivisionDate')) return null;
    hasStatus = true;
    out.push(code);
  }
  return hasStatus ? out : null;
}

function scoresFor(summary, payload) {
  // The shared parser keys facts by athlete ID. Bind them to the club in
  // this game, which can differ from the person's most recent roster.
  const participants = new Map();
  for (const team of summary.game.nflTeams) {
    participants.set('def-' + team, team);
    const groups = payload.boxscore.players.find(row => row.team.abbreviation === team).statistics;
    for (const group of groups) {
      if (!['passing', 'rushing', 'receiving', 'fumbles', 'kicking', 'puntReturns', 'kickReturns'].includes(group.name)) continue;
      for (const row of group.athletes) {
        const id = 'espn-' + row.athlete.id;
        check(!participants.has(id) || participants.get(id) === team, 'Conflicting ESPN team assignments.');
        participants.set(id, team);
      }
    }
  }
  const points = {}, facts = {};
  for (const row of summary.stats) {
    const team = participants.get(row.playerId);
    check(clubs.has(team), 'Missing ESPN team assignment.');
    facts[row.playerId] = { stats: row.stats, winBonusEligible: row.winBonusEligible, team };
    // This shared domain helper only scores a supplied stat line using the
    // default fractional half-PPR rules. Its inputs here are ESPN stats.
    points[row.playerId] = scoreFixturePerformance({}, row.stats).total;
  }
  return { points, facts };
}

export function createProvider({ request = fetch, now = Date.now } = {}) {
  const cache = new Map();
  const boxes = new Map();

  // There are only seven valid periods and two catalog keys. Collapse
  // simultaneous room polls and bound the entire operation, including retries.
  function cached(key, ttl, operation) {
    const saved = cache.get(key);
    if (saved && saved.until > now()) return saved.promise;
    const entry = { until: Infinity };
    entry.promise = operation(AbortSignal.timeout(10_000)).then(data => {
      entry.until = now() + ttl(data);
      return data;
    }, error => {
      entry.until = now() + 5_000;
      throw error;
    });
    cache.set(key, entry);
    return entry.promise;
  }

  async function read(url, deadline, csv = false) {
    deadline.throwIfAborted();
    const signal = AbortSignal.any([deadline, AbortSignal.timeout(5_000)]);
    const response = await request(url, { signal, headers: { accept: csv ? '*/*' : 'application/json' } });
    check(response.ok, 'NFL provider unavailable.');
    return csv ? response.text() : response.json();
  }

  async function table(primary, fallback, parse, deadline) {
    try { return parse(await read(nflverse + primary, deadline, true), false); }
    catch { return parse(await read(nflverse + fallback, deadline, true), true); }
  }

  async function loadLogs(weekly) {
    const deadline = AbortSignal.timeout(5_000);
    const optional = url => read(url, deadline, true).catch(() => undefined);
    const [players, teams, results] = await Promise.all([
      weekly ?? optional(nflverse + 'stats_player/stats_player_week_2026.csv'),
      optional(nflverse + 'stats_team/stats_team_week_2026.csv'),
      optional('https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv'),
    ]);
    return gameLogs(season, players, teams, results);
  }

  async function fetchPool(scoring) {
    const catalog = await cached('pool', () => 600_000, async deadline => {
      const [players, stats, defenses] = await Promise.all([
        table('rosters/roster_2026.csv', 'weekly_rosters/roster_weekly_2026.csv', roster, deadline),
        table('stats_player/stats_player_reg_2026.csv', 'stats_player/stats_player_week_2026.csv', production, deadline),
        // Playable defenses come from the verified clubs, independent of this ranking feed.
        read(nflverse + 'stats_team/stats_team_reg_2026.csv',
          AbortSignal.any([deadline, AbortSignal.timeout(2_500)]), true).then(defenseStats).catch(() => null),
      ]);
      const base = rank(players, stats, defenses?.ranks ?? new Map());
      const history = new Map(players.map(player => {
        const unit = player.position === 'DEF';
        const source = unit ? player.team : player.gsis;
        const summary = (unit ? defenses : stats)?.summaries.get(source);
        return [player.id, { source, summary }];
      }));
      return { base, history, weekly: stats.weekly };
    });
    return scoring ? leaguePool(catalog, scoring, loadLogs) : catalog.base;
  }

  function picture() {
    return cached('standings', () => 30_000, async deadline => playoffPicture(await read(standings, deadline)));
  }

  async function fetchField() {
    return (await picture()).field;
  }

  async function fetchEliminated() {
    return eliminated(await picture());
  }

  async function loadSchedule(period, deadline, time) {
    const postseason = period > 18;
    const weeks = period === 22 ? [4, 5] : [postseason ? period - 18 : period];
    const boards = await Promise.allSettled(weeks.map(async week => {
      const url = espn + 'scoreboard?dates=' + season + '&seasontype=' + (postseason ? 3 : 2) + '&week=' + week;
      const board = await read(url, deadline);
      check(Array.isArray(board.events));
      if (!postseason) check(board.season?.year === season && board.season.type === 2 && board.week?.number === week);
      // The shared parser filters by event season and week and excludes TBD
      // pairings, unconfirmed times and the Pro Bowl.
      return schedule(board, season, week, postseason, time);
    }));
    const games = boards.filter(b => b.status === 'fulfilled').flatMap(b => b.value);
    check(games.length || boards.every(b => b.status === 'fulfilled'), 'NFL schedule unavailable.');
    const teams = games.flatMap(g => g.nflTeams);
    check(games.length <= expected[period - 16] && new Set(games.map(g => g.id)).size === games.length &&
      new Set(teams).size === teams.length && teams.every(t => clubs.has(t)), 'Invalid NFL schedule.');
    return games.sort((a, b) => a.startsAt - b.startsAt);
  }

  async function week(period, deadline) {
    const asOf = now();
    const slate = await loadSchedule(period, deadline, asOf);
    const previous = boxes.get(period) || new Map();
    const current = new Map();
    const games = [], points = {}, facts = {};
    let partial = slate.length !== expected[period - 16];

    // A complete final stays cached for three minutes unless the scoreboard
    // changes. A missing summary never turns a previous score into a DNP.
    async function details(game) {
      const [away, home] = game.nflTeams;
      const old = previous.get(game.id);
      const saved = old?.away === away && old.home === home ? old : null;
      const item = {
        id: game.id, away, home, startsAt: game.startsAt, status: game.status,
        scores: game.scores ?? null, winner: game.winner, complete: false,
      };
      if (game.status === 'scheduled') {
        check(!saved, 'NFL schedule has regressed.');
        return item;
      }
      check(!saved?.complete || game.status === 'final', 'NFL final has regressed.');
      let result = saved;
      if (game.status === 'final' && saved?.complete && asOf - saved.time < 180_000 &&
          game.scores.every((n, i) => n === saved.scores[i])) {
        item.complete = true;
      } else {
        try {
          const url = espn + 'summary?event=' + game.id.slice('espn-game-'.length);
          const payload = await read(url, deadline);
          const summary = boxScore(game, payload);
          const scored = scoresFor(summary, payload);
          item.complete = summary.game.boxScoreComplete === true;
          result = { ...item, time: asOf, ...scored };
        } catch {
          partial = true;
        }
      }
      if (result) {
        current.set(game.id, result);
        for (const [id, value] of Object.entries(result.points)) {
          check(!Object.hasOwn(points, id), 'Conflicting NFL player data.');
          points[id] = value;
          facts[id] = result.facts[id];
        }
      }
      return item;
    }

    for (let i = 0; i < slate.length; i += 4) {
      games.push(...await Promise.all(slate.slice(i, i + 4).map(details)));
    }
    check([...previous.keys()].every(id => current.has(id)), 'Missing NFL game data.');
    boxes.set(period, current);
    return { period, asOf, games, points, facts, complete: !partial && games.every(g => g.complete), partial };
  }

  async function fetchWeek(period) {
    check(Number.isInteger(period) && period >= 16 && period <= 22, 'Choose NFL Week 16 through the Super Bowl.');
    return cached(period, data => data.partial ? 5_000 :
      data.games.some(g => g.status === 'live') ? 20_000 :
      Math.min(30_000, ...data.games.filter(g => g.status === 'scheduled').map(g => Math.max(5_000, g.startsAt - now()))),
    deadline => week(period, deadline));
  }

  return { fetchPool, fetchWeek, fetchField, fetchEliminated };
}

export const { fetchPool, fetchWeek, fetchField, fetchEliminated } = createProvider();
