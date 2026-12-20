import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowDown, ArrowUp, Star, X } from 'lucide-react';
import type { Player } from '@howieszn/domain';
import { Button, Modal, PositionBadge } from './controls';
import { createShortlist, shortlistKey } from './shortlistModel';
import './shortlist.css';

const boards = new Map<string, ReturnType<typeof createShortlist>>();

export function useShortlist(leagueId: string, viewerId: string) {
  const key = shortlistKey(leagueId, viewerId);
  let board = boards.get(key);
  if (!board) {
    board = createShortlist(key, window);
    boards.set(key, board);
  }
  const snapshot = useSyncExternalStore(board.subscribe, board.getSnapshot);
  return { ...snapshot, toggle: board.toggle, move: board.move };
}

type Props = {
  turnDisplay?: React.ReactNode;
  list: ReturnType<typeof useShortlist>;
  players: readonly Player[];
  taken: ReadonlySet<string | null>;
  rates: ReadonlyMap<string, number>;
  onPlayer: (id: string) => void;
  onClose: () => void;
};

export function ShortlistDialog({ list, players, taken, rates, onPlayer, onClose, turnDisplay }: Props) {
  const byId = new Map(players.map(player => [player.id, player]));
  const available = list.ids.filter(id => byId.has(id) && !taken.has(id)).length;
  const rows = useRef<HTMLOListElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const [announcement, announce] = useState('');
  const pendingFocus = useRef<{ id?: string; direction: number } | null>(null);

  // A moved button can become disabled at the top or bottom. Keep keyboard
  // focus on the same player, or on the next row after a removal.
  useLayoutEffect(() => {
    const intent = pendingFocus.current;
    if (!intent) return;
    pendingFocus.current = null;
    const row = Array.from(rows.current?.children ?? []).find(child => child.getAttribute('data-id') === intent.id);
    const control = row?.querySelector<HTMLButtonElement>('button[data-move="' + intent.direction + '"]:enabled')
      ?? row?.querySelector<HTMLButtonElement>('button[data-move]:enabled') ?? done.current;
    control?.focus();
    control?.scrollIntoView({ block: 'nearest' });
  }, [list.ids]);

  function edit(id: string, name: string, index: number, direction: -1 | 0 | 1, keyboard: boolean) {
    if (keyboard) pendingFocus.current = {
      id: direction ? id : list.ids[index + 1] ?? list.ids[index - 1],
      direction,
    };
    if (direction) {
      list.move(id, direction);
      announce(name + ' moved to rank ' + (index + direction + 1) + '.');
    } else {
      list.toggle(id);
      announce(name + ' removed from My ranks.');
    }
  }

  return <Modal title="My ranks" className="sl-dialog" onClose={onClose}>
    {turnDisplay}
    <div className="sl-summary">
      {list.ids.length > 0 && <strong>{available} of {list.ids.length} available</strong>}
      <p>These rankings leave your queue and autopick order unchanged.</p>
    </div>
    <span className="sl-announcement" role="status">{announcement}</span>
    {list.ids.length ? <ol className="sl-rows" ref={rows} aria-label="Personal player rankings">
      {list.ids.map((id, i) => {
        const player = byId.get(id);
        const name = player?.name ?? 'Player at rank ' + (i + 1);
        const rate = rates.get(id);
        const drafted = taken.has(id);
        return <li key={id} data-id={id}>
          <span className="sl-rank" aria-hidden="true">{i + 1}</span>
          {player ? <button type="button" className="sl-player" onClick={() => onPlayer(id)}>
            <strong>{name}</strong>
            <span><PositionBadge position={player.position} /> {player.nflTeam}
              {drafted && <b>Drafted</b>}
            </span>
          </button> : <span className="small">Outside this pool</span>}
          <span className="sl-points">{rate == null ? '—' : rate.toFixed(1)}<small>FPPG</small></span>
          <div className="sl-tools">
            <button type="button" aria-label={'Move ' + name + ' up'} data-move="-1" disabled={!i}
              onClick={event => edit(id, name, i, -1, !event.detail)}><ArrowUp size={17} aria-hidden /></button>
            <button type="button" aria-label={'Move ' + name + ' down'} data-move="1" disabled={i === list.ids.length - 1}
              onClick={event => edit(id, name, i, 1, !event.detail)}><ArrowDown size={17} aria-hidden /></button>
            <button type="button" aria-label={'Remove ' + name + ' from My ranks'} data-move="0"
              onClick={event => edit(id, name, i, 0, !event.detail)}><X size={17} aria-hidden /></button>
          </div>
        </li>;
      })}
    </ol> : <div className="sl-empty">
      <Star size={26} aria-hidden />
      <h3>Star your first player</h3>
      <p>Open a player and tap Star. Use the arrows here to put your favorites in order.</p>
    </div>}
    <div className="modal-actions">
      <span className="small" data-saved={list.persisted}>{list.persisted ? 'This browser only' : 'Storage unavailable. Changes last until you reload.'}</span>
      <Button ref={done} variant="primary" onClick={onClose}>Done</Button>
    </div>
  </Modal>;
}
