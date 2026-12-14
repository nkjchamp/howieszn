import type { DraftPick, Player } from '@howieszn/domain';
import type { Seating } from './draftOrderModel';
import { buildPickSchedule } from './pickScheduleModel';
import './pick-schedule.css';

interface Props {
  seating: Seating;
  managerId: string;
  picks?: readonly DraftPick[];
  players?: readonly Player[];
  label?: string;
  paused?: boolean;
  resolving?: boolean;
}

// When a manager opens the schedule mid-draft, show their upcoming pick
// without moving the page or interrupting someone reading earlier rounds.
function showNextPick(node: HTMLDetailsElement) {
  if (!node.open) return;
  const list = node.querySelector<HTMLElement>('.ps-rounds');
  const next = list?.querySelector<HTMLElement>('.ps-next');
  if (!list) return;
  list.scrollTop = 0;
  if (next && next.getBoundingClientRect().bottom > list.getBoundingClientRect().bottom) {
    list.scrollTop = next.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 3;
  }
}

export function PickSchedule({ seating, managerId, picks, players, label = 'My picks', paused, resolving }: Props) {
  const schedule = buildPickSchedule(seating, managerId, picks, players);
  if (!schedule) return null;
  const { total, backToBacks, next, rounds } = schedule;
  const status = paused ? 'Paused' : resolving ? 'Resolving pick…' : 'Your turn';
  let summary = total + ' picks';
  if (next) {
    const wait = next.away === 1 ? '1 pick away' : next.away + ' picks away';
    summary = '#' + next.overall + ' · ' + (next.away ? wait : status);
  } else if (picks) summary += ' complete';
  else if (backToBacks) summary += ' · ' + backToBacks + (backToBacks === 1 ? ' back-to-back' : ' back-to-backs');

  return <details className="pick-schedule" onToggle={event => showNextPick(event.currentTarget)}
    data-current={next?.away === 0 && !paused && !resolving}>
    <summary>
      <strong>{label}</strong>
      <span>{summary}</span>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </summary>
    <div className="ps-rounds" tabIndex={0} role="region" aria-label={label + ' by round'}>
      {rounds.map(({ round, reverse, turns }) => <div key={round}>
        <div className="ps-heading">
          <strong>Round {round}</strong><span>Seats {reverse ? '16 → 1' : '1 → 16'}</span>
        </div>
        <ol aria-label={'Round ' + round + ' picks'} role="list">
          {turns.map(({ overall, label: pickLabel, seat, teamLabel, current, result, consecutive }) => <li key={overall}
            aria-current={current ? 'step' : undefined} className={next?.overall === overall ? 'ps-next' : undefined}>
            <b><span className="sr-only">Pick </span>{pickLabel}</b>
            <span className="ps-overall"><span className="sr-only">Overall </span>#{overall}</span>
            <span>{teamLabel}</span>
            <span className="ps-detail">
              {result ?? (current ? status : 'Seat ' + seat)}
              {consecutive && <strong>Back-to-back</strong>}
            </span>
          </li>)}
        </ol>
      </div>)}
    </div>
  </details>;
}
