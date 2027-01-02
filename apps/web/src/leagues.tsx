import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChevronDown, ChevronRight, KeyRound, LogOut, Plus, RefreshCw } from 'lucide-react';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import '@howieszn/tokens/web.css';
import './system.css';
import './foundation.css';
import './navigation.css';
import './leagues.css';
import './leagueJump.css';
import { openSwitcher } from './leagueJump.mjs';
import { Brand } from './Brand';
import { LeagueHome } from './LeagueHome';
import type { FriendHistory } from '@howieszn/domain';
import { Button, Modal } from './controls';
import { currentViewer, message, platform, pushInvitationPath, viewerDirectory, useAction, type Directory, type Group } from './leagueDirectory';
import { PhoneEntry } from './PhoneEntry';
import { LinkedLeagues } from './LinkedLeagues';
import { CopyValue, LeagueAccess, Problem, CreateLogin, sessionChannel } from './LeagueAccess';
import { CreateSeason, SeasonLobby } from './LeagueSeasons';
import { ArchiveLive } from './ArchiveLive';
import { SeasonDraftLive } from './SeasonDraftLive';

function loadHistory(group: Group) {
  return platform<FriendHistory>({ action: 'history', groupId: group.id });
}

function GuestAccount({ signOut, close, personal, invited }: { personal: boolean; signOut: boolean; close: () => void; invited?: boolean }) {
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
        sessionChannel?.postMessage('changed');
        if (invited) return location.reload();
        location.replace(personal ? '/leagues.html' : '/leagues.html?recover');
      }
    });
  }
  const title = code ? 'Save your new code' : replacing ? 'Replace backup code?' : 'Sign out?';
  return <Modal title={title} onClose={dismiss}>
    <div className="modal-body">
      {code ? <div className="ld-stack">
        <p>Save this one-time code in your password manager. It replaces your previous code and won’t be shown again.</p>
        <CopyValue value={code} label="code" />
      </div> : replacing ? <p>Only your new code will work. You’ll stay signed in here. Save the new code to return on another device.</p> : personal ? <p>Sign out on this device? Your other devices will stay signed in. Playoff Push seats saved separately on this browser remain available here.</p> : <>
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
  const [pushInvite] = useState(() => pushInvitationPath(location));
  const [directory, setDirectory] = useState<Directory>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [dialog, setDialog] = useState('');
  const [stale, setStale] = useState(false);
  const sequence = useRef(0);
  const load = useCallback(async (joining: boolean, next?: string) => {
    const current = ++sequence.current;
    setBusy(true);
    setFailure('');
    try {
      const data = await platform<Directory>(undefined, joining);
      if (current !== sequence.current) return;
      if (data.pushEnabled && data.username && pushInvite) {
        location.replace(pushInvite);
        return;
      }
      if (data.pushEnabled && location.pathname === '/leagues.html' && !location.search && !location.hash) {
        history.replaceState(null, '', '/');
      }
      setDirectory(data);
      setStale(false);
      if (next !== undefined) setDialog(next);
      else if (data.username && !joining) {
        const requested = new URLSearchParams(location.search).get('season');
        if (requested && data.groups.some(group => group.seasons.some(s => s.id === requested && s.mode !== 'playoffs'))) {
          history.replaceState(null, '', data.pushEnabled ? '/' : '/leagues.html');
          setDialog(requested);
        }
      }
    } catch (error) {
      if (current !== sequence.current) return;
      setFailure(message(error, 'Couldn’t load your leagues. Check your connection and reload.'));
      setDirectory(undefined);
      setDialog('');
    } finally {
      if (current === sequence.current) setBusy(false);
    }
  }, [pushInvite]);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (location.pathname === '/' && /^#[\w-]{43}$/.test(location.hash)) {
      location.replace('/push' + location.hash);
      return;
    }
    void load(!!token || params.has('recover'), params.has('linkPush') ? 'link' : undefined);
    // Pasting a second invitation into this tab can change only the fragment.
    const reload = () => location.reload();
    const restore = (event: PageTransitionEvent) => { if (event.persisted) reload(); };
    sessionChannel?.addEventListener('message', reload);
    window.addEventListener('hashchange', reload);
    window.addEventListener('pageshow', restore);
    return () => {
      sessionChannel?.removeEventListener('message', reload);
      window.removeEventListener('hashchange', reload);
      window.removeEventListener('pageshow', restore);
    };
  }, [load]);

  // Refresh the signed-in home while it's visible. Do not replace an open
  // decision or adopt a new session tag from a poll.
  useEffect(() => {
    if (directory?.role !== 'guest') return;
    const params = new URLSearchParams(location.search);
    const atHome = !!directory.username && !token && !params.has('draft') && !params.has('archive') && !pushInvite;
    const live = directory.groups.some(group => group.seasons.some(s => ['draft','supplemental','running'].includes(s.phase)));
    let check = 0;
    const verify = async (returning: boolean) => {
      if (document.hidden || (!returning && (busy || dialog || document.querySelector('dialog[open]')))) return;
      const current = ++check;
      const request = sequence.current;
      let fresh: Directory | undefined;
      try { fresh = await viewerDirectory(); }
      catch {
        if (current !== check || request !== sequence.current) return;
        if (!returning) { setStale(true); return; }
      }
      if (current !== check || request !== sequence.current || document.hidden) return;
      if (fresh) {
        if (atHome && !busy && !dialog && !document.querySelector('dialog[open]')) {
          setStale(false);
          if (JSON.stringify(fresh) !== JSON.stringify(directory)) setDirectory(fresh);
        }
        return;
      }
      setDialog('');
      setDirectory(undefined);
      location.reload();
    };
    const returning = () => { void verify(true); };
    const timer = atHome ? window.setInterval(() => void verify(false), live ? 12_000 : 45_000) : undefined;
    document.addEventListener('visibilitychange', returning);
    return () => {
      check++;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', returning);
    };
  }, [directory, token, busy, dialog, pushInvite]);
  const personal = !!directory?.username;
  const returnToPush = directory?.pushEnabled && pushInvite ? () => location.replace(pushInvite) : undefined;
  const accountLabel = directory?.username && !directory.phoneOnly ? '@' + directory.username : directory?.name;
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
  function close() {
    if (query.has('linkPush')) history.replaceState(null, '', location.pathname);
    setDialog('');
  }
  function refresh(seasonId = '') { return load(false, seasonId); }
  function finish(seasonId = '') {
    history.replaceState(null, '', location.pathname);
    setToken('');
    setDirectory(undefined);
    void refresh(seasonId);
  }

  const [notice, notify] = useState('');
  return <>
    <header className="app-header">
      <div className="header-content ld-head">
        <a className="wordmark on-dark" href={directory?.pushEnabled ? '/' : '/leagues.html'} aria-label="My leagues"><Brand /></a>
        {directory && directory.role !== 'signed-out' && <>
          {personal && !token && season && draftId
            ? <button className="hz-jump-trigger" type="button" aria-haspopup="dialog"
                onClick={() => openSwitcher(draftId, currentViewer())}>Switch league<ChevronDown size={16} aria-hidden /></button>
            : personal && !token && draftId === null && archiveId === null
            ? <button className="ld-account" type="button" aria-label="My account" aria-haspopup="dialog" onClick={() => setDialog('account')}>
              <span className="ld-user">{accountLabel}</span><ChevronDown size={16} aria-hidden />
            </button>
            : <span className="ld-user">{accountLabel || (commissioner ? 'Commissioner' : 'Member')}</span>}
          {directory.role === 'guest' && !personal && !token && draftId === null && archiveId === null && <button className="ld-signout" onClick={() => setDialog('signout')}><LogOut size={16} />Sign out</button>}
        </>}
      </div>
    </header>
    <main className="ld-main" style={draftId ? { maxWidth: 1100 } : undefined}>
      {notice && <p role="status" className="callout">{notice}</p>}
      {stale && <p role="status" className="inline-error">Reconnecting. League activity may be out of date.</p>}
      {directory?.pushUnavailable && <p role="alert" className="inline-error">Some Playoff Push leagues couldn’t load. Refresh to try again.</p>}
      <Problem error={failure} retry={() => location.reload()} />
      {!directory ? busy && <p role="status">Loading your leagues…</p>
        : token || directory.role === 'signed-out' ? <LeagueAccess token={token} directory={directory} finish={finish} returnToPush={returnToPush} />
        : archiveId !== null ? archivedLeague
          ? <ArchiveLive key={archivedLeague.leagueId} leagueId={archivedLeague.leagueId} leagueName={archivedLeague.name} />
          : <p role="alert">This archive isn’t available to your account. <a href="/leagues.html">Back to my leagues</a></p>
        : draftId !== null ? league && season ? <SeasonDraftLive key={season.id} groupName={league.social ? league.name : ''} season={season} />
          : <p role="alert">This draft isn’t available to your account. <a href="/leagues.html">Back to my leagues</a></p>
        : <>
          {returnToPush && <div className="ld-invites">
            <p>{directory.role === 'guest'
              ? 'Create an account to keep your guest leagues, or sign out to use an existing account.'
              : 'To use a Howie SZN account, sign out of Classic football and reopen your invitation. You can also join as a guest.'}</p>
            <Button variant="quiet" onClick={returnToPush}>Back to invitation</Button>
          </div>}
          <LeagueHome directory={directory} open={setDialog}
            archive={season => location.assign('/leagues.html?archive=' + encodeURIComponent(season.leagueId))}
            renew={commissioner || personal ? season => setDialog('renew-' + season.id) : undefined}
            actions={commissioner ? <>
              <Button variant="primary" onClick={() => setDialog('create')} aria-haspopup="dialog"><Plus size={17} />New league</Button>
              <a href={directory.pushEnabled ? '/index.html' : '/'}>Football home <ChevronRight size={15} /></a>
            </> : directory.role === 'guest' && <>
              {personal ? <Button variant="primary" onClick={() => setDialog('create')} aria-haspopup="dialog"><Plus size={17} />New league</Button>
                : <Button variant="primary" onClick={() => setDialog('upgrade')} aria-haspopup="dialog">Create account</Button>}
              {!personal && <button className="ld-backup" onClick={() => setDialog('backup')} aria-haspopup="dialog">
                <KeyRound size={16} aria-hidden />Backup code
              </button>}
            </>}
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
          {personal && dialog === 'account' && <Modal title="My account" onClose={close}>
            <div className="modal-body ld-stack">
              <strong>{accountLabel}</strong>
              <p>{directory.phoneLinked ? 'Phone sign-in is active.' : directory.phoneOnly ? 'Phone sign-in is paused.' : 'Sign in with your username and password on any device.'} Save a backup code in case you lose access.</p>
              {directory.phoneEnabled && !directory.phoneLinked && <Button onClick={() => setDialog('phone')}>Add phone sign-in</Button>}
              <Button onClick={() => setDialog('backup')}><KeyRound size={16} />Backup code</Button>
              {directory.pushEnabled && <Button onClick={() => setDialog('link')}>Link Playoff Push</Button>}
              <Button variant="quiet" onClick={() => setDialog('signout')}><LogOut size={16} />Sign out</Button>
            </div>
          </Modal>}
          {personal && directory.phoneEnabled && !directory.phoneLinked && dialog === 'phone' &&
            <Modal title="Add phone sign-in" onClose={close}>
              <PhoneEntry mode="link" cancel={close} done={() => { close(); void refresh(); notify('Phone sign-in added.'); }} />
            </Modal>}
          {personal && directory.pushEnabled && dialog === 'link' &&
            <LinkedLeagues directory={directory} close={close} refresh={async () => {
              close(); await refresh(); notify('Playoff Push connections updated.');
            }} />}
          {directory.role === 'guest' && !personal && (dialog === 'upgrade' || dialog === 'link') &&
            <Modal title="Create account" onClose={close}><CreateLogin onCancel={close} phone={directory.phoneEnabled} /></Modal>}
          {(commissioner || personal) && (dialog === 'create' || renew) &&
            <CreateSeason personal={personal} pushEnabled={directory.pushEnabled} groups={groups.filter(g => g.social && (commissioner || g.joined))} latest={renew} close={close} refresh={refresh} />}
          {directory.role === 'guest' && (dialog === 'signout' || dialog === 'backup') &&
            <GuestAccount personal={personal} signOut={dialog === 'signout'} invited={!!returnToPush} close={close} />}
          {current && selected && <SeasonLobby key={selected.id} group={current} season={selected} commissioner={commissioner || !!selected.organizer}
            renew={selected.organizer ? () => setDialog('renew-' + selected.id) : undefined}
            close={close} refresh={refresh} />}
        </>}
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Leagues /></StrictMode>);
