import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  benchSpots, canUndoPractice, draftQueueKey, playPractice, restorePractice, savePractice, startPractice, undoPractice,
  type Command, type LeagueState, type PracticeDraft, type PracticeLayout, type PracticeOrder,
} from '@howieszn/domain';
import { ArrowLeft, RotateCcw, Undo2 } from 'lucide-react';
import { Button, Modal } from './controls';
import type { ProposedPractice } from './practiceOrder';
import { PracticeSetup } from './PracticeSetup';
import { PracticeRecap } from './PracticeRecap';
import './practice.css';

function stored(key: string) {
  try { return sessionStorage.getItem(key); }
  catch { return null; }
}

function save(key: string, draft: PracticeDraft | null) {
  try {
    if (draft) sessionStorage.setItem(key, savePractice(draft));
    else sessionStorage.removeItem(key);
    return true;
  } catch {
    // Never resume a stale pick if browser storage ran out of space.
    try { sessionStorage.removeItem(key); } catch { /* Storage is disabled. */ }
    return false;
  }
}

const toTop = () => window.scrollTo({ top: 0, behavior: 'instant' });

export function usePracticeStorage(leagueId: string | undefined, viewerId: string, signedOut: boolean, open: boolean) {
  const storageKey = leagueId ? 'howieszn.practice.' + leagueId + '.' + viewerId : '';
  const lastKey = useRef('');
  useEffect(() => {
    if (storageKey) lastKey.current = storageKey;
    if (signedOut && lastKey.current) save(lastKey.current, null);
  }, [storageKey, signedOut]);
  const resume = useMemo(() => !open && !!storageKey && !!stored(storageKey), [open, storageKey]);
  return { storageKey, resume };
}

interface PracticeProps {
  league?: LeagueState;
  storageKey: string;
  leagueOrder: PracticeOrder | null;
  proposal: ProposedPractice | null;
  onBack: () => void;
  timedLeague: boolean;
  onDraft: () => void;
  renderRoom: (props: {
    state: LeagueState; viewerId: string;
    send: (command: Command, revision?: number) => Promise<void>;
    notify: (message: string) => void;
    practiceAction: ReactNode;
  }) => ReactNode;
}

