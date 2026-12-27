import { useState } from 'react';
import { Button, Modal } from './controls';
import { platform, useAction, type Directory } from './leagueDirectory';
import { Problem } from './LeagueAccess';

type Saved = { label: string; name: string; token: string };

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

export function LinkedLeagues({ directory, close, refresh }: {
  directory: Directory; close: () => void; refresh: () => Promise<void>;
}) {
  const [saved] = useState(localSeats);
  const [code, setCode] = useState('');
  const { run, error, uncertain, busy, disabled } = useAction();
  const linked = directory.groups.flatMap(g => g.seasons.filter(s => s.footballType === 'push').map(s => ({ id: s.id, name: g.name })));
  function connect(token: string) {
    void run(async () => {
      await platform({ action: 'link-push', code: token.trim() });
      setCode('');
      await refresh();
    });
  }
  return <Modal title="Link Playoff Push" onClose={() => { if (!busy) close(); }}>
    <div className="modal-body ld-stack">
      <p>Connect your spot to <b>@{directory.username}</b> to play on your other devices. Only link your own leagues.</p>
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
        <p className="small">On the device where you joined, open League → Save my recovery code. Keep this code private.</p>
        <Button variant="primary" type="submit" disabled={disabled || !code.trim()}>Link league</Button>
      </form>
      <Problem error={error} retry={uncertain ? () => location.reload() : undefined} />
      {!!linked.length && <details>
        <summary>Connected leagues ({linked.length})</summary>
        {linked.map(item => <div className="ld-switch-view" key={item.id}>
          <span>{item.name}</span>
          <Button disabled={disabled} variant="quiet" onClick={() => {
            if (!confirm('Remove ' + item.name + ' from your account? Save your Playoff Push recovery code first. This keeps your seat in the league.')) return;
            void run(async () => { await platform({ action: 'unlink-push', id: item.id }); await refresh(); });
          }}>Unlink</Button>
        </div>)}
      </details>}
      <a href="/push">Open leagues saved on this device</a>
    </div>
  </Modal>;
}
