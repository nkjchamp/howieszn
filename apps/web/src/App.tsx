import { useManagerAccount } from './managerAccess';
import { FastForward } from 'lucide-react';
import { ShareScores } from './ShareScores';
import { PlayoffBracket, MatchupPreview, NextMatchup, sectionTitle } from './PlayoffBracket';
import { bracketCodes, draftClockLabel, playoffBracket, type BracketSection } from '@howieszn/domain';
import type { GamePosition, MatchupsView, Page } from './usePages';
import { ArrowLeft } from 'lucide-react';
import { DraftPath, LineupChoice, LineupGuide, TeamTabs } from './LineupGuide';
import type { LineupPlan } from './lineupPlan';
import { ReservePanel, playerStatus, useLineupNow } from './ReservePanel';
import { sharedBenchClosed } from '@howieszn/client';
import { guideFor, initialGuide } from './invitationGuide';
import { leagueId, leagueQuery } from './leagueUrl';
import { LeagueNavigation } from './LeagueNavigation';
import { PoolOverview } from './PoolOverview';
import { Home } from './Home';
import './gameday.css';
import { MatchupStarters } from './MatchupStarters';
import { useScoreChanges } from './ScoreChanges';
import { DraftCheckIn, type CheckInProps } from './DraftCheckIn';
import { WeekTiming } from './WeekTiming';
import { DraftTime } from './DraftTime';
import { ReadyStart, StartDraft } from './StartDraft';
import type { FeedStatus } from '@howieszn/client';
import { lazy, Suspense, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { SLOTS, benchSpots, draftLayout, draftRates, seasonScore, draftPickCount, draftRounds, isBenchRound, maxBenchSpots, canArrangePool, canFitDraftPlayer, draftPool, draftQueueKey, remainingPoolSlots } from '@howieszn/domain';
import { pickLabel } from './pickScheduleModel';
import { PickSchedule } from './PickSchedule';
import { LastPick } from './DraftLive';
import { movePriority, queuePreview, rankedAdditions } from './draftLiveModel';
import { ArrowUpToLine } from 'lucide-react';
import { practiceOrder, type ProposedPractice } from './practiceOrder';
import { DraftPlayers, RateInfo } from './DraftPlayers';
import { DraftDepth } from './DraftDepth';
import { ShortlistDialog, useShortlist } from './Shortlist';
import { Opener, PlayerComparison, RecentScores, ResearchTools } from './PlayerResearch';
import { openerLabel } from './draftResearchModel';
import { wildCardMatchups } from '@howieszn/client';
import { ChartNoAxesColumn, Star } from 'lucide-react';
import { DraftBoard } from './DraftBoard';
import { DraftOrderSummary } from './DraftOrder';
import { Button, Modal, Panel, PositionBadge, RecoveryContext } from './controls';
import { usePracticeStorage } from './practiceStorage';
import { UndoPick } from './UndoPick';
import { DraftAlerts, TurnBanner } from './DraftAlerts';
import { History } from 'lucide-react';
import './draft-tools.css';
import { Setup } from './Setup';
import { usePages } from './usePages';
import {
  ArrowDown as DraftDown, ArrowUp as DraftUp, Check as DraftCheck, Grid2X2 as DraftGrid,
  LockKeyhole as DraftLock, Pause as DraftPause, Play as DraftPlay,
  Search as DraftSearch, X as DraftX,
} from 'lucide-react';
import { PickClock, PickClockSettings, usePickExpired } from './PickClock';
import { ClientError, everyoneReady, useLeague } from '@howieszn/client';
import { canAssignLineup, computeMatchup, currentRoster, draftedRoster, draftOrderIssue, draftPositionLimits, draftTeamIdAt, eligibleSlots, fitRoster, getCurrentDraftTeam, hasPublishedResult, nflAlive, scorePlayer, scoreTeam, settledLineup } from '@howieszn/domain';
import type { Command, LeagueState, Matchup, Player, Position, Slot, Team } from '@howieszn/domain';

import type { CommissionerView } from './commissionerModel';

const HowToPlay = lazy(() => import('./HowToPlay').catch(() => ({
  default: ({ close }: { close: () => void }) => <Modal title="How to play" onClose={close}>
    <p className="modal-body">Reconnect and reload, then choose How to play from your profile.</p></Modal>,
})));

const ManagerAccount = lazy(() => import('./ManagerAccount').then(m => ({ default: m.ManagerAccount })).catch(() => ({
  default: ({ account }: { account: ReturnType<typeof useManagerAccount> }) => <Modal title="Manager account" onClose={() => account.show(false)}>
    <div className="modal-body">Reconnect and reload to manage your sign-in methods.</div>
  </Modal>,
})));
const CommissionerTools = lazy(() => import('./CommissionerTools').then(m => ({ default: m.CommissionerTools })).catch(() => ({
  default: ({ close }: { close: () => void }) => <Modal title="Commissioner tools unavailable" onClose={close}>
    <p className="modal-body">Reconnect and reload to manage the league.</p></Modal>,
})));

const ManagerRecap = lazy(() => import('./ManagerRecap').then(m => ({ default: m.ManagerRecap })).catch(() => ({
  default: () => <p className="callout">Reload to see your recap.</p>,
})));

const PoolSplit = lazy(() => import('./PoolSplit').then(m => ({ default: m.PoolSplit })).catch(() => ({
  default: () => <p className="callout">Reload to arrange your teams.</p>,
})));

const rehearsalModule = () => import('./Rehearsal');
const Rehearsal = lazy(() => rehearsalModule().then(m => ({ default: m.Rehearsal })).catch(() => ({
  default: () => <p className="callout">Reload to reconnect to rehearsal controls.</p>,
})));
const LineupReady = lazy(() => rehearsalModule().then(m => ({ default: m.LineupReady })).catch(() => ({
  default: () => <p className="callout">Reload to check in for this round.</p>,
})));
const Practice = lazy(() => import('./Practice').then(({ Practice }) => ({ default: Practice })).catch(() => ({
  default: () => <main className="loading-screen"><h1>Practice unavailable</h1>
    <p>Reconnect and reload to practice.</p><Button onClick={() => history.back()}>Back</Button></main>,
})));
const DraftHistory = lazy(() => import('./DraftHistory').then(({ DraftHistory }) => ({ default: DraftHistory })).catch(() => ({
  default: ({ close }: { close: () => void }) => <Modal title="History unavailable" onClose={close}>
    <p className="modal-body">Reconnect and reload to see draft history.</p></Modal>,
})));

// Load the growing release archive only when someone opens What's new.
const ReleaseLog = lazy(() => import('./ReleaseLog').then(({ ReleaseLog }) => ({ default: ReleaseLog })).catch(() => ({
  default: () => <main className="loading-screen"><h1>Release log unavailable</h1>
    <p>Reconnect and reload to see the latest changes.</p><Button onClick={() => history.back()}>Back</Button></main>,
})));

const Scoreboard = lazy(() => import('./Scoreboard').then(({ Scoreboard }) => ({ default: Scoreboard })).catch(() => ({
  default: () => <Panel title="League scores unavailable"><div className="panel-body">Reconnect and reload to see league scores.</div></Panel>,
})));

const NflScores = lazy(() => import('./NflScores').then(({ NflScores }) => ({ default: NflScores })).catch(() => ({
  default: () => <Panel title="NFL scores unavailable"><div className="panel-body">Reconnect and reload to see current scores.</div></Panel>,
})));

type Send = (command: Command, expectedRevision?: number, commandId?: string) => Promise<void>;
interface SharedProps { commissioner: boolean; state: LeagueState; viewerId: string; send: Send; pending: boolean; writable: boolean; notify: (message: string) => void }
const POSITIONS: Position[] = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];
const ROUNDS = ['Wild Card', 'Divisional', 'Conference', 'Super Bowl'];
const money = (value: number) => value.toFixed(2);
const clone = <T,>(value: T): T => structuredClone(value);
const playerById = (state: LeagueState, id?: string) => state.players.find(player => player.id === id);
const teamById = (state: LeagueState, id?: string) => state.teams.find(team => team.id === id);
const shortTeam = (team: Team) => team.name.replace(' · ', ' ');
const isOwn = (team: Team, viewerId: string) => team.managerId === viewerId;
function errorMessage(cause: unknown): string { return cause instanceof Error ? cause.message : 'That action was not accepted. Try again.'; }
function gameLocked(state: LeagueState, player: Player, now: number): boolean { const game = state.games.find(game => game.round === state.round && game.nflTeams.includes(player.nflTeam)); return Boolean(game && (game.status !== 'scheduled' || game.startsAt <= now)); }
export function App() {
  const league = useLeague('', leagueId);
  const { view, setupPage, navigate, backToLeague, game, openGame, section, openSection, matchupsView, scoreRound, changeScoreRound, closeMatchup, fromHome } = usePages();
  const homeOrigin = useRef<string>(undefined);
  useEffect(() => {
    if (view !== 'home' || !homeOrigin.current) return;
    document.querySelector<HTMLElement>(homeOrigin.current)?.focus();
    homeOrigin.current = undefined;
  }, [view]);
  const [tool, setTool] = useState<CommissionerView | null>(null);
  const [rehearsing, setRehearsing] = useState(false);
  const [lineupDirty, setLineupDirty] = useState(false);
  const [setupDirty, setSetupDirty] = useState(false);
  const [proposal, setProposal] = useState<ProposedPractice | null>(null);
  useEffect(() => { if (view !== 'practice') setProposal(null); }, [view]);
  function previewOrder(plan: ProposedPractice) {
    setProposal(plan);
    navigate('practice');
  }
  const [teamId, setTeamId] = useState('');
  const [notice, setNotice] = useState('');
  const [inviting, setInviting] = useState(false);
  function invite() { setInviting(true); navigate('home'); }
  useEffect(() => { if (view !== 'home') setInviting(false); }, [view]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [leaving, setLeaving] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  async function signOut() {
    setSignOutError('');
    try {
      const response = await fetch('/api/sign-out' + leagueQuery, { method: 'POST', signal: AbortSignal.timeout(10_000) });
      if (!response.ok && response.status !== 401) throw new Error();
      setSignedOut(true);
    } catch {
      setSignOutError('Couldn’t confirm sign-out. Check your connection and try again.');
    }
  }
  const [confirmed, setConfirmed] = useState(0);
  async function confirmPreviousAction() { try { await league.retryLastCommand(); setConfirmed(value => value + 1); setNotice('Previous action confirmed. Latest saved league state loaded.'); } catch { /* The client exposes the confirmed failure or retains the recovery action. */ } }
  const viewer = league.state?.managers.find(manager => manager.id === league.viewerId);
  const commissioner = Boolean(viewer?.commissioner);
  const managerKey = viewer && !commissioner && league.state?.nfl ? league.state.id + ':' + viewer.id : undefined;
  const account = useManagerAccount(managerKey);
  const openAccount = managerKey ? () => account.show(true) : undefined;
  const identity = viewer ? `${viewer.name} · ${commissioner ? 'Commissioner' : 'Manager'}` : '';
  const state = league.state;
  const [guide, setGuide] = useState(initialGuide);
  const visibleGuide = state && viewer ? guideFor(guide, state, viewer) : guide;
  useEffect(() => {
    if (!viewer) return;
    if (location.pathname === '/how-to-play' || location.hash === '#welcome') {
      history.replaceState(history.state, '', '/' + leagueQuery);
      try { sessionStorage.removeItem('howieszn.joined'); } catch { /* Storage disabled. */ }
    }
    if (guide !== visibleGuide) setGuide(visibleGuide);
  }, [guide, visibleGuide, viewer]);
  const showGuide = () => setGuide('replay');
  const writable = league.status === 'connected' && !league.pending && !league.uncertainCommand;
  const pendingCorrections = state?.matchups.filter(matchup => matchup.correction?.status === 'pending') ?? [];
  const changedCaptures = state?.matchups.filter(matchup => matchup.correction?.status === 'applied' && matchup.correction.requiresLineupReview) ?? [];
  const shared = state ? { commissioner, state, viewerId: league.viewerId, pending: league.pending, writable, send: league.send, notify: setNotice } : null;
  // A reset reuses team and pick IDs. Drop old confirmations, unsaved lineups and
  // matchup selections even when a reconnect skipped the intermediate lobby.
  const resetRevision = state ? state.draft.resetRevision ?? 0 : undefined;
  const previousReset = useRef(resetRevision);
  useEffect(() => {
    const prior = previousReset.current;
    previousReset.current = resetRevision;
    if (resetRevision === undefined || prior === undefined || resetRevision === prior) return;
    setTool(null);
    setRehearsing(false);
    setTeamId('');
    setLineupDirty(false);
    setSetupDirty(false);
    setNotice('Draft reset. Your league settings and matchups are saved.');
    if (view !== 'updates' && view !== 'practice') navigate('draft');
  }, [resetRevision]);
  const launch = state && everyoneReady(state, league.draftReady) && <ReadyStart
    state={state} commissioner={commissioner} setupDirty={setupDirty} disabled={!writable}
    serverOffsetMs={league.serverOffsetMs} start={() => {
      void league.send({ type: 'draft.start', requireReady: true }, state.revision)
        .then(() => { if (view === 'home') navigate('draft'); })
        .catch(() => { /* The shared client shows a failed or unconfirmed start. */ });
    }} />;
  const previousRound = useRef(state?.round);
  useEffect(() => {
    if (state?.rehearsal && previousRound.current !== state.round) {
      setTeamId(previous => state.teams.some(t => t.id === previous && t.managerId === league.viewerId && !t.eliminatedRound) ? previous : '');
    }
    previousRound.current = state?.round;
  }, [state?.round, state?.rehearsal, league.viewerId]);
  const practicing = view === 'practice' && !!state;
  const updates = view === 'updates' && !!state;
  const practice = usePracticeStorage(state?.id, league.viewerId, signedOut || league.error?.code === 'INVALID_SESSION', practicing);
  const practiceAction = <Button className="practice-open" onClick={() => navigate('practice')} disabled={league.pending || league.uncertainCommand}>{practice.resume ? 'Resume practice' : 'Practice draft'}</Button>;
  const canSignOut = !commissioner || league.commissionerSession;
  const wasCommissioner = league.commissionerSession || league.viewerId === 'alex';
  if (signedOut || league.error?.code === 'INVALID_SESSION') return <main className="loading-screen">
    <div className="eyebrow">Howieszn</div><h1>{signedOut ? 'Signed out' : wasCommissioner ? 'Session ended' : 'Manager access ended'}</h1>
    {wasCommissioner ? <>
      <p>Your league is saved. Sign in again to continue.</p>
      <a href={'/sign-in' + leagueQuery} className="button primary">Sign in</a>
    </> : <>
      <p>Your teams and picks are saved. Use your passkey or backup code, or ask your commissioner for a private link.</p>
      <a href={'/sign-in' + leagueQuery} className="button primary">Manager sign-in</a>
    </>}
  </main>;
  return <>
  {viewer && state && visibleGuide && visibleGuide !== 'pending' &&
    <Suspense fallback={null}><HowToPlay state={state} viewerId={viewer.id} close={() => setGuide(null)}
      enter={visibleGuide === 'replay' ? undefined : () => navigate(state.phase === 'draft' ? 'draft' : 'home')} /></Suspense>}
  {practicing && <Suspense fallback={<main className="loading-screen" role="status">Opening practice…</main>}><Practice key={practice.storageKey} storageKey={practice.storageKey}
    league={state} proposal={proposal}
    leagueOrder={practiceOrder({ teams: state.teams, managers: state.managers, order: state.draft.order }, league.viewerId)}
    onBack={backToLeague} timedLeague={state.draft.status === 'running' && !!state.draft.clock}
    onDraft={() => navigate('draft')}
    renderRoom={props => <DraftRoom {...props} practice rateRules={state.rules} rankScope={{ leagueId: state.id, viewerId: league.viewerId }} commissioner={false} serverOffsetMs={0} pending={false} writable />} /></Suspense>}
  {updates && <Suspense fallback={<main className="loading-screen" role="status">Opening the release log…</main>}>
    <ReleaseLog storageKey={JSON.stringify([state.id, league.viewerId])} onGo={path => path === '/how-to-play' ? showGuide() : navigate(({
    '/': 'home', '/setup/timing': 'setup/timing', '/draft': 'draft', '/teams': 'teams', '/matchups/scores': 'matchups/scores',
    '/practice': 'practice', '/matchups': 'matchups', '/setup': 'setup', '/setup/rosters': 'setup/rosters', '/setup/order': 'setup/order', '/setup/scoring': 'setup/scoring', '/updates': 'updates',
  } as const)[path])} /></Suspense>}
  <div hidden={practicing || updates}>
  <RecoveryContext.Provider value={{ uncertain: league.uncertainCommand, pending: league.pending, confirmed, confirm: () => { void confirmPreviousAction(); } }}><>
    <LeagueNavigation showGuide={showGuide} openAccount={openAccount} openTools={() => setTool('tools')} navigate={navigate} view={view} commissioner={commissioner}
      name={viewer?.name} identity={identity} leagueName={state?.name} demo={state?.fixture} showRehearsal={state?.rehearsal ? () => setRehearsing(true) : undefined}
      status={league.status} pending={league.pending} signOut={canSignOut ? () => setLeaving(true) : undefined} />
    {state && !practicing && !updates && <TurnBanner state={state} viewerId={league.viewerId} serverOffsetMs={league.serverOffsetMs}
      connected={league.status === 'connected'} show={view !== 'draft' && view !== 'home'} onDraft={() => navigate('draft')} />}
    {(league.error || league.uncertainCommand) && <div className="global-alert" role="alert"><div><b>{league.uncertainCommand ? 'The previous action is not confirmed.' : league.error?.code === 'REVISION_CONFLICT' ? 'Another update arrived.' : 'Action needs attention.'}</b> {league.uncertainCommand ? 'Your edits are preserved. Confirm its saved result before making another change.' : league.error?.message}</div>{league.uncertainCommand ? <Button variant="primary" disabled={league.pending} onClick={() => { void confirmPreviousAction(); }}>{league.pending ? 'Confirming…' : 'Confirm previous action'}</Button> : <Button variant="quiet" onClick={() => { void league.refresh(); }}>Refresh state</Button>}</div>}
    {pendingCorrections.length > 0 && <div className="global-alert" role="alert"><div><b>{pendingCorrections.length} result {pendingCorrections.length === 1 ? 'needs' : 'need'} commissioner review.</b> Corrected facts changed a published result. The published winner and roster transfers stay in place.</div><Button variant="quiet" onClick={() => navigate('matchups')}>Review corrections</Button></div>}
    {changedCaptures.length > 0 && <div className="global-alert" role="status"><div><b>A stat correction changed advancement.</b> The result and roster transfer were updated inside the correction window. Review the affected next-round lineups.</div><Button variant="quiet" onClick={() => navigate('matchups')}>View changed result</Button></div>}
    {notice && <div className="notice" role="status"><span>{notice}</span><button aria-label="Dismiss notice" onClick={() => setNotice('')}>×</button></div>}
    {!state ? <main className="loading-screen"><div className="eyebrow">Howieszn</div><h1>{league.loading ? 'Opening your league.' : 'Your league server is offline.'}</h1><p>{league.loading ? 'Getting the latest saved state.' : 'Check your connection and try again. Your league stays saved.'}</p>{!league.loading && <Button variant="primary" onClick={() => { void league.refresh(); }}>Reconnect</Button>}</main> : <main className={`app-main ${view === 'draft' ? 'app-main-draft' : ''}`}>
      {account.open && managerKey && viewer && <Suspense fallback={null}><ManagerAccount name={viewer.name} league={state.name} account={account} /></Suspense>}
      {tool && commissioner && <Suspense fallback={null}>
        <CommissionerTools {...shared!} view={tool} open={setTool} close={() => setTool(null)} serverOffsetMs={league.serverOffsetMs} />
      </Suspense>}
      {(state.rehearsal || (state.liveWeek && state.phase === 'draft')) && <Suspense fallback={null}><Rehearsal {...shared!} dirty={lineupDirty} navigate={navigate} openGame={openGame}
        visible={!state.liveWeek && (view === 'home' && (state.phase === 'draft' || state.phase === 'active')) || (view === 'matchups' && !game && !section && state.phase === 'active' && commissioner && matchupsView !== 'bracket')}
        open={rehearsing} onOpen={() => setRehearsing(true)} close={() => setRehearsing(false)} /></Suspense>}
      <div hidden={view !== 'home'}><Home {...shared!} setupAccount={account.saved || (!account.methods && !account.failed) ? undefined : openAccount} launch={launch} openTools={() => setTool('tools')} feed={league.feed} serverOffsetMs={league.serverOffsetMs} setupDirty={setupDirty} inviting={inviting} active={view === 'home'}
        onGame={game => { homeOrigin.current = '[data-home-game="' + game.round + '-' + game.number + '"]'; openGame(game); }}
        onScores={() => { homeOrigin.current = '[data-home-scores]'; navigate('matchups/scores'); }}
        onTiming={() => navigate('setup/timing')} practiceAction={practiceAction} navigate={navigate} onTeam={id => { setTeamId(id); navigate('teams'); }} /></div>
      <div hidden={view !== 'setup'}><Setup {...shared!} key={resetRevision} openTools={() => setTool('tools')} serverOffsetMs={league.serverOffsetMs} onInvite={invite} onPractice={previewOrder} setupPage={setupPage} active={view === 'setup'} onDirty={setSetupDirty} navigate={navigate} /></div>
      <div hidden={view !== 'draft'}><DraftRoom {...shared!} launch={view === 'draft' && launch} key={resetRevision} onField={() => setTool('field')} onResetDraft={() => setTool('reset')} onForward={() => setRehearsing(true)} draftReady={league.draftReady} setDraftReady={league.setDraftReady}
        alerts={state.draft.status !== 'complete' && <DraftAlerts state={state} viewerId={league.viewerId} onDraft={() => navigate('draft')}
          connected={league.status === 'connected'} serverOffsetMs={league.serverOffsetMs} />} onTiming={() => navigate('setup/timing')} onTeams={() => { setTeamId(''); navigate('teams'); }} onInvite={invite} setupDirty={setupDirty} onSetup={() => navigate('setup')} onEditOrder={() => navigate('setup/order')} serverOffsetMs={league.serverOffsetMs} practiceAction={practiceAction} /></div>
      <div hidden={view !== 'teams'}><Roster {...shared!} key={resetRevision} onDirty={setLineupDirty} openDraft={() => navigate('draft')} serverOffsetMs={league.serverOffsetMs} teamId={teamId || state.teams.find(team => team.managerId === league.viewerId && team.eliminatedRound === null)?.id || state.teams.find(team => team.managerId === league.viewerId)?.id || ''} setTeamId={setTeamId} /></div>
      <div hidden={view !== 'matchups'}><Matchups {...shared!} key={resetRevision} editBracket={() => setTool('bracket')} serverOffsetMs={league.serverOffsetMs} fromHome={fromHome} tab={matchupsView}
        scoreRound={scoreRound} changeScoreRound={changeScoreRound} closeMatchup={closeMatchup} navigate={navigate} section={section} zoom={openSection} position={game} open={openGame} feed={league.feed} active={view === 'matchups'} onRoster={id => { setTeamId(id); navigate('teams'); }} /></div>
      {state.fixture && commissioner && view !== 'setup' && <ReplayTools {...shared!} />}
      <footer className="app-footer"><span>{state.name} · Round {state.round} · Revision {state.revision}</span><span>{identity}</span>
        {openAccount && <Button variant="quiet" onClick={openAccount}>Manager account</Button>}
        {canSignOut && <Button variant="quiet" disabled={league.pending} onClick={() => setLeaving(true)}>Sign out</Button>}
      </footer>
      {leaving && canSignOut && <Modal title="Sign out of this browser?" onClose={() => setLeaving(false)}>
        <div className="modal-body">{commissioner ? 'Your league stays saved. Other devices stay signed in.' : account.saved
          ? 'Your teams stay saved. Use your passkey or backup code to sign in again.'
          : 'You’ll need a private invite to get back in unless you save a sign-in method first.'}
          {openAccount && !account.saved && <p><Button onClick={() => { setLeaving(false); openAccount(); }}>Save a sign-in method</Button></p>}
          {setupDirty && <p>Signing out clears your unsaved setup changes.</p>}
          {practice.resume && <p>Signing out clears this tab’s practice draft.</p>}
          {signOutError && <p role="alert" className="inline-error">{signOutError}</p>}
        </div>
        <div className="modal-actions">
          <Button onClick={() => setLeaving(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => { void signOut(); }}>Confirm sign out</Button>
        </div>
      </Modal>}
    </main>}
  </></RecoveryContext.Provider>
  </div>
  </>;
}

interface PickConfirmation { playerId: string; teamId: string; pickIndex: number; revision: number }
function DraftRoom({ state, viewerId, commissioner, serverOffsetMs, send, writable, pending, notify, practice = false, rateRules = state.rules, rankScope, practiceAction, alerts, draftReady, setDraftReady, setupDirty, onSetup, onInvite, onEditOrder, onTiming, onTeams, onForward, onField, onResetDraft, launch }: SharedProps & CheckInProps & { launch?: ReactNode; serverOffsetMs: number; practice?: boolean; rateRules?: LeagueState['rules']; rankScope?: { leagueId: string; viewerId: string }; practiceAction?: ReactNode; alerts?: ReactNode; setupDirty?: boolean; onSetup?: () => void; onInvite?: () => void; onEditOrder?: () => void; onTiming?: () => void; onTeams?: () => void; onForward?: () => void; onField?: () => void; onResetDraft?: () => void }) {
  const [logOpen, setLogOpen] = useState(false);
  const boardId = practice ? 'practice-board' : 'draft-full-board';
  const selectId = practice ? 'practice-view-team' : 'draft-view-team';
  const seating = { teams: state.teams, managers: state.managers, order: state.draft.order };
  const lobby = state.draft.status === 'lobby';
  const pooled = state.rules.draftDestination === 'pool';
  const complete = state.draft.status === 'complete';
  const poolHistory = pooled && complete;
  const layout = draftLayout(state);
  const { width, rounds, starterRounds, managerRounds, style } = layout;
  const styleLabel = style === 'linear' ? 'Linear' : 'Snake';
  const picksPerManager = state.teams.length / state.managers.length * draftRounds(state.rules);
  const totalPicks = draftPickCount(state);
  const reserves = benchSpots(state.rules);
  const benchRound = isBenchRound(state);
  const shared = state.rules.benchAllocation === 'manager';
  const overLimit = reserves > maxBenchSpots(state.players);
  const mySeatId = state.teams.find(team => team.managerId === viewerId)?.id;
  const managerName = (team: Team) => state.managers.find(manager => manager.id === team.managerId)!.name;
  const pickingName = (team: Team, index: number) => pooled || (shared && index >= starterRounds * width)
    ? managerName(team) : team.name;
  const target = lobby ? null : getCurrentDraftTeam(state);
  const recovery = useContext(RecoveryContext);
  const [viewTeamId, setViewTeamId] = useState<string>();
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState('ALL');
  const [availableOnly, setAvailableOnly] = useState(!practice || !!target);
  const [fitsOnly, setFitsOnly] = useState(practice && !!target);
  const takenIds = useMemo(() => new Set(state.draft.picks.map(pick => pick.playerId)), [state.draft.picks]);
  // In a shared draft the filter and queue always belong to me, even
  // when another manager is picking or I'm looking through their pool.
  const scopeId = pooled && target ? mySeatId : target?.id;
  const limits = useMemo(() => scopeId ? draftPositionLimits(state, scopeId) : new Set<Position>(), [state, scopeId]);
  const openers = useMemo(() => wildCardMatchups(state), [state.nfl, state.games, state.players, state.rehearsal, state.liveWeek]);
  const [hideByes, setHideByes] = useState(false);
  const [tool, setTool] = useState<'compare' | 'depth' | 'ranks' | null>(null);
  const ranks = useShortlist(rankScope?.leagueId ?? state.id, rankScope?.viewerId ?? viewerId);
  const closeTool = () => setTool(null);
  const eligibleIds = useMemo(() => {
    if ((!pooled && !practice && !state.nfl) || !scopeId) return null;
    // Position determines fit across a manager's pool. Reuse the result for each position.
    const fitsPosition = new Map<Position, boolean>();
    return new Set(state.players.filter(player => {
      if (limits.has(player.position)) return false;
      if (!pooled) return canFitDraftPlayer(state, scopeId, player);
      if (!fitsPosition.has(player.position)) fitsPosition.set(player.position, canFitDraftPlayer(state, scopeId, player));
      return fitsPosition.get(player.position);
    }).map(player => player.id));
  }, [pooled, practice, state, scopeId, limits]);
  const [selectedId, setSelectedId] = useState(() => (eligibleIds && state.players.find(player => !takenIds.has(player.id) && eligibleIds.has(player.id))?.id) ?? state.players[0]?.id ?? '');
  const [researchOpen, setResearchOpen] = useState(false);
  const reviewedPick = useRef<{ id: string; count: number } | null>(null);
  const [mobileTab, setMobileTab] = useState<'players' | 'queue' | 'roster' | 'board'>(practice && state.draft.status === 'complete' ? 'board' : poolHistory ? 'roster' : 'players');
  const previousStatus = useRef(state.draft.status);
  useEffect(() => {
    if (previousStatus.current === 'lobby' && state.draft.status === 'running') {
      setMobileTab('players');
      setBoardExpanded(false);
      setResearchOpen(false);
      setTool(null);
      const room = document.getElementById(boardId)?.closest('.dr-room');
      if (room?.getClientRects().length) window.scrollTo({ top: 0, behavior: 'instant' });
    }
    if (poolHistory && previousStatus.current !== 'complete') {
      setQuery('');
      setPosition('ALL');
      setHideByes(false);
      setTool(null);
      if (!takenIds.has(selectedId)) {
        const first = state.draft.picks.find(pick => pick.playerId)?.playerId;
        if (first) setSelectedId(first);
      }
      setViewTeamId(mySeatId);
      setMobileTab('roster');
      setBoardExpanded(false);
      setResearchOpen(false);
      if (document.getElementById(boardId)?.closest('.dr-room')?.getClientRects().length) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    }
    previousStatus.current = state.draft.status;
  }, [state.draft.status, state.nfl, boardId, pooled, poolHistory, mySeatId, selectedId, takenIds, state.draft.picks]);
  const [browsing, setBrowsing] = useState(false);
  const [boardExpanded, setBoardExpanded] = useState(false);
  const [confirmation, setConfirmation] = useState<PickConfirmation | null>(null);
  const [dialogError, setDialogError] = useState('');
  const queueListRef = useRef<HTMLDivElement>(null);
  const boardTriggerRef = useRef<HTMLButtonElement>(null);
  const mobilePlayersTabRef = useRef<HTMLButtonElement>(null);
  const keyboardReorder = useRef<{ teamId: string; playerId: string; direction: 'first' | 'up' | 'down' } | null>(null);
  useEffect(() => { setDialogError(''); }, [recovery.confirmed]);
  useEffect(() => {
    const changedFocus = (event: FocusEvent) => {
      const intent = keyboardReorder.current;
      if (!intent || !(event.target instanceof Node)) return;
      const row = findQueueRow(intent.playerId, intent.teamId);
      if (event.target !== document.body && !row?.contains(event.target)) keyboardReorder.current = null;
    };
    document.addEventListener('focusin', changedFocus);
    return () => document.removeEventListener('focusin', changedFocus);
  }, []);
  useEffect(() => {
    const mobile = window.matchMedia('(max-width:900px)');
    const changed = (event: MediaQueryListEvent) => { if (!event.matches) setResearchOpen(false); };
    mobile.addEventListener('change', changed);
    return () => mobile.removeEventListener('change', changed);
  }, []);

  const ownTeams = state.teams.filter(team => isOwn(team, viewerId));
  const firstSeat = state.draft.order.find(id => ownTeams.some(team => team.id === id));
  const ownTurn = target?.managerId === viewerId;
  const viewed = teamById(state, viewTeamId ?? (ownTurn ? target?.id : firstSeat)) ?? ownTeams[0] ?? state.teams[0];
  const queueId = pooled && mySeatId ? draftQueueKey(state, mySeatId) : viewed.id;
  const selected = playerById(state, selectedId);
  const averages = useMemo(() => draftRates({ players: state.players, rules: rateRules }), [state.players, rateRules]);
  const season = selected && seasonScore(selected, rateRules);
  useEffect(() => {
    if ((!state.nfl && !pooled) || !target || !ownTurn || researchOpen || tool || confirmation || !availableOnly ||
        (selected && !takenIds.has(selected.id))) return;
    // Keep a drafted player explicitly opened from Compare or My ranks visible for this turn.
    if (reviewedPick.current?.id === selected?.id && reviewedPick.current?.count === state.draft.picks.length) return;
    const preferred = state.draft.queues[draftQueueKey(state, target.id)]?.find(id => !takenIds.has(id) && eligibleIds?.has(id));
    const next = preferred ?? state.players.find(p => !takenIds.has(p.id) && eligibleIds?.has(p.id))?.id;
    if (next) setSelectedId(next);
  }, [state, target, selected, ownTurn, takenIds, availableOnly, researchOpen, tool, confirmation, eligibleIds, pooled]);
  const pickIndex = state.draft.picks.length;
  const paused = state.draft.status === 'paused';
  const clock = state.draft.clock;
  const deadline = state.draft.status === 'running' && clock?.deadlineAt != null ? clock.deadlineAt - serverOffsetMs : null;
  const expired = usePickExpired(deadline);
  const timer = clock && !lobby && !complete && <PickClock deadline={deadline} remainingMs={clock.remainingMs} />;
  const turn = target ? (paused ? 'Paused' : ownTurn ? 'Your pick' : pickingName(target, pickIndex) + ' picking') +
    ' · ' + pickLabel(pickIndex, width) : '';
  const turnDisplay = turn && <div className="pr-turn"><b role="status">{turn}</b>{timer}</div>;
  const clockSettings = <PickClockSettings pooled={pooled} seconds={clock?.seconds ?? 0} paused={paused} writable={writable}
    onChange={commissioner && !(lobby && setupDirty) ? seconds => {
      void act({ type: 'draft.clock', seconds }, seconds ? `Pick clock set to ${draftClockLabel(seconds)}.` : 'Pick clock turned off.');
    } : undefined} />;
  const ownQueue = (pooled && !!mySeatId) || isOwn(viewed, viewerId);
  const yourTurn = ownTurn;
  const activeTurn = yourTurn && !paused && !expired && !complete;
  const destination = activeTurn && pooled ? 'Draft to your pool' :
    activeTurn && shared && benchRound ? 'Your shared bench' : target && pickingName(target, pickIndex);
  const boardVisible = boardExpanded || mobileTab === 'board';
  const boardScrollRef = useRef<HTMLDivElement>(null);
  const boardSeen = useRef(false);
  // Reveal the live pick on first open, then preserve the manager's scroll position.
  useEffect(() => {
    const scroller = boardScrollRef.current;
    if (!boardVisible || !scroller || boardSeen.current) return;
    boardSeen.current = true;
    const current = scroller?.querySelector<HTMLElement>('.board-pick.current');
    if (!current) return;
    const frame = scroller.getBoundingClientRect();
    const pick = current.getBoundingClientRect();
    scroller.scrollLeft += pick.left - frame.left - (frame.width - pick.width) / 2;
    scroller.scrollTop += pick.top - frame.top - (frame.height - pick.height) / 2;
  }, [boardVisible]);
  const viewQueue = state.draft.queues[queueId] ?? [];
  const ranked = ownQueue && state.nfl && !complete ? rankedAdditions(ranks.ids, state.players, takenIds, viewQueue) : [];
  const preview = useMemo(() => expired ? null : queuePreview(state, viewerId, queueId), [state, viewerId, queueId, expired]);
  const mineCount = pooled ? draftPool(state, viewerId).length : 0;
  const canSplit = poolHistory && ownTeams.length > 1 && canArrangePool(state, viewerId, Date.now() + serverOffsetMs);
  const splitSaved = state.draft.arrangedBy?.includes(viewerId);
  const queueLabel = pooled ? 'your pool' : viewed.name;
  const available = state.players.filter(player => {
    const visible = poolHistory ? takenIds.has(player.id)
      : (!fitsOnly || !eligibleIds || eligibleIds.has(player.id)) && (!availableOnly || !takenIds.has(player.id));
    return visible && (!hideByes || openers.get(player.nflTeam)?.kind !== 'bye') &&
      (position === 'ALL' || player.position === position) &&
      `${player.name} ${player.nflTeam}`.toLowerCase().includes(query.toLowerCase());
  });
  const takenPick = state.draft.picks.find(pick => pick.playerId === selectedId);
  const selectedFits = Boolean(selected && target && !takenIds.has(selected.id) && !limits.has(selected.position)
    && canFitDraftPlayer(state, target.id, selected));
  const canDraft = writable && state.draft.status === 'running' && !expired && yourTurn && selectedFits;
  const queueWritable = writable && !complete && ownQueue && !expired;
  const picks = pooled ? draftPool(state, viewed.managerId) : draftedRoster(state, viewed.id);
  const confirmingPlayer = confirmation && playerById(state, confirmation.playerId);
  const confirmingBench = confirmation && confirmation.pickIndex >= width * starterRounds;
  const roundNumber = Math.floor(pickIndex / width) + 1;
  const progress = benchRound ? `Bench ${roundNumber - starterRounds} of ${rounds - starterRounds}` : `Round ${roundNumber} of ${rounds}`;
  const upcoming = lobby ? [] : Array.from({ length: Math.min(3, Math.max(0, totalPicks - 1 - pickIndex)) }, (_, offset) => {
    const index = pickIndex + offset + 1;
    return { index, team: teamById(state, draftTeamIdAt(state, index) ?? undefined)! };
  });
  const turnAdvanced = Boolean(confirmation && (confirmation.pickIndex !== pickIndex || confirmation.teamId !== target?.id));
  useEffect(() => {
    const intent = keyboardReorder.current;
    if (!intent) return;
    if (intent.teamId !== queueId || !viewQueue.includes(intent.playerId)) { keyboardReorder.current = null; return; }
    const row = findQueueRow(intent.playerId, intent.teamId);
    const active = document.activeElement;
    if (!row || (active !== document.body && !row.contains(active))) { keyboardReorder.current = null; return; }
    if (pending || !queueWritable) return;
    const buttons = Array.from(row.querySelectorAll<HTMLButtonElement>('button[data-queue-direction]'));
    const control = buttons.find(button => button.dataset.queueDirection === intent.direction && !button.disabled) ?? buttons.find(button => !button.disabled);
    keyboardReorder.current = null;
    control?.focus({ preventScroll: true });
    control?.scrollIntoView({ block: 'nearest' });
  }, [pending, queueWritable, queueId, viewQueue]);

  function findQueueRow(playerId: string, teamId: string): HTMLElement | undefined {
    return Array.from(queueListRef.current?.querySelectorAll<HTMLElement>('[data-queue-player-id]') ?? []).find(row => row.dataset.queuePlayerId === playerId && row.dataset.queueTeamId === teamId);
  }
  async function reorderQueue(index: number, direction: 'first' | 'up' | 'down', keyboard: boolean) {
    if (!queueWritable) return;
    const next = movePriority(viewQueue, index, direction);
    if (!next) return;
    keyboardReorder.current = keyboard ? { teamId: queueId, playerId: viewQueue[index], direction } : null;
    const promoted = direction === 'first' && playerById(state, next[0]);
    const success = promoted ? promoted.name + ' moved to the top of your queue.' : 'Queue order saved.';
    try {
      await send({ type: 'draft.queue', teamId: queueId, playerIds: next }, state.revision);
      notify(success);
      if (direction === 'first') findQueueRow(next[0], queueId)?.parentElement?.scrollTo({ top: 0 });
    } catch { keyboardReorder.current = null; /* The shared client exposes recovery. */ }
  }

  function selectPlayer(id: string) {
    reviewedPick.current = takenIds.has(id) ? { id, count: state.draft.picks.length } : null;
    setSelectedId(id);
    if (window.matchMedia('(max-width:900px)').matches) setResearchOpen(true);
  }
  function hideBoard() {
    setBoardExpanded(false);
    if (mobileTab === 'board') setMobileTab('players');
  }
  function closeBoard() {
    hideBoard();
    const focusTarget = window.matchMedia('(min-width:901px)').matches ? boardTriggerRef.current : mobilePlayersTabRef.current;
    focusTarget?.focus({ preventScroll: true });
  }
  function toggleBoard() {
    if (boardVisible) closeBoard();
    else { setBoardExpanded(true); if (window.matchMedia('(max-width:900px)').matches) setMobileTab('board'); }
  }
  function selectBoardPlayer(id: string) {
    selectPlayer(id);
    if (window.matchMedia('(min-width:901px)').matches) closeBoard();
  }
  function selectBoardTeam(id: string) {
    setViewTeamId(id);
    setBoardExpanded(false);
    setMobileTab('roster');
    requestAnimationFrame(() => document.getElementById(selectId)?.focus({ preventScroll: true }));
  }
  async function act(command: Command, success: string) {
    try { await send(command, state.revision); notify(success); }
    catch { /* The shared client retains the failed intent and exposes recovery. */ }
  }
  function openConfirmation() {
    if (!selected || !target || !canDraft || (deadline !== null && Date.now() >= deadline)) return;
    setResearchOpen(false);
    setDialogError('');
    setConfirmation({ playerId: selected.id, teamId: target.id, pickIndex, revision: state.revision });
  }
  async function submit() {
    if (!confirmation) return;
    if (state.draft.status !== 'running') { setDialogError('The draft is not running. Your original pick is preserved; review the draft before submitting.'); return; }
    if (confirmation.pickIndex !== pickIndex || confirmation.teamId !== target?.id) { setDialogError('The turn changed while you reviewed. No pick was submitted. Close this dialog and review the current destination.'); return; }
    if (deadline !== null && Date.now() >= deadline) return;
    try {
      // Other managers can update private queues while this dialog is open.
      // The selected player, team and turn remain fixed across those revisions.
      await send({
        type: 'draft.pick', playerId: confirmation.playerId, teamId: confirmation.teamId,
        expectedPickIndex: confirmation.pickIndex,
      }, state.nfl ? state.revision : confirmation.revision);
      setConfirmation(null);
      const name = playerById(state, confirmation.playerId)?.name;
      notify(benchRound && shared ? `${name} joined your shared bench.` : pooled ? `${name} joined your pool.` : `${name} drafted for ${teamById(state, confirmation.teamId)?.name}.`);
    } catch (error) { setDialogError(errorMessage(error)); }
  }
  async function toggleQueue(id: string) {
    if (!queueWritable) return;
    const ids = viewQueue.includes(id) ? viewQueue.filter(value => value !== id) : [...viewQueue, id];
    await act({ type: 'draft.queue', teamId: queueId, playerIds: ids }, pooled ? 'Queue saved for all your picks.' : 'Team queue saved.');
  }

  const fits = selected && eligibleIds ? eligibleIds.has(selected.id) : selectedFits;
  const openSlots = !benchRound && pooled && target && selected && !takenPick && fits ? remainingPoolSlots(state, viewerId) : null;
  const fitsLabel = pooled ? 'Fits my pool' : 'Fits roster';
  const nflClub = state.nfl?.teams.find(team => team.code === selected?.nflTeam);
  const selectedOpener = selected && openers.get(selected.nflTeam);
  const researchTools = selected && state.nfl && <ResearchTools favorite={ranks.ids.includes(selected.id)}
    toggle={() => ranks.toggle(selected.id)} compare={() => setTool('compare')} />;
  const viewFromTool = (id: string) => { closeTool(); selectPlayer(id); };
  useEffect(() => {
    if ((tool === 'compare' && !selected) || (tool === 'depth' && complete)) closeTool();
  }, [tool, selected, complete]);
  const researchContent = (mobile: boolean) => selected ? <>
    <div className="dr-research-body" key={selected.id}>
      <div className="dr-research-label">
        {researchTools ?? <span>{mobile ? 'Player details' : 'Selected player'}</span>}
        {mobile && timer ? timer : <small>{state.nfl ? state.nfl.season + ' NFL' : 'Demo'}</small>}
      </div>
      {state.nfl && !ranks.persisted && <p className="pr-note">My ranks won’t be saved after a reload.</p>}
      <div className="dr-player-heading">
        <div className={`dr-player-mark pos-${selected.position.toLowerCase()}`}>{selected.position}</div>
        <div>
          <h2>{selected.name}</h2>
          <div className="player-meta">{nflClub?.name ?? selected.nflTeam}</div>
        </div>
      </div>
      <dl className="dr-player-details">
        <div><dt>{state.nfl ? 'Draft rank' : 'Demo rank'}</dt><dd>#{selected.rank}</dd></div>
        {state.nfl && <div>
          <dt>FPPG</dt>
          <dd>{season?.average.toFixed(1) ?? '—'}</dd>
        </div>}
        {nflClub && <div><dt>{nflClub.conference} seed</dt><dd>#{nflClub.seed}</dd></div>}
      </dl>
      {state.nfl && <div className="dr-player-facts">
        <span>{season ? <>
          Fantasy points per game · League scoring
          <br />Regular season · {season.total.toFixed(2)} pts ÷ {season.games} {season.games === 1 ? 'game' : 'games'}
        </> : 'Not enough regular-season data to calculate league FPPG.'}</span>
        {selected.inactive && <strong>{state.rehearsal ? 'Inactive in rehearsal · Scores zero' : 'Inactive last game'}</strong>}
      </div>}
      {state.nfl && <>
        <Opener match={selectedOpener} />
        <RecentScores player={selected} rules={rateRules} />
      </>}
      <div className="dr-eligibility">
        <strong>Starting slots</strong>
        <span>{eligibleSlots(selected).join(' · ')}</span>
      </div>
      <div className={`dr-player-status ${takenPick ? 'taken' : fits ? 'eligible' : ''}`}>
        {!takenPick && fits && <DraftCheck size={15} aria-hidden="true" />}
        {takenPick ? `Drafted by ${pickingName(teamById(state, takenPick.teamId)!, takenPick.index)} at ${pickLabel(takenPick.index, width)}` :
          complete ? 'Draft complete' : lobby ? 'Available to queue' :
          benchRound ? 'Bench pick · Any position' :
          limits.has(selected.position) ? 'Reserved for teams that still need this position' :
          pooled ? fits ? 'Fits your pool' : 'All eligible slots in your pool are filled' :
          fits ? 'Eligible for the picking team' : 'No eligible starting slot on the picking team'}
      </div>
      {!poolHistory && <div className="dr-pick-target">
        <span>{benchRound && shared ? 'Shared bench for' : openSlots ? 'Open in your pool' : pooled ? 'Your draft pool' : lobby ? 'Queue for' : complete ? 'Draft result' : 'Picking team'}</span>
        <strong>{benchRound && shared && target ? managerName(target) : openSlots ? eligibleSlots(selected).filter(slot => openSlots[slot]).map(slot => openSlots[slot] + ' ' + slot).join(' · ')
          : pooled ? poolProgress(mineCount, ownTeams.length, picksPerManager) : lobby ? viewed.name : target?.name ?? `All ${totalPicks} picks are in`}</strong>
        {pooled ? <small>{ownTeams.length > 1 ? 'Arrange teams after the draft.' : 'All picks go to your team.'}</small> :
          target && <small>Pick {pickLabel(pickIndex, width)}{paused ? ' · Paused' : expired ? ' · Resolving' : yourTurn ? ' · Your turn' : ''}</small>}
      </div>}
    </div>
    {!poolHistory && <div className="dr-research-actions">
      {!lobby && <Button variant="primary" className="dr-pick-button" disabled={!canDraft || pending} onClick={openConfirmation}>
        {pending ? 'Submitting…' : takenPick ? 'Already drafted' : complete ? 'Draft complete' : paused ? 'Draft paused' :
          expired ? 'Resolving pick…' : yourTurn && target ? benchRound && shared ? 'Draft to shared bench' : pooled ? 'Draft to my pool' : `Draft for ${target.name}` : 'Waiting for your turn'}
      </Button>}
      <Button disabled={!queueWritable || Boolean(takenPick)} onClick={() => { void toggleQueue(selected.id); }}>
        {viewQueue.includes(selected.id) ? 'Remove from queue' : pooled ? 'Add to my queue' : 'Queue'}{!pooled && ' · ' + viewed.name}
      </Button>
    </div>}
  </> : <div className="empty-state">Select a player to view details.</div>;

  return <div className="dr-room" data-pooled={pooled} data-mobile-tab={mobileTab} data-status={state.draft.status} data-board-open={boardVisible}>
    {!(practice && complete) && <header className="dr-header">
      <div className="dr-title">
        {alerts}
        <div className="eyebrow">{state.name}</div>
        <h1>{practice ? 'Practice draft' : lobby && !browsing ? 'Draft lobby' : 'Draft room'}</h1>
      </div>
      {!lobby && <div className={`dr-live-turn ${activeTurn ? 'is-yours' : ''}`}>
        <div className="dr-turn-info" aria-live="polite">
          <span className="dr-turn-label">{complete ? 'Draft complete' : paused ? 'Draft paused' : expired ? 'Resolving pick…' : yourTurn ? 'Your turn' : 'Now picking'}</span>
          <strong>{destination ?? (canSplit ? splitSaved ? 'Teams confirmed' : 'Arrange teams before kickoff' :
            pooled ? 'View draft results' : 'Ready to compete')}</strong>
          <span className="dr-turn-meta">{complete ? `All ${totalPicks} picks are in` : `Pick ${pickLabel(pickIndex, width)} · ${progress}`}</span>
        </div>
        {timer}
      </div>}
      <div className="dr-header-actions">
        {lobby && (state.nfl || pooled) && <Button variant={browsing ? 'primary' : 'secondary'} onClick={() => { setBrowsing(!browsing); setMobileTab('players'); }}>{browsing ? 'Back to lobby' : 'View players & queue'}</Button>}
        {complete && !practice && onTeams && <Button variant="primary" onClick={onTeams}>Review teams</Button>}
        {(practice || lobby || (complete && !pooled)) && practiceAction}
        {commissioner && (state.rehearsal || state.liveWeek) && !paused && target && onForward &&
          <Button className="rh-forward" aria-label="Fast forward" title="Fast forward" onClick={onForward} aria-haspopup="dialog">
            <FastForward size={16} aria-hidden /><span>Fast forward</span>
          </Button>}
        {commissioner && state.nfl && !clock && !paused && target && <Button disabled={!writable} onClick={() => {
          if (window.confirm('Make an automatic pick for ' + pickingName(target, pickIndex) + '? Their queue has priority, then draft rank.')) {
            void act({ type: 'draft.autopick' }, 'Automatic pick made.');
          }
        }}>Autopick</Button>}
        {commissioner && !lobby && !complete && <Button aria-label={paused ? 'Resume draft' : 'Pause draft'} disabled={!writable || expired} onClick={() => { void act({ type: paused ? 'draft.resume' : 'draft.pause' }, paused ? 'Draft resumed.' : 'Draft paused.'); }}>
          {paused ? <DraftPlay size={15} aria-hidden="true" /> : <DraftPause size={15} aria-hidden="true" />}
          {paused ? 'Resume draft' : <span>Pause<span className="dr-pause-suffix"> draft</span></span>}
        </Button>}</div>
    </header>}

    {lobby && !browsing && state.liveWeek && <WeekTiming state={state} now={Date.now() + serverOffsetMs} />}
    {lobby && onTiming && <div className="panel dr-checkin">
      {!browsing && <DraftTime state={state} serverOffsetMs={serverOffsetMs} commissioner={commissioner} onEdit={onTiming} />}
      <DraftCheckIn managers={state.managers} viewerId={viewerId} draftReady={draftReady} setDraftReady={setDraftReady} />
      {launch}
    </div>}
    {lobby && !browsing ? <div className="dr-lobby">
      <Panel className="dr-format" title="Draft format" accessory={<span className="dr-format-type">{styleLabel}</span>}>
        <div className="panel-body">
          <dl className="dr-format-numbers">
            <div><dt>{managerRounds ? 'Managers' : 'Teams'}</dt><dd>{width}</dd></div>
            <div><dt>Rounds</dt><dd>{rounds}</dd></div>
            <div><dt>Total picks</dt><dd>{totalPicks}</dd></div>
          </dl>
          {managerRounds && <div className="dr-shared-guide">
            <h3>One pick per manager each round</h3>
            {pooled ? <p>All {picksPerManager} picks use one private queue. {ownTeams.length > 1
              ? `Split your pool across ${ownTeams.length} teams after the draft. You can make changes until the first ${state.liveWeek ? 'Week 16' : 'playoff'} kickoff.`
              : 'After the draft, your picks form your roster.'}</p> :
              <p>{ownTeams.length > 1 && `Each turn moves to the next of your ${ownTeams.length} teams. `}
                Each team has its own queue.{reserves > 0 && ` Your last ${rounds - starterRounds} ${rounds - starterRounds === 1 ? 'pick goes' : 'picks go'} to your shared bench.`}</p>}
          </div>}
          {state.nfl && <div className="dr-field-summary">
            <h3>{state.nfl.projected ? 'Projected field' : 'Playoff field'}</h3>
            <span>{state.players.length} draft options</span>
            {(['AFC', 'NFC'] as const).map(conference => <div className="dr-seeds" key={conference}>
              <strong>{conference}</strong>
              {state.nfl!.teams.filter(t => t.conference === conference).sort((a,b) => a.seed - b.seed).map(t =>
                <span key={t.code} title={t.name + ' · Seed ' + t.seed}>{t.code}</span>)}
            </div>)}
            <p>{state.liveWeek ? 'The player pool locks at draft start. All seeds play. Only real Week 16 stats count.' : state.rehearsal ? 'Seeds and players lock at draft start. The top seeds have a Wild Card bye.' : state.nfl.projected ? 'The pool locks at draft start. Players who miss the playoffs score zero.' : 'The top seed in each conference has a Wild Card bye.'}</p>
            {commissioner && onField && <Button variant="quiet" className="dr-refresh" onClick={onField}>Refresh playoff teams</Button>}
          </div>}
          <div className="dr-lobby-slots">
            <h3>Six starters per team</h3>
            <span>{reserves ? reserves + (shared ? ' shared bench' : ' bench') + (reserves === 1 ? ' pick' : ' picks') : 'No initial bench'}</span>
            <div className="slot-pills">{SLOTS.map(slot => <span key={slot}>{slot}</span>)}</div>
            {reserves > 0 && <p>Draft starters first, then any position for the bench. Only starters score.</p>}
          </div>
          {clockSettings}
        {state.draftField && state.nfl ? <div className="callout">The playoff field changed. {commissioner ? 'Refresh playoff teams before starting the draft.' : 'Waiting for the commissioner to refresh the player pool.'}</div>
          : overLimit ? <div className="callout">The player pool changed. Reduce the bench to {maxBenchSpots(state.players)} spots per team before drafting.
          {commissioner && <Button variant="quiet" onClick={onSetup}>Edit setup</Button>}</div>
          : commissioner && setupDirty ? <div className="callout">Save or discard your setup changes before starting the draft. <Button variant="quiet" onClick={onSetup}>Return to setup</Button></div>
          : commissioner && state.nfl ? <StartDraft state={state} draftReady={draftReady} serverOffsetMs={serverOffsetMs} disabled={!writable || !!draftOrderIssue(state.draft.order, state.teams, state.managers)}
            invite={() => { onInvite?.(); }} start={requireReady => act(requireReady ? { type: 'draft.start', requireReady: true } : { type: 'draft.start' }, 'Draft started.')} />
          : launch ? null : commissioner ? <Button variant="primary" onClick={() => { void act({ type: 'draft.start' }, 'Draft started.'); }} disabled={!writable || !!draftOrderIssue(state.draft.order, state.teams, state.managers)}>Start draft</Button> : <p className="hint">Waiting for the commissioner to start the draft.</p>}
      </div></Panel>
      <Panel title="Draft order" accessory={commissioner && <Button variant="quiet" onClick={onEditOrder}>Edit order</Button>}>
        <div className="panel-body">
          <PickSchedule rules={state.rules} draft={state.draft} seating={seating} managerId={viewerId} />
          <DraftOrderSummary layout={layout} seating={seating} viewerId={viewerId} pooled={pooled} />
        </div>
      </Panel>
    </div> : <>
      {paused && commissioner && !practice && <UndoPick state={state} writable={writable} pending={pending}
        serverOffsetMs={serverOffsetMs} send={send} notify={notify} />}
      {paused && commissioner && clockSettings}
      {paused && commissioner && onResetDraft && <Button variant="quiet" onClick={onResetDraft}>Reset draft</Button>}
      {paused && state.nfl && !state.rehearsal && <div className="callout">The draft will finish automatically at the first {state.liveWeek ? 'Week 16' : 'playoff'} kickoff, even if paused. Update your {pooled ? 'queue' : 'queues'} before then.</div>}
      {lobby ? <p className="dr-lobby-guide">
        {pooled ? 'Build one private queue for all your picks.' : 'Ranked by regular-season production. Each team has its own private queue.'}
        {state.nfl && !state.rehearsal && ' Players who leave the projected field drop out of your queue.'}
      </p> :
        <div className="dr-progress">
          <div className="dr-progress-count">
            <strong>{pickIndex}<span>/{totalPicks}</span></strong>
            <progress value={pickIndex} max={totalPicks} aria-label="Draft picks completed" />
          </div>
          {!practice && <LastPick state={state} />}
          <div className="dr-upcoming" aria-label="Upcoming picks">
            {upcoming.map(({ index, team }, i) => <div key={index} className={isOwn(team, viewerId) ? 'mine' : ''}>
              <span>{i === 0 && 'Next · '}{pickLabel(index, width)}</span><b>{pickingName(team, index)}</b>
            </div>)}
            {!upcoming.length && <b>{poolHistory ? rounds + ' rounds' : complete ? 'Draft complete' : 'Last pick'}</b>}
          </div>
          <PickSchedule rules={state.rules} draft={state.draft} seating={seating} managerId={viewerId} picks={state.draft.picks} players={state.players} paused={paused} resolving={expired} />
          {!practice && <button type="button" className="dr-log-open" aria-label="Draft history" title="Draft history" onClick={() => setLogOpen(true)}>
            <History size={18} aria-hidden /><span>History</span>
          </button>}
          <Button className="dr-board-toggle" ref={boardTriggerRef} aria-expanded={boardVisible} aria-controls={boardId} onClick={toggleBoard}>
            <DraftGrid size={15} aria-hidden="true" />{boardVisible ? 'Hide draft board' : 'View draft board'}
          </Button>
        </div>}
      <div className="dr-mobile-tabs" role="group" aria-label="Draft workspace">
        {(['players', 'queue', 'roster', 'board'] as const).filter(tab => !poolHistory || tab !== 'queue').map(tab =>
          <button key={tab} ref={tab === 'players' ? mobilePlayersTabRef : undefined} aria-pressed={mobileTab === tab}
            onClick={() => setMobileTab(tab)}>
            {tab === 'roster' && pooled ? 'Pool' : tab[0].toUpperCase() + tab.slice(1)}
            {tab === 'queue' && ownQueue && !!viewQueue.length && <span aria-hidden="true">{viewQueue.length}</span>}
          </button>)}
      </div>

      <div className="dr-board-anchor">
        <section id={boardId} className="panel dr-board" aria-label="Draft board" hidden={!boardVisible}
          onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); closeBoard(); } }}>
          <div className="dr-board-header">
            <h2>Draft board</h2>
            <span>{styleLabel} · {width} {managerRounds ? 'managers' : 'teams'} · {rounds} rounds</span>
            <Button variant="quiet" onClick={closeBoard}>Close board</Button>
          </div>
          <div className="dr-board-scroll" ref={boardScrollRef} tabIndex={0} aria-label={rounds + " rounds, scroll for all seats"}>
            <DraftBoard state={state} layout={layout} practice={practice} viewerId={viewerId}
              onTeam={selectBoardTeam} onPlayer={selectBoardPlayer} />
          </div>
        </section>
      </div>

      <div className="dr-workspace" onFocus={boardVisible && !(practice && complete) ? hideBoard : undefined}
        onPointerDown={boardVisible && !(practice && complete) ? hideBoard : undefined}>
        <Panel title={poolHistory ? 'Drafted players' : 'Players'} accessory={<span className="small">{available.length} shown</span>} className={state.nfl ? "dr-pool pr-pool" : "dr-pool"}>
          <div className="dr-pool-tools">
            <div className="dr-search">
              <DraftSearch size={16} aria-hidden="true" />
              <input type="search" aria-label="Search draft players" placeholder="Player or NFL team"
                value={query} onChange={event => setQuery(event.target.value)} />
            </div>
            <select aria-label="Draft position filter" value={position} onChange={event => setPosition(event.target.value)}>
              {['ALL', ...POSITIONS].map(pos => <option key={pos} value={pos}>{pos === 'ALL' ? 'All' : pos}</option>)}
            </select>
            {!poolHistory && <div className="dr-filters">
              <label className="checkbox-label"><input type="checkbox" checked={availableOnly} onChange={event => setAvailableOnly(event.target.checked)} />Available only</label>
              {eligibleIds && !benchRound && <label className="checkbox-label"><input type="checkbox" checked={fitsOnly} onChange={event => setFitsOnly(event.target.checked)} />{fitsLabel}</label>}
              {state.nfl && !state.liveWeek && <label className="checkbox-label"><input type="checkbox" checked={hideByes}
                onChange={event => setHideByes(event.target.checked)} />Hide byes</label>}
              <span className="dr-shown">{available.length} shown</span>
            </div>}
          </div>
          <div className="dr-pool-queue-context">
            {!poolHistory && (pooled ? <><b>My pool</b> · {poolProgress(mineCount, ownTeams.length, picksPerManager)}</> : <>
              <span>{ownQueue ? 'Queue for' : 'Private queue for'} <b>{viewed.name}</b></span>
              {target && viewed.id !== target.id && <button type="button" className="link-button" onClick={() => setViewTeamId(target.id)}>View picking team</button>}
            </>)}
            {!state.nfl && <RateInfo basis={averages.basis} rules={rateRules} />}
          </div>
          {state.nfl && <div className="pr-links">
            <button type="button" onClick={() => setTool('ranks')} aria-haspopup="dialog">
              <Star size={14} aria-hidden="true" />My ranks{ranks.ids.length > 0 && <b>{ranks.ids.length}</b>}
            </button>
            {!complete && <button type="button" onClick={() => setTool('depth')} aria-haspopup="dialog">
              <ChartNoAxesColumn size={15} aria-hidden="true" />Depth
            </button>}
            <RateInfo basis={averages.basis} rules={rateRules} />
          </div>}
          <DraftPlayers key={poolHistory ? 'history' : 'draft'} players={available} picks={state.draft.picks}
            queue={viewQueue} queueLabel={queueLabel} queueWritable={queueWritable} poolHistory={poolHistory}
            width={width} rates={averages.rates} selectedId={selectedId} openers={openers} favorites={ranks.ids} rehearsal={state.rehearsal}
            filterKey={JSON.stringify([query, position, availableOnly, fitsOnly, hideByes])}
            selectPlayer={selectPlayer} toggleQueue={toggleQueue}
            emptyHint={hideByes ? 'Try showing players on a bye or changing your filters.' : fitsOnly && !poolHistory ? 'Change your filters or clear ' + fitsLabel + '.' : 'Try a different name or position.'} />
        </Panel>

        <Panel className="dr-research">{researchContent(false)}</Panel>

        <aside className="dr-sidebar" aria-label={pooled ? 'Draft pool and private queue' : 'Team roster and private draft queue'}>
          {!pooled && <div className="dr-team-context">
            <label htmlFor={selectId}>Roster & queue</label>
            <select id={selectId} aria-label="Viewing team roster and queue" value={viewed.id} onChange={event => setViewTeamId(event.target.value)}>
              {state.managers.map(manager => <optgroup key={manager.id} label={manager.id === viewerId ? 'My teams' : `${manager.name}’s teams`}>
                {state.teams.filter(team => team.managerId === manager.id).map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
              </optgroup>)}
            </select>
            {ownTeams.length > 1 && <div className="dr-my-team-switches" data-many={ownTeams.length > 4} role="group" aria-label="Quick switch my teams">
              {ownTeams.map(team => <button key={team.id} aria-pressed={viewed.id === team.id} onClick={() => setViewTeamId(team.id)}>
                <span>Team </span>{team.name.match(/\d+$/)?.[0]}
              </button>)}
            </div>}
          </div>}
          {!poolHistory && <Panel title={pooled ? 'My queue' : 'Queue'} accessory={<span className="small">
            {ownQueue && <DraftLock size={12} aria-hidden="true" />}
            {ownQueue ? `${viewQueue.length} ${viewQueue.length === 1 ? 'player' : 'players'} · Private` : 'Private'}
          </span>} className="dr-queue">
            <div className="dr-queue-list" ref={queueListRef}>
              {!pooled && ownTurn && target && target.id !== viewed.id &&
                <button type="button" className="dr-picking-queue" onClick={() => setViewTeamId(target.id)}>
                  View queue for {target.name}
                </button>}
              {ranked.length > 0 && <button type="button" className="dr-from-ranks" disabled={!queueWritable}
                title="Add available players to the end of this queue in your saved order"
                onClick={() => void act({ type: 'draft.queue', teamId: queueId, playerIds: [...viewQueue, ...ranked] },
                  `Added ${ranked.length} ${ranked.length === 1 ? 'player' : 'players'} to the end of the queue for ${queueLabel}.`)}>
                <Star size={14} aria-hidden /> Add {ranked.length} from My ranks
              </button>}
              {preview?.first === null && <p className="dr-queue-fallback">No eligible players here. Autopick will use draft rank.</p>}
              {!ownQueue ? <div className="empty-state"><b>Private queue</b><p>Only this manager can view or edit their queue.</p></div> :
                !viewQueue.length ? <div className="empty-state"><b>Who’s next?</b><p>{pooled
                  ? 'Use + to rank players for all your picks.' : 'Use + to add players for ' + viewed.name + '.'}</p></div> :
                viewQueue.map((id, index) => {
                  const player = playerById(state, id);
                  const first = preview?.first === id;
                  return player ? <div className="queue-row" data-queue-player-id={id} data-queue-team-id={queueId} data-first={first} key={id}>
                    {index < 2 ? <span className="dr-queue-rank">{index + 1}</span> :
                      <button type="button" data-queue-direction="first" className="dr-queue-rank" title="Move to top"
                        aria-label={`Move ${player.name} to top of queue from position ${index + 1}`} disabled={!queueWritable}
                        onClick={event => void reorderQueue(index, 'first', event.detail === 0)}>
                        <ArrowUpToLine size={14} aria-hidden />{index + 1}
                      </button>}
                    <div>
                      <button className="dr-queue-player" onClick={() => selectPlayer(id)}>{player.name}</button>
                      <small>{player.position} · {player.nflTeam}{state.nfl && <> · {openerLabel(openers.get(player.nflTeam))}</>}</small>
                      {first && <b className="dr-queue-first">{clock ? 'Autopick at zero' : 'First eligible'}</b>}
                      {preview?.skipped.has(id) && <small className="dr-queue-skip">{preview.skipped.get(id)}</small>}
                    </div>
                    <button data-queue-direction="up" aria-label={`Move ${player.name} up`} disabled={!queueWritable || index === 0} onClick={event => void reorderQueue(index, 'up', event.detail === 0)}><DraftUp size={15} aria-hidden="true" /></button>
                    <button data-queue-direction="down" aria-label={`Move ${player.name} down`} disabled={!queueWritable || index === viewQueue.length - 1} onClick={event => void reorderQueue(index, 'down', event.detail === 0)}><DraftDown size={15} aria-hidden="true" /></button>
                    <button aria-label={`Remove ${player.name} from queue`} disabled={!queueWritable} onClick={() => { void toggleQueue(id); }}><DraftX size={15} aria-hidden="true" /></button>
                  </div> : null;
                })}
            </div>
          </Panel>}
          {pooled ? <ManagerPool state={state} managerId={viewed.managerId} viewerId={viewerId} selectId={selectId}
            onManager={id => setViewTeamId(state.teams.find(team => team.managerId === id)?.id)} onPlayer={selectPlayer} picks={picks} /> :
            <DraftRoster state={state} picks={picks} />}
        </aside>
      </div>
    </>}

    {logOpen && <Suspense fallback={<Modal title="Draft history" onClose={() => setLogOpen(false)}><p className="modal-body" role="status">Loading picks…</p></Modal>}>
      <DraftHistory state={state} viewerId={viewerId} close={() => setLogOpen(false)} />
    </Suspense>}
    {researchOpen && <Modal title="Player research" className="mobile-player-sheet dr-player-sheet" onClose={() => setResearchOpen(false)}>{researchContent(true)}</Modal>}
    {tool === 'compare' && selected && <PlayerComparison first={selected} state={state} rules={rateRules}
      rates={averages.rates} taken={takenIds} openers={openers} turn={turn} timer={timer} onView={viewFromTool} onClose={closeTool} />}
    {tool === 'ranks' && <ShortlistDialog list={ranks} players={state.players} taken={takenIds} rates={averages.rates}
      turnDisplay={turnDisplay} onPlayer={viewFromTool} onClose={closeTool} />}
    {tool === 'depth' && !complete && <DraftDepth state={state} viewerId={viewerId} turnDisplay={turnDisplay}
      teamId={ownQueue ? viewed.id : firstSeat ?? ownTeams[0].id} onClose={closeTool} onPosition={pos => {
        setQuery(''); setPosition(pos); setAvailableOnly(true); setFitsOnly(false); setHideByes(false); closeTool();
      }} />}
    {confirmation && <Modal title="Confirm your pick" onClose={() => setConfirmation(null)}>
      <div className="modal-body">
        <div className="eyebrow">{confirmingBench ? 'Bench pick' : 'Pick'} {pickLabel(confirmation.pickIndex, width)}</div>
        <h2 className="dialog-player-name">{confirmingPlayer?.name}</h2>
        <p className="muted">{confirmingPlayer?.position} · {confirmingPlayer?.nflTeam}</p>
        {state.nfl && confirmingPlayer && <>
          <Opener match={openers.get(confirmingPlayer.nflTeam)} />
          {state.rehearsal && confirmingPlayer.inactive && <p className="pr-warning">Inactive in this rehearsal. This player will score zero in every round.</p>}
          {!state.rehearsal && confirmingPlayer.inactive && <p className="pr-note">Inactive last game. Check availability before kickoff.</p>}
        </>}
        <div className="destination-card dr-destination">
          <span>{pooled ? 'Drafting to' : 'Drafting for'}</span>
          <b>{pooled ? 'My pool' : shared && confirmingBench ? 'My shared bench' : teamById(state, confirmation.teamId)?.name}</b>
          {!turnAdvanced && timer}
        </div>
        {confirmation.pickIndex === totalPicks - 1 && !practice && <p className="field-warning">This pick closes the draft. It can’t be undone.</p>}
        {confirmingBench && <p className="hint">Bench players score only when you start them.</p>}
        {pooled && ownTeams.length > 1 && <p className="hint">Choose the team for this player after the draft.</p>}
        {!pooled && !(shared && confirmingBench) && viewed.id !== confirmation.teamId && <p className="hint">You’re viewing {viewed.name}. This pick still goes to {teamById(state, confirmation.teamId)?.name}.</p>}
        {turnAdvanced ? <p className="field-warning" role="status">The turn has advanced. Close this dialog to review the current pick.</p>
          : paused ? <p className="field-warning" role="status">The draft is paused. Your original pick is preserved.</p>
          : expired && <p className="field-warning" role="status">Time’s up. Waiting for the server to resolve this turn.</p>}
        {dialogError && <p className="inline-error" role="alert">{dialogError}</p>}
      </div>
      <div className="modal-actions">
        <Button onClick={() => setConfirmation(null)} disabled={pending}>Keep browsing</Button>
        <Button variant="primary" onClick={() => { void submit(); }} disabled={pending || !writable || state.draft.status !== 'running' || turnAdvanced || expired}>
          {pending ? 'Submitting…' : turnAdvanced || complete ? 'Turn has advanced' : paused ? 'Draft paused' : expired ? 'Resolving pick…' : 'Confirm pick'}
        </Button>
      </div>
    </Modal>}
  </div>;
}