// Only draft settings and the public player pool reach the simulator. League queues, rosters, picks and
// the shared command transport stay outside this component.
export function Practice({ league, storageKey, proposal, leagueOrder, onBack, timedLeague, onDraft, renderRoom }: PracticeProps) {
  const field = league?.draftField ?? league?.nfl;
  const spots = proposal?.order.benchSpots ?? leagueOrder?.benchSpots ?? benchSpots(league?.rules ?? {});
  const [draft, setDraft] = useState(() => proposal ? null : restorePractice(stored(storageKey) ?? ''));
  const [replacement, setReplacement] = useState<PracticeLayout | null>(null);
  const current = useRef(draft);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [storageFailed, setStorageFailed] = useState(false);
  const [confirm, setConfirm] = useState<'finish' | 'restart' | null>(null);

  useEffect(() => {
    const title = document.title;
    document.title = 'Practice draft · Howieszn';
    if (!proposal && !current.current && stored(storageKey)) {
      save(storageKey, null);
      setError('Couldn’t restore the previous practice. You can start a new one.');
    }
    return () => { document.title = title; };
  }, [storageKey, proposal]);

  function update(next: PracticeDraft | null) {
    const moved = next?.state.draft.picks.length !== current.current?.state.draft.picks.length;
    current.current = next;
    setDraft(next);
    setStorageFailed(!save(storageKey, next));
    setError('');
    setNotice('');
    if (moved) toTop();
  }
  function start(layout: PracticeLayout) {
    try {
      const seed = crypto.getRandomValues(new Uint32Array(1))[0];
      update(startPractice({ ...layout, seed }, field && league ? { ...field, players: league.players } : undefined));
    } catch {
      setError('Couldn’t start practice. Check your seats and try again.');
    }
  }
  function requestStart(layout: PracticeLayout) {
    if (stored(storageKey)) setReplacement(layout);
    else start(layout);
  }
  async function send(command: Command, revision?: number) {
    const active = current.current;
    if (!active || active !== draft) throw new Error('Review the current practice turn.');
    try {
      update(playPractice(active, command, revision ?? active.state.revision));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Couldn’t update this practice draft.');
      throw reason;
    }
  }
  async function autopick(finish = false) {
    if (!draft) return;
    try {
      await send({ type: finish ? 'fixture.draftRemaining' : 'draft.autopick' });
      if (!finish) {
        const pick = current.current?.state.draft.picks[draft.state.draft.picks.length];
        const player = draft.state.players.find(item => item.id === pick?.playerId);
        const queued = pick && player && draft.state.draft.queues[draftQueueKey(draft.state, pick.teamId)]?.includes(player.id);
        setNotice(player ? player.name + (queued ? ' selected from your queue.' : ' selected by rank.') : 'No eligible player remained. The team passed.');
      }
    } catch { /* send displays the reason */ }
  }
  const warning = timedLeague && <aside className="practice-live" role="status">
    Your league’s draft clock is running. <button className="link-button" onClick={onDraft}>Return to draft</button>
  </aside>;
  const alert = error && <div className="inline-error" role="alert">{error}</div>;
  const backLabel = proposal ? 'Back to setup' : 'Back to league';
  if (!draft) return <main>
    {warning}{alert}
    <PracticeSetup nfl={field} benchSpots={spots} leaguePooled={league?.rules.draftDestination === 'pool'}
      onStart={requestStart} onBack={onBack} backLabel={backLabel} proposal={proposal} leagueOrder={leagueOrder} />
    {replacement && <Modal title="Replace your practice draft?" onClose={() => setReplacement(null)}>
      <div className="modal-body">This tab already has a practice draft. Starting a new one clears its picks and queues. Your league stays unchanged.</div>
      <div className="modal-actions">
        <Button onClick={() => setReplacement(null)}>Cancel</Button>
        <Button variant="danger" onClick={() => { setReplacement(null); start(replacement); }}>Replace practice</Button>
      </div>
    </Modal>}
  </main>;

  const { config, state, viewerId } = draft;
  const complete = state.draft.status === 'complete';
  const pooled = state.rules.draftDestination === 'pool';
  const actions = <div className="practice-controls">
    <Button disabled={!canUndoPractice(draft)} onClick={() => {
      update(undoPractice(draft));
      setNotice('Restored the previous turn and queues.');
    }}><Undo2 size={15} aria-hidden="true" />{complete && draft.inputs.some(input => input.type === 'fixture.draftRemaining') ? 'Undo finish' : 'Undo pick'}</Button>
    {!complete && <>
      <Button onClick={() => void autopick()}>Autopick</Button>
      <Button onClick={() => setConfirm('finish')}>Finish draft</Button>
    </>}
  </div>;
  return <div className="practice-shell">
    <header className="practice-bar">
      <Button variant="quiet" onClick={onBack}><ArrowLeft size={17} aria-hidden="true" /> {backLabel}</Button>
      <span><b>Practice</b> This tab only</span>
      {complete ? actions : <Button variant="quiet" onClick={() => setConfirm('restart')}><RotateCcw size={15} aria-hidden="true" /> Start over</Button>}
    </header>
    {warning}
    {field && state.nfl && field.asOf !== state.nfl.asOf && <aside className="practice-live">
      The league pool has changed. This practice keeps the players and rankings you started with.
    </aside>}
    {spots !== benchSpots(state.rules) && <aside className="practice-live">
      The league’s bench size changed. Start a new practice to use the new size.
    </aside>}
    {storageFailed && <div className="practice-live" role="alert">Tab storage is unavailable. Leaving this page will clear practice.</div>}
    {alert}
    <main className="app-main app-main-draft">
      {complete && <PracticeRecap state={state} viewerId={viewerId} send={send}
        onReplay={() => start(config)} onNew={proposal ? onBack : () => update(null)} />}
      <div className="practice-result" role="status">{notice || (!complete && 'Autopick follows your queue, then eligible rank.')}</div>
      <div key={config.seed + '-' + state.draft.picks.length}>
        {renderRoom({ state, viewerId, send, notify: setNotice, practiceAction: complete ? null : actions })}
      </div>
    </main>
    {confirm && <Modal title={confirm === 'finish' ? 'Finish this practice draft?' : 'Start over?'} onClose={() => setConfirm(null)}>
      <div className="modal-body">
        {confirm === 'restart'
          ? 'This clears the practice picks and queues in this tab. Your league stays unchanged.'
          : pooled
            ? 'Autopick will use your queue, then rank. You can rearrange your teams or undo from the recap.'
            : 'Autopick will fill your remaining slots from each team’s queue, then by eligible rank. You can undo this step from the recap.'}
      </div>
      <div className="modal-actions">
        <Button onClick={() => setConfirm(null)}>Cancel</Button>
        <Button variant={confirm === 'finish' ? 'primary' : 'danger'} onClick={() => {
          setConfirm(null);
          if (confirm === 'finish') void autopick(true);
          else update(null);
        }}>{confirm === 'finish' ? 'Finish practice' : 'Clear practice'}</Button>
      </div>
    </Modal>}
  </div>;
}
