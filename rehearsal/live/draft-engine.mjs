// Commissioner controls shared by the two Playoff Push drafts. The server
// checks seat access and NFL deadlines before dispatching these commands.
import {draftPlan,lobbyMembers,pickSeconds,ranked,canQueue,queuePool,queueLimit} from './field.mjs';
import {activeMs,clockEnd,slowSeconds,validQuietHours} from '../../packages/domain/src/draft-time.mjs';

function check(ok,why){
  if(!ok)throw Object.assign(new Error(why),{public:true});
}
function save(g,plan){
  g.draftPlans??={};
  g.draftPlans[g.field?'playoff':'opening']=plan;
}

export function checkMeeting(time,deadline){
  check(time===null||time<deadline,'Move or clear the scheduled draft time before choosing this kickoff.');
}
function setPlayoffOrder(plan,rule,count){
  check(rule==='standings'||rule==='reverse'||(Array.isArray(rule)&&rule.length===count&&
    Array.from({length:count},(_,i)=>i+1).every(seed=>rule.includes(seed))),
    'Choose standings, reverse standings or include each qualifying seed once.');
  if(rule==='standings')delete plan.playoffOrder;
  else plan.playoffOrder=Array.isArray(rule)?[...rule]:rule;
}
export function planPlayoffOrder(g,action){
  check(g.phase==='week','Playoff priority can only change during qualification. Refresh your league.');
  check(Object.keys(action).every(k=>['type','period','playoffOrder'].includes(k)),'Only the playoff draft order can change.');
  // Keep the opening order, clock, meeting, and picks exactly as committed.
  const plan={...(g.draftPlans?.opening??draftPlan(g,false))};
  setPlayoffOrder(plan,action.playoffOrder,g.config.advance);
  save(g,plan);
}
export function planDraft(g,input,now,deadline){
  const members=g.field?g.finalists:lobbyMembers(g).map((_,i)=>i);
  check(input && typeof input==='object' && !Array.isArray(input) &&
    Object.keys(input).every(k=>['style','order','seconds','scheduledAt','quietHours','autopick'].includes(k)||(!g.field&&k==='playoffOrder')),
    'Review the draft settings.');
  const {style,order,scheduledAt,seconds,autopick=false,quietHours}=input;
  check(style==='snake'||style==='linear','Choose snake or linear draft order.');
  check(Array.isArray(order) && order.length===members.length && members.every(i=>order.includes(i)),
    'Include every participating manager exactly once. Refresh if someone just joined.');
  check(pickSeconds.includes(seconds),'Choose a valid pick clock.');
  check(typeof autopick==='boolean'&&(!autopick||seconds===0),'Autopick does not use a pick clock.');
  check(quietHours===undefined||slowSeconds.includes(seconds)&&validQuietHours(quietHours),
    'Choose different pause and resume times and a time zone for a slow draft.');
  check(scheduledAt===null||Number.isSafeInteger(scheduledAt)&&scheduledAt>now&&scheduledAt<deadline,
    'Choose a future draft time before the first NFL kickoff or clear the time.');
  const plan={style,order:[...order],scheduledAt,seconds};
  if(autopick)plan.autopick=true;
  if(quietHours)plan.quietHours={...quietHours};
  if(!g.field){
    // Older clients editing an opening draft can omit the playoff preference.
    const rule=Object.hasOwn(input,'playoffOrder')?input.playoffOrder:draftPlan(g).playoffOrder??'standings';
    setPlayoffOrder(plan,rule,g.config.advance);
  }
  save(g,plan);
  if(!g.field){
    g.config.style=style;
    if(g.draftPlans.playoff)g.draftPlans.playoff.style=style;
  }
}
export const drafting=g=>g.phase==='draft'||g.phase==='supplemental';
export const turnExpired=(g,now)=>drafting(g)&&!g.paused&&g.pickDeadline!=null&&now>=g.pickDeadline;

// A view contains at most the viewer's queue, never the storage map or a
// count of private edits. This projection also runs on feed-failure views.
export function redactQueues(g,seat,source=g){
  const own=source.draftQueues?.[seat];
  delete g.draftQueues;
  delete g.queueWrites;
  delete g.queue;
  if(own?.length&&canQueue(g,seat))g.queue=[...own];
  return g;
}

export function saveQueue(g,seat,action,catalog=g){
  check(canQueue(g,seat),'No draft turns remain for this manager.');
  check(Object.keys(action).every(key=>['type','assetIds','expectedQueue'].includes(key)),
    'You can only edit your own draft queue.');
  const {assetIds,expectedQueue}=action;
  const saved=g.draftQueues?.[seat]??[];
  check(Array.isArray(expectedQueue)&&saved.length===expectedQueue.length&&saved.every((id,i)=>expectedQueue[i]===id),
    'Your queue changed. Review the latest order before editing.');
  check(Array.isArray(assetIds)&&assetIds.length<=queueLimit,'Queue up to '+queueLimit+' players.');
  const available=new Set(queuePool(catalog));
  // An old lobby may be showing a refreshed preview while the stored pool
  // remains intact. Keep missing entries editable until the real draft.
  if(g.phase==='lobby')for(const id of saved)available.add(id);
  check(new Set(assetIds).size===assetIds.length&&assetIds.every(id=>available.has(id)),
    'Choose each available player only once.');
  if(assetIds.length)(g.draftQueues??={})[seat]=[...assetIds];
  else if(g.draftQueues)delete g.draftQueues[seat];
}

