import { useEffect, useState } from 'react';
import type { SeasonCommand, SeasonState } from '@howieszn/domain';
import { GameModes } from '../GameModes.tsx';
import { Confirm } from './shared.tsx';
import { Setup } from './Setup.tsx';
import { Draft } from './Draft.tsx';
import { Competition } from './Competition.tsx';
import { LeagueHistory } from './LeagueHistory.tsx';

export function SeasonApp() {
  const [state, setState] = useState<SeasonState>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [reset, setReset] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(location.hash === '#history');

  useEffect(() => {
    const navigate = () => {
      setHistoryOpen(location.hash === '#history');
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/season', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(data => setState(data.state))
      .catch(() => { if (!controller.signal.aborted) setError('Could not load the season. Check your connection and refresh.'); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (error || state?.phase === 'setup' || state?.phase === 'draft') window.scrollTo(0, 0);
  }, [state?.phase, error]);

  async function send(command: SeasonCommand): Promise<boolean> {
    if (pending || !state) return false;
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/season', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: state.revision, command }),
      });
      const data = await response.json();
      if (data.state) setState(data.state);
      if (response.status === 409) {
        setError('Another tab changed this season. The latest version is shown. Review it before trying again.');
      } else if (!response.ok) {
        setError(data.error?.message ?? 'Could not save that change.');
      } else if (data.state) return true;
      else setError('The server did not confirm that change. Refresh to check the saved season.');
    } catch {
      setError('Could not confirm that change. Refresh to check the saved season.');
    } finally {
      setPending(false);
    }
    return false;
  }

  const props = state && { state, send, pending };
  return <div className="sz">
    <div className="preview-bar">Product preview <span>{historyOpen ? 'Imported results · Separate from simulation' : 'Simulated NFL data · Saved separately from playoffs'}</span></div>
    <header className="app-header">
      <a className="wordmark" href="/season" aria-label="Howieszn season home"><b>h</b>howieszn</a>
      <GameModes season />
      <span className="connection" role="status">{pending ? 'Saving…' : error ? 'Check season' : state ? 'Saved' : 'Loading…'}
        <span className="user-avatar" title="Alex · Commissioner">A</span>
      </span>
    </header>
    <main className="sz-main">
      {error && <div className="global-alert" role="alert">{error}
        <button className="button" onClick={() => location.reload()}>Refresh</button>
      </div>}
      {!props ? !error && <p>Opening your season…</p> : <>
        {historyOpen && <>
          <a className="sz-return" href="#season">← Back to {props.state.phase === 'setup' ? 'setup' : props.state.phase === 'draft' ? 'draft' : 'season'}</a>
          <LeagueHistory {...props} />
        </>}
        <div hidden={historyOpen}>
          <a className="sz-history-link" href="#history">
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2" />
            </svg>
            League history
          </a>
          {props.state.phase === 'setup' ? <Setup {...props} />
            : props.state.phase === 'draft' ? <Draft {...props} key={props.state.revision} />
            : <Competition {...props} key={props.state.revision} />}
        </div>
      </>}
      {state && <footer className="app-footer">
        <span>Alex · Commissioner · Season-long head-to-head</span>
        {!historyOpen && state.phase !== 'setup' && <button className="button quiet" disabled={pending} onClick={() => setReset(true)}>Reset season</button>}
      </footer>}
    </main>
    {reset && <Confirm title="Reset this season?" action="Reset season" pending={pending} destructive
      onCancel={() => setReset(false)} onConfirm={async () => { await send({ type: 'reset' }); setReset(false); }}>
      <p>This clears the draft, lineups and simulated results for everyone in this preview. Imported history and the playoff league stay saved. This cannot be undone.</p>
    </Confirm>}
  </div>;
}
