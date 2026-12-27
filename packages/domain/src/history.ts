import { DomainError } from './types.ts';

export interface HistoryRow {
  year: number;
  week: number;
  team: string;
  opponent: string;
  pointsFor: number;
  pointsAgainst: number;
  source: string;
}

export interface HistoryBatch {
  id: number;
  rows: HistoryRow[];
}

const columns = ['year', 'week', 'team', 'opponent', 'pointsFor', 'pointsAgainst', 'source'] as const;
export const HISTORY_CSV_HEADER = columns.join(',');
export const MAX_HISTORY_ROWS = 500;
export const MAX_HISTORY_FILE_BYTES = 1024 * 1024;

// Team names have no implied continuity across seasons. Scope this to one year and
// the selected display name, and add the imported scores in integer thousandths.
export function historyRecord(rows: readonly HistoryRow[], year: number, team: string) {
  let wins = 0, losses = 0, ties = 0, scored = 0, allowed = 0;
  for (const row of rows) {
    if (row.year !== year || (row.team !== team && row.opponent !== team)) continue;
    const points = row.team === team ? row.pointsFor : row.pointsAgainst;
    const against = row.team === team ? row.pointsAgainst : row.pointsFor;
    scored += Math.round(points * 1000);
    allowed += Math.round(against * 1000);
    if (points > against) wins++;
    else if (against > points) losses++;
    else ties++;
  }
  return { wins, losses, ties, pointsFor: scored / 1000, pointsAgainst: allowed / 1000 };
}

function invalid(line: number, reason: string): never {
  throw new DomainError('INVALID_HISTORY', `Check row ${line}. ${reason}`);
}

function label(value: unknown, field: string, line: number): string {
  const name = typeof value === 'string' && value.length <= 100 ? value.normalize() : '';
  if (name.length > 100 || !name.replace(/\p{Default_Ignorable_Code_Point}/gu, '').trim()
    || /[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}\u200b\u2060\ufeff\ufffd]|<\/?[a-z][^>]*>/iu.test(name)) {
    invalid(line, `Use 1–100 characters of plain text for ${field}.`);
  }
  return name.trim();
}

function score(value: unknown, field: string, line: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1_000_000
    || Math.round(value * 1000) / 1000 !== value) {
    invalid(line, `Enter ${field} between −1,000,000 and 1,000,000 with up to three decimal places.`);
  }
  return value;
}

function validateRow(value: unknown, line: number): HistoryRow {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== columns.length
    || !columns.every(key => Object.hasOwn(value, key))) {
    invalid(line, 'Provide exactly the seven required matchup fields.');
  }
  const row = value as HistoryRow;
  if (!Number.isInteger(row.year) || row.year < 1900 || row.year > 2100) invalid(line, 'Enter a year from 1900 to 2100.');
  if (!Number.isInteger(row.week) || row.week < 1 || row.week > 22) invalid(line, 'Enter a week from 1 to 22.');
  const team = label(row.team, 'team', line);
  const opponent = label(row.opponent, 'opponent', line);
  if (team === opponent) invalid(line, 'A team cannot play itself.');
  return {
    year: row.year, week: row.week, team, opponent,
    pointsFor: score(row.pointsFor, 'pointsFor', line),
    pointsAgainst: score(row.pointsAgainst, 'pointsAgainst', line),
    source: label(row.source, 'source', line),
  };
}

// The API also validates structured requests. Row numbers include the CSV header.
export function validateHistoryRows(rows: unknown): HistoryRow[] {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_HISTORY_ROWS) {
    throw new DomainError('INVALID_HISTORY', `Import 1–${MAX_HISTORY_ROWS} matchups at a time.`);
  }
  return Array.from(rows, (row, i) => validateRow(row, i + 2));
}

