import { useMemo, useRef, useState } from 'react';
import {
  SEASON_WEEKS, SLOTS, lineupReplay, lineupRoster, sampleBoard, scoreFixturePerformance, swappedLineup, weeklyStats,
  type Player, type SampleGame, type SeasonDraft, type SeasonDraftCommand,
} from '@howieszn/domain';
import { ArrowUpDown, Check, ChevronDown } from 'lucide-react';
import { Button, Modal, Panel } from './controls';
import { Standings } from './SampleGames';
import { lineupSchedule } from './lineupSchedule';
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

function LineupReplay({ draft, team, game, roster, bench }: {
  draft: SeasonDraft; team: string; game: SampleGame; roster: Player[]; bench: Player[];
}) {
  const week = game.round;
  const replay = useMemo(() => lineupReplay(draft, team, week), [draft, team, week]);
  const [reserve, start] = useState('');
  const [starter, sit] = useState('');
  if (!replay) return null;

  const { best, swaps } = replay;
  const options = swaps.filter(s => s.incoming[0].id === reserve);
  const choice = options.find(s => s.outgoing[0].id === starter) ?? options[0] ?? best;
  const { totals, scores, lineups } = draft.lineupSeason!.weeks[week - 1];
  const slots = SLOTS.filter(slot => choice.lineup[slot] !== lineups[team][slot]);
  const [side, opponent] = game.home.id === team ? [game.home, game.away] : [game.away!, game.home];
  const margin = opponent ? Math.round(choice.total * 100) - Math.round(totals[opponent.id] * 100) : 0;
  const player = (id: string) => <td>{roster.find(p => p.id === id)!.name}<b>{scores[id].toFixed(2)}</b></td>;
  return <details className="ls-replay">
    <summary>
      <strong>Lineup replay</strong>
      <span>{best.change ? '+' + best.change.toFixed(2) + ' possible' : 'Best six started'}</span>
      <ChevronDown size={17} aria-hidden />
    </summary>
    <div className="ls-compare">
      <p className="sg-note">Try a different lineup for {side.name} using week {week} scores. The final stays locked.</p>
      <div className="ls-scenario">
        <label>Start
          <select value={reserve} onChange={e => { start(e.target.value); sit(''); }}>
            <option value="">Best six</option>
            {bench.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {options.length > 0 && <label>Bench
          <select value={choice.outgoing[0].id} onChange={e => sit(e.target.value)}>
            {options.map(({ outgoing: [p] }) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>}
      </div>
      <div role="status">
        <div className="ls-totals">
          <span>Final<b>{totals[team].toFixed(2)}</b></span>
          <span>Replay<b>{choice.total.toFixed(2)}</b></span>
          <span>Change<b>{choice.change > 0 && '+'}{choice.change.toFixed(2)}</b></span>
        </div>
        <p>{!opponent ? 'Bye week. No result to compare.'
          : !margin ? side.name + ' would tie ' + opponent.name + '.'
          : side.name + (margin > 0 ? ' would beat ' : ' would lose to ') + opponent.name
            + ' by ' + (Math.abs(margin) / 100).toFixed(2) + '.'}</p>
      </div>
      {slots.length ? <table aria-label="Changed lineup slots">
        <thead><tr><th>Slot</th><th>Started</th><th>Replay</th></tr></thead>
        <tbody>{slots.map(slot => <tr key={slot}>
          <th scope="row">{slot}</th>{player(lineups[team][slot])}{player(choice.lineup[slot])}
        </tr>)}</tbody>
      </table> : <p className="sg-note">No eligible combination would have scored more.</p>}
    </div>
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
  // Stay anchored to the manager while inspecting other matchups. A commissioner follows the selected team.
  const seat = memberId ?? team;
  const season = lineupSchedule(board, seat, open);
  const agenda = useRef<HTMLDetailsElement>(null);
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
      {season && <details className="ls-agenda" ref={agenda}>
        <summary>
          <span>
            <b>{memberId ? 'My schedule' : draft.members.find(m => m.id === seat)!.name + '’s schedule'}</b>
            <span>{season.summary}</span>
            {season.rematch && <span>{season.rematch}</span>}
          </span>
          <span className="ls-record"><span>W–L–T</span><strong>{season.record}</strong></span>
          <ChevronDown size={17} aria-hidden />
        </summary>
        <p className="sg-note">Select a week to see the lineup. Scores show this team first.</p>
        {season.rows.map(row => <button key={row.gameId} type="button" disabled={busy}
          aria-current={game.id === row.gameId ? 'true' : undefined}
          onClick={() => {
            if (agenda.current) agenda.current.open = false;
            setWeek(row.week);
            select(seat);
          }}>
          <span>Week {row.week}</span>
          <b>{row.matchup}</b>
          <span>{row.status}{row.score && <strong>{row.score}</strong>}</span>
        </button>)}
      </details>}
      <div className="sd-tabs ls-tabs" role="group" aria-label="View lineup">
        {sides.map(s => s && <button key={s.id} type="button" aria-pressed={s.id === team} disabled={busy}
            onClick={() => setTeam(s.id)}>{s.id === memberId ? 'My lineup' : s.name}</button>)}
      </div>
      <div key={team + ':' + week}>
        {final && <LineupReplay draft={draft} team={team} game={game} roster={roster} bench={bench} />}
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
