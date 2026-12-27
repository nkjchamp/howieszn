import { SEASON_WEEKS } from '@howieszn/domain';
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

const phases: Record<string, string> = {
  setup: 'Setting up', draft: 'Drafting', active: 'In play', archived: 'Season complete', lobby: 'Lobby',
  running: 'Drafting', paused: 'Paused', complete: 'Matchups', closed: 'Closed',
};

// The directory only has aggregate counts. A missing summary means progress is unknown.
export function seasonProgress(s: Season) {
  const format = s.format === 'lineup' ? 'Full lineup' : s.format === 'quick' ? 'Quick draft'
    : s.format === 'random' ? 'Random draw' : s.format === 'draft' ? 'Draft' : '';
  const phase = phases[s.phase] ?? s.phase;
  if (s.phase === 'running' || s.phase === 'paused') {
    const round = s.rounds && s.picks != null && s.capacity > 0
      ? 'Round ' + Math.min(s.rounds, Math.floor(s.picks / s.capacity) + 1) + ' of ' + s.rounds : '';
    return { status: s.yourPick ? 'Your pick' : phase, detail: [format, round].filter(Boolean).join(' · '),
      action: s.yourPick ? 'Make pick' : 'View draft' };
  }
  if (s.mode === 'playoffs' || s.phase !== 'complete') return { status: phase, detail: format, action: '' };
  const lineup = s.format === 'lineup';
  const perWeek = Math.floor(s.capacity / 2);
  const total = s.mode === 'bracket' ? 63 : SEASON_WEEKS * perWeek;
  const finished = s.finals != null && total > 0 && s.finals === total;
  const week = s.finals != null && lineup && perWeek ? Math.floor(s.finals / perWeek) + 1 : null;
  const detail = [format, s.finals != null && !lineup && s.finals + '/' + total + ' finals'].filter(Boolean).join(' · ');
  return {
    status: finished ? 'Season complete' : week ? 'Week ' + week : phase,
    detail, action: finished ? 'View results' : lineup ? 'View lineup' : 'View matchups',
  };
}

export function filterLeagues(leagues: League[], mode: string, query: string) {
  const key = query.trim().toLowerCase();
  return leagues.filter(l => (!mode || l.seasons[0].mode === mode)
    && (!key || [l.name, l.group?.name].some(value => value?.toLowerCase().includes(key))));
}
