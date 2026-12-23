import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { LeagueState, Position } from '@howieszn/domain';
import { Modal, PositionBadge } from './controls';
import { draftDepth } from './draftDepthModel';
import './draft-depth.css';

type Props = {
  turnDisplay?: React.ReactNode;
  state: LeagueState;
  viewerId: string;
  teamId: string;
  onPosition: (position: Position) => void;
  onClose: () => void;
};

export function DraftDepth({ state, viewerId, teamId, onPosition, onClose, turnDisplay }: Props) {
  const [selected, setSelected] = useState(teamId);
  const depth = draftDepth(state, viewerId, selected);
  if (!depth) return null;
  const { team, teams, pooled, shared, openings, openStarters, capacity, reservesLeft, benchRound, rows } = depth;
  const opener = state.liveWeek ? 'Week 16' : state.nfl?.projected && !state.rehearsal ? 'Projected Wild Card' : 'Wild Card';
  return <Modal title="Position depth" className="draft-depth" onClose={onClose}>
    {turnDisplay}
    <div className="modal-body">
      {pooled ? <h3>My pool · {teams.length} {teams.length === 1 ? 'team' : 'teams'}</h3>
        : teams.length === 1 ? <h3>{team.name}</h3>
        : <select aria-label="Team for roster needs" value={team.id} onChange={event => setSelected(event.target.value)}>
          {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>}
      <div className="depth-counts">
        <span><b>{openStarters}</b> {openStarters === 1 ? 'starter' : 'starters'} needed</span>
        {capacity > 0 && <span><b>{reservesLeft} of {capacity}</b> {shared ? 'shared ' : ''}bench spots open</span>}
      </div>
      {!!openings.length && <ul className="depth-slots" aria-label="Open starting slots">
        {openings.map(({ slot, count }) => <li key={slot}>{slot}{pooled && ' × ' + count}</li>)}
      </ul>}

      <div className="depth-positions" data-nfl={!!state.nfl}>
        <div className="depth-header"><span>Position</span><span>Left</span>
          {state.nfl && <span>{opener}</span>}<span>Fits</span>
        </div>
        {rows.map(({ position, left, games, fit }) => <button type="button" key={position}
          disabled={!left} onClick={() => onPosition(position)}
          aria-label={`Show ${left} available ${position}${state.nfl ? ', ' + games + ' with a ' + opener + ' game' : ''}, ` +
            (fit === 'Reserved' ? 'reserved for other teams' : fit ? 'fits ' + fit : 'no open slot')}>
          <PositionBadge position={position} />
          <strong>{left}</strong>
          {state.nfl && <span>{games}</span>}
          <span className="depth-fit" data-reserved={fit === 'Reserved'}>{fit ?? '—'}</span>
          <ChevronRight aria-hidden="true" size={16} />
        </button>)}
      </div>

      <div className="depth-notes">
        <p>Choose a position to see who’s left.</p>
        {state.liveWeek ? <p>Week 16 counts players left with a scheduled game.</p> : state.nfl && <p>{opener} counts players left whose teams {state.nfl.projected && !state.rehearsal ? 'would play' : 'play'} in the first round.</p>}
        {!benchRound && <p>Fits shows one possible slot. Several positions can fill the same opening.</p>}
        {rows.some(row => row.fit === 'Reserved') && <p>Reserved players must stay available for other teams’ required starters.</p>}
      </div>
    </div>
  </Modal>;
}