// Labels must fit on one line. Quoted commas and escaped quotation marks are valid.
function csvFields(line: string, rowNumber: number): string[] {
  const fields: string[] = [];
  let i = 0;
  while (true) {
    let field = '';
    if (line[i] === '"') {
      i++;
      while (true) {
        if (i === line.length) invalid(rowNumber, 'Missing closing quotation mark.');
        const char = line[i++];
        if (char !== '"') field += char;
        else if (line[i] === '"') { field += '"'; i++; }
        else break;
      }
      if (i < line.length && line[i] !== ',') invalid(rowNumber, 'Unexpected text after a closing quotation mark.');
    } else {
      const start = i;
      while (i < line.length && line[i] !== ',') {
        if (line[i] === '"') invalid(rowNumber, 'Quote the whole field and double any quotation marks inside it.');
        i++;
      }
      field = line.slice(start, i);
    }
    fields.push(field);
    if (fields.length > columns.length) invalid(rowNumber, 'Expected seven CSV fields.');
    if (i === line.length) break;
    i++;
  }
  if (fields.length !== columns.length) invalid(rowNumber, 'Expected seven CSV fields.');
  return fields;
}

export function parseHistoryCsv(text: string): HistoryRow[] {
  if (typeof text !== 'string') throw new DomainError('INVALID_HISTORY', 'Choose a CSV file.');
  if (text.length > MAX_HISTORY_FILE_BYTES || new TextEncoder().encode(text).length > MAX_HISTORY_FILE_BYTES) {
    throw new DomainError('INVALID_HISTORY', 'Choose a CSV file up to 1 MB.');
  }
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/, MAX_HISTORY_ROWS + 3);
  if (lines.at(-1) === '') lines.pop();
  if (lines.shift() !== HISTORY_CSV_HEADER) invalid(1, `Expected the header ${HISTORY_CSV_HEADER}.`);
  if (lines.length > MAX_HISTORY_ROWS) throw new DomainError('INVALID_HISTORY', `Import at most ${MAX_HISTORY_ROWS} matchups at a time.`);
  return validateHistoryRows(lines.map((line, i) => {
    const [year, week, team, opponent, pointsFor, pointsAgainst, source] = csvFields(line, i + 2);
    const decimal = /^-?\d+(?:\.\d{1,3})?$/;
    return {
      year: /^\d{4}$/.test(year) ? Number(year) : NaN,
      week: /^\d{1,2}$/.test(week) ? Number(week) : NaN,
      team, opponent, source,
      pointsFor: decimal.test(pointsFor) ? Number(pointsFor) : NaN,
      pointsAgainst: decimal.test(pointsAgainst) ? Number(pointsAgainst) : NaN,
    };
  }));
}

function sameResult(a: HistoryRow, b: HistoryRow): boolean {
  if (a.team === b.team && a.opponent === b.opponent) {
    return a.pointsFor === b.pointsFor && a.pointsAgainst === b.pointsAgainst;
  }
  return a.team === b.opponent && a.opponent === b.team
    && a.pointsFor === b.pointsAgainst && a.pointsAgainst === b.pointsFor;
}

// Scope both inputs to one league. A caller must reject the entire batch
// whenever conflicts is nonempty. Statuses correspond to the original input.
export function reviewHistory(existing: readonly HistoryRow[], rows: readonly HistoryRow[]) {
  const statuses: ('new' | 'duplicate' | 'conflict')[] = [];
  const incoming = validateHistoryRows(rows);
  const additions: HistoryRow[] = [];
  const conflicts: string[] = [];
  let duplicates = 0;
  // A display name identifies one side of a matchup for that year and week only.
  const games = new Map<string, HistoryRow>();
  const key = (row: HistoryRow, team: string) => `${row.year}/${row.week}/${team}`;
  function index(row: HistoryRow) {
    games.set(key(row, row.team), row);
    games.set(key(row, row.opponent), row);
  }
  existing.forEach(index);
  incoming.forEach((row, i) => {
    const prior = games.get(key(row, row.team)) ?? games.get(key(row, row.opponent));
    if (!prior) {
      statuses.push('new');
      additions.push(row);
      index(row);
    } else if (sameResult(row, prior)) {
      statuses.push('duplicate');
      duplicates++;
    } else {
      statuses.push('conflict');
      conflicts.push(`Row ${i + 2} conflicts with ${prior.year} week ${prior.week}, ${prior.team} ${prior.pointsFor} vs. ${prior.opponent} ${prior.pointsAgainst} (${prior.source}).`);
    }
  });
  return { additions, duplicates, conflicts, statuses };
}
