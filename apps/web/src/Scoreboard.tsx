import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Trophy } from 'lucide-react';
import {
  bracketCodes, gameLabel, gameTitle, matchLabel, playoffBracket, sourceLabel, teamMarker,
  type BracketGame, type LeagueState,
} from '@howieszn/domain';
import type { FeedStatus } from '@howieszn/client';
import { Button, Panel } from './controls';
import { feedDelayed, usesScoreFeed } from './nflScoresModel';
import { ShareScores } from './ShareScores';
import { LeagueActivity } from './LeagueActivity';
import { ScoreChanges } from './ScoreChanges';
import { margin, type ScoreChange } from './scoreChangesModel';
import { managerStandings, scoreStatus, startersLeft } from './scoreboardModel';
import './scoreboard.css';

interface Props {
  state: LeagueState;
  viewerId: string;
  open: (game: { round: number; number: number }) => void;
  feed?: FeedStatus;
  serverOffsetMs: number;
  rounds?: BracketGame[][];
  initialRound?: number;
  changes: ScoreChange[];
  onRoundChange?: (round: number) => void;
}

const date = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function jump(target: HTMLElement | null) {
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: 'start' });
}

function roundNote(state: LeagueState, round: number, games: BracketGame[], delayed: boolean) {
  if (round > state.round) return games.some(game => game.teams.includes(null))
    ? 'Waiting for ' + matchLabel(round - 1) + ' results'
    : 'Waiting for the commissioner to open ' + matchLabel(round);
  if (state.draft.status !== 'complete') return state.rehearsal ? 'Simulation starts after the draft' : 'Scoring starts at kickoff';
  if (state.liveWeek && games.every(game => game.matchup?.status === 'settled')) return 'Week 16 final';
  if (games.every(game => game.winnerId)) {
    if (state.rehearsal) return state.phase === 'archived' && round === 4 ? 'Rehearsal complete' : 'Simulated scores · Settled';
    return games.some(game => game.matchup?.status === 'review') ? 'Published scores · Under review'
      : state.phase === 'archived' && round === 4 ? 'Season complete' : 'All results settled';
  }
  if (delayed) return games.some(game => game.scores) ? 'Updates delayed · Last known scores' : 'Waiting for NFL updates';
  const schedule = state.games.filter(game => game.round === round);
  const live = schedule.filter(game => game.status === 'live').length;
  if (state.rehearsal && !schedule.length) return 'Waiting for the commissioner to start the simulation';
  if (state.rehearsal && live) return 'Simulated halftime scores';
  if (live) return live === 1 ? '1 NFL game live' : live + ' NFL games live';
  const next = Math.min(...schedule.filter(game => game.status === 'scheduled').map(game => game.startsAt));
  if (Number.isFinite(next)) return 'Next kickoff · ' + date.format(next);
  if (games.every(game => game.matchup?.status !== 'provisional')) return state.rehearsal ? 'Simulated final scores' : 'Awaiting commissioner results';
  return schedule.length ? 'Waiting for stats' : 'Waiting for the NFL schedule';
}

