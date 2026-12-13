import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Managers } from './Managers';
import { Button, Modal, RecoveryContext } from './controls';
import { Practice, usePracticeRoute } from './Practice';
import { PickClock, PickClockSettings, usePickExpired } from './PickClock';
import { ClientError, useLeague } from '@howieszn/client';
import { canAssignLineup, computeMatchup, currentRoster, draftedRoster, draftTeamIdAt, eligibleSlots, fitRoster, getCurrentDraftTeam, hasPublishedResult, nflAlive, scorePlayer, scoreTeam, settledLineup } from '@howieszn/domain';
import type { Command, LeagueRules, LeagueState, Matchup, Player, Position, ScorePart, ScoringRule, Slot, StatKey, Team } from '@howieszn/domain';

type View = 'home' | 'setup' | 'draft' | 'teams' | 'matchups';
type Send = (command: Command, expectedRevision?: number, commandId?: string) => Promise<void>;
interface SharedProps { commissioner: boolean; state: LeagueState; viewerId: string; send: Send; pending: boolean; writable: boolean; notify: (message: string) => void }
const SLOTS: Slot[] = ['SFLEX', 'WR', 'RB', 'TE', 'DEF/K', 'FLEX'];
const POSITIONS: Position[] = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];
const ROUNDS = ['Wild Card', 'Divisional', 'Conference', 'Super Bowl'];
const GROUPS: { name: string; keys: StatKey[] }[] = [
  { name: 'Passing', keys: ['passingYards', 'passingTouchdowns', 'interceptions'] },
  { name: 'Rushing', keys: ['rushingYards', 'rushingTouchdowns'] },
  { name: 'Receiving', keys: ['receptions', 'receivingYards', 'receivingTouchdowns'] },
  { name: 'Kicking', keys: ['extraPoints', 'fieldGoals'] },
  { name: 'Team Defense', keys: ['sacks', 'defensiveInterceptions', 'defensiveTouchdowns'] },
  { name: 'Team results', keys: ['nflTeamWins'] },
  { name: 'Miscellaneous', keys: ['fumblesLost'] },
];
const STAT_LABELS: Record<StatKey, string> = { passingYards: 'Passing yards', passingTouchdowns: 'Passing touchdowns', interceptions: 'Interceptions thrown', rushingYards: 'Rushing yards', rushingTouchdowns: 'Rushing touchdowns', receptions: 'Receptions', receivingYards: 'Receiving yards', receivingTouchdowns: 'Receiving touchdowns', fumblesLost: 'Fumbles lost', extraPoints: 'Extra points made', fieldGoals: 'Field goals · flat fixture rule', sacks: 'Sacks', defensiveInterceptions: 'Defensive interceptions', defensiveTouchdowns: 'Defensive touchdowns', nflTeamWins: 'NFL team wins' };
const money = (value: number) => value.toFixed(2);
const clone = <T,>(value: T): T => structuredClone(value);
const playerById = (state: LeagueState, id?: string) => state.players.find(player => player.id === id);
const teamById = (state: LeagueState, id?: string) => state.teams.find(team => team.id === id);
const pickLabel = (index: number) => `${Math.floor(index / 16) + 1}.${String(index % 16 + 1).padStart(2, '0')}`;
const shortTeam = (team: Team) => team.name.replace(' · ', ' ');
const isOwn = (team: Team, viewerId: string) => team.managerId === viewerId;
function errorMessage(cause: unknown): string { return cause instanceof Error ? cause.message : 'That action was not accepted. Try again.'; }
function gameLocked(state: LeagueState, player: Player): boolean { const game = state.games.find(game => game.round === state.round && game.nflTeams.includes(player.nflTeam)); return Boolean(game && (game.status !== 'scheduled' || game.startsAt <= Date.now())); }
function scoreFormula(state: LeagueState, player: Player, part: ScorePart): string { if (part.key === 'roundingAdjustment') return ''; const rule = state.rules.scoring.positions[player.position]?.[part.key] ?? state.rules.scoring.base[part.key]; return rule.mode === 'yardsPerPoint' ? `${part.raw} yards ÷ ${part.value}` : `${part.raw} × ${part.value}`; }
function PositionBadge({ position }: { position: Position }) { return <span className={`position pos-${position.toLowerCase()}`}>{position}</span>; }
function Panel({ title, accessory, children, className = '' }: { title?: ReactNode; accessory?: ReactNode; children: ReactNode; className?: string }) { return <section className={`panel ${className}`}>{title && <div className="panel-heading"><h2>{title}</h2>{accessory}</div>}{children}</section>; }
export function App() {
  const league = useLeague('');
  const [view, setView] = useState<View>('home');
  const [teamId, setTeamId] = useState('');
  const [notice, setNotice] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  async function signOut() {
    setSignOutError('');
    try {
      const response = await fetch('/api/sign-out', { method: 'POST', signal: AbortSignal.timeout(10_000) });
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
  const identity = viewer ? `${viewer.name} · ${commissioner ? 'Commissioner' : 'Manager'}` : '';
  const nav: { id: View; label: string; mobile: string }[] = [{ id: 'home', label: 'League home', mobile: 'Home' }, { id: 'setup', label: commissioner ? 'Set Up' : 'Rules', mobile: commissioner ? 'Set Up' : 'Rules' }, { id: 'draft', label: 'Draft room', mobile: 'Draft' }, { id: 'teams', label: 'My teams', mobile: 'Teams' }, { id: 'matchups', label: 'Matchups', mobile: 'Matchups' }];
  function navigate(next: View) { setView(next); window.scrollTo({ top: 0, behavior: 'instant' }); }
  const state = league.state;
  const writable = league.status === 'connected' && !league.pending && !league.uncertainCommand;
  const pendingCorrections = state?.matchups.filter(matchup => matchup.correction?.status === 'pending') ?? [];
  const changedCaptures = state?.matchups.filter(matchup => matchup.correction?.status === 'applied' && matchup.correction.requiresLineupReview) ?? [];
  const shared = state ? { commissioner, state, viewerId: league.viewerId, pending: league.pending, writable, send: league.send, notify: setNotice } : null;
  const practice = usePracticeRoute(state?.id, league.viewerId, signedOut || league.error?.code === 'INVALID_SESSION');
  const practicing = practice.open && !!state;
  const practiceAction = <Button className="practice-open" onClick={practice.enter} disabled={league.pending || league.uncertainCommand}>{practice.resume ? 'Resume practice' : 'Practice draft'}</Button>;
  const canSignOut = !commissioner || league.commissionerSession;
  const wasCommissioner = league.commissionerSession || league.viewerId === 'alex';
  if (signedOut || league.error?.code === 'INVALID_SESSION') return <main className="loading-screen">
    <div className="eyebrow">Howieszn</div><h1>{signedOut ? 'Signed out' : wasCommissioner ? 'Session ended' : 'Manager access ended'}</h1>
    {wasCommissioner ? <>
      <p>Your league is saved. Sign in again to continue.</p>
      <a href="/sign-in" className="button primary">Sign in</a>
    </> : <p>Ask the commissioner for a new private link. Your teams and picks are saved.</p>}
  </main>;
  return <>
  {practicing && <Practice key={practice.storageKey} storageKey={practice.storageKey}
    onBack={practice.leave} timedLeague={state.draft.status === 'running' && !!state.draft.clock}
    onDraft={() => { navigate('draft'); practice.leave(); }}
    renderRoom={props => <DraftRoom {...props} practice commissioner={false} serverOffsetMs={0} pending={false} writable />} />}
  <div hidden={practicing}>
  <RecoveryContext.Provider value={{ uncertain: league.uncertainCommand, pending: league.pending, confirmed, confirm: () => { void confirmPreviousAction(); } }}><>
    <div className="preview-bar">Product preview <span>Fixture NFL data · Changes are saved · No live league or sports feed</span></div>
    <header className="app-header"><button className="wordmark" onClick={() => navigate('home')} aria-label="Howieszn league home"><b>h</b>howieszn</button><nav className="desktop-nav" aria-label="League navigation">{nav.map(item => <button key={item.id} aria-current={view === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}>{item.label}</button>)}</nav><div className="connection"><span className={`connection-dot ${league.status}`} /><span>{league.status === 'connected' ? league.pending ? 'Saving…' : 'Connected' : league.status === 'connecting' ? 'Connecting…' : league.status === 'reconnecting' ? 'Reconnecting…' : 'Offline'}</span><span className="user-avatar" title={identity} aria-label={identity}>{viewer?.name[0]}</span></div></header>
    {(league.error || league.uncertainCommand) && <div className="global-alert" role="alert"><div><b>{league.uncertainCommand ? 'The previous action is not confirmed.' : league.error?.code === 'REVISION_CONFLICT' ? 'Another update arrived.' : 'Action needs attention.'}</b> {league.uncertainCommand ? 'Your edits are preserved. Confirm its saved result before making another change.' : league.error?.message}</div>{league.uncertainCommand ? <Button variant="primary" disabled={league.pending} onClick={() => { void confirmPreviousAction(); }}>{league.pending ? 'Confirming…' : 'Confirm previous action'}</Button> : <Button variant="quiet" onClick={() => { void league.refresh(); }}>Refresh state</Button>}</div>}
    {pendingCorrections.length > 0 && <div className="global-alert" role="alert"><div><b>{pendingCorrections.length} result {pendingCorrections.length === 1 ? 'needs' : 'need'} commissioner review.</b> Corrected facts changed a published result. The published winner and roster transfers stay in place.</div><Button variant="quiet" onClick={() => navigate('matchups')}>Review corrections</Button></div>}
    {changedCaptures.length > 0 && <div className="global-alert" role="status"><div><b>A stat correction changed advancement.</b> The result and roster transfer were updated inside the correction window. Review the affected next-round lineups.</div><Button variant="quiet" onClick={() => navigate('matchups')}>View changed result</Button></div>}
    {notice && <div className={`notice ${view === 'draft' ? 'draft-notice' : ''}`} role="status"><span>{notice}</span><button aria-label="Dismiss notice" onClick={() => setNotice('')}>×</button></div>}
    {!state ? <main className="loading-screen"><div className="eyebrow">Your league, your rules</div><h1>{league.loading ? 'Opening your league.' : 'Your league server is offline.'}</h1><p>{league.loading ? 'Getting the latest saved state.' : 'Start the local server, then reconnect. Your existing data stays saved.'}</p><Button variant="primary" onClick={() => { void league.refresh(); }}>Reconnect</Button></main> : <main className={`app-main ${view === 'draft' ? 'app-main-draft' : ''}`}>
      <div hidden={view !== 'home'}><Home {...shared!} active={!practicing && view === 'home'} practiceAction={practiceAction} navigate={navigate} onTeam={id => { setTeamId(id); navigate('teams'); }} /></div>
      <div hidden={view !== 'setup'}><Setup {...shared!} /></div>
      <div hidden={view !== 'draft'}><DraftRoom {...shared!} serverOffsetMs={league.serverOffsetMs} practiceAction={practiceAction} /></div>
      <div hidden={view !== 'teams'}><Roster {...shared!} teamId={teamId || state.teams.find(team => team.managerId === league.viewerId)?.id || ''} setTeamId={setTeamId} /></div>
      <div hidden={view !== 'matchups'}><Matchups {...shared!} onRoster={id => { setTeamId(id); navigate('teams'); }} /></div>
      {commissioner && <ReplayTools {...shared!} />}
      <footer className="app-footer"><span>{state.name} · Round {state.round} · Revision {state.revision}</span><span>{identity}</span>
        {canSignOut && <Button variant="quiet" disabled={league.pending} onClick={() => setLeaving(true)}>Sign out</Button>}
      </footer>
      {leaving && canSignOut && <Modal title="Sign out of this browser?" onClose={() => setLeaving(false)}>
        <div className="modal-body">{commissioner ? 'Your league stays saved. Other devices stay signed in.' : 'Your teams and picks stay saved. You’ll need a new private link to sign in again.'}
          {practice.resume && <p>Signing out clears this tab’s practice draft.</p>}
          {signOutError && <p role="alert" className="inline-error">{signOutError}</p>}
        </div>
        <div className="modal-actions">
          <Button onClick={() => setLeaving(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => { void signOut(); }}>Confirm sign out</Button>
        </div>
      </Modal>}
    </main>}
    <nav className="mobile-nav" aria-label="Mobile league navigation">{nav.map(item => <button key={item.id} aria-current={view === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}>{item.mobile}</button>)}</nav>
  </></RecoveryContext.Provider>
  </div>
  </>;
}

function Home({ state, viewerId, commissioner, active, practiceAction, navigate, onTeam }: SharedProps & { active: boolean; practiceAction: ReactNode; navigate: (view: View) => void; onTeam: (id: string) => void }) {
  const myTeams = state.teams.filter(team => isOwn(team, viewerId));
  const surviving = myTeams.filter(team => team.eliminatedRound === null);
  const stage = state.phase === 'setup' ? (commissioner ? 'Get your league ready' : 'Before the draft') : state.phase === 'draft' ? 'Your draft is underway' : state.phase === 'archived' ? 'A season to remember' : `${ROUNDS[state.round - 1]} is here`;
  const action = state.phase === 'setup' ? (commissioner ? 'Review league settings' : 'Review league rules') : state.phase === 'draft' ? 'Enter draft room' : 'See your matchups';
  return <>
    <div className="page-title"><div><div className="eyebrow">{commissioner ? 'Your league / Football' : `Signed in as ${state.managers.find(m => m.id === viewerId)?.name}`}</div><h1>{state.name}</h1><p>Your league. Your way to play.</p></div><span className="tag">Playoff absorption</span></div>
    <section className="home-hero"><div><div className="eyebrow">{stage}</div><h2>Every round changes<br />what happens next.</h2><p>Sixteen teams. Four rounds. Win your matchup and bring the defeated roster with you.</p><div className="home-actions"><Button variant="primary" onClick={() => navigate(state.phase === 'setup' ? 'setup' : state.phase === 'draft' ? 'draft' : 'matchups')}>{action} <span aria-hidden="true">↗</span></Button>{practiceAction}</div></div><div className="hero-bracket" aria-label="Sixteen teams become eight, four, two, then one champion">{[16, 8, 4, 2, 1].map((n, i) => <div key={n}><span>{i === 4 ? 'Champion' : ROUNDS[i]}</span><b>{n}</b><small>{n === 1 ? 'winner' : 'teams'}</small></div>)}</div></section>
    <div className="metric-grid"><div className="metric"><span>Your teams still in</span><b>{surviving.length}<small> / {myTeams.length}</small></b></div><div className="metric"><span>Draft picks completed</span><b>{state.draft.picks.length}<small> / 96</small></b></div><div className="metric"><span>Current round</span><b>{ROUNDS[state.round - 1] ?? 'Complete'}</b></div></div>
    {commissioner && active && <Managers state={state} />}
    <div className="home-columns"><Panel title="Your teams" accessory={<Button variant="quiet" onClick={() => navigate('teams')}>Manage teams →</Button>}><div className="team-cards">{myTeams.map(team => <button className="team-card" key={team.id} onClick={() => onTeam(team.id)}><div className="team-mark">{team.name.match(/\d+$/)?.[0] ?? '01'}</div><div><h3>{team.name}</h3><p>{team.eliminatedRound ? `Eliminated in round ${team.eliminatedRound}` : `${team.playerIds.length} players · ${Object.keys(team.lineup).length} starters`}</p></div><span className="status-pill">{team.eliminatedRound ? 'Out' : 'In play'}</span></button>)}</div></Panel><Panel title="League activity"><div className="activity-list">{state.audit.length ? state.audit.slice(-6).reverse().map(event => <div key={event.id}><span className="activity-dot" /><p>{event.summary}<small>Revision {event.revision} · {new Date(event.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small></p></div>) : <div className="empty-state"><b>A fresh start.</b><p>Your league’s decisions and transactions will be recorded here.</p></div>}</div></Panel></div>
  </>;
}

function Setup({ state, send, writable, pending, notify, commissioner }: SharedProps) {
  const recovery = useContext(RecoveryContext);
  useEffect(() => { setLocalError(''); }, [recovery.confirmed]);
  const [name, setName] = useState(state.name);
  const [nameDirty, setNameDirty] = useState(false);
  const [rules, setRules] = useState(() => clone(state.rules));
  const [rulesDirty, setRulesDirty] = useState(false);
  const [scope, setScope] = useState<'BASE' | Position>('BASE');
  const [numeric, setNumeric] = useState<Record<string, string>>({});
  const [localError, setLocalError] = useState('');
  const nameOrigin = useRef(state.name), rulesOrigin = useRef(JSON.stringify(state.rules));
  const nameRevision = useRef(state.revision), rulesRevision = useRef(state.revision);
  const [nameConflict, setNameConflict] = useState(false), [rulesConflict, setRulesConflict] = useState(false);
  useEffect(() => {
    if (!nameDirty) { setName(state.name); nameOrigin.current = state.name; nameRevision.current = state.revision; setNameConflict(false); }
    else if (state.name === nameOrigin.current) nameRevision.current = state.revision;
    else setNameConflict(true);
    if (!rulesDirty) { setRules(clone(state.rules)); rulesOrigin.current = JSON.stringify(state.rules); rulesRevision.current = state.revision; setRulesConflict(false); setNumeric({}); }
    else if (JSON.stringify(state.rules) === rulesOrigin.current) rulesRevision.current = state.revision;
    else setRulesConflict(true);
  }, [state.revision, state.name, state.rules, nameDirty, rulesDirty]);
  const editable = commissioner && state.phase === 'setup' && state.draft.picks.length === 0;
  const currentRule = (key: StatKey): ScoringRule => scope === 'BASE' ? rules.scoring.base[key] : rules.scoring.positions[scope]?.[key] ?? rules.scoring.base[key];
  function changeRule(key: StatKey, change: Partial<ScoringRule>) {
    setRules(previous => { const next = clone(previous); if (scope === 'BASE') next.scoring.base[key] = { ...next.scoring.base[key], ...change }; else { const inherited = next.scoring.positions[scope]?.[key] ?? next.scoring.base[key]; next.scoring.positions[scope] = { ...next.scoring.positions[scope], [key]: { ...inherited, ...change } }; } return next; }); setRulesDirty(true); setLocalError('');
  }
  function resetRule(key: StatKey) { if (scope === 'BASE') return; setRules(previous => { const next = clone(previous); delete next.scoring.positions[scope]?.[key]; return next; }); setNumeric(previous => { const next = { ...previous }; delete next[`${scope}:${key}`]; return next; }); setRulesDirty(true); }
  async function saveName() { try { await send({ type: 'league.rename', name: name.trim() }, nameRevision.current); setNameDirty(false); setNameConflict(false); notify('League name saved.'); } catch (error) { setLocalError(errorMessage(error)); } }
  async function saveRules() {
    if (!Number.isFinite(rules.correctionWindowHours) || rules.correctionWindowHours < 24 || rules.correctionWindowHours > 48) { setLocalError('Choose a correction window between 24 and 48 hours.'); return; }
    if (Object.values(numeric).some(value => value.trim() === '' || !Number.isFinite(Number(value)))) { setLocalError('Enter a number for every edited scoring value.'); return; }
    try { await send({ type: 'rules.update', rules }, rulesRevision.current); setRulesDirty(false); setRulesConflict(false); notify('Scoring configuration saved.'); } catch (error) { setLocalError(errorMessage(error)); }
  }
  return <>
    <div className="page-title"><div><div className="eyebrow">{commissioner ? 'Commissioner workspace' : state.name}</div><h1>{commissioner ? 'Set Up' : 'League rules'}</h1><p>{commissioner ? 'Start with a default set of rules. Customize it however you’d like.' : 'Review scoring, roster slots and tiebreakers.'}</p></div><span className="tag">{state.phase === 'setup' ? 'Before the draft' : 'Rules in use'}</span></div>
    {commissioner && !editable && <div className="callout">These rules are already in use. In-competition rule changes need a published effective-date policy; this local slice keeps them read-only.</div>}
    {localError && <div className="inline-error" role="alert">{localError}</div>}
    <div className="setup-columns"><div>
      <Panel title="Your league"><div className="panel-body"><label className="field-label" htmlFor="league-name">League Name</label><div className="input-with-action"><input id="league-name" value={name} onChange={event => { setName(event.target.value); setNameDirty(true); }} maxLength={80} disabled={!editable} />{commissioner && <Button variant="primary" onClick={() => { void saveName(); }} disabled={!writable || !editable || !nameDirty || !name.trim() || nameConflict}>Save name</Button>}</div>{nameConflict && <p className="field-warning">The saved name changed in another session. <button className="link-button" onClick={() => { setName(state.name); setNameDirty(false); }}>Use latest name</button></p>}<div className="format-card"><div className="eyebrow">Football / Postseason</div><h2>Playoff absorption</h2><p>Win your matchup. Inherit the defeated roster.</p><div className="mini-bracket">16 <span>→</span> 8 <span>→</span> 4 <span>→</span> 2 <span>→</span> 1</div></div></div></Panel>
      <Panel title="Customize Scoring by Position" accessory={rulesDirty ? <span className="status-pill">Unsaved</span> : <span className="small">Saved configuration</span>}><div className="panel-body"><div className="scope-tabs" role="group" aria-label="Scoring position">{(['BASE', ...POSITIONS] as const).map(position => <button key={position} aria-pressed={scope === position} onClick={() => setScope(position)}>{position === 'BASE' ? 'Base rules' : position}{position !== 'BASE' && Object.keys(rules.scoring.positions[position] ?? {}).length ? ` (${Object.keys(rules.scoring.positions[position] ?? {}).length})` : ''}</button>)}</div><p className="hint">{scope === 'BASE' ? 'Base rules apply to every position unless overridden.' : `${scope} inherits base rules. Editing a rule creates a position-specific override.`}</p><label className="switch-row"><span>Fractional yardage points</span><input type="checkbox" checked={rules.fractionalYardage} disabled={!editable} onChange={event => { setRules(previous => ({ ...previous, fractionalYardage: event.target.checked })); setRulesDirty(true); }} /></label>
      {GROUPS.map(group => <details className="scoring-group" key={group.name} open={group.name === 'Team results' || undefined}><summary><b>{group.name}{scope !== 'BASE' ? ` · ${scope}` : ''}</b><span>{group.keys.filter(key => currentRule(key).enabled).length} enabled</span></summary>{group.keys.map(key => { const rule = currentRule(key), overridden = scope !== 'BASE' && Boolean(rules.scoring.positions[scope]?.[key]), inputKey = `${scope}:${key}`; return <div className="scoring-row" key={key}><div className="scoring-title"><label htmlFor={`enable-${key}`}><b>{STAT_LABELS[key]}</b></label><input id={`enable-${key}`} type="checkbox" checked={rule.enabled} disabled={!editable} onChange={event => changeRule(key, { enabled: event.target.checked })} /></div>{scope !== 'BASE' && <div className="inheritance"><span>{overridden ? 'Position override' : 'Uses base'}</span>{overridden && <button className="link-button" disabled={!editable} onClick={() => resetRule(key)}>Use base rule</button>}</div>}<label className="number-with-unit"><input aria-label={`${scope === 'BASE' ? 'Base' : scope} ${STAT_LABELS[key]} value`} type="number" step="any" min={rule.mode === 'yardsPerPoint' ? 0.01 : undefined} disabled={!editable || !rule.enabled} value={numeric[inputKey] ?? String(rule.value)} onChange={event => { const value = event.target.value; setNumeric(previous => ({ ...previous, [inputKey]: value })); if (value !== '' && Number.isFinite(Number(value))) changeRule(key, { value: Number(value) }); else setRulesDirty(true); }} /><span>{rule.mode === 'yardsPerPoint' ? 'yards = 1 point' : 'points per occurrence'}</span></label>{key === 'nflTeamWins' && <p className="hint">Applies to the player’s natural position, including a QB in SFLEX. Eligibility must be explicitly supplied by the source facts.</p>}</div>; })}</details>)}
      <div className="correction-settings"><label className="field-label" htmlFor="correction-window">Stat correction window</label><label className="number-with-unit"><input id="correction-window" type="number" min="24" max="48" step="1" value={rules.correctionWindowHours ?? 48} disabled={!editable} onChange={event => { setRules(previous => ({ ...previous, correctionWindowHours: event.target.valueAsNumber })); setRulesDirty(true); }} /><span>hours after NFL round completion</span></label><p className="hint">A changed winner and roster transfer update automatically within this window, until the next NFL round starts. Later corrections require commissioner review.</p></div>
      {rulesConflict && <div className="inline-error">The saved rules changed in another session. Your edits are preserved. <button className="link-button" onClick={() => { setRules(clone(state.rules)); setRulesDirty(false); setRulesConflict(false); }}>Load latest rules</button></div>}
      {commissioner && <div className="save-row"><p className="hint">Changes take effect only after saving.</p><Button variant="primary" onClick={() => { void saveRules(); }} disabled={!writable || !editable || !rulesDirty || rulesConflict}>{pending ? 'Saving…' : 'Save scoring'}</Button></div>}</div></Panel>
    </div><aside><Panel title="League at a glance"><dl className="summary-list"><div><dt>Managers</dt><dd>{state.managers.length}</dd></div><div><dt>Teams</dt><dd>16 · {16 / state.managers.length} per manager</dd></div><div><dt>Ownership</dt><dd>{state.rules.ownership === 'team' ? 'Team-owned' : 'Manager-owned'}</dd></div><div><dt>Bench</dt><dd>{state.rules.benchAllocation === 'team' ? 'Team-specific' : 'Manager-shared'}</dd></div><div><dt>Draft</dt><dd>16 seats · 6 snake rounds</dd></div></dl><div className="panel-body"><div className="slot-pills">{SLOTS.map(slot => <span key={slot}>{slot}</span>)}</div><p className="hint">First tiebreaker: Starting Players still in NFL Playoffs.</p></div></Panel><div className="boundary-note"><b>Current working slice</b><p>Team-owned drafting, scoring, lineups, replay results, and capture. Shared-pool assignment and historical imports remain separate work.</p></div></aside></div>
  </>;
}

interface PickConfirmation { playerId: string; teamId: string; pickIndex: number; revision: number }
function DraftRoom({ state, viewerId, commissioner, serverOffsetMs, send, writable, pending, notify, practice = false, practiceAction }: SharedProps & { serverOffsetMs: number; practice?: boolean; practiceAction?: ReactNode }) {
  const boardId = practice ? 'practice-board' : 'draft-full-board';
  const selectId = practice ? 'practice-view-team' : 'draft-view-team';
  const target = getCurrentDraftTeam(state);
  const recovery = useContext(RecoveryContext);
  const [viewTeamId, setViewTeamId] = useState(() => practice && target ? target.id : state.teams.find(team => isOwn(team, viewerId))?.id ?? state.teams[0].id);
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState('ALL');
  const [availableOnly, setAvailableOnly] = useState(!practice || !!target);
  const [fitsOnly, setFitsOnly] = useState(practice && !!target);
  const takenIds = useMemo(() => new Set(state.draft.picks.map(pick => pick.playerId)), [state.draft.picks]);
  const eligibleIds = useMemo(() => {
    if (!practice || !target) return null;
    const roster = currentRoster(state, target.id);
    return new Set(state.players.filter(player => fitRoster([...roster, player])).map(player => player.id));
  }, [practice, state, target]);
  const [selectedId, setSelectedId] = useState(() => (eligibleIds && state.players.find(player => !takenIds.has(player.id) && eligibleIds.has(player.id))?.id) ?? state.players[0]?.id ?? '');
  const [researchOpen, setResearchOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<'players' | 'queue' | 'roster' | 'board'>(practice && state.draft.status === 'complete' ? 'board' : 'players');
  const [boardExpanded, setBoardExpanded] = useState(false);
  const [confirmation, setConfirmation] = useState<PickConfirmation | null>(null);
  const [dialogError, setDialogError] = useState('');
  const queueListRef = useRef<HTMLDivElement>(null);
  const boardTriggerRef = useRef<HTMLButtonElement>(null);
  const mobilePlayersTabRef = useRef<HTMLButtonElement>(null);
  const keyboardReorder = useRef<{ teamId: string; playerId: string; direction: 'up' | 'down' } | null>(null);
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
  const viewed = teamById(state, viewTeamId) ?? ownTeams[0] ?? state.teams[0];
  const selected = playerById(state, selectedId);
  const pickIndex = state.draft.picks.length;
  const complete = state.draft.status === 'complete';
  const paused = state.draft.status === 'paused';
  const lobby = state.draft.status === 'lobby';
  const clock = state.draft.clock;
  const deadline = state.draft.status === 'running' && clock?.deadlineAt != null ? clock.deadlineAt - serverOffsetMs : null;
  const expired = usePickExpired(deadline);
  const timer = clock && !lobby && !complete && <PickClock deadline={deadline} remainingMs={clock.remainingMs} />;
  const clockSettings = <PickClockSettings seconds={clock?.seconds ?? 0} paused={paused} writable={writable}
    onChange={commissioner ? seconds => {
      void act({ type: 'draft.clock', seconds }, seconds ? `Pick clock set to ${seconds} seconds.` : 'Pick clock turned off.');
    } : undefined} />;
  const ownViewedTeam = isOwn(viewed, viewerId);
  const yourTurn = target?.managerId === viewerId;
  const boardVisible = boardExpanded || mobileTab === 'board';
  const viewQueue = state.draft.queues[viewed.id] ?? [];
  const available = state.players.filter(player => (!fitsOnly || !eligibleIds || eligibleIds.has(player.id)) && (!availableOnly || !takenIds.has(player.id)) && (position === 'ALL' || player.position === position) && `${player.name} ${player.nflTeam}`.toLowerCase().includes(query.toLowerCase()));
  const takenPick = state.draft.picks.find(pick => pick.playerId === selectedId);
  const selectedFits = Boolean(selected && target && !takenIds.has(selected.id) && fitRoster([...currentRoster(state, target.id), selected]));
  const canDraft = writable && state.draft.status === 'running' && !expired && yourTurn && selectedFits;
  const queueWritable = writable && !complete && ownViewedTeam;
  const picks = draftedRoster(state, viewed.id);
  const assignment = fitRoster(picks) ?? {};
  const upcoming = Array.from({ length: Math.min(3, Math.max(0, 95 - pickIndex)) }, (_, offset) => {
    const index = pickIndex + offset + 1;
    return { index, team: teamById(state, draftTeamIdAt(state, index) ?? undefined)! };
  });
  const turnAdvanced = Boolean(confirmation && (confirmation.pickIndex !== pickIndex || confirmation.teamId !== target?.id));
  useEffect(() => {
    const intent = keyboardReorder.current;
    if (!intent) return;
    if (intent.teamId !== viewed.id || !viewQueue.includes(intent.playerId)) { keyboardReorder.current = null; return; }
    const row = findQueueRow(intent.playerId, intent.teamId);
    const active = document.activeElement;
    if (!row || (active !== document.body && !row.contains(active))) { keyboardReorder.current = null; return; }
    if (pending || !queueWritable) return;
    const buttons = Array.from(row.querySelectorAll<HTMLButtonElement>('button[data-queue-direction]'));
    const control = buttons.find(button => button.dataset.queueDirection === intent.direction && !button.disabled) ?? buttons.find(button => !button.disabled);
    keyboardReorder.current = null;
    control?.focus({ preventScroll: true });
  }, [pending, queueWritable, viewed.id, viewQueue]);

  function findQueueRow(playerId: string, teamId: string): HTMLElement | undefined {
    return Array.from(queueListRef.current?.querySelectorAll<HTMLElement>('[data-queue-player-id]') ?? []).find(row => row.dataset.queuePlayerId === playerId && row.dataset.queueTeamId === teamId);
  }
  function reorderQueue(index: number, direction: -1 | 1, keyboard: boolean) {
    keyboardReorder.current = keyboard ? { teamId: viewed.id, playerId: viewQueue[index], direction: direction === -1 ? 'up' : 'down' } : null;
    void moveQueue(index, direction);
  }

  function selectPlayer(id: string) {
    setSelectedId(id);
    if (window.matchMedia('(max-width:900px)').matches) setResearchOpen(true);
  }
  function closeBoard() {
    setBoardExpanded(false);
    if (mobileTab === 'board') setMobileTab('players');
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
      await send({ type: 'draft.pick', playerId: confirmation.playerId, teamId: confirmation.teamId, expectedPickIndex: confirmation.pickIndex }, confirmation.revision);
      setConfirmation(null);
      notify(`${playerById(state, confirmation.playerId)?.name} drafted for ${teamById(state, confirmation.teamId)?.name}.`);
    } catch (error) { setDialogError(errorMessage(error)); }
  }
  async function toggleQueue(id: string) {
    if (!ownViewedTeam) return;
    const ids = viewQueue.includes(id) ? viewQueue.filter(value => value !== id) : [...viewQueue, id];
    await act({ type: 'draft.queue', teamId: viewed.id, playerIds: ids }, 'Team queue saved.');
  }
  async function moveQueue(index: number, direction: number) {
    const next = [...viewQueue], other = index + direction;
    if (other < 0 || other >= next.length) return;
    [next[index], next[other]] = [next[other], next[index]];
    await act({ type: 'draft.queue', teamId: viewed.id, playerIds: next }, 'Queue order saved.');
  }

  const researchContent = (mobile: boolean) => selected ? <>
    <div className="dr-research-body">
      <div className="dr-research-label">Player details {mobile && timer ? timer : <span>Fixture data</span>}</div>
      <div className="dr-player-heading"><div className={`dr-player-mark pos-${selected.position.toLowerCase()}`}>{selected.position}</div><div><h2>{selected.name}</h2><div className="player-meta"><span>{selected.nflTeam}</span></div></div></div>
      <dl className="dr-player-details"><div><dt>Fixture rank</dt><dd>#{selected.rank}</dd></div><div><dt>Eligible slots</dt><dd>{eligibleSlots(selected).join(' · ')}</dd></div></dl>
      <div className={`dr-player-status ${takenPick ? 'taken' : selectedFits ? 'eligible' : ''}`}>{takenPick ? `Drafted by ${teamById(state, takenPick.teamId)?.name}` : complete ? 'Draft complete' : selectedFits ? 'Eligible for the picking team' : 'No eligible starting slot on the picking team'}</div>
      <div className="dr-pick-target"><span>{complete ? 'Draft result' : 'Picking team'}</span><strong>{target?.name ?? 'All 96 picks are in'}</strong>{target && <small>Pick {pickLabel(pickIndex)}{yourTurn ? ' · Your turn' : ''}</small>}</div>
    </div>
    <div className="dr-research-actions">
      <Button variant="primary" className="dr-pick-button" disabled={!canDraft || pending} onClick={openConfirmation}>{pending ? 'Submitting…' : takenPick ? 'Already drafted' : complete ? 'Draft complete' : paused ? 'Draft paused' : expired ? 'Resolving pick…' : yourTurn && target ? `Draft for ${target.name}` : 'Waiting for your turn'}</Button>
      <Button disabled={!queueWritable || Boolean(takenPick)} onClick={() => { void toggleQueue(selected.id); }}>{viewQueue.includes(selected.id) ? 'Remove from queue' : 'Queue'} · {viewed.name}</Button>
    </div>
  </> : <div className="empty-state">Select a player to view details.</div>;

  return <div className="dr-room" data-mobile-tab={mobileTab} data-status={state.draft.status} data-board-open={boardVisible}>
    {!(practice && complete) && <header className="dr-header">
      <div className="dr-title"><div className="eyebrow">{state.name}</div><h1>{practice ? 'Practice draft' : 'Draft room'}</h1></div>
      <div className={`dr-live-turn ${yourTurn && !paused && !complete ? 'is-yours' : ''}`}>
        <div className="dr-turn-info" aria-live="polite">
          <span className="dr-turn-label">{lobby ? 'Draft lobby' : complete ? 'Draft complete' : paused ? 'Draft paused' : expired ? 'Resolving pick…' : yourTurn ? 'Your turn' : 'Now picking'}</span>
          <strong>{lobby ? '16 teams · 6 rounds' : target?.name ?? 'Ready to compete'}</strong>
          <span className="dr-turn-meta">{lobby ? 'Team-owned rosters · Snake draft' : complete ? 'Your players are saved with their teams' : `Pick ${pickLabel(pickIndex)} · Round ${Math.floor(pickIndex / 16) + 1} of 6`}</span>
        </div>
        {timer}
      </div>
      <div className="dr-header-actions">
        {(practice || lobby || complete) && practiceAction}
        {commissioner && !lobby && !complete && <Button disabled={!writable || expired} onClick={() => { void act({ type: paused ? 'draft.resume' : 'draft.pause' }, paused ? 'Draft resumed.' : 'Draft paused.'); }}>{paused ? 'Resume draft' : 'Pause draft'}</Button>}</div>
    </header>}

    {lobby ? <div className="dr-lobby">
      <Panel title="Draft at a glance"><div className="panel-body">
        <p>Each team drafts six starters.</p>
        <div className="slot-pills">{SLOTS.map(slot => <span key={slot}>{slot}</span>)}</div>
        <dl className="summary-list"><div><dt>Draft</dt><dd>6 snake rounds · 96 picks</dd></div><div><dt>Initial bench</dt><dd>None</dd></div></dl>
        {clockSettings}
        {commissioner ? <Button variant="primary" onClick={() => { void act({ type: 'draft.start' }, 'Draft started.'); }} disabled={!writable}>Start draft</Button> : <p className="hint">Waiting for the commissioner to start the draft.</p>}
      </div></Panel>
      <Panel title="Managers"><div className="manager-list">{state.managers.map(manager => <div key={manager.id}><span className="avatar">{manager.name[0]}</span><div><h3>{manager.name}{manager.id === viewerId ? ' · You' : ''}</h3><p>{state.teams.filter(team => team.managerId === manager.id).length} teams{manager.commissioner ? ' · Commissioner' : ''}</p></div></div>)}</div></Panel>
    </div> : <>
      {paused && commissioner && clockSettings}
      <div className="dr-progress"><div className="dr-progress-count"><strong>{pickIndex}<span>/96</span></strong><span>picks made</span></div><progress value={pickIndex} max={96} aria-label="Draft picks completed" /><div className="dr-upcoming" aria-label="Upcoming picks">{upcoming.map(({ index, team }) => <div key={index} className={isOwn(team, viewerId) ? 'mine' : ''}><span>{pickLabel(index)}</span><b>{team.name}</b></div>)}</div><button type="button" className="button secondary dr-board-toggle" ref={boardTriggerRef} aria-expanded={boardVisible} aria-controls={boardId} onClick={toggleBoard}>{boardVisible ? 'Hide draft board' : 'View draft board'} <span aria-hidden="true">{boardVisible ? '−' : '+'}</span></button></div>

      <div className="dr-mobile-tabs" role="group" aria-label="Draft workspace">{(['players', 'queue', 'roster', 'board'] as const).map(tab => <button key={tab} ref={tab === 'players' ? mobilePlayersTabRef : undefined} aria-pressed={mobileTab === tab} onClick={() => setMobileTab(tab)}>{tab[0].toUpperCase() + tab.slice(1)}</button>)}</div>

      <div className="dr-board-anchor"><section id={boardId} className="panel dr-board" aria-label="Draft board" hidden={!boardVisible} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); closeBoard(); } }}><div className="dr-board-header"><h2>Draft board</h2><span>16 teams · 6 snake rounds</span><button type="button" className="button quiet" onClick={closeBoard}>Close board</button></div><div className="dr-board-scroll" tabIndex={0} aria-label="Six-round draft board; scroll for all teams"><div className="board-grid"><div />{state.draft.order.map(id => { const team = teamById(state, id)!; return <button key={id} className={`board-team ${isOwn(team, viewerId) ? 'mine' : ''}`} onClick={() => setViewTeamId(id)}><b>{state.managers.find(manager => manager.id === team.managerId)?.name}</b><span>{practice ? `Seat ${state.draft.order.indexOf(team.id) + 1}` : `Team ${team.name.match(/\d+$/)?.[0]}`}</span></button>; })}{Array.from({ length: 6 }, (_, round) => <BoardRound key={round} state={state} round={round} pickIndex={pickIndex} onPlayer={selectBoardPlayer} />)}</div></div></section></div>

      <div className="dr-workspace">
        <Panel title="Players" accessory={<span className="small">{available.length} shown</span>} className="dr-pool">
          <div className="dr-pool-tools"><input type="search" aria-label="Search draft players" placeholder={practice ? 'Player or NFL team' : 'Search players or NFL team'} value={query} onChange={event => setQuery(event.target.value)} /><select aria-label="Draft position filter" value={position} onChange={event => setPosition(event.target.value)}>{['ALL', ...POSITIONS].map(pos => <option key={pos} value={pos}>{pos === 'ALL' ? 'All' : pos}</option>)}</select><label className="checkbox-label"><input type="checkbox" checked={availableOnly} onChange={event => setAvailableOnly(event.target.checked)} />Available only</label>
            {eligibleIds && <label className="checkbox-label"><input type="checkbox" checked={fitsOnly} onChange={event => setFitsOnly(event.target.checked)} />Fits roster</label>}
          </div>
          <div className="dr-pool-queue-context"><span>{ownViewedTeam ? 'Queue for' : 'Public roster · Queue private'} <b>{viewed.name}</b></span>{target && viewed.id !== target.id && <button type="button" className="link-button" onClick={() => setViewTeamId(target.id)}>View picking team</button>}</div>
          <div className="dr-player-scroll"><table className="player-table"><thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Pos</th><th scope="col">NFL</th><th scope="col">Queue</th></tr></thead><tbody>{available.map(player => <tr key={player.id} className={selectedId === player.id ? 'selected' : ''}><td>{player.rank}</td><td><button className="player-name" onClick={() => selectPlayer(player.id)}>{player.name}</button>{takenIds.has(player.id) && <span className="small taken">Drafted</span>}</td><td><PositionBadge position={player.position} /></td><td>{player.nflTeam}</td><td><button type="button" className="queue-button" disabled={!queueWritable || takenIds.has(player.id)} aria-label={`${viewQueue.includes(player.id) ? 'Remove' : 'Queue'} ${player.name} for ${viewed.name}`} onClick={() => { void toggleQueue(player.id); }}>{viewQueue.includes(player.id) ? '✓' : '+'}</button></td></tr>)}</tbody></table>{!available.length && <div className="empty-state"><b>No players found.</b><p>{fitsOnly ? 'Change your filters or clear Fits roster.' : 'Try a different name or position.'}</p></div>}</div>
        </Panel>

        <Panel className="dr-research">{researchContent(false)}</Panel>

        <aside className="dr-sidebar" aria-label="Team roster and private draft queue">
          <div className="dr-team-context"><label htmlFor={selectId}>Roster & queue</label><select id={selectId} aria-label="Viewing team roster and queue" value={viewed.id} onChange={event => setViewTeamId(event.target.value)}>{state.managers.map(manager => <optgroup key={manager.id} label={manager.id === viewerId ? 'My teams' : `${manager.name}’s teams`}>{state.teams.filter(team => team.managerId === manager.id).map(team => <option key={team.id} value={team.id}>{team.name}</option>)}</optgroup>)}</select>{ownTeams.length > 1 && <div className="dr-my-team-switches" role="group" aria-label="Quick switch my teams">{ownTeams.map(team => <button key={team.id} aria-pressed={viewed.id === team.id} onClick={() => setViewTeamId(team.id)}>Team {team.name.match(/\d+$/)?.[0]}</button>)}</div>}</div>
          <Panel title="Queue" accessory={<span className="small">{ownViewedTeam ? `${viewQueue.length} players · Private` : 'Private'}</span>} className="dr-queue"><div className="dr-queue-list" ref={queueListRef}>{!ownViewedTeam ? <div className="empty-state"><b>Private queue</b><p>Only this manager can view or edit their queue.</p></div> : !viewQueue.length ? <div className="empty-state"><b>Who’s next?</b><p>Use + to add players for {viewed.name}.</p></div> : viewQueue.map((id, index) => { const player = playerById(state, id); return player ? <div className="queue-row" data-queue-player-id={id} data-queue-team-id={viewed.id} key={id}><span>{index + 1}</span><div><button className="dr-queue-player" onClick={() => selectPlayer(id)}>{player.name}</button><small>{player.position} · {player.nflTeam}</small></div><button data-queue-direction="up" aria-label={`Move ${player.name} up`} disabled={!queueWritable || index === 0} onClick={event => reorderQueue(index, -1, event.detail === 0)}>↑</button><button data-queue-direction="down" aria-label={`Move ${player.name} down`} disabled={!queueWritable || index === viewQueue.length - 1} onClick={event => reorderQueue(index, 1, event.detail === 0)}>↓</button><button aria-label={`Remove ${player.name} from queue`} disabled={!queueWritable} onClick={() => { void toggleQueue(id); }}>×</button></div> : null; })}</div></Panel>
          <Panel title={complete ? "Draft roster" : "Roster"} accessory={<span className="small">{picks.length}/{SLOTS.length} drafted</span>} className="dr-roster"><div className="dr-roster-list">{SLOTS.map(slot => { const player = playerById(state, assignment[slot]); return <div className="compact-roster-row" key={slot}><span>{slot}</span>{player ? <><b>{player.name}</b><small>{player.position}</small></> : <em>Open</em>}</div>; })}</div></Panel>
        </aside>
      </div>
    </>}

    {researchOpen && <Modal title="Player research" className="mobile-player-sheet dr-player-sheet" onClose={() => setResearchOpen(false)}>{researchContent(true)}</Modal>}
    {confirmation && <Modal title="Confirm your pick" onClose={() => setConfirmation(null)}>
      <div className="modal-body">
        <div className="eyebrow">Pick {pickLabel(confirmation.pickIndex)}</div>
        <h2 className="dialog-player-name">{playerById(state, confirmation.playerId)?.name}</h2>
        <p className="muted">{playerById(state, confirmation.playerId)?.position} · {playerById(state, confirmation.playerId)?.nflTeam}</p>
        <div className="destination-card dr-destination">
          <span>Drafting for</span>
          <b>{teamById(state, confirmation.teamId)?.name}</b>
          {!turnAdvanced && timer}
        </div>
        {viewTeamId !== confirmation.teamId && <p className="hint">You’re viewing {viewed.name}. This pick still goes to {teamById(state, confirmation.teamId)?.name}.</p>}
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

function boardLabel(player: Player) {
  if (player.position === 'DEF') return player.nflTeam + ' DEF';
  return player.name.replace(/^\S+ /, '');
}

function BoardRound({ state, round, pickIndex, onPlayer }: { state: LeagueState; round: number; pickIndex: number; onPlayer: (id: string) => void }) {
  return <><div className="board-round">{round + 1} {round % 2 ? '←' : '→'}</div>
    {state.draft.order.map((teamId, column) => {
      const index = round * 16 + (round % 2 ? 15 - column : column);
      const pick = state.draft.picks[index];
      const player = playerById(state, pick?.playerId ?? undefined);
      const current = index === pickIndex && state.draft.status !== 'complete';
      const label = player?.name ?? (pick ? 'Pass' : current ? 'On clock' : 'Not picked');
      const detail = [pickLabel(index), teamById(state, teamId)?.name, label].join(' · ');
      return <button key={index} title={detail} aria-label={detail}
        className={`board-pick ${current ? 'current' : ''} ${player ? `picked pos-border-${player.position.toLowerCase()}` : ''}`}
        onClick={() => { if (player) onPlayer(player.id); }} disabled={!player}>
        {player ? boardLabel(player) : pick || current ? label : pickLabel(index)}
      </button>;
    })}
  </>;
}

interface LineupDraft { round: number; lineup: Partial<Record<Slot, string>>; revision: number; origin: string; dirty: boolean; conflict: boolean }
function Roster({ state, viewerId, send, writable, pending, notify, teamId, setTeamId }: SharedProps & { teamId: string; setTeamId: (id: string) => void }) {
  const recovery = useContext(RecoveryContext);
  useEffect(() => { setLocalError(''); }, [recovery.confirmed]);
  const team = teamById(state, teamId) ?? state.teams[0];
  const [drafts, setDrafts] = useState<Record<string, LineupDraft>>({});
  const [localError, setLocalError] = useState('');
  useEffect(() => { setDrafts(previous => { const current = previous[team.id], origin = JSON.stringify(team.lineup); if (!current || !current.dirty) return { ...previous, [team.id]: { round: state.round, lineup: clone(team.lineup), revision: state.revision, origin, dirty: false, conflict: false } }; if (current.round !== state.round) return { ...previous, [team.id]: { ...current, conflict: true } }; if (current.origin === origin) return { ...previous, [team.id]: { ...current, revision: state.revision } }; return { ...previous, [team.id]: { ...current, conflict: true } }; }); }, [state.revision, state.round, team.id, team.lineup]);
  const draft = drafts[team.id] ?? { round: state.round, lineup: team.lineup, revision: state.revision, origin: JSON.stringify(team.lineup), dirty: false, conflict: false };
  const published = hasPublishedResult(state, team.id, state.round);
  const lineup = published ? settledLineup(state, team.id, state.round) ?? team.lineup : draft.lineup;
  const editable = !published && isOwn(team, viewerId) && !team.eliminatedRound && state.phase === 'active';
  const validation = canAssignLineup(state, team.id, draft.lineup, Date.now());
  const players = currentRoster(state, team.id), startingIds = new Set(Object.values(lineup));
  const bench = players.filter(player => !startingIds.has(player.id));
  const captured = new Set(state.matchups.filter(matchup => matchup.winnerTeamId === team.id).flatMap(matchup => matchup.capturedPlayerIds));
  const sharedBench = state.rules.benchAllocation === 'manager' ? state.managers.find(manager => manager.id === team.managerId)?.benchPlayerIds ?? [] : [];
  const candidates = [...new Map([...players, ...sharedBench.map(id => playerById(state, id)).filter((player): player is Player => Boolean(player))].map(player => [player.id, player])).values()];
  function changeSlot(slot: Slot, id: string) { setLocalError(''); setDrafts(previous => { const lineup = { ...draft.lineup }; if (id) lineup[slot] = id; else delete lineup[slot]; return { ...previous, [team.id]: { ...draft, lineup, dirty: true } }; }); }
  async function save() { try { await send({ type: 'lineup.set', teamId: team.id, lineup: draft.lineup }, draft.revision); setDrafts(previous => ({ ...previous, [team.id]: { ...draft, dirty: false, conflict: false } })); notify(`Lineup saved for ${team.name}.`); } catch (error) { setLocalError(errorMessage(error)); } }
  function discard() { setDrafts(previous => ({ ...previous, [team.id]: { round: state.round, lineup: clone(team.lineup), revision: state.revision, origin: JSON.stringify(team.lineup), dirty: false, conflict: false } })); setLocalError(''); }
  const alive = nflAlive(state, state.round - 1);
  return <>
    <div className="page-title"><div><div className="eyebrow">Round {state.round} / {ROUNDS[state.round - 1]}</div><h1>Your teams.</h1><p>Pick the lineup. Keep the rest in reserve.</p></div><TeamSelect state={state} value={team.id} viewerId={viewerId} onChange={setTeamId} /></div>
    <div className="team-tabs" role="group" aria-label="Your teams">{state.teams.filter(value => isOwn(value, viewerId)).map(value => <button key={value.id} aria-pressed={team.id === value.id} onClick={() => setTeamId(value.id)}>{value.name}{value.eliminatedRound ? ' · Out' : ''}</button>)}</div>
    {state.phase !== 'active' && <div className="callout">{state.phase === 'archived' ? 'This competition is archived. Historical lineups remain available in matchups.' : 'Starting lineups become editable when the draft is complete.'}</div>}
    {team.eliminatedRound && <div className="callout">This team was eliminated in round {team.eliminatedRound}. Its historical results stay with the team.</div>}
    {!isOwn(team, viewerId) && <div className="callout">You’re viewing another manager’s public roster. Only that manager can change its lineup.</div>}
    {published && state.phase === 'active' && !team.eliminatedRound && <div className="callout" role="status">
      This round’s lineup is locked.{state.round < ROUNDS.length && ' You can set starters once the next round opens.'}
    </div>}
    {published && draft.dirty && <div className="inline-error" role="alert">The result was published before your edits were saved. The lineup below is final.</div>}
    {!published && (localError || draft.conflict) && <div className="inline-error" role="alert">{draft.conflict ? draft.round !== state.round ? 'The round changed. Your previous-round edits are preserved; load the current round lineup before editing.' : 'This lineup changed in another session. Your edits are preserved; review the latest saved lineup before replacing it.' : localError}<Button variant="quiet" onClick={discard}>Load latest lineup</Button></div>}
    <div className="roster-columns">
      <Panel title={team.name} accessory={<span className="status-pill">{published ? 'Lineup locked' : draft.dirty ? 'Unsaved lineup' : 'Saved lineup'}</span>}>
        <div className="lineup-editor">{SLOTS.map(slot => {
          const player = playerById(state, lineup[slot]);
          const locked = player ? gameLocked(state, player) : false;
          return <div className={`lineup-row ${published || locked ? 'locked' : ''}`} key={slot}>
            <div className="lineup-slot">{slot}</div>
            <div className="lineup-choice">
              {published ? <>
                <b>{player?.name ?? 'Empty slot'}</b>
                {player && <span className="small">{player.position} · {player.nflTeam}</span>}
              </> : <>
                <label className="sr-only" htmlFor={`lineup-${slot}`}>{slot} player</label>
                <select id={`lineup-${slot}`} value={player?.id ?? ''} disabled={!editable || locked || pending} onChange={event => changeSlot(slot, event.target.value)}>
                  <option value="">Empty slot</option>
                  {candidates.filter(value => eligibleSlots(value).includes(slot)).map(value =>
                    <option key={value.id} value={value.id} disabled={value.id !== player?.id && (startingIds.has(value.id) || gameLocked(state, value))}>
                      {value.name} · {value.position}{!alive.has(value.nflTeam) ? ' · NFL eliminated' : ''}
                    </option>)}
                </select>
                <span className="small">{locked ? 'Game started · locked' : player ? `${player.position} · ${player.nflTeam}${!alive.has(player.nflTeam) ? ' · Zero points in future rounds' : ' · Not locked'}` : 'An empty starting slot is allowed.'}</span>
              </>}
            </div>
            <strong className="lineup-points">{player ? money(scorePlayer(state, player.id).total) : '—'}</strong>
          </div>;
        })}</div>
        <div className="save-row">
          <div><b>{published ? 'Round lineup' : 'Saved lineup'} · {money(scoreTeam(state, team.id).total)} points</b>
            {!published && <p className="hint">Team assignment and individual game locks are different.</p>}
          </div>
          {!published && <Button variant="primary" onClick={() => { void save(); }} disabled={!writable || !editable || !draft.dirty || draft.conflict || !validation.ok}>{pending ? 'Saving…' : 'Save lineup'}</Button>}
        </div>
        {!published && !validation.ok && draft.dirty && <p className="inline-error">{validation.error}</p>}
      </Panel>
    <aside><Panel title={state.rules.benchAllocation === 'team' ? 'Team bench' : 'Team-assigned reserves'} accessory={<span className="small">{bench.length} players</span>}><div className="bench-list">{bench.length ? bench.map(player => <div className="bench-player" key={player.id}><PositionBadge position={player.position} /><div><b>{player.name}</b><span>{player.nflTeam}{captured.has(player.id) ? ' · Inherited' : ''}{!alive.has(player.nflTeam) ? ' · NFL eliminated' : ''}</span></div></div>) : <div className="empty-state"><p>No reserves on this team yet. Winning a matchup can add an inherited roster.</p></div>}</div></Panel>{sharedBench.length > 0 && <Panel title="Manager shared bench"><div className="bench-list">{sharedBench.map(id => { const player = playerById(state, id); return player ? <div className="bench-player" key={id}><PositionBadge position={player.position} /><div><b>{player.name}</b><span>{player.nflTeam}</span></div></div> : null; })}<p className="hint panel-padding">Assign an eligible shared reserve before the configured assignment lock.</p></div></Panel>}<Panel title="Full roster"><div className="panel-body"><p className="muted">{players.length} players available to this team.</p><details className="full-roster"><summary>View full new roster</summary>{players.map(player => <div className="roster-detail-row" key={player.id}><PositionBadge position={player.position} /><b>{player.name}</b><span>{captured.has(player.id) ? 'Inherited' : 'Original'}</span></div>)}</details></div></Panel></aside></div>
  </>;
}

function TeamSelect({ state, value, viewerId, onChange }: { state: LeagueState; value: string; viewerId: string; onChange: (id: string) => void }) { return <label className="team-select"><span>Viewing team</span><select aria-label="Viewing team" value={value} onChange={event => onChange(event.target.value)}>{state.managers.map(manager => <optgroup label={manager.id === viewerId ? 'My teams' : manager.name} key={manager.id}>{state.teams.filter(team => team.managerId === manager.id).map(team => <option key={team.id} value={team.id}>{team.name}</option>)}</optgroup>)}</select></label>; }

interface Settlement { matchupId: string; revision: number; winnerTeamId: string; tied: boolean }
function Matchups({ state, commissioner, send, writable, pending, notify, onRoster }: SharedProps & { onRoster: (id: string) => void }) {
  const recovery = useContext(RecoveryContext);
  useEffect(() => { setDialogError(''); }, [recovery.confirmed]);
  const [round, setRound] = useState(state.round);
  const [selectedId, setSelectedId] = useState('');
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [reason, setReason] = useState('');
  const [dialogError, setDialogError] = useState('');
  useEffect(() => { setRound(state.round); }, [state.round]);
  const list = state.matchups.filter(matchup => matchup.round === round);
  const matchup = list.find(value => value.id === selectedId) ?? list[0];
  const computation = matchup ? computeMatchup(state, matchup.id) : null;
  const teams = matchup ? matchup.teamIds.map(id => teamById(state, id)!) : [];
  const scores = matchup?.scoreAtSettlement && (matchup.status === 'settled' || matchup.status === 'review') ? matchup.scoreAtSettlement : computation?.scores ?? [0, 0];
  const complete = state.draft.status === 'complete';
  const corrections = state.matchups.filter(value => value.correction?.status === 'pending' || (value.correction?.status === 'applied' && value.correction.requiresLineupReview));
  function openSettlement() { if (!matchup || !computation) return; setDialogError(''); setReason(''); setSettlement({ matchupId: matchup.id, revision: state.revision, winnerTeamId: computation.winnerTeamId ?? '', tied: computation.status === 'tied' }); }
  async function settle() { if (!settlement || !reason.trim() || !settlement.winnerTeamId) return; try { await send({ type: 'matchup.settle', matchupId: settlement.matchupId, ...(settlement.tied ? { winnerTeamId: settlement.winnerTeamId } : {}), reason: reason.trim() }, settlement.revision); setSettlement(null); notify('Replay result settled. Captured players are recorded with the winning roster.'); } catch (error) { setDialogError(errorMessage(error)); } }
  return <>
    <div className="page-title"><div><div className="eyebrow">Your league / Game day</div><h1>Every matchup matters.</h1><p>Follow the score. Understand the result.</p></div><label className="team-select"><span>NFL round</span><select aria-label="NFL round" value={round} onChange={event => { setRound(Number(event.target.value)); setSelectedId(''); }}>{Array.from({ length: state.round }, (_, index) => <option key={index} value={index + 1}>{ROUNDS[index]}</option>)}</select></label></div>
    {corrections.length > 0 && <div className="correction-inbox"><b>Result updates</b>{corrections.map(value => <button key={value.id} onClick={() => { setRound(value.round); setSelectedId(value.id); }}><span>{ROUNDS[value.round - 1]} · {value.teamIds.map(id => teamById(state, id)?.name).join(' vs. ')}</span><strong>{value.correction?.status === 'pending' ? 'Needs decision' : 'Review lineup'} →</strong></button>)}</div>}
    {!complete && <div className="callout">Matchups are waiting for the draft. Complete it before playing a fixture round.</div>}
    {!matchup || !computation ? <Panel><div className="empty-state"><h2>No matchups yet.</h2></div></Panel> : <div className="matchup-layout"><aside className="matchup-list">{list.map(value => { const result = computeMatchup(state, value.id), final = value.status === 'settled' || value.status === 'review' ? value.scoreAtSettlement : null; return <button key={value.id} className={matchup.id === value.id ? 'selected' : ''} onClick={() => setSelectedId(value.id)}><span className="small">{value.status === 'settled' ? 'Settled' : value.status === 'review' ? 'Needs review' : result.status}</span>{value.teamIds.map((id, i) => <span key={id}><b>{teamById(state, id)?.name}</b><strong>{money(final?.[i] ?? result.scores[i])}</strong></span>)}</button>; })}</aside><div>
      <Panel className="matchup-detail"><div className="matchup-header"><span className={`status-pill ${matchup.status === 'review' ? 'warn' : ''}`}>{matchup.status === 'settled' ? 'Result settled' : matchup.status === 'review' ? 'Correction needs review' : computation.status === 'provisional' ? 'Provisional' : computation.status === 'tied' ? 'Tiebreak unresolved' : 'Ready for replay settlement'}</span><p className="small">{ROUNDS[matchup.round - 1]} · {matchup.id}</p></div><div className="matchup-score">{teams.map((team, index) => <div key={team.id} className={team.id === matchup.winnerTeamId ? 'winner' : ''}><h2>{team.name}</h2><b>{money(scores[index])}</b><span>{matchup.winnerTeamId === team.id ? 'Advances' : `${computation.survivingStarters[index]} starters still in NFL playoffs`}</span></div>)}</div>
      <CorrectionResult commissioner={commissioner} state={state} matchup={matchup} send={send} writable={writable} pending={pending} notify={notify} />
      {matchup.status === 'review' && !matchup.correction && <div className="inline-error">A correction needs commissioner review. The published result and captured roster remain unchanged. Corrected facts currently score {money(computation.scores[0])}–{money(computation.scores[1])}; the published score is {money(scores[0])}–{money(scores[1])}.</div>}
      <div className="lineups-caption">{matchup.correction?.status === 'pending' || matchup.correction?.status === 'kept' ? 'Player scoring · corrected facts' : 'Player scoring'}</div><div className="matchup-lineups">{teams.map(team => { const lineup = settledLineup(state, team.id, matchup.round) ?? team.lineups[String(matchup.round)] ?? {}; return <div key={team.id}><h3>{team.name}</h3>{SLOTS.map(slot => { const player = playerById(state, lineup[slot]), score = player ? scorePlayer(state, player.id, matchup.round) : null; return <details key={slot} className="matchup-player"><summary><span className="small">{slot}</span><b>{player?.name ?? 'Empty slot'}</b><strong>{score ? money(score.total) : '—'}</strong></summary>{player && score && <div className="score-breakdown"><div className="player-meta"><PositionBadge position={player.position} />{player.nflTeam}</div>{score.parts.map((part, index) => <div key={`${part.key}-${index}`}><span>{part.label}{part.key !== 'roundingAdjustment' && <small> ({scoreFormula(state, player, part)})</small>}</span><b>{money(part.points)}</b></div>)}{score.issues.map(issue => <p className="field-warning" key={issue}>{issue}</p>)}{!score.parts.length && !score.issues.length && <p className="hint">No scoring contribution for this round.</p>}</div>}</details>; })}</div>; })}</div></Panel>
      {(matchup.status === 'settled' || matchup.status === 'review') && matchup.winnerTeamId ? <PostWinReceipt state={state} matchup={matchup} onRoster={onRoster} /> : !commissioner ? <Panel title="Result"><div className="panel-body">{computation.status === 'provisional' ? 'Waiting for final scores.' : 'Waiting for the commissioner to settle this result.'}</div></Panel> : <Panel title="Replay result"><div className="panel-body"><p className="muted">{computation.status === 'tied' ? 'The selected tiebreaker did not separate these teams. A named commissioner decision is required for this replay.' : computation.status === 'provisional' ? 'Waiting for complete fixture facts. No roster transfer occurs while the outcome is provisional.' : 'Review the result, then explicitly settle this local replay to advance the winner and transfer the losing roster.'}</p>{computation.issues.length > 0 && <details><summary>What is still pending?</summary>{computation.issues.slice(0, 8).map((issue, index) => <p className="hint" key={index}>{issue}</p>)}</details>}<div className="save-row"><p className="hint">Replay settlement is explicit. The correction window is {state.rules.correctionWindowHours ?? 48} hours after NFL round completion and ends at the next round’s kickoff.</p><Button variant="primary" disabled={!writable || !complete || computation.status === 'provisional' || matchup.status === 'review'} onClick={openSettlement}>Settle sample matchup</Button></div></div></Panel>}
    </div></div>}
    {settlement && <Modal title="Settle this replay result" onClose={() => setSettlement(null)}><div className="modal-body"><p className="muted">This records a commissioner action in the local replay. It does not establish a production correction or tie policy.</p>{settlement.tied ? <label className="field-label">Winner for this replay<select value={settlement.winnerTeamId} onChange={event => setSettlement(previous => previous ? { ...previous, winnerTeamId: event.target.value } : null)}><option value="">Select the advancing team</option>{state.matchups.find(value => value.id === settlement.matchupId)?.teamIds.map(id => <option key={id} value={id}>{teamById(state, id)?.name}</option>)}</select></label> : <div className="destination-card"><span>Advancing team</span><b>{teamById(state, settlement.winnerTeamId)?.name}</b></div>}<label className="field-label" htmlFor="settlement-reason">Reason for this replay decision</label><textarea id="settlement-reason" value={reason} maxLength={500} placeholder="Explain the result being accepted." onChange={event => setReason(event.target.value)} />{dialogError && <p className="inline-error" role="alert">{dialogError}</p>}</div><div className="modal-actions"><Button disabled={pending} onClick={() => setSettlement(null)}>Keep reviewing</Button><Button variant="primary" disabled={!writable || !reason.trim() || !settlement.winnerTeamId} onClick={() => { void settle(); }}>{pending ? 'Settling…' : 'Confirm result & transfer'}</Button></div></Modal>}
  </>;
}

function PostWinReceipt({ state, matchup, onRoster }: { state: LeagueState; matchup: Matchup; onRoster: (id: string) => void }) {
  const winner = teamById(state, matchup.winnerTeamId ?? undefined);
  if (!winner) return null;
  const index = matchup.teamIds.indexOf(winner.id), original = matchup.rostersAtSettlement?.[index] ?? [];
  const receiptIds = [...new Set([...original, ...matchup.capturedPlayerIds])];
  const inherited = new Set(matchup.capturedPlayerIds), shared = state.rules.benchAllocation === 'manager';
  const manager = state.managers.find(value => value.id === winner.managerId);
  return <Panel title="Post-win roster receipt"><div className="panel-body"><div className="absorption-summary"><div><b>{matchup.capturedPlayerIds.length}</b><span>players inherited</span></div><p>{winner.name} advanced in {ROUNDS[matchup.round - 1]}. This receipt preserves the players held after that win.</p></div>{shared && <p className="receipt-destination"><b>Inherited players → {manager?.name}’s shared bench.</b> They can be assigned to a team under the league’s assignment rules. The winning team keeps its original roster.</p>}{!matchup.rostersAtSettlement && <p className="field-warning">This older result has no original roster snapshot. The receipt lists its recorded inherited players.</p>}<details className="full-roster receipt-roster"><summary>View full new roster</summary>{receiptIds.map(id => { const player = playerById(state, id); return player ? <div className="roster-detail-row" key={player.id}><PositionBadge position={player.position} /><b>{player.name}</b><span>{inherited.has(player.id) ? shared ? 'Inherited · Manager shared bench' : 'Inherited · Winning team' : 'Original · Winning team'}</span></div> : null; })}</details><Button variant="primary" onClick={() => onRoster(winner.id)}>View current team</Button></div></Panel>;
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
    <summary><span>Local replay controls</span><small>Fixture actions, not live league operations</small></summary>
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
