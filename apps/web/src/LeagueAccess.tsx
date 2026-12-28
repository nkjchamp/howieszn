import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Check, Copy, Eye, EyeOff, CalendarDays, GitFork, KeyRound, ShieldCheck, Trophy as Cup } from 'lucide-react';
import { Button } from './controls';
import { games, message, platform, useAction, type Directory, type Preview } from './leagueDirectory';
import { PhoneEntry } from './PhoneEntry';
import { Trophy } from './TrophyArt';
import './memberEntry.css';

export function Problem({ error, retry }: { error: string; retry?: () => void }) {
  return error ? <div role="alert" className="inline-error">{error}
    {retry && <Button onClick={retry}>Reload</Button>}
  </div> : null;
}

export function CopyValue({ value, label }: { value: string; label: 'link' | 'code' }) {
  const [copied, setCopied] = useState('');
  const [manual, setManual] = useState(false);
  return <div className="ld-copy">
    {label === 'code' ? <code>{value}</code>
      : <input readOnly aria-label={label} onFocus={e => e.target.select()} value={value} />}
    <Button onClick={async () => {
      try { await navigator.clipboard.writeText(value); setCopied(value); setManual(false); }
      catch { setManual(true); }
    }}>{copied === value ? <Check size={16} /> : <Copy size={16} />}<span role="status">{copied === value ? 'Copied' : 'Copy ' + label}</span></Button>
    {manual && <p className="small" role="status">Select and copy the {label} above.</p>}
  </div>;
}


// Each tab uses its own endpoint. Posting on the same object that listens here
// avoids reloading the current tab before a new guest can save their backup code.
export const sessionChannel = (() => {
  try {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      return new BroadcastChannel('howieszn-session');
    }
  } catch { /* Storage access may be restricted. */ }
  return undefined;
})();

function notifySession() {
  try { sessionChannel?.postMessage('changed'); } catch { /* Server viewer checks still apply. */ }
}

type Entry = 'login' | 'register' | 'recover' | 'invitation' | 'phone';

function signedIn() {
  notifySession();
  location.reload();
}

function Credentials({ register, disabled }: { register: boolean; disabled: boolean }) {
  const id = useId();
  const [visible, show] = useState(false);
  return <>
    <div className="me-field">
      <label htmlFor={id + '-user'}>Username</label>
      <input id={id + '-user'} name="username" className="hz-input" autoComplete="username" autoCapitalize="none"
        autoCorrect="off" spellCheck={false} disabled={disabled} required pattern="[a-zA-Z0-9_]{3,30}" minLength={3}
        maxLength={30} title="Use 3–30 letters, numbers or underscores." aria-describedby={register ? id + '-user-hint' : undefined} />
      {register && <p id={id + '-user-hint'} className="small">Use 3–30 letters (A–Z), numbers or underscores. Your username is your default display name.</p>}
    </div>
    <div className="me-field">
      <label htmlFor={id + '-pass'}>Password</label>
      <div className="me-password">
        <input id={id + '-pass'} name="password" className="hz-input" type={visible ? 'text' : 'password'}
          autoComplete={register ? 'new-password' : 'current-password'} autoCapitalize="none" autoCorrect="off"
          spellCheck={false} required minLength={12} maxLength={128} disabled={disabled}
          aria-describedby={register ? id + '-pass-hint' : undefined} />
        <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} disabled={disabled}
          onClick={() => show(!visible)}>{visible ? <EyeOff size={19} aria-hidden /> : <Eye size={19} aria-hidden />}</button>
      </div>
      {register && <p className="small" id={id + '-pass-hint'}>Use 12–128 characters. Save your login in a password manager.</p>}
    </div>
  </>;
}

