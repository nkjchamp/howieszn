import { validSeason } from './draftRates.ts';
import { benchSpots, DEFAULT_BENCH_SPOTS, isBenchRound, maxBenchSpots } from './bench.ts';
import { draftPool } from './pool.ts';
import { fixtureSeats, isManagerCount } from './fixtures.ts';
import { baseScoring, copy } from './scoring.ts';
import { check, leagueName, POSITIONS, sameData } from './shared.ts';
import type { LeagueState, NflField, Player, Position } from './types.ts';

const skillPositions = ['WR', 'RB', 'TE'] as const;
function depth(players: Player[]) {
  const counts: Record<Position, number> = { QB: 0, RB: 0, WR: 0, TE: 0, K: 0, DEF: 0 };
  for (const p of players) counts[p.position]++;
  return counts;
}

function validField(field: NflField) {
  check(field && Number.isInteger(field.season) && field.season >= 2002 && Number.isFinite(field.asOf)
    && typeof field.source === 'string' && field.source.trim() && typeof field.projected === 'boolean',
    'INVALID_FIELD', 'Choose a dated NFL playoff field.');
  check(Array.isArray(field.teams) && field.teams.length === 14 && field.teams.every(t =>
    t && typeof t.name === 'string' && t.name.trim() && typeof t.code === 'string' && t.code.trim()
    && Number.isInteger(t.seed) && t.seed >= 1 && t.seed <= 7),
    'INVALID_FIELD', 'The playoff field needs 14 seeded NFL teams.');
  const codes = new Set(field.teams.map(t => t.code));
  check(codes.size === 14 && ['AFC', 'NFC'].every(conf =>
    new Set(field.teams.filter(t => t.conference === conf).map(t => t.seed)).size === 7),
    'INVALID_FIELD', 'Each conference needs seven distinct playoff seeds.');
  check(Array.isArray(field.players) && field.players.every(p =>
    p && p.fixture === false && typeof p.name === 'string' && p.name.trim() && typeof p.id === 'string' && p.id.trim()
    && POSITIONS.includes(p.position) && codes.has(p.nflTeam) && Number.isFinite(p.rank)
    && validSeason(p.regularSeason) && (p.pprPerGame === undefined || Number.isFinite(p.pprPerGame)))
    && new Set(field.players.map(p => p.id)).size === field.players.length,
    'INVALID_FIELD', 'Every draftable player needs a unique ID, position and playoff team.');
  const counts = depth(field.players);
  const skill = counts.WR + counts.RB + counts.TE;
  check(skillPositions.every(pos => counts[pos] >= 16) && skill >= 64
    && skill + counts.QB >= 80 && counts.K + counts.DEF >= 16,
    'POOL_TOO_SMALL', 'This player pool cannot fill all 16 starting lineups.');
}

function byes(field: Omit<NflField, 'players'>, liveWeek?: 16): Record<string, string[]> {
  if (liveWeek) return { '1': [] };
  return { '1': field.teams.filter(t => t.seed === 1).map(t => t.code), '2': [], '3': [], '4': [] };
}

export function createNflLeague(options: {
  id: string; name: string; managerNames: string[]; field: NflField; now: number; rehearsal?: boolean; liveWeek?: 16;
}): LeagueState {
  const { id, managerNames, field } = options;
  const name = leagueName(options.name);
  check(Array.isArray(managerNames) && isManagerCount(managerNames.length),
    'INVALID_MANAGER_COUNT', 'Choose 2, 4, 8 or 16 managers.');
  const names = Array.from(managerNames, value => {
    const trimmed = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
    check(trimmed && trimmed.length <= 32, 'INVALID_MANAGER_NAME', 'Enter a name of up to 32 characters for each manager.');
    return trimmed;
  });
  check(new Set(names.map(n => n.normalize().toLowerCase())).size === names.length,
    'DUPLICATE_MANAGER', 'Choose a different display name for each manager.');
  validField(field);
  const { liveWeek } = options;
  check(liveWeek === undefined || (liveWeek === 16 && field.season === 2026 && !options.rehearsal),
    'INVALID_WEEK', 'Choose Week 16 of the 2026 NFL season or a simulated postseason.');
  const { players, ...nfl } = copy(field);
  // Keep seat IDs stable and independent of the display names in invitations.
  const seats = fixtureSeats(managerNames.length);
  seats.managers.forEach((manager, index) => { manager.name = names[index]; });
  seats.teams.forEach((team, index) => {
    const number = Math.floor(index / names.length) + 1;
    const manager = names[index % names.length];
    team.name = names.length === 16 ? manager : manager + ' · Team ' + String(number).padStart(2, '0');
  });
  seats.draft.clock = { seconds: 90, deadlineAt: null, remainingMs: null };
  return {
    id, name, fixture: false, revision: 0, phase: 'setup', round: 1, ...seats, players, nfl,
    ...(liveWeek && { liveWeek }),
    ...(options.rehearsal === true && { rehearsal: true, rehearsalReady: [] }),
    games: [], stats: [], audit: [], byeTeams: byes(nfl, liveWeek), roundFirstKickoffAt: {},
    rules: {
      benchSpots: Math.min(DEFAULT_BENCH_SPOTS, maxBenchSpots(players)),
      ownership: 'team', benchAllocation: 'team', assignmentLock: 'round-start',
      fractionalYardage: true, correctionWindowHours: 48, scoring: { base: baseScoring(), positions: {} },
    },
  };
}

