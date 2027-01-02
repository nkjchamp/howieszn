// Real 2026 season only. No synthetic players, results or clock overrides on the HTTP path.
import {randomUUID} from 'node:crypto';
import { fixtureSeats, defaultBracketOrder } from '../../packages/domain/src/fixtures.ts';
import { draftTeamIdAt, draftSeatIndex } from '../../packages/domain/src/draftLayout.ts';
import {draftChoice,eligible,period,kickoff,week18SafetyCutoff,locked,ranked,standings,lineScore,tally,lobbyMembers,managerLimit,playoffCuts,playoffCapacity,openingIssue,draftPlan,playoffTeamOrder,playoffDraftOrder} from './field.mjs';
import {redactQueues,saveQueue,trimQueues,planDraft,planPlayoffOrder,checkMeeting,drafting,turnExpired,runClock,clearClock,clockControl,resetDraft} from './draft-engine.mjs';
import * as nfl from './nfl.mjs';
import {defaultWaivers, normalizeWaivers, applyWaiver, hasDueWaivers, processWaivers, redactWaivers, closeWaivers} from './waivers.mjs';
import {defaultScoring, isDefaultScoring, normalizeScoring, scoreFeed} from './scoring.mjs';
import {rosterSpec, normalizeRoster, rosterSize, fitLine, bestLine, createEligibility, canFill} from './roster.mjs';

function check(ok,why='That move is unavailable. Refresh the room and try again.') {
  if(!ok) throw Object.assign(new Error(why),{public:true});
}
function number(n,low,high) {
  check(Number.isInteger(n) && n>=low && n<=high,'Check the league settings.');
  return n;
}
const seats = n => Array.from({length:n},(_,i)=>i);
const emptyManager=i=>({name:'Bot '+(i+1),bot:true,roster:[],line:[],w:0,l:0,t:0,best:null,total:0});
const defaultRoster = {QB:0,RB:1,WR:1,TE:1,FLEX:1,SUPERFLEX:1,BN:2};
const nameOK = name => {
  check(typeof name==='string' && name.trim() && name.length<=32 && !/[\u0000-\u001f\u007f]/.test(name),'Use a name of 1–32 characters.');
  return name.trim();
};
function init(config={},name='Coach') {
  check(config && typeof config==='object');
  // Older clients send count. The invitation store still reserves slots up to
  // that limit and allocates each claim in order, under a revision check.
  const {count:legacyLimit=managerLimit,maxManagers=legacyLimit}=config;
  const count=number(maxManagers,2,managerLimit);
  const {advance=count<4?2:4,week=17,size=6,method='points',format='pool',style='snake'}=config;
  number(week,17,18);
  if(config.roster===undefined)number(size,4,8);
  check(playoffCuts.includes(advance) && advance<=count,'Choose a playoff cut within your manager limit.');
  check(['points','record'].includes(method) && ['team','pool'].includes(format) && ['snake','linear'].includes(style));
  const label=nameOK(config.label??'Playoff Push');
  const managers=seats(count).map(emptyManager);
  const g={label,config:{count,maxManagers,advance,week,size,method,format,style},managers,week,phase:'lobby',
    weeks:[],picks:[],turns:[],finalists:[],teams:[],round:0,draw:[],history:[],season:2026};
  g.config.scoring=config.scoring===undefined?defaultScoring():normalizeScoring(config.scoring);
  g.config.waivers=config.waivers===undefined?defaultWaivers():normalizeWaivers(config.waivers);
  if(config.roster!==undefined) {
    g.config.roster=normalizeRoster(config.roster);
    g.config.size=rosterSize(g.config.roster);
  }
  if(config.matchRegularSeason!==undefined){
    check(typeof config.matchRegularSeason==='boolean','Choose whether playoffs match the regular season.');
    g.config.matchRegularSeason=config.matchRegularSeason;
  }
  if(config.matchRegularSeason)g.config.playoffRoster=rosterSpec(g.config);
  else if(config.playoffRoster!==undefined)g.config.playoffRoster=normalizeRoster(config.playoffRoster);
  check(g.config.size<=rosterSize(rosterSpec(g.config,true))*16/advance,
    'Your keepers need more room. Add playoff slots or reduce the opening roster or playoff cut.');
  return join(g,name);
}

// The field isn't known yet. Size against the smallest possible 14-club pool.
// Dead keepers are still owned and can only increase the number of distinct players.
function checkCapacity(config,players,joined) {
  const safe=playoffCapacity(players,rosterSpec(config,true));
  if(config.playoffRoster)check(rosterSize(config.playoffRoster)<=safe,
    'The current player pool supports up to '+safe+' spots per playoff team across all 16 teams. Reduce the playoff roster.');
  const problem=openingIssue(rosterSpec(config),players,joined);
  check(!problem,problem);
}