function AccountForm({ register, onCancel, token, change, pushEnabled, phoneEnabled }: {
  phoneEnabled?: boolean;
  register: boolean; onCancel?: () => void; token?: string; change?: (entry: Entry) => void; pushEnabled?: boolean;
}) {
  const { busy, disabled, error, run, uncertain } = useAction();
  const title = register ? 'Create account' : 'Sign in';
  const problem = <Problem error={error} retry={uncertain ? () => location.reload() : undefined} />;
  const submit = <Button type="submit" variant="primary" disabled={disabled}>
    {busy ? (register ? 'Creating account…' : 'Signing in…') : title} <ArrowRight size={17} aria-hidden />
  </Button>;
  return <form className="me-form" method="post" aria-busy={busy} onSubmit={event => {
    event.preventDefault();
    if (disabled) return;
    // Read the submitted values directly so browser autofill works. Never persist a password here.
    const fields = new FormData(event.currentTarget);
    void run(async () => {
      await platform<{ ok: true }>({
        action: register ? 'register' : 'login',
        username: String(fields.get('username')).trim(), password: String(fields.get('password')),
      });
      // Refresh the server viewer tag and keep any invitation fragment in this tab.
      signedIn();
    });
  }}>
    <div className={onCancel ? 'modal-body ld-stack' : 'ld-stack'}>
      {onCancel ? <p>Keep your leagues and sign in on any device. Your guest code will expire. Save a new backup code after creating your account.</p> : <div>
        <h2>{register ? 'Create your account' : 'Sign in'}</h2>
        {token && <p className="muted">You’ll return to your invitation before joining.</p>}
      </div>}
      <Credentials register={register} disabled={disabled} />
      {problem}
      {!onCancel && submit}
    </div>
    {onCancel ? <div className="modal-actions">
      <Button disabled={busy} onClick={uncertain ? () => location.reload() : onCancel}>Cancel</Button>
      {submit}
    </div> : change && <>
      <div className="me-switch">
        {register ? 'Already have an account?' : 'New to Howie SZN?'}
        <Button variant="quiet" disabled={disabled} onClick={() => change(register ? 'login' : 'register')}>
          {register ? 'Sign in' : 'Create account'}
        </Button>
      </div>
      {phoneEnabled && <Button className="me-back" disabled={disabled} onClick={() => change('phone')}>Use a phone number</Button>}
      {token && <Button className="me-back" disabled={disabled} onClick={() => change('invitation')}>Back to invitation</Button>}
      {!busy && <div className="me-help">
        <Button variant="quiet" disabled={disabled} onClick={() => change('recover')}><KeyRound size={16} aria-hidden />Use backup code</Button>
        <FootballSignIn invite={!!token} />
      </div>}
      {pushEnabled && !token && !busy && <div className="me-push">
        <a href="/push">Open or recover a Playoff Push league</a>
      </div>}
    </>}
  </form>;
}

// Show inside the existing guest account modal so registration retains the verified guest identity.
export function CreateLogin({ onCancel, phone }: { onCancel: () => void; phone?: boolean }) {
  const [password, setPassword] = useState(false);
  if (phone && !password) return <PhoneEntry mode="guest" done={signedIn} cancel={onCancel} password={() => setPassword(true)} />;
  return <AccountForm register onCancel={onCancel} />;
}

function FootballSignIn({ invite }: { invite: boolean }) {
  return invite ? <p><a href="/sign-in" target="_blank" rel="noreferrer">Football sign-in</a> opens a new tab. Return here and reload to continue.</p>
    : <a href="/sign-in">Football sign-in</a>;
}

function Welcome({ entry, token, change, directory }: {
  entry: Entry; token: string; change: (entry: Entry) => void; directory: Directory;
}) {
  return <section id="member-entry" className="panel me-welcome" tabIndex={-1}>
    <div className="me-hero">
      <svg viewBox="0 0 420 184" aria-hidden><Trophy /></svg>
      <h1>My leagues</h1>
      <p>Open the leagues linked to your account on any device.</p>
      <ul>
        <li><Cup aria-hidden size={18} />Playoffs</li>
        <li><GitFork aria-hidden size={18} />Bracket</li>
        <li><CalendarDays aria-hidden size={18} />Season Long</li>
      </ul>
    </div>
    {entry === 'phone' ? <PhoneEntry mode="home" invited={!!token} done={signedIn}
      password={() => change('login')} recovery={() => change('recover')} push={directory.pushEnabled}
      cancel={token ? () => change('invitation') : undefined} />
      : <AccountForm key={entry} register={entry === 'register'} token={token} change={change} pushEnabled={directory.pushEnabled}
        phoneEnabled={directory.phoneEnabled} />}
  </section>;
}

function Invitation({ token, directory, submit, disabled, change }: {
  token: string; directory: Directory; submit: (name: string) => void; disabled: boolean; change: (entry: Entry) => void;
}) {
  const [invite, setInvite] = useState<Preview>();
  const [failure, setFailure] = useState('');
  const [name, setName] = useState(directory.name ?? '');
  useEffect(() => {
    let active = true;
    platform<Preview>({ action: 'preview', token }).then(data => { if (active) setInvite(data); })
      .catch(e => { if (active) setFailure(message(e, 'Couldn’t open this invitation. Check your connection and reload.')); });
    return () => { active = false; };
  }, [token]);
  if (failure) return <Problem error={failure} retry={() => location.reload()} />;
  if (!invite) return <p role="status">Checking the invitation…</p>;
  return <>
    <div>
      {invite.social && <div className="eyebrow">{invite.groupName}</div>}
      <h1>{invite.name}</h1>
      <p className="muted">{games[invite.mode]} · {invite.year} · {invite.count} of {invite.capacity} joined</p>
    </div>
    {directory.role === 'signed-out' && <div className="me-before">
      <p>Sign in before joining to keep this league with your others.</p>
      <div>
        {directory.phoneEnabled ? <Button variant="primary" disabled={disabled} onClick={() => change('phone')}>Continue with phone</Button> : <>
          <Button variant="primary" disabled={disabled} onClick={() => change('login')}>Sign in</Button>
          <Button disabled={disabled} onClick={() => change('register')}>Create account</Button>
        </>}
      </div>
    </div>}
    {invite.joined ? <p>You’ve already joined this season.</p>
      : directory.role === 'commissioner' ? <p>You’re signed in as the commissioner. Open the link in a separate browser to join as a player.</p>
      : invite.count >= invite.capacity ? <p>This season is full. Check with your commissioner about an opening.</p>
      : <form className="ld-stack" onSubmit={event => { event.preventDefault(); submit(name.trim()); }}>
        {directory.role === 'signed-out' && <h2>Join as a guest</h2>}
        <label>Display name<input className="hz-input" maxLength={32} autoComplete="nickname" value={name} required
          onChange={e => setName(e.target.value)} placeholder="Your name" disabled={disabled} /></label>
        <p className="small">Join this season only. Other members can see your name. The draft uses fictional examples.</p>
        {invite.social && <p className="small">Joining the friend group is optional. If you already joined {invite.groupName}, your results against other friends and any bracket title will appear in group records.</p>}
        <Button type="submit" variant="primary" disabled={disabled || !name.trim()}>Join season <ArrowRight size={17} /></Button>
      </form>}
  </>;
}

