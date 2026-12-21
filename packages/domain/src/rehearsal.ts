import { setFact, setGame, validFact, validGame } from './feed.ts';
import { nflAlive } from './scoring.ts';
import { check } from './shared.ts';
import type { Game, LeagueState, Player, StatFact } from './types.ts';

type Pair = Game['nflTeams'];

export function clearRehearsalReady(state: LeagueState, managerId: string) {
  state.rehearsalReady = state.rehearsalReady?.filter(id => id !== managerId) ?? [];
}

// Pair the lowest remaining seed with the highest in each conference.
// This handles both the Wild Card byes and the Divisional reseeding.
function pairings(state: LeagueState): Pair[] {
  const alive = nflAlive(state, state.round - 1);
  const conferences = (['AFC', 'NFC'] as const).map(conference => state.nfl!.teams
    .filter(team => team.conference === conference && alive.has(team.code) && (state.round !== 1 || team.seed !== 1))
    .sort((a, b) => a.seed - b.seed).map(team => team.code));
  const expected = [0, 6, 4, 2, 1][state.round];
  check(conferences.every(teams => teams.length === expected), 'SCHEDULE_CONFLICT',
    'The previous round must have a winner for every game.');
  if (state.round === 4) return [[conferences[0][0], conferences[1][0]]];
  return conferences.flatMap(teams => teams.slice(0, teams.length / 2)
    .map((home, i): Pair => [teams[teams.length - i - 1], home]));
}

// Replayable across reloads. Fantasy ownership, scoring rules and manager
// decisions cannot affect the simulated NFL results.
function dice(seed: string) {
  let value = 0;
  for (let i = 0; i < seed.length; i++) value = (Math.imul(value, 31) + seed.charCodeAt(i)) >>> 0;
  return (limit: number) => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return Math.floor(value / 4294967296 * limit);
  };
}

type Stats = StatFact['stats'];
function side(players: Player[], lines: Map<string, Stats>, points: number) {
  const active = players.filter(p => !p.inactive).sort((a, b) => a.rank - b.rank);
  const depth = (position: Player['position']) => active.filter(p => p.position === position).map(p => lines.get(p.id)!);
  const [qb] = depth('QB'), [kicker] = depth('K'), [defense] = depth('DEF');
  const [wr1, wr2, wr3, wr4] = depth('WR'), [rb1, rb2, rb3] = depth('RB'), [te1, te2] = depth('TE');
  // Give first-string skill players more touches without excluding their backups.
  const receivers = [wr1, wr1, wr1, wr1, wr2, wr2, wr3, wr4, te1, te1, te2, rb1, rb1, rb2].filter(Boolean);
  const runners = [rb1, rb1, rb1, rb1, rb1, rb1, rb2, rb2, rb3, qb].filter(Boolean);
  return { points, qb, kicker, defense, receivers, runners };
}

function add(line: Stats | undefined, key: keyof Stats, value = 1) {
  // Some frozen pools lack a particular club's passer or kicker. Those
  // plays still count for the NFL team without inventing a draftable player.
  if (line && value) line[key] = (line[key] ?? 0) + value;
}

type Side = ReturnType<typeof side>;
function touchdown(team: Side) {
  team.points += 7;
  add(team.kicker, 'extraPoints');
}

function fieldGoal(team: Side) {
  team.points += 3;
  add(team.kicker, 'fieldGoals');
}

function playHalf(offense: Side, opponent: Side, roll: ReturnType<typeof dice>) {
  const touchdowns = roll(3);
  let passes = roll(touchdowns + 1), rushes = touchdowns - passes;
  for (let i = 9 + roll(7); i > 0; i--) {
    const receiver = offense.receivers[roll(offense.receivers.length)];
    const yards = 3 + roll(16);
    add(offense.qb, 'passingYards', yards);
    add(receiver, 'receivingYards', yards);
    add(receiver, 'receptions');
    if (passes-- > 0) {
      add(offense.qb, 'passingTouchdowns');
      add(receiver, 'receivingTouchdowns');
      touchdown(offense);
    }
  }
  for (let i = 9 + roll(7); i > 0; i--) {
    const runner = offense.runners[roll(offense.runners.length)];
    add(runner, 'rushingYards', 1 + roll(8));
    if (rushes-- > 0) {
      add(runner, 'rushingTouchdowns');
      touchdown(offense);
    } else if (!roll(70)) add(runner, 'fumblesLost');
  }
  for (let i = roll(3); i > 0; i--) fieldGoal(offense);
  add(opponent.defense, 'sacks', roll(4));
  if (!roll(3)) {
    add(offense.qb, 'interceptions');
    add(opponent.defense, 'defensiveInterceptions');
    if (!roll(6)) {
      add(opponent.defense, 'defensiveTouchdowns');
      touchdown(opponent);
    }
  }
}

function publishGame(state: LeagueState, nflTeams: Pair, index: number, now: number, halftime?: Game) {
  const id = `rehearsal-r${state.round}-g${index + 1}`;
  const sourceRevision = halftime ? 2 : 1;
  // A reset gets different outcomes while every saved run remains replayable.
  const run = state.draft.resetRevision ? `${state.id}/${state.draft.resetRevision}` : state.id;
  const roll = dice(`${run}/${id}/${sourceRevision}`);
  const players = state.players.filter(p => nflTeams.includes(p.nflTeam));
  const lines = new Map<string, Stats>(players.map(p => [p.id, {}]));
  if (halftime) {
    // Continue from the exact first half that managers saw, even after a restart.
    for (const fact of state.stats) if (fact.gameId === id) lines.set(fact.playerId, { ...fact.stats });
  }
  const [away, home] = nflTeams.map((code, i) =>
    side(players.filter(p => p.nflTeam === code), lines, halftime?.scores?.[i] ?? 0));
  playHalf(away, home, roll);
  playHalf(home, away, roll);
  // An overtime field goal breaks a tie in a simulated NFL game. Fantasy
  // matchups still go through the league's own scoring and tiebreakers.
  if (halftime && home.points === away.points) fieldGoal(roll(2) ? away : home);
  const game: Game = {
    id, nflTeams, round: state.round, sourceRevision, startsAt: halftime?.startsAt ?? now,
    ...(halftime && { completedAt: now }), status: halftime ? 'final' : 'live',
    winner: halftime ? nflTeams[away.points > home.points ? 0 : 1] : null,
    detail: halftime ? 'Final' : 'Halftime', scores: [away.points, home.points], boxScoreComplete: !!halftime,
  };
  validGame(state, game);
  setGame(state, game);
  for (const player of players) {
    const stats = lines.get(player.id)!;
    const fact = {
      gameId: id, playerId: player.id, sourceRevision, stats,
      winBonusEligible: player.position === 'DEF' || Object.keys(stats).length > 0,
    };
    validFact(state, fact);
    setFact(state, fact);
  }
}

export function playRehearsal(state: LeagueState, stage: 'halftime' | 'final', now: number) {
  check(state.phase === 'active', 'NOT_ACTIVE', 'Complete the rehearsal draft to play a round.');
  const games = state.games.filter(g => g.round === state.round);
  const schedule = pairings(state);
  if (stage === 'halftime') {
    check(!games.length, 'ROUND_STARTED', 'This rehearsal round already started.');
    state.roundFirstKickoffAt = { ...state.roundFirstKickoffAt, [state.round]: now };
  } else {
    check(stage === 'final' && games.length === schedule.length && games.every(g => g.status === 'live'),
      'NOT_HALFTIME', 'Only a round at halftime can play to the finish.');
  }
  schedule.forEach((teams, i) => publishGame(state, teams, i, now, games[i]));
}
