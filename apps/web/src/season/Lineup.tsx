import { useState } from 'react';
import { eligibleSlots, fitRoster, SLOTS } from '@howieszn/domain';
import type { Player, Score, SeasonTeam, Slot } from '@howieszn/domain';
import { Confirm, PlayerName } from './shared.tsx';
import type { SeasonProps } from './shared.tsx';

type Starters = Record<Slot, string>;

function Points({ score, player }: { score: Score; player: Player }) {
  return <details className="sz-points">
    <summary aria-label={`${player.name} · ${score.total.toFixed(2)} points`}>
      <PlayerName player={player} /><b>{score.total.toFixed(2)}</b>
    </summary>
    {score.parts.length ? score.parts.map(part => <div key={part.key}>
      <span>{part.label}{part.raw !== 0 && ` · ${part.raw}`}</span>
      <b>{part.points.toFixed(2)}</b>
    </div>) : <div>No scoring plays</div>}
  </details>;
}

export function Lineup({ team, week, state, pending, send }: SeasonProps & { team: SeasonTeam; week: number }) {
  const result = state.results[week - 1];
  const starters = result?.lineups[team.id] ?? team.lineup as Starters;
  const bench = team.playerIds.filter(id => !Object.values(starters).includes(id));
  const editable = team.id === 'alex' && state.phase === 'lineup' && week === state.week;
  const player = (id: string) => state.players.find(p => p.id === id)!;
  const [selected, select] = useState('');
  const [swap, setSwap] = useState<Starters>();
  const [out, setOut] = useState('');
  const previous = state.results[week - 2];

  function sub(slot: Slot, replacement: string) {
    if (eligibleSlots(player(replacement)).includes(slot)) return { ...starters, [slot]: replacement };
    // A legal substitution may also move another starter into a flex slot.
    return fitRoster(SLOTS.map(s => player(s === slot ? replacement : starters[s]))) as Starters | null;
  }

  function row(id: string, slot?: Slot) {
    const current = player(id);
    const next = slot && selected && sub(slot, selected);
    return <div className="sz-row" key={id}>
      <small>{slot ?? 'BN'}</small>
      {result ? <Points score={result.scores[id]} player={current}/> : <>
        <PlayerName player={current} />
        <span className="sz-stat">{previous ? <>W{week - 1} <b>{previous.scores[id].total.toFixed(2)}</b></> : <>Rank <b>#{current.rank}</b></>}</span>
        {editable && !slot && <button className="button" aria-label={selected === id ? 'Cancel substitution' : 'Start ' + current.name}
          disabled={pending} onClick={() => select(selected === id ? '' : id)}>{selected === id ? 'Cancel' : 'Start'}</button>}
        {next && <button className="button primary" aria-label={'Bench ' + current.name} disabled={pending}
          onClick={() => { setOut(id); setSwap(next); }}>Bench</button>}
      </>}
    </div>;
  }

  return <section className="panel">
    <div className="panel-heading"><h2>{team.name}</h2><span className="muted">{team.id === 'alex' ? 'You' : team.manager}</span></div>
    {SLOTS.map(slot => row(starters[slot], slot))}
    <div className="sz-needs" role="status">
      {selected ? `Choose a starter to bench for ${player(selected).name}.`
        : editable ? 'Bench · Select Start to swap a player in' : 'Bench · Excluded from team points'}
    </div>
    {bench.map(id => row(id))}
    {swap && <Confirm title={`Start ${player(selected).name}?`} action="Save lineup" pending={pending}
      onCancel={() => setSwap(undefined)}
      onConfirm={async () => {
        await send({ type: 'lineup', lineup: swap });
        setSwap(undefined);
        select('');
      }}>
      <p>{player(out).name} moves to your bench. This lineup carries forward until you change it.</p>
      {SLOTS.filter(slot => swap[slot] !== starters[slot]).map(slot =>
        <div className="sz-row" key={slot}><small>{slot}</small><PlayerName player={player(swap[slot])}/></div>
      )}
    </Confirm>}
  </section>;
}
