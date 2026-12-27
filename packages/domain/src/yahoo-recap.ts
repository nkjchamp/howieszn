import { MAX_HISTORY_FILE_BYTES, validateHistoryRows } from './history.ts';
import type { HistoryRow } from './history.ts';
import { DomainError } from './types.ts';

const entities: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
  middot: '·', bull: '•', ndash: '–', mdash: '—', minus: '−', hellip: '…', trade: '™', copy: '©', reg: '®',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
};
// Latin-1 entities occupy consecutive code points from À through ÿ.
const latin = (
  'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ' +
  'ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig ' +
  'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml ' +
  'eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
).split(' ');

function decode(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (raw, key: string) => {
    if (!key.startsWith('#')) {
      const index = latin.indexOf(key);
      if (index >= 0) return String.fromCodePoint(0xc0 + index);
      return Object.hasOwn(entities, key.toLowerCase()) ? entities[key.toLowerCase()] : raw;
    }
    const code = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD';
  });
}

function clean(value: string): string {
  return decode(value).replace(/\s+/g, ' ').trim();
}

// Read inert markup as text. Never instantiate an HTML document or load image URLs.
function extract(html: string) {
  const nodes: string[] = [], images: string[] = [];
  // A sticky scanner advances over each tag once. Ignore hidden sections
  // as a unit and reject broken delimiters instead of using partial scores.
  const tokens = /<!--[\s\S]*?-->|<(style|script)\b[\s\S]*?<\/\1\s*>|<(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/iy;
  while (tokens.lastIndex < html.length) {
    const [token, hidden] = tokens.exec(html) ?? invalid();
    if (hidden) continue;
    if (token.startsWith('<!--')) {
      if (!token.endsWith('-->')) invalid();
      continue;
    }
    if (/^<(style|script)\b/i.test(token)) invalid();
    if (!token.startsWith('<')) {
      const text = clean(token);
      if (text) nodes.push(text);
    } else if (/^<img\s/i.test(token)) {
      const attributes = /\s([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
      for (const [, key, double, single, bare] of token.matchAll(attributes)) {
        if (key.toLowerCase() === 'src') images.push(decode(double ?? single ?? bare));
      }
    }
  }
  return { nodes, images };
}

function invalid(): never {
  throw new DomainError('INVALID_YAHOO_RECAP', 'Could not verify one complete weekly recap for the selected league.');
}

function numeric(text: string, week = false): number {
  const format = week ? /^\d{1,2}$/ : /^-?\d+(?:\.\d{1,3})?$/;
  if (!format.test(text)) invalid();
  return Number(text);
}

type Match = [week: number, team: string, opponent: string, pointsFor: number, pointsAgainst: number];

function imageMatches(images: string[], league: string) {
  const matches: Match[] = [];
  const ids = new Map<string, string>();
  for (const src of images) {
    const query = src.indexOf('?');
    if (query < 0) continue;
    const fields = new Map<string, Set<string>>();
    for (const [key, value] of new URLSearchParams(src.slice(query + 1).split('#')[0])) {
      const name = key.toLowerCase().replace(/_teamname1$/, '_teamname');
      if (!/^(weeknumber|t\d+_(leaguename|leagueid|teamname2?|teamid[12]|score[12]))$/.test(name)) continue;
      if (!fields.has(name)) fields.set(name, new Set());
      fields.get(name)!.add(clean(value));
    }
    function field(name: string) {
      const values = fields.get(name);
      if (values?.size !== 1) invalid();
      return [...values][0];
    }
    for (const [key, values] of fields) {
      const prefix = /^(t\d+_)leaguename$/.exec(key)?.[1];
      if (!prefix || !values.has(league)) continue;
      if (values.size !== 1) invalid();
      // Compare identifiers when present, but never include them in the result.
      for (const id of ['leagueid', 'teamid1', 'teamid2']) {
        if (!fields.has(prefix + id)) continue;
        const value = field(prefix + id);
        if (!/^\d+$/.test(value) || (ids.has(id) && ids.get(id) !== value)) invalid();
        ids.set(id, value);
      }
      if (ids.has('teamid1') && ids.get('teamid1') === ids.get('teamid2')) invalid();
      matches.push([
        numeric(field('weeknumber'), true), field(prefix + 'teamname'), field(prefix + 'teamname2'),
        numeric(field(prefix + 'score1')), numeric(field(prefix + 'score2')),
      ]);
    }
  }
  return { matches, leagueId: ids.get('leagueid') };
}

function textMatches(nodes: string[], league: string): Match[] {
  const matches: Match[] = [];
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i] !== league) continue;
    let cursor = i + 1;
    const read = () => nodes[cursor++] ?? invalid();
    function expect(pattern: RegExp) {
      if (!pattern.test(read())) invalid();
    }
    // A week heading can span several separate table cells or inline tags.
    function week(suffix = '') {
      let label = '';
      for (let n = 0; n < 3; n++) {
        label += (n ? ' ' : '') + read().toUpperCase();
        const match = /^WEEK (\d{1,2})( SCORE| GRADE)?$/.exec(label);
        if (match && (match[2] ?? '') === suffix) return numeric(match[1], true);
      }
      return invalid();
    }
    const record = /^\d{1,2}-\d{1,2}(-\d{1,2})?$/;
    const grade = /^[ABCDF][+−-]?$/i;
    if (nodes[cursor] === '·') {
      cursor++;
      const w = week();
      expect(/^SEE RECAP$/i);
      const team = read(), opponent = read();
      expect(record);
      expect(record);
      const pointsFor = numeric(read());
      expect(/^GRADE$/i);
      expect(grade);
      const pointsAgainst = numeric(read());
      expect(/^GRADE$/i);
      expect(grade);
      matches.push([w, team, opponent, pointsFor, pointsAgainst]);
    } else if (nodes[cursor + 1]?.toUpperCase() === 'VS.') {
      const team = read();
      cursor++;
      const opponent = read();
      expect(record);
      expect(record);
      const pointsFor = numeric(read());
      const w = week(' SCORE');
      const pointsAgainst = numeric(read());
      expect(grade);
      if (week(' GRADE') !== w) invalid();
      expect(grade);
      matches.push([w, team, opponent, pointsFor, pointsAgainst]);
    }
  }
  return matches;
}

