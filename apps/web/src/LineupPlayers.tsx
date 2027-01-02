import { useEffect, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import {
  SEASON_WEEKS, SLOTS, lineupOwners, lineupRoster, pickupLineup,
  type Player, type SeasonDraft, type SeasonDraftCommand,
} from '@howieszn/domain';
import { Button, Modal, Panel } from './controls';
import { recentPoints } from './lineupCompare';

type Props = {
  draft: SeasonDraft; memberId: string | null; busy: boolean;
  onCommand: (cmd: SeasonDraftCommand) => void; onTeam: () => void;
};
type Review = { revision: number; incoming: Player; dropId: string; memberId: string };
const positions = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];
const slotOf = (lineup: Record<string, string>, id: string) => SLOTS.find(s => lineup[s] === id) ?? 'Bench';

export function LineupPlayers({ draft, memberId, busy, onCommand, onTeam }: Props) {
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState('');
  const [review, setReview] = useState<Review>();
  const [policy, setPolicy] = useState<number>();
  const [submitted, setSubmitted] = useState<Review & { index: number }>();
  const notice = useRef<HTMLDivElement>(null);
  const { revision } = draft;
  const { weeks, lineups, transactions = [] } = draft.lineupSeason!;
  const week = weeks.length + 1, finished = week > SEASON_WEEKS;
  const free = draft.pickups === 'free';
  const toggle = free ? 'Turn off pickups' : 'Turn on pickups';
  const owners = lineupOwners(draft);
  const players = draft.assets.flatMap(a => a.player ?? []);
  const names = new Map(players.map(p => [p.id, p.name]));
  const points = recentPoints(draft);
  const needle = query.trim().toLowerCase();
  const results = players.filter(p => !owners.has(p.id) && (!position || p.position === position)
    && (p.name + ' ' + p.nflTeam).toLowerCase().includes(needle))
    .sort((a, b) => (points.average(b) ?? -Infinity) - (points.average(a) ?? -Infinity) || a.rank - b.rank);

  const saved = submitted && transactions[submitted.index];
  const confirmed = submitted && saved && revision > submitted.revision && memberId === submitted.memberId &&
    saved.memberId === memberId && saved.addId === submitted.incoming.id && saved.dropId === submitted.dropId;
  useEffect(() => {
    if (confirmed) notice.current?.focus();
  }, [confirmed]);
  const stale = review && (review.revision !== revision || review.memberId !== memberId);
  const choices = review && !stale ? lineupRoster(draft, review.memberId).map(p => ({
    p, slot: slotOf(lineups[review.memberId], p.id),
    next: pickupLineup(draft, { week, memberId: review.memberId, addId: review.incoming.id, dropId: p.id }),
  })).sort((a, b) => Number(b.slot === 'Bench') - Number(a.slot === 'Bench')) : [];
  const drop = choices.find(c => c.p.id === review?.dropId);
  const next = drop?.next;

  return <div className="sg-layout ls-layout">
    <Panel title="Free agents" accessory={<span className="sg-note">{finished ? 'Season complete'
      : 'Week ' + week + (free ? ' · Immediate pickups' : ' · Pickups off')}</span>}>
      {confirmed && <div className="ls-confirm" role="status" tabIndex={-1} ref={notice}>
        <strong className="ls-updated"><Check size={16} aria-hidden />
          Added {submitted.incoming.name} and dropped {names.get(submitted.dropId)}.
        </strong>
        <button className="ls-jump" onClick={onTeam}>View team</button>
      </div>}
      {!finished && !memberId && <div className="ls-actions">
        <span className="sg-note">{free ? 'Only managers can change their rosters.' : 'Rosters are locked for pickups.'}</span>
        <Button disabled={busy} onClick={() => setPolicy(revision)} aria-haspopup="dialog">{toggle}</Button>
      </div>}
      <div className="ls-search">
        <input type="search" placeholder="Search" aria-label="Search players or teams" value={query}
          onChange={e => setQuery(e.target.value)} />
        <select value={position} aria-label="Position" onChange={e => setPosition(e.target.value)}>
          <option value="">Position</option>
          {positions.map(pos => <option key={pos}>{pos}</option>)}
        </select>
      </div>
      <h3 className="ls-bench" role="status">{results.length} available · {points.span}</h3>
      {results.length ? <div className="ls-market" role="region" aria-label="Available players" tabIndex={0}
        key={position + ':' + needle}>
        {results.map(p => <div className="ls-agent" key={p.id}>
          <div><strong>{p.name}</strong><small>{p.position} · {p.nflTeam}</small></div>
          <b>{points.label(p)}</b>
          {!finished && memberId && free && <Button disabled={busy} aria-haspopup="dialog" aria-label={'Add ' + p.name}
            onClick={() => { setSubmitted(undefined); setReview({ revision, memberId, incoming: p, dropId: '' }); }}>
            <Plus size={16} aria-hidden />Add
          </Button>}
        </div>)}
      </div> : <div className="ls-actions"><span>No players match.</span>
        <Button onClick={() => { setQuery(''); setPosition(''); }}>Clear filters</Button></div>}
    </Panel>
    <Panel title="League activity" accessory={<span className="sg-note">Add / drop</span>}>
      {transactions.length ? <div className="ls-market" role="region" aria-label="Recent pickups" tabIndex={0}>
        {transactions.slice().reverse().map((move, i) => <div key={transactions.length - i} className="ls-move">
          <small>Week {move.week} · {draft.members.find(m => m.id === move.memberId)?.name}</small>
          <div><b>Added</b> {names.get(move.addId)}</div>
          <div><b>Dropped</b> {names.get(move.dropId)}</div>
        </div>)}
      </div> : <p className="ls-move sg-note">No pickups yet.</p>}
    </Panel>
    {review && <Modal title="Review pickup" className="ld-modal" onClose={() => setReview(undefined)}>
      <div className="modal-body sd-fields">
        {stale ? <p role="alert">The league changed. Check availability and review your pickup again.</p> : <>
          <div><b>Add {review.incoming.name}</b>
            <p className="sg-note">{review.incoming.position} · {review.incoming.nflTeam} · {points.label(review.incoming)}</p>
          </div>
          <label>Drop player
            <select value={review.dropId} onChange={e => setReview({ ...review, dropId: e.target.value })}>
              <option value="">Choose a player</option>
              {choices.map(({ p, slot, next }) => <option key={p.id} value={p.id} disabled={!next}>
                {slot} · {p.name}{!next && ' · Required starter'}
              </option>)}
            </select>
          </label>
          {drop && <p className="small">{drop.p.position} · {drop.p.nflTeam} · {points.label(drop.p)}</p>}
          {next && drop && <div className="ls-preview" aria-live="polite">
            <b>Week {week} lineup</b>
            <p>{review.incoming.name} → {slotOf(next, review.incoming.id)}</p>
            {choices.map(({ p, slot }) => {
              const to = slotOf(next, p.id);
              return p.id !== drop.p.id && slot !== to && <p key={p.id}>{p.name} · {slot} → {to}</p>;
            })}
          </div>}
          <p className="small">{drop?.p.name ?? 'Your dropped player'} becomes available to everyone immediately.</p>
        </>}
      </div>
      <div className="modal-actions">
        <Button onClick={() => setReview(undefined)}>Cancel</Button>
        <Button variant="primary" disabled={busy || !next} onClick={() => {
          setSubmitted({ ...review, index: transactions.length });
          setReview(undefined);
          onCommand({ type: 'pickup', revision: review.revision, memberId: review.memberId,
            week, addId: review.incoming.id, dropId: review.dropId });
        }}>Confirm pickup</Button>
      </div>
    </Modal>}
    {policy !== undefined && <Modal title="Free agency" className="ld-modal" onClose={() => setPolicy(undefined)}>
      <div className="modal-body">
        {policy !== revision ? <p role="alert">The league changed. Review the latest settings first.</p>
          : <p>{free ? 'Stop new pickups for everyone. Existing rosters and scores stay the same.'
            : 'Managers can add and drop players immediately. Dropped players are available to everyone right away.'}</p>}
      </div>
      <div className="modal-actions">
        <Button onClick={() => setPolicy(undefined)}>Cancel</Button>
        <Button variant="primary" disabled={busy || policy !== revision || !!memberId} onClick={() => {
          setPolicy(undefined);
          onCommand({ type: 'pickup-policy', revision: policy, week, pickups: free ? 'off' : 'free' });
        }}>{toggle}</Button>
      </div>
    </Modal>}
  </div>;
}
