import { useEffect, useReducer, type ReactNode } from 'react';
import { Armchair, ArrowRight, ChevronRight, Clock3, Flag, ListOrdered, Radio, Trophy, UsersRound } from 'lucide-react';
import { benchSpots, canArrangePool, draftPickCount, draftRounds, isBenchRound, poolAssignmentDeadline, getCurrentDraftTeam, type LeagueState, type Team } from '@howieszn/domain';
import { homePicks, pickLabel } from './pickScheduleModel';
import { PoolOverview } from './PoolOverview';
import { LeagueHub } from './LeagueHub';
import { Managers } from './Managers';
import { Button, Panel } from './controls';
import type { View } from './usePages';
import './home.css';

type HomeProps = {
  state: LeagueState; viewerId: string; commissioner: boolean; serverOffsetMs: number;
  inviting: boolean; active: boolean; setupDirty: boolean; practiceAction: ReactNode;
  navigate: (view: View) => void; onTeam: (id: string) => void;
};
const rounds = ['Wild Card', 'Divisional', 'Conference', 'Super Bowl'];
const count = (value: number, unit: string) => value + ' ' + unit + (value === 1 ? '' : 's');

type PersonalHome = HomeProps & { mine: Team[]; picks: ReturnType<typeof homePicks> };

function LeagueMoment({ state, viewerId, navigate, onTeam, serverOffsetMs, practiceAction, mine, picks }: PersonalHome) {
  const { phase, draft } = state;
  const lobby = phase === 'setup';
  const drafting = phase === 'draft';
  const picking = drafting ? getCurrentDraftTeam(state) : null;
  const yourTurn = picking?.managerId === viewerId;
  const next = picks.next;
  const pooled = state.rules.draftDestination === 'pool';
  const now = Date.now() + serverOffsetMs;
  const [, tick] = useReducer(n => n + 1, 0);
  const review = pooled && mine.length > 1 && !draft.arrangedBy?.includes(viewerId) && canArrangePool(state, viewerId, now);
  const deadline = review ? poolAssignmentDeadline(state) : null;
  useEffect(() => {
    if (deadline === null) return;
    const timer = window.setTimeout(tick, Math.min(86400000, Math.max(0, deadline - now)));
    return () => window.clearTimeout(timer);
  }, [deadline, now]);
  const pickingName = pooled ? state.managers.find(m => m.id === picking?.managerId)?.name : picking?.name;
  const alive = mine.filter(team => team.eliminatedRound === null);
  const championId = state.matchups.find(matchup => matchup.round === 4)?.winnerTeamId;
  const champion = state.teams.find(team => team.id === championId);
  const title = review ? 'Review your teams' : lobby ? <>Your first pick <em>{next}</em></>
    : drafting ? draft.status === 'paused' ? 'Draft paused' : yourTurn ? 'You’re on the clock' : next ? <>You’re up at <em>{next}</em></> : 'Your picks are in'
    : phase === 'archived' ? champion?.name : rounds[state.round - 1];
  const roundsPerTeam = draftRounds(state.rules);
  const caption = review ? mine.length + ' teams of ' + roundsPerTeam + '. Swap players before kickoff.'
    : lobby && pooled ? mine.length * roundsPerTeam + ' picks · One pool · ' + count(mine.length, 'team')
    : lobby ? count(mine.length, 'team') + ' · ' + mine.length * roundsPerTeam + ' picks · ' + roundsPerTeam + ' rounds'
    : drafting ? [pickingName, 'Pick ' + pickLabel(draft.picks.length), draft.picks.length + ' of ' + draftPickCount(state) + ' complete'].filter(Boolean).join(' · ')
    : phase === 'archived' ? 'Super Bowl winner · Season complete'
    : alive.length ? alive.length + ' of your ' + count(mine.length, 'team') + ' still in contention' : 'Your teams are out. Follow the rest of the bracket.';
  const Icon = lobby ? ListOrdered : drafting ? Radio : Trophy;
  return <section className="league-moment">
    <div className="moment-heading">
      <div className="moment-kicker"><Icon size={17} aria-hidden="true" />
        {review ? 'Draft complete' : pooled && lobby ? 'Draft pool' : lobby ? 'Snake draft' : drafting ? isBenchRound(state) ? 'Bench picks' : 'Draft room' : phase === 'archived' ? 'League champion' : 'Playoffs'}
      </div>
      <h2>{title}</h2>
      <p>{caption}</p>
    </div>
    <div className="home-actions">
      <Button variant="accent" onClick={() => review ? onTeam(mine[0].id) : navigate(lobby || drafting ? 'draft' : 'matchups')}>
        {review ? 'Review teams' : lobby ? 'Open draft lobby' : drafting ? 'Enter draft room' : 'See matchups'} <ArrowRight size={17} aria-hidden="true" />
      </Button>
      {lobby ? practiceAction : <Button className="moment-secondary" onClick={() => review ? navigate('matchups') : onTeam(mine[0]?.id ?? '')}>
        {review ? 'See matchups' : drafting && pooled ? 'View pool' : 'View rosters'}</Button>}
    </div>
  </section>;
}

