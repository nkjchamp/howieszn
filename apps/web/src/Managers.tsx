import { leagueQuery } from './leagueUrl';
import { useEffect, useId, useRef, useState } from 'react';
import type { LeagueState, Manager } from '@howieszn/domain';
import './managers.css';

interface Access {
  managerId: string;
  inviteExpiresAt: number | null;
  sessionExpiresAt: number | null;
}
interface Invite { token: string; expiresAt: number }

const expiry = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function request<T>(action?: 'invite' | 'revoke', managerId?: string): Promise<T> {
  const response = await fetch((action ? `/api/managers/${action}` : '/api/managers') + leagueQuery, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
    ...(action && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ managerId }) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result?.error?.message || 'Manager access is unavailable.');
  return result;
}

function PrivateLink({ name, invite, dismiss }: { name: string; invite: Invite; dismiss: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState('');
  const url = new URL('/api/join' + leagueQuery + '#' + invite.token, window.location.origin).href;
  async function share() {
    try { await navigator.share({ title: 'Howieszn', text: 'Your private league invitation, ' + name, url }); }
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
      <strong>Private link for {name}</strong>
      <p>Copy it now. Once hidden, this link can’t be shown again.</p>
    </div>
    <div className="managers-copy">
      <input ref={field} aria-label={`Private link for ${name}`} autoComplete="off" spellCheck={false}
        readOnly value={url} onFocus={event => event.currentTarget.select()} />
      <button type="button" className="button primary" onClick={copy} autoFocus>Copy link</button>
      {typeof navigator.share === 'function' && <button type="button" className="button" onClick={share}>Share</button>}
      <button type="button" className="button quiet" onClick={dismiss}>Hide link</button>
    </div>
    <span role="status">{notice}</span>
  </div>;
}

function ConfirmRevoke({ manager, cancel, confirm }: { manager: Manager; cancel: () => void; confirm: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} aria-labelledby={title} className="modal" onCancel={cancel}>
    <div className="modal-heading"><h2 id={title}>Revoke access for {manager.name}?</h2></div>
    <div className="modal-body">
      <p>This signs {manager.name} out and cancels any unused link. Their teams, picks and lineups stay in the league.</p>
    </div>
    <div className="modal-actions">
      <button type="button" className="button" onClick={cancel}>Cancel</button>
      <button type="button" className="button danger" onClick={confirm}>Confirm revoke</button>
    </div>
  </dialog>;
}

export function Managers({ state, autoOpen }: { state: LeagueState; autoOpen?: boolean }) {
  const panel = useId();
  const [open, setOpen] = useState(!!autoOpen);
  const heading = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!autoOpen) return;
    void refresh();
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start' });
  }, [autoOpen]);
  const [access, setAccess] = useState<Access[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirming, setConfirming] = useState<Manager | null>(null);
  const [link, setLink] = useState<(Invite & { managerId: string }) | null>(null);
  const [now, setNow] = useState(Date.now);
  const panelGeneration = useRef(0);

  useEffect(() => {
    if (!open || !access) return;
    const next = Math.min(...access.flatMap(item => [item.inviteExpiresAt ?? 0, item.sessionExpiresAt ?? 0]).filter(at => at > now));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => {
      setNow(Date.now());
      if (link && link.expiresAt <= Date.now()) {
        setLink(null);
        setNotice('The private link expired.');
      }
    }, Math.min(next - Date.now(), 2_000_000_000));
    return () => window.clearTimeout(timer);
  }, [open, access, now, link]);

  async function refresh() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { access: updated } = await request<{ access: Access[] }>();
      if (!Array.isArray(updated)) throw new Error('Missing access status.');
      setAccess(updated);
      setNow(Date.now());
      setLink(current => current && updated.some(item =>
        item.managerId === current.managerId && item.inviteExpiresAt === current.expiresAt) ? current : null);
    } catch {
      setAccess(null);
      setLink(null);
      setError('Couldn’t load manager access. Refresh status to try again.');
    } finally { setBusy(false); }
  }

  async function change(manager: Manager, action: 'invite' | 'revoke') {
    setConfirming(null);
    setBusy(true);
    setError('');
    setNotice('');
    const managerId = manager.id;
    if (link?.managerId === managerId || action === 'invite') setLink(null);
    const generation = panelGeneration.current;
    const previous = access?.find(item => item.managerId === managerId);
    const updated: Access = { managerId, inviteExpiresAt: null, sessionExpiresAt: null };
    try {
      if (action === 'invite') {
        const invite = await request<Invite>(action, managerId);
        if (!invite.token || !Number.isFinite(invite.expiresAt)) throw new Error('Missing invite.');
        updated.inviteExpiresAt = invite.expiresAt;
        updated.sessionExpiresAt = previous?.sessionExpiresAt ?? null;
        // Closing the panel also hides links that were still being issued.
        if (generation === panelGeneration.current) {
          setLink({ ...invite, managerId });
          setNotice(`Private link ready for ${manager.name}.`);
        } else setNotice(`Link created for ${manager.name}. Replace it to get a new link.`);
      } else {
        const result = await request<{ ok: boolean }>(action, managerId);
        if (!result.ok) throw new Error('Missing confirmation.');
        setNotice(`Access revoked for ${manager.name}.`);
      }
      setAccess([...(access ?? []).filter(item => item.managerId !== managerId), updated]);
      setNow(Date.now());
    } catch (cause) {
      setAccess(null);
      setLink(null);
      const detail = cause instanceof Error && cause.name === 'Error' ? cause.message : 'Couldn’t confirm the change.';
      setError(`${detail} Refresh status before trying again.`);
    } finally { setBusy(false); }
  }

  function toggle() {
    setOpen(!open);
    if (!open && !busy) void refresh();
    if (open) {
      panelGeneration.current++;
      setLink(null);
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
      <div className="managers-intro">
        <div>
          <p><strong>Share each link privately.</strong> It works once and expires in 24 hours. A new link cancels the previous one.</p>
          <p>{state.fixture ? 'Joining replaces that manager’s active session. To test, use a different browser or a private tab.' : 'Friends can join without a password. Open the link in the browser you’ll play in. Joining on a new device signs out the previous one.'}</p>
        </div>
        <button type="button" className="button" disabled={busy} onClick={refresh}>Refresh status</button>
      </div>
      {error && <div role="alert" className="inline-error">{error}</div>}
      <div role="status" className="managers-notice">{busy ? 'Updating access…' : notice}</div>
      <ul>
        {state.managers.map(manager => {
          const teams = state.teams.filter(team => team.managerId === manager.id);
          const item = access?.find(value => value.managerId === manager.id);
          const invite = item?.inviteExpiresAt && item.inviteExpiresAt > now ? item.inviteExpiresAt : null;
          const session = item?.sessionExpiresAt && item.sessionExpiresAt > now ? item.sessionExpiresAt : null;
          const action = invite ? 'Replace link' : 'Create link';
          return <li key={manager.id}>
            <div className="managers-assignment">
              <span className="avatar" aria-hidden="true">{manager.name[0]}</span>
              <div>
                <h3>{manager.name} <span>· {teams.length} {teams.length === 1 ? 'team' : 'teams'}</span></h3>
                <p>{teams.map(team => team.name.replace(`${manager.name} · `, '')).join(' · ')}</p>
              </div>
            </div>
            <div className="managers-status">
              {manager.commissioner ? <strong>Commissioner · You</strong> : !access ? busy ? 'Checking…' : 'Status unavailable' : <>
                {session && <span><strong>Session active</strong> until {expiry.format(session)}</span>}
                {invite && <span><strong>Link expires</strong> {expiry.format(invite)}</span>}
                {!session && !invite && 'No active access'}
              </>}
            </div>
            {!manager.commissioner && access && <div className="managers-actions">
              <button type="button" className="button" disabled={busy} aria-label={`${action} for ${manager.name}`}
                onClick={() => change(manager, 'invite')}>{action}</button>
              {(session || invite) && <button type="button" className="button quiet" disabled={busy}
                aria-label={`Revoke access for ${manager.name}`} onClick={() => setConfirming(manager)}>Revoke access</button>}
            </div>}
            {open && invite && link?.managerId === manager.id &&
              <PrivateLink name={manager.name} invite={link} dismiss={() => { setLink(null); setNotice(''); }} />}
          </li>;
        })}
      </ul>
    </div>
    {confirming && <ConfirmRevoke manager={confirming} cancel={() => setConfirming(null)} confirm={() => change(confirming, 'revoke')} />}
  </section>;
}