export function LeagueAccess({ directory, token, finish }: {
  directory: Directory; token: string; finish: (seasonId?: string) => void;
}) {
  const [entry, setEntry] = useState<Entry>(() => token ? 'invitation'
    : new URLSearchParams(location.search).has('recover') ? 'recover' : directory.phoneEnabled ? 'phone' : 'login');
  const moving = useRef(false);
  function change(next: Entry) {
    moving.current = true;
    setEntry(next);
  }
  useEffect(() => {
    if (!moving.current) return;
    moving.current = false;
    document.getElementById('member-entry')?.focus();
  }, [entry]);
  const [code, setCode] = useState('');
  const [saved, setSaved] = useState<{ code: string; seasonId?: string }>();
  const { busy, disabled, error, run, uncertain } = useAction();
  const signedOut = directory.role === 'signed-out';
  function join(name: string) {
    void run(async () => {
      const result = await platform<{ seasonId: string; code?: string }>({ action: 'join', token, name });
      history.replaceState(null, '', location.pathname);
      if (result.code) {
        setSaved({ code: result.code, seasonId: result.seasonId });
        notifySession();
      } else finish(result.seasonId);
    });
  }
  function restore() {
    void run(async () => {
      const result = await platform<{ code: string }>({ action: 'recover', code: code.trim() });
      setCode('');
      setSaved({ code: result.code });
      notifySession();
    });
  }
  if (signedOut && (entry === 'login' || entry === 'register' || entry === 'phone')) {
    return <Welcome entry={entry} token={token} change={change} directory={directory} />;
  }
  return <section id="member-entry" className="panel ld-entry" tabIndex={-1}>
    <div className="ld-art" aria-hidden><svg viewBox="0 0 420 184"><Trophy /></svg></div>
    <div className="ld-stack">
      {saved ? <>
        <div className="eyebrow"><ShieldCheck size={17} /> {saved.seasonId ? 'Season joined' : 'Access restored'}</div>
        <h1>Save your backup code</h1>
        <p>Keep this one-time code in a password manager. You’ll need it to sign back in. {saved.seasonId ? 'You won’t see it again.' : 'It replaces the code you just used.'}</p>
        <CopyValue value={saved.code} label="code" />
        <Button variant="primary" onClick={() => saved.seasonId ? finish(saved.seasonId) : location.reload()}>I’ve saved it <ArrowRight size={17} /></Button>
      </> : <>
        {signedOut && entry === 'recover' ? <>
          <h1>Restore access</h1>
          <form className="ld-stack" onSubmit={event => { event.preventDefault(); restore(); }}>
            <label>Backup code<input required type="password" autoComplete="off" value={code} disabled={disabled}
              placeholder="Enter your code" onChange={e => setCode(e.target.value)} /></label>
            <p className="small">Using a backup code signs out your other devices. Save the new code for next time.</p>
            <Button type="submit" variant="primary" disabled={!code.trim() || disabled}><KeyRound size={17} />Restore access</Button>
          </form>
        </> : <Invitation token={token} directory={directory} disabled={disabled} submit={join} change={change} />}
        <Problem error={error} retry={uncertain ? () => location.reload() : undefined} />
        {busy && <p role="status">Saving…</p>}
        {signedOut ? <div className="ld-return">
          <Button variant="quiet" disabled={disabled} onClick={() => change(entry !== 'recover' ? 'recover' : token ? 'invitation' : directory.phoneEnabled ? 'phone' : 'login')}>
            {entry !== 'recover' ? 'Returning guest? Use your backup code' : token ? 'Back to invitation' : 'Back to sign in'}
          </Button>
          <div><FootballSignIn invite={!!token} /></div>
        </div> : <Button disabled={busy} onClick={() => finish()}>Back to my leagues</Button>}
      </>}
    </div>
  </section>;
}
