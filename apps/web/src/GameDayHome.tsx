import { useEffect, useMemo, useReducer, type ReactNode } from 'react';
import { ArrowRight, Check, ChevronRight, CircleAlert, Clock3, LockKeyhole, Trophy } from 'lucide-react';
import { matchLabel, teamMarker, type BracketGame, type Team } from '@howieszn/domain';
import type { HomeProps } from './Home';
import { Button, Panel } from './controls';
import { ManagerRecap } from './ManagerRecap';
import { homeGames, type HomeGames } from './homeGames';
import { scoreStatus } from './scoreboardModel';
import { ScoreGame } from './Scoreboard';
import { feedDelayed, usesScoreFeed } from './nflScoresModel';
import './home-games.css';

const local = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

type Props = Pick<HomeProps, 'state' | 'viewerId' | 'feed' | 'commissioner' | 'serverOffsetMs' | 'onGame' | 'onScores' | 'onTeam' | 'navigate'>;

function teamNumber(team: Team) {
  const number = teamMarker(team).number;
  return number ? 'Team ' + number.padStart(2, '0') : team.name;
}

function focusForRound({ state, commissioner, onTeam, onGame, navigate }: Props, data: HomeGames) {
  const { waiting, posted, available, pool, poolDeadline, mine, alive, champion, final } = data;
  const round = matchLabel(state.round);
  const kicker = state.liveWeek ? 'Week 16 · Live rehearsal' : 'Round ' + state.round + ' · ' + round;
  if (state.phase === 'archived' && champion) return {
    kicker: state.rehearsal ? 'Rehearsal champion' : 'League champion', title: champion.name, caption: 'Super Bowl · ' + scoreStatus(final),
    label: state.rehearsal ? 'View bracket' : 'Super Bowl', action: () => state.rehearsal ? navigate('matchups') : onGame(final),
  };
  if (pool) return {
    kicker, title: 'Review your teams', caption: state.rehearsal
      ? 'Move players between teams before the commissioner starts the simulation.'
      : 'Move players between your teams before kickoff.',
    clock: 'Teams lock', at: poolDeadline, label: 'Review teams', action: () => onTeam(mine[0].id),
  };
  if (available.length) {
    const { team, swapDeadline } = available[0];
    return {
      kicker, title: available.length === 1 ? 'Check your lineup' : 'Check ' + available.length + ' lineups',
      caption: teamNumber(team) + ' has a replacement on the bench.',
      clock: 'Swap locks', at: swapDeadline, label: 'Open ' + teamNumber(team), action: () => onTeam(team.id),
    };
  }
  if (state.liveWeek) {
    const games = state.games;
    const playing = games.filter(game => game.status === 'live').length;
    const started = games.some(game => game.status !== 'scheduled');
    const starters = new Set(mine.flatMap(team => Object.values(team.lineup)));
    const clubs = new Set(state.players.filter(p => starters.has(p.id)).map(p => p.nflTeam));
    const next = Math.min(...games.filter(game => game.status === 'scheduled' && game.startsAt >= data.next &&
      game.nflTeams.some(club => clubs.has(club))).map(game => game.startsAt));
    return {
      kicker,
      title: posted ? 'Final scores' : started ? 'Your matchups' : 'Set your starters',
      caption: posted ? 'All eight matchups are final. Review your scores and standings.'
        : playing ? playing + (playing === 1 ? ' NFL game in progress.' : ' NFL games in progress.')
        : started ? 'Your scores update as NFL stats arrive.' : 'Only starters score. Each player locks at kickoff.',
      clock: 'Your next game', at: next, label: started ? 'NFL scores' : 'My teams',
      action: () => navigate(started ? 'matchups/nfl' : 'teams'), scoresFirst: started,
    };
  }
  if (commissioner && waiting.length) return {
    kicker, title: 'Review results', caption: waiting.length === 1 ? 'One matchup needs your call.' : waiting.length + ' matchups need your call.',
    label: 'Review matchup', action: () => onGame(waiting[0]),
  };
  if (commissioner && state.nfl && posted && state.phase === 'active') return {
    kicker, title: 'Results settled', caption: state.round === 4 ? 'Crown your champion from the bracket.' :
      'Open the ' + matchLabel(state.round + 1) + ' round from the bracket.',
    label: 'Open bracket', action: () => navigate('matchups'),
  };
  const teams = mine.length === 1 ? 'Your team is still in play.' : alive.length + ' of ' + mine.length + ' teams still in play.';
  return {
    kicker: 'Playoffs · Round ' + state.round, title: round,
    caption: !alive.length ? 'Your teams are out. Follow the rest of the bracket.'
      : posted ? 'All results settled.' : waiting.length ? 'Waiting for the commissioner to confirm results.' : teams,
    clock: 'Next kickoff', at: data.next, label: 'View bracket', action: () => navigate('matchups'), scoresFirst: true,
  };
}

