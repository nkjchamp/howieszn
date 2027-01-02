import { SEASON_WEEKS } from '@howieszn/domain';
import type { Group, Season } from './leagueDirectory.ts';
import { priority } from './leagueJump.mjs';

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
  return [...list.values()].sort((a, b) => priority(defaultSeason(a.seasons), defaultSeason(b.seasons))
    || (b.seasons[0].year ?? 0) - (a.seasons[0].year ?? 0) || a.name.localeCompare(b.name));
}

const phases: Record<string, string> = {
  setup: 'Setting up', draft: 'Drafting', active: 'In play', archived: 'Season complete', lobby: 'Lobby',
  running: 'Drafting', paused: 'Paused', complete: 'Matchups', closed: 'Closed',
};

function scheduledGames(s: Season) {
  return s.mode === 'bracket' ? 63 : SEASON_WEEKS * Math.floor(s.capacity / 2);
}

// A completed draft can have a full season left to play.
function resultsReady(s: Season) {
  if (s.phase === 'archived') return true;
  return s.phase === 'complete' && s.mode !== 'playoffs' && s.finals != null
    && s.finals > 0 && s.finals === scheduledGames(s);
}

// The directory only has aggregate counts. A missing summary means progress is unknown.
export function seasonProgress(s: Season) {
  const format = s.format === 'lineup' ? 'Full lineup' : s.format === 'quick' ? 'Quick draft'
    : s.format === 'random' ? 'Random draw' : s.format === 'draft' ? 'Draft' : '';
  const phase = phases[s.phase] ?? s.phase;
  if (s.footballType === 'push') {
    const stage: Record<string, string> = {
      week: 'Week ' + s.week, draft: 'Opening draft', supplemental: 'Playoff draft', cut: 'Playoff cut',
      playoff: ['Wild Card', 'Divisional', 'Conference', 'Super Bowl'][(s.playoffRound ?? 1) - 1],
    };
    const action = s.yourPick ? 'Make pick' : s.phase === 'lobby' ? 'Open lobby' : s.phase === 'archived' ? 'View results' : 'Open league';
    return { status: s.yourPick ? 'Your pick' : stage[s.phase] ?? phase, detail: '', action };
  }
  if (s.phase === 'running' || s.phase === 'paused') {
    const round = s.rounds && s.picks != null && s.capacity > 0
      ? 'Round ' + Math.min(s.rounds, Math.floor(s.picks / s.capacity) + 1) + ' of ' + s.rounds : '';
    return { status: s.yourPick ? 'Your pick' : phase, detail: [format, round].filter(Boolean).join(' · '),
      action: s.yourPick ? 'Make pick' : 'View draft' };
  }
  if (s.mode === 'playoffs' && s.phase === 'active' && s.playoffRound) {
    const rounds = ['Wild Card', 'Divisional', 'Conference', 'Super Bowl'];
    return { status: rounds[s.playoffRound - 1] ?? phase, detail: '', action: '' };
  }
  if (s.mode === 'playoffs' || s.phase !== 'complete') return { status: phase, detail: format, action: '' };
  const lineup = s.format === 'lineup';
  const perWeek = Math.floor(s.capacity / 2);
  const total = scheduledGames(s);
  const finished = resultsReady(s);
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

// Work only from the authorized directory, including when a manager changes roles.
// Active turns win across years. Prefer a live postseason to its one-week rehearsal.
export function gameShortcuts(leagues: League[]) {
  const candidates = leagues.flatMap(league => league.seasons.map(season => ({ league, season })));
  function priority(s: Season) {
    if (s.yourPick) return 0;
    if (s.phase === 'closed' || resultsReady(s)) return 6;
    if (s.footballType === 'week') return 5;
    if (s.footballType === 'rehearsal') return 4;
    if (['running', 'draft', 'paused'].includes(s.phase)) return 1;
    if (s.phase === 'active' || s.phase === 'complete') return 2;
    return 3;
  }
  candidates.sort((a, b) => priority(a.season) - priority(b.season)
    || (b.season.year ?? 0) - (a.season.year ?? 0));
  return (['playoffs','bracket','season-long'] as const).flatMap(mode => {
    const item = candidates.find(c => c.season.mode === mode);
    if (!item) return [];
    const { season } = item;
    const { status, action } = seasonProgress(season);
    const label = season.footballType === 'push' ? 'Playoff Push' : season.footballType === 'week' ? 'Week 16'
      : mode === 'playoffs' ? 'Playoffs' : mode === 'bracket' ? 'Bracket' : 'Season Long';
    const progress = resultsReady(season) ? 'Results'
      : mode === 'bracket' && season.phase === 'complete' && season.finals != null
      ? season.finals + '/' + scheduledGames(season) + ' final' : status;
    return [{ ...item, label, progress, action }];
  });
}

export type SeasonScope = 'all' | 'current' | 'past' | 'picks';
export type LeagueView = {
  mode: '' | Season['mode'];
  scope: SeasonScope;
  search: string;
  groupId: string;
  // Local to the current directory. Never persist a user or grant access from this state.
  selected: Record<string, string>;
};
export function initialLeagueView(): LeagueView {
  return { mode: '', scope: 'all', search: '', groupId: '', selected: {} };
}

export function isPastSeason(season: Season) {
  return season.phase === 'closed' || resultsReady(season);
}

// Keep the season picker chronological. Focus the row on the nearest turn,
// including when a commissioner has already set up a future season.
function defaultSeason(options: Season[]) {
  const current = options.filter(s => !isPastSeason(s));
  return current.sort(priority)[0] ?? options[0];
}

// Filter inside each league and retain the unfiltered source for renewal.
export function browseLeagues(leagues: readonly League[], view: LeagueView) {
  const words = view.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return leagues.flatMap(league => {
    if (view.groupId && league.group?.id !== view.groupId) return [];
    const options = league.seasons.filter(season => {
      if (view.mode && season.mode !== view.mode) return false;
      const past = isPastSeason(season);
      if (view.scope === 'past' && !past || view.scope === 'current' && past ||
          view.scope === 'picks' && (!season.yourPick || past)) return false;
      const mode = season.mode === 'season-long' ? 'Season Long' : season.mode === 'bracket' ? 'Fantasy Bracket' : 'Playoffs';
      const terms = [league.name, league.group?.name, season.name, season.year, mode].join(' ').toLowerCase();
      return words.every(word => terms.includes(word));
    });
    if (!options.length) return [];
    const selected = options.find(s => s.id === view.selected[league.id]);
    const season = selected ?? defaultSeason(options);
    return [{ league, options, season }];
  });
}

// Keep urgent picks visible even with two simultaneous drafts of one game.
// Limit prominent shortcuts to three. The Your picks filter covers every turn.
export function priorityShortcuts(leagues: League[]) {
  const shortcuts = gameShortcuts(leagues);
  const turns = leagues.flatMap(league => league.seasons
    .filter(s => s.yourPick && !isPastSeason(s))
    .map(season => gameShortcuts([{...league, seasons:[season]}])[0]))
    .sort((a,b) => priority(a.season, b.season));
  return {
    count: turns.length,
    items: [...turns, ...shortcuts.filter(item => !item.season.yourPick)].slice(0, 3),
  };
}