function configure(g,patch) {
  check(patch && typeof patch==='object' && !Array.isArray(patch)
    && Object.keys(patch).length && Object.keys(patch).every(k=>['maxManagers','advance','week','method','format','style','roster','playoffRoster','matchRegularSeason','scoring','waivers'].includes(k)),
    'Choose a league setting to update.');
  const members=lobbyMembers(g);
  const options={...g.config,...patch,label:g.label};
  // Earlier editors send both rosters without a matching preference.
  if(patch.playoffRoster!==undefined && patch.matchRegularSeason===undefined)options.matchRegularSeason=false;
  check(options.maxManagers===undefined||options.maxManagers>=members.length,'The manager limit must include everyone who joined.');
  const proposed=init(options,members[0].name);
  checkCapacity(proposed.config,g.players,members.length);
  // Never renumber real seats. Existing invite, recovery and account links survive.
  g.managers=[...members,...proposed.managers.slice(members.length)];
  g.config=proposed.config;
  if(patch.style!==undefined){
    for(const plan of Object.values(g.draftPlans??{}))plan.style=patch.style;
  }
  g.week=g.config.week;
}
function join(game,name){
  check(game.phase==='lobby','This draft has started.');
  name=nameOK(name);
  const g=structuredClone(game), seat=g.managers.find(m=>m.bot);
  check(seat,'The league is full.');
  check(!g.managers.some(m=>!m.bot && m.name.toLowerCase()===name.toLowerCase()),'This name is already in the league.');
  seat.bot=false; seat.name=name;
  if(g.draftPlans?.opening)g.draftPlans.opening.order.push(g.managers.indexOf(seat));
  return g;
}
function suggest(g,t) {
  const sorted=t.roster.filter(id=>eligible(g,id)).sort((a,b)=>Number(g.players[a].inactive)-Number(g.players[b].inactive)||g.players[a].rank-g.players[b].rank);
  t.line=bestLine(rosterSpec(g.config,!!g.field),sorted,g.players);
}
function pick(g,id,automatic=false) {
  const turn=g.turns[g.picks.length];
  check(turn);
  const fits=createEligibility(g);
  const hide=g.phase==='draft' && g.managers[turn.seat].excludeEliminated;
  const allowed=id=>!hide||!g.eliminated?.includes(g.players[id].team);
  if(id===undefined){
    id=draftChoice(g,g.draftQueues?.[turn.seat],fits,automatic);
    check(id,'No eligible players match. Turn off the elimination filter to see the remaining players.');
  }
  check(turn && g.available.includes(id),'This player is no longer available.');
  check(automatic||allowed(id),'This club has been eliminated. Turn off the elimination filter first.');
  check(fits(id),'That pick would leave a required position empty. Choose a player who fits the remaining slots.');
  const holder=turn.team===undefined ? g.managers[turn.seat] : g.teams[turn.team];
  holder.roster.push(id);
  g.available.splice(g.available.indexOf(id),1);
  // Nobody should see or auto-draft a player who is already gone.
  for(const list of Object.values(g.draftQueues??{})){
    const index=list.indexOf(id);
    if(index!==-1)list.splice(index,1);
  }
  g.picks.push({...turn,id});
}
function completeTurns(g,all=false) {
  while(g.picks.length<g.turns.length){
    const turn=g.turns[g.picks.length];
    if(!all && !g.managers[turn.seat].bot) return;
    pick(g,undefined,true);
  }
  g.available=[];
  delete g.draftQueues;
  clearClock(g);
  if(g.phase==='draft'){
    g.managers.forEach(m=>suggest(g,m));
    g.phase='week';
  }else{
    g.phase='playoff';
    g.teams.forEach(t=>suggest(g,t));
  }
}
function lockEntries(g,action){
  const joined=lobbyMembers(g);
  const count=joined.length;
  check(count>=2,'At least two managers must join before drafting.');
  // An older page may have promised automatic teams. Ask for a fresh confirmation.
  check(!('fill' in action) || count===g.managers.length,
    'Refresh to start with joined managers only. Empty seats no longer become automated teams.');
  const planned=g.config.advance;
  const cut=action.advance===undefined?planned:action.advance;
  check(playoffCuts.includes(cut) && cut<=count && (cut===planned || planned>count),
    'Wait for more managers or confirm a smaller playoff cut before drafting.');
  g.config.maxManagers??=g.config.count;
  g.config.count=count;
  g.config.advance=cut;
  g.managers=joined;
}
function start(g){
  // A lobby saved before the waiver feature has the same rules it previews.
  g.config.waivers??=defaultWaivers();
  g.phase='draft';
  const {count,size}=g.config;
  const {style,order}=draftPlan(g);
  g.turns=seats(count*size).map(i=>({seat:order[draftSeatIndex(i,count,style)],round:Math.floor(i/count)+1}));
  g.available=ranked(g);
  trimQueues(g,g.available);
  check(g.available.length>=g.turns.length,'Waiting for enough distinct NFL players to fill every roster.');
  checkCapacity(g.config,g.players,count);
  completeTurns(g,draftPlan(g).autopick===true);
}


