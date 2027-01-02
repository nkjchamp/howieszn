import { useRef, useState } from 'react';

export type Season = {
  id: string;
  leagueId: string;
  open?: boolean;
  friendName?: string;
  footballType?: 'postseason' | 'rehearsal' | 'week' | 'push';
  week?: number;
  organizer?: boolean;
  mySeat?: string;
  playoffRound?: number;
  finals?: number;
  format?: 'draft' | 'random' | 'quick' | 'lineup';
  picks?: number;
  rounds?: number;
  mode: 'playoffs' | 'bracket' | 'season-long';
  name: string;
  year: number | null;
  phase: string;
  yourPick?: boolean;
  draftAt?: number;
  pickDueAt?: number;
  kickoffAt?: number;
  pendingKickoff?: boolean;
  href?: string;
  capacity: number;
  count: number;
  members?: { id: string; name: string }[];
  inviteExpiresAt?: number;
};
export type Group = { id: string; name: string; social?: boolean; friendName?: string; joined?: boolean; seasons: Season[] };
export type Opening = Pick<Season, 'id' | 'leagueId' | 'year' | 'mode' | 'count' | 'capacity' | 'name'>
  & { groupId: string; groupName: string };
export type Directory = {
  username?: string;
  phoneEnabled?: boolean;
  phoneLinked?: boolean;
  phoneOnly?: boolean;
  pushEnabled?: boolean;
  pushUnavailable?: boolean;
  role: 'commissioner' | 'manager' | 'guest' | 'signed-out';
  name?: string;
  groups: Group[];
  openings?: Opening[];
};
export type Preview = Pick<Season, 'mode' | 'name' | 'year' | 'capacity' | 'count'> & { groupName: string; joined: boolean; social?: boolean };
export const games = { playoffs: 'Fantasy Playoff Absorption', bracket: 'Fantasy Bracket', 'season-long': 'Season Long' };

// Only a complete Push invitation can redirect sign-in. Keep the secret in
// this tab's fragment and never pass it to registration or a return URL.
export function pushInvitationPath(path: Pick<Location, 'pathname' | 'search' | 'hash'>) {
  if (path.pathname !== '/' || path.search) return;
  const token = /^#pushSignIn=([\w-]{43})$/.exec(path.hash)?.[1];
  if (token) return '/push#' + token;
}

let viewerTag = '';
export const currentViewer = () => viewerTag;
// A background check must not adopt a new session tag for an old open form.
export async function viewerDirectory(): Promise<Directory | undefined> {
  const expected = viewerTag;
  const response = await fetch('/api/platform', {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error('Could not refresh leagues');
  if (!expected || response.headers.get('X-Howieszn-Viewer') !== expected) return;
  const data = await response.json() as Directory;
  return expected === viewerTag ? data : undefined;
}

export async function platform<T>(body?: { action: string; [key: string]: unknown }, joining = false): Promise<T> {
  const response = await fetch('/api/platform' + (joining ? '?joining=1' : ''), {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000),
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json',
      ...(viewerTag && { 'X-Howieszn-Viewer': viewerTag }) }, body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status < 500 || data?.error?.code === 'SMS_UNAVAILABLE') throw new Rejected(data?.error?.message || 'Check your details and try again.', response.status, data?.error?.code);
    throw new Error();
  }
  if (!body) viewerTag = response.headers.get('X-Howieszn-Viewer') || '';
  return data;
}

export class Rejected extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function message(error: unknown, fallback: string) {
  return error instanceof Rejected ? error.message : fallback;
}

// A timeout can occur after the write. Check the directory before allowing a second submission.
export function useAction() {
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, report] = useState('');
  const [uncertain, setUncertain] = useState(false);
  async function run(change: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    report('');
    setBusy(true);
    try {
      await change();
      locked.current = false;
    } catch (failure) {
      const rejected = failure instanceof Rejected;
      locked.current = !rejected;
      setUncertain(!rejected);
      report(message(failure, 'The server didn’t confirm this change. Reload to check what was saved before trying again.'));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, uncertain, disabled: busy || uncertain, run };
}
