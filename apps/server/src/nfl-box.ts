import type { Game, StatFact, StatKey } from '@howieszn/domain';

// ESPN site scoreboard and summary use the same competition envelope.
interface Competitor {
  homeAway: 'home' | 'away';
  team: { abbreviation: string };
  score: string;
  winner?: boolean;
}
interface Competition {
  id: string;
  competitors: Competitor[];
  timeValid?: boolean;
  status: { type: { state: string; name: string; completed: boolean; shortDetail?: string } };
  notes?: { headline?: string }[];
}
interface Event {
  id: string;
  date: string;
  week: { number: number };
  season: { year: number; type: number };
  competitions: Competition[];
}
export interface Board {
  season?: Event['season'];
  week?: Event['week'];
  events: Event[];
}
interface Group {
  name: string;
  keys: string[];
  athletes: { athlete: { id: string }; stats: string[] }[];
  totals: string[];
}
interface Summary {
  header: { id: string; competitions: Competition[] };
  meta?: { lastPlayWallClock?: string };
  boxscore: { players: { team: { abbreviation: string }; statistics: Group[] }[] };
}

function verify(ok: unknown): asserts ok {
  if (!ok) throw new Error('Incomplete NFL game data');
}

function integer(value: string): number {
  verify(/^-?\d+$/.test(value) && Number.isSafeInteger(Number(value)));
  return Number(value);
}

function result(competition: Competition, round: number, startsAt: number, now: number): Game {
  const away = competition.competitors.find(c => c.homeAway === 'away');
  const home = competition.competitors.find(c => c.homeAway === 'home');
  verify(away && home && Number.isFinite(startsAt) && /^\d+$/.test(competition.id));
  const nflTeams: Game['nflTeams'] = [away.team.abbreviation, home.team.abbreviation];
  verify(nflTeams[0] !== nflTeams[1] && nflTeams.every(t => /^[A-Z]{2,3}$/.test(t)));
  const type = competition.status.type;
  const game: Game = {
    id: 'espn-game-' + competition.id, nflTeams, startsAt, sourceRevision: now,
    round, status: 'scheduled', winner: null, detail: type.shortDetail,
  };
  if (type.state === 'pre') return game;
  const scores: [number, number] = [integer(away.score), integer(home.score)];
  verify(scores.every(score => score >= 0));
  if (type.state === 'in') return { ...game, scores, status: 'live' };
  verify(type.state === 'post' && type.completed && type.name.startsWith('STATUS_FINAL'));
  // A regular-season tie may be displayed, never settled as a playoff victory.
  const winner = scores[0] === scores[1] ? null : scores[0] > scores[1] ? away : home;
  verify(!winner || winner.winner === true);
  return { ...game, scores, status: 'final', winner: winner?.team.abbreviation ?? null };
}

/** Weeks 4 and 5 vary by season. A Pro Bowl or a TBD slot is never a game. */
export function schedule(board: Board, season: number, week: number, postseason: boolean, now: number) {
  const games: Game[] = [];
  for (const event of board.events) {
    if (event.season.year !== season || event.season.type !== (postseason ? 3 : 2) || event.week.number !== week) continue;
    const match = event.competitions[0];
    if (postseason && week >= 4 && !match.notes?.some(n => /super bowl/i.test(n.headline ?? ''))) continue;
    if (match.timeValid === false || match.competitors.some(c => c.team.abbreviation === 'TBD')) continue;
    verify(event.id === match.id);
    const game = result(match, postseason ? Math.min(week, 4) : 1, Date.parse(event.date), now);
    verify(!postseason || game.status !== 'final' || game.winner !== null);
    games.push(game);
  }
  return games;
}

// The Week 16 rehearsal needs every club's kickoff to lock starters safely.
// Don't accept a rollover, an omitted game, or a replacement event ID that
// would disconnect an existing box score from its saved fantasy players.
const clubs = new Set('ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WSH'.split(' '));

export function checkWeek16(games: Game[], previous: Game[] = []) {
  const teams = games.flatMap(g => g.nflTeams);
  verify(games.length === 16 && new Set(games.map(g => g.id)).size === 16
    && teams.length === 32 && new Set(teams).size === 32 && teams.every(code => clubs.has(code)));
  for (const game of games) {
    verify(game.id && game.round === 1 && game.nflTeams.length === 2 && Number.isFinite(game.startsAt));
    if (previous.length) {
      const prior = previous.find(g => g.id === game.id);
      verify(prior && prior.nflTeams.every((code, i) => game.nflTeams[i] === code));
    }
  }
}

