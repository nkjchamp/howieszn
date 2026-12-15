import { leagueQuery } from './leagueUrl';
import { useEffect, useState } from 'react';

const leagueViews = ['home', 'setup', 'draft', 'teams', 'matchups'] as const;
export type View = typeof leagueViews[number];
type Page = View | 'setup/order' | 'setup/scoring' | 'practice' | 'updates';

function readPage(): Page {
  const path = window.location.pathname;
  if (path === '/practice') return 'practice';
  if (path === '/updates') return 'updates';
  if (path === '/setup/order') return 'setup/order';
  if (path === '/setup/scoring') return 'setup/scoring';
  if (path === '/setup') return 'setup';
  const saved = window.history.state?.view;
  return leagueViews.includes(saved) ? saved : 'home';
}

export function usePages() {
  const [view, setView] = useState(readPage);
  function show(page: Page) {
    setView(page);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  useEffect(() => {
    function onPop() { show(readPage()); }
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  function navigate(next: Page) {
    if (next !== view) {
      const url = (['setup', 'setup/order', 'setup/scoring', 'practice', 'updates'].includes(next) ? '/' + next : '/') + leagueQuery;
      const fromLeague = view !== 'practice' && view !== 'updates';
      if (fromLeague) window.history.pushState({ view: next, fromLeague }, '', url);
      else window.history.replaceState({ view: next }, '', url);
    }
    show(next);
  }
  function backToLeague() {
    if (window.history.state?.fromLeague) window.history.back();
    else navigate('home');
  }
  const linkedSetup = view === 'setup/order' || view === 'setup/scoring';
  return { view: linkedSetup ? 'setup' as const : view, setupPage: linkedSetup ? view : undefined, navigate, backToLeague };
}
