import { useEffect, useRef, useState } from 'react';
import type { ArchiveChange, LeagueArchive } from '@howieszn/domain';
import { message, platform, Rejected } from './leagueDirectory';
import { Problem } from './LeagueAccess';
import { SeasonArchive } from './SeasonArchive';

type Props = { leagueId: string; leagueName: string };

export function ArchiveLive({ leagueId, leagueName }: Props) {
  const [archive, setArchive] = useState<LeagueArchive>();
  const [error, report] = useState('');
  const [busy, setBusy] = useState(false);
  const [stale, markStale] = useState(false);
  const locked = useRef(false);
  useEffect(() => {
    let active = true;
    platform<LeagueArchive>({ action: 'archive', leagueId }).then(data => {
      if (active) setArchive(data);
    }).catch(e => { if (active) report(message(e, 'Couldn’t load the league archive.')); });
    return () => { active = false; };
  }, [leagueId]);
  async function edit(change: ArchiveChange) {
    if (locked.current || stale || !archive) return false;
    locked.current = true;
    setBusy(true);
    report('');
    try {
      const action = 'rows' in change ? 'archive-import' : 'archive-undo';
      const command = { action, leagueId, revision: archive.revision, ...change };
      if (new TextEncoder().encode(JSON.stringify(command)).byteLength > 256 * 1024) {
        throw new Rejected('Import too large.', 413);
      }
      const next = await platform<LeagueArchive>(command);
      setArchive(next);
      return true;
    } catch (e) {
      if (e instanceof Rejected && e.status === 413) {
        report('This import is too large to send. Split the matchups into smaller files.');
      } else {
        if (!(e instanceof Rejected) || e.code === 'ARCHIVE_CHANGED' || e.code === 'VIEWER_CHANGED') markStale(true);
        if (e instanceof Rejected && [401,403].includes(e.status)) setArchive(undefined);
        report(message(e, 'Save unconfirmed. Reload to check the archive before trying again.'));
      }
      return false;
    } finally {
      setBusy(false);
      locked.current = false;
    }
  }
  if (!archive || stale) return error ? <>
    <Problem error={error} retry={() => location.reload()} /><a href="/leagues.html">Back to leagues</a>
  </> : <p role="status">Loading league history…</p>;
  return <SeasonArchive leagueName={leagueName} batches={archive.batches} demo={false} busy={busy} error={error}
    onImport={rows => edit({ rows })} onUndo={batchId => edit({ batchId })}
    onExit={() => location.assign('/leagues.html')} />;
}
