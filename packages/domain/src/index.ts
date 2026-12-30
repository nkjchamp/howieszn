export { bracketOrderIssue, playoffBracket, type BracketGame } from './bracket.ts';
import { setBracket } from './bracket.ts';
export * from './types.ts';
export * from './scoring.ts';
export * from './bench.ts';
export * from './draftLayout.ts';
export { draftRates, type DraftRates, validSeason as validRegularSeason } from './draftRates.ts';
import { draftLayout, draftTeamIdAt } from './draftLayout.ts';
import { draftPickCount, isBenchRound, maxBenchSpots } from './bench.ts';
export { eligibleSlots, fitRoster, fitDraftRoster } from './roster.ts';
export { draftPool, draftQueueKey, remainingPoolSlots, canFitDraftPlayer, canArrangePool, poolAssignmentDeadline } from './pool.ts';
import { eligibleSlots, fitRoster } from './roster.ts';
import { assignPool, canFitDraftPlayer, draftQueueKey, splitDraftPools, configureDraftQueues } from './pool.ts';
export { createNflLeague, draftPositionLimits } from './nfl.ts';
import { draftPositionLimits, refreshNflField } from './nfl.ts';
import { removeFromQueues, resetDraft, undoLatestPick } from './draftRecovery.ts';
import { validGame, validFact, setGame, setFact, syncNfl } from './feed.ts';
import { clearRehearsalReady, playRehearsal } from './rehearsal.ts';
import { check, fail, leagueName, player, POSITIONS, sameData } from './shared.ts';
export { createFixtureLeague, defaultBracketOrder, fixtureSeats, upgradeLobbyBracket, SLOTS } from './fixtures.ts';
import { DRAFT_CLOCK_SECONDS, DomainError } from './types.ts';
import type { Command, CommandContext, CorrectionMetadata, Draft, DraftClockSeconds, LeagueRules, LeagueState, Manager, Matchup, MatchupComputation, Player, Position, Slot, StatFact, StatKey, Team } from './types.ts';
import { copy, hasPublishedResult, nflAlive, playerGame, roundLineup, scoreTeam, settledLineup, STAT_DEFINITIONS } from './scoring.ts';
import { fixtureGames, fixtureSeats, isManagerCount, newMatchup, SLOTS } from './fixtures.ts';

