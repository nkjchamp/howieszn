import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { Player, SeasonCommand, SeasonState, SeasonTeam } from '@howieszn/domain';

export interface SeasonProps {
  state: SeasonState;
  pending: boolean;
  send: (command: SeasonCommand) => Promise<boolean>;
}

export function PlayerName({ player }: { player: Player }) {
  return <span className="sz-player">
    <span className={`position pos-${player.position.toLowerCase()}`}>{player.position}</span>
    <span>{player.name} <small>{player.nflTeam}</small></span>
  </span>;
}

export function TeamBadge({ team }: { team: SeasonTeam }) {
  const letters = team.name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('');
  return <span className="sz-badge" aria-hidden="true">{letters}</span>;
}

export function Confirm({ title, children, action, onCancel, onConfirm, destructive = false, pending }: {
  title: string; children: ReactNode; action: string; onCancel: () => void;
  onConfirm: () => void; destructive?: boolean; pending: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="modal" aria-label={title} ref={ref}
    onCancel={e => { e.preventDefault(); if (!pending) onCancel(); }}>
    <div className="modal-heading"><h2>{title}</h2></div>
    <div className="modal-body">{children}</div>
    <div className="modal-actions">
      <button className="button" disabled={pending} onClick={onCancel}>Cancel</button>
      <button className={`button ${destructive ? 'danger' : 'primary'}`} disabled={pending} onClick={onConfirm}>
        {pending ? 'Saving…' : action}
      </button>
    </div>
  </dialog>;
}
