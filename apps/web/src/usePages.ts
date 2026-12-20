import { bracketSections, type BracketSection } from '@howieszn/domain';
import { matchupPath, matchupTarget, type GamePosition } from './matchupLinks';
import { leagueQuery } from './leagueUrl';
import { useEffect, useState } from 'react';

const leagueViews = ['home', 'setup', 'draft', 'teams', 'matchups'] as const;
export type View = typeof leagueViews[number];
const linkedPages = [
  'draft', 'teams', 'matchups', 'matchups/scores', 'matchups/nfl',
  'setup', 'setup/rosters', 'setup/order', 'setup/scoring', 'setup/timing', 'practice', 'updates',
] as const;
export type Page = 'home' | typeof linkedPages[number];
export type { GamePosition } from './matchupLinks';
export type MatchupsView = 'bracket' | 'scores' | 'nfl';

function url(page: Page) {
  return (page === 'home' ? '/' : '/' + page) + leagueQuery;
}

function readPage(): Page {
  const { pathname } = window.location;
  const target = matchupTarget(pathname);
  if (target) {
    // Game URLs are shareable. Only this tab knows the route the viewer took.
    const source = window.history.state?.view;
    if (target.game && (source === 'matchups' || source === 'matchups/nfl')) return source;
    return 'matchups/scores';
  }
  const linked = linkedPages.find(page => pathname === '/' + page);
  if (linked) return linked;
  const saved = window.history.state?.view;
  return leagueViews.includes(saved) ? saved : 'home';
}

function readSection(): BracketSection | undefined {
  const section = window.history.state?.section;
  return readPage() === 'matchups' && bracketSections.includes(section) ? section : undefined;
}

function readGame(): GamePosition | undefined {
  const target = matchupTarget(window.location.pathname);
  if (target) return target.game;
  // Preserve a tab opened before matchup URLs shipped.
  return readPage().startsWith('matchups') ? window.history.state?.game : undefined;
}

function readScoreRound(): number | undefined {
  const target = matchupTarget(window.location.pathname);
  return target?.game ? window.history.state?.scoreRound ?? target.round : target?.round;
}

export function usePages() {
  const [view, setView] = useState(readPage);
  const [game, setGame] = useState(readGame);
  const [section, setSection] = useState(readSection);
  const [scoreRound, setScoreRound] = useState(readScoreRound);
  function show(page: Page) {
    setSection(readSection());
    setGame(readGame());
    setScoreRound(readScoreRound());
    setView(page);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  useEffect(() => {
    function onPop() { show(readPage()); }
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  function navigate(next: Page) {
    // Tapping the main destination again returns to the whole bracket.
    if (view === 'matchups' && next === 'matchups' && (game || section)) {
      return window.history.go(game && section ? -2 : -1);
    }
    if (next !== view || game || section) {
      const fromLeague = view !== 'practice' && view !== 'updates';
      if (fromLeague) window.history.pushState({ view: next, fromLeague }, '', url(next));
      else window.history.replaceState({ view: next }, '', url(next));
    }
    show(next);
  }
  // One entry per zoom level. Stepping sideways through sections or games
  // should never add a stack of Back presses to reach the overview.
  function openSection(sectionId: BracketSection) {
    const entry = { ...window.history.state, view: 'matchups', section: sectionId };
    if (section) window.history.replaceState(entry, '');
    else window.history.pushState(entry, '');
    show('matchups');
  }
  function openGame({ round, number }: GamePosition) {
    const destination = view.startsWith('matchups') ? view : 'matchups/scores';
    const path = matchupPath(round, number) + leagueQuery;
    const entry = { ...window.history.state, view: destination, game: { round, number }, scoreRound };
    if (game) {
      window.history.replaceState({ ...entry, direct: directGame() }, '', path);
    } else {
      window.history.pushState({ ...entry, fromHome: view === 'home' }, '', path);
    }
    show(destination);
  }
  function directGame() {
    return !!matchupTarget(window.location.pathname)?.game &&
      (!window.history.state?.game || !!window.history.state?.direct);
  }
  function changeScoreRound(round: number) {
    window.history.replaceState({ view: 'matchups/scores' }, '', matchupPath(round) + leagueQuery);
    setScoreRound(round);
  }
  function closeMatchup() {
    // Opening a shared link from a group chat has no previous in-app entry.
    // Don't send the user out of the league when they tap Scores or Escape.
    if (directGame()) {
      changeScoreRound(readGame()!.round);
      show('matchups/scores');
    } else window.history.back();
  }
  function backToLeague() {
    if (window.history.state?.fromLeague) window.history.back();
    else navigate('home');
  }
  const linkedSetup = view === 'setup/rosters' || view === 'setup/order' || view === 'setup/scoring' || view === 'setup/timing';
  const matchupsView: MatchupsView = view === 'matchups/scores' ? 'scores' : view === 'matchups/nfl' ? 'nfl' : 'bracket';
  const route = linkedSetup ? 'setup' : view === 'matchups/scores' || view === 'matchups/nfl' ? 'matchups' : view;
  return { view: route, setupPage: linkedSetup ? view : undefined, navigate, backToLeague, game, openGame,
    section, openSection, matchupsView, scoreRound, changeScoreRound, closeMatchup, fromHome: !!game && !!window.history.state?.fromHome };
}
