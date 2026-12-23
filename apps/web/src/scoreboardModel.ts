import {
  matchLabel, playerGame, roundLineup, type BracketGame, type LeagueState, type Team,
} from '@howieszn/domain';

export function scoreStatus(game: BracketGame, rehearsal = false, liveWeek?: 16) {
  const match = game.matchup;
  if (!match) return 'Pending';
  if (match.status === 'review') return 'Under review';
  if (match.status === 'settled') {
    if (liveWeek) return game.winnerId ? 'Final' : 'Final · Tie';
    if (match.correction?.status === 'applied') return 'Corrected';
    if (match.correction?.status === 'kept') return 'Result kept';
    return 'Settled';
  }
  if (match.status === 'tied') return 'Tied';
  if (match.status === 'ready') return rehearsal ? 'Pending review' : 'Awaiting result';
  return game.scores ? rehearsal ? 'Halftime' : 'Provisional' : 'Upcoming';
}

// Count actual NFL games for this starting lineup only. Byes, eliminated
// NFL players and bench players cannot add points in a later game this round.
export function startersLeft(state: LeagueState, team: Team, round: number) {
  let live = 0, scheduled = 0;
  for (const id of Object.values(roundLineup(team, round))) {
    const player = state.players.find(value => value.id === id);
    const status = player && playerGame(state, player, round)?.status;
    if (status === 'live') live++;
    if (status === 'scheduled') scheduled++;
  }
  return { live, scheduled };
}

interface RecordRow {
  id: string;
  name: string;
  stage: number;
  alive: number;
  wins: number;
  losses: number;
  ties: number;
  hundredths: number;
}

function compare(a: RecordRow, b: RecordRow) {
  return b.stage - a.stage || b.alive - a.alive || b.wins - a.wins || b.hundredths - a.hundredths;
}

// The bracket owns advancement. In particular it retains published scores
// during review and includes each captured player only on the team that
// actually started them that round. Never re-score a roster here.
export function managerStandings(state: LeagueState, rounds: BracketGame[][]) {
  const rows = state.managers.map<RecordRow>(manager => ({
    id: manager.id, name: manager.name, stage: 1, wins: 0, losses: 0, ties: 0, hundredths: 0,
    alive: state.teams.filter(team => team.managerId === manager.id).length,
  }));
  const managers = new Map(rows.map(row => [row.id, row]));
  let started = false;
  let provisional = false;
  for (const game of rounds.flat()) {
    const { scores } = game;
    if (!game.matchup || !scores) continue;
    started = true;
    const tied = state.liveWeek && game.matchup.status === 'settled' && !game.winnerId;
    if (!game.winnerId && !tied) provisional = true;
    game.teams.forEach((team, i) => {
      if (!team) return;
      const row = managers.get(team.managerId)!;
      // Sum integer hundredths so exact ties remain ties.
      row.hundredths += Math.round(scores[i] * 100);
      if (tied) row.ties++;
      if (!game.winnerId) return;
      if (game.winnerId === team.id) {
        row.wins++;
        if (!state.liveWeek) row.stage = Math.max(row.stage, game.round + 1);
      } else {
        row.losses++;
        if (!state.liveWeek) row.alive--;
      }
    });
  }
  let rank = 0;
  // Equal team counts make total starting points comparable, even during play.
  const order = state.liveWeek ? (a: RecordRow, b: RecordRow) => b.hundredths - a.hundredths : compare;
  const standings = rows.sort(order).map((row, index) => {
    if (index === 0 || order(row, rows[index - 1]) !== 0) rank = index + 1;
    const reached = state.liveWeek ? 'Week 16' : row.stage > 4 ? (state.phase === 'archived' ? 'Champion' : 'Won Super Bowl')
      : matchLabel(row.stage);
    return { ...row, rank: started ? rank : null, points: started ? row.hundredths / 100 : null, reached };
  });
  return { standings, provisional };
}