// Restore missing game detail after a feed outage or an upgrade. Never
// import a newer game's stats into an already drafted player pool.
function completeHistory(players: Player[], source: Player[]) {
  const byId = new Map(source.map(p => [p.id, p]));
  let changed = false;
  const result = players.map(player => {
    const saved = player.regularSeason;
    if (!saved || (saved.weeks && saved.lines?.every(line => line.nflTeamWins != null))) return player;
    const match = byId.get(player.id);
    const history = match?.regularSeason;
    if (!history?.lines || match?.position !== player.position || match.nflTeam !== player.nflTeam ||
        saved.games !== history.games || !sameData(saved.stats, history.stats) ||
        (saved.weeks && history.weeks && !sameData(saved.weeks, history.weeks))) return player;
    const addsWeeks = !saved.weeks && history.weeks;
    const addsWins = !saved.lines?.every(line => line.nflTeamWins != null) &&
      history.lines.every(line => line.nflTeamWins != null);
    if (!addsWeeks && !addsWins) return player;
    // An incomplete schedule can leave participation known for only some
    // games. Accept the rest only if all recorded values still agree.
    if (saved.lines && !saved.lines.every(({ nflTeamWins, ...stats }, i) => {
      const { nflTeamWins: incomingWin, ...incomingStats } = history.lines![i];
      return sameData(stats, incomingStats) &&
        (nflTeamWins == null || incomingWin == null || nflTeamWins === incomingWin);
    })) return player;
    changed = true;
    return { ...player, regularSeason: copy({ ...saved, ...history,
      lines: history.lines.map((line, i) => ({ ...line, ...saved.lines?.[i] })),
    }) };
  });
  return changed ? result : players;
}

// The pool follows the field until the draft starts. Afterwards, teams missing
// the playoffs score zero, but no incumbent or queued pick is ever replaced.
export function refreshNflField(state: LeagueState, field: NflField, manual = false): boolean {
  const current = state.nfl!;
  const lobby = state.draft.status === 'lobby';
  // A change in playoff qualification has no bearing on Week 16 scores.
  if (state.liveWeek && !lobby) return false;
  if (field.season !== current.season || field.asOf < current.asOf || (field.projected && !current.projected)) {
    check(!manual, 'STALE_FIELD', 'The NFL feed returned an older field. Your saved field is unchanged.');
    return false;
  }
  validField(field);
  // A smaller pool cannot silently take bench spots away. Keep processing
  // scheduled games in the background even when we cannot replace the field.
  if (lobby && benchSpots(state.rules) > maxBenchSpots(field.players)) {
    check(!manual, 'POOL_TOO_SMALL', 'The new field cannot fill your bench spots. Reduce them in Set Up and try again.');
    return false;
  }
  const { players: incoming, ...nfl } = field;
  let enriched = false;
  if (!lobby) {
    const frozen = completeHistory(state.players, incoming);
    enriched = frozen !== state.players;
    state.players = frozen;
    if (field.projected) return enriched;
  }
  const players = lobby ? completeHistory(incoming, state.players) : incoming;
  const poolChanged = lobby && !sameData(players, state.players);
  if (!manual && !(lobby && state.draftField) && !poolChanged && sameData({ ...current, asOf: nfl.asOf }, nfl)) return enriched;
  if (poolChanged) {
    state.players = copy(players);
    const eligible = new Set(players.map(p => p.id));
    for (const [teamId, ids] of Object.entries(state.draft.queues)) {
      state.draft.queues[teamId] = ids.filter(id => eligible.has(id));
    }
  }
  // Practice and the original board continue to use the pool at draft time.
  if (lobby) delete state.draftField;
  else state.draftField ??= current;
  state.nfl = copy(nfl);
  state.byeTeams = byes(nfl, state.liveWeek);
  return true;
}

// Real NFL pools can be short on TEs or RBs. A second player at the
// same position spends a FLEX spot and must leave one per unfilled team.
// The second extra skill player spends a SFLEX, which could otherwise
// have been filled by a QB. Preserve 16 FLEX spots league-wide as well.
export function draftPositionLimits(state: LeagueState, teamId: string): Set<Position> {
  const blocked = new Set<Position>();
  if (state.fixture || isBenchRound(state)) return blocked;
  const players = new Map(state.players.map(p => [p.id, p]));
  const pool = depth(state.players);
  const spare = { WR: pool.WR - 16, RB: pool.RB - 16, TE: pool.TE - 16 };
  let skillSuperflex = pool.WR + pool.RB + pool.TE - 64;
  // Reserve one natural starter and one FLEX per team. A pooled manager
  // may use any of their teams' slots regardless of which seat is up.
  const pooled = state.rules.draftDestination === 'pool';
  const groups = pooled
    ? state.managers.map(manager => {
      const seats = state.teams.filter(t => t.managerId === manager.id);
      return { count: seats.length, target: seats.some(t => t.id === teamId), roster: depth(draftPool(state, manager.id)) };
    })
    : state.teams.map(t => ({ count: 1, target: t.id === teamId, roster: depth(t.playerIds.map(id => players.get(id)!)) }));
  let flexFilled = false;
  for (const group of groups) {
    let extras = 0;
    for (const pos of skillPositions) {
      const extra = Math.max(0, group.roster[pos] - group.count);
      spare[pos] -= extra;
      extras += extra;
    }
    skillSuperflex -= Math.max(0, extras - group.count);
    if (group.target) flexFilled = extras >= group.count;
  }
  const target = groups.find(group => group.target);
  for (const pos of skillPositions) {
    if (target && target.roster[pos] >= target.count && (spare[pos] <= 0 || (flexFilled && skillSuperflex <= 0))) blocked.add(pos);
  }
  return blocked;
}
