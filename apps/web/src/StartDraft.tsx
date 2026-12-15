import { useEffect, useState } from 'react';
import type { LeagueState } from '@howieszn/domain';
import { Button, Modal } from './controls';

type Access = { managerId: string; sessionExpiresAt: number | null };

export function StartDraft({ state, disabled, start, invite }: {
  state: LeagueState; disabled: boolean; start: () => Promise<void>; invite: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState<string[] | null>();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    setMissing(undefined);
    void (async () => {
      try {
        const response = await fetch('/api/managers?league=' + encodeURIComponent(state.id), { signal: controller.signal });
        if (!response.ok) throw new Error();
        const { access }: { access: Access[] } = await response.json();
        const joined = new Set(access.filter(item => item.sessionExpiresAt && item.sessionExpiresAt > Date.now()).map(item => item.managerId));
        setMissing(state.managers.filter(m => !m.commissioner && !joined.has(m.id)).map(m => m.name));
      } catch { setMissing(null); }
      finally { clearTimeout(timeout); }
    })();
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [open, state.id, state.managers]);
  const field = state.nfl!;
  const firstTeam = state.teams.find(team => team.id === state.draft.order[0]);
  return <>
    <Button variant="primary" onClick={() => setOpen(true)} disabled={disabled}>Start draft</Button>
    {open && <Modal title="Ready to draft?" onClose={() => setOpen(false)}>
      <div className="modal-body">
        <p><strong>{firstTeam?.name}</strong> picks first. {state.draft.clock
          ? 'After ' + state.draft.clock.seconds + ' seconds, an automatic pick uses that team’s queue, then draft rank.'
          : 'There’s no timer. Each manager needs to make their own picks.'}</p>
        <p>Starting locks the rules, seats and {state.players.length} draft options. {field.projected &&
          'The field is still projected. Players whose NFL teams miss the playoffs will score zero.'}</p>
        <p>At the first playoff kickoff{state.roundFirstKickoffAt?.['1'] ? ' on ' + new Date(state.roundFirstKickoffAt['1']).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''}, any remaining picks use queues and draft rank, even if paused.</p>
        {missing === undefined ? <p role="status">Checking invitations…</p> :
          missing === null ? <p role="alert">Couldn’t check who has joined. Confirm with your friends before starting.</p> :
          missing.length ? <div className="callout">
            <strong>Still to join</strong><p>{missing.join(', ')}</p>
            <button className="link-button" onClick={() => { setOpen(false); invite(); }}>Invite managers</button>
          </div> : <p>All {state.managers.length} managers have joined. Check that everyone is in the draft room.</p>}
      </div>
      <div className="modal-actions">
        <Button onClick={() => setOpen(false)}>Cancel</Button>
        <Button variant="primary" disabled={disabled || missing === undefined}
          onClick={() => { setOpen(false); void start(); }}>{missing?.length ? 'Start anyway' : 'Start now'}</Button>
      </div>
    </Modal>}
  </>;
}
