import { useContext, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Link2, Plus, Trophy, UsersRound, Whistle } from 'lucide-react';
import { DEFAULT_BENCH_SPOTS, draftRounds, maxBenchSpots, SLOTS, type LeagueState, type ManagerCount, type NflField } from '@howieszn/domain';
import { Button, Modal, RecoveryContext } from './controls';
import { allocation } from './SetupSteps';
import './league-hub.css';

interface Directory {
  leagues: { id: string; name: string; fixture: boolean; rehearsal?: true; phase: LeagueState['phase']; season?: number }[];
  field: Omit<NflField, 'players'>;
  playerCount: number;
}

const phaseLabels = { setup: 'Setting up', draft: 'Drafting', active: 'In play', archived: 'Season complete' };

async function directory(): Promise<Directory> {
  const response = await fetch('/api/leagues', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error();
  return response.json();
}

function PlayoffField({ field, playerCount, rehearsal }: Pick<Directory, 'field' | 'playerCount'> & { rehearsal: boolean }) {
  const asOf = new Date(field.asOf).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const seeds = Array.from(new Set(field.teams.map(team => team.seed))).sort((a, b) => a - b);
  const conferences = ['AFC', 'NFC'] as const;
  return <div>
    <details className="league-field">
      <summary>
        <span>
          <span>{field.season} NFL season · As of {asOf}</span>
          <strong>{field.projected ? 'Projected playoff field' : 'Playoff field'}</strong>
          {field.teams.length} teams · {playerCount} players &amp; defenses
        </span>
        <ChevronDown aria-hidden="true" size={19} />
      </summary>
      <table className="league-conferences" aria-label="Playoff seeds">
        <thead><tr><th scope="col">Seed</th>{conferences.map(c => <th key={c} scope="col">{c}</th>)}</tr></thead>
        <tbody>{seeds.map(seed => <tr key={seed}>
          <th scope="row">{seed}</th>
          {conferences.map(c => <td key={c}>{field.teams.find(t => t.seed === seed && t.conference === c)?.name ?? 'TBD'}</td>)}
        </tr>)}</tbody>
      </table>
      <p>{field.source}</p>
    </details>
    <p className="league-hint">{rehearsal
      ? 'You can refresh the field until the draft starts. It then stays fixed for all four rounds.'
      : 'The pool locks at draft start.' + (field.projected ? ' Players who miss the playoffs score zero.' : '')}</p>
  </div>;
}

function CreateLeague({ data, commissioner, onClose, onList }: {
  data: Directory; commissioner: string; onClose: () => void; onList: () => void;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [rehearsal, setRehearsal] = useState(false);
  const [count, setCount] = useState<ManagerCount>(4);
  const benchSpots = Math.min(DEFAULT_BENCH_SPOTS, maxBenchSpots({ length: data.playerCount }));
  const rounds = draftRounds({ benchSpots });
  const [names, setNames] = useState(() => Array.from({ length: 16 }, (_, i) => i ? '' : commissioner));
  const [sending, setSending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [recovered, setRecovered] = useState('');
  const [error, setError] = useState<{ message: string; field?: number } | null>(null);
  const errorId = useId();
  const started = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  const friends = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    body.current?.scrollTo(0, 0);
    body.current?.focus({ preventScroll: true });
    if (friends.current && names.slice(1, count).some(Boolean)) friends.current.open = true;
  }, [naming]);

  // Focus after the error has resized the footer so even the last friend stays in view.
  useEffect(() => {
    if (error?.field === undefined) return;
    const input = body.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
    input?.focus();
    input?.scrollIntoView({ block: 'nearest' });
  }, [error]);

  function openSetup(id: string) { window.location.assign('/setup?league=' + encodeURIComponent(id)); }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (started.current || uncertain) return;
    setError(null);
    if (!naming) {
      if (!name.trim()) { setError({ field: 0, message: 'Enter a league name.' }); return; }
      setNaming(true);
      return;
    }

    const managerNames = names.slice(0, count).map((value, i) => value.trim().replace(/\s+/g, ' ') || (i ? 'Friend ' + i : ''));
    const keys = managerNames.map(value => value.normalize().toLowerCase());
    const invalid = keys.findIndex((key, i) => !key || keys.indexOf(key) !== i);
    if (invalid >= 0) {
      if (invalid > 0 && friends.current) friends.current.open = true;
      setError({ field: invalid, message: invalid === 0 ? 'Enter your name.' : 'Give each manager a different name. Blank fields use the friend label shown.' });
      return;
    }

    started.current = true;
    setSending(true);
    try {
      const response = await fetch('/api/leagues', {
        method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15_000), body: JSON.stringify({ name: name.trim(), managerNames, ...(rehearsal && { rehearsal: true }) }),
      });
      const result = await response.json();
      if (!response.ok && response.status < 500) {
        setError({ message: result.error?.message || 'Couldn’t create this league. Review your settings and try again.' });
        started.current = false;
        setSending(false);
        return;
      }
      if (!response.ok || !result.id) throw new Error();
      openSetup(result.id);
    } catch {
      // The write may have succeeded. Never resubmit it on a connection error.
      setUncertain(true);
      setError({ message: 'Couldn’t confirm creation. Check My leagues before trying again.' });
      try {
        const latest = await directory();
        const matches = latest.leagues.filter(item => !item.fixture && Boolean(item.rehearsal) === rehearsal &&
          item.name === name.trim() && !data.leagues.some(previous => previous.id === item.id));
        if (matches.length === 1) {
          setRecovered(matches[0].id);
          setError({ message: 'A new league with this name is saved. Open it to review the managers.' });
        }
      } catch { /* The list can be reloaded independently. */ }
      setSending(false);
    }
  }

  function managerField(value: string, i: number) {
    return <label key={i}>
      <span>{i ? 'Friend ' + i : 'Your name'}{!i && <small>Commissioner</small>}</span>
      <input className="hz-input" value={value} aria-label={i ? 'Friend ' + i : 'Your name'} placeholder={i ? 'Name' : 'Display name'} autoComplete={i ? 'off' : 'nickname'}
        maxLength={32} required={!i} disabled={sending || uncertain} autoCapitalize="words"
        aria-invalid={error?.field === i} aria-describedby={error?.field === i ? errorId : undefined}
        enterKeyHint={i && i + 1 < count ? 'next' : 'done'}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && friends.current?.open && i + 1 < count) {
            event.preventDefault();
            body.current?.querySelectorAll('input')[i + 1]?.focus();
          }
        }}
        onChange={event => { setError(null); setNames(names.with(i, event.target.value)); }} />
    </label>;
  }

  return <Modal className="league-dialog" title={naming ? 'Set up your group' : 'Create league'} onClose={() => { if (!sending) onClose(); }}>
    <form onSubmit={submit} aria-busy={sending}>
      <div className="league-body" ref={body} tabIndex={-1}>
        {naming ? <>
          <div className="league-summary">
            <div className="eyebrow">{rehearsal ? 'Multiplayer rehearsal' : data.field.season + ' NFL playoffs'}</div>
            <h3>{name.trim()}</h3>
            <p>{count} managers · {count - 1} open {count === 2 ? 'spot' : 'spots'}</p>
            <p className="league-hint">The manager limit is fixed after creation.</p>
          </div>
          <div className="league-names">{managerField(names[0], 0)}</div>
          <div className="league-inviting">
            <Link2 aria-hidden="true" size={19} />
            <div><h3>One link for the group</h3>
              <p>After setup, choose <strong>Invite managers</strong> to share one link. Friends enter their own names when they join.</p>
            </div>
          </div>
          <details ref={friends} className="league-friends">
            <summary>Enter friends’ names yourself <small>Optional</small><ChevronDown aria-hidden="true" size={16} /></summary>
            <p className="league-hint">Names don’t reserve spots. To hold one, create a private link before sharing the group link. Blank fields use the labels below.</p>
            <div className="league-names">{names.slice(0, count).map((value, i) => i ? managerField(value, i) : null)}</div>
          </details>
        </> : <>
          <label className="league-title">League name
            <input className="hz-input" value={name} placeholder="Sunday Crew" autoComplete="off" maxLength={80} required
              aria-invalid={error?.field === 0} aria-describedby={error?.field === 0 ? errorId : undefined}
              onChange={event => { setError(null); setName(event.target.value); }} />
          </label>
          <fieldset className="su-choices su-count league-type">
            <legend>League type</legend>
            <div>
              <label><input type="radio" name="league-type" checked={!rehearsal} onChange={() => setRehearsal(false)} />
                <strong>NFL playoffs</strong></label>
              <label><input type="radio" name="league-type" checked={rehearsal} onChange={() => setRehearsal(true)} />
                <strong>Multiplayer rehearsal</strong></label>
            </div>
            <p className="league-hint" aria-live="polite">{rehearsal
              ? 'Draft with friends in a separate league. You start each round and reveal simulated scores.'
              : 'Draft with friends and follow live scores as the NFL playoffs unfold.'}</p>
          </fieldset>
          <fieldset className="su-choices su-count">
            <legend>Managers, including you</legend>
            <div>{([2, 4, 8, 16] as const).map(n => <label key={n}>
              <input type="radio" name="league-count" aria-label={n + ' managers'} checked={count === n}
                onChange={() => setCount(n)} />
              <strong>{n}</strong>
            </label>)}</div>
            <p className="league-split" aria-live="polite"><UsersRound size={16} aria-hidden="true" /> {allocation(count, rounds)} · {rounds} rounds</p>
            <p className="league-hint">{SLOTS.length} starters and {benchSpots} {benchSpots === 1 ? 'reserve' : 'reserves'} per team. Adjust the bench and draft order in setup.</p>
          </fieldset>
          <PlayoffField {...data} rehearsal={rehearsal} />
        </>}
      </div>
      <div className="league-actions">
        {error && <p className="inline-error" id={errorId} role="alert">{error.message}</p>}
        {uncertain && !sending ? <>
          <Button onClick={onList}>My leagues</Button>
          {recovered && <Button variant="primary" onClick={() => openSetup(recovered)}>Open league</Button>}
        </> : <>
          <Button disabled={sending} onClick={() => { setError(null); naming ? setNaming(false) : onClose(); }}>{naming ? 'Back' : 'Cancel'}</Button>
          <span className="league-step">Step {naming ? 2 : 1} of 2</span>
          <Button type="submit" variant="primary" disabled={sending}>
            {sending ? 'Creating…' : naming ? 'Create league' : <>Continue <ArrowRight aria-hidden="true" size={16} /></>}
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
      <ChevronDown aria-hidden="true" size={16} />
    </Button>
    <Button variant={state.fixture ? 'primary' : 'secondary'} disabled={recovery.pending || recovery.uncertain} onClick={create}>
      <Plus aria-hidden="true" size={17} /> Create league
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
            {item.rehearsal ? <Whistle size={18} aria-hidden="true" /> : <Trophy size={18} aria-hidden="true" />}
            <span><strong>{item.name}</strong>
              <small>{item.rehearsal ? 'Multiplayer rehearsal' : item.fixture ? 'Sample league' : item.season ? `${item.season} NFL season` : 'NFL playoffs'} · {phaseLabels[item.phase]}</small>
            </span>
            {state.id === item.id ? <b><Check aria-hidden="true" size={15} /> Current</b> : <ChevronRight size={17} aria-hidden="true" />}
          </button>)}
        </div>
        <div className="league-actions"><Button onClick={close}>Close</Button><Button variant="primary" onClick={create}><Plus aria-hidden="true" size={17} />Create league</Button></div>
      </Modal>)}
  </section>;
}
