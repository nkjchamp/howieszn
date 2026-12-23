import { leagueQuery } from './leagueUrl';
import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Clock3, Copy, Link2, RefreshCw, Share, UserPlus, UserRound } from 'lucide-react';
import { draftLayout, draftScheduleCutoff, type LeagueState, type Manager } from '@howieszn/domain';
import { localDraftTime } from './draftTimeModel';
import { Button, Modal } from './controls';
import './managers.css';

interface Access {
  managerId: string;
  inviteExpiresAt: number | null;
  sessionExpiresAt: number | null;
  claimed?: boolean;
  hasLogin?: boolean;
}
interface Group {
  name: string;
  managerCount: number;
  openCount: number;
  claimedCount: number;
  expiresAt: number | null;
  closed: boolean;
}
interface Status { access: Access[]; group?: Group }
interface Invite { token: string; expiresAt: number; managerId?: string }
type Change = { action: 'invite' | 'revoke'; manager: Manager; expectedClaimed?: boolean }
  | { action: 'group' | 'group/show' | 'group/revoke' };

const expiry = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function request<T>(change?: Change): Promise<T> {
  const path = change ? '/api/managers/' + change.action : '/api/managers';
  const response = await fetch(path + leagueQuery, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
    ...(change && {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify('manager' in change ? { managerId: change.manager.id, expectedClaimed: change.expectedClaimed } : {}),
    }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result?.error?.message || 'Manager access is unavailable.');
  return result;
}

function ShareLink({ name, invite, dismiss, draftAt, rehearsal, liveWeek }: {
  name: string; invite: Invite; dismiss: () => void; draftAt?: number | null; rehearsal?: boolean; liveWeek?: 16;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState('');
  const url = new URL('/api/join' + leagueQuery + '#' + invite.token, window.location.origin).href;
  const label = invite.managerId ? 'Private link for ' + name : 'Group link';
  async function share() {
    const invitation = invite.managerId ? 'Your private league invitation, ' + name : 'Join ' + name + ' on Howieszn';
    const text = [invitation, rehearsal && 'Multiplayer rehearsal with simulated playoff scores.',
      liveWeek && 'Live rehearsal with real Week 16 NFL scores.',
      draftAt && draftAt > Date.now() && 'Draft · ' + localDraftTime(draftAt)].filter(Boolean).join('\n');
    try { await navigator.share({ title: 'Howieszn', text, url }); }
    catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) setNotice('Use Copy link to share your invitation.');
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Link copied.');
    } catch {
      field.current?.focus();
      field.current?.select();
      setNotice('Copy the selected link manually.');
    }
  }
  return <div className="managers-link">
    <div className="managers-link-title">
      <strong>{label}</strong>
      <Button variant="quiet" onClick={dismiss}>Hide link</Button>
    </div>
    {invite.managerId && <p>Copy it now. Once hidden, this link can’t be shown again.</p>}
    <div className="managers-copy">
      <input ref={field} className="hz-input" aria-label={label} autoComplete="off" spellCheck={false}
        readOnly value={url} onFocus={event => event.currentTarget.select()} />
      <Button variant="primary" onClick={copy} autoFocus>
        {notice === 'Link copied.' ? <Check aria-hidden="true" size={16} /> : <Copy aria-hidden="true" size={16} />}
        Copy link
      </Button>
      {typeof navigator.share === 'function' && <Button onClick={share}><Share aria-hidden="true" size={16} />Share</Button>}
    </div>
    <span role="status">{notice}</span>
  </div>;
}

function ConfirmChange({ change, cancel, confirm }: { change: Change; cancel: () => void; confirm: () => void }) {
  const replacing = change.action === 'group';
  const title = 'manager' in change ? 'Revoke access for ' + change.manager.name + '?' :
    replacing ? 'Replace group link?' : 'Close group link?';
  const detail = 'manager' in change
    ? change.expectedClaimed === false
      ? 'The private link will stop working. Before the draft, anyone with an active group link can then take this spot.'
      : 'This signs ' + change.manager.name + ' out and removes their sign-in methods and unused private link. Their teams, picks and lineups stay in the league.'
    : 'The current link will stop working immediately. Managers who joined keep their spots.' +
      (replacing ? ' Share the new link with anyone who still needs to join.' : '');
  return <Modal title={title} onClose={cancel}>
    <div className="modal-body"><p>{detail}</p></div>
    <div className="modal-actions">
      <Button onClick={cancel}>Cancel</Button>
      <Button variant={replacing ? 'primary' : 'danger'} onClick={confirm}>
        {'manager' in change ? 'Confirm revoke' : replacing ? 'Replace link' : 'Close link'}
      </Button>
    </div>
  </Modal>;
}

