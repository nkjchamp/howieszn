import { useEffect, useState } from 'react';
import { benchSpots, draftPickCount, draftRounds, type LeagueState } from '@howieszn/domain';
import { Button, Modal } from './controls';

type Access = { managerId: string; sessionExpiresAt: number | null; claimed?: boolean };
type Readiness = { waiting: string[]; signedOut: string[] };

export function StartDraft({ state, disabled, start, invite }: {
  state: LeagueState; disabled: boolean; start: () => Promise<void>; invite: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Readiness | null>();
  useEffect(() => {
    if (!open) return;
    let ignore = false;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    setStatus(undefined);
    void (async () => {
      try {
        const response = await fetch('/api/managers?league=' + encodeURIComponent(state.id), { signal: controller.signal });
        if (!response.ok) throw new Error();
        const { access }: { access: Access[] } = await response.json();
        const waiting: string[] = [], signedOut: string[] = [];
        for (const manager of state.managers) {
          if (manager.commissioner) continue;
          const item = access.find(row => row.managerId === manager.id);
          if (item?.sessionExpiresAt && item.sessionExpiresAt > Date.now()) continue;
          if (item?.claimed) signedOut.push(manager.name);
          else waiting.push(manager.name);
        }
        if (!ignore) setStatus({ waiting, signedOut });
      } catch { if (!ignore) setStatus(null); }
      finally { clearTimeout(timeout); }
    })();
    return () => { ignore = true; clearTimeout(timeout); controller.abort(); };
  }, [open, state.id, state.managers]);
  const missing = status && (status.waiting.length > 0 || status.signedOut.length > 0);
  const field = state.nfl!;
  const pooled = state.rules.draftDestination === 'pool';
  const firstTeam = state.teams.find(team => team.id === state.draft.order[0]);
  const first = pooled ? state.managers.find(manager => manager.id === firstTeam?.managerId) : firstTeam;
  return <>
    <Button variant="primary" onClick={() => setOpen(true)} disabled={disabled}>Start draft</Button>
    {open && <Modal title="Ready to draft?" onClose={() => setOpen(false)}>
      <div className="modal-body">
        <p><strong>{draftRounds(state.rules)} rounds · {draftPickCount(state)} picks</strong><br />
          Each team drafts six starters{benchSpots(state.rules) > 0 && ` and ${benchSpots(state.rules)} for the bench`}. Only starters score.</p>
        <p><strong>{first?.name}</strong> picks first. {state.draft.clock
          ? 'After ' + state.draft.clock.seconds + ' seconds, an automatic pick uses that ' + (pooled ? 'manager’s' : 'team’s') + ' queue, then draft rank.'
          : 'There’s no timer. Each manager needs to make their own picks.'}</p>
        {pooled && state.managers.length < 16 && <p>Each manager drafts one pool. We’ll suggest a lineup for every team. Managers can move players between teams until the first playoff kickoff.</p>}
        <p>Starting closes group signups and locks the rules, seats and {state.players.length} draft options. {field.projected &&
          'The field is still projected. Players whose NFL teams miss the playoffs will score zero.'}</p>
        <p>At the first playoff kickoff{state.roundFirstKickoffAt?.['1'] ? ' on ' + new Date(state.roundFirstKickoffAt['1']).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''}, any remaining picks use queues and draft rank, even if paused.</p>
        {status === undefined ? <p role="status">Checking invitations…</p> :
          status === null ? <p role="alert">Couldn’t check who has joined. Confirm with your friends before starting.</p> :
          missing ? <div className="callout">
            {status.waiting.length > 0 && <><strong>Still to join</strong><p>{status.waiting.join(', ')}</p></>}
            {status.signedOut.length > 0 && <><strong>Joined but signed out</strong><p>{status.signedOut.join(', ')}</p></>}
            <p>After the draft starts, send private links to anyone who still needs access.</p>
            <button className="link-button" onClick={() => { setOpen(false); invite(); }}>Invite managers</button>
          </div> : <p>All {state.managers.length} managers have joined. Check that everyone is in the draft room.</p>}
      </div>
      <div className="modal-actions">
        <Button onClick={() => setOpen(false)}>Cancel</Button>
        <Button variant="primary" disabled={disabled || status === undefined}
          onClick={() => { setOpen(false); void start(); }}>{missing || status === null ? 'Start anyway' : 'Start now'}</Button>
      </div>
    </Modal>}
  </>;
}
