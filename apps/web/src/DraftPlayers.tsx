import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown, Info, Plus } from 'lucide-react';
import { nextDraftSort, sortDraftPlayers, type DraftSort, type DraftSortKey } from '@howieszn/client';
import type { DraftPick, DraftRates, Player } from '@howieszn/domain';
import { Button, Modal, PositionBadge } from './controls';
import { pickLabel } from './pickScheduleModel';

const headers = {
  rank: ['Rank', 'draft rank'], player: ['Player', 'player name'], position: ['Pos', 'position'],
  team: ['NFL', 'NFL team'], fppg: ['FPPG', 'fantasy points per game'],
  queue: ['Queue', 'queue priority'], pick: ['Pick', 'draft pick'],
} as const;
const columns = ['rank', 'player', 'position', 'team', 'fppg'] as const;

export function RateInfo({ basis, reason }: DraftRates) {
  const [open, setOpen] = useState(false);
  const label = basis === 'league' ? 'League FPPG' : basis === 'reference' ? 'Reference FPPG' : 'About FPPG';
  return <>
    <button type="button" className="dr-rate-info" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {label} <Info size={14} aria-hidden="true" />
    </button>
    {open && <Modal title="Fantasy points per game" onClose={() => setOpen(false)}>
      <div className="modal-body dr-rate-help">
        <p><strong>FPPG</strong> is regular-season fantasy points divided by games played. A dash means there’s no recorded average.</p>
        {basis === 'league' && <p>These averages use your league’s scoring rules, including position overrides.</p>}
        {basis === 'missing' && <p>This player pool has no regular-season stats. NFL leagues show averages when stats are available.</p>}
        {basis === 'reference' && <p>{reason === 'winBonus'
          ? 'Season totals can’t tell us who earned a team win bonus.'
          : reason === 'wholeYards' ? 'Season totals can’t reproduce whole-point yardage scoring for individual games.'
          : 'This field lacks the stats needed to apply your league rules.'} Everyone in this table uses the same reference scoring.</p>}
        {basis !== 'missing' && <p><strong>Rank</strong> uses season totals with full PPR for offense. That means one point per reception. Inactive players follow active players.</p>}
        {basis === 'reference' && <p>Reference FPPG uses that same full PPR scoring. Kickers earn one per extra point and three per field goal. Defenses earn one per sack, two per interception and six per touchdown.</p>}
        <p>Sorting changes only your view. Autopick still checks your queue first, then draft rank.</p>
      </div>
      <div className="modal-actions"><Button variant="primary" onClick={() => setOpen(false)}>Done</Button></div>
    </Modal>}
  </>;
}

type Props = {
  players: Player[];
  picks: DraftPick[];
  queue: string[];
  queueLabel: string;
  queueWritable: boolean;
  poolHistory: boolean;
  width: number;
  rates: ReadonlyMap<string, number>;
  selectedId: string;
  bye: Set<string>;
  emptyHint: string;
  selectPlayer: (id: string) => void;
  toggleQueue: (id: string) => void;
};

export function DraftPlayers({ players, picks, queue, queueLabel, queueWritable, poolHistory, width, rates,
  selectedId, bye, emptyHint, selectPlayer, toggleQueue }: Props) {
  const scroll = useRef<HTMLDivElement>(null);
  const [sort, setSort] = useState<DraftSort>({ key: 'rank', direction: 'ascending' });
  const sorted = sortDraftPlayers(players, sort, { rates, queue, picks });
  const taken = new Map(picks.map(pick => [pick.playerId, pick.index]));
  const queued = new Map(queue.map((id, i) => [id, i + 1]));
  function header(key: DraftSortKey) {
    const [label, description] = headers[key];
    const active = key === sort.key;
    const Icon = !active ? ChevronsUpDown : sort.direction === 'ascending' ? ArrowUp : ArrowDown;
    const next = nextDraftSort(sort, key);
    const direction = key === 'queue'
      ? next.direction === 'ascending' ? 'queued first' : 'unqueued first'
      : next.direction;
    return <th key={key} scope="col" className={'dr-col-' + key} aria-sort={active ? sort.direction : undefined}>
      <button type="button" title={'Sort by ' + description + ', ' + direction} onClick={() => {
        setSort(next);
        if (scroll.current) scroll.current.scrollTop = 0;
      }}>
        {label}<Icon size={12} strokeWidth={2.5} aria-hidden="true" />
      </button>
    </th>;
  }

  return <div className="dr-player-scroll" ref={scroll}>
    <table className="player-table" aria-label={poolHistory ? 'Drafted players' : 'Draft players'}>
      <thead><tr>{columns.map(header)}{header(poolHistory ? 'pick' : 'queue')}</tr></thead>
      <tbody>{sorted.map(player => {
        const priority = queued.get(player.id);
        const pick = taken.get(player.id);
        const rate = rates.get(player.id);
        return <tr key={player.id} className={selectedId === player.id ? 'selected' : ''}>
          <td>{player.rank}</td>
          <td>
            <button type="button" className="player-name" onClick={() => selectPlayer(player.id)}>{player.name}</button>
            <span className="dr-form-line">
              {bye.has(player.nflTeam) && <span>Bye</span>}
              {player.inactive && <span>Last game inactive</span>}
              {pick != null && !poolHistory && <span className="taken">Drafted</span>}
            </span>
          </td>
          <td><PositionBadge position={player.position} /></td>
          <td>{player.nflTeam}</td>
          <td className="dr-rate">{rate == null ? <span aria-label="No average" className="dr-no-rate">—</span> : rate.toFixed(1)}</td>
          <td>
            {poolHistory ? pick != null && pickLabel(pick, width) :
              <button type="button" className="queue-button" disabled={!queueWritable || pick != null} aria-pressed={!!priority}
                title={priority ? 'Remove from queue · Priority ' + priority : 'Add to queue'}
                aria-label={priority ? 'Remove ' + player.name + ' for ' + queueLabel + ', queue position ' + priority
                  : 'Queue ' + player.name + ' for ' + queueLabel}
                onClick={() => toggleQueue(player.id)}>
                {priority ?? <Plus size={17} aria-hidden="true" />}
              </button>}
          </td>
        </tr>;
      })}</tbody>
    </table>
    {!sorted.length && <div className="empty-state"><b>No players found.</b><p>{emptyHint}</p></div>}
  </div>;
}
