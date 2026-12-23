import { checkWeek16 } from './nfl-box.ts';
import type { Game, NflField, StatFact } from '@howieszn/domain';

export interface Board { games: Game[]; stats: StatFact[]; partial?: boolean }
type Week = Board & { week: number };
export type NflUpdate = 'field' | 'playoffs' | 'liveWeek';
export interface NflSource {
  fallbackField(): NflField;
  fetchField(season: number): Promise<NflField>;
  fetchScores(season: number, now: number): Promise<Board>;
  fetchWeek(season: number, now: number): Promise<Week>;
  fetchLiveWeek?(season: number, now: number): Promise<Week>;
}
interface FeedStatus { lastAttempt: number | null; lastSuccess: number | null; unavailable: boolean }
const initial = (): FeedStatus => ({ lastAttempt: null, lastSuccess: null, unavailable: false });
const minute = 60_000;
function delay(board: Board, now: number) {
  const next = Math.min(...board.games.filter(g => g.status === 'scheduled').map(g => g.startsAt)) - now;
  if (next <= 0) return 30_000;
  if (next <= minute || board.games.some(g => g.status === 'live')) return Math.min(30_000, next);
  return next < 60 * minute ? Math.min(5 * minute, next) : 15 * minute;
}

// A failed summary cannot clear points already earned. Don't mutate the
// provider snapshot, which may be shared by multiple readers.
function retainLines(previous: Week, data: Week): Week {
  if (!data.partial || previous.week !== data.week) return data;
  const missing = new Set(data.games.filter(g => g.boxScoreComplete === false).map(g => g.id));
  const saved = previous.stats.filter(row => missing.has(row.gameId));
  return { ...data, stats: [...data.stats.filter(row => !missing.has(row.gameId)), ...saved] };
}

/** One upstream cycle per feed. The moving regular-season view is read-only.
 * A separately validated Week 16 board drives only live rehearsal rooms. */
export function nflService(source: NflSource, now: () => number, publish: (update: NflUpdate) => Promise<void>) {
  let field = source.fallbackField();
  const season = field.season;
  const fieldStatus = initial(), playoffStatus = initial(), weekStatus = initial();
  let playoffs: Board = { games: [], stats: [] };
  let week: Week = { week: 0, games: [], stats: [] };
  let exhibition: Week = { week: 16, games: [], stats: [] };
  const liveStatus = initial();
  const firstKickoffAt = () => exhibition.games.length ? Math.min(...exhibition.games.map(g => g.startsAt)) : null;
  let closed = false;
  const timers = new Set<NodeJS.Timeout>();
  let writer = Promise.resolve();
  let pendingField: Promise<NflField> | undefined;

  // Share only an in-flight read, never the last result or the offline seed.
  // Only a scheduled poll may publish to every live league.
  async function freshField() {
    if (closed) throw new Error('NFL feed closed');
    pendingField ??= source.fetchField(season).then(data => {
      if (closed || data.season !== season || data.teams.length !== 14 || !data.players.length ||
          !Number.isFinite(data.asOf) || data.asOf < field.asOf || (!field.projected && data.projected)) {
        throw new Error('Invalid playoff field');
      }
      return data;
    }).finally(() => { pendingField = undefined; });
    return pendingField;
  }
  function trigger(update: NflUpdate) {
    writer = writer.then(async () => {
      if (!closed) await publish(update);
    }).catch(() => console.error('NFL league updates will retry on the next poll.'));
  }
  function poll<T extends Board | NflField>(status: FeedStatus, read: () => Promise<T>, apply: (data: T) => number, broadcast?: NflUpdate) {
    async function run() {
      status.lastAttempt = now();
      let wait = minute;
      try {
        const data = await read();
        if (closed) return;
        wait = apply(data);
        status.unavailable = 'partial' in data && data.partial === true;
        if (status.unavailable) wait = Math.min(wait, minute);
        else status.lastSuccess = now();
      } catch {
        // Keep the last complete snapshot across timeouts and malformed upstream replies.
        status.unavailable = true;
        if (broadcast === 'liveWeek') wait = Math.min(minute, delay(exhibition, now()));
      }
      if (closed) return;
      if (broadcast) trigger(broadcast);
      const timer = setTimeout(() => { timers.delete(timer); void run(); }, wait).unref();
      timers.add(timer);
    }
    void run();
  }
  return {
    start() {
      poll(fieldStatus, freshField, data => {
        field = data;
        return field.projected ? 60 * minute : 180 * minute;
      }, 'field');
      poll(playoffStatus, () => source.fetchScores(season, now()), data => {
        if (playoffs.games.length && !data.games.length) throw new Error('Missing postseason schedule');
        playoffs = data;
        return delay(data, now());
      }, 'playoffs');
      poll(weekStatus, () => source.fetchWeek(season, now()), data => {
        week = retainLines(week, data);
        return delay(data, now());
      });
      if (season === 2026) {
        poll(liveStatus, () => source.fetchLiveWeek?.(season, now()) ?? source.fetchWeek(season, now()), data => {
          if (data.week !== 16) throw new Error('Missing Week 16 schedule');
          checkWeek16(data.games, exhibition.games);
          exhibition = retainLines(exhibition, data);
          return delay(data, now());
        }, 'liveWeek');
      }
    },
    field: () => field,
    freshField,
    playoffs: () => playoffs,
    status: () => ({ ...playoffStatus }),
    week: () => ({ ...week, feed: { ...weekStatus } }),
    liveWeek: () => ({ ...exhibition, week: 16 as const, feed: { ...liveStatus }, firstKickoffAt: firstKickoffAt() }),
    health: () => ({
      season, field: {
        ...fieldStatus, asOf: field.asOf, projected: field.projected, teams: field.teams.length, players: field.players.length,
        // Aggregate public feed coverage only. No league or scoring settings.
        fppg: {
          seasonTotals: field.players.filter(p => p.regularSeason).length,
          gameLogs: field.players.filter(p => p.regularSeason?.lines).length,
          datedLogs: field.players.filter(p => p.regularSeason?.weeks).length,
          winResults: field.players.filter(p => p.regularSeason?.lines?.every(line => line.nflTeamWins != null)).length,
        },
      },
      playoffs: { ...playoffStatus, games: playoffs.games.length },
      regular: { ...weekStatus, week: week.week, games: week.games.length, rows: week.stats.length },
      liveWeek: { ...liveStatus, week: 16, firstKickoffAt: firstKickoffAt(), games: exhibition.games.length, rows: exhibition.stats.length },
    }),
    async close() {
      closed = true;
      for (const timer of timers) clearTimeout(timer);
      await writer;
    },
  };
}
