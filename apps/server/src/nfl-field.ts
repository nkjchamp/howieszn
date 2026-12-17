import type { NflField, Player, Position, StatKey } from '@howieszn/domain';
import snapshot from './nfl-data/field.json' with { type: 'json' };

const releases = 'https://github.com/nflverse/nflverse-data/releases/download';
const positions = new Set(['QB', 'RB', 'WR', 'TE', 'K']);
const teamCode = (code: string) => code === 'WAS' ? 'WSH' : code === 'LA' ? 'LAR' : code;
type Team = NflField['teams'][number];

interface Standings {
  season: { year: number };
  children: {
    abbreviation: string;
    standings: {
      season: number;
      seasonType: number;
      entries: {
        team: { abbreviation: string; displayName: string };
        stats: { name: string; value?: number }[];
      }[];
    };
  }[];
}

function playoffPicture(data: Standings, season: number) {
  // ESPN's playoffSeed accounts for division winners and tiebreakers. The
  // standings array itself is unsorted and points differential is insufficient.
  if (data.season.year !== season) throw new Error('Unexpected NFL season');
  const teams: Team[] = [];
  const seen = new Set<string>();
  let projected = false;
  for (const conference of ['AFC', 'NFC'] as const) {
    const table = data.children.find(c => c.abbreviation === conference)?.standings;
    if (!table || table.season !== season || table.seasonType !== 2 || table.entries.length !== 16) {
      throw new Error('Incomplete NFL standings');
    }
    const seeds = new Set<number>();
    for (const { team, stats } of table.entries) {
      const number = (key: string) => {
        const value = stats.find(s => s.name === key)?.value;
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new Error('Incomplete NFL record');
        return value;
      };
      const code = team.abbreviation;
      const seed = number('playoffSeed');
      const games = number('wins') + number('losses') + number('ties');
      if (!/^[A-Z]{2,3}$/.test(code) || seen.has(code) || !team.displayName?.trim() ||
          seed < 1 || seed > 16 || seeds.has(seed) || games > 17 || games === 0) {
        throw new Error('Invalid NFL standings');
      }
      if (games < 17) projected = true;
      seen.add(code);
      seeds.add(seed);
      if (seed <= 7) teams.push({ code, name: team.displayName, conference, seed });
    }
  }
  return { teams: teams.sort((a, b) => a.conference.localeCompare(b.conference) || a.seed - b.seed), projected };
}

type Row = Record<string, string>;

// nflverse publishes these tables one record per line. Preserve quoted commas
// (including player/college names) and reject truncated or malformed records.
function records(csv: string, season: number, required: string[], optional: string[] = []): Row[] {
  const [head, ...lines] = csv.trim().split(/\r?\n/);
  const header = head.split(',');
  const columns = [...required, ...optional.filter(column => header.includes(column))];
  const indexes = ['season', ...columns].map(column => header.indexOf(column));
  if (!lines.length || indexes.includes(-1)) throw new Error('Missing nflverse columns');
  return lines.map(line => {
    const fields = line.includes('"')
      ? Array.from((',' + line).matchAll(/,(?:"((?:[^"]|"")*)"|([^,"]*))/g),
        m => m[1] === undefined ? m[2] : m[1].replaceAll('""', '"'))
      : line.split(',');
    if (fields.length !== header.length || Number(fields[indexes[0]]) !== season) throw new Error('Invalid nflverse row');
    return Object.fromEntries(columns.map((column, i) => [column, fields[indexes[i + 1]]]));
  });
}

// The reference rank remains based on provider totals. Keep the separate
// scoring inputs so changing a league rule never requires another NFL fetch.
const offense = {
  passing_yards: 'passingYards', passing_tds: 'passingTouchdowns', passing_interceptions: 'interceptions',
  rushing_yards: 'rushingYards', rushing_tds: 'rushingTouchdowns', receptions: 'receptions',
  receiving_yards: 'receivingYards', receiving_tds: 'receivingTouchdowns',
  sack_fumbles_lost: 'fumblesLost', rushing_fumbles_lost: 'fumblesLost', receiving_fumbles_lost: 'fumblesLost',
} as const;
const kicking = { pat_made: 'extraPoints', fg_made: 'fieldGoals' } as const;
const defense = { def_sacks: 'sacks', def_interceptions: 'defensiveInterceptions', def_tds: 'defensiveTouchdowns' } as const;
const athlete = { ...offense, ...kicking };
// Number('') is zero. Do not publish blank production cells as earned points.
const numeric = (raw: string) => raw?.trim() ? Number(raw) : NaN;

function seasonStats(row: Row, position: Position) {
  const stats: Partial<Record<StatKey, number>> = {};
  // A missing column or blank cell is different from a recorded zero.
  // Keep the reference average alone if this provider version lacks detail.
  for (const [column, key] of Object.entries(position === 'DEF' ? defense : athlete)) {
    const value = numeric(row[column]);
    if (!Number.isSafeInteger(value) || (value < 0 && !key.endsWith('Yards'))) return;
    const total = (stats[key] ?? 0) + value;
    if (!Number.isSafeInteger(total)) return;
    if (total) stats[key] = total;
  }
  return stats;
}

