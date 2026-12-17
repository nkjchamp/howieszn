import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button, PositionBadge } from './controls';
import { PoolSplit } from './PoolSplit';
import { currentRoster, SLOTS, type Command, type LeagueState } from '@howieszn/domain';
import { pickLabel } from './pickScheduleModel';
import './practice-recap.css';

interface PracticeRecapProps {
  state: LeagueState;
  viewerId: string;
  send: (command: Command, expectedRevision?: number) => Promise<void>;
  onReplay: () => void;
  onNew: () => void;
}

export function PracticeRecap({ state, viewerId, send, onReplay, onNew }: PracticeRecapProps) {
  const [selectedId, setSelectedId] = useState('');
  const { order, picks, status } = state.draft;
  const pooled = state.rules.draftDestination === 'pool';
  const teams = state.teams.filter(team => team.managerId === viewerId);
  if (!pooled) teams.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const team = teams.find(team => team.id === selectedId) ?? teams[0];
  if (status !== 'complete' || !team) return null;

  // A pooled pick's seat records draft order. Its team can change on the recap.
  const roster = currentRoster(state, team.id);
  const lineup = team.lineup;
  const turns = picks.filter(pick => pooled
    ? pick.playerId !== null && team.playerIds.includes(pick.playerId) : pick.teamId === team.id);
  const manual = turns.filter(pick => pick.playerId !== null && pick.source === 'manager').length;
  const passes = turns.filter(pick => pick.playerId === null);

  return <>
    {pooled && <PoolSplit state={state} viewerId={viewerId} selectedTeamId={team.id}
      serverOffsetMs={0} practice writable pending={false} send={send} />}
    <section className="panel practice-recap" aria-labelledby="practice-recap-title">
      <div className="recap-summary">
        <div>
          <div className="eyebrow">Practice complete</div>
          <h1 id="practice-recap-title">Your draft recap</h1>
        </div>
        <div>
          {teams.length > 1 ? (
            <select className="hz-select" aria-label="Recap team" value={team.id} onChange={event => setSelectedId(event.target.value)}>
              {teams.map(t => <option key={t.id} value={t.id}>{t.name}{!pooled && ' · Seat ' + (order.indexOf(t.id) + 1)}</option>)}
            </select>
          ) : <strong>{team.name} · Seat {order.indexOf(team.id) + 1}</strong>}
          <p className="recap-counts">You picked {manual} · Auto {roster.length - manual}</p>
          {passes.length > 0 && <p className="recap-passes">Passed on {passes.map(pick => pickLabel(pick.index)).join(', ')}</p>}
        </div>
        <div className="recap-actions">
          <Button variant="accent" onClick={onReplay}><RotateCcw size={15} aria-hidden="true" />Draft again</Button>
          <Button onClick={onNew}>Change setup</Button>
        </div>
      </div>
      <ul className="recap-lineup" aria-label={`Starting lineup for ${team.name}`}>
        {SLOTS.map(slot => {
          const player = roster.find(p => p.id === lineup[slot]);
          const pick = turns.find(turn => turn.playerId === lineup[slot]);
          return (
            <li key={slot}>
              <div className="recap-slot">
                <b>{slot}</b>
                {pick && <span>Pick {pickLabel(pick.index)}</span>}
              </div>
              {player ? (
                <>
                  <strong>{player.name}</strong>
                  <div className="recap-player-meta">
                    <PositionBadge position={player.position} />
                    {player.nflTeam}
                    {pick && pick.source !== 'manager' && <span>· Auto</span>}
                  </div>
                </>
              ) : <span className="muted">Open slot</span>}
            </li>
          );
        })}
      </ul>
    </section>
  </>;
}
