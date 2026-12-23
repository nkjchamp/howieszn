import { useState } from 'react';
import { Check, Copy, Fingerprint, KeyRound, ShieldCheck } from 'lucide-react';
import { Button, Modal } from './controls';
import { request, type Methods, type useManagerAccount } from './managerAccess';
import './manager-account.css';

type Prompt = { flow: string; options: Omit<PublicKeyCredentialCreationOptions, 'challenge' | 'user'> & {
  challenge: string; user: { name: string; displayName: string; id: string };
} };
function decode(value: string) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
}
function encode(value: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(value))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function register() {
  const { flow, options } = await request<Prompt>('register');
  const key = await navigator.credentials.create({ publicKey: { ...options, challenge: decode(options.challenge),
    user: { ...options.user, id: decode(options.user.id) } } }) as PublicKeyCredential | null;
  if (!key) throw new Error('Passkey setup canceled.');
  const r = key.response as AuthenticatorAttestationResponse;
  return request<Methods>('save', { flow, credential: {
    id: key.id, rawId: encode(key.rawId), type: key.type, clientExtensionResults: key.getClientExtensionResults(),
    response: { attestationObject: encode(r.attestationObject), clientDataJSON: encode(r.clientDataJSON) },
  } });
}

type Action = 'register' | 'backup' | 'clear';
const warnings = {
  register: 'Your existing passkey will stop working once you save the new one.',
  backup: 'The old backup code will stop working. Save the new one somewhere private.',
  clear: 'This removes your passkey and backup code. You’ll stay signed in here. After signing out you’ll need a private invite.',
};
export function ManagerAccount({ name, league, account }: {
  name: string; league: string; account: ReturnType<typeof useManagerAccount>;
}) {
  const [working, busy] = useState(false);
  const [message, notify] = useState('');
  const [error, report] = useState('');
  const [code, reveal] = useState('');
  const [confirm, ask] = useState<Action>();
  const [copied, copiedCode] = useState(false);
  const { methods, saved, show, setMethods } = account;
  const supported = !!window.PublicKeyCredential;
  async function edit(action: Action) {
    if (working || !methods) return;
    notify(''); report('');
    if (!confirm && (action === 'clear' || (action === 'backup' ? methods?.backup : methods?.passkey))) {
      ask(action);
      return;
    }
    busy(true);
    try {
      const result: Methods & { code?: string } = action === 'register' ? await register() : await request(action);
      setMethods({ passkey: result.passkey, backup: result.backup });
      if (result.code) { reveal(result.code); copiedCode(false); }
      else notify(action === 'register' ? 'Passkey saved. You can sign in on devices that share it.' : 'Saved sign-in methods removed.');
    } catch (e) {
      report(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Passkey setup canceled. Try again or use a backup code.'
        : e instanceof Error && e.name === 'Error' ? e.message : 'Couldn’t confirm the change. Check your connection and reopen your account.');
    } finally { busy(false); ask(undefined); }
  }
  function close() { if (!working) show(false); }
  return <Modal title={code ? 'Save your backup code' : 'Manager account'} className="ma-dialog" onClose={close}>
    <div className="modal-body">
      <div className="ma-identity"><span aria-hidden>{Array.from(name)[0]}</span><div><strong>{name}</strong><p>{league}</p></div></div>
      {!methods ? account.failed ? <>
        <p role="alert">Couldn’t load your sign-in methods. Check your connection.</p>
        <Button onClick={account.reload}>Try again</Button>
      </> : <p role="status">Checking your sign-in methods…</p> : code ? <>
        <p>This code works once. Keep it private in your password manager. You won’t see it again here.</p>
        <code>{code}</code>
        <Button onClick={async () => {
          try { await navigator.clipboard.writeText(code); copiedCode(true); report(''); }
          catch { report('Select the code above to copy it manually.'); }
        }}>{copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy backup code'}</Button>
        <p>Use it on the sign-in page if you lose access. Recovery signs out this browser and removes the old passkey.</p>
      </> : confirm ? <p>{warnings[confirm]}</p> : <>
        <p>Sign in on a new device and pick up where you left off. Only one browser at a time can manage your teams.</p>
        {message && <div role="status"><ShieldCheck />{message}</div>}
        <section>
          <strong><Fingerprint />Passkey {methods?.passkey && <small>Saved</small>}</strong>
          <p>{supported ? 'Use Face ID, a fingerprint or your device PIN. No password to remember.' : 'Open in Safari or Chrome to set up a passkey, or save a backup code below.'}</p>
          {supported && <Button variant={methods?.passkey ? 'secondary' : 'primary'} disabled={working} onClick={() => edit('register')}>
            {methods?.passkey ? 'Replace passkey' : 'Create passkey'}</Button>}
        </section>
        <section>
          <strong><KeyRound />Backup code {methods?.backup && <small>Active</small>}</strong>
          <p>A one-time code for a device without your passkey.</p>
          <Button disabled={working} onClick={() => edit('backup')}>{methods?.backup ? 'Replace backup code' : 'Get backup code'}</Button>
        </section>
        {saved && <button type="button" className="link-button" disabled={working} onClick={() => edit('clear')}>Remove sign-in methods</button>}
      </>}
      {working && <p role="status">Waiting for confirmation…</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}
    </div>
    <div className="modal-actions">
      {confirm ? <>
        <Button disabled={working} onClick={() => ask(undefined)}>Cancel</Button>
        <Button variant={confirm === 'clear' ? 'danger' : 'primary'} disabled={working} onClick={() => edit(confirm)}>
          {confirm === 'clear' ? 'Remove methods' : 'Continue'}</Button>
      </> : <Button disabled={working} onClick={code ? () => { reveal(''); report(''); } : close}>{code ? 'I’ve saved it' : 'Done'}</Button>}
    </div>
  </Modal>;
}