// Preserve relative priority across a roster rule change or NFL feed refresh.
export function trimQueues(g,available){
  if(!g.draftQueues)return;
  const valid=new Set(available??queuePool(g));
  for(const [seat,ids] of Object.entries(g.draftQueues)){
    g.draftQueues[seat]=ids.filter(id=>valid.has(id));
  }
}

export function clearClock(g){
  g.paused=false;
  g.pickDeadline=null;
  g.remainingMs=null;
}
export function runClock(g,now){
  const plan=draftPlan(g);
  const duration=g.remainingMs??plan.seconds*1000;
  clearClock(g);
  if(drafting(g)&&plan.seconds)g.pickDeadline=Math.min(clockEnd(now,duration,plan.quietHours),g.deadline);
}

function record(g,at,message){
  const name=g.field?'Playoff draft':'Opening draft';
  (g.draftLog??=[]).push({at,text:name+' · '+message});
}
function undo(g,reason,now){
  const last=g.picks.at(-1);
  check(last,'There are no picks to undo.');
  check(typeof reason==='string'&&reason.trim()&&reason.length<=160&&!reason.includes('\0'),
    'Give the league a reason for this undo in 160 characters or fewer.');
  const owner=last.team===undefined?g.managers[last.seat]:g.teams[last.team];
  check(owner.roster.at(-1)===last.id,'The latest pick does not match its roster.');
  owner.roster.pop();
  // Reinsert in rank order without restoring dropped players from an older
  // NFL pool, held keepers or any other unavailable players.
  const available=new Set([...g.available,last.id]);
  g.available=ranked(g).filter(id=>available.has(id));
  check(g.available.length===available.size,'The original player pool could not be restored.');
  g.remainingMs=draftPlan(g).seconds*1000||null;
  record(g,now,'Pick '+g.picks.length+' undone · '+g.players[last.id].name+' · '+g.managers[last.seat].name+
    ' · '+reason.trim().replace(/\s+/g,' '));
  g.picks.pop();
}
export function clockControl(g,action,now){
  if(action.type==='pause'){
    check(!g.paused,'The draft is already paused.');
    g.paused=true;
    g.remainingMs=g.pickDeadline==null?null:activeMs(now,g.pickDeadline,draftPlan(g).quietHours);
    g.pickDeadline=null;
    return;
  }
  check(g.paused,'Pause the draft first.');
  if(action.type==='undo')undo(g,action.reason,now);
  else if(action.type==='resume')runClock(g,now);
  else if(action.type==='timer'){
    const {seconds}=action;
    check(pickSeconds.includes(seconds),'Choose a valid pick clock.');
    const plan=draftPlan(g);
    if(seconds===plan.seconds)return;
    if(!slowSeconds.includes(seconds))delete plan.quietHours;
    save(g,{...plan,seconds});
    g.remainingMs=seconds*1000||null;
  }
}

export function resetDraft(g,action,now,deadline,emptyManager){
  const playoff=!!g.field;
  check(playoff?(g.phase==='supplemental'||g.phase==='playoff')&&g.round===0&&!g.history.length:
    (g.phase==='draft'||g.phase==='week')&&!g.weeks.length,'Only the current draft can reset before kickoff.');
  check(action.confirm===true&&action.pickCount===g.picks.length,
    'Review the current picks and confirm the draft reset.');
  check(now<g.deadline&&now<deadline,'The draft can no longer reset after kickoff.');
  record(g,now,'Reset by the commissioner · '+g.picks.length+' picks cleared');
  clearClock(g);
  delete g.draftQueues;
  if(playoff){
    // The opening results and each finalist's chosen keeper destinations
    // belong to the cut. Discard only post-cut picks and roster assignments.
    g.phase='cut';
    g.deadline=null;
    g.picks=g.openingPicks;
    g.turns=g.picks.map(({seat,round})=>({seat,round}));
    g.available=[];
    delete g.openingPicks;
    delete g.reserved;
    delete g.shortHanded;
    for(const team of g.teams){ team.roster=[];team.line=[]; }
  }else{
    g.phase='lobby';
    g.deadline=deadline;
    g.turns=[];g.picks=[];
    delete g.available;
    delete g.waiverState;
    const members=lobbyMembers(g);
    const count=g.config.maxManagers??g.config.count;
    g.config.maxManagers=g.config.count=count;
    g.managers=Array.from({length:count},(_,i)=>i<members.length?{...members[i],roster:[],line:[]}:emptyManager(i));
    if(g.draftPlans?.opening)g.draftPlans.opening.order=g.draftPlans.opening.order.filter(i=>i<members.length);
  }
}
