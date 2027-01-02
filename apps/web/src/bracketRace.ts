import type { SampleBoard, SampleGame, SampleResult, SampleSide, SeasonDraft } from '@howieszn/domain';
import { managerSchedule, tournamentModel, type ManagerGame, type TreeMatch } from './tournamentModel.ts';

// Ownership can change repeatedly. Compare each winner's tipoff owner with
// that game's ruling, without consulting the original assignment or a preview.
export function bracketRace(draft: SeasonDraft, board: SampleBoard, results: SampleResult[], manager: string) {
  const { rounds, remaining } = tournamentModel(board);
  const rows = new Map(draft.members.map(m => [m.id, { ...m, left: 0, takeovers: 0 }]));
  for (const side of remaining) rows.get(side.memberId)!.left++;
  const schedule = managerSchedule(rounds, board.playIns, manager);
  const posted = new Map<string, { game: SampleGame; winner: SampleSide; loser: SampleSide; number: number }>();
  const playIns = (board.playIns ?? []).map(game => ({ game, number: 0 }));
  for (const { game, number } of [...rounds.flat(), ...playIns]) {
    if (!game?.away || !game.result) continue;
    const homeWon = game.winnerId === game.home.id;
    const winner = homeWon ? game.home : game.away;
    const loser = homeWon ? game.away : game.home;
    if (game.reason === 'transfer') rows.get(game.ownerId!)!.takeovers++;
    if (winner.memberId === manager || loser.memberId === manager)
      posted.set(game.id, { game, winner, loser, number });
  }
  // A replayed receipt must not double-count a transfer or move it later.
  const history = [...new Set(results.map(r => r.gameId))].reverse().flatMap(id => {
    const item = posted.get(id);
    if (!item) return [];
    const { game } = item;
    const outcome: 'slot' | 'took' | 'gave' | 'both' | 'out' | 'kept' = !game.round ? 'slot' : game.reason === 'transfer'
      ? game.ownerId === manager ? 'took' : 'gave'
      : game.reason === 'same-owner' ? 'both' : game.ownerId !== manager ? 'out' : 'kept';
    const score = game.winnerId === game.home.id
      ? game.result!.homeScore + '–' + game.result!.awayScore
      : game.result!.awayScore + '–' + game.result!.homeScore;
    return [{ ...item, outcome, score }];
  });
  const managers = [...rows.values()].sort((a, b) => b.left - a.left);
  return { schedule, history, managers, left: rows.get(manager)?.left ?? 0 };
}

export function controlRule({ status, teams, open }: ManagerGame) {
  if (status === 'champion') return 'Tournament champion';
  if (status === 'waiting') return 'View last result';
  if (status === 'play-in') return 'View play-in';
  if (teams.length === 2) return 'Same manager · One advances';
  if (open.line === null) return 'Win to advance';
  // Rehearsal games use a whole-number home favorite. A push keeps
  // control with the winning team's manager.
  const line = Math.abs(open.line);
  return teams[0].id === open.home.id ? 'Win by ' + line + '+ to keep control'
    : 'Win outright or lose by 1–' + (line - 1) + ' for control';
}

// Also follow an actual winner when only one half of its next game is known.
// Sibling games use fixed seed positions, independent of result entry order.
export function nextOpponent(rounds: TreeMatch[][], game: SampleGame) {
  if (!game.result || !game.round || !rounds[game.round]) return null;
  const current = rounds[game.round - 1];
  const i = current.findIndex(m => m.id === game.id);
  if (i < 0) return null;
  const next = rounds[game.round][Math.floor(i / 2)];
  const opponent = next.slots[1 - i % 2];
  const feeder = current[i % 2 ? i - 1 : i + 1];
  return { opponent, next, feeder, open: next.game ?? feeder.game };
}
