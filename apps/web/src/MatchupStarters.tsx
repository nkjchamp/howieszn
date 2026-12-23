import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { SLOTS, matchLabel, type LeagueState, type Matchup, type MatchupComputation, type Team } from '@howieszn/domain';
import type { FeedStatus } from '@howieszn/client';
import { matchupStarters, type Starter } from './matchupStartersModel';
import { ScoreChanges } from './ScoreChanges';
import { advancement, margin, topStarter, type ScoreChange } from './scoreChangesModel';
import './matchup-starters.css';

const local = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const note = {
  empty: 'No starter assigned', out: 'NFL eliminated', inactive: 'Inactive', bye: 'Bye', projected: 'Projected bye',
  unscheduled: 'Kickoff TBD', waiting: 'Awaiting update', stale: 'Last reported',
};

function playerStatus({ status, game, player }: Starter, rehearsal?: boolean) {
  if (rehearsal && status === 'unscheduled') return 'To play';
  if (rehearsal && status === 'live') return 'Halftime';
  if (rehearsal && status === 'out') return 'Eliminated';
  if (status === 'scheduled') return <time dateTime={new Date(game!.startsAt).toISOString()}>{local.format(game!.startsAt)}</time>;
  if (status === 'paused') return game!.detail;
  if (status === 'live') return game?.detail && !/^live$/i.test(game.detail) ? 'Live · ' + game.detail : 'Live';
  if (status === 'final') {
    if (!game?.scores) return 'Final';
    const i = game.nflTeams.indexOf(player!.nflTeam);
    return 'Final · ' + game.scores[i] + '–' + game.scores[1 - i];
  }
  return note[status];
}

function PlayerSummary({ starter, rehearsal }: { starter: Starter; rehearsal?: boolean }) {
  const { player, opponent, points, status } = starter;
  return <span className="mc-player">
    <strong>{points == null ? '—' : points.toFixed(2)}</strong>
    <span>
      <b>{player?.name ?? 'Empty slot'}</b>
      {player && <small>{player.position} · {player.nflTeam}{opponent && ' vs ' + opponent}</small>}
      <small data-state={status}>{playerStatus(starter, rehearsal)}</small>
    </span>
  </span>;
}

function Breakdown({ state, starter }: { state: LeagueState; starter: Starter }) {
  const { player, score, game, status } = starter;
  const rules = state.rules.scoring;
  const explanation = status === 'empty' ? 'No starter assigned for this round.'
    : status === 'inactive' ? 'Inactive players score zero in this rehearsal.'
    : status === 'out' ? state.rehearsal ? 'Eliminated in this rehearsal.' : 'This team is out of the NFL playoffs.'
    : status === 'projected' ? 'Projected bye. Check again when the field is confirmed.'
    : status === 'bye' ? 'Players on a bye score zero this round.'
    : status === 'unscheduled' ? state.rehearsal ? 'The commissioner starts this round.' : 'Waiting for the NFL schedule.'
    : game?.status === 'scheduled' ? 'Scoring begins after kickoff.'
    : !score ? 'Waiting for player statistics.'
    : !score.parts.length && !score.issues.length ? 'No scoring contribution for this round.' : null;
  return <div className="score-breakdown">
    <h3>{player?.name ?? 'Empty slot'}</h3>
    {game?.scores && <p className="hint">{state.rehearsal && 'Simulated · '}{game.nflTeams.map((name, i) => name + ' ' + game.scores![i]).join(' · ')}</p>}
    {score?.parts.map(part => {
      const override = part.key !== 'roundingAdjustment' && player && rules.positions[player.position]?.[part.key];
      const rule = part.key !== 'roundingAdjustment' && (override || rules.base[part.key]);
      return <div key={part.key}>
        <span>{part.label}
          {rule && <small>{part.raw} {rule.mode === 'yardsPerPoint' ? 'yd ÷' : '×'} {part.value}
            {rule.mode === 'yardsPerPoint' && !state.rules.fractionalYardage && ' · Whole points'}
            {override && ' · ' + player!.position + ' rule'}</small>}
        </span>
        <b>{part.points.toFixed(2)}</b>
      </div>;
    })}
    {score?.issues.map(issue => <p className="field-warning" key={issue}>{issue}</p>)}
    {explanation && <p className="hint">{explanation}</p>}
  </div>;
}

