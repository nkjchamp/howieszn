import type { Game, LeagueState } from '@howieszn/domain';

export interface WildCardMatchup {
  kind: 'game' | 'bye' | 'out' | 'unknown';
  projected: boolean;
  opponent?: string;
  home?: boolean;
  /** Only the published schedule supplies a kickoff, status or score. */
  game?: Game;
}

export function wildCardMatchups({ nfl, games, players, rehearsal }: Pick<LeagueState, 'nfl' | 'games' | 'players' | 'rehearsal'>) {
  const matchups = new Map<string, WildCardMatchup>();
  if (!nfl) return matchups;
  const { teams } = nfl;
  const projected = nfl.projected && !rehearsal;
  const field = new Set(teams.map(team => team.code));

  // The roster can be frozen before the final field is known.
  for (const { nflTeam } of players) {
    if (!field.has(nflTeam)) matchups.set(nflTeam, { kind: projected ? 'unknown' : 'out', projected });
  }

  // ESPN's normalized order is away, home. Reserve both sides before
  // inferring any pairings, even when only part of the schedule is in.
  for (const game of games) {
    if (game.round !== 1) continue;
    const [away, home] = game.nflTeams;
    if (!projected && (!field.has(away) || !field.has(home))) {
      for (const code of game.nflTeams) {
        if (field.has(code)) matchups.set(code, { kind: 'unknown', projected });
      }
      continue;
    }
    matchups.set(away, { kind: 'game', opponent: home, home: false, projected: false, game });
    matchups.set(home, { kind: 'game', opponent: away, home: true, projected: false, game });
  }

  for (const { code, conference, seed } of teams) {
    if (matchups.has(code)) continue;
    if (seed === 1) {
      matchups.set(code, { kind: 'bye', projected });
      continue;
    }
    // Within each conference 2 hosts 7, 3 hosts 6 and 4 hosts 5.
    const rival = teams.find(t => t.conference === conference && t.seed === 9 - seed);
    if (!rival || matchups.has(rival.code)) {
      matchups.set(code, { kind: 'unknown', projected });
      continue;
    }
    const home = seed < rival.seed;
    matchups.set(code, { kind: 'game', opponent: rival.code, home, projected });
    matchups.set(rival.code, { kind: 'game', opponent: code, home: !home, projected });
  }
  return matchups;
}
