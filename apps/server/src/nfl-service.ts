import type { Game, NflField, StatFact } from '@howieszn/domain';

export interface Board { games: Game[]; stats: StatFact[]; partial?: boolean }
export interface NflSource {
  fallbackField(): NflField;
  fetchField(season: number): Promise<NflField>;
  fetchScores(season: number, now: number): Promise<Board>;
  fetchWeek(season: number, now: number): Promise<Board & { week: number }>;
}
interface FeedStatus { lastAttempt: number | null; lastSuccess: number | null; unavailable: boolean }
const initial = (): FeedStatus => ({ lastAttempt: null, lastSuccess: null, unavailable: false });
const minute = 60_000;
function delay(board: Board, now: number) {
  if (board.games.some(g => g.status === 'live' ||
    (g.status === 'scheduled' && g.startsAt <= now + minute))) return 30_000;
  const next = Math.min(...board.games.filter(g => g.status === 'scheduled').map(g => g.startsAt));
  if (next - now < 60 * minute) return Math.min(5 * minute, next - now);
  return 15 * minute;
}

/** One upstream request cycle per feed for the entire private installation.
 * Regular season data is intentionally confined to the read-only week endpoint.
 * Only the playoff board can enter the durable scoring pipeline. */
export function nflService(source: NflSource, now: () => number, publish: () => Promise<void>) {
  let field = source.fallbackField();
  const season = field.season;
  const fieldStatus = initial(), playoffStatus = initial(), weekStatus = initial();
  let playoffs: Board = { games: [], stats: [] };
  let week: Board & { week: number } = { week: 0, games: [], stats: [] };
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
  function trigger() {
    writer = writer.then(async () => {
      if (!closed) await publish();
    }).catch(() => console.error('NFL league updates will retry on the next poll.'));
  }
  function poll<T extends Board | NflField>(status: FeedStatus, read: () => Promise<T>, apply: (data: T) => number, broadcast: boolean) {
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
      }
      if (closed) return;
      if (broadcast) trigger();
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
      }, true);
      poll(playoffStatus, () => source.fetchScores(season, now()), data => {
        if (playoffs.games.length && !data.games.length) throw new Error('Missing postseason schedule');
        playoffs = data;
        return delay(data, now());
      }, true);
      poll(weekStatus, () => source.fetchWeek(season, now()), data => {
        if (data.partial && week.week === data.week) {
          const missing = new Set(data.games.filter(g => g.boxScoreComplete === false).map(g => g.id));
          data.stats.push(...week.stats.filter(row => missing.has(row.gameId)));
        }
        week = data;
        return delay(data, now());
      }, false);
    },
    field: () => field,
    freshField,
    playoffs: () => playoffs,
    status: () => ({ ...playoffStatus }),
    week: () => ({ ...week, feed: { ...weekStatus } }),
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
    }),
    async close() {
      closed = true;
      for (const timer of timers) clearTimeout(timer);
      await writer;
    },
  };
}