function advanceWeek(g,field){
  const results=g.managers.map(m=>lineScore(g,m));
  tally(g,results);
  g.weeks.push({week:g.week,results,asOf:g.live.asOf,games:g.live.games});
  if(g.week===17){g.week=18;return;}
  check(field&&field.teams.length===14&&field.byes.length===2&&new Set(field.teams).size===14&&
    new Set(field.byes).size===2&&field.byes.every(t=>field.teams.includes(t)),
    'Waiting for the confirmed NFL playoff field. No rosters have been released.');
  g.phase='cut';
  g.deadline=null;
  const {advance}=g.config;
  g.finalists=standings(g).slice(0,advance).map(m=>m.seat);
  // Freeze pick priority on the final standings, independently of bracket seeds.
  if(g.draftPlans)g.draftPlans.playoff={...draftPlan(g,true),order:playoffDraftOrder(g)};
  g.field=field.teams;
  g.byes=field.byes;
  g.alive=[...g.field];
  const base=fixtureSeats(advance);
  g.teams=base.teams.map((t,i)=>({seat:g.finalists[i%advance],number:Math.floor(i/advance)+1,
    roster:[],line:[],keepers:[],out:false,inherited:[]}));
  g.draw=defaultBracketOrder(base).map(id=>base.teams.findIndex(t=>t.id===id));
  g.released=[];
  for(const [i,m] of g.managers.entries()){
    const owned=g.teams.filter(t=>t.seat===i);
    if(!owned.length){g.released.push(...m.roster);continue;}
    m.roster.forEach((id,j)=>owned[j%owned.length].keepers.push(id));
  }
}
function supplemental(g,latest) {
  const {advance,format}=g.config;
  const {style}=draftPlan(g);
  const pooled=format==='pool';
  const base=fixtureSeats(advance);
  base.draft.order=playoffTeamOrder(g).map(i=>base.teams[i].id);
  const spec=rosterSpec(g.config,true), size=rosterSize(spec);
  // The classic layout supplies the pick rotation. Shorter lineups use its prefix.
  const layout={...base,rules:{benchSpots:Math.max(0,size-6),draftStyle:style,draftDestination:pooled?'pool':'team',benchAllocation:'team'}};
  g.openingPicks=g.picks;
  g.turns=[];g.picks=[];g.reserved=[];
  for(const t of g.teams) t.roster=t.keepers.slice();
  const held=new Set(g.teams.flatMap(t=>t.roster));
  g.available=ranked(g).filter(id=>latest[id]&&!held.has(id));
  trimQueues(g,g.available);
  // Reserve the last turns of the chosen team or the manager's single column.
  const remaining=g.teams.map(t=>size-t.roster.length);
  const costs=g.teams.map(t=>t.keepers.slice());
  const byOwner=g.managers.map((m,i)=>g.finalists.includes(i)?m.roster.slice():[]);
  for(const index of seats(size*16)){
    const dest=base.teams.findIndex(t=>t.id===draftTeamIdAt(layout,index));
    const seat=g.teams[dest].seat;
    const round=Math.floor(index/(pooled?advance:16))+1;
    const item={seat,team:dest,round};
    const list=pooled?byOwner[seat]:costs[dest];
    if(pooled ? round>size*16/advance-g.config.size : !remaining[dest]){
      const id=list.shift();
      const team=pooled?g.teams.findIndex(t=>t.keepers.includes(id)):dest;
      g.reserved.push({...item,team,id}); continue;
    }
    // Pooled seats rotate among open teams. Owners can rearrange before kickoff.
    if(!remaining[dest]) item.team=g.teams.findIndex((t,i)=>t.seat===seat && remaining[i]>0);
    check(remaining[item.team]>0);remaining[item.team]--;g.turns.push(item);
  }
  check(g.available.length>=g.turns.length,'The current NFL pool cannot fill every roster. No picks have changed.');
  // Retained players occupy real spots, including players who missed the field.
  // A previously valid keeper can leave a slot unfillable in a new format.
  g.shortHanded=!canFill(spec,g.teams.map(t=>t.roster),g.available,g.players);
  g.phase='supplemental';completeTurns(g,draftPlan(g).autopick===true);
}
function advanceRound(g){
  const pairs=[], winners=[];
  const order=playoffTeamOrder(g);
  const survivingClubs=new Set(g.live.games.map(x=>x.winner));
  for(let i=0;i<g.draw.length;i+=2){
    const ids=g.draw.slice(i,i+2), scores=ids.map(id=>lineScore(g,g.teams[id]));
    // Repo C17 counts starters on NFL teams advancing after this round.
    const survivors=scores.map(s=>s.line.filter(id=>survivingClubs.has(g.players[id].team)).length);
    const margin=scores[0].total-scores[1].total || survivors[0]-survivors[1];
    const winner=margin>0 ? ids[0] : margin<0 ? ids[1] : order.find(i=>ids.includes(i));
    const loser=ids.find(id=>id!==winner), lost=g.teams[loser], won=g.teams[winner];
    const captured=lost.roster.slice();
    pairs.push({ids,scores,winner,loser,captured,survivors,asOf:g.live.asOf});
    winners.push(winner);
    won.roster.push(...captured);won.inherited.push(...captured);
    lost.roster=[];lost.line=[];lost.out=true;
  }
  g.history.push(pairs);g.draw=winners;
  if(g.round===3){g.phase='champion';g.champion=winners[0];return;}
  const byes=g.round===0 ? g.byes:[];

  const winnersNFL=g.live.games.map(x=>x.winner);
  check(winnersNFL.every(t=>t&&g.alive.includes(t)),'Waiting for official winners.');
  g.alive=[...byes,...winnersNFL];
  check(new Set(g.alive).size===[8,4,2][g.round],'Waiting for the complete next field.');
  g.round++;
  for(const t of g.teams) if(!t.out) suggest(g,t);
}

