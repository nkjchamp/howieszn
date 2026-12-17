import { useState } from 'react';
import { benchSpots, type LeagueRules } from '@howieszn/domain';
import { ArrowDown, ArrowRight, ArrowUp, Check, Undo2 } from 'lucide-react';
import { Button } from './controls';
import { practiceOrder, type ProposedPractice } from './practiceOrder';
import { PickSchedule } from './PickSchedule';
import { defaultManagerOrder, describeOrder, moveManager, swapSeats, type ManagerSeats, type OrderLayout, type Seat, type Seating } from './draftOrderModel';
import './draft-order.css';

const seatList = (row: ManagerSeats) => row.seats.map(seat => seat.number).join(', ');
const teamLabel = (seat: Seat) => seat.team.name.replace(seat.manager.name + ' · ', '');

export function DraftOrderSummary({ seating, viewerId, pooled = false, layout }: { seating: Seating; viewerId?: string; pooled?: boolean; layout: OrderLayout }) {
  const { groups, seats, issue } = describeOrder(seating);
  if (issue) return <p role="alert" className="su-warning">{issue}</p>;
  return <div className="order-summary">
    <p><strong>{layout.style === 'snake' ? 'Snake' : 'Linear'}</strong> · {layout.style === 'snake'
      ? `Round 2 starts at seat ${layout.width}. The order reverses each round.`
      : 'Seat 1 starts every round. The order stays the same.'}</p>
    <ul aria-label="Draft seats by manager">{groups.map((row, index) => <li key={row.manager.id} className={viewerId === row.manager.id ? 'is-mine' : ''}>
      <strong>{row.manager.name}{row.manager.id === viewerId && ' · You'}</strong>
      <span>{layout.managerRounds ? 'Seat ' + (index + 1) : seatList(row)}</span>
    </li>)}</ul>
    {layout.managerRounds ? <p>Each manager picks once per round.</p> : <details>
      <summary>{pooled ? 'Managers by draft seat' : 'All 16 teams by seat'}</summary>
      <ol>{seats.map(seat => <li key={seat.number}><span>{seat.number}</span>{pooled ? seat.manager.name : seat.team.name}</li>)}</ol>
    </details>}
  </div>;
}

interface OrderProps {
  seating: Seating;
  rules: LeagueRules;
  layout: OrderLayout;
  onChange: (order: string[]) => void;
  onPractice: (plan: ProposedPractice) => void;
}