interface Props {
  state: LeagueState;
  viewerId: string;
  number: number;
  matchup: Matchup;
  computation: MatchupComputation;
  teams: Team[];
  scores: [number, number] | null;
  feed?: FeedStatus;
  serverOffsetMs: number;
  children: ReactNode;
  changes: ScoreChange[];
}

export function MatchupStarters({ state, viewerId, number, matchup, computation, teams, scores, feed, serverOffsetMs, children, changes }: Props) {
  const { round, correction, winnerTeamId } = matchup;
  const [, refresh] = useState(0);
  const now = Date.now() + serverOffsetMs;
  const { sides, live, waiting, delayed, next } = matchupStarters(state, teams, round, now, feed);
  const stale = !winnerTeamId && delayed;
  useEffect(() => {
    if (state.rehearsal || winnerTeamId || (!live && !Number.isFinite(next))) return;
    const update = () => refresh(n => n + 1);
    const timer = window.setTimeout(update, Math.min(live ? 30_000 : 86_400_000, Math.max(0, next - now)));
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [winnerTeamId, next, now, live, state.rehearsal]);
  const final = matchup.status === 'settled';
  const reviewing = matchup.status === 'review';
  const status = final ? state.liveWeek ? winnerTeamId ? 'Final' : 'Final · Tie' : 'Result settled' : reviewing ? 'Correction needs review' : stale ? 'Updates delayed'
    : state.rehearsal && !scores ? 'Before simulation'
    : state.rehearsal && live ? 'Halftime'
    : !scores ? waiting ? 'Awaiting update' : 'Before kickoff'
    : computation.status === 'provisional' ? live ? 'Live · Provisional' : 'Provisional'
    : computation.status === 'tied' ? 'Tiebreak unresolved' : 'Ready to settle';
  const win = round < 4 ? 'Advances' : state.phase === 'archived' ? 'Champion' : 'Won Super Bowl';
  const corrected = reviewing || correction?.status === 'pending' || correction?.status === 'kept';
  const top = scores && !corrected && !stale ? topStarter(sides.flatMap(side => side.starters)) : undefined;
  return <>
    <div className="gd-board">
      <div className="matchup-header">
        <p>{state.rehearsal && 'Rehearsal · '}{state.liveWeek ? 'Week 16' : matchLabel(round)} · Matchup {number}</p>
        <span role="status" data-alert={reviewing || stale}>{status}</span>
      </div>
      <div className="matchup-score">
        {sides.map(({ team, progress }, index) => <div key={team.id} className={team.id === winnerTeamId ? 'winner' : ''}>
          <h2>{team.name}{team.managerId === viewerId && <em> · You</em>}</h2>
          <b>{scores ? scores[index].toFixed(2) : '—'}</b>
          <span>{state.liveWeek && final ? winnerTeamId ? winnerTeamId === team.id ? 'Won' : 'Lost' : 'Tied'
            : winnerTeamId ? winnerTeamId === team.id ? win : 'Eliminated'
            : computation.status !== 'provisional' ? computation.survivingStarters[index] + (state.rehearsal ? ' still in play' : ' still in NFL playoffs')
            : progress || (scores ? 'None left to play' : 'No scheduled starters')}</span>
        </div>)}
      </div>
      {scores && !final && !winnerTeamId && !stale && <p className="mc-gap">{state.liveWeek ? margin(scores, teams.map(team => team.name)) : advancement(scores, teams, round, computation)}</p>}
      {stale && <p className="mc-stale">{feed?.lastSuccess != null
        ? 'Last update · ' + local.format(feed.lastSuccess) : 'Waiting for NFL updates'}</p>}
    </div>
    {children}
    <ScoreChanges changes={changes} />
    {top && <p className="mc-top">Top scorer · <strong>{top}</strong></p>}
    <div className="lineups-caption">{state.rehearsal ? 'Simulated player scoring' : corrected ? 'Player scoring · corrected facts' : 'Player scoring'}</div>
    <div className="mc-lineups">
      {SLOTS.map((slot, i) => <details key={slot} className="matchup-player">
        <summary>
          <span className="mc-slot"><span className="small">{slot}</span><ChevronDown size={15} aria-hidden /></span>
          {sides.map(({ team, starters }) => <PlayerSummary key={team.id} starter={starters[i]} rehearsal={state.rehearsal} />)}
        </summary>
        <div className="mc-breakdowns">
          {sides.map(({ team, starters }) => <Breakdown key={team.id} state={state} starter={starters[i]} />)}
        </div>
      </details>)}
    </div>
  </>;
}