function RoundMoment({ data, ...props }: Props & { data: HomeGames }) {
  const focus = focusForRound(props, data);
  const scores = <Button data-home-scores variant={focus.scoresFirst ? 'accent' : 'secondary'}
    className={focus.scoresFirst ? '' : 'moment-secondary'} onClick={props.onScores}>League scores
    {focus.scoresFirst && <ArrowRight size={17} aria-hidden />}</Button>;
  return <section className="league-moment home-round">
    <div className="moment-heading">
      <div className="moment-kicker"><Trophy size={16} aria-hidden />{focus.kicker}</div>
      <h2>{focus.title}</h2>
      <p>{focus.caption}</p>
    </div>
    {focus.at != null && Number.isFinite(focus.at) && <div className="home-lock">
      <Clock3 size={15} aria-hidden />{focus.clock}
      <time dateTime={new Date(focus.at).toISOString()}>{local.format(focus.at)}</time>
    </div>}
    <div className="home-actions">
      {focus.scoresFirst && scores}
      <Button variant={focus.scoresFirst ? 'secondary' : 'accent'} className={focus.scoresFirst ? 'moment-secondary' : ''}
        onClick={focus.action}>{focus.label}{!focus.scoresFirst && <ArrowRight size={17} aria-hidden />}</Button>
      {!focus.scoresFirst && scores}
    </div>
  </section>;
}

function TeamLink({ team, data, game, onTeam, both }: {
  team: Team; data: HomeGames; game: BracketGame; onTeam: Props['onTeam']; both: boolean;
}) {
  const check = data.lineups.get(team.id);
  const issue = check?.issues.length || check?.inactive;
  const captured = game.matchup?.capturedPlayerIds.length;
  const detail = team.eliminatedRound ? 'Out in ' + matchLabel(team.eliminatedRound)
    : game.winnerId === team.id ? (captured ? 'Won · ' + captured + ' inherited' : 'Won')
    : !check ? 'Lineup closed'
    : check.issues.length > 2 ? check.issues.length + ' gaps · ' + check.issues.map(issue => issue.split(' ')[0]).join(', ')
    : check.issues.length ? check.issues.join(' · ')
    : check.inactive ? check.inactive + ' inactive last game'
    : check.locked ? check.locked + ' of 6 locked' : '6 starters set';
  const Icon = issue ? CircleAlert : !check || check.locked === 6 ? LockKeyhole : Check;
  const action = check?.canSwap ? 'Review lineup' : check ? 'Lineup' : 'Roster';
  return <button type="button" className="home-lineup" onClick={() => onTeam(team.id)}
    aria-label={action + ' for ' + team.name + '. ' + detail}>
    <span data-alert={!!issue}><Icon size={15} aria-hidden />
      <span>{both && <b>{teamNumber(team)} · </b>}{detail}</span>
    </span>
    <strong>{action}<ChevronRight size={15} aria-hidden /></strong>
  </button>;
}

function Matchups({ data, state, viewerId, feed, serverOffsetMs, onGame, onTeam, navigate }: Props & { data: HomeGames }) {
  const schedule = state.games.filter(g => g.round === state.round);
  const delayed = usesScoreFeed(state) && state.phase === 'active' && !data.posted &&
    feedDelayed(feed, schedule, Date.now() + serverOffsetMs);
  const inProgress = !state.rehearsal && !delayed && schedule.some(g => g.status !== 'scheduled') && schedule.some(g => g.status !== 'final');
  return <Panel title="Your matchups" className="home-games" accessory={
    <Button variant="quiet" onClick={() => navigate('teams')}>View teams <ArrowRight size={15} aria-hidden /></Button>}>
    {delayed && <p role="status" className="inline-error">{data.matchups.some(({ game }) => game.scores)
      ? 'Updates delayed · Last known scores' : 'Waiting for NFL updates'}</p>}
    {data.matchups.map(({ game, teams }) => <div key={game.matchup?.id} className="home-game">
      <ScoreGame home game={game} state={state} viewerId={viewerId} codes={data.codes}
        inProgress={inProgress && game.round === state.round} open={onGame} />
      {teams.map(team => <TeamLink key={team.id} team={team} data={data} game={game} onTeam={onTeam} both={teams.length > 1} />)}
    </div>)}
  </Panel>;
}

export default function GameDayHome({ children, ...props }: Props & { children: ReactNode }) {
  const { state, viewerId, serverOffsetMs } = props;
  const [tick, update] = useReducer(n => n + 1, 0);
  const data = useMemo(() => homeGames(state, viewerId, Date.now() + serverOffsetMs), [state, viewerId, serverOffsetMs, tick]);
  const live = usesScoreFeed(state) && state.games.some(g => g.round === state.round && g.status === 'live');
  // The lineup must change at kickoff even if no provider update has arrived.
  useEffect(() => {
    if (!live && !Number.isFinite(data.next)) return;
    const remaining = data.next - Date.now() - serverOffsetMs;
    const timer = window.setTimeout(update, Math.min(live ? 30_000 : 86_400_000, Math.max(0, remaining)));
    window.addEventListener('focus', update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', update);
    };
  }, [data.next, live, serverOffsetMs, tick]);
  return <>
    <RoundMoment {...props} data={data} />
    <ManagerRecap state={state} viewerId={viewerId} now={Date.now() + serverOffsetMs} onTeam={props.onTeam} />
    <div className="home-columns">
      <Matchups {...props} data={data} />
      <aside>{children}</aside>
    </div>
  </>;
}
