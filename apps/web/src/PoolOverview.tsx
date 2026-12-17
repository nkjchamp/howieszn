import { ArrowRight } from 'lucide-react';
import { draftPool, draftQueueKey, SLOTS, type LeagueState } from '@howieszn/domain';
import { Button, Panel } from './controls';
import { PickSchedule } from './PickSchedule';
import './pool-overview.css';

interface OverviewProps {
  state: LeagueState;
  viewerId: string;
  openPool?: () => void;
}

export function PoolOverview({ state, viewerId, openPool }: OverviewProps) {
  const mine = state.teams.filter(t => t.managerId === viewerId);
  if (!mine.length) return null;
  const { draft } = state;
  const total = mine.length * SLOTS.length;
  const drafted = draftPool(state, viewerId).length;
  const queued = draft.queues[draftQueueKey(state, mine[0].id)]?.length ?? 0;
  const seats = draft.order.flatMap((id, i) => mine.some(team => team.id === id) ? [i + 1] : []);
  return <Panel title="Your draft pool" className="pool-overview" accessory={openPool &&
    <Button variant="quiet" onClick={openPool}>View pool <ArrowRight size={15} aria-hidden="true" /></Button>}>
    <div className="pool-overview-body">
      <div className="pool-counts">
        <span><b>{drafted} / {total}</b> Drafted</span>
        <span><b>{queued}</b> Queued</span>
        <span><b>{mine.length}</b> {mine.length === 1 ? 'Team' : 'Teams'}</span>
      </div>
      <p>{mine.length === 1 ? 'Your six picks become your starting lineup.' :
        <>Draft all {total} players together. After the last pick, we’ll suggest {mine.length} teams of six. Swap players until the first playoff kickoff.</>}</p>
      <p className="pool-seats">{seats.length > 1 ? 'Your seats' : 'Your seat'} · {seats.join(', ')}</p>
      <PickSchedule seating={{ teams: state.teams, managers: state.managers, order: draft.order }}
        managerId={viewerId} picks={state.phase === 'draft' ? draft.picks : undefined}
        players={state.players} paused={draft.status === 'paused'} pooled />
    </div>
  </Panel>;
}