export function ScoreGame({ game: original, state, viewerId, codes, open, inProgress, home = false }: Pick<Props, 'state' | 'viewerId' | 'open'> & {
  game: BracketGame; codes: Map<string, string>; inProgress: boolean; home?: boolean;
}) {
  // League scores keep bracket order. Home puts my team first, including
  // in the accessible game label, without mutating the shared bracket.
  const [left, right] = original.teams;
  const game: BracketGame = home && right?.managerId === viewerId && left?.managerId !== viewerId
    ? { ...original, teams: [right, left], scores: original.scores && [original.scores[1], original.scores[0]] }
    : original;
  const key = game.round + '-' + game.number;
  const status = scoreStatus(game, state.rehearsal, state.liveWeek);
  const sides = game.teams.map((team, i) => {
    if (!team) return { team, name: sourceLabel(game, i) };
    const { live, scheduled } = inProgress && !game.winnerId ? startersLeft(state, team, game.round) : { live: 0, scheduled: 0 };
    const progress = [live ? live + ' live' : '', scheduled ? scheduled + ' to play' : ''].filter(Boolean).join(' · ');
    return { team, name: home ? team.name : teamMarker(team).name, progress };
  });
  const lead = game.scores && !game.winnerId && game.matchup?.status !== 'settled' && !home
    ? margin(game.scores, game.teams.map(team => codes.get(team!.id)!)) : null;
  const details = sides.map(side => side.progress && side.name + ', ' + side.progress).filter(Boolean);
  return <button type="button" className="sb-game" data-score-game={home ? undefined : key} data-home-game={home ? key : undefined}
    aria-label={[...(state.rehearsal ? ['Simulated scores'] : []), state.liveWeek ? 'Week 16 matchup ' + game.number + ', ' + sides.map((side, i) => side.name + ' ' + (game.scores?.[i].toFixed(2) ?? '')).join(' vs ') : gameLabel(game, viewerId), ...(status === 'Under review' ? [] : [status]), ...details, ...(lead ? [lead] : [])].join('. ')}
    onClick={() => open({ round: game.round, number: game.number })}>
    <span className="sb-label">
      <span>{home && !state.liveWeek ? gameTitle(game) : game.round === 4 ? 'Championship' : 'Matchup ' + game.number}</span>
      <b data-state={game.matchup?.status}>{status}</b>
      <ChevronRight aria-hidden size={15} />
    </span>
    {sides.map(({ team, name, progress }, index) => {
      if (!team) return <span className="small" key={index}>{name}</span>;
      const won = game.winnerId === team.id;
      const mine = team.managerId === viewerId;
      return <span className="sb-team" key={team.id} data-mine={mine} data-out={!!game.winnerId && !won}>
        <b>{codes.get(team.id)}</b>
        <span>{name}{mine && <em> · You</em>}{progress && <small>{progress}</small>}</span>
        {won && <Check aria-hidden size={16} strokeWidth={3} />}
        <strong>{game.scores?.[index].toFixed(2) ?? '—'}</strong>
      </span>;
    })}
    {lead && <span className="sb-margin">{lead}</span>}
  </button>;
}

function Standings({ state, rounds, viewerId, codes }: Pick<Props, 'state' | 'viewerId'> & {
  rounds: BracketGame[][]; codes: Map<string, string>;
}) {
  const { standings, provisional } = managerStandings(state, rounds);
  return <>
    <table className="sb-table">
      <caption className={!state.rehearsal && state.round === 1 && !provisional ? 'sr-only' : undefined}>
        {state.liveWeek ? 'Week 16' : 'All rounds'}{state.rehearsal && ' · Simulated scores'}{provisional && ' · Points include provisional scores'}
      </caption>
      <thead><tr>
        <th scope="col" aria-label="Rank">#</th>
        <th scope="col">Manager</th>
        {!state.liveWeek && <th scope="col" aria-label="Teams still alive">Alive</th>}
        <th scope="col" aria-label={state.liveWeek ? 'Wins, losses and ties' : 'Wins and losses'}>{state.liveWeek ? 'W–L–T' : 'W–L'}</th>
        <th scope="col">Points</th>
      </tr></thead>
      <tbody>{standings.map(row => {
        const mine = viewerId === row.id;
        const duplicate = standings.some(other => other.id !== row.id && other.name === row.name);
        const team = duplicate && state.teams.find(t => t.managerId === row.id);
        const initials = team && codes.get(team.id)?.replace(/\d+$/, '');
        return <tr key={row.id} data-mine={mine}>
          <td>{row.rank ?? '—'}</td>
          <th scope="row">
            {row.name}{initials && ' (' + initials + ')'}{mine && <em> · You</em>}
            <small>{row.stage > 4 && <Trophy aria-hidden size={12} />}{row.reached}</small>
          </th>
          {!state.liveWeek && <td>{row.alive}</td>}
          <td>{row.wins}–{row.losses}{state.liveWeek && '–' + row.ties}</td>
          <td>{row.points?.toFixed(2) ?? '—'}</td>
        </tr>;
      })}</tbody>
    </table>
    <details className="sb-rules">
      <summary>How standings work</summary>
      {state.liveWeek ? <p>Managers rank by total points from all their starters this week. Equal totals share a rank. Wins, losses and ties appear when all 16 NFL box scores are final.</p> : <>
      <p>Managers rank by furthest round reached, then teams still alive, wins and total points across all teams and rounds. Exact ties share a rank.</p>
      <p>Only starters score. Wins and losses count once published. If two of your teams meet, you earn one win and one loss. The bracket decides the champion.</p></>}
    </details>
  </>;
}

