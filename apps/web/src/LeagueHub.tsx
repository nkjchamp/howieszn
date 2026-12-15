import { useContext, useEffect, useRef, useState, type FormEvent } from 'react';
import type { LeagueState, ManagerCount, NflField } from '@howieszn/domain';
import { Button, Modal, RecoveryContext } from './controls';
import { allocation } from './SetupSteps';
import './league-hub.css';

interface Directory {
  leagues: { id: string; name: string; fixture: boolean; phase: LeagueState['phase']; season?: number }[];
  field: Omit<NflField, 'players'>;
  playerCount: number;
}

const phaseLabels = { setup: 'Setting up', draft: 'Drafting', active: 'In play', archived: 'Season complete' };

async function directory(): Promise<Directory> {
  const response = await fetch('/api/leagues', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error();
  return response.json();
}

function PlayoffField({ field, playerCount }: Pick<Directory, 'field' | 'playerCount'>) {
  const asOf = new Date(field.asOf).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return <div>
    <details className="league-field">
      <summary>
        <span className="eyebrow">{field.season} NFL season · As of {asOf}</span>
        <strong>{field.projected ? 'Projected playoff field' : 'Playoff field'}</strong>
        <span>{field.teams.length} teams · {playerCount} players &amp; defenses</span>
        <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
          <path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="league-conferences">
        {(['AFC', 'NFC'] as const).map(conference => <div key={conference}>
          <h3>{conference}</h3>
          <ol>{field.teams.filter(team => team.conference === conference).sort((a, b) => a.seed - b.seed).map(team =>
            <li key={team.code}><b>{team.seed}</b>{team.name}</li>)}</ol>
        </div>)}
      </div>
      <p>{field.source}</p>
    </details>
    <p className="league-hint">The player pool locks when the draft starts.{field.projected && ' Players who miss the playoffs score zero.'}</p>
  </div>;
}

function CreateLeague({ data, commissioner, onClose, onList }: {
  data: Directory; commissioner: string; onClose: () => void; onList: () => void;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [count, setCount] = useState<ManagerCount>(4);
  const [names, setNames] = useState(() => Array.from({ length: 16 }, (_, i) => i ? '' : commissioner));
  const [sending, setSending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [recovered, setRecovered] = useState('');
  const [error, setError] = useState('');
  const started = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  const friends = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    body.current?.scrollTo(0, 0);
    body.current?.focus({ preventScroll: true });
    if (friends.current && names.slice(1, count).some(Boolean)) friends.current.open = true;
  }, [naming]);

  function openSetup(id: string) { window.location.assign('/setup?league=' + encodeURIComponent(id)); }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (started.current || uncertain) return;
    setError('');
    if (!naming) {
      if (!name.trim()) { setError('Enter a league name.'); return; }
      setNaming(true);
      return;
    }

    const managerNames = names.slice(0, count).map((value, i) => value.trim().replace(/\s+/g, ' ') || (i ? 'Friend ' + i : ''));
    const keys = managerNames.map(value => value.normalize().toLowerCase());
    const invalid = keys.findIndex((key, i) => !key || keys.indexOf(key) !== i);
    if (invalid >= 0) {
      setError(invalid === 0 ? 'Enter your name.' : 'Give each manager a different name. Blank fields use the friend label shown.');
      if (invalid > 0 && friends.current) friends.current.open = true;
      body.current?.querySelectorAll('input')[invalid]?.focus();
      return;
    }

    started.current = true;
    setSending(true);
    try {
      const response = await fetch('/api/leagues', {
        method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15_000), body: JSON.stringify({ name: name.trim(), managerNames }),
      });
      const result = await response.json();
      if (!response.ok && response.status < 500) {
        setError(result.error?.message || 'Couldn’t create this league. Review your settings and try again.');
        started.current = false;
        setSending(false);
        return;
      }
      if (!response.ok || !result.id) throw new Error();
      openSetup(result.id);
    } catch {
      // The write may have succeeded. Never resubmit it on a connection error.
      setUncertain(true);
      setError('Couldn’t confirm creation. Check My leagues before trying again.');
      try {
        const latest = await directory();
        const matches = latest.leagues.filter(item => item.name === name.trim() && !data.leagues.some(previous => previous.id === item.id));
        if (matches.length === 1) {
          setRecovered(matches[0].id);
          setError('A new league with this name is saved. Open it to review the managers.');
        }
      } catch { /* The list can be reloaded independently. */ }
      setSending(false);
    }
  }

  function managerField(value: string, i: number) {
    return <label key={i}>
      <span>{i ? 'Friend ' + i : 'Your name'}{!i && <small>Commissioner</small>}</span>
      <input value={value} aria-label={i ? 'Friend ' + i : 'Your name'} placeholder={i ? 'Name' : 'Your name'} autoComplete={i ? 'off' : 'nickname'}
        maxLength={32} required={!i} disabled={sending || uncertain} autoCapitalize="words"
        enterKeyHint={i && i + 1 < count ? 'next' : 'done'}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && friends.current?.open && i + 1 < count) {
            event.preventDefault();
            body.current?.querySelectorAll('input')[i + 1]?.focus();
          }
        }}
        onChange={event => { setError(''); setNames(names.with(i, event.target.value)); }} />
    </label>;
  }

  return <Modal className="league-dialog" title={naming ? 'Set up your group' : 'Create league'} onClose={() => { if (!sending) onClose(); }}>
    <form onSubmit={submit} aria-busy={sending}>
      <div className="league-body" ref={body} tabIndex={-1}>
        {naming ? <>
          <div>
            <h3>{name.trim()} · {count} managers</h3>
            <p className="league-hint">You have {count - 1} {count === 2 ? 'spot' : 'spots'} for friends. The manager limit is fixed once you create the league.</p>
          </div>
          <div className="league-names">{managerField(names[0], 0)}</div>
          <div className="league-inviting">
            <h3>One link for the group</h3>
            <p>After setup, choose <strong>Invite managers</strong> and share a link in your group chat. Friends enter their own names and claim an open spot.</p>
          </div>
          <details ref={friends} className="league-friends">
            <summary>Enter friends’ names yourself <small>Optional</small></summary>
            <p className="league-hint">Leave any field blank to use its label. To reserve a spot for someone, create their private link before sharing the group link. A name alone doesn’t reserve a spot.</p>
            <div className="league-names">{names.slice(0, count).map((value, i) => i ? managerField(value, i) : null)}</div>
          </details>
        </> : <>
          <PlayoffField {...data} />
          <label className="league-title">League name
            <input value={name} placeholder="Sunday Crew" autoComplete="off" maxLength={80} required
              onChange={event => { setError(''); setName(event.target.value); }} />
          </label>
          <fieldset className="su-choices su-count">
            <legend>Managers, including you</legend>
            <div>{([2, 4, 8, 16] as const).map(n => <label key={n}>
              <input type="radio" name="league-count" aria-label={n + ' managers'} checked={count === n}
                onChange={() => setCount(n)} />
              <strong>{n}</strong>
            </label>)}</div>
            <p className="league-hint" aria-live="polite">{allocation(count)} · 6 draft rounds</p>
          </fieldset>
        </>}
      </div>
      <div className="league-actions">
        {error && <p className="inline-error" role="alert">{error}</p>}
        {uncertain && !sending ? <>
          <Button onClick={onList}>My leagues</Button>
          {recovered && <Button variant="primary" onClick={() => openSetup(recovered)}>Open league</Button>}
        </> : <>
          <Button disabled={sending} onClick={() => { setError(''); naming ? setNaming(false) : onClose(); }}>{naming ? 'Back' : 'Cancel'}</Button>
          <Button type="submit" variant="primary" disabled={sending}>
            {sending ? 'Creating…' : naming ? 'Create league' : <>Continue <span aria-hidden="true">→</span></>}
          </Button>
        </>}
      </div>
    </form>
  </Modal>;
}