// All edits operate on a complete permutation, so there is never an empty
// seat to fill later or a second claim on an occupied seat.
export function DraftOrderEditor({ seating, onChange, onPractice, rules, layout }: OrderProps) {
  const { teams, managers, order } = seating;
  const { managerRounds, width } = layout;
  const pooled = rules.draftDestination === 'pool';
  const { issue, seats, groups } = describeOrder(seating);
  const [byManager, setByManager] = useState(false);
  const [highlight, setHighlight] = useState(managers[0].id);
  const [first, setFirst] = useState<Seat | null>(null);
  const [history, setHistory] = useState<string[][]>([]);
  const [message, setMessage] = useState('');
  const selected = groups.find(row => row.manager.id === highlight) ?? groups[0];
  const defaultOrder = managerRounds && !issue ? defaultManagerOrder(groups, managers) : teams.map(team => team.id);
  const custom = order.some((id, i) => id !== defaultOrder[i]);

  function update(next: string[], notice: string) {
    if (!issue) setHistory(previous => [...previous, order]);
    setMessage(notice);
    setFirst(null);
    onChange(next);
  }
  function undo() {
    const prev = history.at(-1);
    if (!prev) return;
    setFirst(null);
    setHistory(history.slice(0, -1));
    setMessage('Last change undone.');
    onChange(prev);
  }
  function reset() {
    update(defaultOrder, 'Restored the default order.');
  }
  function pick(seat: Seat) {
    setMessage('');
    if (!first) {
      setFirst(seat);
      setHighlight(seat.manager.id);
    } else if (first.number === seat.number) {
      setFirst(null);
    } else {
      update(swapSeats(order, first.number, seat.number), 'Swapped seats ' + first.number + ' and ' + seat.number + '.');
    }
  }
  function move(from: number, to: number) {
    if (from === to) return;
    setHighlight(groups[from].manager.id);
    const rank = managerRounds || groups[to].seats.length === 1 ? 'seat ' + (to + 1) : 'seats ' + seatList(groups[to]);
    update(moveManager(groups, from, to), groups[from].manager.name + ' now has ' + rank + '.');
  }
  function mode(next: boolean) {
    setFirst(null);
    setMessage('');
    setByManager(next);
  }

  if (issue) return <div className="su-warning" role="alert">
    {issue} <button type="button" className="link-button" onClick={reset}>Restore default order</button>
  </div>;

  const plan = practiceOrder(seating, selected.manager.id, benchSpots(rules), rules);
  const selectManager = <div className="order-highlight">
    <label htmlFor="seat-preview" className={managerRounds ? undefined : 'sr-only'}>
      {managerRounds ? 'Preview picks for' : 'Highlight a manager'}
    </label>
    <select className="hz-select" id="seat-preview" value={managers.indexOf(selected.manager)} onChange={e => {
      setHighlight(managers[Number(e.target.value)].id); setFirst(null); setMessage('');
    }}>
      {managers.map((manager, i) => <option key={manager.id} value={i}>{manager.name}</option>)}
    </select>
    {!managerRounds && <span>{selected.seats.length > 1 ? 'Seats ' : 'Seat '}<strong>{seatList(selected)}</strong></span>}
  </div>;
  return <div className="order-editor" onKeyDown={event => { if (event.key === 'Escape' && first) { setFirst(null); setMessage(''); } }}>
    <div className="order-heading">
      <h2>{managerRounds ? 'Manager order' : 'Team seats'}</h2>
      <span><Check aria-hidden="true" size={15} />{width} of {width} filled</span>
    </div>
    {!managerRounds && <div className="order-controls">
      <div role="group" aria-label="Edit draft order" className="hz-tabs order-tabs">
        <button type="button" className="hz-tab" aria-pressed={!byManager} onClick={() => mode(false)}>Swap seats</button>
        <button type="button" className="hz-tab" aria-pressed={byManager} onClick={() => mode(true)}>Manager order</button>
      </div>
      {!byManager && selectManager}
    </div>}
    {managerRounds || byManager ? <>
      {managerRounds ? <p className="order-note order-pool">
        One pick per manager each round.{managers.length < 16 && (pooled
          ? ' Picks go into each manager’s pool.'
          : ' Starter picks rotate through each manager’s teams.')}
      </p> : <p className="order-instructions">Rank managers by first pick. Their seats move together. Other managers shift to make room.</p>}
      <ol className="order-managers" aria-label="Managers by first pick">
        {groups.map((row, index) => <li key={row.manager.id}>
          <select className="hz-select" aria-label={row.manager.name + ' draft position'} value={index + 1} onChange={e => move(index, Number(e.target.value) - 1)}>
            {groups.map((_, i) => <option value={i + 1} key={i}>{i + 1}</option>)}
          </select>
          <div><strong>{row.manager.name}</strong>{!managerRounds && <span>{row.seats.length === 1 ? 'Seat ' : 'Seats '}{seatList(row)}</span>}</div>
          <button type="button" aria-label={'Move ' + row.manager.name + ' up'} disabled={!index} onClick={() => move(index, index - 1)}><ArrowUp aria-hidden="true" size={17} /></button>
          <button type="button" aria-label={'Move ' + row.manager.name + ' down'} disabled={index === groups.length - 1} onClick={() => move(index, index + 1)}><ArrowDown aria-hidden="true" size={17} /></button>
        </li>)}
      </ol>
    </> : <>
      <div className="order-instructions" role="status">
        {first ? <><span>Seat {first.number} · Choose a second seat.</span>
          <button type="button" className="link-button" onClick={() => { setFirst(null); setMessage(''); }}>Cancel</button></>
          : <span>Select any two seats to swap their teams.</span>}
      </div>
      <div className="order-grid" role="group" aria-label="First-round draft seats">
        {seats.map(seat => <button type="button" key={seat.number} data-seat={seat.number}
          aria-label={'Seat ' + seat.number + ' · ' + seat.team.name} aria-pressed={first?.number === seat.number}
          className={seat.manager.id === selected.manager.id ? 'highlighted' : ''}
          onClick={() => pick(seat)}>
          <b>{seat.number}</b>
          <strong>{seat.manager.name}</strong>
          {teamLabel(seat) !== seat.manager.name && <span>{teamLabel(seat)}</span>}
        </button>)}
      </div>
    </>}
    <div className="order-result">
      <div className="order-feedback" role="status">{message || (custom ? 'Custom order' : 'Default order')}</div>
      <div className="order-actions">
        <button type="button" disabled={!history.length} onClick={undo}><Undo2 size={15} aria-hidden="true" />Undo</button>
        <button type="button" disabled={!custom} onClick={reset}>Reset to default</button>
      </div>
    </div>
    {managerRounds && selectManager}
    <PickSchedule rules={rules} seating={seating} managerId={selected.manager.id} label={selected.manager.name + '’s picks'} />
    {plan && <div className="order-rehearsal">
      <Button disabled={!!first}
        onClick={() => onPractice({ order: plan, managerName: selected.manager.name, pooled })}>
        Practice as {selected.manager.name} <ArrowRight size={16} aria-hidden="true" />
      </Button>
      <p className="order-note">{first ? 'Finish or cancel your swap first.' : 'Try this order privately before saving.'}</p>
    </div>}
  </div>;
}
