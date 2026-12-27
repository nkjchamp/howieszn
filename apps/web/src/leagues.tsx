import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChevronRight, KeyRound, LogOut, Plus, RefreshCw } from 'lucide-react';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import '@howieszn/tokens/web.css';
import './system.css';
import './foundation.css';
import './navigation.css';
import './leagues.css';
import { Brand } from './Brand';
import { LeagueHome } from './LeagueHome';
import type { FriendHistory } from '@howieszn/domain';
import { Button, Modal } from './controls';
import { message, platform, useAction, type Directory, type Group } from './leagueDirectory';
import { CopyValue, LeagueAccess, Problem } from './LeagueAccess';
import { CreateSeason, SeasonLobby } from './LeagueSeasons';
import { ArchiveLive } from './ArchiveLive';
import { SeasonDraftLive } from './SeasonDraftLive';

function loadHistory(group: Group) {
  return platform<FriendHistory>({ action: 'history', groupId: group.id });
}

function GuestAccount({ signOut, close }: { signOut: boolean; close: () => void }) {
  const [replacing, setReplacing] = useState(!signOut);
  const [code, setCode] = useState('');
  const { busy, disabled, error, uncertain, run } = useAction();
  function dismiss() {
    if (busy) return;
    if (uncertain) return location.reload();
    if (!code || window.confirm('Close without seeing this backup code again?')) close();
  }
  function submit() {
    void run(async () => {
      if (replacing) {
        const result = await platform<{ code: string }>({ action: 'backup' });
        setCode(result.code);
      } else {
        await platform({ action: 'sign-out' });
        location.replace('/leagues.html?recover');
      }
    });
  }
  const title = code ? 'Save your new code' : replacing ? 'Replace backup code?' : 'Sign out?';
  return <Modal title={title} onClose={dismiss}>
    <div className="modal-body">
      {code ? <div className="ld-stack">
        <p>Save this one-time code in your password manager. It replaces your previous code and won’t be shown again.</p>
        <CopyValue value={code} label="code" />
      </div> : replacing ? <p>Only your new code will work. You’ll stay signed in here. Save the new code to return on another device.</p> : <>
        <p>You’ll need your latest guest backup code to return. Make sure you’ve saved it before signing out.</p>
        <Button variant="quiet" disabled={disabled} onClick={() => setReplacing(true)}>Lost your code? Replace it first</Button>
      </>}
      <Problem error={error} retry={uncertain ? () => location.reload() : undefined} />
    </div>
    <div className="modal-actions">
      {code ? <Button variant="primary" onClick={close}>I’ve saved it</Button> : <>
        <Button disabled={busy} onClick={dismiss}>Cancel</Button>
        <Button variant="primary" disabled={disabled} onClick={submit}>
          {busy ? 'Working…' : replacing ? 'Replace backup code' : 'Sign out'}
        </Button>
      </>}
    </div>
  </Modal>;
}

