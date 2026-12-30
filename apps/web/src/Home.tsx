import { lazy, Suspense, useContext, type ReactNode } from 'react';
import { Armchair, ArrowRight, ChevronLeft, ChevronRight, Clock3, Fingerprint, Flag, ListOrdered, Radio, SlidersHorizontal, UsersRound } from 'lucide-react';
import { benchSpots, draftClockLabel, draftLayout, draftPickCount, draftRounds, draftSeat, isBenchRound, getCurrentDraftTeam, type LeagueState, type Team } from '@howieszn/domain';
import { homePicks, pickLabel } from './pickScheduleModel';
import { WeekTiming } from './WeekTiming';
import { DraftTime } from './DraftTime';
import { PoolOverview } from './PoolOverview';
import { LeagueHub } from './LeagueHub';
import { Managers } from './Managers';
import { Button, Panel, RecoveryContext } from './controls';
import type { FeedStatus } from '@howieszn/client';
import type { View } from './usePages';
import './home.css';
import './manager-account.css';

const GameDayHome = lazy(() => import('./GameDayHome').catch(() => ({
  default: ({ children }: { children: ReactNode }) => <>
    <Panel title="Matchups unavailable"><p className="panel-body">Reconnect and reload to see your matchups.</p></Panel>
    {children}
  </>,
})));

export type HomeProps = {
  state: LeagueState; viewerId: string; feed?: FeedStatus; commissioner: boolean; serverOffsetMs: number;
  setupAccount?: () => void; launch: ReactNode; openTools: () => void; inviting: boolean; active: boolean; setupDirty: boolean; practiceAction: ReactNode;
  navigate: (view: View | 'matchups/nfl') => void; onTeam: (id: string) => void; onTiming: () => void;
  onGame: (game: { round: number; number: number }) => void; onScores: () => void;
};
const rounds = ['Wild Card', 'Divisional', 'Conference', 'Super Bowl'];
const count = (value: number, unit: string) => value + ' ' + unit + (value === 1 ? '' : 's');

type PersonalHome = HomeProps & { mine: Team[]; picks: ReturnType<typeof homePicks> };

function DraftMoment({ state, viewerId, navigate, onTeam, practiceAction, mine, picks }: PersonalHome) {
  const { phase, draft } = state;
  const lobby = phase === 'setup';
  const drafting = phase === 'draft';
  const picking = drafting ? getCurrentDraftTeam(state) : null;
  const yourTurn = picking?.managerId === viewerId;
  const next = picks.next;
  const pooled = state.rules.draftDestination === 'pool';
  const { width, rounds, style } = draftLayout(state);
  const pickingName = pooled || (state.rules.benchAllocation === 'manager' && isBenchRound(state)) ? state.managers.find(m => m.id === picking?.managerId)?.name : picking?.name;
  const title = lobby ? <>Your first pick <em>{next}</em></>
    : draft.status === 'paused' ? 'Draft paused' : yourTurn ? 'You’re on the clock'
    : next ? <>You’re up at <em>{next}</em></> : 'Your picks are in';
  const roundsPerTeam = draftRounds(state.rules);
  const caption = lobby ? count(mine.length, 'team') + ' · ' + mine.length * roundsPerTeam + ' picks · ' + rounds + ' rounds'
    : [pickingName, 'Pick ' + pickLabel(draft.picks.length, width), draft.picks.length + ' of ' + draftPickCount(state) + ' complete'].filter(Boolean).join(' · ');
  const Icon = lobby ? ListOrdered : Radio;
  return <section className="league-moment">
    <div className="moment-heading">
      <div className="moment-kicker"><Icon size={17} aria-hidden="true" />
        {lobby ? (style === 'linear' ? 'Linear' : 'Snake') + (pooled ? ' · Draft pool' : ' draft') : isBenchRound(state) ? 'Bench picks' : 'Draft room'}
      </div>
      <h2>{title}</h2>
      <p>{caption}</p>
    </div>
    <div className="home-actions">
      <Button variant="accent" onClick={() => navigate('draft')}>
        {lobby ? 'Open draft lobby' : 'Enter draft room'} <ArrowRight size={17} aria-hidden="true" />
      </Button>
      {lobby ? practiceAction : <Button className="moment-secondary" onClick={() => onTeam(mine[0]?.id ?? '')}>
        {pooled ? 'View pool' : 'View rosters'}</Button>}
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
      const seat = draftSeat(state, team.id);
      const next = picks.byTeam.get(team.id);
      const queued = state.draft.queues[team.id]?.length ?? 0;
      const status = state.phase === 'setup' ? 'Seat ' + seat + ' · ' + queued + ' queued'
        : state.draft.picks.filter(pick => pick.teamId === team.id && pick.playerId).length + ' drafted';
      return <button type="button" key={team.id} className="home-team" onClick={() => onTeam(team.id)}>
        <Jersey number={index + 1} />
        <span><strong>{team.name}</strong><small>{status}</small></span>
        {next ? <span className="team-pick"><small>{state.phase === 'setup' ? 'First pick' : 'Next pick'}</small>{next}</span>
          : <span className="team-status">Drafted</span>}
        <ChevronRight size={16} aria-hidden="true" />
      </button>;
    })}
  </Panel>;
}

