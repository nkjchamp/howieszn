import type { Group, Season } from './leagueDirectory.ts';

export type League = { id: string; name: string; group?: Group; seasons: Season[] };

// Storage groups also include old football containers and private namespaces.
// A season's competition ID is its league, even when names or managers match.
export function leagueList(groups: readonly Group[]): League[] {
  const list = new Map<string, League>();
  for (const group of groups) {
    for (const season of group.seasons) {
      const id = season.leagueId ?? season.id;
      const league: League = list.get(id) ?? {
        id, name: season.mode === 'playoffs' ? group.name : season.name,
        group: group.social && season.mode !== 'playoffs' ? group : undefined, seasons: [],
      };
      league.seasons.push(season);
      list.set(id, league);
    }
  }
  for (const league of list.values()) {
    league.seasons.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    if (league.seasons[0].mode !== 'playoffs') league.name = league.seasons[0].name;
  }
  return [...list.values()].sort((a, b) => Number(b.seasons.some(s => s.yourPick)) - Number(a.seasons.some(s => s.yourPick))
    || (b.seasons[0].year ?? 0) - (a.seasons[0].year ?? 0) || a.name.localeCompare(b.name));
}