function team(state:LeagueState,id:string):Team {const found=state.teams.find(t=>t.id===id);if(!found)fail('NOT_FOUND','Team not found',{teamId:id});return found;}
export function getDraftPickIndex(state:LeagueState):number{return state.draft.picks.length;}
export function getCurrentDraftTeam(state:LeagueState):Team|null {const id=draftTeamIdAt(state,getDraftPickIndex(state));return id?team(state,id):null;}
export function currentRoster(state:LeagueState,teamId:string):Player[]{return team(state,teamId).playerIds.map(id=>player(state,id));}
// Preserve pick order for deterministic slot assignment, even after roster transfers.
export function draftedRoster(state: LeagueState, teamId: string): Player[] {
  if (state.rules.draftDestination === 'pool') return (state.draft.assignments?.[teamId] ?? []).map(id => player(state, id));
  return state.draft.picks.flatMap(pick =>
    pick.teamId === teamId && pick.playerId !== null ? [player(state, pick.playerId)] : []
  );
}
function alreadyOwned(state: LeagueState, id: string) {
  return state.draft.picks.some(pick => pick.playerId === id)
    || state.teams.some(t => t.playerIds.includes(id)) || state.managers.some(m => m.benchPlayerIds.includes(id));
}
function assertCommissioner(state:LeagueState,actorId:string){check(state.managers.some(m=>m.id===actorId&&m.commissioner),'FORBIDDEN','Commissioner access required');}
function assertManager(t:Team,actorId:string){check(t.managerId===actorId,'FORBIDDEN','This action belongs to that team’s manager');}
function assertActiveTeam(state:LeagueState,t:Team){check(t.eliminatedRound===null&&state.matchups.some(m=>m.round===state.round&&m.teamIds.includes(t.id)),'TEAM_ELIMINATED','This team is no longer active');check(!state.matchups.some(m=>m.status==='review'&&!(m.correction?.status==='pending'&&m.winnerTeamId)&&(m.teamIds.includes(t.id)||m.winnerTeamId===t.id)),'REVIEW_REQUIRED','An affected result must be reviewed first');}
function assertDraftRunning(state:LeagueState){check(state.phase==='draft'&&state.draft.status==='running','DRAFT_NOT_RUNNING','The draft is not accepting picks');}
function validatedRules(state: LeagueState, rules: LeagueRules, now: number): LeagueRules {
  check(rules&&typeof rules==='object','INVALID_RULE','Rules are required');
  if (rules.draftStyle === undefined && state.rules.draftStyle !== undefined) {
    rules = { ...rules, draftStyle: state.rules.draftStyle };
  }
  check(rules.draftStyle === undefined || rules.draftStyle === 'snake' || rules.draftStyle === 'linear',
    'INVALID_RULE', 'Choose a snake or linear draft.');
  // An older client may omit the schedule. Only an explicit null clears it.
  if (rules.draftAt === undefined && state.rules.draftAt !== undefined) {
    rules = { ...rules, draftAt: state.rules.draftAt };
  }
  // A meeting time can pass or become obsolete when the schedule changes.
  // Keep unrelated saves and a manual start available until actual kickoff.
  if (rules.draftAt != null && rules.draftAt !== state.rules.draftAt) {
    check(Number.isSafeInteger(rules.draftAt) && rules.draftAt > now && rules.draftAt <= Date.UTC(10000, 0, 1) - 1,
      'INVALID_DRAFT_TIME', 'Choose a future date and time for the draft.');
    const cutoff = draftScheduleCutoff(state);
    check(cutoff === null || rules.draftAt < cutoff,
      'INVALID_DRAFT_TIME', 'Schedule the draft before the first NFL kickoff.');
  }
  // Older clients can edit another setting without resetting a saved bench.
  if (rules.benchSpots === undefined && state.rules.benchSpots !== undefined) {
    rules = { ...rules, benchSpots: state.rules.benchSpots };
  }
  const max = maxBenchSpots(state.players);
  check(rules.benchSpots === undefined || (Number.isInteger(rules.benchSpots) && rules.benchSpots >= 0 && rules.benchSpots <= max),
    'INVALID_RULE', `Choose a whole number from 0 to ${max} bench spots per team for this player pool.`);
  check(rules.draftDestination === undefined || rules.draftDestination === 'pool' || rules.draftDestination === 'team',
    'INVALID_RULE', 'Choose how managers draft their players.');
  check(rules.draftDestination !== 'pool' || (rules.benchAllocation === 'team' && rules.assignmentLock === 'round-start'),
    'INVALID_RULE', 'Draft pools split into teams with separate benches before the first kickoff.');
  check(rules.ownership==='team','UNSUPPORTED_MODE','Manager-owned draft/round assignment is not implemented in the first local slice');
  check(['team','manager'].includes(rules.benchAllocation),'INVALID_RULE','Choose a supported reserve allocation');
  check(['round-start','player-kickoff'].includes(rules.assignmentLock),'INVALID_RULE','Choose a supported assignment deadline');
  check(Number.isFinite(rules.correctionWindowHours)&&rules.correctionWindowHours>=24&&rules.correctionWindowHours<=48,'INVALID_RULE','Correction window must be between 24 and 48 hours');
  check(typeof rules.fractionalYardage==='boolean'&&rules.scoring?.base&&rules.scoring.positions,'INVALID_RULE','Scoring configuration is incomplete');
  const known=Object.keys(STAT_DEFINITIONS);
  check(typeof rules.scoring.base === 'object' && !Array.isArray(rules.scoring.base) &&
    Object.keys(rules.scoring.base).length === known.length && typeof rules.scoring.positions === 'object' &&
    !Array.isArray(rules.scoring.positions), 'INVALID_RULE', 'Use the supported base and position scoring maps.');
  const validate=(key:string,r:unknown)=>{check(known.includes(key),'INVALID_RULE','Unknown scoring statistic');const v=r as {enabled?:unknown;value?:unknown;mode?:unknown};check(v&&typeof v.enabled==='boolean'&&typeof v.value==='number'&&Number.isFinite(v.value)&&Math.abs(v.value)<=1000000,'INVALID_RULE','Scoring values must be finite numbers within local limits');check(v.mode===STAT_DEFINITIONS[key as StatKey].rule.mode,'INVALID_RULE','Statistic units cannot be changed');if(v.mode==='yardsPerPoint')check(v.value>0,'INVALID_RULE','Yards per point must be positive');};
  for(const key of known)validate(key,rules.scoring.base[key as StatKey]);
  for(const [pos,overrides] of Object.entries(rules.scoring.positions)){check(POSITIONS.includes(pos as Position),'INVALID_RULE','Scoring uses natural positions, not lineup slots');check(overrides&&typeof overrides==='object'&&!Array.isArray(overrides),'INVALID_RULE','Position overrides must be an object');for(const [key,r] of Object.entries(overrides))validate(key,r);}
  return rules;
}
export function computeMatchup(state:LeagueState,matchupId:string):MatchupComputation {
  const m=state.matchups.find(m=>m.id===matchupId);if(!m)fail('NOT_FOUND','Matchup not found');
  const scores=m.teamIds.map(id=>scoreTeam(state,id,m.round)),games=state.games.filter(g=>g.round===m.round),alive=nflAlive(state,m.round);
  const counts = m.teamIds.map(id => {
    const lineup = settledLineup(state, id, m.round) ?? roundLineup(team(state, id), m.round);
    return Object.values(lineup).filter(pid => alive.has(player(state, pid).nflTeam)).length;
  }) as [number, number];
  const scheduleComplete = state.liveWeek ? games.length === 16 : games.length === [0, 6, 4, 2, 1][m.round];
  const awaitingBox = !state.fixture && games.some(g => g.status === 'final' && !g.boxScoreComplete);
  const provisional = (state.liveWeek && state.phase !== 'active') || awaitingBox || !scheduleComplete || games.some(g => g.status !== 'final') || scores.some(s => s.provisional);
  const totals = scores.map(s => s.total) as [number, number];
  let winner:string|null=null;if(!provisional){if(totals[0]!==totals[1])winner=m.teamIds[totals[0]>totals[1]?0:1];else if(!state.liveWeek&&counts[0]!==counts[1])winner=m.teamIds[counts[0]>counts[1]?0:1];}
  const issues = new Set(scores.flatMap(score => score.issues));
  if (!scheduleComplete) issues.add('NFL round schedule is incomplete');
  if (awaitingBox) issues.add('Awaiting the complete NFL box score');
  return { matchupId, scores: totals, survivingStarters: counts, winnerTeamId: winner,
    status: provisional ? 'provisional' : winner ? 'ready' : 'tied', issues: [...issues] };
}
function correctionWindow(state:LeagueState,m:Matchup,now:number):{windowClosesAt:number|null;nextRoundStarted:boolean;allowed:boolean;reason:string}{
  const games=state.games.filter(g=>g.round===m.round),expected=[0,6,4,2,1][m.round];
  const complete=games.length===expected&&games.every(g=>g.status==='final'&&typeof g.completedAt==='number'&&Number.isFinite(g.completedAt));
  const completedAt=complete?Math.max(...games.map(g=>g.completedAt!)):null;
  const hours=state.rules.correctionWindowHours,windowClosesAt=completedAt!==null&&Number.isFinite(hours)?completedAt+hours*3600000:null;
  const following=state.games.filter(g=>g.round===m.round+1),declared=state.roundFirstKickoffAt?.[String(m.round+1)];
  const scheduleKnown=m.round===4||following.length>0||typeof declared==='number';
  const nextRoundStarted=m.round<4&&(state.round>m.round+1||following.some(g=>g.status!=='scheduled'||g.startsAt<=now)||(typeof declared==='number'&&declared<=now));
  if(windowClosesAt===null)return {windowClosesAt,nextRoundStarted,allowed:false,reason:'Round completion timestamp is unknown; automatic correction eligibility cannot be proven'};
  if(completedAt!>now)return {windowClosesAt,nextRoundStarted,allowed:false,reason:'Round completion is in the future; source timing needs review'};
  if(nextRoundStarted)return {windowClosesAt,nextRoundStarted,allowed:false,reason:'The next NFL round has started; published outcome is retained for commissioner review'};
  if(now>=windowClosesAt)return {windowClosesAt,nextRoundStarted,allowed:false,reason:'The configured correction window has expired; published outcome is retained for commissioner review'};
  if(!scheduleKnown)return {windowClosesAt,nextRoundStarted,allowed:false,reason:'Next-round kickoff is unknown; automatic correction eligibility cannot be proven'};
  return {windowClosesAt,nextRoundStarted,allowed:true,reason:'Source correction applied within the configured window and before the next NFL kickoff'};
}
function captureWinner(state:LeagueState,m:Matchup,winnerId:string,result:MatchupComputation,reason:string,now:number,manual:boolean){
  m.rostersAtSettlement=m.teamIds.map(id=>[...team(state,id).playerIds]) as [string[],string[]];
  m.lineupsAtSettlement=m.teamIds.map(id=>copy(roundLineup(team(state,id),m.round))) as [Partial<Record<Slot,string>>,Partial<Record<Slot,string>>];
  const winner=team(state,winnerId),loser=team(state,m.teamIds.find(id=>id!==winnerId)!);
  const captured=state.rules.benchAllocation==='team'?[...loser.playerIds]:Object.values(roundLineup(loser,m.round));
  if(state.rules.benchAllocation==='team')winner.playerIds=[...new Set([...winner.playerIds,...captured])];
  else {
    const winningManager=state.managers.find(x=>x.id===winner.managerId)!,losingManager=state.managers.find(x=>x.id===loser.managerId)!;
    losingManager.benchPlayerIds=[...new Set([...losingManager.benchPlayerIds,...loser.playerIds.filter(id=>!captured.includes(id))])];
    winningManager.benchPlayerIds=[...new Set([...winningManager.benchPlayerIds,...captured])];
  }
  loser.playerIds=[];loser.eliminatedRound=m.round;m.status='settled';m.winnerTeamId=winnerId;m.capturedPlayerIds=[...captured];m.settlementReason=reason;m.settledAt=now;m.scoreAtSettlement=result.scores;m.manualResolution=manual;
}
function reverseAndCapture(state:LeagueState,m:Matchup,result:MatchupComputation,now:number){
  const oldWinner=m.winnerTeamId!,newWinner=result.winnerTeamId!,snapshots=copy(m.rostersAtSettlement!),lineups=copy(m.lineupsAtSettlement!),assets=new Set(snapshots.flat());
  // A next-round assignment may draw a shared reserve from an unrelated matchup.
  // Return those assets before replacing participant rosters with their frozen snapshots.
  for(const id of m.teamIds){const participant=team(state,id),manager=state.managers.find(x=>x.id===participant.managerId)!;const unrelated=participant.playerIds.filter(pid=>!assets.has(pid));manager.benchPlayerIds=[...new Set([...manager.benchPlayerIds,...unrelated])];participant.playerIds=participant.playerIds.filter(pid=>assets.has(pid));}
  // Remove the transaction's assets from their current locations, including pre-kickoff shared-bench assignments.
  for(const t of state.teams){t.playerIds=t.playerIds.filter(id=>!assets.has(id));for(const [round,lineup] of Object.entries(t.lineups))if(Number(round)>m.round)t.lineups[round]=Object.fromEntries(Object.entries(lineup).filter(([,id])=>!assets.has(id)));if(state.round>m.round)t.lineup=Object.fromEntries(Object.entries(t.lineup).filter(([,id])=>!assets.has(id)));}
  for(const manager of state.managers)manager.benchPlayerIds=manager.benchPlayerIds.filter(id=>!assets.has(id));
  m.teamIds.forEach((id,i)=>{const t=team(state,id);t.playerIds=snapshots[i];t.lineups[String(m.round)]=lineups[i];t.eliminatedRound=null;if(state.round===m.round)t.lineup=copy(lineups[i]);});
  captureWinner(state,m,newWinner,result,'Automatic correction of the published result before next-round kickoff',now,false);
  if(state.round>m.round){
    const winner=team(state,newWinner);winner.lineup=copy(roundLineup(winner,m.round));winner.lineups[String(state.round)]=copy(winner.lineup);
    for(const next of state.matchups.filter(x=>x.round===m.round+1&&x.teamIds.includes(oldWinner))){next.teamIds=next.teamIds.map(id=>id===oldWinner?newWinner:id) as [string,string];next.status='provisional';next.winnerTeamId=null;next.scoreAtSettlement=null;next.capturedPlayerIds=[];next.settlementReason=null;next.settledAt=null;next.manualResolution=false;next.correction=null;}
  }
}
function refreshMatchups(state:LeagueState,now=0){
  for(const m of state.matchups.slice().sort((a,b)=>a.round-b.round)){
    const c=computeMatchup(state,m.id);
    if (state.liveWeek) {
      // Publish the latest complete Week 16 box scores automatically. There
      // is no advancement or roster transfer to undo on a later correction.
      if (c.status !== 'provisional') {
        m.status = 'settled';
        m.winnerTeamId = c.winnerTeamId;
        m.scoreAtSettlement = c.scores;
        m.settledAt ??= now;
        m.settlementReason = 'Week 16 final scores';
      }
      continue;
    }
    if(!m.winnerTeamId||!m.scoreAtSettlement){m.status=c.status;continue;}
    const changed=m.scoreAtSettlement.some((s,i)=>s!==c.scores[i])||c.status==='provisional'||(!m.manualResolution&&c.winnerTeamId!==m.winnerTeamId);
    if(!changed){if(m.status==='review')m.status='settled';if(m.correction?.status==='pending')m.correction=null;continue;}
    if(m.correction?.status==='kept'&&m.correction.proposedWinnerTeamId===c.winnerTeamId&&m.correction.proposedScores.every((s,i)=>s===c.scores[i]))continue;
    const window=correctionWindow(state,m,now),previousWinnerTeamId=m.winnerTeamId,previousScores=[...m.scoreAtSettlement] as [number,number];
    let reason=window.reason;
    const hasSnapshots=Boolean(m.rostersAtSettlement&&m.lineupsAtSettlement);
    const canReconcile=window.allowed&&c.status==='ready'&&Boolean(c.winnerTeamId)&&(c.winnerTeamId===m.winnerTeamId||hasSnapshots);
    if(window.allowed&&c.status==='tied')reason='Correction leaves a tied matchup; the commissioner must resolve the remaining tie';
    else if(window.allowed&&c.status==='provisional')reason='Corrected scoring facts are incomplete; published outcome is retained for review';
    else if(window.allowed&&!hasSnapshots&&c.winnerTeamId!==m.winnerTeamId)reason='Legacy settlement lacks immutable transfer snapshots; automatic reversal cannot be proven safe';
    const metadata:CorrectionMetadata={status:canReconcile?'applied':'pending',reason,detectedAt:now,previousWinnerTeamId,previousScores,proposedWinnerTeamId:c.winnerTeamId,proposedScores:c.scores,windowClosesAt:window.windowClosesAt,nextRoundStarted:window.nextRoundStarted,requiresLineupReview:canReconcile&&c.winnerTeamId!==m.winnerTeamId&&state.round>m.round};
    if(canReconcile){if(c.winnerTeamId!==m.winnerTeamId)reverseAndCapture(state,m,c,now);else {m.scoreAtSettlement=c.scores;m.status='settled';}m.correction=metadata;}
    else {m.correction=metadata;m.status='review';}
  }
}
function locked(state:LeagueState,p:Player,now:number):boolean {const game=playerGame(state,p);return Boolean(game&&(game.startsAt<=now||game.status!=='scheduled'));}
export function canAssignLineup(state:LeagueState,teamId:string,lineup:Partial<Record<Slot,string>>,now:number):{ok:boolean;error?:string;code?:string} {
  try{
    const t=team(state,teamId);assertActiveTeam(state,t);
    check(!hasPublishedResult(state, teamId, state.round), 'LINEUP_SETTLED', 'This lineup is locked because the matchup result has been published.');
    // Every simulated game starts together. Even replacing a player on a bye
    // could change a surviving-starters tiebreaker after scores are visible.
    check(!state.rehearsal || !state.games.some(g => g.round === state.round),
      'PLAYER_LOCKED', 'Rehearsal lineups lock when the commissioner starts the round.');
    check(lineup&&typeof lineup==='object'&&!Array.isArray(lineup),'INVALID_LINEUP','Lineup must be a slot-to-player map');
    const ids=Object.values(lineup);check(ids.every(id=>typeof id==='string')&&new Set(ids).size===ids.length,'DUPLICATE_PLAYER','A player can start only once per round');
    for(const [slot,id] of Object.entries(lineup)){check((SLOTS as readonly string[]).includes(slot),'INVALID_SLOT','Unknown lineup slot');const p=player(state,id);check(eligibleSlots(p).includes(slot as Slot),'INELIGIBLE_POSITION','Player is not eligible for this slot');const manager=state.managers.find(m=>m.id===t.managerId)!;check(t.playerIds.includes(id)||(state.rules.benchAllocation==='manager'&&manager.benchPlayerIds.includes(id)),'FOREIGN_PLAYER','Player does not belong to this team or its manager’s shared bench');}
    for(const slot of SLOTS){const old=t.lineup[slot],next=lineup[slot];if(old===next)continue;if(old)check(!locked(state,player(state,old),now),'PLAYER_LOCKED','A player whose NFL game started cannot be moved');if(next)check(!locked(state,player(state,next),now),'PLAYER_LOCKED','A player whose NFL game started cannot enter the lineup');}
    const newShared=ids.filter(id=>!t.playerIds.includes(id));if(newShared.length&&state.rules.assignmentLock==='round-start')check(!state.games.some(g=>g.round===state.round&&(g.startsAt<=now||g.status!=='scheduled')),'ASSIGNMENT_LOCKED','Shared-reserve team assignment closed at the round’s first kickoff');
    return {ok:true};
  }catch(error){if(error instanceof DomainError)return {ok:false,error:error.message,code:error.code};throw error;}
}

