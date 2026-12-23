import type { Command, Game, LeagueState, StatFact } from './types.ts';
import { copy, STAT_DEFINITIONS } from './scoring.ts';
import { check, player, sameData } from './shared.ts';
import { refreshNflField } from './nfl.ts';

export function validGame(state: LeagueState, g: Game) {
  check(g && typeof g.id === 'string' && g.id.length > 0 && Number.isInteger(g.round) && g.round >= 1 && g.round <= 4,
    'INVALID_FEED', 'Invalid game identity/round');
  check(Array.isArray(g.nflTeams) && g.nflTeams.length === 2 &&
    g.nflTeams.every(t => typeof t === 'string') && g.nflTeams[0] !== g.nflTeams[1],
    'INVALID_FEED', 'Game requires two different NFL teams');
  check(Number.isFinite(g.startsAt) && ['scheduled', 'live', 'final'].includes(g.status)
    && Number.isInteger(g.sourceRevision) && g.sourceRevision >= 0, 'INVALID_FEED', 'Invalid game state');
  if (g.scores !== undefined) {
    check(Array.isArray(g.scores) && g.scores.length === 2 && g.scores.every(n => Number.isInteger(n) && n >= 0),
      'INVALID_FEED', 'Expected two NFL scores.');
  }
  if (g.detail !== undefined) check(typeof g.detail === 'string', 'INVALID_FEED', 'Invalid game clock.');
  if (g.boxScoreComplete !== undefined) check(typeof g.boxScoreComplete === 'boolean', 'INVALID_FEED', 'Invalid game coverage.');
  if (g.completedAt !== undefined) {
    check(Number.isFinite(g.completedAt) && g.completedAt >= g.startsAt,
      'INVALID_FEED', 'Game completion must be an explicit valid timestamp after kickoff');
  }
  check(g.winner === null || g.nflTeams.includes(g.winner), 'INVALID_FEED', 'Winner must be a participating NFL team');
  if (g.status === 'final' && !g.winner) {
    check(state.liveWeek && g.scores && g.scores[0] === g.scores[1],
      'INVALID_FEED', 'A final requires a winner or a tied regular-season score.');
  }
  check(!state.games.some(other => other.id !== g.id && other.round === g.round && other.nflTeams.some(t => g.nflTeams.includes(t))),
    'INVALID_FEED', 'An NFL team cannot appear in multiple games in one playoff round');
}

export function validFact(state: LeagueState, f: StatFact) {
  check(f && typeof f.playerId === 'string' && typeof f.gameId === 'string'
    && Number.isInteger(f.sourceRevision) && f.sourceRevision >= 0, 'INVALID_FEED', 'Invalid statistic identity/revision');
  const p = player(state, f.playerId), g = state.games.find(g => g.id === f.gameId);
  check(g && g.nflTeams.includes(p.nflTeam), 'INVALID_FEED', 'Player does not belong to that game');
  check(f.winBonusEligible === null || typeof f.winBonusEligible === 'boolean',
    'INVALID_FEED', 'Supply explicit win-bonus eligibility or unresolved null');
  check(f.stats && typeof f.stats === 'object' && !Array.isArray(f.stats), 'INVALID_FEED', 'Statistics must be an object');
  for (const [key, value] of Object.entries(f.stats)) {
    check(Object.hasOwn(STAT_DEFINITIONS, key) && key !== 'nflTeamWins' &&
      typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 100000000,
      'INVALID_FEED', 'Statistics need known finite values. NFL wins derive from game outcomes.');
  }
}

// Poll times are useful for ordering. Matching game clocks and box scores
// don't justify new league revisions or invalidating other managers' drafts.
function unchanged(state: LeagueState, prior: Game | StatFact, incoming: Game | StatFact) {
  return incoming.sourceRevision <= prior.sourceRevision ||
    (!state.fixture && sameData({ ...prior, sourceRevision: incoming.sourceRevision }, incoming));
}

export function setFact(state: LeagueState, fact: StatFact): boolean {
  const i = state.stats.findIndex(f => f.gameId === fact.gameId && f.playerId === fact.playerId);
  if (i >= 0 && unchanged(state, state.stats[i], fact)) return false;
  if (i >= 0) state.stats[i] = copy(fact);
  else state.stats.push(copy(fact));
  return true;
}

