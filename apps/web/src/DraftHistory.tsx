import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { LeagueState } from '@howieszn/domain';
import { Button, Modal, PositionBadge } from './controls';
import { pickRows, picksCsv } from './draftLog';

export function DraftHistory({ state, viewerId, close }: { state: LeagueState; viewerId: string; close: () => void }) {
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const rows = useMemo(() => pickRows(state), [state]);
  const needle = query.trim().toLowerCase();
  const visible = rows.filter(row => (!filter || row.managerId === filter) &&
    [row.name, row.destination, row.manager, row.label, row.player?.nflTeam, row.player?.position, row.source]
      .some(field => field?.toLowerCase().includes(needle))).reverse();
  const changes = state.audit.filter(event => event.type === 'draft.undo').reverse();
  function download() {
    const href = URL.createObjectURL(new Blob([picksCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.download = 'howieszn-draft-' + rows.length + '-picks.csv';
    link.href = href;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 30_000);
  }
  return <Modal title="Draft history" className="dr-history" onClose={close}>
    <div className="dr-log-search">
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search picks" aria-label="Search picks" />
      <select value={filter} aria-label="Filter by manager" onChange={event => setFilter(event.target.value)}>
        <option value="">All managers</option>
        {state.managers.map(manager => <option key={manager.id} value={manager.id}>{manager.id === viewerId ? 'My picks' : manager.name}</option>)}
      </select>
    </div>
    <div className="dr-log-list">
      {changes.length > 0 && <details>
        <summary>Commissioner corrections ({changes.length})</summary>
        {changes.map(change => <p key={change.id}>{change.summary}</p>)}
      </details>}
      {!visible.length && <p role="status">{rows.length ? 'No matching picks.' : 'The first pick will appear here.'}</p>}
      <ol aria-label="Draft picks, newest first">
        {visible.map(row => <li key={row.pick.index} data-mine={row.managerId === viewerId}>
          <b>{row.label}</b>
          <div><strong>{row.name}</strong>
            <small>{row.destination}{row.bench && ' · Bench round'}{row.source !== 'Manager' && ' · ' + row.source}</small>
          </div>
          {row.player && <span><PositionBadge position={row.player.position} /> {row.player.nflTeam}</span>}
        </li>)}
      </ol>
    </div>
    <div className="modal-actions">
      <span className="small">{visible.length} of {rows.length} picks</span>
      <Button disabled={!rows.length} onClick={download}><Download size={15} aria-hidden />All picks CSV</Button>
    </div>
  </Modal>;
}