export function LeagueHub({ state, setupDirty = false }: { state: LeagueState; setupDirty?: boolean }) {
  const [mode, setMode] = useState<'list' | 'new' | null>(null);
  const [data, setData] = useState<Directory | null>(null);
  const [failed, setFailed] = useState(false);
  const recovery = useContext(RecoveryContext);

  useEffect(() => {
    if (!mode || failed || data) return;
    let ignore = false;
    directory().then(result => { if (!ignore) setData(result); }).catch(() => { if (!ignore) setFailed(true); });
    return () => { ignore = true; };
  }, [mode, failed, data]);

  function close() { setMode(null); setData(null); setFailed(false); }
  function canLeave() { return !setupDirty || window.confirm('Leaving this league will discard your unsaved setup changes. Continue?'); }
  function create() { if (canLeave()) setMode('new'); }

  return <section className="league-hub" aria-label="League options">
    <Button disabled={recovery.pending || recovery.uncertain} onClick={() => setMode('list')}>
      My leagues
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Button>
    <Button variant={state.fixture ? 'primary' : 'secondary'} disabled={recovery.pending || recovery.uncertain} onClick={create}>
      <span aria-hidden="true">+</span> Create league
    </Button>
    {mode && (!data ? <Modal title={mode === 'list' ? 'My leagues' : 'Create league'} onClose={close}>
      <div className="modal-body">{failed ? <>
        <p role="alert" className="inline-error">Couldn’t load your leagues. Check your connection and try again.</p>
        <Button onClick={() => setFailed(false)}>Try again</Button>
      </> : <p role="status">Loading your leagues…</p>}</div>
    </Modal> : mode === 'new' ?
      <CreateLeague data={data} commissioner={state.fixture ? '' : state.managers.find(m => m.commissioner)?.name ?? ''} onClose={close}
        onList={() => { setData(null); setMode('list'); }} /> :
      <Modal className="league-dialog" title="My leagues" onClose={close}>
        <div className="league-list">
          {data.leagues.map(item => <button key={item.id} aria-current={state.id === item.id}
            onClick={() => {
              if (item.id === state.id) close();
              else if (canLeave()) window.location.assign('/?league=' + encodeURIComponent(item.id));
            }}>
            <span><strong>{item.name}</strong>
              <small>{item.fixture ? 'Sample league' : item.season ? `${item.season} NFL season` : 'NFL playoffs'} · {phaseLabels[item.phase]}</small>
            </span>
            {state.id === item.id ? <b>Current</b> : <span aria-hidden="true">→</span>}
          </button>)}
        </div>
        <div className="league-actions"><Button onClick={close}>Close</Button><Button variant="primary" onClick={create}>Create league</Button></div>
      </Modal>)}
  </section>;
}
