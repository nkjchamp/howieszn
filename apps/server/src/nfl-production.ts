import { validRegularSeason, validSeasonWeeks, type Player, type Position, type StatKey } from '@howieszn/domain';

export const teamCode = (code: string) => code === 'WAS' ? 'WSH' : code === 'LA' ? 'LAR' : code;

export type Row = Record<string, string>;

// nflverse publishes these tables one record per line. Preserve quoted commas
// (including player/college names) and reject truncated or malformed records.
export function records(csv: string, season: number, required: string[], optional: string[] = [], multiSeason = false): Row[] {
  const [head, ...lines] = csv.trim().split(/\r?\n/);
  const header = head.split(',');
  const columns = [...required, ...optional.filter(column => header.includes(column))];
  const indexes = ['season', ...columns].map(column => header.indexOf(column));
  if (!lines.length || indexes.includes(-1)) throw new Error('Missing nflverse columns');
  const rows: Row[] = [];
  for (const line of lines) {
    const fields = line.includes('"')
      ? Array.from((',' + line).matchAll(/,(?:"((?:[^"]|"")*)"|([^,"]*))/g),
        m => m[1] === undefined ? m[2] : m[1].replaceAll('""', '"'))
      : line.split(',');
    if (multiSeason && Number(fields[indexes[0]]) !== season) continue;
    if (fields.length !== header.length || Number(fields[indexes[0]]) !== season) throw new Error('Invalid nflverse row');
    rows.push(Object.fromEntries(columns.map((column, i) => [column, fields[indexes[i + 1]]])));
  }
  return rows;
}

// The reference rank remains based on provider totals. Keep the separate
// scoring inputs so changing a league rule never requires another NFL fetch.
export const offense = {
  passing_yards: 'passingYards', passing_tds: 'passingTouchdowns', passing_interceptions: 'interceptions',
  rushing_yards: 'rushingYards', rushing_tds: 'rushingTouchdowns', receptions: 'receptions',
  receiving_yards: 'receivingYards', receiving_tds: 'receivingTouchdowns',
  sack_fumbles_lost: 'fumblesLost', rushing_fumbles_lost: 'fumblesLost', receiving_fumbles_lost: 'fumblesLost',
} as const;
export const kicking = { pat_made: 'extraPoints', fg_made: 'fieldGoals' } as const;
export const defense = { def_sacks: 'sacks', def_interceptions: 'defensiveInterceptions', def_tds: 'defensiveTouchdowns' } as const;
const athlete = { ...offense, ...kicking };
// Number('') is zero. Do not publish blank production cells as earned points.
export const numeric = (raw: string) => raw?.trim() ? Number(raw) : NaN;

export function seasonStats(row: Row, position: Position) {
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
  // The overall lost-fumble count also includes special teams returns.
  if (position !== 'DEF' && 'fumbles_lost_total' in row) {
    const lost = numeric(row.fumbles_lost_total);
    if (!Number.isSafeInteger(lost) || lost < (stats.fumblesLost ?? 0)) return;
    if (lost) stats.fumblesLost = lost;
  }
  return stats;
}

// Like the live box score, count attempts, targets, missed kicks, fumbles
// and returns as participation, even when the player scored no points.
const participation = ['attempts', 'sacks_suffered', 'carries', 'targets', 'fumbles_total',
  'fg_att', 'pat_att', 'kickoff_returns', 'punt_returns'];

function participated(row: Row, stats: Partial<Record<StatKey, number>>) {
  if (Object.keys(stats).length) return true;
  const counts = participation.map(key => numeric(row[key]));
  if (counts.some(n => Number.isSafeInteger(n) && n > 0)) return true;
  return counts.every(n => n === 0) ? false : undefined;
}

function supplementalRows(load: () => Row[]) {
  try { return load(); } catch { return []; }
}

function results(season: number, schedule?: string) {
  const wins = new Map<string, 0 | 1>();
  if (!schedule) return wins;
  const rows = supplementalRows(() => records(schedule, season,
    ['game_id', 'game_type', 'home_team', 'away_team', 'home_score', 'away_score'], [], true));
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.game_type !== 'REG' || !row.game_id) continue;
    if (seen.has(row.game_id)) return new Map<string, 0 | 1>();
    seen.add(row.game_id);
    const home = numeric(row.home_score), away = numeric(row.away_score);
    if (![home, away].every(n => Number.isSafeInteger(n) && n >= 0) || row.home_team === row.away_team) continue;
    wins.set(row.game_id + '/' + teamCode(row.home_team), home > away ? 1 : 0);
    wins.set(row.game_id + '/' + teamCode(row.away_team), away > home ? 1 : 0);
  }
  return wins;
}

function byParticipant(season: number, csv: string | undefined, teams: boolean) {
  const groups = new Map<string, Row[]>();
  if (!csv) return groups;
  const rows = supplementalRows(() => records(csv, season, ['season_type', 'game_id', 'team',
    ...(teams ? Object.keys(defense) : ['player_id', ...Object.keys(athlete)])],
    teams ? ['week'] : ['week', ...participation, 'fumbles_lost_total']));
  for (const row of rows) {
    const id = teams ? teamCode(row.team) : row.player_id;
    if (!id || row.season_type !== 'REG') continue;
    const group = groups.get(id) ?? [];
    group.push(row);
    groups.set(id, group);
  }
  return groups;
}

type Production = NonNullable<Player['regularSeason']>;

// A feed may update before its companion. Never divide a partial week list
// by a full season count or join a traded player to the wrong club's wins.
export function gameLogs(season: number, weekly?: string, teamWeekly?: string, schedule?: string) {
  const wins = results(season, schedule);
  const players = byParticipant(season, weekly, false);
  const teams = byParticipant(season, teamWeekly, true);
  return (position: Position, id: string, summary: Production): Production => {
    const rows = (position === 'DEF' ? teams : players).get(id);
    if (!rows || rows.length !== summary.games || new Set(rows.map(r => r.game_id)).size !== rows.length) return summary;
    // Preserve the season average if week labels are absent or ambiguous.
    // Only attach chronology if each line has a unique regular-season week.
    const sorted = [...rows].sort((a, b) => numeric(a.week) - numeric(b.week));
    const weeks = sorted.map(row => numeric(row.week));
    const dated = validSeasonWeeks(weeks, summary.games);
    const lines: NonNullable<Production['lines']> = [];
    for (const row of dated ? sorted : rows) {
      const stats = seasonStats(row, position);
      if (!stats || !row.game_id || !row.team) return summary;
      const won = wins.get(row.game_id + '/' + teamCode(row.team));
      const eligible = position === 'DEF' || participated(row, stats);
      if (won === 0 || eligible === false) stats.nflTeamWins = 0;
      else if (won === 1 && eligible) stats.nflTeamWins = 1;
      lines.push(stats);
    }
    const complete = { ...summary, lines, ...(dated && { weeks }) };
    return validRegularSeason(complete) ? complete : summary;
  };
}
