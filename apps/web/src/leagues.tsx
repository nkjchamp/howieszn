import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CalendarDays, ChevronRight, GitFork, KeyRound, LogOut, Plus, RefreshCw, Trophy, UsersRound } from 'lucide-react';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import '@howieszn/tokens/web.css';
import './system.css';
import './foundation.css';
import './navigation.css';
import './leagues.css';
import { Brand } from './Brand';
import { Trophy as TrophyArt } from './TrophyArt';
import { Button, Modal, Panel } from './controls';
import { games, message, platform, useAction, type Directory, type Season } from './leagueDirectory';
import { CopyValue, LeagueAccess, Problem } from './LeagueAccess';
import { CreateSeason, SeasonLobby } from './LeagueSeasons';
import { SeasonDraftLive } from './SeasonDraftLive';

const phaseLabels: Record<string, string> = {
  setup: 'Setting up', draft: 'Drafting', active: 'In play', archived: 'Season complete', lobby: 'Lobby',
  running: 'Drafting', paused: 'Paused', complete: 'Matchups', closed: 'Closed',
};
const icons = { playoffs: Trophy, bracket: GitFork, 'season-long': CalendarDays };

function SeasonRow({ season, open }: { season: Season; open: () => void }) {
  const Icon = icons[season.mode];
  const row = <>
    <span className="ld-icon" aria-hidden><Icon size={21} /></span>
    <span className="ld-season-name"><strong>{season.name}</strong>
      <small>{season.year && season.year + ' · '}{season.mode === 'playoffs' ? 'NFL playoffs' : games[season.mode]}</small>
    </span>
    <span className="ld-count"><UsersRound size={15} aria-hidden />{season.count} of {season.capacity} joined</span>
    <span className={season.yourPick ? 'tag ld-turn' : 'tag'}>{season.yourPick ? 'Your pick' : phaseLabels[season.phase] ?? season.phase}</span>
    <ChevronRight size={19} aria-hidden />
  </>;
  return season.href ? <a className="ld-season" href={season.href}>{row}</a>
    : <button className="ld-season" onClick={open} aria-haspopup="dialog">{row}</button>;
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
  const [filter, setFilter] = useState('');
  const sequence = useRef(0);
  const load = useCallback(async (joining: boolean, next?: string) => {
    const current = ++sequence.current;
    setBusy(true);
    setFailure('');
    try {
      const data = await platform<Directory>(undefined, joining);
      if (current !== sequence.current) return;
      setDirectory(data);
      if (next !== undefined) {
        setDialog(next);
        setFilter('');
      } else {
        setFilter(id => data.groups.some(g => g.id === id) ? id : '');
      }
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
  const total = groups.reduce((n, g) => n + g.seasons.length, 0);
  const current = groups.find(g => g.seasons.some(s => s.id === dialog));
  const selected = current?.seasons.find(s => s.id === dialog);
  const draftId = new URLSearchParams(location.search).get('draft');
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
          {directory.role === 'guest' && !token && draftId === null && <button className="ld-signout" onClick={() => setDialog('signout')}><LogOut size={16} />Sign out</button>}
        </>}
      </div>
    </header>
    <main className="ld-main" style={draftId ? { maxWidth: 1100 } : undefined}>
      <Problem error={failure} retry={() => location.reload()} />
      {!directory ? busy && <p role="status">Loading your leagues…</p>
        : token || directory.role === 'signed-out' ? <LeagueAccess token={token} directory={directory} finish={finish} />
        : draftId !== null ? league && season ? <SeasonDraftLive key={season.id} groupName={league.name} season={season} />
          : <p role="alert">This draft isn’t available to your account. <a href="/leagues.html">Back to my leagues</a></p>
        : <>
          <section className="ld-banner">
            <div>
              <h1>My leagues</h1>
              <p>{groups.length} {groups.length === 1 ? 'league' : 'leagues'} · {total} {total === 1 ? 'season' : 'seasons'}</p>
              {commissioner && <div className="ld-links">
                <Button variant="accent" onClick={() => setDialog('create')} aria-haspopup="dialog"><Plus size={17} />New season</Button>
                <a href="/">Football home <ChevronRight size={15} /></a>
              </div>}
              {directory.role === 'guest' && <div className="ld-links">
                <Button variant="accent" onClick={() => setDialog('backup')} aria-haspopup="dialog">
                  <KeyRound size={17} aria-hidden />Backup code
                </Button>
              </div>}
            </div>
            <svg viewBox="0 0 420 184" aria-hidden><TrophyArt /></svg>
          </section>
          <div className="ld-controls">
            {groups.length > 1 ? <select aria-label="Filter leagues" onChange={e => setFilter(e.target.value)} value={filter}>
              <option value="">All leagues</option>
              {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select> : <h2>Seasons</h2>}
            <Button variant="quiet" disabled={busy} onClick={() => load(false)}><RefreshCw size={15} />{busy ? 'Refreshing…' : 'Refresh'}</Button>
          </div>
          {!groups.length && <p className="callout">{commissioner ? 'Create your first season to invite members.'
            : 'You have no active memberships. Open an invitation from your commissioner to join a season.'}</p>}
          {groups.filter(g => !filter || g.id === filter).map(g => <Panel key={g.id} title={g.name} className="ld-group">
            {g.seasons.map(s => <SeasonRow key={s.id} season={s} open={() => setDialog(s.id)} />)}
          </Panel>)}
          {commissioner && dialog === 'create' && <CreateSeason groups={groups} filter={filter} close={close} refresh={refresh} />}
          {directory.role === 'guest' && (dialog === 'signout' || dialog === 'backup') &&
            <GuestAccount signOut={dialog === 'signout'} close={close} />}
          {current && selected && <SeasonLobby key={selected.id} group={current} season={selected} commissioner={commissioner}
            close={close} refresh={refresh} />}
        </>}
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Leagues /></StrictMode>);
