import { useRef, useState } from 'react';
import type { SampleBoard, SampleGame, SampleResult, SeasonDraft } from '@howieszn/domain';
import { ArrowRightLeft, ChevronDown, ChevronRight, Trophy } from 'lucide-react';
import { Panel } from './controls';
import { bracketRace, controlRule } from './bracketRace';
import { stages } from './tournamentModel';

type Props = {
  board: SampleBoard;
  draft: SeasonDraft;
  results: SampleResult[];
  manager: string;
  memberId: string | null;
  busy: boolean;
  onOpen: (game: SampleGame) => void;
  onManager: (id: string) => void;
};

export function BracketTeams({ board, draft, results, manager, memberId, busy, onOpen, onManager }: Props) {
  const { schedule, history, managers, left } = bracketRace(draft, board, results, manager);
  const [view, setView] = useState<'active' | 'history' | 'transfers'>('active');
  const [expanded, setExpanded] = useState(false);
  const heading = useRef<HTMLSelectElement>(null);
  const active = managers.filter(m => m.left).length;
  const champ = board.champion?.memberId === manager;
  const name = (id: string) => draft.members.find(m => m.id === id)?.name;
  const changes = history.filter(r => r.game.reason === 'transfer');
  const panel = (view === 'active' && !left || view === 'transfers' && !changes.length) ? 'history' : view;
  function follow(id: string) {
    onManager(id);
    setView('active');
    setExpanded(false);
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'nearest' });
  }
  return <div className="sg-layout sg-field">
    <Panel className="sg-tracker" title={<span role="status">
      {champ ? <><Trophy size={17} aria-hidden /> Champion</> : !left ? 'Eliminated' : left + (left === 1 ? ' team left' : ' teams left')}
    </span>} accessory={
      <select ref={heading} aria-label="Manager" value={manager} onChange={e => follow(e.target.value)}>
        {draft.members.map(m => <option key={m.id} value={m.id}>{m.name}{m.id === memberId && ' · You'}</option>)}
      </select>
    }>
      <div className="sd-tabs sg-views" role="group" aria-label="Manager view">
        {!!left && <button type="button" aria-pressed={panel === 'active'} onClick={() => setView('active')}>
          {champ ? 'Champion' : 'In play'}
        </button>}
        <button type="button" aria-pressed={panel === 'history'} onClick={() => setView('history')}>
          Results <span>{history.length}</span>
        </button>
        {!!changes.length && <button type="button" aria-pressed={panel === 'transfers'} onClick={() => setView('transfers')}>
          Transfers <span>{changes.length}</span>
        </button>}
      </div>
      <div className="sg-schedule sg-owned">
        {panel === 'active' ? schedule.map(row => {
          const { teams, number, round, opponent, open } = row;
          const side = opponent && 'side' in opponent ? opponent.side : null;
          return <button key={number} type="button" disabled={busy} onClick={() => onOpen(open)}>
            <span>
              <small>{stages[round - 1]} · Game {number}</small>
              <b>{teams.map(t => t.name).join(' vs ')}</b>
              {side && <span>vs {side.name} · {name(side.memberId)}</span>}
              {opponent && 'awaiting' in opponent && <span>Awaiting {opponent.awaiting}</span>}
              <em>{controlRule(row)}</em>
            </span>
            <ChevronRight size={18} aria-hidden />
          </button>;
        }) : <>
          {!history.length && <p className="empty-state">Final scores and changes of control will appear here.</p>}
          {(panel === 'transfers' ? changes : history).map(({ game, number, winner, loser, outcome, score }) => {
            const caption = {
              took: 'Took ' + winner.name + ' from ' + name(winner.memberId),
              gave: 'Lost ' + winner.name + ' to ' + name(game.ownerId!),
              out: loser.name + ' eliminated',
              kept: 'Kept ' + winner.name + (game.reason === 'push' ? ' · Push' : ''),
              both: 'Kept ' + winner.name + ' · Same manager',
              slot: winner.name + ' fills the slot',
            }[outcome];
            return <button key={game.id} type="button" disabled={busy} onClick={() => onOpen(game)}>
              <span>
                <small>{number ? stages[game.round - 1] + ' · Game ' + number : 'Play-in · ' + winner.detail}</small>
                <b>{game.reason === 'transfer' && <ArrowRightLeft size={14} aria-hidden />} {caption}</b>
                <span>{winner.name} beat {loser.name} {score}</span>
              </span>
              <ChevronRight size={18} aria-hidden />
            </button>;
          })}
        </>}
      </div>
    </Panel>
    <aside className="panel sg-race">
      <div className="panel-heading"><h2>Managers</h2><span className="small">{active} of {managers.length} left</span></div>
      <button type="button" className="sg-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <strong>Managers</strong><span>{active} of {managers.length} left</span><ChevronDown size={16} aria-hidden />
      </button>
      <div className="sg-rankings" data-expanded={expanded}>
        <div className="sg-rank"><span>Manager</span><span>Takeovers</span><span>Left</span></div>
        {managers.map(m => <button key={m.id} type="button" className="sg-rank" aria-pressed={m.id === manager} onClick={() => follow(m.id)}
          aria-label={m.name + (m.id === memberId ? ' · You' : '') + ' · ' + m.takeovers +
            (m.takeovers === 1 ? ' takeover · ' : ' takeovers · ') + m.left + (m.left === 1 ? ' team left' : ' teams left')}>
          <span>{m.name}{m.id === memberId && ' · You'}</span><span>{m.takeovers}</span><b>{m.left}</b>
        </button>)}
      </div>
    </aside>
  </div>;
}
