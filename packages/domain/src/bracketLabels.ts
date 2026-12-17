import type { BracketGame } from './bracket.ts';
import { draftSeat } from './draftLayout.ts';
import { draftRounds } from './bench.ts';
import { draftPool } from './pool.ts';
import type { LeagueState, Team } from './types.ts';

export function matchLabel(round: number) {
  return ['Wild Card', 'Divisional', 'Conference', 'Super Bowl'][round - 1] || `Round ${round}`;
}

export function gameTitle(game: BracketGame) {
  return game.round === 4 ? matchLabel(4) : `${matchLabel(game.round)} · Matchup ${game.number}`;
}

// Keep the number separate so even the narrowest column can truncate a
// manager's name without losing the distinction between their own teams.
export function teamMarker(team: Team) {
  const match = / · Team (\d+)$/u.exec(team.name);
  return { name: match ? team.name.slice(0, match.index) : team.name, number: match ? String(Number(match[1])) : '' };
}

export function sourceLabel(game: BracketGame, side: number) {
  return game.round === 1 ? 'Team pending' :
    `Winner of ${matchLabel(game.round - 1)} matchup ${2 * game.number - 1 + side}`;
}

export function gameLabel(game: BracketGame, viewerId: string) {
  const sides = game.teams.map((team, i) => {
    if (!team) return sourceLabel(game, i);
    const points = game.scores ? `, ${game.scores[i].toFixed(2)} points` : '';
    const mine = team.managerId === viewerId ? ', your team' : '';
    const winner = team.id === game.winnerId ? ', winner' : '';
    return team.name + mine + points + winner;
  });
  return gameTitle(game) + '. ' + sides.join(' versus ') + (game.matchup?.status === 'review' ? '. Needs review' : '');
}

export function draftNote(state: LeagueState, team: Team) {
  const seat = draftSeat(state, team.id);
  if (state.rules.draftDestination === 'pool') {
    const count = state.teams.filter(t => t.managerId === team.managerId).length;
    return `Seat ${seat} · ${draftPool(state, team.managerId).length} of ${count * draftRounds(state.rules)} drafted to pool`;
  }
  const picks = state.draft.picks.filter(pick => pick.teamId === team.id && pick.playerId);
  return `Seat ${seat} · ${picks.length} of ${draftRounds(state.rules)} drafted`;
}

// Each quarter has two Wild Card games and one Divisional game. The middle
// section has the same shape, with both Conference games feeding the Super Bowl.
export const bracketSections = ['A', 'B', 'C', 'D', 'final'] as const;
export type BracketSection = typeof bracketSections[number];

export function sectionGames(rounds: BracketGame[][], section: BracketSection): [BracketGame, BracketGame, BracketGame] {
  if (section === 'final') return [rounds[2][0], rounds[2][1], rounds[3][0]];
  const index = bracketSections.indexOf(section);
  return [rounds[0][2 * index], rounds[0][2 * index + 1], rounds[1][index]];
}

export function gameSection({ round, number }: Pick<BracketGame, 'round' | 'number'>): BracketSection {
  if (round >= 3) return 'final';
  return bracketSections[round === 1 ? Math.floor((number - 1) / 2) : number - 1];
}

// Reserve digits for the team number. Prefer a single initial, then first
// and last initials or enough letters to distinguish e.g. Neil from Nick.
function managerMarks(name: string) {
  const words = name.normalize('NFKC').toUpperCase().match(/\p{L}+/gu) ?? ['M'];
  const letters = Array.from(words[0]);
  const marks = [letters[0]];
  if (words.length > 1) marks.push(letters[0] + Array.from(words.at(-1)!)[0]);
  marks.push(letters.slice(0, 2).join(''), letters.slice(0, 3).join(''));
  return [...new Set(marks)];
}

/** The opening draw keeps all sixteen teams, including eliminated teams.
 * Derive each manager's code there once for use throughout the bracket. */
export function bracketCodes(rounds: BracketGame[][]): Map<string, string> {
  const owned = new Map<string, Team[]>();
  for (const game of rounds[0] ?? []) {
    for (const team of game.teams) {
      if (!team) continue;
      const teams = owned.get(team.managerId) ?? [];
      teams.push(team);
      owned.set(team.managerId, teams);
    }
  }

  const managers = [...owned.keys()].sort().map(id => {
    const teams = owned.get(id)!;
    return { teams, marks: managerMarks(teamMarker(teams[0]).name) };
  });
  // Reserve the natural codes before assigning suffixes for exact ties.
  // Stable manager IDs keep tie resolution independent of picks and seats.
  const marks = managers.map(manager => manager.marks.find(mark =>
    !managers.some(other => other !== manager && other.marks.includes(mark))));
  const codes = new Map<string, string>();
  managers.forEach(({ teams, marks: choices }, index) => {
    if (!marks[index]) {
      // With at most 16 managers one of the 26 suffixes is always free.
      const suffix = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ').find(letter => !marks.includes(choices[0] + letter));
      marks[index] = choices[0] + suffix;
    }
    teams.forEach((team, i) => {
      const number = teams.length === 1 ? '1' : teamMarker(team).number || String(i + 1);
      codes.set(team.id, marks[index] + number);
    });
  });
  return codes;
}
