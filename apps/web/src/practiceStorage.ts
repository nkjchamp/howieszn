import { useEffect, useMemo, useRef } from 'react';
import { savePractice, type PracticeDraft } from '@howieszn/domain';

export function stored(key: string) {
  try { return sessionStorage.getItem(key); }
  catch { return null; }
}

export function save(key: string, draft: PracticeDraft | null) {
  try {
    if (draft) sessionStorage.setItem(key, savePractice(draft));
    else sessionStorage.removeItem(key);
    return true;
  } catch {
    // Never resume a stale pick if browser storage ran out of space.
    try { sessionStorage.removeItem(key); } catch { /* Storage is disabled. */ }
    return false;
  }
}

export function usePracticeStorage(leagueId: string | undefined, viewerId: string, signedOut: boolean, open: boolean) {
  const storageKey = leagueId ? 'howieszn.practice.' + leagueId + '.' + viewerId : '';
  const lastKey = useRef('');
  useEffect(() => {
    if (storageKey) lastKey.current = storageKey;
    if (signedOut && lastKey.current) save(lastKey.current, null);
  }, [storageKey, signedOut]);
  const resume = useMemo(() => !open && !!storageKey && !!stored(storageKey), [open, storageKey]);
  return { storageKey, resume };
}
