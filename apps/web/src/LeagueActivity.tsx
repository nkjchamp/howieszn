import { useMemo, useState } from 'react';
import { ArrowRight, ChevronRight, Flag, ListOrdered, Trophy, UsersRound } from 'lucide-react';
import type { LeagueState } from '@howieszn/domain';
import { Button, Modal, Panel } from './controls';
import { leagueActivity, type ActivityItem, type ActivityKind } from './leagueActivityModel';
import './league-activity.css';

const icons = { Draft: ListOrdered, Lineups: UsersRound, Results: Trophy, League: Flag };
const format = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
type Open = (game: { round: number; number: number }) => void;

function Entries({ items, onGame }: { items: ActivityItem[]; onGame?: Open }) {
  return <ol className="la-list">
    {items.map(({ id, kind, at, title, detail, game }) => {
      const Icon = icons[kind];
      const content = <>
        <Icon size={17} aria-hidden />
        <span>
          <span>{kind} · <time dateTime={new Date(at).toISOString()}>{format.format(at)}</time></span>
          <strong>{title}</strong>
          {detail && <span>{detail}</span>}
        </span>
      </>;
      return <li key={id}>{game && onGame ?
        <button type="button" onClick={() => onGame(game)}>{content}<ChevronRight size={16} aria-hidden /></button>
        : <div>{content}</div>}</li>;
    })}
  </ol>;
}

function Timeline({ items, onGame, close, rehearsal }: {
  items: ActivityItem[]; onGame?: Open; close: () => void; rehearsal?: boolean;
}) {
  const [filter, setFilter] = useState<ActivityKind | 'All'>('All');
  const [count, setCount] = useState(24);
  const filtered = filter === 'All' ? items : items.filter(item => item.kind === filter);
  return <Modal className="la-timeline" title="League activity" onClose={close}>
    <div className="la-filter" role="group" aria-label="Filter activity">
      {(['All', 'Draft', 'Lineups', 'Results', 'League'] as const).map(kind =>
        <button type="button" key={kind} aria-pressed={filter === kind}
          onClick={() => { setFilter(kind); setCount(24); }}>{kind}</button>)}
    </div>
    <div key={filter} className="la-scroll" tabIndex={0} role="region" aria-label="League events">
      {rehearsal && <p>Rehearsal · Simulated games</p>}
      {filtered.length ? <Entries items={filtered.slice(0, count)} onGame={onGame && (game => { close(); onGame(game); })} /> :
        <p>No updates in this category yet.</p>}
      {filtered.length > count && <Button onClick={() => setCount(count + 24)}>Show earlier activity</Button>}
    </div>
  </Modal>;
}

export function LeagueActivity({ state, onGame }: { state: LeagueState; onGame?: Open }) {
  const [open, setOpen] = useState(false);
  const items = useMemo(() => leagueActivity(state), [state]);
  if (!items.length) return null;
  return <Panel className="la-panel" title="League activity" accessory={
    <Button variant="quiet" aria-haspopup="dialog" onClick={() => setOpen(true)}>View all <ArrowRight size={15} aria-hidden /></Button>
  }>
    <Entries items={items.slice(0, 3)} onGame={onGame} />
    {open && <Timeline items={items} onGame={onGame} close={() => setOpen(false)} rehearsal={state.rehearsal} />}
  </Panel>;
}
