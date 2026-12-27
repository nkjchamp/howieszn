import type { SampleBoard, SampleGame, SampleSide } from '@howieszn/domain';

// Follow the seeded order of the shared draw, including when scores arrive out of order.
export const regions = ['East', 'South', 'Midwest', 'West', 'Final Four'];
export const stages = ['Round of 64', 'Round of 32', 'Round of 16', 'Quarterfinals', 'Semifinals', 'Final'];

export type TreeSlot = { side: SampleSide } | { awaiting: string };
export type TreeMatch = {
  id: string; number: number; region: number;
  game?: SampleGame; slots: TreeSlot[]; advancing?: SampleSide;
};

function feed(match: TreeMatch): TreeSlot {
  if (match.advancing) return { side: match.advancing };
  if (match.number >= 61) return { awaiting: 'Semifinal ' + (match.number - 60) + ' winner' };
  if (match.number >= 57) return { awaiting: regions[match.region] + ' winner' };
  return { awaiting: 'Game ' + match.number + ' winner' };
}

// The board only contains playable pairings. Add the fixed positions of later
// rounds for display, including a single advancing side waiting for its opponent.
// Ownership always comes from the settled game, never a score comparison here.
export function tournamentModel(board: SampleBoard) {
  const byId = new Map(board.games.map(g => [g.id, g]));
  const rounds: TreeMatch[][] = [];
  const remaining = new Map<string, SampleSide>();
  let number = 0;
  for (let i = 0; i < stages.length; i++) {
    const count = 32 / 2 ** i;
    const round: TreeMatch[] = [];
    for (let j = 0; j < count; j++) {
      const id = 'bracket-' + (i + 1) + '-' + (j + 1);
      const game = byId.get(id);
      const region = i >= 4 ? 4 : Math.floor(4 * j / count);
      const slots: TreeSlot[] = game && game.away
        ? [{ side: game.home }, { side: game.away }]
        : [feed(rounds[i - 1][j * 2]), feed(rounds[i - 1][j * 2 + 1])];
      const match: TreeMatch = { id, number: ++number, region, game, slots };
      if (game?.away) {
        if (i === 0) {
          remaining.set(game.home.id, game.home);
          remaining.set(game.away.id, game.away);
        }
        if (game.winnerId && game.ownerId) {
          const winner = game.winnerId === game.home.id ? game.home : game.away;
          match.advancing = { ...winner, memberId: game.ownerId };
          remaining.delete(game.home.id);
          remaining.delete(game.away.id);
          remaining.set(winner.id, match.advancing);
        }
      }
      round.push(match);
    }
    rounds.push(round);
  }
  return { rounds, remaining: [...remaining.values()] };
}

export type ManagerGame = {
  number: number;
  round: number;
  teams: SampleSide[];
  opponent?: TreeSlot;
  status: 'ready' | 'play-in' | 'waiting' | 'champion';
  open: SampleGame;
};

// Group by the next game, not by the draft. When a manager controls both
// sides there are two teams left but only one game to follow. A lone team
// in a pending game can always open its previous result.
export function managerSchedule(rounds: TreeMatch[][], playIns: SampleBoard['playIns'], memberId: string) {
  const rows: ManagerGame[] = [];
  for (const [i, round] of rounds.entries()) {
    for (const [j, match] of round.entries()) {
      const { number, game, advancing, slots } = match;
      if (advancing) {
        if (i === rounds.length - 1 && advancing.memberId === memberId) {
          rows.push({ number, round: i + 1, teams: [advancing], status: 'champion', open: game! });
        }
        continue;
      }
      const teams = slots.flatMap(s => 'side' in s && s.side.memberId === memberId ? [s.side] : []);
      if (!teams.length) continue;
      const side = 'side' in slots[0] && slots[0].side.memberId === memberId ? 0 : 1;
      const opponent = teams.length === 1 ? slots[1 - side] : undefined;
      const playIn = playIns?.find(p => p.matchupId === match.id && !p.result);
      rows.push({
        number, round: i + 1, teams, opponent,
        status: playIn ? 'play-in' : game ? 'ready' : 'waiting',
        open: playIn ?? game ?? rounds[i - 1][2 * j + side].game!,
      });
    }
  }
  // Put teams that have advanced furthest first, then keep bracket order.
  return rows.sort((a, b) => b.round - a.round || a.number - b.number);
}
