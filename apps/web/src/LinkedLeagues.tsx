import { useState } from 'react';
import { Button, Modal } from './controls';
import { platform, useAction, type Directory } from './leagueDirectory';
import { Problem } from './LeagueAccess';

type Saved = { label: string; name: string; token: string };
type Connected = { id: string; name: string };

// Only read legacy credentials after an explicit request from the user.
// Never send a list of seats to the server or put a recovery code in a URL.
function localSeats(): Saved[] {
  try {
    const rows = JSON.parse(localStorage.getItem('howie.push.nfl.v1') || '[]');
    if (Array.isArray(rows)) return rows.filter(row => typeof row?.label === 'string' && typeof row.name === 'string'
      && typeof row.token === 'string' && /^[\w-]{43}$/.test(row.token));
  } catch { /* Recovery by code is available without device storage. */ }
  return [];
}

function UnlinkLeague({ league, cancel, refresh }: {
  league: Connected; cancel: () => void; refresh: () => Promise<void>;
}) {
  const [proof, setProof] = useState('');
  const { run, error, uncertain, busy, disabled } = useAction();
  return <Modal title="Unlink league" onClose={() => { if (!busy) cancel(); }}>
    <form onSubmit={event => {
      event.preventDefault();
      void run(async () => {
        await platform({ action: 'unlink-push', id: league.id, code: proof.trim() });
        setProof('');
        await refresh();
        cancel();
      });
    }}>
      <div className="modal-body ld-stack">
        <p>Unlinking removes <b>{league.name}</b> from My leagues on every device. Your seat stays in the league.</p>
        <label>Playoff Push recovery code
          <input type="password" autoComplete="off" value={proof} disabled={disabled} maxLength={60}
            onChange={e => setProof(e.target.value)} required />
        </label>
        <p className="small">Enter the private code you saved for this seat so you can get back in. If you don’t have one, keep the league linked.</p>
        <Problem error={error} retry={uncertain ? () => location.reload() : undefined} />
      </div>
      <div className="modal-actions">
        <Button disabled={busy} onClick={cancel}>Cancel</Button>
        <Button variant="danger" type="submit" disabled={disabled || !proof.trim()}>Unlink league</Button>
      </div>
    </form>
  </Modal>;
}

export function LinkedLeagues({ directory, close, refresh }: {
  directory: Directory; close: () => void; refresh: () => Promise<void>;
}) {
  const [saved] = useState(localSeats);
  const [code, setCode] = useState('');
  const [removing, setRemoving] = useState<Connected>();
  const { run, error, uncertain, busy, disabled } = useAction();
  const linked = directory.groups.flatMap(g => g.seasons.filter(s => s.footballType === 'push').map(s => ({ id: s.id, name: g.name })));
  function connect(token: string) {
    void run(async () => {
      await platform({ action: 'link-push', code: token.trim() });
      setCode('');
      await refresh();
    });
  }
  if (removing) return <UnlinkLeague league={removing} cancel={() => setRemoving(undefined)} refresh={refresh} />;
  return <Modal title="Link Playoff Push" onClose={() => { if (!busy) close(); }}>
    <div className="modal-body ld-stack">
      <p>Connect your spot to <b>{directory.phoneOnly ? directory.name : '@' + directory.username}</b> to play on your other devices. Only link your own leagues.</p>
      {!!saved.length && <div className="ld-stack">
        <h3>Saved on this device</h3>
        {saved.map((row, i) => <div className="ld-switch-view" key={i}>
          <div><strong>{row.label}</strong><p className="small">{row.name}</p></div>
          <Button disabled={disabled} aria-label={'Link ' + row.label + ' as ' + row.name} onClick={() => connect(row.token)}>Link</Button>
        </div>)}
      </div>}
      <form className="ld-stack" onSubmit={event => { event.preventDefault(); connect(code); }}>
        <label>Playoff Push recovery code
          <input type="password" autoComplete="off" value={code} disabled={disabled} maxLength={60}
            onChange={e => setCode(e.target.value)} required />
        </label>
        <p className="small">For a league saved on a device, open Settings → Save my recovery code on that device. Keep this code private.</p>
        <Button variant="primary" type="submit" disabled={disabled || !code.trim()}>Link league</Button>
      </form>
      <Problem error={error} retry={uncertain ? () => location.reload() : undefined} />
      {!!linked.length && <details>
        <summary>Connected leagues ({linked.length})</summary>
        {linked.map(item => <div className="ld-switch-view" key={item.id}>
          <span>{item.name}</span>
          <Button disabled={disabled} variant="quiet" aria-label={'Unlink ' + item.name}
            onClick={() => { setCode(''); setRemoving(item); }}>Unlink</Button>
        </div>)}
      </details>}
      <a href="/push">Open leagues saved on this device</a>
    </div>
  </Modal>;
}
