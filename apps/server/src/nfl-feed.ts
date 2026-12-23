import type { Game, StatFact } from '@howieszn/domain';
import { boxScore, checkWeek16, schedule, type Board } from './nfl-box.ts';

interface Scores { games: Game[]; stats: StatFact[]; partial?: true }
interface Week extends Scores { week: number }
const MINUTE = 60_000;

async function request(path: string): Promise<unknown> {
  const response = await fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/' + path, {
    signal: AbortSignal.timeout(8_000), headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error('NFL data unavailable (' + response.status + ')');
  return response.json();
}

/** One feed for the whole server, including all leagues and spectators.
 * Read only confirmed playoff fixtures. Week 4 or 5 can be the Super Bowl. */
export function createScoreFeed(read = request) {
  const boards = new Map<string, { until: number; week: number; games: Game[] }>();
  const finals = new Map<string, { until: number; score: ReturnType<typeof boxScore> }>();

  // The read-only current-week view and the exhibition can poll the same
  // event simultaneously. Coalesce a burst without reusing a live box when
  // the scoreboard has already moved on or a game has gone final.
  const summaries = new Map<string, { until: number; result: Promise<ReturnType<typeof boxScore>> }>();
  async function board(season: number, now: number, query?: { type: 2 | 3; week: number }) {
    const path = query ? `scoreboard?dates=${season}&seasontype=${query.type}&week=${query.week}` : 'scoreboard';
    const key = season + ':' + path;
    const cached = boards.get(key);
    if (cached && cached.until > now) return cached;
    const payload = await read(path) as Board;
    if (!Array.isArray(payload.events)) throw new Error('Invalid NFL schedule');
    const active = payload.season?.type === 2 && payload.season.year === season;
    if (query?.type === 2 && (!active || payload.week?.number !== query.week)) {
      throw new Error('Unexpected NFL week');
    }
    const week = query?.week ?? (active ? payload.week?.number : 0);
    if (week === undefined) throw new Error('Missing NFL week');
    const games = week ? schedule(payload, season, week, query?.type === 3, now) : [];
    // A pinned read drives draft closure. Verify the actual schedule on
    // each poll even if every game is currently listed as scheduled.
    if (query?.type === 2) {
      checkWeek16(games);
      return { until: now, week, games };
    }
    // Recheck when the next game starts, and on every poll during play.
    let until = now + 10 * MINUTE;
    for (const game of games) {
      if (game.status === 'live') until = now;
      if (game.status === 'scheduled') until = Math.min(until, game.startsAt);
    }
    const entry = { until, week, games };
    boards.set(key, entry);
    return entry;
  }

  async function summarize(games: Game[], now: number): Promise<Scores> {
    const scores: Scores = { games: [], stats: [] };
    for (const [id, cached] of finals) if (cached.until <= now) finals.delete(id);
    for (const [key, entry] of summaries) if (entry.until <= now) summaries.delete(key);
    // Limit concurrent summary requests on a cold start or a busy Sunday.
    for (let start = 0; start < games.length; start += 4) {
      const batch = await Promise.all(games.slice(start, start + 4).map(async game => {
        if (game.status === 'scheduled') return { game, stats: [] };
        const cached = finals.get(game.id);
        if (cached && game.status === 'final' && cached.score.game.round === game.round &&
            cached.score.game.startsAt === game.startsAt && cached.score.game.nflTeams.every((t, i) => t === game.nflTeams[i]) &&
            cached.score.game.scores?.every((score, i) => score === game.scores?.[i])) return cached.score;
        const key = [game.id, game.round, game.startsAt, ...game.nflTeams, game.status, game.detail, ...(game.scores ?? [])].join(':');
        try {
          const id = game.id.slice('espn-game-'.length);
          let entry = summaries.get(key);
          if (!entry) {
            // Keep only the normalized lines, never the full ESPN play history.
            const result = read('summary?event=' + id).then(data => boxScore({ ...game, sourceRevision: now }, data));
            entry = { until: now + 15_000, result };
            summaries.set(key, entry);
          }
          const score = await entry.result;
          if (score.game.boxScoreComplete) {
            const recent = now - (score.game.completedAt ?? game.startsAt) < 3 * 24 * 60 * MINUTE;
            finals.set(game.id, { until: now + (recent ? 10 : 360) * MINUTE, score });
          }
          return score;
        } catch {
          summaries.delete(key);
          // Keep kickoff locks and the NFL score while withholding unverified
          // totals. A failed box must never be treated as a team of DNPs.
          scores.partial = true;
          return { game: { ...game, boxScoreComplete: false }, stats: [] };
        }
      }));
      for (const result of batch) {
        scores.games.push(result.game);
        scores.stats.push(...result.stats);
      }
    }
    return scores;
  }

  return {
    async fetchScores(season: number, now: number): Promise<Scores> {
      const weeks = await Promise.allSettled([1, 2, 3, 4, 5].map(week => board(season, now, { type: 3, week })));
      const available = weeks.filter(week => week.status === 'fulfilled');
      if (!available.length) throw new Error('NFL playoff schedule unavailable');
      const games = available.flatMap(week => week.value.games).sort((a, b) => a.startsAt - b.startsAt);
      const results = await summarize(games, now);
      if (available.length !== weeks.length) results.partial = true;
      return results;
    },

    /** Only exhibition leagues score this fixed schedule. It must keep
     * accepting finals and corrections when the default board rolls over. */
    async fetchLiveWeek(season: number, now: number): Promise<Week> {
      if (season !== 2026) throw new Error('The live rehearsal is pinned to the 2026 season');
      const slate = await board(season, now, { type: 2, week: 16 });
      return { week: 16, ...await summarize(slate.games, now) };
    },

    /** Separate read-only regular-season look-in. Never mix into the bracket. */
    async fetchWeek(season: number, now: number): Promise<Week> {
      const current = await board(season, now);
      return { week: current.week, ...await summarize(current.games, now) };
    },
  };
}

export const { fetchScores, fetchWeek, fetchLiveWeek } = createScoreFeed();