export function setGame(state: LeagueState, game: Game): boolean {
  const i = state.games.findIndex(g => g.id === game.id);
  const value = copy(game);
  if (i >= 0) {
    const prior = state.games[i];
    if (value.status === 'final' && value.completedAt === undefined && prior.completedAt !== undefined) {
      value.completedAt = prior.completedAt;
    }
    if (unchanged(state, prior, value)) return false;
    state.games[i] = value;
  } else state.games.push(value);
  return true;
}

export function syncNfl(state: LeagueState, batch: Extract<Command, { type: 'nfl.sync' }>, now: number) {
  check(!state.rehearsal, 'REHEARSAL_FROZEN', 'Rehearsals use the saved NFL field and simulated playoff scores.');
  check(!state.fixture && state.nfl, 'NOT_NFL', 'Only an NFL league accepts NFL updates.');
  check(state.liveWeek === batch.liveWeek, 'INVALID_FEED', 'The schedule does not match this league.');
  check(Array.isArray(batch.games) && Array.isArray(batch.stats), 'INVALID_FEED', 'Supply game and statistic updates.');
  let changed = batch.field ? refreshNflField(state, batch.field) : false;
  const complete = new Map<string, Game>();
  const skipped = new Set<string>();
  for (const incoming of batch.games) {
    const prior = state.games.find(g => g.id === incoming.id);
    if (state.liveWeek) {
      check(incoming.round === 1 && (!prior || sameData(incoming.nflTeams, prior.nflTeams)),
        'INVALID_FEED', 'Week 16 requires one fixed matchup per NFL team.');
      // A regressed scheduled status must never reopen a live player's slot.
      if (prior?.status === 'live' && incoming.status === 'scheduled') {
        skipped.add(incoming.id);
        continue;
      }
    }
    if (prior && (prior.sourceRevision > incoming.sourceRevision ||
      (prior.status === 'final' && (incoming.status !== 'final' ||
        (prior.boxScoreComplete && !incoming.boxScoreComplete))))) {
      skipped.add(incoming.id);
      continue;
    }
    const game = { ...incoming };
    if (game.status === 'final') {
      game.completedAt ??= prior?.completedAt ?? now;
      if (game.boxScoreComplete) complete.set(game.id, game);
    }
    validGame(state, game);
    if (setGame(state, game)) changed = true;
  }
  if (state.liveWeek) check(state.games.length <= 16, 'INVALID_FEED', 'Week 16 has 16 games.');
  if (changed) {
    const first: Record<string, number> = {};
    for (const game of state.games) first[game.round] = Math.min(first[game.round] ?? Infinity, game.startsAt);
    state.roundFirstKickoffAt = first;
  }

  const players = new Map(state.players.map(p => [p.id, p]));
  const present = new Map<string, Set<string>>();
  for (const fact of batch.stats) {
    if (skipped.has(fact.gameId)) continue;
    const game = state.games.find(g => g.id === fact.gameId);
    if (!game || game.sourceRevision > fact.sourceRevision) continue;
    if (!present.has(game.id)) present.set(game.id, new Set());
    present.get(game.id)!.add(fact.playerId);
    // The league may have drafted from an earlier projection. Most NFL
    // box scores also include players outside the fantasy position pool.
    const p = players.get(fact.playerId);
    if (!p || !game.nflTeams.includes(p.nflTeam)) continue;
    validFact(state, fact);
    if (setFact(state, fact)) changed = true;
  }
  for (const game of complete.values()) {
    const seen = present.get(game.id);
    if (!game.nflTeams.every(code => seen?.has('def-' + code))) continue;
    // Only a complete final box means no recorded production. A missing
    // summary, omitted game or live box must leave previous scores intact.
    for (const p of state.players) {
      if (!game.nflTeams.includes(p.nflTeam) || seen?.has(p.id)) continue;
      if (setFact(state, {
        playerId: p.id, gameId: game.id, sourceRevision: game.sourceRevision, stats: {}, winBonusEligible: false,
      })) changed = true;
    }
  }
  return changed;
}
