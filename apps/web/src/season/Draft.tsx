import { useRef, useState } from 'react';
import { canPickSeasonPlayer, SEASON_DRAFT_ROUNDS, SLOTS } from '@howieszn/domain';
import type { Player, SeasonState } from '@howieszn/domain';
import { Confirm, PlayerName, TeamBadge } from './shared.tsx';
import type { SeasonProps } from './shared.tsx';

export function Board({ state }: { state: SeasonState }) {
  const teamCount = state.teams.length;
  const headers = useRef<HTMLTableRowElement>(null);
  const [highlight, setHighlight] = useState<number | ''>('');
  const players = new Map(state.players.map(p => [p.id, p]));
  return <section className="panel">
    <div className="panel-heading"><h2>Draft board</h2><span className="muted">{state.picks.length} / {teamCount * SEASON_DRAFT_ROUNDS} picks</span></div>
    {teamCount > 16 && <div className="sz-jump">
      <label>Jump to team
        <select value={highlight} onChange={event => {
          const index = Number(event.target.value);
          setHighlight(index);
          headers.current?.cells[index].scrollIntoView({ block: 'nearest', inline: 'center' });
        }}>
          <option value="" disabled>Choose a team</option>
          {state.teams.map((team, index) => <option key={team.id} value={index}>{index + 1} · {team.name}</option>)}
        </select>
      </label>
    </div>}
    <div className="sz-board" tabIndex={0} role="region" aria-label="Draft picks by round and team">
      <table style={{ minWidth: teamCount * 92 }}>
        <thead><tr ref={headers}>{state.teams.map((team, i) => <th key={team.id} scope="col" className={i === highlight ? 'sz-highlight' : ''}><TeamBadge team={team}/>{team.name}</th>)}</tr></thead>
        <tbody>{Array.from({ length: SEASON_DRAFT_ROUNDS }, (_, round) =>
          <tr key={round}>{state.teams.map((team, i) => {
            const index = round * teamCount + (round % 2 ? teamCount - 1 - i : i);
            const player = players.get(state.picks[index]);
            return <td key={team.id} className={index === state.picks.length ? 'sz-now' : i === highlight ? 'sz-highlight' : ''}>
              <small>{round + 1}.{String(index % teamCount + 1).padStart(2, '0')}</small>
              {player ? <PlayerName player={player} /> : index === state.picks.length ? 'Your pick' : '—'}
            </td>;
          })}</tr>
        )}</tbody>
      </table>
    </div>
  </section>;
}

export function Draft({ state, send, pending }: SeasonProps) {
  const [board, setBoard] = useState(false);
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState('All');
  const [choice, setChoice] = useState<Player | 'auto'>();
  const team = state.teams[0];
  const players = new Map(state.players.map(p => [p.id, p]));
  const available = state.players.filter(p => !state.picks.includes(p.id)
    && (position === 'All' || position === p.position)
    && (p.name + ' ' + p.nflTeam).toLowerCase().includes(query.trim().toLowerCase()));
  const starters = SLOTS.map(slot => team.lineup[slot]);
  const bench = team.playerIds.filter(id => !starters.includes(id));
  const missing = SLOTS.filter(slot => !team.lineup[slot]);
  const last = players.get(team.playerIds.at(-1) ?? '');
  return <>
    <div className="sz-title">
      <div className="eyebrow">{state.name} / {state.teams.length} teams / Snake draft</div>
      <h1>Draft room</h1>
    </div>
    <div className="sz-turn">
      <div>
        <h2>You're up · Round {team.playerIds.length + 1} of {SEASON_DRAFT_ROUNDS} · Pick {state.picks.length + 1}</h2>
        <p>{last ? `${last.name} joined your team. ` : ''}Other teams pick automatically.</p>
      </div>
      <button className="button" disabled={pending} onClick={() => setChoice('auto')}>Autodraft remaining picks</button>
    </div>
    <nav className="sz-tabs" aria-label="Draft">
      <button aria-pressed={!board} onClick={() => setBoard(false)}>Available players</button>
      <button aria-pressed={board} onClick={() => setBoard(true)}>Draft board</button>
    </nav>
    {board ? <Board state={state} /> : <div className="sz-draft">
      <section className="panel">
        <div className="sz-filters">
          <input type="search" aria-label="Search players or NFL team" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search players or NFL team" />
          <select aria-label="Position" value={position} onChange={e => setPosition(e.target.value)}>
            {['All','QB','RB','WR','TE','K','DEF'].map(pos => <option key={pos} value={pos}>{pos === 'All' ? 'All positions' : pos}</option>)}
          </select>
        </div>
        <div className="sz-needs">Open slots · {missing.length ? missing.join(' · ') : 'Bench only'} {bench.length === 2 && ' · Bench full'}</div>
        <div className="sz-pool">
          {available.map(p => {
            const allowed = canPickSeasonPlayer(state, p.id);
            return <div key={p.id} className="sz-row">
              <small>#{p.rank}</small><PlayerName player={p} />
              <button className="button" disabled={!allowed || pending} onClick={() => setChoice(p)}
                aria-label={allowed ? 'Draft ' + p.name : 'No open slot for ' + p.name}>
                {allowed ? 'Draft' : 'No slot'}
              </button>
            </div>;
          })}
          {!available.length && <p className="empty-state">No available players match. Try another name or position.</p>}
        </div>
      </section>
      <aside className="panel">
        <div className="panel-heading"><h2>{team.name}</h2><span>{team.playerIds.length} / {SEASON_DRAFT_ROUNDS}</span></div>
        {[...SLOTS, 'Bench', 'Bench'].map((slot, i) => {
          const player = players.get([...starters, ...bench][i] ?? '');
          return <div className="sz-row" key={i}><small>{slot}</small>
            {player ? <PlayerName player={player}/> : <span className="muted">Open</span>}
          </div>;
        })}
        <p className="sz-caption">FLEX takes a running back, receiver or tight end. SFLEX also takes a quarterback. Picks must leave room to fill all six starters.</p>
      </aside>
    </div>}
    {choice && <Confirm title={choice === 'auto' ? 'Finish the draft?' : `Draft ${choice.name}?`}
      pending={pending} action={choice === 'auto' ? 'Finish draft' : 'Confirm pick'} onCancel={() => setChoice(undefined)}
      onConfirm={async () => {
        await send(choice === 'auto' ? { type: 'autodraft' } : { type: 'pick', playerId: choice.id });
        setChoice(undefined);
        window.scrollTo(0, 0);
      }}>
      {choice === 'auto' ? <p>The computer will fill your {SEASON_DRAFT_ROUNDS - team.playerIds.length} remaining roster spots and take you to Week 1.</p>
        : <><PlayerName player={choice} /><p>Pick {state.picks.length + 1} for {team.name}. This pick is final.</p></>}
    </Confirm>}
  </>;
}