function Details({ state, navigate, commissioner }: HomeProps) {
  const { draft, managers } = state;
  const before = state.phase === 'setup' || state.phase === 'draft';
  return <Panel className="league-details" title={before ? 'Draft details' : state.liveWeek ? 'Week 16' : 'Playoff bracket'} accessory={
    <Button variant="quiet" onClick={() => navigate('setup')}>{state.phase === 'setup' && commissioner ? 'Edit settings' : 'View rules'} <ArrowRight size={15} aria-hidden="true" /></Button>}>
    {before ? <dl>
      <div><dt><UsersRound />Managers</dt><dd>{managers.length}</dd></div>
      <div><dt><Armchair />Bench per team</dt><dd>{count(benchSpots(state.rules), 'spot')}</dd></div>
      <div><dt><Flag />Player pool</dt><dd>{state.players.length} options</dd></div>
      <div><dt><Clock3 />Pick clock</dt><dd>{draftClockLabel(draft.clock?.seconds ?? 0)}</dd></div>
      <div><dt><ListOrdered />Draft order</dt><dd><button type="button" onClick={() => navigate('draft')}>{state.phase === 'setup' ? 'View seats' : 'Draft room'} <ChevronRight size={14} /></button></dd></div>
    </dl> : state.liveWeek ? <dl>
      <div><dt><UsersRound />Format</dt><dd>8 matchups</dd></div>
      <div><dt><Radio />Scoring</dt><dd>Week 16 only</dd></div>
      <div><dt><Flag />Results</dt><dd>Ties stand</dd></div>
    </dl> : <ol>{rounds.map((name, index) =>
      <li key={name} aria-current={state.round === index + 1 ? 'step' : undefined}>
        <span>{name}</span><strong>{16 / 2 ** index} teams</strong>
      </li>)}</ol>}
  </Panel>;
}

const LeagueActivity = lazy(() => import('./LeagueActivity').then(m => ({ default: m.LeagueActivity })).catch(() => ({ default: () => null })));

export function Home(props: HomeProps) {
  const { state, viewerId, commissioner, inviting, active, setupDirty } = props;
  const recovery = useContext(RecoveryContext);
  if (!active) return null;
  const mine = state.teams.filter(team => team.managerId === viewerId);
  const picks = homePicks(state, viewerId);
  const viewer = state.managers.find(manager => manager.id === viewerId);
  const managers = commissioner && <>
    <Panel className="managers"><button type="button" className="managers-toggle" onClick={props.openTools} aria-haspopup="dialog">
      <SlidersHorizontal size={18} aria-hidden />Commissioner tools<span /><ChevronRight size={17} aria-hidden />
    </button></Panel>
    <Managers autoOpen={inviting} state={state} />
  </>;
  const sidebar = <>
    <Details {...props} />
    <Suspense fallback={null}><LeagueActivity state={state} onGame={props.onGame} /></Suspense>
  </>;
  return <div className="league-home">
    <Button variant="quiet" className="all-leagues" disabled={recovery.pending || recovery.uncertain} onClick={() => {
      if (!setupDirty || window.confirm('Leaving this league will discard your unsaved setup changes. Continue?')) {
        window.location.assign('/leagues.html');
      }
    }}><ChevronLeft size={16} aria-hidden />All leagues &amp; seasons</Button>
    <div className="league-heading">
      <div>
        <div className="eyebrow">{state.liveWeek ? 'Week 16' : state.rehearsal ? 'Rehearsal' : state.nfl ? state.nfl.season + ' NFL playoffs' : 'Demo league'}
          <span>{state.liveWeek ? 'Live rehearsal' : state.rehearsal ? 'Simulated scores' : state.nfl ? state.nfl.projected ? 'Projected field' : 'Playoff field' : 'Sample data'}</span>
        </div>
        <h1>{state.name}</h1>
        {!commissioner && <p>Signed in as {viewer?.name}</p>}
      </div>
      {commissioner && <LeagueHub state={state} serverOffsetMs={props.serverOffsetMs} setupDirty={setupDirty} />}
    </div>
    {props.setupAccount && state.phase !== 'draft' && <Panel className="ma-welcome">
      <Fingerprint size={24} aria-hidden />
      <div><strong>Keep your spot on any device</strong><p>Save a passkey or backup code to get back to your {mine.length === 1 ? 'team' : 'teams'} without a new invite.</p></div>
      <Button onClick={props.setupAccount} aria-haspopup="dialog">Set up sign-in</Button>
    </Panel>}
    {state.phase === 'setup' || state.phase === 'draft' ? <>
      <DraftMoment {...props} mine={mine} picks={picks} />
      {state.liveWeek && <WeekTiming state={state} now={Date.now() + props.serverOffsetMs} />}
      {props.launch && <div className="panel dr-checkin">{props.launch}</div>}
      {state.phase === 'setup' && <DraftTime state={state} serverOffsetMs={props.serverOffsetMs}
        commissioner={commissioner} onEdit={props.onTiming} />}
      {managers}
      <div className="home-columns">
        {state.rules.draftDestination === 'pool'
          ? <PoolOverview state={state} viewerId={viewerId} openPool={() => props.onTeam(mine[0]?.id ?? '')} />
          : <YourTeams {...props} mine={mine} picks={picks} />}
        <aside>{sidebar}</aside>
      </div>
    </> : <Suspense fallback={<p role="status">Loading your matchups…</p>}>
      <GameDayHome {...props}>{managers}{sidebar}</GameDayHome>
    </Suspense>}
  </div>;
}
