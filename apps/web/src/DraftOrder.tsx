import { useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, Check, Undo2 } from 'lucide-react';
import { Button } from './controls';
import { practiceOrder, type ProposedPractice } from './practiceOrder';
import { PickSchedule } from './PickSchedule';
import { describeOrder, moveManager, swapSeats, type ManagerSeats, type Seat, type Seating } from './draftOrderModel';
import './draft-order.css';

const seatList = (row: ManagerSeats) => row.seats.map(seat => seat.number).join(', ');
const teamLabel = (seat: Seat) => seat.team.name.replace(seat.manager.name + ' · ', '');
const seatText = (seat: Seat, pooled: boolean) => 'Seat ' + seat.number + ' · ' + (pooled ? seat.manager.name : seat.team.name);

export function DraftOrderSummary({ seating, viewerId, pooled = false }: { seating: Seating; viewerId?: string; pooled?: boolean }) {
  const { groups, seats, issue } = describeOrder(seating);
  if (issue) return <p role="alert" className="su-warning">{issue}</p>;
  return <div className="order-summary">
    <ul aria-label="Draft seats by manager">{groups.map(row => <li key={row.manager.id} className={viewerId === row.manager.id ? 'is-mine' : ''}>
      <strong>{row.manager.name}{row.manager.id === viewerId && ' · You'}</strong>
      <span>{seatList(row)}</span>
    </li>)}</ul>
    <details>
      <summary>{pooled ? 'Managers by draft seat' : 'All 16 teams by seat'}</summary>
      <ol>{seats.map(seat => <li key={seat.number}><span>{seat.number}</span>{pooled ? seat.manager.name : seat.team.name}</li>)}</ol>
    </details>
    <p>Round 2 starts at seat 16. The order reverses each round.</p>
  </div>;
}

interface OrderProps {
  seating: Seating;
  pooled: boolean;
  benchSpots: number;
  onChange: (order: string[]) => void;
  onPractice: (plan: ProposedPractice) => void;
}