export function Scoreboard({ state, viewerId, open, feed, serverOffsetMs, changes, rounds: supplied, initialRound, onRoundChange }: Props) {
  const rounds = useMemo(() => supplied ?? playoffBracket(state), [state, supplied]);
  const codes = useMemo(() => bracketCodes(rounds), [rounds]);
  const [localRound, setLocalRound] = useState(initialRound);
  const selected = onRoundChange ? initialRound : localRound;
  const [mine, setMine] = useState(false);
  const [now, setNow] = useState(Date.now);
  const standings = useRef<HTMLSpanElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const round = state.liveWeek ? 1 : selected !== undefined && rounds[selected - 1] ? selected : state.round;
  const games = rounds[round - 1];
  const owned = games.filter(game => game.teams.some(team => team?.managerId === viewerId));
  const shown = mine ? owned : games;
  const schedule = state.games.filter(game => game.round === round);
  const live = usesScoreFeed(state) && schedule.some(game => game.status === 'live');
  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, [live]);
  const delayed = usesScoreFeed(state) && feedDelayed(feed, schedule, now + serverOffsetMs);
  const inProgress = !state.rehearsal && !delayed && games.some(game => game.scores)
    && schedule.some(game => game.status !== 'final');
  return <div className="sb-layout">
    <Panel className="sb-scores">
      <h2 className="sr-only">Fantasy scores</h2>
      <div className="sb-controls" ref={controls} tabIndex={-1} role="group" aria-label="Score filters">
        {state.liveWeek ? <h2>Week 16</h2> : <label>
          <select value={round} aria-label="Fantasy round" onChange={event => {
            const value = Number(event.target.value);
            if (onRoundChange) onRoundChange(value);
            else setLocalRound(value);
          }}>
            {rounds.map((_, i) => <option key={i} value={i + 1}>{matchLabel(i + 1)}</option>)}
          </select>
          <ChevronDown aria-hidden size={17} />
        </label>}
        <button type="button" aria-pressed={mine} onClick={() => setMine(!mine)}>
          {mine && <Check aria-hidden size={15} />}My games · {owned.length}
        </button>
      </div>
      <div className="sb-pulse">
        <span role="status" data-delayed={delayed}>{roundNote(state, round, games, delayed)}</span>
        <ShareScores state={state} games={games} roundSummary />
        <Button variant="quiet" onClick={() => jump(standings.current)}>
          Standings <ArrowDown aria-hidden size={15} />
        </Button>
      </div>
      {state.liveWeek && <div className="week-feed">
        <span>ESPN · {state.games.filter(g => g.status === 'final').length} of {state.games.length} final</span>
        <span>{feed?.lastSuccess == null ? 'Waiting for updates' : 'Last checked ' + new Date(feed.lastSuccess).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</span>
      </div>}
      <ScoreChanges changes={changes.filter(change => shown.some(game => game.matchup?.id === change.matchId))} open={open} />
      <div className="sb-list">
        {shown.map(game => <ScoreGame key={game.number} game={game} state={state} viewerId={viewerId}
          open={open} codes={codes} inProgress={inProgress} />)}
      </div>
      {!shown.length && <div className="empty-state">
        <p>{round > state.round && state.teams.some(team => team.managerId === viewerId && !team.eliminatedRound)
          ? 'Your matchups will appear as your teams advance.' : 'None of your teams reached this round.'}</p>
        <Button variant="quiet" onClick={() => setMine(false)}>See all matchups</Button>
      </div>}
    </Panel>
    <aside>
      <Panel className="sb-standings" title={<span tabIndex={-1} ref={standings}>Manager standings</span>}
        accessory={<Button variant="quiet" onClick={() => jump(controls.current)}>Scores <ArrowUp aria-hidden size={15} /></Button>}>
        <Standings state={state} rounds={rounds} codes={codes} viewerId={viewerId} />
      </Panel>
      <LeagueActivity state={state} onGame={open} />
    </aside>
  </div>;
}
