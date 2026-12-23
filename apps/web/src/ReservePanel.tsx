import { useEffect, useState } from 'react';
import { ChevronRight, LockKeyhole } from 'lucide-react';
import { sharedBenchClosed, startOptions, type StartOption } from '@howieszn/client';
import { nflAlive, playerGame, scorePlayer, type LeagueState, type Player, type Team } from '@howieszn/domain';
import { Button, Modal, Panel, PositionBadge } from './controls';
import './lineup-moves.css';

const kickoff = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

// A scheduled game can lock without a feed update. Refresh at kickoff and
// when a background tab becomes visible, without polling between games.
export function useLineupNow(state: LeagueState, serverOffsetMs: number) {
  const [tick, refresh] = useState(0);
  const now = Date.now() + serverOffsetMs;
  const next = Math.min(...[state.roundFirstKickoffAt?.[state.round] ?? Infinity,
    ...state.games.filter(g => g.round === state.round && g.status === 'scheduled').map(g => g.startsAt),
  ].filter(at => at > now));
  useEffect(() => {
    if (state.phase !== 'active' || !Number.isFinite(next)) return;
    const update = () => refresh(n => n + 1);
    const timer = window.setTimeout(update, Math.min(2_147_483_647, next - Date.now() - serverOffsetMs + 1));
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [state.phase, next, serverOffsetMs, tick]);
  return now;
}

export function playerStatus(state: LeagueState, player: Player, now: number, alive: Set<string>, compact = false) {
  if (!alive.has(player.nflTeam)) return 'NFL eliminated';
  if (state.byeTeams?.[state.round]?.includes(player.nflTeam)) return state.nfl?.projected && !state.rehearsal ? 'Projected bye' : 'Bye';
  if (state.rehearsal && player.inactive) return 'Inactive in rehearsal';
  const game = playerGame(state, player);
  if (!game) return compact ? '' : state.rehearsal ? 'Before kickoff' : 'Kickoff TBD';
  const opponent = game.nflTeams.find(t => t !== player.nflTeam);
  const status = game.status === 'final' ? 'Final' : game.status === 'live' ? state.rehearsal ? 'Halftime' : 'In play'
    : game.startsAt <= now ? 'Locked' : kickoff.format(game.startsAt).replace(/ (AM|PM)$/, '\u00a0$1');
  return 'vs ' + opponent + ' · ' + status;
}

interface Props {
  state: LeagueState;
  team: Team;
  lineup: Team['lineup'];
  bench: Player[];
  captured: Set<string>;
  reserved: Map<string, string>;
  shared: boolean;
  editable: boolean;
  pending: boolean;
  now: number;
  serverOffsetMs: number;
  apply: (lineup: Team['lineup']) => void;
}

export function ReservePanel({ state, team, lineup, bench, captured, reserved, shared, editable, pending, now, serverOffsetMs, apply }: Props) {
  const [review, setReview] = useState<{ player: Player; options: StartOption[] } | null>(null);
  const [expired, setExpired] = useState(false);
  const alive = nflAlive(state, state.round - 1);
  const closed = shared && sharedBenchClosed(state, now);
  // A newly inherited player was still on a different team for this round.
  const arrivals = new Set(state.matchups.filter(m => m.round === state.round).flatMap(m => m.capturedPlayerIds));
  const first = Math.min(state.roundFirstKickoffAt?.[state.round] ?? Infinity,
    ...state.games.filter(g => g.round === state.round).map(g => g.startsAt));
  const title = shared ? 'Manager shared bench' : state.rules.benchAllocation === 'team' ? 'Team bench' : 'Team-assigned reserves';
  const optionsFor = (player: Player, at: number) => !editable || reserved.has(player.id)
    ? [] : startOptions(state, team.id, lineup, player.id, at);
  const changed = (at: number) => review && JSON.stringify(review.options) !== JSON.stringify(optionsFor(review.player, at));
  const status = (player: Player, compact = false) =>
    [player.nflTeam, playerStatus(state, player, now, alive, compact)].filter(Boolean).join(' · ');
  const atRisk = review && (!alive.has(review.player.nflTeam) || state.byeTeams?.[state.round]?.includes(review.player.nflTeam));

  return <Panel title={title} accessory={<span className="small">{bench.length} {bench.length === 1 ? 'player' : 'players'}</span>}>
    <div className="bench-list">
      {shared && editable && <p className="reserve-deadline">{closed ? 'Shared assignments closed at the first kickoff.'
        : state.rules.assignmentLock === 'player-kickoff' ? 'Assign each reserve before their kickoff.'
        : 'Assign reserves before the first kickoff' + (Number.isFinite(first) ? ' · ' + kickoff.format(first) : '.')}</p>}
      {bench.map(player => {
        const game = playerGame(state, player);
        const locked = game && (game.startsAt <= now || game.status !== 'scheduled');
        const scored = locked && !arrivals.has(player.id) && !Object.values(team.lineup).includes(player.id)
          && state.stats.some(f => f.gameId === game.id && f.playerId === player.id);
        const elsewhere = reserved.get(player.id);
        const options = optionsFor(player, now);
        return <div className="bench-player reserve-player" key={player.id}>
          <PositionBadge position={player.position} />
          <div>
            <b>{player.name}</b>
            <span>{status(player, true)}{captured.has(player.id) && ' · Inherited'}</span>
            {!state.rehearsal && player.inactive && !locked && <span>Inactive last game</span>}
            {elsewhere && <span>In edits for {elsewhere}</span>}
          </div>
          {options.length ? <Button disabled={pending} aria-label={'Start ' + player.name} onClick={() => {
            setExpired(false);
            setReview({ player, options });
          }}>Start</Button> : scored ? <strong className="reserve-score">
            {scorePlayer(state, player.id).total.toFixed(2)}<small>Bench</small>
          </strong> : editable && !elsewhere && (locked || closed ? <LockKeyhole size={16} aria-label="Locked" />
            : <small className="reserve-blocked">No open slot</small>)}
        </div>;
      })}
      <p className="gd-empty">{bench.length ? 'Only starters count toward your score.' : shared ? 'All shared reserves are in this preview.' : state.liveWeek ? 'No reserves on this team.' : 'No reserves yet. A win can add inherited players.'}</p>
    </div>
    {review && <Modal title={'Start ' + review.player.name + '?'} onClose={() => setReview(null)}>
      <div className="modal-body reserve-review">
        <div className="eyebrow">{team.name}</div>
        <p>{review.player.position} · {status(review.player)}</p>
        {atRisk && <p className="reserve-warning">{state.nfl?.projected && !state.rehearsal && alive.has(review.player.nflTeam)
          ? 'A projected bye would mean zero points this round.' : 'This player scores zero this round.'}</p>}
        {review.player.inactive && <p className="reserve-warning">{state.rehearsal ? 'Inactive in this rehearsal. This player scores zero.' : 'Inactive last game. Check availability before saving.'}</p>}
        {expired || changed(now) ? <p role="alert">Availability changed. Close this preview to check the latest lineup.</p> : <>
          <h3>{review.options.some(option => !option.sit) ? 'Choose a move' : 'Who should sit?'}</h3>
          {review.options.map(({ slot, sit, moves, destination, lineup: next }) => <button type="button" key={destination}
            className="reserve-option" disabled={pending} onClick={() => {
              if (changed(Date.now() + serverOffsetMs)) { setExpired(true); return; }
              setReview(null);
              apply(next);
            }}>
            <span className="reserve-slot">{slot}</span>
            <span>
              <b>{sit ? 'Sit ' + sit.name : 'Fill empty ' + destination}</b>
              {sit && <small>{sit.position} · {status(sit)}</small>}
              {moves.map(move => <small key={move.from} className="reserve-shift">{move.player.name} · <span>{move.from} → {move.to}</span></small>)}
            </span>
            <ChevronRight aria-hidden size={16} />
          </button>)}
          <p className="hint">Review your changes before saving.{shared && ' Players who sit return to your shared bench.'}</p>
        </>}
      </div>
    </Modal>}
  </Panel>;
}