export function draftClockLabel(seconds: DraftClockSeconds, compact = false): string {
  if (seconds === 0) return 'Off';
  if (seconds === 3600) return '1 hour';
  return compact ? `${seconds}s` : `${seconds} seconds`;
}

export function draftClockCountdown(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const prefix = hours ? `${hours}:${String(minutes).padStart(2, '0')}` : String(minutes);
  return `${prefix}:${String(seconds % 60).padStart(2, '0')}`;
}

function configureClock(draft: Draft, seconds: DraftClockSeconds): boolean {
  check(draft.status === 'lobby' || draft.status === 'paused', 'CLOCK_LOCKED', 'Change the clock in the lobby or while the draft is paused.');
  check(DRAFT_CLOCK_SECONDS.includes(seconds), 'INVALID_CLOCK', 'Choose a listed pick time or turn the clock off.');
  // Reapplying the same setting must not refill a paused turn.
  if ((draft.clock?.seconds ?? 0) === seconds) return false;
  if (seconds === 0) delete draft.clock;
  else draft.clock = { seconds, deadlineAt: null, remainingMs: draft.status === 'paused' ? seconds * 1000 : null };
  return true;
}

// Team order is also the source of each manager's seat and team rotation.
// Validate the entire permutation even for a one-seat-per-manager draft.
export function draftOrderIssue(order: readonly string[], teams: readonly Team[], managers: readonly Manager[]): string | null {
  if (!Array.isArray(order) || order.length !== 16) return 'Fill all 16 draft seats.';
  if (!Array.isArray(teams) || teams.length !== 16) return 'The draft needs 16 teams.';
  if (!Array.isArray(managers) || !isManagerCount(managers.length)) return 'Choose 2, 4, 8 or 16 managers.';
  const counts = new Map<string, number>();
  for (const manager of managers) {
    if (typeof manager?.id !== 'string' || !manager.id.trim() || counts.has(manager.id)) {
      return 'Each manager needs a unique ID.';
    }
    counts.set(manager.id, 0);
  }
  const ids = new Set<string>();
  for (const team of teams) {
    if (typeof team?.id !== 'string' || !team.id.trim() || ids.has(team.id)) return 'Each team needs a unique ID.';
    ids.add(team.id);
    const count = counts.get(team.managerId);
    if (count === undefined) return 'Assign every team to a manager in this league.';
    counts.set(team.managerId, count + 1);
  }
  const quota = 16 / managers.length;
  if ([...counts.values()].some(count => count !== quota)) {
    return `Each manager needs exactly ${quota} ${quota === 1 ? 'seat' : 'seats'}.`;
  }
  const assigned = new Map<string, number>();
  for (let i = 0; i < order.length; i++) {
    const id = order[i];
    if (!Object.hasOwn(order, i) || typeof id !== 'string' || !id.trim()) return `Assign a team to seat ${i + 1}.`;
    if (!ids.has(id)) return `Choose a team in this league for seat ${i + 1}.`;
    const first = assigned.get(id);
    if (first !== undefined) return `Seats ${first} and ${i + 1} have the same team. Assign each team once.`;
    assigned.set(id, i + 1);
  }
  return null;
}

