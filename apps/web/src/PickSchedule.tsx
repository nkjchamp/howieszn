import type { Draft, DraftPick, LeagueRules, Player } from '@howieszn/domain';
import { useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Seating } from './draftOrderModel';
import { buildPickSchedule, personalTurn } from './pickScheduleModel';
import './pick-schedule.css';

interface Props {
  seating: Seating;
  managerId: string;
  picks?: readonly DraftPick[];
  players?: readonly Player[];
  label?: string;
  paused?: boolean;
  resolving?: boolean;
  rules: Partial<LeagueRules>;
  draft?: Draft;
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

export function PickSchedule({ seating, managerId, picks, players, label = 'My picks', paused, resolving, rules, draft }: Props) {
  const schedule = buildPickSchedule({ ...seating, rules, draft }, managerId, picks, players);
  const pooled = rules.draftDestination === 'pool';
  const details = useRef<HTMLDetailsElement>(null);
  const floating = picks !== undefined;
  useEffect(() => {
    if (!floating) return;
    const dismiss = (event: Event) => {
      const node = details.current;
      if (node?.open && event.target instanceof Node && !node.contains(event.target)) node.open = false;
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [floating]);
  if (!schedule) return null;
  const { total, backToBacks, next, rounds, width } = schedule;
  const status = paused ? 'Paused' : resolving ? 'Resolving pick…' : 'Your turn';
  let summary = total + ' picks';
  const cue = personalTurn(schedule, !!paused, !!resolving);
  if (cue) summary = cue.detail;
  else if (picks) summary += ' complete';
  else if (backToBacks) summary += ' · ' + backToBacks + (backToBacks === 1 ? ' back-to-back' : ' back-to-backs');

  return <details ref={details} className="pick-schedule" onToggle={event => showNextPick(event.currentTarget)}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !event.currentTarget.open) return;
      event.stopPropagation();
      event.currentTarget.open = false;
      event.currentTarget.querySelector('summary')?.focus();
    }}
    data-current={next?.away === 0 && !paused && !resolving}
    data-next={next?.away === 1 && !paused && !resolving}>
    <summary>
      <strong>{cue?.heading ? <><span className="sr-only">{label} · </span>{cue.heading}</> : label}</strong>
      <span>{summary}</span>
      <ChevronDown aria-hidden="true" size={16} />
    </summary>
    <div className="ps-rounds" tabIndex={0} role="region" aria-label={label + ' by round'}>
      {rounds.map(({ round, reverse, bench, turns }) => <div key={round}>
        <div className="ps-heading">
          <strong>Round {round}{bench && ' · Bench'}</strong><span>Seats {reverse ? width + ' → 1' : '1 → ' + width}</span>
        </div>
        <ol aria-label={'Round ' + round + ' picks'} role="list">
          {turns.map(({ overall, label: pickLabel, seat, teamLabel, current, result, consecutive }) => <li key={overall}
            aria-current={current ? 'step' : undefined} className={next?.overall === overall ? 'ps-next' : undefined}>
            <b><span className="sr-only">Pick </span>{pickLabel}</b>
            <span className="ps-overall"><span className="sr-only">Overall </span>#{overall}</span>
            <span>{pooled || (bench && rules.benchAllocation === 'manager') ? 'Seat ' + seat : teamLabel}</span>
            <span className="ps-detail">
              {result ?? (current ? status : pooled ? 'Draft pool' : bench && rules.benchAllocation === 'manager' ? 'Shared bench' : 'Seat ' + seat)}
              {consecutive && <strong>Back-to-back</strong>}
            </span>
          </li>)}
        </ol>
      </div>)}
    </div>
  </details>;
}
