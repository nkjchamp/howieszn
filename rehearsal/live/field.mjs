// The same schedule and lineup rules run on both sides of the draft room.
import {allowsPosition, canFill, rosterSize, rosterSpec} from './roster.mjs';
import {slowSeconds} from '../../packages/domain/src/draft-time.mjs';
export const rounds=['Wild Card','Divisional','Conference','Super Bowl'];
export function eligible(g,id){
  const p=g.players[id];
  return !!p && (!g.field || (g.alive.includes(p.team) && !(g.round===0 && g.byes.includes(p.team))));
}
export function period(g){
  return g.field ? 19+g.round : g.week;
}
export function schedule(g,id){
  const club=g.players[id]?.team;
  return g.live?.games?.find(s=>s.home===club||s.away===club);
}
export function locked(g,id,now){
  const match=schedule(g,id);
  return !match || match.status!=='scheduled' || match.startsAt<=now;
}
export function kickoff(games){
  return games?.length ? Math.min(...games.map(s=>s.startsAt)) : null;
}
// Stop accepting entries before the 2026 Week 18 weekend if kickoff times
// are still unpublished. This is a safety limit, never an NFL kickoff.
export const week18SafetyCutoff=Date.UTC(2027,0,9);
export const slowPickSeconds=3_600;
export const pickSeconds=Object.freeze([0,30,60,90,120,...slowSeconds]);

// Seats are also credentials. Reorder just the turns, never the managers.
// Older rooms have a single style and no pick clock for either draft.
export function draftPlan(g,playoff=!!g.field){
  const saved=g.draftPlans?.[playoff?'playoff':'opening'];
  const order=saved?.order??(playoff?g.finalists:lobbyMembers(g).map((_,i)=>i));
  const plan={style:saved?.style??g.config.style,order:[...order],scheduledAt:saved?.scheduledAt??null,seconds:saved?.seconds??0};
  if(saved?.quietHours)plan.quietHours={...saved.quietHours};
  if(saved?.autopick)plan.autopick=true;
  if(!playoff&&saved?.playoffOrder){
    plan.playoffOrder=Array.isArray(saved.playoffOrder)?playoffSeedOrder(saved.playoffOrder,g.config.advance):saved.playoffOrder;
  }
  return plan;
}

// Before qualification, custom priorities are finishing positions, not seats.
// A smaller cut drops absent seeds. New qualifying positions go at the end.
export function playoffSeedOrder(rule,count){
  const seeds=Array.from({length:count},(_,i)=>i+1);
  if(Array.isArray(rule))return [...rule.filter(seed=>seed<=count),...seeds.filter(seed=>!rule.includes(seed))];
  return rule==='reverse'?seeds.reverse():seeds;
}
export function playoffDraftOrder(g,finalists=g.finalists){
  if(g.field)return draftPlan(g,true).order;
  return playoffSeedOrder(g.draftPlans?.opening?.playoffOrder,finalists.length).map(seed=>finalists[seed-1]);
}

