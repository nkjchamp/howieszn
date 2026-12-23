import { useEffect, useState } from 'react';
import { leagueQuery } from './leagueUrl';

export type Methods = { passkey: boolean; backup: boolean };

export async function request<T>(action: string, params = {}): Promise<T> {
  const res = await fetch('/api/account' + leagueQuery, { method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...params }), signal: AbortSignal.timeout(15000) });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || 'Couldn’t save your changes. Try again.');
  return data;
}

export function useManagerAccount(manager?: string) {
  const [methods, setMethods] = useState<Methods>();
  const [open, setOpen] = useState(false);
  const [retry, refresh] = useState(0);
  const [failed, setFailed] = useState(false);
  function show(next: boolean) {
    if (next) { setMethods(undefined); setFailed(false); }
    setOpen(next);
  }
  useEffect(() => {
    if (!manager) return;
    let active = true;
    setFailed(false);
    request<Methods>('status')
      .then(m => { if (active) setMethods(m); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [manager, open, retry]);
  const saved = methods?.passkey || methods?.backup;
  return { methods, setMethods, saved, open, show, failed, reload: () => refresh(n => n + 1) };
}
