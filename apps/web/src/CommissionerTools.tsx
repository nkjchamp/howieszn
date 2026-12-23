import { useContext, useEffect, useState } from 'react';
import { Check, ChevronRight, Download, GitFork, LockKeyhole, RefreshCw, RotateCcw } from 'lucide-react';
import { draftScheduleCutoff, type Command, type LeagueState } from '@howieszn/domain';
import { Button, Modal, RecoveryContext } from './controls';
import { BracketEditor } from './BracketEditor';
import { useDraftNow } from './DraftTime';
import { downloadPicks, pickRows } from './draftLog';
import { commissionerAccess, fieldChanges, type CommissionerView } from './commissionerModel';
import './commissioner.css';

interface Props {
  state: LeagueState;
  serverOffsetMs: number;
  pending: boolean;
  writable: boolean;
  send: (command: Command, revision?: number) => Promise<void>;
  notify: (message: string) => void;
  view: CommissionerView;
  open: (view: CommissionerView) => void;
  close: () => void;
}

const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function CommissionerTools(props: Props) {
  const { view, state, open, close, serverOffsetMs } = props;
  const now = useDraftNow(null, serverOffsetMs, draftScheduleCutoff(state));
  const can = commissionerAccess(state, now);
  if (view === 'bracket' && can.bracket) return <BracketEditor {...props} />;
  if (view === 'reset' && can.reset) return <ResetDraft {...props} />;
  if (view === 'field' && can.field) return <RefreshField {...props} />;
  const { nfl, draft } = state;
  const locked = can.closed ? 'Locked at kickoff' : 'Locked once drafting starts';
  return <Modal title="Commissioner tools" onClose={close} className="cm-dialog">
    <div className="cm-menu">
      <div className="cm-context"><div className="eyebrow">{state.liveWeek ? 'Week 16 live rehearsal' : state.rehearsal ? 'Rehearsal' : state.fixture ? 'Demo' : 'NFL playoffs'}</div>
        <h3>{state.name}</h3></div>
      {nfl && <button type="button" onClick={() => open('field')} disabled={!can.field}>
        <RefreshCw aria-hidden /><span>Refresh playoff teams
          <small>{can.field ? (state.draftField ? 'Refresh required before drafting' :
            nfl.teams.length + ' NFL teams · ' + state.players.length + ' draft options') : locked}</small></span>
        {can.field ? <ChevronRight aria-hidden /> : <LockKeyhole aria-hidden />}</button>}
      <button type="button" onClick={() => open('bracket')} disabled={!can.bracket}>
        <GitFork aria-hidden /><span>Edit matchups<small>{can.bracket ?
          (state.customBracket ? 'Custom' : 'Balanced') + (state.liveWeek ? ' · 8 Week 16 matchups' : ' · 8 Wild Card matchups') : locked}</small></span>
        {can.bracket ? <ChevronRight aria-hidden /> : <LockKeyhole aria-hidden />}</button>
      <button type="button" onClick={() => open('reset')} disabled={!can.reset}>
        <RotateCcw aria-hidden /><span>Reset draft<small>{can.closed ? locked : can.reset ?
          draft.picks.length + (draft.picks.length === 1 ? ' pick' : ' picks') + ' · Return everyone to the lobby' : 'Available after the draft starts'}</small></span>
        {can.reset ? <ChevronRight aria-hidden /> : <LockKeyhole aria-hidden />}</button>
      {can.reset && <p>Reset the draft to reopen {nfl ? 'the player pool and ' : ''}matchup editing.</p>}
    </div>
  </Modal>;
}

