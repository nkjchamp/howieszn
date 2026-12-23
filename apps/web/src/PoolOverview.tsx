import { ArrowRight } from 'lucide-react';
import { benchSpots, draftLayout, draftPool, draftQueueKey, draftRounds, type LeagueState } from '@howieszn/domain';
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
  const reserves = benchSpots(state.rules);
  const total = mine.length * draftRounds(state.rules);
  const drafted = draftPool(state, viewerId).length;
  const queued = draft.queues[draftQueueKey(state, mine[0].id)]?.length ?? 0;
  const seats = draftLayout(state).order.flatMap((id, i) => mine.some(team => team.id === id) ? [i + 1] : []);
  return <Panel title="Your draft pool" className="pool-overview" accessory={openPool &&
    <Button variant="quiet" onClick={openPool}>View pool <ArrowRight size={15} aria-hidden="true" /></Button>}>
    <div className="pool-overview-body">
      <div className="pool-counts">
        <span><b>{drafted} / {total}</b> Drafted</span>
        <span><b>{queued}</b> Queued</span>
        <span><b>{mine.length}</b> {mine.length === 1 ? 'Team' : 'Teams'}</span>
      </div>
      <p>{mine.length === 1 ? 'Your first six picks become your starting lineup.' :
        <>Draft all {total} players together. We’ll suggest {mine.length} teams after the last pick. Swap players until the first {state.liveWeek ? 'Week 16' : 'playoff'} kickoff.</>}
        {reserves > 0 && <> Each team gets {reserves} {reserves === 1 ? 'bench spot' : 'bench spots'} for any position. Only starters score.</>}</p>
      <p className="pool-seats">{seats.length > 1 ? 'Your seats' : 'Your seat'} · {seats.join(', ')}</p>
      <PickSchedule seating={{ teams: state.teams, managers: state.managers, order: draft.order }}
        managerId={viewerId} picks={state.phase === 'draft' ? draft.picks : undefined}
        players={state.players} paused={draft.status === 'paused'} rules={state.rules} draft={draft} />
    </div>
  </Panel>;
}