/** Only an exact league match with a single agreed result can enter review. */
function parseMessage(html: string, league: string, year: number) {
  try {
    if (typeof html !== 'string' || typeof league !== 'string' || !league.trim()
      || html.length > MAX_HISTORY_FILE_BYTES || new TextEncoder().encode(html).length > MAX_HISTORY_FILE_BYTES) invalid();
    const { nodes, images } = extract(html);
    const { matches, leagueId } = imageMatches(images, league);
    matches.push(...textMatches(nodes, league));
    if (!matches.length || matches.some(row => row.some((value, i) => matches[0][i] !== value))) invalid();
    const [week, team, opponent, pointsFor, pointsAgainst] = matches[0];
    if (team.includes('\uFFFD') || opponent.includes('\uFFFD')) invalid();
    const [row] = validateHistoryRows([{
      year, week, team, opponent, pointsFor, pointsAgainst, source: 'Yahoo Fantasy · Weekly recap',
    }]);
    return { row, leagueId };
  } catch {
    // Never echo message text, URLs, or identifiers into a caller's error or logs.
    return invalid();
  }
}

// One reader per season import. Keep identifiers local and discard each message after parsing.
export function createYahooRecapReader(league: string, year: number) {
  let expectedId: string | undefined;
  return (html: string): HistoryRow => {
    const { row, leagueId } = parseMessage(html, league, year);
    if (expectedId && leagueId && leagueId !== expectedId) {
      throw new DomainError('MIXED_YAHOO_LEAGUES', 'These recaps have different league IDs. Choose one league and season at a time.');
    }
    expectedId ??= leagueId;
    return row;
  };
}

export function parseYahooRecap(html: string, league: string, year: number): HistoryRow {
  return parseMessage(html, league, year).row;
}