function assertDraftOrder(state: LeagueState, order: string[]) {
  const issue = draftOrderIssue(order, state.teams, state.managers);
  if (issue) fail('INVALID_DRAFT_ORDER', issue);
}

function configureLeague(state: LeagueState, command: Extract<Command, { type: 'league.configure' }>, now: number): boolean {
  check(state.phase === 'setup' && state.round === 1 && state.draft.status === 'lobby' && state.draft.picks.length === 0,
    'RULES_LOCKED', 'Save league setup before the draft begins.');
  const name = leagueName(command.name);
  check(isManagerCount(command.managerCount), 'INVALID_MANAGER_COUNT', 'Choose 2, 4, 8 or 16 managers.');
  const rules = validatedRules(state, command.rules, now);

  const countChanged = command.managerCount !== state.managers.length;
  const explicitOrder = Object.hasOwn(command, 'draftOrder');
  if (countChanged) {
    // Only replace pristine seats. The store separately checks invitations and active sessions.
    const { managers, teams, matchups, draft } = state;
    const { clock: _clock, resetRevision, ...lobby } = draft;
    check(state.fixture && isManagerCount(managers.length), 'MANAGER_COUNT_LOCKED', 'Manager count is locked.');
    const original = fixtureSeats(managers.length);
    // Older clients do not send an order. A resize must never silently erase
    // a customized order unless the commissioner supplies a replacement.
    if (explicitOrder) {
      assertDraftOrder(state, draft.order);
      original.draft.order = draft.order;
    }
    check(sameData({ managers, teams, matchups, draft: lobby }, original),
      'MANAGER_COUNT_LOCKED', 'Manager count can only change with unmodified seats and empty queues.');
    Object.assign(state, fixtureSeats(command.managerCount));
    if (resetRevision) state.draft.resetRevision = resetRevision;
  }
  const order = explicitOrder ? command.draftOrder ?? [] : state.draft.order;
  assertDraftOrder(state, order);
  const orderChanged = !sameData(state.draft.order, order);
  if (orderChanged) state.draft.order = [...order];
  const clockChanged = configureClock(state.draft, command.seconds);
  if (!countChanged && !orderChanged && !clockChanged && name === state.name && sameData(state.rules, rules)) return false;
  state.name = name;
  configureDraftQueues(state, rules);
  state.rules = copy(rules);
  return true;
}