function DraftRoster({ state, picks }: { state: LeagueState; picks: Player[] }) {
  const reserveCount = benchSpots(state.rules);
  const starters = fitRoster(picks.slice(0, SLOTS.length)) ?? {};
  const bench = picks.slice(SLOTS.length);
  const benchFirst = isBenchRound(state);
  function row(label: string, player: Player | undefined, empty: string) {
    return <div className="compact-roster-row" key={label}>
      <span>{label}</span>
      {player ? <><b>{player.name}</b><small>{player.position}</small></> : <em>{empty}</em>}
    </div>;
  }
  const reserves = reserveCount > 0 && <>
    <div className="dr-bench-title">
      {state.rules.benchAllocation === 'manager' ? 'Shared bench picks' : 'Bench'} · {bench.length}/{reserveCount}
    </div>
    {Array.from({ length: reserveCount }, (_, i) => row('BN ' + (i + 1), bench[i], 'Any position'))}
  </>;
  return <Panel title={state.draft.status === 'complete' ? 'Draft roster' : 'Roster'}
    accessory={<span className="small">{picks.length}/{draftRounds(state.rules)} drafted</span>} className="dr-roster">
    <div className="dr-roster-list" key={benchFirst ? 'bench' : 'starters'}>
      {benchFirst && reserves}
      {SLOTS.map(slot => row(slot, playerById(state, starters[slot]), 'Open'))}
      {!benchFirst && reserves}
    </div>
  </Panel>;
}

