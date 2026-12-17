import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { draftCutoff, type Command, type LeagueState } from '@howieszn/domain';
import { Button, Modal } from './controls';
import { pickRows } from './draftLog';

type Props = {
  state: LeagueState; writable: boolean; pending: boolean; serverOffsetMs: number;
  send: (command: Command, revision: number) => Promise<void>;
  notify: (message: string) => void;
};

export function UndoPick({ state, writable, pending, serverOffsetMs, send, notify }: Props) {
  const [review, setReview] = useState<{ row: ReturnType<typeof pickRows>[number]; revision: number }>();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const latest = pickRows(state).at(-1);
  if (!latest && !review) return null;
  const cutoff = draftCutoff(state);
  const closed = cutoff !== null && Date.now() + serverOffsetMs >= cutoff;
  const stale = review && (review.revision !== state.revision || closed);
  async function undo() {
    if (!writable || !review || stale || !reason.trim()) return;
    const { pick, label } = review.row;
    setError('');
    try {
      await send({ type: 'draft.undo', expectedPickIndex: pick.index, expectedPlayerId: pick.playerId, reason: reason.trim() }, review.revision);
      setReview(undefined);
      notify('Pick ' + label + ' reopened. Resume when everyone is ready.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Couldn’t undo this pick.');
    }
  }
  return <>
    {latest && <div className="dr-undo">
      <div><small>Last pick · {latest.label}</small><strong>{latest.name}</strong><span>{latest.destination}</span></div>
      <Button disabled={!writable || closed} onClick={() => {
        setReview({ row: latest, revision: state.revision }); setReason(''); setError('');
      }}><Undo2 size={16} aria-hidden />Undo last pick</Button>
    </div>}
    {review && <Modal title={'Undo pick ' + review.row.label + '?'} onClose={() => setReview(undefined)}>
      <div className="modal-body dr-undo-review">
        <div className="destination-card"><span>{review.row.destination} · {review.row.source}</span><b>{review.row.name}</b></div>
        <p>{review.row.pick.playerId !== null && 'This player returns to the draft and to unchanged queues. '}
          The draft stays paused. {review.row.manager} picks again{state.draft.clock && ' with a full clock'} when you resume.</p>
        <label className="field-label" htmlFor="undo-reason">Reason visible to the league</label>
        <textarea id="undo-reason" value={reason} maxLength={160} placeholder="What happened?" onChange={event => setReason(event.target.value)} />
        {stale && <p role="alert" className="field-warning">The league changed. Close this window and review the latest pick.</p>}
        {error && <p role="alert" className="inline-error">{error}</p>}
      </div>
      <div className="modal-actions">
        <Button disabled={pending} onClick={() => setReview(undefined)}>Cancel</Button>
        <Button variant="danger" disabled={!writable || stale || !reason.trim()} onClick={() => void undo()}>{pending ? 'Undoing…' : 'Confirm undo'}</Button>
      </div>
    </Modal>}
  </>;
}