function Jersey({ number }: { number: number }) {
  return <svg className="team-jersey" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="currentColor" d="M15 4 8 7 1 18l8 5 3-4-1 23a49 49 0 0 0 26 0l-1-23 3 4 8-5-7-11-7-3c-2 7-16 7-18 0Z" />
    <path d="m4 14 7 4m33-4-7 4M16 4c1 8 15 8 16 0" fill="none" stroke="#fff" strokeWidth="2" opacity=".7" />
    <path d="M14 16v24m20-24v24" stroke="#000" strokeWidth="1.5" opacity=".16"/>
    <text textAnchor="middle" x="24" y="33" fill="white">{String(number).padStart(2,'0')}</text>
  </svg>;
}

function YourTeams({ state, mine, navigate, onTeam, picks }: PersonalHome) {
  return <Panel title="Your teams" className="home-teams" accessory={
    <Button variant="quiet" onClick={() => navigate('teams')}>View teams <ArrowRight size={15} aria-hidden="true" /></Button>}>
    {mine.map((team, index) => {
      const seat = state.draft.order.indexOf(team.id);
      const next = picks.byTeam.get(team.id);
      const queued = state.draft.queues[team.id]?.length ?? 0;
      const eliminated = team.eliminatedRound;
      const status = state.phase === 'setup' ? 'Seat ' + (seat + 1) + ' · ' + queued + ' queued'
        : state.phase === 'draft' ? state.draft.picks.filter(pick => pick.teamId === team.id && pick.playerId).length + ' drafted'
        : eliminated ? 'Out in ' + rounds[eliminated - 1] : count(team.playerIds.length, 'player') + ' · ' + Object.keys(team.lineup).length + ' starters';
      return <button type="button" key={team.id} className="home-team" onClick={() => onTeam(team.id)}>
        <Jersey number={index + 1} />
        <span><strong>{team.name}</strong><small>{status}</small></span>
        {next ? <span className="team-pick"><small>{state.phase === 'setup' ? 'First pick' : 'Next pick'}</small>{next}</span>
          : <span className="team-status">{eliminated ? 'Out' : state.phase === 'draft' ? 'Drafted' : state.phase === 'archived' ? 'Champion' : 'Active'}</span>}
        <ChevronRight size={16} aria-hidden="true" />
      </button>;
    })}
  </Panel>;
}

function Details({ state, navigate, commissioner }: HomeProps) {
  const { draft, managers } = state;
  const before = state.phase === 'setup' || state.phase === 'draft';
  return <Panel className="league-details" title={before ? 'Draft details' : 'Playoff bracket'} accessory={
    <Button variant="quiet" onClick={() => navigate('setup')}>{state.phase === 'setup' && commissioner ? 'Edit settings' : 'View rules'} <ArrowRight size={15} aria-hidden="true" /></Button>}>
    {before ? <dl>
      <div><dt><UsersRound />Managers</dt><dd>{managers.length}</dd></div>
      <div><dt><Armchair />Bench per team</dt><dd>{count(benchSpots(state.rules), 'spot')}</dd></div>
      <div><dt><Flag />Player pool</dt><dd>{state.players.length} options</dd></div>
      <div><dt><Clock3 />Pick clock</dt><dd>{draft.clock ? draft.clock.seconds + ' seconds' : 'Off'}</dd></div>
      <div><dt><ListOrdered />Draft order</dt><dd><button type="button" onClick={() => navigate('draft')}>{state.phase === 'setup' ? 'View seats' : 'Draft room'} <ChevronRight size={14} /></button></dd></div>
    </dl> : <ol>{rounds.map((name, index) =>
      <li key={name} aria-current={state.round === index + 1 ? 'step' : undefined}>
        <span>{name}</span><strong>{16 / 2 ** index} teams</strong>
      </li>)}</ol>}
  </Panel>;
}

const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function Home(props: HomeProps) {
  const { state, viewerId, commissioner, inviting, active, setupDirty } = props;
  const mine = state.teams.filter(team => team.managerId === viewerId);
  const picks = homePicks(state, viewerId);
  const viewer = state.managers.find(manager => manager.id === viewerId);
  return <div className="league-home">
    <div className="league-heading">
      <div>
        <div className="eyebrow">{state.nfl ? state.nfl.season + ' NFL playoffs' : 'Demo league'}
          <span>{state.nfl ? state.nfl.projected ? 'Projected field' : 'Playoff field' : 'Sample data'}</span>
        </div>
        <h1>{state.name}</h1>
        {!commissioner && <p>Signed in as {viewer?.name}</p>}
      </div>
      {commissioner && active && <LeagueHub state={state} setupDirty={setupDirty} />}
    </div>
    <LeagueMoment {...props} mine={mine} picks={picks} />
    {commissioner && active && <Managers autoOpen={inviting} state={state} />}
    <div className="home-columns">
      {state.rules.draftDestination === 'pool' && state.draft.status !== 'complete'
        ? <PoolOverview state={state} viewerId={viewerId} openPool={() => props.onTeam(mine[0]?.id ?? '')} />
        : <YourTeams {...props} mine={mine} picks={picks} />}
      <aside>
        <Details {...props} />
        {state.audit.length > 0 && <Panel title="League activity">
          <ol className="activity-list">
            {state.audit.slice(-5).reverse().map(event => <li key={event.id}>
              <span>{event.summary}</span><time dateTime={new Date(event.at).toISOString()}>{date.format(event.at)}</time>
            </li>)}
          </ol>
        </Panel>}
      </aside>
    </div>
  </div>;
}
