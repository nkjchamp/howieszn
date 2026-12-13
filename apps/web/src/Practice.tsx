import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  canUndoPractice, playPractice, restorePractice, savePractice, startPractice, undoPractice,
  type Command, type LeagueState, type PracticeDraft,
} from '@howieszn/domain';
import { Button, Modal } from './controls';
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

const inPractice = () => window.location.pathname === '/practice';
const toTop = () => window.scrollTo({ top: 0, behavior: 'instant' });

export function usePracticeRoute(leagueId: string | undefined, viewerId: string, signedOut: boolean) {
  const [open, setOpen] = useState(inPractice);
  const storageKey = leagueId ? 'howieszn.practice.' + leagueId + '.' + viewerId : '';
  const lastKey = useRef('');
  useEffect(() => {
    if (storageKey) lastKey.current = storageKey;
    if (signedOut && lastKey.current) save(lastKey.current, null);
  }, [storageKey, signedOut]);
  useEffect(() => {
    function navigate() { setOpen(inPractice()); toTop(); }
    window.addEventListener('popstate', navigate);
    return () => window.removeEventListener('popstate', navigate);
  }, []);
  const resume = useMemo(() => !open && !!storageKey && !!stored(storageKey), [open, storageKey]);
  function enter() {
    window.history.pushState({ fromLeague: true }, '', '/practice');
    setOpen(true);
    toTop();
  }
  function leave() {
    if (window.history.state?.fromLeague) window.history.back();
    else {
      window.history.replaceState(null, '', '/');
      setOpen(false);
      toTop();
    }
  }
  return { open, storageKey, resume, enter, leave };
}

interface PracticeProps {
  storageKey: string;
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

// Practice has no league transport or league snapshot. The draft room receives
// a local command handler for the current simulation, even for a commissioner.
export function Practice({ storageKey, onBack, timedLeague, onDraft, renderRoom }: PracticeProps) {
  const [draft, setDraft] = useState(() => restorePractice(stored(storageKey) ?? ''));
  const current = useRef(draft);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [storageFailed, setStorageFailed] = useState(false);
  const [confirm, setConfirm] = useState<'finish' | 'restart' | null>(null);

  useEffect(() => {
    const title = document.title;
    document.title = 'Practice draft · Howieszn';
    if (!current.current && stored(storageKey)) {
      save(storageKey, null);
      setError('Couldn’t restore the previous practice. You can start a new one.');
    }
    return () => { document.title = title; };
  }, [storageKey]);

  function update(next: PracticeDraft | null) {
    const moved = next?.state.draft.picks.length !== current.current?.state.draft.picks.length;
    current.current = next;
    setDraft(next);
    setStorageFailed(!save(storageKey, next));
    setError('');
    setNotice('');
    if (moved) toTop();
  }
  function start(teams: 1 | 4, seat: number) {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    update(startPractice({ teams, seat, seed }));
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
        const queued = pick && player && draft.state.draft.queues[pick.teamId]?.includes(player.id);
        setNotice(player ? player.name + (queued ? ' selected from your queue.' : ' selected by rank.') : 'No eligible player remained. The team passed.');
      }
    } catch { /* send displays the reason */ }
  }
  const warning = timedLeague && <aside className="practice-live" role="status">
    Your league’s draft clock is running. <button className="link-button" onClick={onDraft}>Return to draft</button>
  </aside>;
  const alert = error && <div className="inline-error" role="alert">{error}</div>;
  if (!draft) return <main>{warning}{alert}<PracticeSetup onStart={start} onBack={onBack} /></main>;

  const { config, state, viewerId } = draft;
  const complete = state.draft.status === 'complete';
  const actions = <div className="practice-controls">
    <Button disabled={!canUndoPractice(draft)} onClick={() => {
      update(undoPractice(draft));
      setNotice('Restored the previous turn and queues.');
    }}>{complete && draft.inputs.at(-1)?.type === 'fixture.draftRemaining' ? 'Undo finish' : 'Undo pick'}</Button>
    {!complete && <>
      <Button onClick={() => void autopick()}>Autopick</Button>
      <Button onClick={() => setConfirm('finish')}>Finish draft</Button>
    </>}
  </div>;
  return <div className="practice-shell">
    <header className="practice-bar">
      <Button variant="quiet" onClick={onBack}><span aria-hidden="true">←</span> Back to league</Button>
      <span>Practice <b>·</b> This tab only</span>
      {complete ? actions : <Button variant="quiet" onClick={() => setConfirm('restart')}>Start over</Button>}
    </header>
    {warning}
    {storageFailed && <div className="practice-live" role="alert">Tab storage is unavailable. Leaving this page will clear practice.</div>}
    {alert}
    <main className="app-main app-main-draft">
      {complete && <PracticeRecap state={state} viewerId={viewerId}
        onReplay={() => start(config.teams, config.seat)} onNew={() => update(null)} />}
      <div className="practice-result" role="status">{notice || (!complete && 'Autopick follows your queue, then eligible rank.')}</div>
      <div key={config.seed + '-' + state.draft.picks.length}>
        {renderRoom({ state, viewerId, send, notify: setNotice, practiceAction: complete ? null : actions })}
      </div>
    </main>
    {confirm && <Modal title={confirm === 'finish' ? 'Finish this practice draft?' : 'Start over?'} onClose={() => setConfirm(null)}>
      <div className="modal-body">
        {confirm === 'finish' ? 'Autopick will fill your remaining slots from each team’s queue, then by eligible rank. You can undo this step from the recap.'
          : 'This clears the practice picks and queues in this tab. Your league stays unchanged.'}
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