function startPickClock(draft: Draft, now: number) {
  const clock = draft.clock;
  if (!clock) return;
  clock.deadlineAt = now + (clock.remainingMs ?? clock.seconds * 1000);
  clock.remainingMs = null;
}

function firstKickoff(state: LeagueState): number {
  // A live or final score closes the draft even if its listed start is wrong.
  if (state.games.some(game => game.status !== 'scheduled')) return 0;
  return Math.min(state.roundFirstKickoffAt?.['1'] ?? Infinity, ...state.games.map(game => game.startsAt));
}

/** Sample kickoff dates do not constrain scheduling a demo. */
export function draftScheduleCutoff(state: LeagueState): number | null {
  if (state.fixture || !state.nfl) return null;
  const kickoff = firstKickoff(state);
  return Number.isFinite(kickoff) ? kickoff : null;
}

/** Applies to started NFL drafts, including pauses and leagues without a pick clock. */
export function draftCutoff(state: LeagueState): number | null {
  if (state.phase !== 'draft' || (state.draft.status !== 'running' && state.draft.status !== 'paused')) return null;
  return draftScheduleCutoff(state);
}

// Once a turn expires its queue must stay fixed until the server resolves the pick.
function timeLeftForAction(draft: Draft, now: number): number | null {
  if (!draft.clock || draft.status !== 'running') return null;
  const deadline = draft.clock.deadlineAt;
  check(deadline !== null && now < deadline, 'PICK_EXPIRED', 'Time is up. Wait for the automatic pick to finish.');
  return deadline - now;
}