// Bind by the provider's keys, not column offsets. Game-level passing yards
// are net of sacks. The individual passing lines are the fantasy inputs.
const columns: Record<string, StatKey[]> = {
  passing: ['passingYards', 'passingTouchdowns', 'interceptions'],
  rushing: ['rushingYards', 'rushingTouchdowns'],
  receiving: ['receptions', 'receivingYards', 'receivingTouchdowns'],
  fumbles: ['fumblesLost'],
  kicking: ['fieldGoals', 'extraPoints'],
  kickReturns: [], puntReturns: [],
};

function value(group: Group, row: string[], key: StatKey): number {
  if (key === 'fieldGoals' || key === 'extraPoints') {
    const column = key === 'fieldGoals' ? 'fieldGoalsMade/fieldGoalAttempts' : 'extraPointsMade/extraPointAttempts';
    const pair = row[group.keys.indexOf(column)];
    verify(/^\d+\/\d+$/.test(pair));
    const [made, attempted] = pair.split('/').map(integer);
    verify(made <= attempted);
    return made;
  }
  const raw = integer(row[group.keys.indexOf(key === 'defensiveInterceptions' ? 'interceptions' : key)]);
  verify(raw >= 0 || key.endsWith('Yards'));
  return raw;
}

/** A full replacement per player. Never increment a running counter from a poll. */
export function boxScore(boardGame: Game, payload: unknown): { game: Game; stats: StatFact[] } {
  const summary = payload as Summary;
  const competition = summary.header.competitions[0];
  const game = result(competition, boardGame.round, boardGame.startsAt, boardGame.sourceRevision);
  verify(summary.header.id === competition.id && game.id === boardGame.id &&
    game.nflTeams.every((t, i) => boardGame.nflTeams[i] === t) && game.status !== 'scheduled');
  const final = game.status === 'final';
  // Do not close a game in the brief interval when the two endpoints disagree.
  verify(final === (boardGame.status === 'final'));
  if (final) {
    verify(game.winner === boardGame.winner && game.scores?.every((s, i) => s === boardGame.scores?.[i]));
  }
  const facts = new Map<string, StatFact>();
  function fact(playerId: string) {
    const entry = facts.get(playerId) ?? {
      gameId: game.id, playerId, sourceRevision: game.sourceRevision, stats: {}, winBonusEligible: true,
    };
    facts.set(playerId, entry);
    return entry;
  }
  for (const team of game.nflTeams) {
    const groups = summary.boxscore.players.find(row => row.team.abbreviation === team)?.statistics;
    verify(groups && new Set(groups.map(g => g.name)).size === groups.length);
    const group = (name: string) => groups.find(g => g.name === name);
    for (const [name, keys] of Object.entries(columns)) {
      const section = group(name);
      if (!section) {
        verify(!final || !keys.length);
        continue;
      }
      const totals: StatFact['stats'] = {};
      verify(new Set(section.athletes.map(a => a.athlete.id)).size === section.athletes.length);
      if (final && ['passing', 'rushing', 'receiving'].includes(name)) verify(section.athletes.length);
      // Explicit participation means an individual stat line, including
      // missed kicks, targets without a catch and special-teams returns.
      for (const row of section.athletes) {
        verify(/^\d+$/.test(row.athlete.id));
        const entry = fact('espn-' + row.athlete.id);
        for (const key of keys) {
          const raw = value(section, row.stats, key);
          totals[key] = (totals[key] ?? 0) + raw;
          if (raw) entry.stats[key] = raw;
        }
      }
      if (final && (section.athletes.length || section.totals.length)) {
        for (const key of keys) {
          if (key !== 'passingYards') verify((totals[key] ?? 0) === value(section, section.totals, key));
        }
      }
    }
    // Team totals also account for team sacks and touchdowns without a
    // credited defender. An interception TD is already in defensiveTouchdowns.
    const defense = group('defensive'), picks = group('interceptions');
    if (final) verify(defense?.totals.length && picks && (!picks.athletes.length || picks.totals.length));
    if (defense?.totals.length) {
      const stats = fact('def-' + team).stats;
      stats.sacks = value(defense, defense.totals, 'sacks');
      stats.defensiveTouchdowns = value(defense, defense.totals, 'defensiveTouchdowns');
      stats.defensiveInterceptions = picks?.totals.length ? value(picks, picks.totals, 'defensiveInterceptions') : 0;
    }
  }
  if (final) {
    game.boxScoreComplete = true;
    // The domain pins first verified receipt when ESPN omits a final clock.
    // "modified" timestamps can refer to a correction months after kickoff.
    const lastPlay = Date.parse(summary.meta?.lastPlayWallClock ?? '');
    if (lastPlay >= game.startsAt && lastPlay <= game.sourceRevision) game.completedAt = lastPlay;
  }
  return { game, stats: Array.from(facts.values()) };
}
