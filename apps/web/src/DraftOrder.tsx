import { useState } from 'react';
import { practiceOrder, type ProposedPractice } from './practiceOrder';
import { PickSchedule } from './PickSchedule';
import { describeOrder, moveManager, swapSeats, type ManagerSeats, type Seat, type Seating } from './draftOrderModel';
import './draft-order.css';

const seatList = (row: ManagerSeats) => row.seats.map(seat => seat.number).join(', ');
const teamLabel = (seat: Seat) => seat.team.name.replace(seat.manager.name + ' · ', '');
const seatText = (seat: Seat) => 'Seat ' + seat.number + ' · ' + seat.team.name;

function Arrow({ down }: { down: boolean }) {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true"><path transform={down ? 'rotate(180 8 8)' : undefined} d="M8 14V2m-5 5 5-5 5 5" /></svg>;
}

export function DraftOrderSummary({ seating, viewerId }: { seating: Seating; viewerId?: string }) {
  const { groups, seats, issue } = describeOrder(seating);
  if (issue) return <p role="alert" className="su-warning">{issue}</p>;
  return <div className="order-summary">
    <ul aria-label="Draft seats by manager">{groups.map(row => <li key={row.manager.id} className={viewerId === row.manager.id ? 'is-mine' : ''}>
      <strong>{row.manager.name}{row.manager.id === viewerId && ' · You'}</strong>
      <span>{seatList(row)}</span>
    </li>)}</ul>
    <details>
      <summary>All 16 teams by seat</summary>
      <ol>{seats.map(seat => <li key={seat.number}><span>{seat.number}</span>{seat.team.name}</li>)}</ol>
    </details>
    <p>Round 2 starts at seat 16. The order reverses each round.</p>
  </div>;
}

interface OrderProps {
  seating: Seating;
  onChange: (order: string[]) => void;
  onPractice: (plan: ProposedPractice) => void;
}

// All edits operate on a complete permutation, so there is never an empty
// seat to fill later or a second claim on an occupied seat.
export function DraftOrderEditor({ seating, onChange, onPractice }: OrderProps) {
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

  const plan = practiceOrder(seating, selected.manager.id);
  return <div className="order-editor" onKeyDown={event => { if (event.key === 'Escape') setFirst(null); }}>
    <div className="order-heading">
      <h2>Draft order</h2>
      <span><svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16"><path d="M2 8l4 4 8-8" fill="none" stroke="currentColor" strokeWidth="2" /></svg>16 of 16 filled</span>
    </div>
    <div className="order-controls">
      <div role="group" aria-label="Edit draft order" className="order-tabs">
        <button type="button" aria-pressed={!byManager} onClick={() => mode(false)}>Swap seats</button>
        <button type="button" aria-pressed={byManager} onClick={() => mode(true)}>Manager order</button>
      </div>
      {!byManager && <div className="order-highlight">
        <label htmlFor="seat-preview" className="sr-only">Highlight a manager</label>
        <select id="seat-preview" value={managers.indexOf(selected.manager)} onChange={e => {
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
          <select aria-label={row.manager.name + ' draft position'} value={index + 1} onChange={e => move(index, Number(e.target.value) - 1)}>
            {groups.map((_, i) => <option value={i + 1} key={i}>{i + 1}</option>)}
          </select>
          <div><strong>{row.manager.name}</strong><span>{row.seats.length === 1 ? 'Seat ' : 'Seats '}{seatList(row)}</span></div>
          <button type="button" aria-label={'Move ' + row.manager.name + ' up'} disabled={!index} onClick={() => move(index, index - 1)}><Arrow down={false} /></button>
          <button type="button" aria-label={'Move ' + row.manager.name + ' down'} disabled={index === groups.length - 1} onClick={() => move(index, index + 1)}><Arrow down /></button>
        </li>)}
      </ol>
    </> : <>
      <div className="order-instructions" role="status">
        {first ? <><span>Seat {first.number} · Choose a second seat.</span>
          <button type="button" className="link-button" onClick={() => setFirst(null)}>Cancel</button></>
          : <span>Select any two seats to swap their teams.</span>}
      </div>
      <div className="order-grid" role="group" aria-label="First-round draft seats">
        {seats.map(seat => <button type="button" key={seat.number} data-seat={seat.number}
          aria-label={seatText(seat)} aria-pressed={first?.number === seat.number}
          className={seat.manager.id === selected.manager.id ? 'highlighted' : ''}
          onClick={() => pick(seat)}>
          <b>{seat.number}</b>
          <strong>{seat.manager.name}</strong>
          <span>{teamLabel(seat)}</span>
        </button>)}
      </div>
    </>}
    <div className="order-result">
      <div className="order-feedback" role="status">{message || (custom ? 'Custom order' : 'Default order · Evenly spaced')}</div>
      <div className="order-actions">
        <button type="button" disabled={!history.length} onClick={undo}>Undo</button>
        <button type="button" disabled={!custom} onClick={reset}>Reset to default</button>
      </div>
    </div>
    <PickSchedule seating={seating} managerId={selected.manager.id} label={selected.manager.name + '’s picks'} />
    {plan && <div className="order-rehearsal">
      <button type="button" className="button secondary" disabled={!!first}
        onClick={() => onPractice({ order: plan, managerName: selected.manager.name })}>
        Practice as {selected.manager.name} <span aria-hidden="true">→</span>
      </button>
      <p className="order-note">{first ? 'Finish or cancel your swap first.' : 'Try this order privately before saving.'}</p>
    </div>}
    <p className="order-note">Each round reverses the order. Teams keep their managers and queues.</p>
  </div>;
}
