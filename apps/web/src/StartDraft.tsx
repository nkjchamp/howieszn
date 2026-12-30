import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Play } from 'lucide-react';
import { draftStartIssue, everyoneReady } from '@howieszn/client';
import { benchSpots, draftClockLabel, draftLayout, draftPickCount, draftScheduleCutoff, type LeagueState } from '@howieszn/domain';
import { Button, Modal } from './controls';
import { useDraftNow } from './DraftTime';
import { localDraftTime } from './draftTimeModel';

export function ReadyStart({ state, commissioner, setupDirty, serverOffsetMs, disabled, start }: {
  state: LeagueState; commissioner: boolean; setupDirty: boolean; serverOffsetMs: number;
  disabled: boolean; start: () => void;
}) {
  const now = useDraftNow(null, serverOffsetMs, draftScheduleCutoff(state));
  const issue = draftStartIssue(state, setupDirty, now);
  const firstTeam = state.teams.find(t => t.id === state.draft.order[0]);
  const first = state.managers.find(m => m.id === firstTeam?.managerId);
  const clock = state.draft.clock;
  return <div className="dr-launch">
    <div role="status">
      <strong><CheckCircle2 size={18} aria-hidden />Everyone’s ready</strong>
      <p>{!commissioner ? 'Waiting for the commissioner to start the draft.' : issue ||
        <>{first?.name} picks first · {clock ? draftClockLabel(clock.seconds, true) + ' per pick' : 'No pick clock'}</>}</p>
      {state.nfl?.projected && !state.liveWeek && !state.rehearsal && !issue &&
        <p><b>Projected field.</b> Starting now locks the pool. Refresh playoff teams after Week 18 before drafting.</p>}
    </div>
    {commissioner && !issue && <Button variant="primary" disabled={disabled} onClick={start}>
      <Play size={16} fill="currentColor" aria-hidden />Start draft now
    </Button>}
  </div>;
}

type Access = { managerId: string; sessionExpiresAt: number | null; claimed?: boolean };
type Readiness = { waiting: string[]; signedOut: string[] };

export function StartDraft({ state, disabled, start, invite, draftReady, serverOffsetMs = 0 }: {
  state: LeagueState; disabled: boolean; start: (requireReady: boolean) => Promise<void>; invite: () => void; serverOffsetMs: number; draftReady?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Readiness | null>();
  const at = state.rules.draftAt;
  const cutoff = draftScheduleCutoff(state);
  const now = useDraftNow(open ? at ?? null : null, serverOffsetMs, cutoff);
  const closed = cutoff !== null && now >= cutoff;
  const early = at != null && at > now;
  const allReady = everyoneReady(state, draftReady);
  const previouslyReady = useRef(allReady);
  useEffect(() => {
    // Never replace a guarded start with an unguarded one under a pending tap.
    if (previouslyReady.current && !allReady) setOpen(false);
    previouslyReady.current = allReady;
  }, [allReady]);
  useEffect(() => {
    if (!open || closed || allReady) return;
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
  }, [open, closed, allReady, state.id, state.managers]);
  if (closed) return <p className="field-warning" role="status">The first {state.liveWeek ? 'Week 16' : 'playoff'} game has started. Drafting is closed.</p>;
  const missing = status && (status.waiting.length > 0 || status.signedOut.length > 0);
  const waiting = draftReady && state.managers.filter(manager => !draftReady.includes(manager.id));
  const unchecked = waiting?.filter(m => !status?.waiting.includes(m.name) && !status?.signedOut.includes(m.name));
  const field = state.nfl!;
  const reserves = benchSpots(state.rules);
  const pooled = state.rules.draftDestination === 'pool';
  const { rounds, style, managerRounds } = draftLayout(state);
  const firstTeam = state.teams.find(team => team.id === state.draft.order[0]);
  const first = pooled ? state.managers.find(manager => manager.id === firstTeam?.managerId) : firstTeam;
  return <>
    <Button variant={allReady ? 'secondary' : 'primary'} onClick={() => setOpen(true)} disabled={disabled}>
      {allReady ? 'Review draft' : 'Start draft'}
    </Button>
    {open && <Modal className="dr-start" title={state.rehearsal ? 'Ready to rehearse?' : 'Ready to draft?'} onClose={() => setOpen(false)}>
      <div className="modal-body">
        {early && !allReady && <p className="callout"><strong>Starting early?</strong> The draft is scheduled for {localDraftTime(at)}. Check that everyone is ready before starting now.</p>}
        {waiting && <div className="dr-start-check" role="status">
          <strong>{state.managers.length - waiting.length} of {state.managers.length} ready</strong>
          {!!unchecked?.length && <small>Waiting for {unchecked.map(manager => manager.name).join(', ')}</small>}
        </div>}
        <p><strong>{style === 'linear' ? 'Linear' : 'Snake'} · {rounds} rounds · {draftPickCount(state)} picks</strong><br />
          {managerRounds ? 'Each manager' : 'Each team'} picks once per round. {style === 'linear' ? 'The order stays the same.' : 'The order reverses each round.'}</p>
        <p>Each team gets six starters{reserves > 0 && ` and ${reserves} bench ${reserves === 1 ? 'spot' : 'spots'}`}. Only starters score.</p>
        <p><strong>{first?.name}</strong> picks first. {state.draft.clock
          ? 'After ' + draftClockLabel(state.draft.clock.seconds) + ', autopick uses the ' + (pooled ? 'manager’s' : 'team’s') + ' queue, then draft rank.'
          : 'There’s no timer. You can make an automatic pick for an absent manager.'}</p>
        {pooled && state.managers.length < 16 && <p>We’ll suggest a split for each manager’s pool. Managers can move players between teams until {state.liveWeek ? 'the first Week 16 kickoff' : state.rehearsal ? 'you start the Wild Card games' : 'the first playoff kickoff'}.</p>}
        <p>Starting closes group signups and locks the rules, seats, {state.liveWeek ? 'Week 16' : 'Wild Card'} matchups and {state.players.length} draft options. {field.projected && !state.rehearsal && !state.liveWeek &&
          'The field is still projected. Players whose NFL teams miss the playoffs will score zero.'}</p>
        {state.liveWeek && <p>All 14 clubs in the draft pool play in Week 16. Live stats decide eight matchups. Ties stand.</p>}
        {state.rehearsal ?
          <p>You can use autopick to finish a round or the entire draft. You start each round of simulated playoff games.</p> :
          <p>At the first {state.liveWeek ? 'Week 16' : 'playoff'} kickoff{cutoff ? ' on ' + localDraftTime(cutoff) : ''}, any remaining picks use queues and draft rank, even if paused.</p>}
        {allReady ? null : status === undefined ? <p role="status">Checking invitations…</p> :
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
        {allReady ? <Button key="ready" variant="primary" disabled={disabled}
          onClick={() => { setOpen(false); void start(true); }}>Start draft now</Button> :
          <Button key="manual" variant="primary" disabled={disabled || status === undefined}
            onClick={() => { setOpen(false); void start(false); }}>{early ? 'Start early' : missing || status === null || waiting?.length ? 'Start anyway' : 'Start now'}</Button>}
      </div>
    </Modal>}
  </>;
}
