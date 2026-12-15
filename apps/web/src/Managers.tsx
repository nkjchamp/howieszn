import { leagueQuery } from './leagueUrl';
import { useEffect, useId, useRef, useState } from 'react';
import type { LeagueState, Manager } from '@howieszn/domain';
import { Button, Modal } from './controls';
import { describeOrder } from './draftOrderModel';
import './managers.css';

interface Access {
  managerId: string;
  inviteExpiresAt: number | null;
  sessionExpiresAt: number | null;
  claimed?: boolean;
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

function ShareLink({ name, invite, dismiss }: { name: string; invite: Invite; dismiss: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState('');
  const url = new URL('/api/join' + leagueQuery + '#' + invite.token, window.location.origin).href;
  const label = invite.managerId ? 'Private link for ' + name : 'Group link';
  async function share() {
    const text = invite.managerId ? 'Your private league invitation, ' + name : 'Join ' + name + ' on Howieszn';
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
    <div>
      <strong>{label}</strong>
      <p>{invite.managerId ? 'Copy it now. Once hidden, this link can’t be shown again.' : 'Send this same link to your group chat.'}</p>
    </div>
    <div className="managers-copy">
      <input ref={field} aria-label={label} autoComplete="off" spellCheck={false}
        readOnly value={url} onFocus={event => event.currentTarget.select()} />
      <button type="button" className="button primary" onClick={copy} autoFocus>Copy link</button>
      {typeof navigator.share === 'function' && <button type="button" className="button" onClick={share}>Share</button>}
      <button type="button" className="button quiet" onClick={dismiss}>Hide link</button>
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
      : 'This signs ' + change.manager.name + ' out and cancels any unused private link. Their teams, picks and lineups stay in the league.'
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

function GroupLink({ group, busy, link, dismiss, change, confirm }: {
  group: Group; busy: boolean; link: Invite | null; dismiss: () => void;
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
    {full ? <p>Everyone has joined. Signing out won’t reopen a spot.</p> : <>
      <p>{openCount ?
        'Anyone with this link can claim an open spot and choose their own name. Reserve specific spots with private links below.' :
        'Private invitations hold all remaining spots. A spot reopens if its link expires or you revoke it.'}</p>
      {(expiresAt || openCount > 0) && <p className="managers-expiry">{expiresAt
        ? 'Group link expires ' + expiry.format(expiresAt) + ' or when the draft starts.'
        : 'The link lasts 7 days or until the draft starts.'}</p>}
      {visible && <ShareLink key={link.expiresAt} name={group.name} invite={link} dismiss={dismiss} />}
      {(expiresAt || openCount > 0) && <div className="managers-group-actions">
        {openCount > 0 && !visible &&
          <Button variant="primary" disabled={busy} onClick={() => change({ action: expiresAt ? 'group/show' : 'group' })}>
            {expiresAt ? 'Show group link' : 'Create group link'}
          </Button>}
        {expiresAt && <>
          {openCount > 0 && <Button variant="quiet" disabled={busy} onClick={() => confirm({ action: 'group' })}>Replace group link</Button>}
          <Button variant="quiet" disabled={busy} onClick={() => confirm({ action: 'group/revoke' })}>Close group link</Button>
        </>}
      </div>}
    </>}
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
  const group = signupManagers && !status?.group?.closed ? status?.group : undefined;
  const assignments = signupManagers && describeOrder({ teams: state.teams, managers: signupManagers, order: state.draft.order }).groups;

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
        {state.fixture ? 'Manager access' : 'Invite managers'}
        <span aria-hidden="true">{state.managers.length} managers</span>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <path d="m4 7 5 5 5-5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </h2>
    <div hidden={!open} id={panel} className="managers-body">
      {group && <GroupLink group={group} busy={busy} link={link} dismiss={() => setLink(null)}
        change={change} confirm={setConfirming} />}
      {error && <div role="alert" className="inline-error">{error}</div>}
      <div role="status" className="managers-notice">{changing || (loading && !status) ? 'Updating access…' : notice}</div>
      <div className="managers-intro">
        <div>
          <p><strong>Private links</strong> · One use · 24 hours</p>
          <p>{state.fixture ? 'Joining replaces that manager’s active session. To test, use a different browser or a private tab.' :
            group ? 'Reserve a spot for one friend or help a manager sign back in. Creating a link cancels their previous link.' :
            'Send each link privately. Joining on a new device signs out the previous one.'}</p>
        </div>
        <button type="button" className="button" disabled={busy}
          onClick={() => { setError(''); setNotice(''); setRefresh(value => value + 1); }}>Refresh status</button>
      </div>
      <ul>
        {state.managers.map(manager => {
          const teams = state.teams.filter(team => team.managerId === manager.id);
          const seats = assignments?.find(row => row.manager.id === manager.id)?.seats;
          const item = access?.find(value => value.managerId === manager.id);
          const expectedClaimed = state.nfl ? !!item?.claimed : undefined;
          const invite = item?.inviteExpiresAt && item.inviteExpiresAt > Date.now() ? item.inviteExpiresAt : null;
          const session = item?.sessionExpiresAt && item.sessionExpiresAt > Date.now() ? item.sessionExpiresAt : null;
          const action = invite ? 'Replace link' : 'Create link';
          return <li key={manager.id}>
            <div className="managers-assignment">
              <span className="avatar" aria-hidden="true">{Array.from(manager.name)[0]}</span>
              <div>
                <h3>{manager.name} <span>· {teams.length} {teams.length === 1 ? 'team' : 'teams'}</span></h3>
                {seats ? <p>Draft {seats.length === 1 ? 'seat' : 'seats'} {seats.map(seat => seat.number).join(', ')}</p>
                  : <p>{teams.map(team => team.name.replace(`${manager.name} · `, '')).join(' · ')}</p>}
              </div>
            </div>
            <div className="managers-status">
              {manager.commissioner ? <strong>Commissioner · You</strong> : !access ? busy ? 'Checking…' : 'Status unavailable' : <>
                {item?.claimed && <strong>Joined · {session ? 'Signed in' : 'Signed out'}</strong>}
                {!item?.claimed && group && <strong>{invite ? 'Reserved' : 'Open spot'}</strong>}
                {session && <span>Session active until {expiry.format(session)}</span>}
                {invite && <span>Link expires {expiry.format(invite)}</span>}
                {!item?.claimed && !group && !session && !invite && 'No active access'}
              </>}
            </div>
            {!manager.commissioner && access && <div className="managers-actions">
              <button type="button" className="button" disabled={busy} aria-label={`${action} for ${manager.name}`}
                onClick={() => change({ action: 'invite', manager, expectedClaimed })}>{action}</button>
              {(session || invite) && <button type="button" className="button quiet" disabled={busy}
                aria-label={`Revoke access for ${manager.name}`} onClick={() => setConfirming({ action: 'revoke', manager, expectedClaimed })}>Revoke access</button>}
            </div>}
            {open && invite && link?.managerId === manager.id && link.expiresAt === invite &&
              <ShareLink key={link.expiresAt} name={manager.name} invite={link} dismiss={() => setLink(null)} />}
          </li>;
        })}
      </ul>
    </div>
    {confirming && <ConfirmChange change={confirming} cancel={() => setConfirming(null)} confirm={() => change(confirming)} />}
  </section>;
}