function draftPick(state:LeagueState,teamId:string,playerId:string|null,source:'manager'|'autopick'|'fixture',now:number){
  const target=getCurrentDraftTeam(state);check(target&&target.id===teamId,'TURN_CHANGED','The displayed team is no longer on the clock');
  check(playerId || (state.fixture && source !== 'manager'), 'INVALID_PICK', 'Choose an available player.');
  if (playerId) {
    const p = player(state, playerId);
    check(!alreadyOwned(state, p.id), 'PLAYER_UNAVAILABLE', 'That player was already drafted');
    const pooled = state.rules.draftDestination === 'pool';
    if (isBenchRound(state)) {
      // Never refit the starters on a reserve pick. Pool picks are owned
      // through their draft seats until the final split.
      if (!pooled) {
        const owner = state.managers.find(m => m.id === target.managerId)!;
        const bench = state.rules.benchAllocation === 'manager' ? owner.benchPlayerIds : target.playerIds;
        bench.push(p.id);
      }
    } else {
      const lineup = pooled ? null : fitRoster([...currentRoster(state, teamId), p]);
      check(pooled ? canFitDraftPlayer(state, teamId, p) : lineup, 'ROSTER_FULL',
        pooled ? 'Choose a position that fits your remaining teams.' : 'Choose a player who fits an open starting slot.');
      check(!draftPositionLimits(state, teamId).has(p.position), 'POSITION_RESERVED',
        'The remaining players at this position are needed to fill starting lineups. Choose another position.');
      if (lineup) {
        target.playerIds.push(p.id);
        target.lineup = lineup;
        target.lineups['1'] = copy(lineup);
      }
    }
    removeFromQueues(state.draft, playerId);
  }
  const index = state.draft.picks.length;
  const round = Math.floor(index / draftLayout(state).width) + 1;
  state.draft.picks.push({ index, round, teamId, playerId, source });
  if (state.draft.picks.length === draftPickCount(state)) {
    state.draft.completedClockSeconds = state.draft.clock?.seconds ?? 0;
    delete state.draft.clock;
    delete state.draft.queueRemovals;
    state.draft.status = 'complete';
    if (state.rules.draftDestination === 'pool') splitDraftPools(state);
    state.phase = 'active';
    refreshMatchups(state, now);
  } else {
    startPickClock(state.draft, now);
  }
}
function autopick(state:LeagueState,source:'autopick'|'fixture',now:number){
  const t=getCurrentDraftTeam(state);check(t,'DRAFT_COMPLETE','All picks are complete');
  const limits = draftPositionLimits(state, t.id);
  const available = (p: Player) => !limits.has(p.position) && !alreadyOwned(state, p.id) && canFitDraftPlayer(state, t.id, p);
  const queued=(state.draft.queues[draftQueueKey(state, t.id)]||[]).map(id=>player(state,id)).find(available),p=queued||state.players.slice().sort((a,b)=>a.rank-b.rank).find(available);
  draftPick(state,t.id,p?.id||null,source,now);
}
function applyLineup(state:LeagueState,t:Team,lineup:Partial<Record<Slot,string>>,now:number){
  const validation=canAssignLineup(state,t.id,lineup,now);check(validation.ok,validation.code||'INVALID_LINEUP',validation.error||'Invalid lineup');
  const manager=state.managers.find(m=>m.id===t.managerId)!,ids=Object.values(lineup);
  if(state.rules.benchAllocation==='manager'){
    const left=t.playerIds.filter(id=>!ids.includes(id));manager.benchPlayerIds=[...new Set([...manager.benchPlayerIds.filter(id=>!ids.includes(id)),...left])];t.playerIds=[...ids];
  }
  t.lineup=copy(lineup);t.lineups[String(state.round)]=copy(lineup);
}
function settle(state:LeagueState,m:Matchup,command:Extract<Command,{type:'matchup.settle'}>,now:number):boolean {
  if(m.status==='settled'){check(!command.winnerTeamId||command.winnerTeamId===m.winnerTeamId,'ALREADY_SETTLED','A settled result cannot be silently changed');return false;}
  check(m.round===state.round,'ROUND_CLOSED','Only the active round can be settled');check(m.status!=='review','REVIEW_REQUIRED','Correction review requires a defined resolution policy before another transfer');
  const result=computeMatchup(state,m.id);check(result.status!=='provisional','RESULT_PROVISIONAL','Await finalized games and complete eligible scoring facts');
  check(typeof command.reason==='string'&&command.reason.trim().length>0,'REASON_REQUIRED','Record the commissioner’s settlement reason');
  const winnerId=command.winnerTeamId||result.winnerTeamId;
  check(winnerId&&m.teamIds.includes(winnerId),'NEEDS_RESOLUTION','Choose a winner and record the tiebreaker used');
  check(!result.winnerTeamId||winnerId===result.winnerTeamId,'SETTLEMENT_CONFLICT','The selected winner must match the result');
  captureWinner(state,m,winnerId,result,command.reason.trim(),now,result.status==='tied');return true;
}
function playFixtureRound(state:LeagueState,now:number):boolean {
  const games=state.games.filter(g=>g.round===state.round);if(games.every(g=>g.status==='final'))return false;
  for(const game of games){game.status='final';game.winner=game.nflTeams[0];game.startsAt=Math.min(game.startsAt,now-1);game.completedAt=now;game.sourceRevision++;
    for(const p of state.players.filter(p=>game.nflTeams.includes(p.nflTeam))){const n=p.rank,stats:StatFact['stats']=p.position==='QB'?{passingYards:180+n*7%150,passingTouchdowns:1+n%3,interceptions:n%2,rushingYards:20+n%20}:p.position==='RB'?{rushingYards:60+n*11%75,rushingTouchdowns:n%2,receptions:3,receivingYards:30}:p.position==='WR'||p.position==='TE'?{receptions:3+n%5,receivingYards:40+n*7%80,receivingTouchdowns:n%2}:p.position==='K'?{extraPoints:2,fieldGoals:1+n%3}:{sacks:2+n%3,defensiveInterceptions:n%2,defensiveTouchdowns:n%3===0?1:0};const old=state.stats.find(f=>f.gameId===game.id&&f.playerId===p.id);setFact(state,{gameId:game.id,playerId:p.id,sourceRevision:(old?.sourceRevision||0)+1,stats,winBonusEligible:true});}
  }state.roundFirstKickoffAt={...state.roundFirstKickoffAt,[String(state.round)]:Math.min(...games.map(g=>g.startsAt))};refreshMatchups(state,now);return true;
}
function ensureFixtureRoundSchedule(state:LeagueState,now:number){
  const existing=state.games.filter(g=>g.round===state.round),alive=nflAlive(state,state.round-1),covered=new Set<string>();
  for(const game of existing)for(const nflTeam of game.nflTeams){check(alive.has(nflTeam),'SCHEDULE_CONFLICT','Existing next-round schedule contains an NFL team not known to have advanced');check(!covered.has(nflTeam),'SCHEDULE_CONFLICT','Existing next-round schedule contains duplicate NFL teams');covered.add(nflTeam);}
  const remaining=[...alive].filter(t=>!covered.has(t));check(remaining.length%2===0,'SCHEDULE_CONFLICT','The remaining fixture schedule cannot form complete games');
  const kickoff=state.roundFirstKickoffAt?.[String(state.round)],baseTime=typeof kickoff==='number'&&Number.isFinite(kickoff)?kickoff-3600000:now;
  const ids=new Set(state.games.map(g=>g.id));let number=1;
  for(const game of fixtureGames(state.round,remaining,baseTime)){while(ids.has(`fixture-r${state.round}-g${number}`))number++;game.id=`fixture-r${state.round}-g${number++}`;ids.add(game.id);state.games.push(game);}
}
export function getPublicView(state:LeagueState,actorId:string):LeagueState {
  const result = copy(state);
  delete result.draft.queueRemovals;
  result.draft.queues = Object.fromEntries(Object.entries(result.draft.queues).filter(([id]) => team(result, id).managerId === actorId));
  return result;
}
export function applyCommand(state:LeagueState,command:Command,context:CommandContext):LeagueState {
  check(command&&typeof command.type==='string','INVALID_COMMAND','Command type is required');check(Number.isFinite(context.now),'INVALID_CONTEXT','An authoritative command time is required');check(state.managers.some(m=>m.id===context.actorId),'FORBIDDEN','Unknown league member');
  if (!state.fixture && (command.type.startsWith('fixture.') || command.type.startsWith('feed.'))) {
    fail('FIXTURE_ONLY', 'NFL leagues use the NFL schedule and scoring feed.');
  }
  if (state.liveWeek && (command.type.startsWith('matchup.') || command.type === 'round.advance')) {
    fail('EXHIBITION_ONLY', 'Week 16 results update automatically. There is no next round.');
  }
  if (command.type.startsWith('rehearsal.')) {
    if (command.type !== 'rehearsal.ready') assertCommissioner(state, context.actorId);
    const fastForward = state.liveWeek && command.type === 'rehearsal.draft';
    check((state.rehearsal === true || fastForward) && !state.fixture && state.nfl, 'REHEARSAL_ONLY',
      'Simulated play is only available in a multiplayer rehearsal.');
  }
  // The authoritative write can beat the timer callback. Freeze the queues
  // and all draft controls at the same instant as the scheduled close.
  const cutoff = draftCutoff(state);
  if ((command.type.startsWith('draft.') || command.type === 'rehearsal.draft')
      && command.type !== 'draft.close' && cutoff !== null && context.now >= cutoff) {
    fail('DRAFT_CLOSED', 'Kickoff has passed. Remaining picks are being completed automatically.');
  }
  const next=copy(state);let changed=true,summary=command.type as string;
  switch(command.type){
    case 'bracket.set':
    case 'nfl.refresh':
      assertCommissioner(next, context.actorId);
      check(next.phase === 'setup' && next.round === 1 && next.draft.status === 'lobby' && !next.draft.picks.length,
        'RULES_LOCKED', 'Reset the draft before changing the matchups or NFL field.');
      check(next.fixture || next.rehearsal || context.now < firstKickoff(next),
        'DRAFT_CLOSED', 'The playoff field and matchups locked at kickoff.');
      if (command.type === 'bracket.set') {
        changed = setBracket(next, command.teamIds);
        const label = next.liveWeek ? 'Week 16' : 'Wild Card';
        summary = next.customBracket ? `Commissioner set the ${label} matchups.` : `Balanced ${label} matchups restored.`;
      } else {
        check(!next.fixture && next.nfl, 'NOT_NFL', 'Choose an NFL league or rehearsal to refresh the playoff field.');
        check(command.field, 'INVALID_FIELD', 'A fresh NFL field is required.');
        changed = refreshNflField(next, command.field, true);
        summary = 'Commissioner refreshed the NFL playoff field and draft pool.';
      }
      break;
    case 'draft.reset':
      assertCommissioner(next, context.actorId);
      check(next.fixture || next.rehearsal || (next.round === 1 && next.phase !== 'archived' && context.now < firstKickoff(next)),
        'DRAFT_CLOSED', 'The draft cannot be reset after the first NFL kickoff.');
      resetDraft(next, context.now);
      summary = 'Commissioner reset the draft. Picks and private queues were cleared.';
      break;
    case 'league.configure':
      assertCommissioner(next, context.actorId);
      changed = configureLeague(next, command, context.now);
      summary = `League setup saved for ${command.managerCount} managers`;
      break;
    case 'league.rename':assertCommissioner(next,context.actorId);check(next.phase==='setup','RULES_LOCKED','Rename this league before drafting');next.name=leagueName(command.name);summary='League renamed';break;
    case 'rules.update': {
      assertCommissioner(next, context.actorId);
      check(next.draft.picks.length === 0 && next.draft.status === 'lobby', 'RULES_LOCKED', 'Edit rules before drafting.');
      const rules = validatedRules(next, command.rules, context.now);
      configureDraftQueues(next, rules);
      next.rules = copy(rules);
      summary = 'Scoring and reserve rules updated before drafting';
      break;
    }
    case 'draft.clock':
      assertCommissioner(next, context.actorId);
      changed = configureClock(next.draft, command.seconds);
      summary = command.seconds ? `Draft clock set to ${draftClockLabel(command.seconds)} per pick` : 'Draft clock turned off';
      break;
    case 'draft.start':
      assertCommissioner(next, context.actorId);
      check(next.draft.status === 'lobby' && next.phase === 'setup', 'DRAFT_ALREADY_STARTED', 'Draft has already started');
      if (!next.fixture) {
        if (next.liveWeek) {
          const clubs = new Set(next.games.flatMap(game => game.nflTeams));
          check(clubs.size === 32 && next.nfl?.teams.every(team => clubs.has(team.code)),
            'SCHEDULE_PENDING', 'Wait for the complete Week 16 schedule before drafting.');
        }
        check(context.now < firstKickoff(next),
          'DRAFT_CLOSED', 'The draft must begin before the first NFL kickoff.');
        check(!next.draftField, 'STALE_FIELD', 'Refresh the NFL playoff field before starting another draft.');
      }
      if (command.requireReady) {
        check(next.managers.every(manager => context.draftReady?.has(manager.id)),
          'DRAFT_NOT_READY', 'A manager is no longer ready. Check the lobby before starting.');
      }
      validatedRules(next, next.rules, context.now);
      assertDraftOrder(next, next.draft.order);
      next.draft.roundSize = draftLayout(next).width;
      next.draft.status = 'running';
      next.phase = 'draft';
      startPickClock(next.draft, context.now);
      summary = (next.rules.draftStyle === 'linear' ? 'Linear' : 'Snake') + ' draft started';
      break;
    case 'draft.pick': {
      assertDraftRunning(next);
      const t = team(next, command.teamId);
      assertManager(t, context.actorId);
      timeLeftForAction(next.draft, context.now);
      check(command.expectedPickIndex === getDraftPickIndex(next), 'TURN_CHANGED', 'The draft advanced while this pick was being reviewed');
      draftPick(next, t.id, command.playerId, 'manager', context.now);
      const destination = next.rules.draftDestination === 'pool' ? next.managers.find(m => m.id === t.managerId)!.name + '’s pool' : t.name;
      summary = `Pick ${next.draft.picks.length} confirmed for ${destination}`;
      break;
    }
    case 'draft.queue': {
      const t = team(next, command.teamId);
      assertManager(t, context.actorId);
      check(next.draft.status !== 'complete', 'DRAFT_COMPLETE', 'The draft is complete');
      timeLeftForAction(next.draft, context.now);
      check(Array.isArray(command.playerIds) && command.playerIds.length <= next.players.length && new Set(command.playerIds).size === command.playerIds.length, 'INVALID_QUEUE', 'Queue contains duplicate or invalid entries');
      for (const id of command.playerIds) {
        player(next, id);
        check(!alreadyOwned(next, id), 'PLAYER_UNAVAILABLE', 'A queued player was already drafted');
      }
      const queueId = draftQueueKey(next, t.id);
      // A later explicit ranking takes precedence over restoring a removed choice.
      delete next.draft.queueRemovals?.[queueId];
      next.draft.queues[queueId] = [...command.playerIds];
      summary = next.rules.draftDestination === 'pool' ? 'Private draft pool queue updated' : `Private queue updated for ${t.name}`;
      break;
    }
    case 'draft.assign': {
      changed = assignPool(next, context.actorId, context.now, command.rosters);
      if (changed && next.rehearsal) clearRehearsalReady(next, context.actorId);
      summary = next.managers.find(m => m.id === context.actorId)!.name + ' saved their team rosters';
      break;
    }
    case 'draft.pause': {
      assertCommissioner(next, context.actorId);
      assertDraftRunning(next);
      const remaining = timeLeftForAction(next.draft, context.now);
      if (next.draft.clock) {
        next.draft.clock.remainingMs = remaining;
        next.draft.clock.deadlineAt = null;
      }
      next.draft.status = 'paused';
      summary = 'Draft paused';
      break;
    }
    case 'draft.undo':
      assertCommissioner(next, context.actorId);
      summary = undoLatestPick(next, command);
      break;
    case 'draft.resume':
      assertCommissioner(next, context.actorId);
      check(next.draft.status === 'paused', 'DRAFT_NOT_PAUSED', 'Draft is not paused');
      next.draft.status = 'running';
      startPickClock(next.draft, context.now);
      summary = 'Draft resumed';
      break;
    case 'draft.expire': {
      assertCommissioner(next, context.actorId);
      assertDraftRunning(next);
      const clock = next.draft.clock;
      check(clock, 'CLOCK_DISABLED', 'The draft clock is off.');
      check(clock.deadlineAt !== null && context.now >= clock.deadlineAt, 'PICK_NOT_EXPIRED', 'This pick still has time remaining.');
      autopick(next, 'autopick', context.now);
      summary = `Time expired. Pick ${next.draft.picks.length} resolved automatically.`;
      break;
    }
    case 'draft.close': {
      assertCommissioner(next, context.actorId);
      check(cutoff !== null && context.now >= cutoff, 'DRAFT_NOT_DUE', 'Only a started NFL draft can close at kickoff.');
      const remaining = draftPickCount(next) - next.draft.picks.length;
      // Resolve every remaining seat under one write lock. Each choice uses
      // the current team's queue, then the same ranking as a timed pick.
      for (let i = 0; i < remaining; i++) autopick(next, 'autopick', context.now);
      summary = `${next.liveWeek ? 'Week 16' : 'Playoff'} kickoff. Completed ${remaining} remaining ${remaining === 1 ? 'pick' : 'picks'} automatically.`;
      break;
    }
    case 'draft.autopick':
    case 'fixture.draftRemaining':
      assertCommissioner(next, context.actorId);
      assertDraftRunning(next);
      check(!next.draft.clock, 'CLOCK_ENABLED', 'Pause and turn off the clock before simulating picks.');
      if (command.type === 'draft.autopick') {
        autopick(next, 'autopick', context.now);
        summary = 'Automatic pick confirmed';
      } else {
        while (next.draft.status === 'running') autopick(next, 'fixture', context.now);
        summary = 'Remaining fixture picks simulated';
      }
      break;
    case 'rehearsal.draft': {
      assertDraftRunning(next);
      timeLeftForAction(next.draft, context.now);
      check(command.through === 'round' || command.through === 'end', 'INVALID_COMMAND',
        'Choose the end of the round or the end of the draft.');
      const { width } = draftLayout(next);
      const drafted = next.draft.picks.length;
      const count = command.through === 'round' ? width - drafted % width : draftPickCount(next) - drafted;
      for (let i = 0; i < count; i++) autopick(next, 'autopick', context.now);
      summary = `Rehearsal autopicked ${count} ${count === 1 ? 'player' : 'players'} using queues and draft rank.`;
      break;
    }
    case 'rehearsal.ready': {
      check(typeof command.ready === 'boolean', 'INVALID_COMMAND', 'Choose a lineup review status.');
      check(next.phase === 'active', 'NOT_ACTIVE', 'Lineup check-ins open after the rehearsal draft.');
      check(!next.games.some(game => game.round === next.round), 'ROUND_STARTED',
        'The commissioner already started this rehearsal round.');
      check(next.teams.some(t => t.managerId === context.actorId && t.eliminatedRound === null),
        'TEAM_ELIMINATED', 'You have no remaining teams in this round.');
      const ids = next.rehearsalReady ??= [];
      changed = command.ready !== ids.includes(context.actorId);
      if (changed && command.ready) ids.push(context.actorId);
      if (!command.ready) clearRehearsalReady(next, context.actorId);
      const name = next.managers.find(m => m.id === context.actorId)!.name;
      summary = command.ready ? `${name} is ready for round ${next.round}.` : `${name} is reviewing their lineups.`;
      break;
    }
    case 'rehearsal.play':
      playRehearsal(next, command.stage, context.now);
      refreshMatchups(next, context.now);
      summary = `Rehearsal round ${next.round} ${command.stage === 'halftime' ? 'reached halftime' : 'finished'}.`;
      break;
    case 'rehearsal.settle': {
      check(next.phase === 'active', 'NOT_ACTIVE', 'No active rehearsal round.');
      const current = next.matchups.filter(m => m.round === next.round);
      check(current.every(m => m.status !== 'provisional'), 'RESULT_PROVISIONAL', 'Finish the games before confirming results.');
      const ready = current.filter(m => m.status === 'ready');
      check(ready.length, 'NO_READY_RESULTS', 'No results are ready for automatic confirmation. Resolve ties individually.');
      for (const match of ready) {
        settle(next, match, { type: 'matchup.settle', matchupId: match.id, reason: 'Confirmed simulated final scores' }, context.now);
      }
      summary = `Commissioner confirmed ${ready.length} ${ready.length === 1 ? 'result' : 'results'} in rehearsal round ${next.round}.`;
      break;
    }
    case 'lineup.set': {
      check(next.phase === 'active', 'NOT_ACTIVE', 'Lineups become editable when the draft finishes');
      const t = team(next, command.teamId);
      assertManager(t, context.actorId);
      if (next.rehearsal && !sameData(t.lineup, command.lineup)) clearRehearsalReady(next, context.actorId);
      applyLineup(next, t, command.lineup, context.now);
      summary = `Lineup updated for ${t.name}`;
      break;
    }
    case 'nfl.sync':
      assertCommissioner(next, context.actorId);
      changed = syncNfl(next, command, context.now);
      if (changed) refreshMatchups(next, context.now);
      summary = next.nfl?.asOf !== state.nfl?.asOf ? 'NFL playoff field updated' : 'NFL schedule and scores updated';
      // The server records every revision. Keep one entry per run of
      // scoreboard updates in the activity list sent to managers.
      if (changed && next.audit.at(-1)?.type === 'nfl.sync') next.audit.pop();
      break;
    case 'feed.game':assertCommissioner(next,context.actorId);validGame(next,command.game);changed=setGame(next,command.game);if(changed)refreshMatchups(next,context.now);summary='Revised fixture game fact applied';break;
    case 'feed.stats':assertCommissioner(next,context.actorId);validFact(next,command.fact);changed=setFact(next,command.fact);if(changed)refreshMatchups(next,context.now);summary='Revised fixture player statistics applied';break;
    case 'fixture.playRound':assertCommissioner(next,context.actorId);check(next.phase==='active','NOT_ACTIVE','Complete the draft before replaying games');changed=playFixtureRound(next,context.now);summary=`Round ${next.round} fixture games replayed`;break;
    case 'matchup.settle':{assertCommissioner(next,context.actorId);check(next.phase==='active','NOT_ACTIVE','No active round');const m=next.matchups.find(m=>m.id===command.matchupId);check(m,'NOT_FOUND','Matchup not found');changed=settle(next,m,command,context.now);summary=`Matchup ${m.id} settled by the commissioner`;break;}
    case 'matchup.keepPublished':{assertCommissioner(next,context.actorId);const m=next.matchups.find(m=>m.id===command.matchupId);check(m&&m.correction?.status==='pending'&&m.winnerTeamId,'NO_PENDING_CORRECTION','No published outcome is awaiting a correction decision');check(typeof command.reason==='string'&&command.reason.trim().length>0,'REASON_REQUIRED','Record why the published outcome is retained');m.correction.status='kept';m.correction.decisionReason=command.reason.trim();m.status='settled';summary=`Commissioner retained published outcome for ${m.id}: ${command.reason.trim()}`;break;}
    case 'round.advance': {
      assertCommissioner(next, context.actorId);
      check(next.phase === 'active', 'NOT_ACTIVE', 'No active round');
      const matches = next.matchups.filter(m => m.round === next.round);
      check(matches.length > 0 && matches.every(m => m.status === 'settled'),
        'ROUND_UNSETTLED', 'Resolve every result and affected correction before advancing');
      check(!next.matchups.some(m => m.status === 'review'), 'REVIEW_REQUIRED', 'A prior result still needs review');
      if (next.rehearsal) next.rehearsalReady = [];
      if (next.round === 4) {
        next.phase = 'archived';
        summary = 'Season archived';
        break;
      }
      const winners = matches.map(m => m.winnerTeamId!);
      next.round++;
      for (const id of winners) {
        const winner = team(next, id);
        winner.lineups[String(next.round)] = copy(winner.lineup);
      }
      for (let i = 0; i < winners.length; i += 2) {
        next.matchups.push(newMatchup(next.round, i / 2, [winners[i], winners[i + 1]]));
      }
      if (next.fixture) ensureFixtureRoundSchedule(next, context.now);
      else refreshMatchups(next, context.now);
      summary = `Advanced to NFL round ${next.round}`;
      break;
    }
    default:fail('INVALID_COMMAND','Unknown command type');
  }
  if(!changed)return state;
  const actorId = command.type === 'draft.expire' || command.type === 'draft.close' || command.type === 'nfl.sync' ? 'system' : context.actorId;
  next.revision = state.revision + 1;
  next.audit.push({ id: `${next.id}-event-${next.revision}`, revision: next.revision, at: context.now, actorId, type: command.type, summary });
  return next;
}
