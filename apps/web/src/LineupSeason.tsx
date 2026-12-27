import { useRef, useState } from 'react';
import {
  SEASON_WEEKS, SLOTS, lineupRoster, sampleBoard, scoreFixturePerformance, swappedLineup, weeklyStats,
  type Player, type SeasonDraft, type SeasonDraftCommand,
} from '@howieszn/domain';
import { ArrowUpDown, Check, ChevronDown } from 'lucide-react';
import { Button, Modal, Panel } from './controls';
import { Standings } from './SampleGames';
import './lineupSeason.css';

type Props = {
  draft: SeasonDraft;
  memberId: string | null;
  busy: boolean;
  solo: boolean;
  onCommand: (command: SeasonDraftCommand) => void;
};

function Performance({ player, week, points }: { player: Player; week: number; points: number }) {
  const score = scoreFixturePerformance(player, weeklyStats(player, week));
  // Saved scores win if a later fixture or scoring revision changes the breakdown.
  if (score.total !== points || !score.parts.length) return <b>{points.toFixed(2)}</b>;
  return <details className="ls-points">
    <summary aria-label={player.name + ' scored ' + points.toFixed(2) + ' points. Show scoring breakdown'}>
      {points.toFixed(2)} <ChevronDown size={16} aria-hidden />
    </summary>
    {score.parts.map(part => <span key={part.key}>
      <span>{part.label} · {part.raw}</span><b>{part.points.toFixed(2)}</b>
    </span>)}
  </details>;
}