function poolProgress(count: number, teamCount: number, total: number) {
  return `${count} of ${total} picks · ${teamCount} ${teamCount === 1 ? 'team' : 'teams'}`;
}

function ManagerPool({ state, viewerId, managerId, picks, selectId, onManager, onPlayer }: {
  state: LeagueState; viewerId: string; managerId: string; picks: Player[]; selectId: string;
  onManager: (id: string) => void; onPlayer?: (id: string) => void;
}) {
  const teams = state.teams.length / state.managers.length;
  const { width } = draftLayout(state);
  const total = teams * draftRounds(state.rules);
  const starters = teams * SLOTS.length;
  const open = remainingPoolSlots(state, managerId);
  return <section className="panel dr-roster dr-shared-pool" aria-label="Draft pool">
    <div className="dr-shared-header">
      <select id={selectId} aria-label="View manager’s draft pool" value={managerId} onChange={event => onManager(event.target.value)}>
        {state.managers.map(manager => <option key={manager.id} value={manager.id}>
          {manager.id === viewerId ? 'My pool' : manager.name + '’s pool'}
        </option>)}
      </select>
      <strong>{picks.length}/{total} drafted</strong>
    </div>
    {picks.length >= starters && picks.length < total && <div className="dr-needs">
      <h3>{total - picks.length} bench {total - picks.length === 1 ? 'pick' : 'picks'} left · Any position</h3>
    </div>}
    {picks.length < starters && <div className="dr-needs">
      <h3>Open slots across all teams</h3>
      <dl>{SLOTS.map(slot => <div key={slot}>
        <dt>{slot}</dt>
        <dd>{open[slot] || <><DraftCheck size={14} aria-hidden="true" /><span className="sr-only">Filled</span></>}</dd>
      </div>)}</dl>
    </div>}
    <div className="dr-roster-list" key={managerId}>
      {!picks.length && <div className="empty-state">Drafted players appear here.</div>}
      {picks.map(player => {
        const row = <>
          <span>{pickLabel(state.draft.picks.findIndex(pick => pick.playerId === player.id), width)}</span>
          <b>{player.name}</b>
          <PositionBadge position={player.position} />
          <small>{player.nflTeam}</small>
        </>;
        return onPlayer
          ? <button type="button" className="dr-shared-player" key={player.id} onClick={() => onPlayer(player.id)}>{row}</button>
          : <div className="dr-shared-player" key={player.id}>{row}</div>;
      })}
    </div>
  </section>;
}