function GroupLink({ group, busy, link, dismiss, change, confirm, draftAt, rehearsal, liveWeek }: {
  group: Group; busy: boolean; link: Invite | null; dismiss: () => void; draftAt?: number | null;
  rehearsal?: boolean; liveWeek?: 16;
  change: (action: Change) => void; confirm: (action: Change) => void;
}) {
  const { managerCount, claimedCount, openCount, expiresAt } = group;
  const reserved = managerCount - claimedCount - openCount;
  const full = claimedCount === managerCount;
  const visible = link && !link.managerId && link.expiresAt === expiresAt && openCount > 0;
  return <div className="managers-group">
    <div className="managers-capacity" role="status">
      <h3>{full ? 'League full' : openCount + (openCount === 1 ? ' open spot' : ' open spots')}</h3>
      <span>{claimedCount} of {managerCount} joined{reserved > 0 && ' · ' + reserved + ' reserved'}</span>
      <div aria-hidden="true">{Array.from({ length: managerCount }, (_, i) =>
        <span key={i} className={i < claimedCount ? 'joined' : i < claimedCount + reserved ? 'reserved' : ''} />)}</div>
    </div>
    <div className="managers-group-summary">
      <p>{full ? 'Everyone has joined. Signing out won’t reopen a spot.' : openCount ?
        'Share one link with the group. Anyone with it can enter their name and take an open spot.' :
        'Private links hold the remaining spots until they expire or you revoke them.'}</p>
      {!full && (expiresAt || openCount > 0) && <p className="managers-expiry">
        <Clock3 aria-hidden="true" size={14} />
        {liveWeek ? 'Join before the draft starts or Week 16 kicks off, whichever comes first.' : expiresAt ? (openCount ? 'Expires ' : 'Group link expires ') + expiry.format(expiresAt) + ' or at draft start.' : 'Valid for 7 days or until draft start.'}
      </p>}
    </div>
    {openCount > 0 && !visible && <Button variant="primary" className="managers-create"
      disabled={busy} onClick={() => change({ action: expiresAt ? 'group/show' : 'group' })}>
      <Link2 aria-hidden="true" size={18} />{expiresAt ? 'Show group link' : 'Create group link'}
    </Button>}
    {visible && <ShareLink key={link.expiresAt} name={group.name} invite={link} draftAt={draftAt} rehearsal={rehearsal} liveWeek={liveWeek} dismiss={dismiss} />}
    {!full && expiresAt && <div className="managers-group-actions">
      {openCount > 0 && <Button variant="quiet" disabled={busy} onClick={() => confirm({ action: 'group' })}>Replace group link</Button>}
      <Button variant="quiet" disabled={busy} onClick={() => confirm({ action: 'group/revoke' })}>Close group link</Button>
    </div>}
  </div>;
}