// All edits operate on a complete permutation, so there is never an empty
// seat to fill later or a second claim on an occupied seat.
export function DraftOrderEditor({ seating, onChange, onPractice, pooled, benchSpots }: OrderProps) {
  const { teams, managers, order } = seating;
  const { issue, seats, groups } = describeOrder(seating);
  const [byManager, setByManager] = useState(false);
  const [highlight, setHighlight] = useState(managers[0].id);
  const [first, setFirst] = useState<Seat | null>(null);
  const [history, setHistory] = useState<string[][]>([]);
  const [message, setMessage] = useState('');
  const selected = groups.find(row => row.manager.id === highlight) ?? groups[0];
  const defaultOrder = teams.map(team => team.id);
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
    update(defaultOrder, 'Restored the evenly spaced order.');
  }
  function pick(seat: Seat) {
    setMessage('');
    if (!first) {
      setFirst(seat);
      setHighlight(seat.manager.id);
    } else if (first.number === seat.number) {
      setFirst(null);
    } else if (pooled && first.manager.id === seat.manager.id) {
      setMessage('Choose a seat held by a different manager.');
    } else {
      update(swapSeats(order, first.number, seat.number), 'Swapped seats ' + first.number + ' and ' + seat.number + '.');
    }
  }
  function move(from: number, to: number) {
    if (from === to) return;
    setHighlight(groups[from].manager.id);
    update(moveManager(groups, from, to), groups[from].manager.name + ' now has seats ' + seatList(groups[to]) + '.');
  }
  function mode(next: boolean) {
    setFirst(null);
    setMessage('');
    setByManager(next);
  }

  if (issue) return <div className="su-warning" role="alert">
    {issue} <button type="button" className="link-button" onClick={reset}>Restore default order</button>
  </div>;

  const plan = practiceOrder(seating, selected.manager.id, benchSpots);
  return <div className="order-editor" onKeyDown={event => { if (event.key === 'Escape' && first) { setFirst(null); setMessage(''); } }}>
    <div className="order-heading">
      <h2>Draft order</h2>
      <span><Check aria-hidden="true" size={15} />16 of 16 filled</span>
    </div>
    {pooled && managers.length < 16 && <p className="order-note order-pool">Seats determine when managers pick. All their picks go into one pool per manager.</p>}
    <div className="order-controls">
      <div role="group" aria-label="Edit draft order" className="hz-tabs order-tabs">
        <button type="button" className="hz-tab" aria-pressed={!byManager} onClick={() => mode(false)}>Swap seats</button>
        <button type="button" className="hz-tab" aria-pressed={byManager} onClick={() => mode(true)}>Manager order</button>
      </div>
      {!byManager && <div className="order-highlight">
        <label htmlFor="seat-preview" className="sr-only">Highlight a manager</label>
        <select className="hz-select" id="seat-preview" value={managers.indexOf(selected.manager)} onChange={e => {
          setHighlight(managers[Number(e.target.value)].id); setFirst(null); setMessage('');
        }}>
          {managers.map((manager, i) => <option key={manager.id} value={i}>{manager.name}</option>)}
        </select>
        <span>{selected.seats.length > 1 ? 'Seats ' : 'Seat '}<strong>{seatList(selected)}</strong></span>
      </div>}
    </div>
    {byManager ? <>
      <p className="order-instructions">Rank managers by first pick. Their seats move together. Other managers shift to make room.</p>
      <ol className="order-managers" aria-label="Managers by first pick">
        {groups.map((row, index) => <li key={row.manager.id}>
          <select className="hz-select" aria-label={row.manager.name + ' draft position'} value={index + 1} onChange={e => move(index, Number(e.target.value) - 1)}>
            {groups.map((_, i) => <option value={i + 1} key={i}>{i + 1}</option>)}
          </select>
          <div><strong>{row.manager.name}</strong><span>{row.seats.length === 1 ? 'Seat ' : 'Seats '}{seatList(row)}</span></div>
          <button type="button" aria-label={'Move ' + row.manager.name + ' up'} disabled={!index} onClick={() => move(index, index - 1)}><ArrowUp aria-hidden="true" size={17} /></button>
          <button type="button" aria-label={'Move ' + row.manager.name + ' down'} disabled={index === groups.length - 1} onClick={() => move(index, index + 1)}><ArrowDown aria-hidden="true" size={17} /></button>
        </li>)}
      </ol>
    </> : <>
      <div className="order-instructions" role="status">
        {first ? <><span>Seat {first.number} · {pooled ? 'Choose another manager’s seat.' : 'Choose a second seat.'}</span>
          <button type="button" className="link-button" onClick={() => { setFirst(null); setMessage(''); }}>Cancel</button></>
          : <span>{pooled ? 'Select two seats to swap their managers.' : 'Select any two seats to swap their teams.'}</span>}
      </div>
      <div className="order-grid" role="group" aria-label="First-round draft seats">
        {seats.map(seat => <button type="button" key={seat.number} data-seat={seat.number}
          aria-label={seatText(seat, pooled)} aria-pressed={first?.number === seat.number}
          className={seat.manager.id === selected.manager.id ? 'highlighted' : ''}
          onClick={() => pick(seat)}>
          <b>{seat.number}</b>
          <strong>{seat.manager.name}</strong>
          {!pooled && teamLabel(seat) !== seat.manager.name && <span>{teamLabel(seat)}</span>}
        </button>)}
      </div>
    </>}
    <div className="order-result">
      <div className="order-feedback" role="status">{message || (custom ? 'Custom order' : 'Default order · Evenly spaced')}</div>
      <div className="order-actions">
        <button type="button" disabled={!history.length} onClick={undo}><Undo2 size={15} aria-hidden="true" />Undo</button>
        <button type="button" disabled={!custom} onClick={reset}>Reset to default</button>
      </div>
    </div>
    <PickSchedule pooled={pooled} benchSpots={benchSpots} seating={seating} managerId={selected.manager.id} label={selected.manager.name + '’s picks'} />
    {plan && <div className="order-rehearsal">
      <Button disabled={!!first}
        onClick={() => onPractice({ order: plan, managerName: selected.manager.name, pooled })}>
        Practice as {selected.manager.name} <ArrowRight size={16} aria-hidden="true" />
      </Button>
      <p className="order-note">{first ? 'Finish or cancel your swap first.' : 'Try this order privately before saving.'}</p>
    </div>}
    <p className="order-note">Each round reverses the order. {pooled ? 'Managers keep their own queues.' : 'Teams keep their managers and queues.'}</p>
  </div>;
}