function validateSlate(feed,p){
  const required=p<19?16:[6,4,2,1][p-19];
  const clubs=feed.games.flatMap(s=>[s.away,s.home]);
  return feed.period===p&&feed.games.length===required&&new Set(clubs).size===2*required&&
    feed.games.every(s=>Number.isFinite(s.startsAt)&&s.startsAt>0);
}
function playerMap(players){
  const rows=players.filter(p=>typeof p.id==='string'&&p.team&&p.name&&Number.isFinite(p.rank)&&
    (p.position==='DEF'?/^def-[A-Z]{2,3}$/.test(p.id)&&p.id==='def-'+p.team:
      ['QB','RB','WR','TE','K'].includes(p.position)&&/^espn-\d+$/.test(p.id)));
  // Extra positions cannot mask an incomplete or duplicate offense feed.
  const offense=rows.filter(p=>p.position!=='DEF'&&p.position!=='K');
  check(new Set(offense.map(p=>p.team)).size===32 && offense.length>=256 &&
    new Set(rows.map(p=>p.team)).size===32 && new Set(rows.map(p=>p.id)).size===rows.length,
    'Waiting for the full 32-club roster feed.');
  return Object.fromEntries(rows.map(p=>[p.id,p]));
}
function timedOut(g,now){
  if(drafting(g)&&now>=g.deadline)completeTurns(g,true);
}
function toClient(g,live,now,seat){
  redactQueues(g,seat);
  redactWaivers(g,seat);
  // Rooms created before scoring settings keep the original half-PPR rules.
  g.config.scoring??=defaultScoring();
  if(g.phase==='lobby'){
    if(seat===0)g.scoringDefaults=defaultScoring();
    g.managers=lobbyMembers(g);
    g.config.maxManagers??=g.config.count;
    g.config.count=g.managers.length;
  }
  // A personal draft preference should never appear on someone else's roster.
  g.managers.forEach((manager,i)=>{if(i!==seat)delete manager.excludeEliminated;});
  g.now=now;
  g.live=null;
  if(live){
    const ids=new Set(g.field?g.teams.flatMap(t=>t.roster):g.managers.flatMap(t=>t.roster));
    const points=Object.fromEntries(Object.entries(live.points??{}).filter(([id])=>ids.has(id)));
    g.live={...live,points};
  }
  return g;
}
function getDeadline(feed,now){
  const first=kickoff(feed.games);
  check(first && now<first&&feed.games.every(m=>m.status==='scheduled'),'Kickoff has passed. This draft can no longer start.');
  return first;
}
function verifyFinal(g){
  const live=g.live;
  check(live.complete===true && !live.partial && live.games.every(s=>s.status==='final' && s.complete),
    'Waiting for all NFL games and box scores to be final.');
  const clubs=new Set(live.games.flatMap(m=>[m.home,m.away]));
  const lineups=g.field?g.teams.filter(t=>!t.out):g.managers;
  check(lineups.every(t=>t.line.every(id=>eligible(g,id)&&clubs.has(g.players[id].team))),
    'A starter has no verified game. Review the schedule before posting results.');
}
export function handlers(source,clock=Date.now){
  async function latestEliminations(g) {
    // Only carry forward verified exclusions for this season. Elimination is final.
    try {
      const out=await source.fetchEliminated?.();
      if(Array.isArray(out))return out.slice();
    } catch { /* A standings outage must never block the draft. */ }
    return g.eliminated;
  }
  async function slate(p,game,allowPending=false){
    let feed;
    try {feed=await source.fetchWeek(p);}catch{}
    const now=clock();
    const fresh=feed?.period===p && Array.isArray(feed.games) && Number.isFinite(feed.asOf) && Math.abs(now-feed.asOf)<180000;
    // The provider filters out games with unconfirmed kickoff times. A
    // partially published Week 18 can host a lobby, never a real draft.
    if(allowPending && fresh && p===18 && now<week18SafetyCutoff && feed.partial===true && feed.games.length<16 &&
       feed.games.every(s=>s.status==='scheduled'&&s.startsAt>=week18SafetyCutoff))return null;
    check(fresh && validateSlate(feed,p),
      'Waiting for the NFL schedule and fresh scores. Refresh in a moment.');
    // A single public feed is shared across all leagues. Apply the saved
    // rules to this room only, both for live displays and final settlement.
    return game?scoreFeed(feed,game.players,game.config.scoring):feed;
  }
  async function scheduleLobby(g,allowPending){
    const feed=await slate(g.week,null,allowPending);
    if(feed){
      g.deadline=getDeadline(feed,clock());
      delete g.schedulePending;
    }else{
      g.deadline=week18SafetyCutoff;
      g.schedulePending=true;
    }
  }
  function confirmSchedule(game,feed){
    const g={...game,deadline:kickoff(feed.games)};
    delete g.schedulePending;
    return g;
  }
  // Only the dispatcher can persist the promotion, under its revision check.
  // Invitations and account views may also need the deadline before a poll.
  async function resolveSchedule(game){
    if(game.phase!=='lobby'||!game.schedulePending)return null;
    const feed=await slate(game.week).catch(()=>null);
    return feed?confirmSchedule(game,feed):null;
  }
  const custom = scoring => isDefaultScoring(scoring)?undefined:scoring;
  async function pool(scoring){
    let data;
    try{data=await source.fetchPool(custom(scoring));}catch{}
    check(Array.isArray(data),'The NFL player pool is refreshing. Try again shortly.');
    return playerMap(data);
  }
  // Earlier lobbies saved an offense-only catalog. Reuse a version for the
  // provider's cached preview so polls don't resend every player. Validate
  // against the current feed on save, never change an active draft.
  let preview;
  async function refreshLobbyPool(g){
    const rows=Object.values(g.players);
    if(rows.some(p=>p.position==='DEF')&&rows.some(p=>p.position==='K'))return;
    try{
      const data=await source.fetchPool(custom(g.config.scoring));
      if(preview?.data!==data)preview={data,players:playerMap(data),version:randomUUID()};
    }catch{return;} // Keep the saved pool usable during an outage.
    if(preview && Object.values(preview.players).some(p=>p.position==='DEF')){
      g.players=preview.players;
      g.poolVersion=preview.version;
    }
  }
  async function status(){
    const [players,week17,week18,probe]=await Promise.all([pool().catch(()=>null),slate(17).catch(()=>null),
      slate(18,null,true).catch(()=>undefined),clock()<Date.UTC(2027,0,1,1,15)?source.fetchWeek(16).catch(()=>null):null]);
    const pendingWeeks=week18===null&&clock()<week18SafetyCutoff?[18]:[];
    const weeks=[week17,week18].filter(Boolean).map(w=>({week:w.period,kickoff:kickoff(w.games),games:w.games.length}));
    const rows=Object.values(players??{});
    return {ready:!!players&&(weeks.length>0||pendingWeeks.length>0),pendingWeeks,count:rows.length,clubs:new Set(rows.map(p=>p.team)).size,
      kickers:rows.filter(p=>p.position==='K').length,defenses:rows.filter(p=>p.position==='DEF').length,
      season:2026,asOf:clock(),weeks,kickoff:weeks.find(w=>w.kickoff>clock())?.kickoff??null,
      probe:probe?{week:16,asOf:probe.asOf,games:probe.games.length,scored:Object.keys(probe.points).length,
        matched:Object.keys(probe.points).filter(id=>players?.[id]).length,partial:probe.partial}:null};
  }
  async function createGame(config={},name){
    // Only new leagues get these defaults. Size-only clients and existing
    // rooms keep their original Superflex rules, even after settings edits.
    if(config && typeof config==='object' && config.size===undefined){
      const {roster=defaultRoster,playoffRoster=roster,matchRegularSeason=config.playoffRoster===undefined}=config;
      config={...config,roster,playoffRoster,matchRegularSeason};
    }
    const g=init(config,name);
    g.draftLog=[];
    g.draftPlans={opening:{...draftPlan(g),seconds:90},playoff:{...draftPlan(g,true),seconds:90}};
    const [players]=await Promise.all([pool(g.config.scoring),scheduleLobby(g,true)]);
    check(clock()<g.deadline,'League entry closed at kickoff.');
    g.players=players;g.poolVersion=randomUUID();g.createdAt=clock();
    if(g.config.roster||g.config.playoffRoster)checkCapacity(g.config,players,2);
    return g;
  }
  async function joinGame(game,name){
    game=await resolveSchedule(game)??game;
    check(clock()<game.deadline,'League entry closed at kickoff.');
    const joined=join(game,name);
    if(joined.config.roster)checkCapacity(joined.config,joined.players,lobbyMembers(joined).length);
    return joined;
  }
  // An overdue turn resolves once against the committed player pool and
  // preferences. The next manager starts with a full interval, even after a
  // long disconnect. The dispatcher persists the result under its revision.
  function expireDraft(game){
    const now=clock();
    if(!drafting(game)||!(now>=game.deadline||turnExpired(game,now)))return null;
    const g=structuredClone(game);
    if(now>=g.deadline)completeTurns(g,true);
    else{
      pick(g,undefined,true);
      completeTurns(g);
      runClock(g,now);
    }
    if(g.phase!==game.phase)g.changedAt=now;
    return g;
  }
  // Settlement uses the same fresh, complete schedule as lineup locks. Never
  // persist the live feed or an individual manager's redacted view.
  async function settleWaivers(game){
    if(!hasDueWaivers(game,clock()))return null;
    const feed=await slate(game.week).catch(()=>null);
    if(!feed)return null;
    const g=structuredClone(game);
    g.live=feed;
    const changed=processWaivers(g,clock());
    delete g.live;
    return changed?g:null;
  }
  async function viewGame(game,seat,{persisted=false}={}){
    const g=structuredClone(game);
    if(!persisted)timedOut(g,clock());
    const [live,out]=await Promise.all([g.phase==='champion'?null:slate(period(g),g).catch(()=>null),
      g.phase==='draft' && latestEliminations(g),
      g.phase==='lobby' && seat===0 && refreshLobbyPool(g)]);
    // Preserve the committed list at kickoff. A poll that crosses the
    // deadline must show the same auto-picks as a subsequent write.
    const now=clock();
    if(!persisted)timedOut(g,now);
    if(g.phase==='draft' && out)g.eliminated=out;
    return toClient(g.schedulePending&&live?confirmSchedule(g,live):g,live,now,seat);
  }
  async function applyAction(game,seat,a){
  const g=structuredClone(game);
  delete g.live;delete g.now;
  timedOut(g,clock());
  number(seat,0,g.managers.length-1);
  check(a && typeof a==='object' && !g.managers[seat].bot);
  const m=g.managers[seat];
  const owns=i=>Number.isInteger(i)&&g.teams[i]?.seat===seat&&!g.teams[i].out;
  const host=()=>check(seat===0,'Only the commissioner can run this step.');
  const confirmDraft=()=>check(!draftPlan(g).autopick||a.confirmAutopick===true,
    'Confirm Autopick to draft all remaining players immediately.');
  const checkTurn=now=>{
    check(drafting(g)&&now<g.deadline,'The draft has ended. Refresh your league.');
    check(!turnExpired(g,now),'The pick clock expired. Refresh to see the next turn.');
  };
  const stage=g.phase;
  if(['swap','advance','start','trade','move','add-player','claim-player'].includes(a.type))g.live=await slate(period(g),g);
  if(g.phase==='week'||g.phase==='playoff'){
    check(a.period===period(g),'The scoring week changed. Refresh your league.');
  }
  switch(a.type){
    case 'add-player':case 'claim-player':case 'cancel-claim':case 'move-claim':{
      check(g.phase==='week','Pickups are only available during the regular season.');
      const now=clock();
      check(!hasDueWaivers(g,now),'Waivers are processing. Refresh the Players tab in a moment.');
      applyWaiver(g,seat,a,now);
      break;
    }
    case 'enable-waivers':{
      // Older, already drafted leagues retain their closed player pool unless
      // their commissioner explicitly chooses to open it.
      host();
      check(g.phase==='week'&&!g.config.waivers&&!g.waiverState,'Waiver settings lock at the draft.');
      g.config.waivers=normalizeWaivers(a.waivers);
      check(g.config.waivers.mode!=='off','Choose a pickup method or cancel to keep pickups off.');
      break;
    }
    case 'start-week':{
      host();
      // Only an undrafted league may move off a closed week. This narrow
      // action cannot change any other rules or reset a draft in progress.
      check(g.phase==='lobby'&&!g.field&&!g.picks.length&&!g.weeks.length,
        'The start week locks when drafting starts.');
      check(Object.keys(a).every(k=>k==='type'||k==='week'),'Only the start week can change.');
      const week=number(a.week,17,18);
      check(week!==g.week,'Choose a different start week.');
      check(week>g.week||clock()<g.deadline,'Choose a later start week.');
      g.week=g.config.week=week;
      await scheduleLobby(g,true);
      checkMeeting(draftPlan(g).scheduledAt,g.deadline);
      break;
    }
    case 'settings':{
      host();
      check(g.phase==='lobby'&&clock()<g.deadline,'Settings lock when drafting starts or at kickoff.');
      const prior=g.deadline;
      await refreshLobbyPool(g);
      configure(g,a.config);
      trimQueues(g);
      // The draft always refreshes and ranks the pool. Never show stale
      // averages while a lobby waits for that refresh.
      if(Object.hasOwn(a.config,'scoring')){
        g.players=Object.fromEntries(Object.entries(g.players).map(([id,p])=>[id,{...p,average:null}]));
        g.poolVersion=randomUUID();
      }
      await scheduleLobby(g,g.week!==game.week||g.schedulePending===true);
      check(clock()<prior,'The original draft deadline has passed.');
      checkMeeting(draftPlan(g).scheduledAt,g.deadline);
      break;
    }
    case 'playoff-order':{
      host();
      planPlayoffOrder(g,a);
      break;
    }
    case 'draft-plan':{
      host();
      check(g.phase==='lobby'||g.phase==='cut','The draft plan locks when drafting begins.');
      let deadline;
      if(g.phase==='lobby'){
        await scheduleLobby(g,g.schedulePending===true);
        check(clock()<game.deadline,'The original draft deadline has passed.');
        deadline=g.deadline;
      }else deadline=getDeadline(await slate(period(g)),clock());
      planDraft(g,a.plan,clock(),deadline);
      break;
    }
    case 'start':{
      host();check(g.phase==='lobby');
      confirmDraft();
      lockEntries(g,a);
      [g.players,g.eliminated]=await Promise.all([pool(g.config.scoring),latestEliminations(g)]);
      g.poolVersion=randomUUID();
      g.deadline=getDeadline(g.live,clock());
      delete g.schedulePending;
      start(g);runClock(g,clock());break;
    }
    case 'reset-draft':{
      host();
      check(a.period===period(g),'Review the current draft before resetting.');
      const feed=await slate(period(g));
      const now=clock();
      check(!turnExpired(g,now),'The pick clock expired. Review the current picks before resetting.');
      resetDraft(g,a,now,getDeadline(feed,now),emptyManager);
      break;
    }
    case 'pause':case 'resume':case 'timer':case 'undo':{
      host();
      // A paused clock does not freeze the NFL schedule. As with reset,
      // require current confirmation that every game is still ahead.
      const feed=a.type==='undo'&&g.paused?await slate(period(g)):null;
      const now=clock();
      checkTurn(now);
      if(feed)g.deadline=Math.min(g.deadline,getDeadline(feed,now));
      clockControl(g,a,now);
      if(a.type==='resume'&&g.managers[g.turns[g.picks.length].seat].bot){
        completeTurns(g);runClock(g,now);
      }
      break;
    }
    case 'queue':{
      const catalog={...g};
      if(g.phase==='lobby'){
        // Match the commissioner's refreshed preview without publishing a
        // different catalog or changing other managers' views on a private edit.
        if(seat===0)await refreshLobbyPool(catalog);
        check(clock()<g.deadline,'The draft deadline has passed.');
      }else if(g.phase==='cut')getDeadline(await slate(period(g)),clock());
      else checkTurn(clock());
      saveQueue(g,seat,a,catalog);
      break;
    }
    case 'exclude-eliminated':{
      check(g.phase==='draft'&&typeof a.enabled==='boolean');
      if(a.enabled){
        g.eliminated=await latestEliminations(g);
        check(Array.isArray(g.eliminated),'Elimination status is unavailable. Try again shortly.');
      }
      checkTurn(clock());
      m.excludeEliminated=a.enabled;
      break;
    }
    case 'pick':case 'auto':case 'finish':case 'finish-round':case 'force-pick':{
      const forced=['finish','finish-round','force-pick'].includes(a.type);
      if(forced)host();
      checkTurn(clock());
      check(!g.paused,'Resume the draft before making picks.');
      const turn=g.turns[g.picks.length];
      check(forced||turn.seat===seat,'Wait for your turn.');
      check(a.type!=='force-pick'||!draftPlan(g).seconds,'Turn off the clock before forcing a pick.');
      check(a.type!=='pick'||typeof a.id==='string','Choose a player.');
      if(g.phase==='draft'&&(m.excludeEliminated||forced))g.eliminated=await latestEliminations(g);
      const now=clock();
      checkTurn(now);
      if(a.type==='finish')completeTurns(g,true);
      else{
        pick(g,a.type==='pick'?a.id:undefined,forced);
        if(a.type==='finish-round'){
          while(g.turns[g.picks.length]?.round===turn.round)pick(g,undefined,true);
        }
        completeTurns(g);
        runClock(g,now);
      }
      break;
    }
    case 'swap':{
      const weekly=g.phase==='week';
      check(weekly || (g.phase==='playoff' && owns(a.team)));
      const t=weekly?m:g.teams[a.team];
      check(t.roster.includes(a.id)&&eligible(g,a.id)&&!t.line.includes(a.id),'Choose an available reserve.');
      check(!locked(g,a.id,clock()) && (!t.line.includes(a.out)||!locked(g,a.out,clock())),
        'That player has locked at kickoff. Pick a player who has not started.');
      const at=t.line.indexOf(a.out);
      if(at<0){check(a.out===undefined); t.line.push(a.id);}
      else t.line[at]=a.id;
      check(fitLine(rosterSpec(g.config,!weekly),t.line,g.players),'This player cannot fill the selected lineup slot.');
      break;
    }
    case 'move':{
      check(g.phase==='cut' && g.config.format==='team' && owns(a.from) && owns(a.to) && a.from!==a.to);
      getDeadline(g.live,clock());
      const from=g.teams[a.from].keepers,to=g.teams[a.to].keepers;
      check(from.includes(a.id)&&to.length<rosterSize(rosterSpec(g.config,true)));
      from.splice(from.indexOf(a.id),1);to.push(a.id);break;
    }
    case 'trade':{
      check(g.phase==='playoff' && g.round===0 && g.config.format==='pool' && owns(a.from) && owns(a.to) && a.from!==a.to);
      getDeadline(g.live,clock());
      const x=g.teams[a.from],y=g.teams[a.to];
      check(x.roster.includes(a.id)&&y.roster.includes(a.other));
      x.roster[x.roster.indexOf(a.id)]=a.other;
      y.roster[y.roster.indexOf(a.other)]=a.id;
      suggest(g,x);suggest(g,y);break;
    }

    case 'advance':{
      host();
      if(g.phase==='week'){
        verifyFinal(g);
        let field=null;
        if(g.week===18){
          field=await source.fetchField().catch(()=>null);
          check(field,'Waiting for a confirmed NFL playoff field.');
        }
        advanceWeek(g,field);
        if(g.phase==='cut')closeWaivers(g,clock());
      }else if(g.phase==='cut'){
        confirmDraft();
        const latest=await pool(g.config.scoring).catch(()=>g.players);
        // Keep the original records for every retained player, including missed clubs.
        const retained=new Set(g.teams.flatMap(t=>t.keepers));
        const old=g.players;
        g.players={...old,...latest};
        for(const id of retained)g.players[id]=old[id];
        g.poolVersion=randomUUID();
        g.deadline=getDeadline(g.live,clock());
        supplemental(g,latest);
        runClock(g,clock());
        check(g.available.length>=g.turns.length-g.picks.length,'Not enough available players for all remaining picks.');
      }else if(g.phase==='playoff'){verifyFinal(g);advanceRound(g);}
      else check(false,'Finish the draft before posting results.');
      break;
    }
    default:check(false,'Unknown action.');
  }
  if(stage!==g.phase)g.changedAt=clock();
  delete g.live;return g;
  }
  return {createGame,joinGame,viewGame,applyAction,expireDraft,settleWaivers,resolveSchedule,status};
}
export const {createGame,joinGame,viewGame,applyAction,expireDraft,settleWaivers,resolveSchedule,status}=handlers(nfl);