export function LineupSeason({ draft, memberId, busy, solo, onCommand }: Props) {
  const { lineups, weeks } = draft.lineupSeason!;
  const open = weeks.length + 1;
  const [week, setWeek] = useState(Math.min(open, SEASON_WEEKS));
  const [team, setTeam] = useState(memberId ?? draft.members[0].id);
  const [action, setAction] = useState<{ revision: number; reserve?: Player }>();
  const focus = useRef<HTMLDivElement>(null);
  const board = sampleBoard(draft, [], 'outright');
  const schedule = board.games.filter(g => g.round === week);
  const game = schedule.find(g => g.home.id === team || g.away?.id === team)!;
  const sides = [game.home, game.away];
  const winner = sides.find(s => s?.id === game.winnerId);
  const margin = game.result && Math.abs(game.result.homeScore - game.result.awayScore).toFixed(2);
  const final = weeks[week - 1];
  const lineup = final?.lineups[team] ?? lineups[team];
  const roster = lineupRoster(draft, team);
  const starters = SLOTS.map(slot => roster.find(p => p.id === lineup[slot])!);
  const bench = roster.filter(p => !starters.includes(p));
  const active = week === open;
  const reserveButton = useRef<HTMLButtonElement>(null);
  const editing = active && team === memberId;
  const simulate = active && (solo || memberId === null);
  const reserve = action?.reserve;
  const { revision } = draft;
  const close = () => setAction(undefined);
  const select = (id: string) => {
    setTeam(id);
    focus.current?.focus({ preventScroll: true });
    focus.current?.scrollIntoView({ block: 'start' });
  };

  function row(player: Player, slot: string) {
    return <div key={player.id} className="ls-player">
      <span className="ls-slot">{slot}</span>
      <span><strong>{player.name}</strong><small>{player.position} · {player.nflTeam}</small></span>
      {final && <Performance player={player} week={week} points={final.scores[player.id]} />}
      {editing && slot === 'BN' && <Button ref={player === bench[0] ? reserveButton : undefined} aria-label={'Start ' + player.name} disabled={busy}
        onClick={() => setAction({ revision, reserve: player })}><ArrowUpDown size={15} aria-hidden />Start</Button>}
    </div>;
  }

  return <div className="sg-layout ls-layout">
    <div className="panel sg-match" tabIndex={-1} ref={focus}>
      <div className="sg-score">
        <div className="sg-heading">
          <h2>Week {week}</h2>
          <span>{final ? 'Final' : active ? 'Lineups open' : 'Upcoming'} · Half PPR</span>
        </div>
        {sides.map(s => s ? <div className="sg-team" key={s.id}>
          <div><strong>{s.name}</strong>
            <span>{s.id === memberId ? 'Your team' : s.id === game.home.id ? 'Home' : 'Away'}</span>
          </div>
          {final && <b className={game.winnerId === s.id ? 'sg-won' : ''}>
            {game.winnerId === s.id && <Check size={18} aria-label="Won" />}
            {final.totals[s.id].toFixed(2)}
          </b>}
        </div> : <div className="sg-team" key="bye"><span>Bye · No change to the standings</span></div>)}
      </div>
      <div className="ls-actions">
        <select aria-label="Week" value={week} disabled={busy} onChange={e => setWeek(Number(e.target.value))}>
          {Array.from({ length: SEASON_WEEKS }, (_, i) => <option key={i} value={i + 1}>Week {i + 1}
            {i < weeks.length ? ' · Final' : i + 1 === open ? ' · Open' : ''}</option>)}
        </select>
        {simulate && <Button variant="primary" disabled={busy} onClick={() => setAction({ revision })}>
          Simulate week {week}
        </Button>}
        {!active && open <= SEASON_WEEKS && <Button variant="primary" disabled={busy}
          onClick={() => { setWeek(open); setTeam(memberId ?? team); }}>
          {memberId ? 'Set week ' + open + ' lineup' : 'Go to week ' + open}
        </Button>}
        {open > SEASON_WEEKS && <b>All 14 weeks complete</b>}
      </div>
      <p className="sg-note ls-note" role="status">
        {winner && <b>{winner.name} won by {margin} points. </b>}
        {game.reason === 'tie' && 'Tie game. '}
        {final ? 'Select a score to see the simulated stats. Only the six starters count.'
          : !active ? 'Projected lineup. Changes carry over until this week opens.'
          : editing ? <><button type="button" className="ls-jump" disabled={busy} onClick={() => {
            reserveButton.current?.focus();
            reserveButton.current?.scrollIntoView({ block: 'center' });
          }}>Choose a reserve</button> to change your six starters. Changes carry into next week.</>
          : 'Managers can adjust their own lineups until this week locks.'}
        {active && !simulate && ' The commissioner simulates the week for everyone.'}
      </p>
      <div className="sd-tabs ls-tabs" role="group" aria-label="View lineup">
        {sides.map(s => s && <button key={s.id} type="button" aria-pressed={s.id === team} disabled={busy}
            onClick={() => setTeam(s.id)}>{s.id === memberId ? 'My lineup' : s.name}</button>)}
      </div>
      <div key={team + week}>
        {starters.map((player, i) => row(player, SLOTS[i]))}
        <h3 className="ls-bench">Bench · Excluded from score</h3>
        {bench.map(player => row(player, 'BN'))}
      </div>
    </div>
    <div className="ls-side">
      <Panel title={'Week ' + week + ' schedule'}>
        <div className="sg-schedule" role="group" aria-label={'Week ' + week + ' games'}>
          {schedule.map(g => <button key={g.id} type="button" aria-pressed={g.id === game.id}
            disabled={busy} onClick={() => select(g.away?.id === memberId ? memberId : g.home.id)}>
            <span>{[g.home, g.away].map((s,i) => <span key={i}>
              <b>{s?.name ?? 'Bye'}{s?.id === memberId && ' · You'}</b>
              {g.result && <strong>{(i ? g.result.awayScore : g.result.homeScore).toFixed(2)}</strong>}
            </span>)}</span>
            <small>{g.result ? 'Final' : !g.away ? 'Bye' : active ? 'Open' : 'Upcoming'}</small>
          </button>)}
        </div>
      </Panel>
      <Standings board={board} draft={draft} memberId={memberId} />
      <p className="sg-note">Standings use win percentage, then points scored. Ties count as half a win. Byes are excluded.</p>
    </div>

    {action && <Modal title={reserve ? 'Start ' + reserve.name : 'Simulate week ' + week + '?'} onClose={close}>
      {revision !== action.revision ? <div className="modal-body" role="alert">
        The season changed. Close this window to review the latest lineups.
      </div> : reserve ? <div className="modal-body ls-swaps">
        <p>Pick a starter to bench. Eligible players may move to another slot to keep the lineup valid.</p>
        {starters.map((player, i) => swappedLineup(draft, team, player.id, reserve.id) &&
          <Button key={player.id} disabled={busy} onClick={() => {
            close();
            onCommand({ type: 'swap', revision, week, starterId: player.id, reserveId: reserve.id });
          }}>Bench {player.name} · {SLOTS[i]}</Button>)}
      </div> : <>
        <div className="modal-body">
          All teams’ lineups will lock for week {week}. Simulated scores are final.
          {week < SEASON_WEEKS && ' Managers can make changes again for week ' + (week + 1) + '.'}
        </div>
        <div className="modal-actions">
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={() => {
            close();
            onCommand({ type: 'simulate', revision, week });
          }}>Lock and score</Button>
        </div>
      </>}
    </Modal>}
  </div>;
}
