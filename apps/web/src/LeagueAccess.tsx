import { useEffect, useState } from 'react';
import { ArrowRight, Check, Copy, KeyRound, ShieldCheck } from 'lucide-react';
import { Button } from './controls';
import { games, message, platform, useAction, type Directory, type Preview } from './leagueDirectory';
import { Trophy } from './TrophyArt';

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

function Invitation({ token, directory, submit, disabled }: {
  token: string; directory: Directory; submit: (name: string) => void; disabled: boolean;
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
    {invite.joined ? <p>You’ve already joined this season.</p>
      : directory.role === 'commissioner' ? <p>You’re signed in as the commissioner. Open the link in a separate browser to join as a player.</p>
      : invite.count >= invite.capacity ? <p>This season is full. Check with your commissioner about an opening.</p>
      : <form className="ld-stack" onSubmit={event => { event.preventDefault(); submit(name.trim()); }}>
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
  const [recover, setRecover] = useState(!token);
  const [code, setCode] = useState('');
  const [saved, setSaved] = useState<{ code: string; seasonId?: string }>();
  const { busy, disabled, error, run, uncertain } = useAction();
  const signedOut = directory.role === 'signed-out';
  function join(name: string) {
    void run(async () => {
      const result = await platform<{ seasonId: string; code?: string }>({ action: 'join', token, name });
      history.replaceState(null, '', location.pathname);
      if (result.code) setSaved({ code: result.code, seasonId: result.seasonId });
      else finish(result.seasonId);
    });
  }
  function restore() {
    void run(async () => {
      const result = await platform<{ code: string }>({ action: 'recover', code: code.trim() });
      setCode('');
      setSaved({ code: result.code });
    });
  }
  return <section className="panel ld-entry">
    <div className="ld-art" aria-hidden><svg viewBox="0 0 420 184"><Trophy /></svg></div>
    <div className="ld-stack">
      {saved ? <>
        <div className="eyebrow"><ShieldCheck size={17} /> {saved.seasonId ? 'Season joined' : 'Access restored'}</div>
        <h1>Save your backup code</h1>
        <p>Keep this one-time code in a password manager. You’ll need it to sign back in. {saved.seasonId ? 'You won’t see it again.' : 'It replaces the code you just used.'}</p>
        <CopyValue value={saved.code} label="code" />
        <Button variant="primary" onClick={() => saved.seasonId ? finish(saved.seasonId) : location.reload()}>I’ve saved it <ArrowRight size={17} /></Button>
      </> : <>
        {signedOut && recover ? <>
          <h1>Return to your leagues</h1>
          <form className="ld-stack" onSubmit={event => { event.preventDefault(); restore(); }}>
            <label>Guest backup code<input required type="password" autoComplete="off" value={code} disabled={disabled}
              placeholder="Enter your code" onChange={e => setCode(e.target.value)} /></label>
            <p className="small">Signing in replaces this code. Save the new one for next time.</p>
            <Button type="submit" variant="primary" disabled={!code.trim() || disabled}><KeyRound size={17} />Restore access</Button>
          </form>
        </> : <Invitation token={token} directory={directory} disabled={disabled} submit={join} />}
        <Problem error={error} retry={uncertain ? () => location.reload() : undefined} />
        {busy && <p role="status">Saving…</p>}
        {signedOut ? <div className="ld-return">
          {token && <Button variant="quiet" disabled={disabled} onClick={() => setRecover(!recover)}>
            {recover ? 'Back to invitation' : 'Returning guest? Use your backup code'}
          </Button>}
          <p>Have a football account? <a href="/sign-in" target="_blank" rel="noreferrer">Sign in</a>{token && ' first, then reload this invitation to use that account'}.</p>
        </div> : <Button disabled={busy} onClick={() => finish()}>Back to my leagues</Button>}
      </>}
    </div>
  </section>;
}