function Leagues() {
  const [token, setToken] = useState(() => new URLSearchParams(location.hash.slice(1)).get('join') || '');
  const [directory, setDirectory] = useState<Directory>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [dialog, setDialog] = useState('');
  const sequence = useRef(0);
  const load = useCallback(async (joining: boolean, next?: string) => {
    const current = ++sequence.current;
    setBusy(true);
    setFailure('');
    try {
      const data = await platform<Directory>(undefined, joining);
      if (current !== sequence.current) return;
      setDirectory(data);
      if (next !== undefined) setDialog(next);
    } catch (error) {
      if (current !== sequence.current) return;
      setFailure(message(error, 'Couldn’t load your leagues. Check your connection and reload.'));
      setDirectory(undefined);
      setDialog('');
    } finally {
      if (current === sequence.current) setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load(!!token || new URLSearchParams(location.search).has('recover'));
    // Pasting a second invitation into this tab can change only the fragment.
    const reload = () => location.reload();
    const restore = (event: PageTransitionEvent) => { if (event.persisted) reload(); };
    window.addEventListener('hashchange', reload);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('hashchange', reload);
      window.removeEventListener('pageshow', restore);
    };
  }, [load]);

  const commissioner = directory?.role === 'commissioner';
  const groups = directory?.groups ?? [];
  const renew = groups.flatMap(g => g.seasons).find(s => dialog === 'renew-' + s.id);
  const current = groups.find(g => g.seasons.some(s => s.id === dialog));
  const selected = current?.seasons.find(s => s.id === dialog);
  const query = new URLSearchParams(location.search);
  const draftId = query.get('draft');
  const archiveId = query.get('archive');
  const archivedLeague = commissioner && archiveId
    ? groups.flatMap(g => g.seasons).find(s => s.leagueId === archiveId && s.mode === 'season-long') : undefined;
  const league = groups.find(g => g.seasons.some(s => s.id === draftId && s.mode !== 'playoffs'));
  const season = league?.seasons.find(s => s.id === draftId);
  function close() { setDialog(''); }
  function refresh(seasonId = '') { return load(false, seasonId); }
  function finish(seasonId = '') {
    history.replaceState(null, '', location.pathname);
    setToken('');
    setDirectory(undefined);
    void refresh(seasonId);
  }

  return <>
    <header className="app-header">
      <div className="header-content ld-head">
        <span className="wordmark on-dark"><Brand /></span>
        {directory && directory.role !== 'signed-out' && <>
          <span className="ld-user">{directory.name || (commissioner ? 'Commissioner' : 'Member')}</span>
          {directory.role === 'guest' && !token && draftId === null && archiveId === null && <button className="ld-signout" onClick={() => setDialog('signout')}><LogOut size={16} />Sign out</button>}
        </>}
      </div>
    </header>
    <main className="ld-main" style={draftId ? { maxWidth: 1100 } : undefined}>
      <Problem error={failure} retry={() => location.reload()} />
      {!directory ? busy && <p role="status">Loading your leagues…</p>
        : token || directory.role === 'signed-out' ? <LeagueAccess token={token} directory={directory} finish={finish} />
        : archiveId !== null ? archivedLeague
          ? <ArchiveLive key={archivedLeague.leagueId} leagueId={archivedLeague.leagueId} leagueName={archivedLeague.name} />
          : <p role="alert">This archive isn’t available to your account. <a href="/leagues.html">Back to my leagues</a></p>
        : draftId !== null ? league && season ? <SeasonDraftLive key={season.id} groupName={league.social ? league.name : ''} season={season} />
          : <p role="alert">This draft isn’t available to your account. <a href="/leagues.html">Back to my leagues</a></p>
        : <>
          <LeagueHome directory={directory} open={setDialog}
            archive={season => location.assign('/leagues.html?archive=' + encodeURIComponent(season.leagueId))}
            renew={commissioner ? season => setDialog('renew-' + season.id) : undefined}
            actions={commissioner ? <>
              <Button variant="accent" onClick={() => setDialog('create')} aria-haspopup="dialog"><Plus size={17} />New league</Button>
              <a href="/">Football home <ChevronRight size={15} /></a>
            </> : directory.role === 'guest' && <Button variant="accent" onClick={() => setDialog('backup')} aria-haspopup="dialog">
              <KeyRound size={17} aria-hidden />Backup code
            </Button>}
            toolbar={<Button variant="quiet" disabled={busy} onClick={() => load(false)}><RefreshCw size={15} />{busy ? 'Refreshing…' : 'Refresh'}</Button>}
            history={loadHistory}
            follow={async group => {
              await platform(group.joined ? { action: 'unfollow', groupId: group.id } : { action: 'follow', seasonId: group.seasons[0].id });
              await refresh();
            }}
            enroll={async (opening, name) => {
              await platform({ action: 'enroll', seasonId: opening.id, name });
              await refresh(opening.id);
            }} />
          {commissioner && (dialog === 'create' || renew) &&
            <CreateSeason groups={groups.filter(g => g.social)} latest={renew} close={close} refresh={refresh} />}
          {directory.role === 'guest' && (dialog === 'signout' || dialog === 'backup') &&
            <GuestAccount signOut={dialog === 'signout'} close={close} />}
          {current && selected && <SeasonLobby key={selected.id} group={current} season={selected} commissioner={commissioner}
            close={close} refresh={refresh} />}
        </>}
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Leagues /></StrictMode>);
