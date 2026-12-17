import { bracketSections, type BracketGame, type BracketSection } from '@howieszn/domain';
import { leagueQuery } from './leagueUrl';
import { useEffect, useState } from 'react';

const leagueViews = ['home', 'setup', 'draft', 'teams', 'matchups'] as const;
export type View = typeof leagueViews[number];
type Page = View | 'setup/rosters' | 'setup/order' | 'setup/scoring' | 'practice' | 'updates';
const linkedPages: Page[] = ['matchups', 'setup', 'setup/rosters', 'setup/order', 'setup/scoring', 'practice', 'updates'];

function readPage(): Page {
  const linked = linkedPages.find(page => window.location.pathname === '/' + page);
  if (linked) return linked;
  const saved = window.history.state?.view;
  return leagueViews.includes(saved) ? saved : 'home';
}

export type GamePosition = Pick<BracketGame, 'round' | 'number'>;
function readSection(): BracketSection | undefined {
  const section = window.history.state?.section;
  return readPage() === 'matchups' && bracketSections.includes(section) ? section : undefined;
}

function readGame(): GamePosition | undefined {
  return readPage() === 'matchups' ? window.history.state?.game : undefined;
}

export function usePages() {
  const [view, setView] = useState(readPage);
  const [game, setGame] = useState(readGame);
  const [section, setSection] = useState(readSection);
  function show(page: Page) {
    setSection(readSection());
    setGame(readGame());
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
    if (next === 'matchups' && (game || section)) return window.history.go(game && section ? -2 : -1);
    if (next !== view) {
      const url = (linkedPages.includes(next) ? '/' + next : '/') + leagueQuery;
      const fromLeague = view !== 'practice' && view !== 'updates';
      if (fromLeague) window.history.pushState({ view: next, fromLeague }, '', url);
      else window.history.replaceState({ view: next }, '', url);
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
    const entry = { ...window.history.state, view: 'matchups', game: { round, number } };
    if (game) window.history.replaceState(entry, '');
    else window.history.pushState(entry, '');
    show('matchups');
  }
  function backToLeague() {
    if (window.history.state?.fromLeague) window.history.back();
    else navigate('home');
  }
  const linkedSetup = view === 'setup/rosters' || view === 'setup/order' || view === 'setup/scoring';
  return { view: linkedSetup ? 'setup' as const : view, setupPage: linkedSetup ? view : undefined, navigate, backToLeague, game, openGame, section, openSection };
}