function ResetDraft({ state, writable, pending, send, close }: Props) {
  const [review, setReview] = useState(state);
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const changed = state.revision !== review.revision;
  const picks = review.draft.picks.length;
  const games = review.games.some(g => g.status !== 'scheduled');
  async function reset() {
    if (!writable || saving || changed || !agreed) return;
    setSaving(true);
    setError('');
    try {
      await send({ type: 'draft.reset' }, review.revision);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Draft reset failed. Try again.');
    } finally { setSaving(false); }
  }
  return <Modal title="Reset draft?" onClose={() => { if (!saving) close(); }} className="cm-dialog">
    <div className="cm-body">
      <div><h3>{review.name}</h3><p>All {review.managers.length} managers will return to the draft lobby.</p></div>
      <dl className="cm-impact">
        <div><dt>Clears</dt><dd>{picks > 0 ? picks + (picks === 1 ? ' pick, ' : ' picks, ') : ''}queues, rosters, lineups and check-ins.{games && ' All simulated scores and playoff results will be erased.'}</dd></div>
        <div><dt>Keeps</dt><dd>Managers, league settings, draft order and bracket matchups.</dd></div>
      </dl>
      {picks > 0 && <Button className="cm-download" onClick={() => downloadPicks(pickRows(review))}>
        <Download size={16} aria-hidden />Download {picks} {picks === 1 ? 'pick' : 'picks'} (CSV)</Button>}
      {changed && !saving ? <p role="alert">The league changed. Review the latest draft before resetting.</p> :
        <label className="cm-confirm"><input type="checkbox" checked={agreed} disabled={saving}
          onChange={e => setAgreed(e.target.checked)} />I understand this can’t be undone.</label>}
      {error && !changed && <p className="inline-error" role="alert">{error}</p>}
    </div>
    <div className="modal-actions"><Button onClick={close} disabled={saving}>Cancel</Button>
      {changed && !saving ? <Button variant="primary" onClick={() => {
        setReview(state); setAgreed(false); setError('');
      }}>Review update</Button> : <Button variant="danger" onClick={() => void reset()}
        disabled={!agreed || !writable || pending || saving}>{saving ? 'Resetting…' : 'Reset draft'}</Button>}</div>
  </Modal>;
}

function RefreshField({ state, writable, send, close }: Props) {
  const [before, setBefore] = useState(state);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const { confirmed } = useContext(RecoveryContext);
  const [receipt, setReceipt] = useState(confirmed);
  const nfl = state.nfl!;
  const old = before.nfl!;
  useEffect(() => {
    if (confirmed > receipt) { setDone(true); setError(''); }
  }, [confirmed, receipt]);
  async function refresh() {
    if (!writable || saving) return;
    setSaving(true);
    setDone(false);
    setBefore(state);
    setError('');
    setReceipt(confirmed);
    try {
      await send({ type: 'nfl.refresh' }, state.revision);
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t refresh the field. Try again.');
    } finally { setSaving(false); }
  }
  return <Modal title="Playoff teams" onClose={close} className="cm-dialog">
    <div className="cm-body">
      <div><div className="eyebrow">{nfl.season} NFL · {nfl.projected ? 'Projected' : 'Confirmed'}</div>
        <h3>{nfl.teams.length} teams · {state.players.length} draft options</h3>
        <p>As of {date.format(nfl.asOf)} · {nfl.source}</p></div>
      {done && <div className="cm-result" role="status"><Check size={18} aria-hidden />
        <span><strong>Playoff teams refreshed</strong>{fieldChanges(old, nfl)}{before.players.length !== state.players.length &&
          ' · Draft options ' + before.players.length + ' → ' + state.players.length}</span></div>}
      <table className="cm-seeds" aria-label="NFL playoff seeds">
        <thead><tr><th scope="col">Seed</th><th scope="col">AFC</th><th scope="col">NFC</th></tr></thead>
        <tbody>{Array.from({ length: 7 }, (_, index) => <tr key={index}>
          <th scope="row">{index + 1}{!index && !state.liveWeek && <small>Bye</small>}</th>
          {(['AFC', 'NFC'] as const).map(c => {
            const team = nfl.teams.find(t => t.conference === c && t.seed === index + 1)!;
            const prior = old.teams.find(t => t.conference === c && t.seed === index + 1);
            return <td key={c}>{done && prior && prior.code !== team.code
              ? <><span>{prior.code} → </span><strong>{team.code}</strong></> : team.code}</td>;
          })}
        </tr>)}</tbody>
      </table>
      {!done && <p>{state.rehearsal || state.liveWeek ? 'The field locks when the draft starts. ' : ''}
        {state.liveWeek ? 'Refreshing updates the player pool. Every NFL team plays in Week 16.' : 'Refreshing updates NFL seeds, byes and players.'} Players who leave the pool drop out of queues. Your fantasy matchups stay the same.</p>}
      {error && <p role="alert" className="inline-error">{error}</p>}
    </div>
    <div className="modal-actions">{done ? <Button variant="primary" onClick={close}>Done</Button> : <>
      <Button onClick={close}>{saving ? 'Close' : 'Cancel'}</Button>
      <Button variant="primary" disabled={!writable || saving} onClick={() => void refresh()}>
        <RefreshCw size={16} aria-hidden />{saving ? 'Refreshing…' : 'Refresh teams'}</Button></>}
    </div>
  </Modal>;
}