function roster(teams: Team[], season: number, rosters: string, playerStats: string, teamStats: string) {
  const players: Player[] = [];
  const pool = new Set(teams.map(t => t.code));
  const depth = new Map(teams.map(t => [t.code, new Set<Position>()]));
  const totals = new Map<string, number>();
  const production = records(playerStats, season,
    ['player_id', 'season_type', 'fantasy_points_ppr', ...Object.keys(kicking), 'games'], Object.keys(offense));
  const defenses = records(teamStats, season, ['team', 'season_type', ...Object.keys(defense), 'games']);
  const byPlayer = new Map(production.map(r => [r.player_id, r]));
  const byTeam = new Map(defenses.map(r => [teamCode(r.team), r]));
  const add = (player: Omit<Player, 'rank' | 'fixture'>, row: Row | undefined, points: number) => {
    if (totals.has(player.id)) throw new Error('Duplicate eligible NFL player');
    if (row) {
      const games = Number(row.games);
      // A trade across bye weeks can give an individual 18 regular-season games.
      if (!Number.isFinite(points) || row.season_type !== 'REG' || !Number.isInteger(games) || games < 1 || games > 18) {
        throw new Error('Invalid regular-season production');
      }
      player.pprPerGame = Math.round(10 * points / games) / 10;
      const stats = seasonStats(row, player.position);
      if (stats) player.regularSeason = { games, stats };
    }
    totals.set(player.id, points);
    depth.get(player.nflTeam)!.add(player.position);
    players.push({ ...player, rank: 0, fixture: false });
  };

  const rows = records(rosters, season, ['team', 'status', 'position', 'espn_id', 'gsis_id', 'full_name']);
  for (const row of rows) {
    const nflTeam = teamCode(row.team);
    // INA is a game-day designation. Keep these players available for a
    // future playoff game, but omit practice squad, cut and reserve players.
    if (!pool.has(nflTeam) || !positions.has(row.position) || !['ACT', 'INA'].includes(row.status)) continue;
    if (!/^\d+$/.test(row.espn_id) || !row.full_name.trim()) continue;
    const position = row.position as Position;
    // The feed also contains league totals under a blank player ID.
    const stats = row.gsis_id ? byPlayer.get(row.gsis_id) : undefined;
    const points = !stats ? 0 : position === 'K'
      ? numeric(stats.pat_made) + 3 * numeric(stats.fg_made)
      : numeric(stats.fantasy_points_ppr);
    add({
      id: 'espn-' + row.espn_id, name: row.full_name.trim(), nflTeam, position,
      ...(row.status === 'INA' ? { inactive: true } : {}),
    }, stats, points);
  }
  for (const team of teams) {
    const stats = byTeam.get(team.code);
    if (!stats || !['QB', 'RB', 'TE', 'WR'].every(pos => depth.get(team.code)!.has(pos as Position))) {
      throw new Error('Incomplete NFL roster');
    }
    const points = numeric(stats.def_sacks) + 2 * numeric(stats.def_interceptions) + 6 * numeric(stats.def_tds);
    add({ id: 'def-' + team.code, name: team.code + ' Defense', position: 'DEF', nflTeam: team.code }, stats, points);
  }
  if (!['RB', 'WR', 'TE'].every(p => players.filter(x => x.position === p).length >= 16) ||
      players.filter(p => p.position === 'K').length < 2 ||
      players.filter(p => ['RB', 'WR', 'TE'].includes(p.position)).length < 80) {
    throw new Error('Insufficient NFL draft depth');
  }

  // Season totals reward proven workloads. Inactives remain manually draftable
  // and queueable, but autopick considers active players first.
  players.sort((a, b) => Number(Boolean(a.inactive)) - Number(Boolean(b.inactive)) ||
    totals.get(b.id)! - totals.get(a.id)! || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  players.forEach((p, i) => { p.rank = i + 1; });
  return players;
}

export async function fetchField(season: number, request = fetch): Promise<NflField> {
  if (!Number.isInteger(season) || season < 2021 || season > 2100) throw new Error('Unsupported NFL season');
  const signal = AbortSignal.timeout(12_000);
  async function get(url: string) {
    const response = await request(url, { signal });
    if (!response.ok) throw new Error('NFL field feed unavailable');
    return response.text();
  }
  const [standings, rosters, production, defenses] = await Promise.all([
    get('https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season=' + season),
    get(releases + '/rosters/roster_' + season + '.csv'),
    get(releases + '/stats_player/stats_player_reg_' + season + '.csv'),
    get(releases + '/stats_team/stats_team_reg_' + season + '.csv'),
  ]);
  const { teams, projected } = playoffPicture(JSON.parse(standings), season);
  const players = roster(teams, season, rosters, production, defenses);
  return { season, asOf: Date.now(), source: 'ESPN standings · nflverse rosters and stats', projected, teams, players };
}

/** Return an independently mutable, dated snapshot if the provider is offline. */
export function fallbackField(): NflField {
  return structuredClone(snapshot) as NflField;
}