interface LineupDraft { round: number; lineup: Partial<Record<Slot, string>>; revision: number; origin: string; dirty: boolean; conflict: boolean }
function Roster({ state, viewerId, send, writable, pending, notify, teamId, setTeamId, openDraft, onDirty, serverOffsetMs }: SharedProps & { onDirty: (dirty: boolean) => void; openDraft: () => void; serverOffsetMs: number; teamId: string; setTeamId: (id: string) => void }) {
  const recovery = useContext(RecoveryContext);
  useEffect(() => { setLocalError(''); }, [recovery.confirmed]);
  const team = teamById(state, teamId) ?? state.teams[0];
  const [drafts, setDrafts] = useState<Record<string, LineupDraft>>({});
  const [localError, setLocalError] = useState('');
  useEffect(() => { setDrafts(previous => { const current = previous[team.id], origin = JSON.stringify(team.lineup); if (!current || !current.dirty) return { ...previous, [team.id]: { round: state.round, lineup: clone(team.lineup), revision: state.revision, origin, dirty: false, conflict: false } }; if (current.round !== state.round) return { ...previous, [team.id]: { ...current, conflict: true } }; if (current.origin === origin) return { ...previous, [team.id]: { ...current, revision: state.revision } }; return { ...previous, [team.id]: { ...current, conflict: true } }; }); }, [state.revision, state.round, team.id, team.lineup]);
  const draft = drafts[team.id] ?? { round: state.round, lineup: team.lineup, revision: state.revision, origin: JSON.stringify(team.lineup), dirty: false, conflict: false };
  const published = hasPublishedResult(state, team.id, state.round);
  const started = !!state.rehearsal && state.games.some(g => g.round === state.round);
  const lineup = published || started ? settledLineup(state, team.id, state.round) ?? team.lineup : draft.lineup;
  const editable = !published && !started && isOwn(team, viewerId) && !team.eliminatedRound && state.phase === 'active';
  const now = useLineupNow(state, serverOffsetMs);
  const saveRow = useRef<HTMLDivElement>(null);
  const starters = useRef<HTMLDivElement>(null);
  const [arranging, setArranging] = useState(false);
  const [swaps, setSwaps] = useState<{ id: string; round: number; plan: LineupPlan } | null>(null);
  function viewLineup(id: string) {
    setTeamId(id);
    requestAnimationFrame(() => {
      starters.current?.focus({ preventScroll: true });
      starters.current?.scrollIntoView({ block: 'start' });
    });
  }
  function reviewSwaps(id: string, plan: LineupPlan) {
    if (drafts[id]?.dirty) { viewLineup(id); return; }
    setTeamId(id);
    setSwaps({ id, round: state.round, plan });
  }
  const validation = canAssignLineup(state, team.id, draft.lineup, now);
  const dirty = (next: Team['lineup']) => SLOTS.some(slot => next[slot] !== team.lineup[slot]);
  function stage(next: Team['lineup']) {
    setLocalError('');
    setDrafts(previous => ({ ...previous, [team.id]: { ...draft, lineup: next, dirty: dirty(next) } }));
  }
  function applySwaps(next: Team['lineup']) {
    stage(next);
    requestAnimationFrame(() => {
      saveRow.current?.focus({ preventScroll: true });
      saveRow.current?.scrollIntoView({ block: 'center' });
    });
  }
  const players = currentRoster(state, team.id), startingIds = new Set(Object.values(lineup));
  const bench = players.filter(player => !startingIds.has(player.id));
  const captured = new Set(state.matchups.filter(matchup => matchup.winnerTeamId === team.id).flatMap(matchup => matchup.capturedPlayerIds));
  const sharedBench = state.rules.benchAllocation === 'manager' ? state.managers.find(manager => manager.id === team.managerId)?.benchPlayerIds ?? [] : [];
  const sharedPlayers = sharedBench.map(id => playerById(state, id)).filter((player): player is Player => Boolean(player));
  const candidates = [...players, ...sharedPlayers];
  const sharedClosed = sharedBenchClosed(state, now);
  const reserved = new Map<string, string>();
  const unsaved = state.teams.filter(t => t.managerId === viewerId && drafts[t.id]?.dirty && drafts[t.id].round === state.round
    && !t.eliminatedRound && !hasPublishedResult(state, t.id, state.round));
  useEffect(() => { onDirty(!!state.rehearsal && !started && unsaved.length > 0); }, [started, state.rehearsal, unsaved.length, onDirty]);
  // A local preview does not claim a shared reserve on the server. Keep
  // pending moves visible across team switches without staging twice.
  for (const other of unsaved) {
    if (other.id === team.id) continue;
    for (const id of Object.values(drafts[other.id].lineup)) if (sharedBench.includes(id)) reserved.set(id, other.name);
  }
  function changeSlot(slot: Slot, id: string) {
    const next = { ...draft.lineup };
    if (id) next[slot] = id;
    else delete next[slot];
    stage(next);
  }
  async function save() { try { await send({ type: 'lineup.set', teamId: team.id, lineup: draft.lineup }, draft.revision); setDrafts(previous => ({ ...previous, [team.id]: { ...draft, dirty: false, conflict: false } })); notify(`Lineup saved for ${team.name}.`); } catch (error) { setLocalError(errorMessage(error)); } }
  function discard() { setDrafts(previous => ({ ...previous, [team.id]: { round: state.round, lineup: clone(team.lineup), revision: state.revision, origin: JSON.stringify(team.lineup), dirty: false, conflict: false } })); setLocalError(''); }
  const alive = nflAlive(state, state.round - 1);
  const drafting = state.draft.status !== 'complete';
  const teamScore = scoreTeam(state, team.id);
  const result = state.matchups.find(m => m.round === state.round && m.teamIds.includes(team.id));
  const points = result?.scoreAtSettlement?.[result.teamIds.indexOf(team.id)] ?? teamScore.total;
  const saved = published || started ? 'Lineup locked' : draft.dirty ? 'Unsaved lineup' : 'Saved lineup';
  if (drafting && state.rules.draftDestination === 'pool') {
    return <div className="gd-teams">
      <div className="page-title gd-title">
        <h1>Draft pools</h1>
        <Button variant="primary" onClick={openDraft}>{state.phase === 'setup' ? 'Draft lobby' : 'Open draft'}</Button>
      </div>
      <div className="roster-columns pool-standings">
        <ManagerPool state={state} viewerId={viewerId} managerId={team.managerId} picks={draftPool(state, team.managerId)}
          selectId="team-pools" onManager={id => setTeamId(state.teams.find(t => t.managerId === id)!.id)} />
        <PoolOverview state={state} viewerId={viewerId} />
      </div>
    </div>;
  }
  const entered = Object.values(lineup).filter(id => !Object.values(team.lineup).includes(id));
  const sat = Object.values(team.lineup).filter(id => !startingIds.has(id));
  const changes = [
    entered.length === 1 ? 'Start ' + playerById(state, entered[0])?.name : entered.length ? entered.length + ' new starters' : '',
    sat.length === 1 ? 'Sit ' + playerById(state, sat[0])?.name : sat.length ? sat.length + ' benched' : '',
  ].filter(Boolean).join(' · ');
  const canMove = (p: Player) => !gameLocked(state, p, now) && !reserved.has(p.id) && !(sharedClosed && sharedBench.includes(p.id));
  const allLocked = candidates.length > 0 && candidates.every(p => !canMove(p));
  const canPromote = candidates.some(p => !startingIds.has(p.id) && canMove(p));
  const reserveProps = {
    state, team, lineup, captured, reserved, now, serverOffsetMs, editable: editable && !draft.conflict && validation.ok,
    pending, apply: applySwaps,
  };
  return <div className="gd-teams">
    <div className="page-title gd-title">
      <div>
        <div className="eyebrow">{drafting ? 'Draft roster' : state.liveWeek ? 'Week 16 · Live rehearsal' : 'Round ' + state.round + ' · ' + ROUNDS[state.round - 1]}</div>
        <h1>{isOwn(team, viewerId) ? 'Your teams' : 'League teams'}</h1>
      </div>
      <TeamSelect state={state} value={team.id} viewerId={viewerId} onChange={setTeamId} />
    </div>
    {!drafting && isOwn(team, viewerId) && <Suspense fallback={null}>
      <ManagerRecap state={state} viewerId={viewerId} now={now}
        onTeam={viewLineup} onArrange={() => setArranging(true)} dirty={unsaved.length > 0}
        onSwaps={state.nfl ? reviewSwaps : undefined} />
    </Suspense>}
    {state.rehearsal && !started && state.phase === 'active' &&
      <Suspense fallback={null}><LineupReady state={state} viewerId={viewerId} dirty={unsaved.length > 0} writable={writable} send={send} notify={notify} /></Suspense>}
    {started && !published && <p className="callout">Simulated games have started. All lineups are locked for this round.</p>}
    {isOwn(team, viewerId) && state.rules.draftDestination === 'pool' && state.phase === 'active' && state.round === 1 &&
      <Suspense fallback={<p role="status">Loading your teams…</p>}><PoolSplit state={state} viewerId={viewerId} selectedTeamId={team.id}
      dialog={{ open: arranging, setOpen: setArranging }} pending={pending} writable={writable}
      serverOffsetMs={serverOffsetMs} send={send} dirtyLineup={unsaved.length > 0} /></Suspense>}
    {!started && unsaved.length > 0 && unsaved[0].id !== team.id && (state.rehearsal || state.rules.draftDestination === 'pool') &&
      <Button variant="quiet" onClick={() => setTeamId(unsaved[0].id)}>Review edits for {unsaved[0].name}</Button>}
    <TeamTabs state={state} selected={team} viewerId={viewerId} change={setTeamId} unsaved={started ? [] : unsaved} />
    {state.phase === 'archived' && <div className="callout">This competition is archived. Historical lineups remain available in matchups.</div>}
    {team.eliminatedRound && <div className="callout">This team was eliminated in round {team.eliminatedRound}. Its historical results stay with the team.</div>}
    {!isOwn(team, viewerId) && <div className="callout">You’re viewing another manager’s public roster. Only that manager can change its lineup.</div>}
    {published && state.phase === 'active' && !team.eliminatedRound && <div className="callout" role="status">
      This round’s lineup is locked.{!state.liveWeek && state.round < ROUNDS.length && ' You can set starters once the next round opens.'}
    </div>}
    {started && draft.dirty && draft.round === state.round && <div className="inline-error" role="alert">The games started before you saved. Your last saved lineup is playing.<Button variant="quiet" onClick={discard}>Dismiss edits</Button></div>}
    {!started && published && draft.dirty && <div className="inline-error" role="alert">The result was published before your edits were saved. The lineup below is final.</div>}
    {!published && !started && (localError || draft.conflict) && <div className="inline-error" role="alert">{draft.conflict ? draft.round !== state.round ? 'The round changed. Load the latest lineup to replace your previous round’s edits.' : 'Another session changed this lineup. Loading the latest lineup will replace your edits.' : localError}<Button variant="quiet" onClick={discard}>Load latest lineup</Button></div>}
    <div className="roster-columns">
      <Panel className="gd-starters">
        <div className="gd-scorehead" ref={starters} tabIndex={-1}>
          <div>
            <h2>{team.name}</h2>
            <span>{drafting ? 'Six starting slots' : saved}</span>
          </div>
          <div>
            <strong>{drafting ? draftedRoster(state, team.id).length + '/' + draftRounds(state.rules) : money(points)}</strong>
            <span>{drafting ? 'Drafted' : published ? 'Final pts' : 'Fantasy pts'}</span>
          </div>
        </div>
        {state.nfl && editable && !draft.dirty && !draft.conflict && <LineupGuide key={team.id + '-' + state.round}
          state={state} team={team} now={now} writable={writable} apply={applySwaps} reserved={reserved}
          review={swaps?.id === team.id && swaps.round === state.round ? swaps.plan : null}
          setReview={plan => plan ? reviewSwaps(team.id, plan) : setSwaps(null)} />}
        <div className="lineup-editor">{SLOTS.map(slot => {
          const player = playerById(state, lineup[slot]);
          const locked = started || (player ? gameLocked(state, player, now) : false);
          const changed = editable && draft.dirty && lineup[slot] !== team.lineup[slot];
          const note = drafting ? '' : player ? playerStatus(state, player, now, alive, true) : 'Unfilled';
          return <div className={`lineup-row ${published || locked ? 'locked' : ''}`} key={slot} data-edited={changed}>
            <div className="lineup-slot">{slot}</div>
            <div className="lineup-choice" data-editable={editable && !locked && !pending && !draft.conflict}>
              {editable && <>
                <label className="sr-only" htmlFor={`lineup-${slot}`}>{slot} player</label>
                <select id={`lineup-${slot}`} value={player?.id ?? ''} disabled={locked || pending || draft.conflict} onChange={event => changeSlot(slot, event.target.value)}>
                  <option value="">Empty slot</option>
                  {candidates.filter(value => eligibleSlots(value).includes(slot)).map(value => {
                    const blocked = value.id === player?.id ? '' : startingIds.has(value.id) ? 'Starting'
                      : reserved.has(value.id) ? 'In edits for ' + reserved.get(value.id)
                      : gameLocked(state, value, now) || (sharedClosed && sharedBench.includes(value.id)) ? 'Locked' : '';
                    return <option key={value.id} value={value.id} disabled={!!blocked}>
                      {value.name} · {value.position} · {value.nflTeam} · {blocked || playerStatus(state, value, now, alive)}
                    </option>;
                  })}
                </select>
              </>}
              <LineupChoice player={player} locked={locked || published} editable={editable && !draft.conflict} note={changed ? [note, 'Edited'].filter(Boolean).join(' · ') : note} />
            </div>
            {!drafting && <strong className="lineup-points">{player ? money(scorePlayer(state, player.id).total) : '—'}</strong>}
          </div>;
        })}</div>
        {editable && <div className="save-row" ref={saveRow} tabIndex={-1} role="group" aria-label="Lineup actions">
          <p className="hint" role="status">{draft.dirty
            ? <><strong>{changes || 'Updated starting slots'}</strong><br />Only saved starters score.</>
            : allLocked ? 'All players are locked for this round.'
            : canPromote ? 'Tap a starter or choose Start on the bench. Players lock at kickoff.'
            : 'Tap an unlocked starter to edit. Players lock at kickoff.'}</p>
          {draft.dirty && !draft.conflict && <Button variant="quiet" disabled={pending} onClick={discard}>Discard edits</Button>}
          <Button variant="primary" onClick={() => { void save(); }} disabled={!writable || !draft.dirty || draft.conflict || !validation.ok}>{pending ? 'Saving…' : 'Save lineup'}</Button>
        </div>}
        {!published && !started && !validation.ok && draft.dirty && <p className="inline-error">{validation.error}</p>}
      </Panel>
      <aside>
        {drafting && <Panel><DraftPath state={state} team={team} /></Panel>}
        {(!drafting || bench.length > 0) && (state.rules.benchAllocation === 'team' || bench.length > 0) &&
          <ReservePanel key={team.id + '-' + state.round} {...reserveProps} bench={bench} shared={false} />}
        {sharedPlayers.length > 0 && <ReservePanel key={'shared-' + team.id + '-' + state.round} {...reserveProps}
          bench={sharedPlayers.filter(p => !startingIds.has(p.id))} shared />}
        {players.length > 0 && <Panel title="Full roster">
          <div className="panel-body">
            <p className="muted">{players.length} {players.length === 1 ? 'player' : 'players'} on this team</p>
            <details className="full-roster">
              <summary>View all players</summary>
              {players.map(player => <div className="roster-detail-row" key={player.id}>
                <PositionBadge position={player.position} /><b>{player.name}</b>
                <span>{captured.has(player.id) ? 'Inherited' : 'Original'}</span>
              </div>)}
            </details>
          </div>
        </Panel>}
      </aside>
    </div>
  </div>;
}

