import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button } from './controls';
import { platform, useAction } from './leagueDirectory';

type Props = {
  mode: 'home' | 'guest' | 'link';
  invited?: boolean;
  done: () => void;
  cancel?: () => void;
  password?: () => void;
  recovery?: () => void;
  push?: boolean;
};

export function PhoneEntry({ mode, invited, done, cancel, password, recovery, push }: Props) {
  const { busy, disabled, error, run, uncertain } = useAction();
  const [phone, setPhone] = useState('');
  const [challenge, setChallenge] = useState('');
  const [signup, setSignup] = useState('');
  const [seconds, setSeconds] = useState(0);
  const home = mode === 'home';
  const link = mode === 'link';
  const heading = signup ? 'What should we call you?' : challenge ? 'Check your texts'
    : link ? 'Add phone sign-in' : home ? 'Sign in or join' : 'Save your leagues';
  const next = signup ? 'Create account' : challenge ? link ? 'Verify and link' : 'Verify code' : 'Text me a code';

  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  async function send(value: string, current?: string) {
    const result = await platform<{ challenge: string }>({ action: 'phone-send', phone: value,
      ...(link && { password: current }) });
    setPhone(value);
    setChallenge(result.challenge);
    setSeconds(60);
  }

  return <form method="post" className="me-form" aria-busy={busy} onSubmit={event => {
    event.preventDefault();
    if (disabled) return;
    const fields = new FormData(event.currentTarget);
    void run(async () => {
      if (signup) {
        await platform({ action: 'phone-create', signup, name: String(fields.get('name')).trim() });
        done();
      } else if (challenge) {
        const result = await platform<{ signup?: string }>({ action: 'phone-check', challenge, code: String(fields.get('code')) });
        if (result.signup) setSignup(result.signup);
        else done();
      } else {
        await send(String(fields.get('phone')).trim(), String(fields.get('password') ?? ''));
      }
    });
  }}>
    <div className={home ? 'ld-stack' : 'modal-body ld-stack'}>
      {(home || challenge) && <div>
        <h2>{heading}</h2>
        {invited && !challenge && <p className="muted">You’ll return to your invitation before joining.</p>}
      </div>}
      {signup ? <div className="me-field" key="nickname">
        <label htmlFor="phone-name">Display name</label>
        <input className="hz-input" name="name" id="phone-name" autoComplete="nickname" autoFocus required
          maxLength={32} disabled={disabled} aria-describedby="name-help" />
        <p className="small" id="name-help">Your league sees this name. Your number stays private.</p>
      </div> : challenge ? <div className="me-field" key={challenge}>
        <label htmlFor="sms-code">Six-digit code</label>
        <input className="hz-input me-code" name="code" id="sms-code" inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" maxLength={6} autoFocus required disabled={disabled} aria-describedby="code-help" />
        <p className="small" id="code-help">Sent to ••• ••• {phone.replace(/\D/g, '').slice(-4)}. Expires in 10 minutes.</p>
      </div> : <>
        {mode === 'guest' && <p>Keep your leagues on every device. Your guest backup code will expire. Save a new one in My account.</p>}
        {link && <p>Keep your current password and add a second way to sign in.</p>}
        <div className="me-field">
          <label htmlFor="sms-number">U.S. mobile number</label>
          <input className="hz-input" type="tel" autoComplete="tel" name="phone" id="sms-number" required
            maxLength={24} defaultValue={phone} disabled={disabled} placeholder="(202) 555-0123" aria-describedby="sms-help" />
          <p className="small" id="sms-help">We’ll text you a sign-in code. Your number stays private. Message and data rates may apply.</p>
        </div>
        {link && <label>Current password<input className="hz-input" name="password" type="password" required
          autoComplete="current-password" disabled={disabled} maxLength={128} /></label>}
      </>}
      {error && <div role="alert" className="inline-error">{error}
        {uncertain && <Button onClick={() => location.reload()}>Reload</Button>}
      </div>}
      <Button type="submit" variant="primary" disabled={disabled}>
        {busy ? 'Please wait…' : next} <ArrowRight size={17} aria-hidden />
      </Button>
      {challenge && !signup && <div className="me-switch">
        <Button disabled={disabled} variant="quiet" onClick={() => void run(async () => {
          setChallenge(''); setSeconds(0);
        })}>{link ? 'Start over' : 'Change number'}</Button>
        {!link && <Button disabled={disabled || seconds > 0} variant="quiet" onClick={() => void run(() => send(phone))}>
          {seconds ? 'Resend in ' + seconds + 's' : 'Resend code'}
        </Button>}
      </div>}
      {signup && <>
        <p className="small">Already have an account? Sign in with your password and add your phone in My account to keep your leagues.</p>
        {error && <Button disabled={disabled} onClick={() => void run(async () => {
          setSignup(''); setChallenge(''); setSeconds(0);
        })}>Start over</Button>}
      </>}
      {password && <Button disabled={busy} variant="quiet" onClick={password}>Use a password</Button>}
      {cancel && <Button disabled={busy} onClick={cancel}>{home ? 'Back to invitation' : 'Cancel'}</Button>}
    </div>
    {home && !busy && <>
      <div className="me-help">
        <Button variant="quiet" onClick={recovery}>Use backup code</Button>
        <a href="/sign-in">Football sign-in</a>
      </div>
      {push && !invited && <div className="me-push">
        <a href="/push">Open or recover a Playoff Push league</a>
      </div>}
    </>}
  </form>;
}