// Keep a manager's teams evenly spaced. Pooled drafts rotate through the
// same teams but collapse each group into a round of manager seats.
export function playoffTeamOrder(g){
  const {order}=draftPlan(g,true);
  return g.teams.map((_,i)=>i).sort((a,b)=>g.teams[a].number-g.teams[b].number||
    order.indexOf(g.teams[a].seat)-order.indexOf(g.teams[b].seat));
}
export function ranked(g){
  const spec=rosterSpec(g.config,!!g.field);
  return Object.values(g.players).filter(p=>allowsPosition(spec,p.position)&&(!g.field||g.field.includes(p.team)))
    .sort((a,b)=>Number(a.inactive)-Number(b.inactive)||a.rank-b.rank||a.id.localeCompare(b.id))
    .map(p=>p.id);
}
// One private priority list per manager. In a team-specific draft the
// current destination still decides which of these players can fit.
export const queueLimit=100;
export function canQueue(g,seat){
  if(g.managers?.[seat]?.bot!==false)return false;
  if(g.now!=null&&g.now>=Math.min(kickoff(g.live?.games)??Infinity,g.deadline??Infinity))return false;
  if(g.phase==='lobby')return true;
  if(g.phase==='cut')return g.finalists.includes(seat)&&
    rosterSize(rosterSpec(g.config,true))*16>g.config.size*g.config.advance;
  return ['draft','supplemental'].includes(g.phase)&&g.turns.slice(g.picks.length).some(t=>t.seat===seat);
}
export function queuePool(g){
  if(g.phase==='lobby')return ranked(g);
  if(g.phase==='cut'){
    const held=new Set(g.teams.flatMap(team=>team.keepers));
    return ranked(g).filter(id=>!held.has(id));
  }
  return g.available;
}
export function draftChoice(g,queue,fits,forced=false){
  const manager=g.managers[g.turns[g.picks.length].seat];
  const hide=g.phase==='draft'&&manager.excludeEliminated;
  const allowed=id=>fits(id)&&(!hide||!g.eliminated?.includes(g.players[id].team));
  return queue?.find(allowed)??g.available.find(allowed)??
    // An enforced timeout cannot stall if only hidden clubs remain.
    (forced?g.available.find(fits):undefined);
}
export function pointValue(g,id){
  if(!eligible(g,id))return 0;
  const match=schedule(g,id);
  if(!match||match.status==='scheduled') return null;
  const value=g.live?.points?.[id];
  if(Number.isFinite(value))return Math.round(value*100);
  return match.complete ? 0 : null;
}
export function lineScore(g,t){
  const points=t.line.map(id=>pointValue(g,id));
  return {line:t.line.slice(),points,total:points.reduce((s,p)=>s+(p??0),0)};
}
export function withLive(g){
  if(g.phase!=='week'||!g.live?.games?.some(x=>x.status!=='scheduled'))return g;
  const managers=g.managers.map(m=>({...m})), scores=managers.map(m=>lineScore(g,m));
  tally({...g,managers},scores);
  return {...g,managers};
}
export function tally(g,scores){
  for(const [i,m] of g.managers.entries()){
    const them=opponent(g,i,g.week), n=scores[i].total;
    if(them!==null)m[n===scores[them].total?'t':n>scores[them].total?'w':'l']++;
    m.total+=n; m.best=m.best===null?n:Math.max(m.best,n);
  }
}
export function standings(g) {
  const {order}=draftPlan(g,false);
  const pct = m => (m.w + 0.5*m.t)/(m.w + m.l + m.t) || (m.w + m.l + m.t ? 0 : .5);
  return g.managers.map((m,seat)=>({ ...m,seat,pct:pct(m) })).sort((a,b)=>
    (g.config.method==='record' ? b.pct-a.pct : 0) || b.total-a.total || (b.best??0)-(a.best??0) ||
    order.indexOf(b.seat)-order.indexOf(a.seat));
}
export function opponent(g,seat,week){
  const n=g.managers.length;
  const size=n+(n%2), ring=Array.from({length:size},(_,i)=>i);
  for(let i=0;i<(week-g.config.week)%(size-1);i++) ring.splice(1,0,ring.pop());
  const other=ring[size-1-ring.indexOf(seat)];
  return other===n ? null : other;
}

export const managerLimit=32;
export const playoffCuts=[2,4,8,16];

// Size for any 14 qualifying clubs, even before the field is confirmed.
export function playoffCapacity(players,spec){
  const teams=new Map();
  for(const p of Object.values(players)){
    if(allowsPosition(spec,p.position))teams.set(p.team,(teams.get(p.team)||0)+1);
  }
  return Math.floor([...teams.values()].sort((a,b)=>a-b).slice(0,14).reduce((n,x)=>n+x,0)/16);
}

// Reserve the dedicated slots, then share the remaining supply for K/DEF Flex.
export function specialistSupply(spec,players){
  const {K=0,DEF=0,KDEF=0}=spec;
  let kickers=0,defenses=0;
  for(const p of Object.values(players)){
    if(p.position==='K')kickers++;
    if(p.position==='DEF')defenses++;
  }
  const limit=Math.floor(Math.min(K?kickers/K:Infinity,DEF?defenses/DEF:Infinity,
    K+DEF+KDEF?(kickers+defenses)/(K+DEF+KDEF):Infinity));
  return {kickers,defenses,limit};
}

// A higher invitation limit is fine until someone tries to claim a seat
// the pool cannot support.
export function openingIssue(spec,players,joined){
  const count=Math.max(2,joined);
  const {kickers,defenses,limit}=specialistSupply(spec,players);
  if(limit<count){
    if(spec.K*count>kickers)return 'Only '+kickers+' kickers are available for '+count+' managers. Reduce K slots or try K/DEF Flex.';
    if(spec.DEF*count>defenses)return 'Only '+defenses+' defenses are available for '+count+' managers. Reduce DEF slots or try K/DEF Flex.';
    return 'There are '+kickers+' kickers and '+defenses+' defenses for '+count+' managers. Reduce K, DEF or K/DEF Flex slots.';
  }
  const pool=Object.values(players).filter(p=>allowsPosition(spec,p.position));
  if(rosterSize(spec)*count>pool.length)
    return 'With '+count+' managers, reduce the regular season roster to '+Math.floor(pool.length/count)+' players or fewer.';
  if(!canFill(spec,Array.from({length:count},()=>[]),pool.map(p=>p.id),players))
    return 'There aren’t enough players at those positions for the managers who joined. Try fewer slots or more superflex.';
  return '';
}

// Lobby seat numbers also identify the saved credentials. Only the unclaimed
// suffix can be dropped. Keep all historical seats once a draft has started.
export function lobbyMembers(game) {
  if(game.phase!=='lobby')return game.managers;
  const first=game.managers.findIndex(m=>m.bot);
  if(first<0)return game.managers;
  if(game.managers.slice(first).some(m=>!m.bot))throw Error('Inconsistent lobby seats.');
  return game.managers.slice(0,first);
}