function TeamSelect({ state, value, viewerId, onChange }: { state: LeagueState; value: string; viewerId: string; onChange: (id: string) => void }) { return <label className="team-select"><span>Viewing team</span><select aria-label="Viewing team" value={value} onChange={event => onChange(event.target.value)}>{state.managers.map(manager => <optgroup label={manager.id === viewerId ? 'My teams' : manager.name} key={manager.id}>{state.teams.filter(team => team.managerId === manager.id).map(team => <option key={team.id} value={team.id}>{team.name}</option>)}</optgroup>)}</select></label>; }

interface Settlement { matchupId: string; revision: number; winnerTeamId: string; tied: boolean }
function Matchups({ state, editBracket, feed, serverOffsetMs, active, tab, navigate, fromHome, scoreRound, changeScoreRound, closeMatchup, section, zoom, position, open, viewerId, commissioner, send, writable, pending, notify, onRoster }: SharedProps & { editBracket: () => void; feed?: FeedStatus; serverOffsetMs: number; active: boolean; tab: MatchupsView; scoreRound?: number; changeScoreRound: (round: number) => void; closeMatchup: () => void; navigate: (page: Page) => void; fromHome: boolean; section?: BracketSection; zoom: (section: BracketSection) => void; position?: GamePosition; open: (game: GamePosition) => void; onRoster: (id: string) => void }) {
  const recovery = useContext(RecoveryContext);
  useEffect(() => { setDialogError(''); }, [recovery.confirmed]);
  const nfl = tab === 'nfl' && !!state.nfl && !position;
  const scores = tab === 'scores' || (!!state.liveWeek && tab === 'bracket');
  const [nflRound, setNflRound] = useState(state.round);
  useEffect(() => { setNflRound(state.round); }, [state.round]);
  const rounds = useMemo(() => {
    if (!active) return [];
    const bracket = playoffBracket(state);
    return state.liveWeek ? bracket.slice(0, 1) : bracket;
  }, [state, active]);
  const changes = useScoreChanges(state, rounds);
  const game = position && rounds[position.round - 1]?.[position.number - 1];
  const round = game?.round ?? state.round;
  const matchup = game?.matchup;
  const back = useRef<HTMLButtonElement>(null);
  const origin = useRef<string>(undefined);
  const fromSection = useRef<BracketSection>(undefined);
  useEffect(() => {
    if (!active) { origin.current = undefined; fromSection.current = undefined; return; }
    const focus = (selector: string) => document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    if (game) {
      origin.current ??= game.round + '-' + game.number;
      back.current?.focus({ preventScroll: true });
    } else if (section) {
      if (origin.current) focus(`[data-game="${origin.current}"]`);
      else if (!fromSection.current) focus('.bt-return');
      origin.current = undefined;
    } else {
      if (scores && origin.current) {
        document.querySelector<HTMLElement>(`[data-score-game="${origin.current}"]`)?.focus();
      }
      if (fromSection.current) focus(`[data-section="${fromSection.current}"]`);
      fromSection.current = undefined;
      origin.current = undefined;
      return;
    }
    fromSection.current = section;
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if ('showPopover' in HTMLElement.prototype && document.querySelector(':popover-open')) return;
      closeMatchup();
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [active, section, scores, game?.round, game?.number]);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [reason, setReason] = useState('');
  const [dialogError, setDialogError] = useState('');
  useEffect(() => { setNflRound(state.round); }, [state.round]);
  useEffect(() => { setSettlement(null); }, [matchup?.id]);
  const list = state.matchups.filter(matchup => matchup.round === round);
  function selectMatchup(id: string) {
    const target = rounds.flat().find(value => value.matchup?.id === id);
    if (target) open(target);
  }
  if (!active) return null;
  const preview = state.draft.status !== 'complete' || !state.games.some(g => g.round === 1 && g.status !== 'scheduled');
  const codes = game ? bracketCodes(rounds) : undefined;
  const unsettled = list.filter(m => m.status === 'ready' || m.status === 'tied');
  const nextDecision = unsettled.find(m => m.id !== matchup?.id);
  const roundReady = state.phase === 'active' && state.round === round && list.length > 0 &&
    list.every(m => m.status === 'settled') && !state.matchups.some(m => m.status === 'review');
  const computation = matchup ? computeMatchup(state, matchup.id) : null;
  const teams = matchup ? matchup.teamIds.map(id => teamById(state, id)!) : [];
  const complete = state.draft.status === 'complete';
  const corrections = state.matchups.filter(value => value.correction?.status === 'pending' || (value.correction?.status === 'applied' && value.correction.requiresLineupReview));
  function openSettlement() { if (!matchup || !computation) return; setDialogError(''); setReason(state.nfl && computation.status === 'ready' ? (state.rehearsal ? 'Confirmed simulated ' : 'Verified final ') + ROUNDS[round - 1] + ' scores' : ''); setSettlement({ matchupId: matchup.id, revision: state.revision, winnerTeamId: computation.winnerTeamId ?? '', tied: computation.status === 'tied' }); }
  async function settle() { if (!settlement || !reason.trim() || !settlement.winnerTeamId) return; try { await send({ type: 'matchup.settle', matchupId: settlement.matchupId, ...(settlement.tied ? { winnerTeamId: settlement.winnerTeamId } : {}), reason: reason.trim() }, settlement.revision); setSettlement(null); notify('Result settled. Captured players are recorded with the winning roster.'); } catch (error) { setDialogError(errorMessage(error)); } }
  return <>
    {game ? <div className="bt-bar" data-final={round === 4}>
      <Button variant="secondary" ref={back} onClick={closeMatchup}><ArrowLeft size={16} aria-hidden />{section ? sectionTitle(section) : fromHome ? 'League' : scores ? 'Scores' : tab === 'nfl' ? 'NFL' : 'Bracket'}</Button>
      <h1 className="sr-only">{state.liveWeek ? "Week 16" : ROUNDS[round - 1]} · Matchup {game.number}</h1>
      {rounds[round - 1].length > 1 && <label className="team-select">
        <select aria-label="Choose matchup" value={game.number}
          onChange={event => open(rounds[round - 1][Number(event.target.value) - 1])}>
          {rounds[round - 1].map(value => <option key={value.number} value={value.number}>
            {value.number} · {value.teams.map(team => team ? codes?.get(team.id) : 'TBD').join(' vs ')}
          </option>)}
        </select>
      </label>}
      <ShareScores state={state} games={[game]} />
    </div> : !section && <div className="bt-heading">
      <div>
        <div className="eyebrow">{state.liveWeek ? 'Week 16' : state.rehearsal ? 'Rehearsal' : state.fixture ? 'Demo' : state.nfl?.season} · {nfl ? 'Game day' : scores ? 'League scores' : preview ? state.rehearsal ? 'Preview' : 'Bracket preview'
          : state.phase === 'archived' ? 'Final bracket' : ROUNDS[round - 1]}</div>
        <h1>Matchups</h1>
      </div>
      <div className="bt-tabs" role="group" aria-label="Matchups view">
        {!state.liveWeek && <button type="button" aria-pressed={!nfl && !scores} onClick={() => navigate('matchups')}>Bracket</button>}
        <button type="button" aria-pressed={scores} onClick={() => navigate('matchups/scores')}>Scores</button>
        {state.nfl && <button type="button" aria-label="NFL scores" aria-pressed={nfl} onClick={() => navigate('matchups/nfl')}>NFL<span> scores</span></button>}
      </div>
    </div>}
    {nfl && !game && !section && state.nfl && <>
      {state.round > 1 && <label className="bt-bar">Playoff round
        <select aria-label="NFL round" value={nflRound} onChange={event => setNflRound(Number(event.target.value))}>
          {ROUNDS.slice(0, state.round).map((name, i) => <option key={i} value={i + 1}>{name}</option>)}
        </select>
      </label>}
      <Suspense fallback={<div role="status">Loading NFL scores…</div>}>
        <NflScores state={state} viewerId={viewerId} round={nflRound} feed={feed} />
      </Suspense>
    </>}
    {scores && !fromHome && <div hidden={!!game}>
      <Suspense fallback={<div role="status">Loading league scores…</div>}>
        <Scoreboard state={state} viewerId={viewerId} changes={changes} initialRound={scoreRound} onRoundChange={changeScoreRound} rounds={rounds} open={open} feed={feed} serverOffsetMs={serverOffsetMs} />
      </Suspense>
    </div>}
    {!game && !scores && (!nfl || section) && <PlayoffBracket edit={commissioner && state.draft.status === 'lobby' ? editBracket : undefined} rounds={rounds} viewerId={viewerId} open={open} section={section} zoom={zoom} />}
    {!state.liveWeek && !nfl && state.nfl && (!state.rehearsal || !scores || game) && commissioner && roundReady && <div className="callout">
      <strong>All {ROUNDS[round - 1]} results are settled. </strong>
      <Button variant="primary" disabled={!writable} onClick={() => {
        void send({ type: 'round.advance' }, state.revision).then(() => {
          if (game) closeMatchup();
          notify(round === 4 ? 'Season complete.' : 'New round open. Review your starting lineup.');
        }).catch(() => {});
      }}>{round === 4 ? 'Crown champion' : 'Open ' + ROUNDS[round] + ' round'}</Button>
    </div>}
    {corrections.length > 0 && <div className="correction-inbox"><b>Result updates</b>{corrections.map(value => <button key={value.id} onClick={() => selectMatchup(value.id)}><span>{ROUNDS[value.round - 1]} · {value.teamIds.map(id => teamById(state, id)?.name).join(' vs. ')}</span><strong>{value.correction?.status === 'pending' ? 'Needs decision' : 'Review lineup'} →</strong></button>)}</div>}
    {!game ? null : !complete || !matchup || !computation ? <MatchupPreview state={state} viewerId={viewerId} rounds={rounds} game={game} open={open} /> :
      <div className="matchup-layout">
        {list.length > 1 && <aside className="matchup-list" aria-label="League matchups">
          {list.map((value, index) => {
            const entry = rounds[round - 1][index];
            return <button key={value.id} className={matchup.id === value.id ? 'selected' : ''}
              aria-pressed={matchup.id === value.id} onClick={() => selectMatchup(value.id)}>
              <span className="small">
                <span>Matchup {index + 1}</span>
                <span>{value.status === 'settled' ? 'Settled' : value.status === 'review' ? 'Needs review' : !entry.scores ? 'Upcoming' : value.status}</span>
              </span>
              {value.teamIds.map((id, i) => <span key={id}>
                <b data-mine={teamById(state, id)?.managerId === viewerId}>{teamById(state, id)?.name}</b>
                <strong>{entry.scores && money(entry.scores[i])}</strong>
              </span>)}
            </button>;
          })}
        </aside>}
        <div className="matchup-content">
      {state.nfl && commissioner && nextDecision && matchup.status === 'settled' && <div className="lg-next">
        <strong>{unsettled.length} {unsettled.length === 1 ? 'result' : 'results'} waiting</strong>
        <Button onClick={() => selectMatchup(nextDecision.id)}>Review next</Button>
      </div>}
      <Panel className="matchup-detail">
        <MatchupStarters key={matchup.id} state={state} viewerId={viewerId} number={game.number}
          changes={changes.filter(change => change.matchId === matchup.id)}
          matchup={matchup} computation={computation} teams={teams} scores={game.scores}
          feed={feed} serverOffsetMs={serverOffsetMs}>
          <CorrectionResult commissioner={commissioner} state={state} matchup={matchup} send={send} writable={writable} pending={pending} notify={notify} />
          {matchup.status === 'review' && !matchup.correction && game.scores && <div className="inline-error">A correction needs commissioner review. The published result and captured roster remain unchanged. Corrected facts currently score {money(computation.scores[0])}–{money(computation.scores[1])}; the published score is {money(game.scores[0])}–{money(game.scores[1])}.</div>}
        </MatchupStarters>
      </Panel>
      {state.liveWeek ? null : (matchup.status === 'settled' || matchup.status === 'review') && matchup.winnerTeamId ? <PostWinReceipt state={state} matchup={matchup} onRoster={onRoster} /> : !commissioner ? <Panel title="Result"><div className="panel-body">{computation.status === 'provisional' ? 'Waiting for final scores.' : 'Waiting for the commissioner to settle this result.'}</div></Panel> : <Panel title="Matchup result"><div className="panel-body"><p className="muted">{computation.status === 'tied' ? 'Still tied after tiebreakers. Choose the winner and record the reason.' : computation.status === 'provisional' ? state.rehearsal ? 'Finish the simulated games to confirm these scores.' : 'Results stay provisional until the round’s games and stats are final.' : 'Confirm the result to advance the winner and transfer the defeated roster.'}</p>{computation.issues.length > 0 && <details><summary>What is still pending?</summary>{computation.issues.slice(0, 8).map((issue, index) => <p className="hint" key={index}>{issue}</p>)}</details>}<div className="save-row">{!state.rehearsal && <p className="hint">The correction window is {state.rules.correctionWindowHours ?? 48} hours after NFL round completion and ends at the next round’s kickoff.</p>}<Button variant="primary" disabled={!writable || !complete || computation.status === 'provisional' || matchup.status === 'review'} onClick={openSettlement}>{state.fixture ? 'Settle sample matchup' : 'Settle matchup'}</Button></div></div></Panel>}
      {!state.liveWeek && <NextMatchup game={game} rounds={rounds} open={open} />}
    </div></div>}
    {settlement && <Modal title="Confirm matchup result" onClose={() => setSettlement(null)}><div className="modal-body"><p className="muted">Confirming advances the winner and transfers players. Your decision will appear in league activity.</p>{settlement.tied ? <label className="field-label">Advancing team<select value={settlement.winnerTeamId} onChange={event => setSettlement(previous => previous ? { ...previous, winnerTeamId: event.target.value } : null)}><option value="">Select the advancing team</option>{state.matchups.find(value => value.id === settlement.matchupId)?.teamIds.map(id => <option key={id} value={id}>{teamById(state, id)?.name}</option>)}</select></label> : <div className="destination-card"><span>Advancing team</span><b>{teamById(state, settlement.winnerTeamId)?.name}</b></div>}<label className="field-label" htmlFor="settlement-reason">Reason for this decision</label><textarea id="settlement-reason" value={reason} maxLength={500} placeholder="Explain the result being accepted." onChange={event => setReason(event.target.value)} />{dialogError && <p className="inline-error" role="alert">{dialogError}</p>}</div><div className="modal-actions"><Button disabled={pending} onClick={() => setSettlement(null)}>Keep reviewing</Button><Button variant="primary" disabled={!writable || !reason.trim() || !settlement.winnerTeamId} onClick={() => { void settle(); }}>{pending ? 'Settling…' : 'Confirm result & transfer'}</Button></div></Modal>}
  </>;
}

function PostWinReceipt({ state, matchup, onRoster }: { state: LeagueState; matchup: Matchup; onRoster: (id: string) => void }) {
  const winner = teamById(state, matchup.winnerTeamId ?? undefined);
  if (!winner) return null;
  const index = matchup.teamIds.indexOf(winner.id), original = matchup.rostersAtSettlement?.[index] ?? [];
  const receiptIds = [...new Set([...original, ...matchup.capturedPlayerIds])];
  const inherited = new Set(matchup.capturedPlayerIds), shared = state.rules.benchAllocation === 'manager';
  const manager = state.managers.find(value => value.id === winner.managerId);
  return <Panel title="Post-win roster receipt"><div className="panel-body"><div className="absorption-summary"><div><b>{matchup.capturedPlayerIds.length}</b><span>players inherited</span></div><p>{winner.name} advanced in {ROUNDS[matchup.round - 1]}. This receipt preserves the players held after that win.</p></div>{shared && <p className="receipt-destination"><b>Inherited players → {manager?.name}’s shared bench.</b> They can be assigned to a team under the league’s assignment rules. The winning team keeps its original roster.</p>}{!matchup.rostersAtSettlement && <p className="field-warning">This older result has no original roster snapshot. The receipt lists its recorded inherited players.</p>}<details className="full-roster receipt-roster"><summary>View all players</summary>{receiptIds.map(id => { const player = playerById(state, id); return player ? <div className="roster-detail-row" key={player.id}><PositionBadge position={player.position} /><b>{player.name}</b><span>{inherited.has(player.id) ? shared ? 'Inherited · Manager shared bench' : 'Inherited · Winning team' : 'Original · Winning team'}</span></div> : null; })}</details><Button variant="primary" onClick={() => onRoster(winner.id)}>View current team</Button></div></Panel>;
}

function CorrectionResult({ state, matchup, send, writable, pending, notify, commissioner }: Pick<SharedProps, 'commissioner' | 'state' | 'send' | 'writable' | 'pending' | 'notify'> & { matchup: Matchup }) {
  const recovery = useContext(RecoveryContext);
  useEffect(() => { setError(''); }, [recovery.confirmed]);
  const [decision, setDecision] = useState<{ matchupId: string; revision: number } | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const correction = matchup.correction;
  if (!correction) return null;
  const applied = correction.status === 'applied', kept = correction.status === 'kept';
  const winnerName = (id: string | null) => id ? teamById(state, id)?.name ?? 'Unknown team' : 'Unresolved tie';
  async function keepPublished() {
    if (!decision || !reason.trim()) return;
    try { await send({ type: 'matchup.keepPublished', matchupId: decision.matchupId, reason: reason.trim() }, decision.revision); setDecision(null); notify('Published result retained. The commissioner decision is recorded.'); }
    catch (cause) { setError(errorMessage(cause)); }
  }
  return <div className={`correction-result ${applied || kept ? 'resolved' : ''}`} role={applied || kept ? 'status' : 'alert'}>
    <b>{applied ? 'Stat correction applied' : kept ? 'Published result retained' : 'Commissioner decision required'}</b>
    <p>{applied ? 'The winner and roster transfer changed inside the correction window, before the next NFL round started.' : kept ? 'The commissioner reviewed the correction and kept the published winner and roster transfer.' : 'The published winner and roster transfer remain in place while this correction awaits review.'}</p>
    <div className="correction-comparison"><div><span>{applied ? 'Previous result' : 'Published result'}</span><strong>{winnerName(correction.previousWinnerTeamId)}</strong><small>{correction.previousScores.map(money).join(' – ')}</small></div><div><span>{applied ? 'Updated result' : 'Corrected facts'}</span><strong>{winnerName(correction.proposedWinnerTeamId)}</strong><small>{correction.proposedScores.map(money).join(' – ')}</small></div></div>
    <p className="hint">{correction.reason}{!correction.nextRoundStarted && correction.windowClosesAt ? ` Correction deadline: ${new Date(correction.windowClosesAt).toLocaleString()}.` : ''}</p>
    {applied && correction.requiresLineupReview && <p className="field-warning">Review the affected teams’ lineups before their next games. Previous lineup selections may no longer fit the updated roster.</p>}
    {kept && correction.decisionReason && <p className="hint">Commissioner reason: {correction.decisionReason}</p>}
    {commissioner && correction.status === 'pending' && <Button disabled={!writable} onClick={() => { setDecision({ matchupId: matchup.id, revision: state.revision }); setReason(''); setError(''); }}>Keep published result</Button>}
    {decision && <Modal title="Keep the published result" onClose={() => setDecision(null)}><div className="modal-body"><p className="muted">The current winner and captured roster will remain official. Record why the league is retaining this result.</p><label className="field-label" htmlFor="correction-reason">Commissioner reason</label><textarea id="correction-reason" value={reason} maxLength={500} onChange={event => setReason(event.target.value)} />{error && <p className="inline-error" role="alert">{error}</p>}</div><div className="modal-actions"><Button disabled={pending} onClick={() => setDecision(null)}>Keep reviewing</Button><Button variant="primary" disabled={!writable || !reason.trim()} onClick={() => { void keepPublished(); }}>{pending ? 'Recording…' : 'Record decision'}</Button></div></Modal>}
  </div>;
}

function ReplayTools({ state, send, writable, pending, notify }: SharedProps) {
  const recovery = useContext(RecoveryContext);
  useEffect(() => { setError(''); }, [recovery.confirmed]);
  const [error, setError] = useState('');
  const current = state.matchups.filter(matchup => matchup.round === state.round);
  const allSettled = current.length > 0 && current.every(matchup => matchup.status === 'settled');
  async function run(command: Command, message: string) { setError(''); try { await send(command, state.revision); notify(message); } catch (cause) { setError(errorMessage(cause)); } }
  const timed = Boolean(state.draft.clock && state.draft.status !== 'complete');
  return <details className="replay-tools">
    <summary><span>Demo controls</span><small>Simulate picks, scores and playoff rounds in this sample league.</small></summary>
    <div className="replay-body">
      <p>{timed
        ? 'The server handles timed picks. To use manual autopick or fill the draft, turn off the pick clock in the draft lobby or while paused.'
        : 'Use saved fixture data to exercise the full lifecycle. Managers can join through private links. Replay controls can make picks for every team, including invited managers.'}</p>
      <div className="replay-buttons">
        {!timed && <>
          <Button disabled={!writable || state.draft.status !== 'running'} onClick={() => { void run({ type: 'draft.autopick' }, 'One fixture pick resolved.'); }}>Autopick current turn</Button>
          <Button disabled={!writable || state.draft.status !== 'running'} onClick={() => { void run({ type: 'fixture.draftRemaining' }, 'Fixture draft completed. Each team’s players are saved.'); }}>Complete fixture draft</Button>
        </>}
        <Button disabled={!writable || state.phase !== 'active'} onClick={() => { void run({ type: 'fixture.playRound' }, 'Round fixture facts published. Scores updated from the shared rules.'); }}>Play round fixture</Button>
        <Button disabled={!writable || !allSettled || state.matchups.some(matchup => matchup.status === 'review') || state.phase !== 'active'} onClick={() => { void run({ type: 'round.advance' }, state.round === 4 ? 'Competition archived.' : 'Next round opened. Prepare the surviving lineups.'); }}>Advance round</Button>
      </div>
      {pending && <p className="hint">Waiting for server confirmation…</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="replay-boundaries"><span>Saved league state</span><span>Versioned HTTP commands</span><span>WebSocket snapshots</span><span>Fixture-only NFL facts</span></div>
    </div>
  </details>;
}
