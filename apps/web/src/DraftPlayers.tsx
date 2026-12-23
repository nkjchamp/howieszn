import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown, Info, Plus, Star } from 'lucide-react';
import { openerCaution, openerLabel } from './draftResearchModel';
import { type WildCardMatchup, nextDraftSort, sortDraftPlayers, type DraftSort, type DraftSortKey } from '@howieszn/client';
import type { DraftPick, DraftRates, LeagueRules, Player } from '@howieszn/domain';
import { Button, Modal, PositionBadge } from './controls';
import { ScoringReview } from './SetupScoring';
import { pickLabel } from './pickScheduleModel';

const headers = {
  rank: ['Rank', 'draft rank'], player: ['Player', 'player name'], position: ['Pos', 'position'],
  team: ['NFL', 'NFL team'], fppg: ['FPPG', 'fantasy points per game'],
  queue: ['Queue', 'queue priority'], pick: ['Pick', 'draft pick'],
} as const;
const columns = ['rank', 'player', 'position', 'team', 'fppg'] as const;

export function RateInfo({ basis, rules }: { basis: DraftRates['basis']; rules: LeagueRules }) {
  const [open, setOpen] = useState(false);
  const label = basis === 'league' ? 'League FPPG' : 'About FPPG';
  return <>
    <button type="button" className="dr-rate-info" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {label} <Info size={14} aria-hidden="true" />
    </button>
    {open && <Modal title="Fantasy points per game" onClose={() => setOpen(false)}>
      <div className="modal-body dr-rate-help">
        <p><strong>FPPG</strong> is the average points a player earned per regular-season game using your league’s saved scoring rules.</p>
        <ScoringReview rules={rules} draft />
        <p>A dash means we don’t have enough stats to calculate that player’s average. Games with zero points still count.</p>
        {basis === 'league' && <p><strong>Rank</strong> uses season totals with full PPR for offense. Sorting by FPPG leaves your queue and autopick order unchanged.</p>}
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
  openers: ReadonlyMap<string, WildCardMatchup>;
  favorites: readonly string[];
  rehearsal?: boolean;
  filterKey: string;
  emptyHint: string;
  selectPlayer: (id: string) => void;
  toggleQueue: (id: string) => void;
};

export function DraftPlayers({ players, picks, queue, queueLabel, queueWritable, poolHistory, width, rates,
  selectedId, openers, favorites, rehearsal, filterKey, emptyHint, selectPlayer, toggleQueue }: Props) {
  const scroll = useRef<HTMLDivElement>(null);
  const [sort, setSort] = useState<DraftSort>({ key: 'rank', direction: 'ascending' });
  // Surface the best matches after a filter change. Keep the reader's place on live picks.
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [filterKey, sort]);
  const sorted = sortDraftPlayers(players, sort, { rates, queue, picks });
  const taken = new Map(picks.map(pick => [pick.playerId, pick.index]));
  const personal = new Map(favorites.map((id, i) => [id, i + 1]));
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
      <button type="button" title={'Sort by ' + description + ', ' + direction} onClick={() => setSort(next)}>
        {label}<Icon size={12} strokeWidth={2.5} aria-hidden="true" />
      </button>
    </th>;
  }

  return <div className="dr-player-scroll" ref={scroll}>
    <table className="player-table" aria-label={poolHistory ? 'Drafted players' : 'Draft players'}>
      <thead><tr>{columns.map(header)}{header(poolHistory ? 'pick' : 'queue')}</tr></thead>
      <tbody>{sorted.map(player => {
        const priority = queued.get(player.id);
        const opener = openers.get(player.nflTeam);
        const rank = personal.get(player.id);
        const pick = taken.get(player.id);
        const rate = rates.get(player.id);
        return <tr key={player.id} className={selectedId === player.id ? 'selected' : ''}>
          <td>{player.rank}</td>
          <td>
            <button type="button" className="player-name" onClick={() => selectPlayer(player.id)}>{player.name}</button>
            <span className="dr-form-line">
              {rank && <span aria-label={'My rank ' + rank} className="pr-favorite"><Star size={11} fill="currentColor" aria-hidden />{rank}</span>}
              {opener && <span title={openerCaution(opener) ?? (opener.liveWeek ? 'Week 16 opponent' : 'Wild Card opponent')} className={openerCaution(opener) ? 'pr-caution' : ''}>{openerLabel(opener)}</span>}
              {player.inactive && <span>{rehearsal ? 'Inactive' : 'Last game inactive'}</span>}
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
