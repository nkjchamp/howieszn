import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, ChevronDown, Link2, Radio, UsersRound } from 'lucide-react';
import { DEFAULT_BENCH_SPOTS, draftRounds, maxBenchSpots, SLOTS, type ManagerCount } from '@howieszn/domain';
import { Button, Modal } from './controls';
import { useDraftNow } from './DraftTime';
import { localDraftTime } from './draftTimeModel';
import { allocation } from './SetupSteps';
import type { Directory } from './LeagueHub';
import './setup.css';

function PlayoffField({ field, playerCount, rehearsal, live }: Pick<Directory, 'field' | 'playerCount'> & { rehearsal: boolean; live: boolean }) {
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
    <p className="league-hint">{live
      ? 'The draft pool locks when you start. All 14 clubs play in Week 16, including the top seeds.'
      : rehearsal
      ? 'You can refresh the field until the draft starts. It then stays fixed for all four rounds.'
      : field.projected
      ? 'Invite managers now. After Week 18, refresh playoff teams before drafting. The pool locks at draft start and players who miss the playoffs score zero.'
      : 'The pool locks at draft start. The two top seeds have Wild Card byes.'}</p>
  </div>;
}

export default function CreateLeague({ data, directory, commissioner, serverOffsetMs, onClose, onList, initialName = '' }: {
  initialName?: string; data: Directory; directory: () => Promise<Directory>; commissioner: string; serverOffsetMs: number; onClose: () => void; onList: () => void;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState(initialName);
  const [format, setFormat] = useState<'postseason' | 'simulation' | 'week'>('postseason');
  const rehearsal = format === 'simulation';
  const live = format === 'week';
  const cutoff = data.liveWeek?.firstKickoffAt;
  const now = useDraftNow(null, serverOffsetMs, cutoff);
  const closed = data.liveWeek?.closed || (cutoff != null && cutoff <= now);
  const available = !!data.liveWeek?.available && cutoff != null && !closed;
  const weekNote = closed ? 'Drafts closed at kickoff' : available
    ? 'Draft before ' + localDraftTime(cutoff)
    : 'Waiting for the NFL schedule. Reopen to check again.';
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
    if (started.current || uncertain || (live && !available)) return;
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
        signal: AbortSignal.timeout(15_000), body: JSON.stringify({ name: name.trim(), managerNames, ...(rehearsal && { rehearsal: true }), ...(live && { liveWeek: 16 }) }),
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
        const matches = latest.leagues.filter(item => !item.fixture && Boolean(item.rehearsal) === rehearsal && Boolean(item.liveWeek) === live &&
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

  return <Modal className="league-dialog" title={naming ? 'Set up your managers' : 'Create league'}
    onClose={() => { if (!sending) uncertain ? onList() : onClose(); }}>
    <form onSubmit={submit} aria-busy={sending}>
      <div className="league-body" ref={body} tabIndex={-1}>
        {naming ? <>
          <div className="league-summary">
            <div className="eyebrow">{live ? 'Week 16 live rehearsal' : rehearsal ? 'Multiplayer rehearsal' : data.field.season + ' NFL playoffs'}</div>
            <h3>{name.trim()}</h3>
            <p>{count} managers · {count - 1} open {count === 2 ? 'spot' : 'spots'}</p>
            {live && <p className="league-hint">{weekNote}</p>}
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
              {data.liveWeek && (!closed || live) && <label className="league-week">
                <input type="radio" name="league-type" aria-label="Week 16 live rehearsal" aria-describedby="week-cutoff"
                  disabled={!available} checked={live} onChange={() => setFormat('week')} />
                <Radio size={20} aria-hidden /><strong>Week 16 live rehearsal</strong>
                <small id="week-cutoff">{weekNote}</small>
              </label>}
              <label><input type="radio" name="league-type" aria-label="NFL playoffs" aria-describedby="playoff-note" checked={format === 'postseason'} onChange={() => setFormat('postseason')} />
                <strong>NFL playoffs</strong><small id="playoff-note">Live · 4 rounds</small></label>
              <label><input type="radio" name="league-type" aria-label="Multiplayer rehearsal" aria-describedby="rehearsal-note" checked={rehearsal} onChange={() => setFormat('simulation')} />
                <strong>Multiplayer rehearsal</strong><small id="rehearsal-note">Simulated · 4 rounds</small></label>
            </div>
            <p className="league-hint" aria-live="polite">{live
              ? 'Draft from the projected playoff field. Each team plays one matchup with live Week 16 stats in this separate league.'
              : rehearsal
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
          <PlayoffField {...data} rehearsal={rehearsal} live={live} />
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
          <Button type="submit" variant="primary" disabled={sending || (live && !available)}>
            {sending ? 'Creating…' : naming ? 'Create league' : <>Continue <ArrowRight aria-hidden="true" size={16} /></>}
          </Button>
        </>}
      </div>
    </form>
  </Modal>;
}
