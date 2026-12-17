import type { BracketGame } from '@howieszn/domain';
import { leagueQuery } from './leagueUrl';
import { useEffect, useState } from 'react';

const leagueViews = ['home', 'setup', 'draft', 'teams', 'matchups'] as const;
export type View = typeof leagueViews[number];
type Page = View | 'setup/order' | 'setup/scoring' | 'practice' | 'updates';
const linkedPages: Page[] = ['matchups', 'setup', 'setup/order', 'setup/scoring', 'practice', 'updates'];

function readPage(): Page {
  const linked = linkedPages.find(page => window.location.pathname === '/' + page);
  if (linked) return linked;
  const saved = window.history.state?.view;
  return leagueViews.includes(saved) ? saved : 'home';
}

export type GamePosition = Pick<BracketGame, 'round' | 'number'>;
function readGame(): GamePosition | undefined {
  return readPage() === 'matchups' ? window.history.state?.game : undefined;
}

export function usePages() {
  const [view, setView] = useState(readPage);
  const [game, setGame] = useState(readGame);
  function show(page: Page) {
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
    if (next === 'matchups' && game) return window.history.back();
    if (next !== view) {
      const url = (linkedPages.includes(next) ? '/' + next : '/') + leagueQuery;
      const fromLeague = view !== 'practice' && view !== 'updates';
      if (fromLeague) window.history.pushState({ view: next, fromLeague }, '', url);
      else window.history.replaceState({ view: next }, '', url);
    }
    show(next);
  }
  // One history entry for the whole exploration. Back always returns to
  // the full draw even after following several winners to later rounds.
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
  const linkedSetup = view === 'setup/order' || view === 'setup/scoring';
  return { view: linkedSetup ? 'setup' as const : view, setupPage: linkedSetup ? view : undefined, navigate, backToLeague, game, openGame };
}
