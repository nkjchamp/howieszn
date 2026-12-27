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
