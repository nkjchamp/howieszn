import type { BracketGame } from '@howieszn/domain';

export type GamePosition = Pick<BracketGame, 'round' | 'number'>;

function valid(round: number, game?: number) {
  return Number.isInteger(round) && round >= 1 && round <= 4 &&
    (game === undefined || (Number.isInteger(game) && game >= 1 && game <= 16 / 2 ** round));
}

export function matchupPath(round: number, game?: number) {
  if (!valid(round, game)) throw new RangeError('Unknown playoff matchup');
  return game === undefined ? '/matchups/scores/' + round : '/matchups/' + round + '/' + game;
}

export function matchupTarget(pathname: string): { round: number; game?: GamePosition } | undefined {
  const scores = /^\/matchups\/scores\/([1-4])$/.exec(pathname);
  if (scores) return { round: Number(scores[1]) };
  const parts = /^\/matchups\/([1-4])\/([1-8])$/.exec(pathname);
  if (!parts) return;
  const round = Number(parts[1]), number = Number(parts[2]);
  if (valid(round, number)) return { round, game: { round, number } };
}

// Only send the league ID and bracket position. Never inherit join credentials,
// private manager state, query parameters or the current page's fragment.
export function matchupUrl(leagueId: string, round: number, game?: number, origin = window.location.origin) {
  const url = new URL(matchupPath(round, game), new URL(origin).origin);
  if (leagueId !== 'demo-league') url.searchParams.set('league', leagueId);
  return url.href;
}
