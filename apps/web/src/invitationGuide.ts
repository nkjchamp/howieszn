import { getCurrentDraftTeam, type LeagueState, type Manager } from '@howieszn/domain';

export type Guide = 'pending' | 'lobby' | 'joined' | 'replay' | null;

// Only the successful join page sets this tab's league ID. A copied URL
// shouldn't congratulate a returning manager on joining again.
export function initialGuide(
  path: Pick<Location, 'pathname' | 'hash' | 'search'> = location,
  read = () => sessionStorage.getItem('howieszn.joined'),
): Guide {
  if (path.pathname === '/how-to-play') return 'replay';
  if (path.pathname !== '/' || path.hash !== '#welcome') return null;
  try {
    const league = new URLSearchParams(path.search).get('league') || 'demo-league';
    return read() === league ? 'pending' : null;
  } catch {
    // Storage can be disabled. The invitation redirect still works.
    return 'pending';
  }
}

export function guideFor(guide: Guide, state: LeagueState, viewer: Manager): Guide {
  if (!guide || guide === 'replay') return guide;
  if (viewer.commissioner) return null;
  // Close a lobby introduction when the draft starts. A first private
  // invitation can also arrive later. Never hide that manager's live pick.
  if (guide === 'lobby' && state.phase !== 'setup') return null;
  if (state.draft.status === 'running' && getCurrentDraftTeam(state)?.managerId === viewer.id) {
    return guide === 'pending' ? 'pending' : null;
  }
  return state.phase === 'setup' ? 'lobby' : 'joined';
}