export function Managers({ state, autoOpen }: { state: LeagueState; autoOpen?: boolean }) {
  const panel = useId();
  const [open, setOpen] = useState(!!autoOpen);
  const heading = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!autoOpen) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start' });
  }, [autoOpen]);
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(false);
  const [changing, setChanging] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirming, setConfirming] = useState<Change | null>(null);
  const [link, setLink] = useState<Invite | null>(null);
  const panelGeneration = useRef(0);
  const busy = changing || loading;
  const access = status?.access;
  // Private invites also refresh the commissioner snapshot without changing the league revision.
  const signupManagers = state.nfl && state.phase === 'setup' ? state.managers : null;
  const draftAt = state.phase === 'setup' && state.rules.draftAt && state.rules.draftAt < (draftScheduleCutoff(state) ?? Infinity)
    ? state.rules.draftAt : null;
  const group = signupManagers && !status?.group?.closed ? status?.group : undefined;
  const assignments = signupManagers && draftLayout(state).order;

  useEffect(() => {
    if (!open || changing) return;
    let ignore = false;
    setLoading(true);
    request<Status>().then(updated => {
      if (ignore) return;
      if (!Array.isArray(updated.access)) throw new Error('Missing access status.');
      setStatus(updated);
      setLink(current => {
        if (!current) return null;
        if (current.managerId) return updated.access.some(item =>
          item.managerId === current.managerId && item.inviteExpiresAt === current.expiresAt) ? current : null;
        return updated.group?.openCount && updated.group.expiresAt === current.expiresAt ? current : null;
      });
    }).catch(() => {
      if (ignore) return;
      setStatus(null);
      setLink(null);
      setError('Couldn’t load manager access. Refresh status to try again.');
    }).finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, [open, changing, refresh, signupManagers]);

  useEffect(() => {
    if (!open || !access) return;
    const now = Date.now();
    const times = access.flatMap(item => [item.inviteExpiresAt ?? 0, item.sessionExpiresAt ?? 0]);
    times.push(group?.expiresAt ?? 0);
    const next = Math.min(...times.filter(at => at > now));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => {
      if (link && link.expiresAt <= Date.now()) {
        setLink(null);
        setNotice(link.managerId ? 'The private link expired.' : 'The group link expired.');
      }
      setRefresh(value => value + 1);
    }, Math.min(next - now + 100, 2_000_000_000));
    return () => window.clearTimeout(timer);
  }, [open, access, group, link]);

  async function change(command: Change) {
    setConfirming(null);
    setChanging(true);
    setError('');
    setNotice('');
    const generation = panelGeneration.current;
    const revoke = command.action === 'revoke' || command.action === 'group/revoke';
    const managerId = 'manager' in command ? command.manager.id : undefined;
    if (!revoke || link?.managerId === managerId) setLink(null);
    try {
      if (revoke) {
        const result = await request<{ ok: boolean }>(command);
        if (!result.ok) throw new Error('Missing confirmation.');
        setNotice('manager' in command ? 'Access revoked for ' + command.manager.name + '.' : 'Group link closed.');
      } else {
        const invite = await request<Invite>(command);
        if (!invite.token || !Number.isFinite(invite.expiresAt)) throw new Error('Missing invite.');
        // Closing the panel also hides links that were still being issued.
        if (generation === panelGeneration.current) setLink({ ...invite, managerId });
      }
    } catch (cause) {
      const detail = cause instanceof Error && cause.name === 'Error' ? cause.message : 'Couldn’t confirm the change.';
      setError(detail);
    } finally {
      setChanging(false);
      setRefresh(value => value + 1);
    }
  }

  function toggle() {
    setOpen(!open);
    setError('');
    setNotice('');
    if (open) {
      panelGeneration.current++;
      setLink(null);
      setStatus(null);
    }
  }

  return <section className="panel managers">
    <h2>
      <button className="managers-toggle" ref={heading} type="button" aria-expanded={open} aria-controls={panel} onClick={toggle}>
        <UserPlus aria-hidden="true" size={19} />
        {state.fixture ? 'Manager access' : 'Invite managers'}
        <span aria-hidden="true">{state.managers.length} managers</span>
        <ChevronDown aria-hidden="true" size={18} />
      </button>
    </h2>
    <div hidden={!open} id={panel} className="managers-body">
      {state.liveWeek && <p className="managers-rehearsal"><strong>Week 16 live rehearsal</strong> · Invite friends to draft in a separate league and follow real NFL scores for one week.</p>}
      {state.rehearsal && <p className="managers-rehearsal"><strong>Multiplayer rehearsal</strong> · These links invite friends to a separate league with simulated playoff scores.</p>}
      {group && <GroupLink group={group} busy={busy} link={link} draftAt={draftAt} dismiss={() => setLink(null)}
        rehearsal={state.rehearsal} liveWeek={state.liveWeek} change={change} confirm={setConfirming} />}
      {error && <div role="alert" className="inline-error">{error}</div>}
      <div role="status" className="managers-notice">{changing || (loading && !status) ? 'Updating access…' : notice}</div>
      <div className="managers-intro">
        <div>
          <h3>Private links</h3>
          <p>{state.fixture ? 'Joining replaces that manager’s active session. To test, use a different browser or a private tab.' :
            group?.openCount ? 'Reserve a spot or help a manager sign back in.' :
            'Send each link privately. Joining on a new device signs out the previous one.'}</p>
          <p>One use within 24 hours. Only the newest link works. Redeeming it resets that manager’s sign-in methods.</p>
        </div>
        <Button variant="quiet" className="managers-refresh" aria-label="Refresh status" title="Refresh status" disabled={busy}
          onClick={() => { setError(''); setNotice(''); setRefresh(value => value + 1); }}>
          <RefreshCw aria-hidden="true" size={16} /><span>Refresh status</span>
        </Button>
      </div>
      <ul>
        {state.managers.map(manager => {
          const teams = state.teams.filter(team => team.managerId === manager.id);
          const seats = assignments?.flatMap((id, i) => teams.some(team => team.id === id) ? [i + 1] : []);
          const item = access?.find(value => value.managerId === manager.id);
          const expectedClaimed = state.nfl ? !!item?.claimed : undefined;
          const invite = item?.inviteExpiresAt && item.inviteExpiresAt > Date.now() ? item.inviteExpiresAt : null;
          const session = item?.sessionExpiresAt && item.sessionExpiresAt > Date.now() ? item.sessionExpiresAt : null;
          const action = invite ? 'Replace link' : 'Create link';
          return <li key={manager.id}>
            <div className="managers-assignment">
              <span className="managers-avatar" aria-hidden="true">
                {!manager.commissioner && group && !item?.claimed ? <UserRound size={17} /> : Array.from(manager.name)[0]}
              </span>
              <div>
                <h4>{manager.name} <span>· {teams.length} {teams.length === 1 ? 'team' : 'teams'}</span></h4>
                {seats ? <p className="managers-seats">Draft {seats.length === 1 ? 'seat' : 'seats'} {seats.map((seat, i) =>
                  <b key={seat}>{i > 0 && <span className="sr-only">, </span>}{seat}</b>)}</p>
                  : <p>{teams.map(team => team.name.replace(`${manager.name} · `, '')).join(' · ')}</p>}
              </div>
            </div>
            <div className="managers-status">
              {manager.commissioner ? <strong>Commissioner · You</strong> : !access ? busy ? 'Checking…' : 'Status unavailable' : <>
                {item?.claimed && <strong>Joined · {session ? 'Signed in' : 'Signed out'}</strong>}
                {!item?.claimed && group && <strong className={invite ? 'reserved' : 'available'}>{invite ? 'Reserved' : 'Open spot'}</strong>}
                {session && <span>Session ends {expiry.format(session)}</span>}
                {invite && <span>Link expires {expiry.format(invite)}</span>}
                {!item?.claimed && !group && !session && !invite && 'No active access'}
              </>}
            </div>
            {!manager.commissioner && access && <div className="managers-actions">
              <Button disabled={busy} aria-label={`${action} for ${manager.name}`}
                onClick={() => change({ action: 'invite', manager, expectedClaimed })}>{action}</Button>
              {(session || invite || item?.hasLogin) && <Button variant="quiet" disabled={busy}
                aria-label={`Revoke access for ${manager.name}`} onClick={() => setConfirming({ action: 'revoke', manager, expectedClaimed })}>Revoke access</Button>}
            </div>}
            {open && invite && link?.managerId === manager.id && link.expiresAt === invite &&
              <ShareLink key={link.expiresAt} name={manager.name} invite={link} draftAt={draftAt} rehearsal={state.rehearsal} liveWeek={state.liveWeek} dismiss={() => setLink(null)} />}
          </li>;
        })}
      </ul>
    </div>
    {confirming && <ConfirmChange change={confirming} cancel={() => setConfirming(null)} confirm={() => change(confirming)} />}
  </section>;
}
