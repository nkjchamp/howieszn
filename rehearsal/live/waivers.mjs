import {defaultWaivers, normalizeWaivers} from '../../packages/domain/src/acquisition.mjs';
export {defaultWaivers, normalizeWaivers};
import {draftPlan, schedule} from './field.mjs';
import {allowsPosition, canFill, fitLine, rosterSpec} from './roster.mjs';

export function waiverRules(g) {
  if (g.config.waivers) return g.config.waivers;
  const rules = defaultWaivers();
  // A saved league that has already drafted must explicitly opt in.
  if (g.phase!=='lobby') rules.mode='off';
  return rules;
}

function check(ok, message) {
  if (!ok) throw Object.assign(new Error(message), {public:true});
}

const HOUR = 3600000;
const DAY = 24*HOUR;
const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/New_York', hourCycle:'h23', hour:'numeric', month:'numeric', day:'numeric', year:'numeric',
});

// Calendar dates are represented by UTC midnight of the Eastern calendar day.
// This keeps waiver runs independent of the server's and each manager's zones.
function localDate(time) {
  const fields = Object.fromEntries(eastern.formatToParts(time).map(p => [p.type,Number(p.value)]));
  return {day:Date.UTC(fields.year,fields.month-1,fields.day), hour:fields.hour};
}
function runOn(day,hour) {
  // In November use the first occurrence of 1 a.m. In March run a missing
  // 2 a.m. window at the next actual hour, exactly once.
  const early=day+(hour+4)*HOUR;
  return localDate(early).hour===hour ? early : early+HOUR;
}
function nextRun(now,hour) {
  const {day}=localDate(now);
  const today=runOn(day,hour);
  return today>now ? today : runOn(day+DAY,hour);
}
function gameClear(games,rules) {
  if (!games?.length) return 0;
  const last=Math.max(...games.map(m=>m.startsAt));
  if (!Number.isFinite(last)) return 0;
  const {day}=localDate(last);
  const days=(rules.clearDay-new Date(day).getUTCDay()+7)%7;
  const run=runOn(day+days*DAY,rules.hour);
  return run>last ? run : nextRun(last,rules.hour);
}

function openingState(g) {
  return {priority:draftPlan(g,false).order.reverse(), spent:g.managers.map(()=>0),
    adds:{}, holds:{}, claims:[], history:[]};
}

const visible = (event,seat) => !event.reason || event.seat===seat;

// Only apply to the response clone. A commissioner has the same visibility as
// any other manager. Rejected bids, drop choices and target IDs stay private.
export function redactWaivers(g,seat) {
  const state=g.waiverState;
  if (state) {
    state.claims=state.claims.filter(c=>c.seat===seat);
    state.history=state.history.filter(item=>visible(item,seat));
    if (!state.claims.length && !state.history.length) delete g.waiverState;
  }
  return g;
}

export function hasDueWaivers(g,now) {
  return g.phase==='week' && !g.field && !!g.waiverState?.claims.some(c=>c.week<=g.week && c.at<=now);
}

const held = reason => ({status:'locked',reason});
const active = g => g.phase==='week' && !g.field;
const fresh = (g,now) => g.live?.period===g.week && g.live.games?.length>0 && Math.abs(now-g.live.asOf)<180000;
const count = (state,seat,week) => state.adds[week]?.[seat]??0;
const capped = (rules,state,seat,week) => rules.limit>0 && count(state,seat,week)>=rules.limit;
const atKickoff = (match,now) => match.status!=='scheduled' || match.startsAt<=now;
const known = game => Number.isFinite(game?.startsAt) && ['scheduled','live','final'].includes(game.status);
function playersByOwner(g) {
  const owners = new Map();
  if (g.field) {
    for (const team of g.teams) {
      for (const id of g.phase==='cut' ? team.keepers : team.roster) owners.set(id,team.seat);
    }
  } else {
    g.managers.forEach((m,i)=>m.roster.forEach(id=>owners.set(id,i)));
  }
  return owners;
}

function canRelease(g,spec,seat,id,drop,at,week) {
  const roster=g.managers[seat].roster;
  if (!roster.includes(drop)) return false;
  if (week===g.week) {
    const game=schedule(g,drop);
    if (!known(game) || atKickoff(game,at)) return false;
  }
  return canFill(spec,[roster.map(p=>p===drop?id:p)],[],g.players);
}

// Construct once per screen or request. Both the browser and the server use
// the same rules for the price, drop options and effective scoring week.
export function market(g,seat,now=g.now) {
  const rules=waiverRules(g), state=g.waiverState??openingState(g);
  const spec=rosterSpec(g.config,!!g.field), owners=playersByOwner(g);
  const run=nextRun(now,rules.hour);
  const prior=g.weeks?.at(-1);
  const carry=prior?.week===g.week-1 ? gameClear(prior.games,rules) : 0;
  const rollover=g.week<18 ? gameClear(g.live?.games,rules) : 0;
  const balance=rules.budget-(state.spent[seat]??0);
  const priority=state.priority.indexOf(seat)+1;
  const adds=count(state,seat,g.week);
  const claims=state.claims.filter(c=>c.seat===seat);
  const history=state.history.filter(item=>visible(item,seat));
  function availability(id) {
    if (owners.has(id)) return {status:'owned',owner:owners.get(id)};
    if (!active(g)) return held(g.field?'Pickups ended after Week 18.':'Pickups open after the draft.');
    if (rules.mode==='off') return held('Pickups are off for this league.');
    if (typeof id!=='string' || !Object.hasOwn(g.players,id) || !allowsPosition(spec,g.players[id].position))
      return held('This position is unavailable in your league.');
    const game=schedule(g,id);
    if (!fresh(g,now) || !known(game)) return held('Waiting for the NFL schedule.');
    const locked=atKickoff(game,now);
    const hold=state.holds[id];
    const until=Math.max(hold?.at??0,carry);
    const waivers=rules.mode!=='free' && (rules.continuous || until>now || locked);
    let week=g.week;
    let at=waivers ? Math.max(run,until) : now;
    if (locked || at>=game.startsAt) {
      if (!waivers || g.week>=18) return held(locked?'Locked at kickoff.':'Waivers clear after kickoff.');
      if (!rollover || now>=rollover) return held('Waiting for the next scoring week.');
      at=Math.max(at,rollover);
      week++;
    }
    if (hold?.seat===seat && hold.at>now) return held('You can reclaim your drop after waivers clear.');
    if (capped(rules,state,seat,week)) return held('Weekly pickup limit reached.');
    if (waivers && rules.mode==='fab' && balance<rules.minimum) return held('Below the minimum bid.');
    return waivers ? {status:'waiver',at,week} : {status:'free',week};
  }
  function dropOptions(id) {
    const {status,at,week}=availability(id);
    if (status!=='waiver' && status!=='free') return [];
    return g.managers[seat].roster.filter(drop=>canRelease(g,spec,seat,id,drop,at??now,week));
  }
  return {rules,balance,priority,adds,claims,history,nextRun:run,availability,dropOptions};
}

function unsuccessful(state,claim,now,reason) {
  state.history.unshift({...claim,at:now,reason});
}

function acquire(g,state,spec,rules,claim,now,isWaiver) {
  const {seat,id,drop,bid,week}=claim;
  const manager=g.managers[seat];
  manager.roster[manager.roster.indexOf(drop)]=id;
  if (manager.line.includes(drop)) {
    // Preserve every other starter, especially starters whose games have
    // already kicked off. Never pick a replacement from the manager's bench.
    const replacement=manager.line.map(p=>p===drop ? id : p);
    manager.line=fitLine(spec,replacement,g.players) ? replacement : manager.line.filter(p=>p!==drop);
  }

  state.spent[seat]+=bid;
  const adds=state.adds[week]??=g.managers.map(()=>0);
  adds[seat]++;
  if (isWaiver) {
    state.priority.splice(state.priority.indexOf(seat),1);
    state.priority.push(seat);
  }
  delete state.holds[id];
  if (rules.mode!=='free' && (rules.days || rules.continuous)) {
    // A one-day hold lasts at least 24 hours, even over a DST transition.
    let at=nextRun(now+rules.days*DAY-(rules.days ? 1 : 0),rules.hour);
    // If the first run falls after this player's kickoff, the game window
    // is also part of the original hold for the dropping manager.
    if (g.week<18 && at>=schedule(g,drop).startsAt) at=Math.max(at,gameClear(g.live.games,rules));
    state.holds[drop]={seat,at};
  }
  // Also cancel later-window backups before the released athlete might
  // rejoin. A new acquisition can never reactivate an old drop instruction.
  state.claims=state.claims.filter(other=>{
    const lost=other.id===id;
    if (!lost && (other.seat!==seat || other.drop!==drop)) return true;
    unsuccessful(state,other,now,lost ? 'Another manager won this player.' : 'Your drop was already released.');
    return false;
  });
  state.history.unshift({...claim,at:now,kind:isWaiver?'waiver':'free'});
}

// Mutates a canonical, revision-checked game only. The seat and time come
// from the server, never from claim data submitted by the client.
export function applyWaiver(g,seat,action,now) {
  check(active(g) && action?.period===g.week, 'Pickups are only available in the current regular-season week.');
  check(Number.isInteger(seat) && g.managers[seat] && !g.managers[seat].bot, 'Choose your own roster.');
  check(!hasDueWaivers(g,now), 'Waivers are processing. Refresh before changing your claims.');
  const {type,id,drop,bid}=action;
  const input=type==='move-claim' ? ['to'] : type==='cancel-claim' ? [] :
    type==='claim-player' ? ['drop','bid','at','targetWeek'] : ['drop','bid'];
  check(typeof id==='string' && Object.keys(action).every(k=>['id','type','period',...input].includes(k)),
    'Review the pickup details.');
  const state=g.waiverState??openingState(g);
  const own=state.claims.filter(c=>c.seat===seat);
  const claim=own.find(c=>c.id===id);
  if (type==='cancel-claim' || type==='move-claim') {
    check(claim,'This claim is no longer pending.');
    check(now<claim.at,'This waiver window has closed.');
    if (type==='cancel-claim') state.claims.splice(state.claims.indexOf(claim),1);
    else {
      check(Number.isInteger(action.to) && action.to>=0 && action.to<own.length, 'Choose a valid claim position.');
      own.splice(own.indexOf(claim),1);
      own.splice(action.to,0,claim);
      let i=0;
      state.claims=state.claims.map(c=>c.seat===seat ? own[i++] : c);
    }
    return;
  }

  check(type==='add-player' || type==='claim-player', 'Choose an available pickup action.');
  const {rules,balance,availability,dropOptions}=market(g,seat,now);
  const offer=availability(id);
  const waiver=type==='claim-player';
  check(offer.status===(waiver?'waiver':'free'), offer.reason??'Availability changed. Review this player again.');
  if (waiver) check((action.at===undefined || action.at===offer.at) &&
    (action.targetWeek===undefined || action.targetWeek===offer.week), 'Waiver window changed. Review your claim again.');
  check(dropOptions(id).includes(drop), 'Choose an unlocked drop that keeps all required positions covered.');
  const fab=waiver && rules.mode==='fab';
  if (fab) check(Number.isInteger(bid) && bid>=rules.minimum && bid<=balance,
    'Enter a whole bid from '+rules.minimum+' to '+balance+'.');
  else check(bid===undefined || bid===0,'This move does not take a bid.');
  const proposed={seat,id,drop,bid:fab ? bid : 0,week:offer.week,at:offer.at??now};
  if (waiver) {
    check(claim || own.length<32, 'Keep at most 32 pending claims. Cancel one before adding another.');
    if (claim) state.claims[state.claims.indexOf(claim)]=proposed;
    else state.claims.push(proposed);
  } else acquire(g,state,rosterSpec(g.config),rules,proposed,now,false);
  g.waiverState=state;
}

// Select again after each award. A winner goes behind every other manager.
// Within an equal bid and the same manager's priority, keep their custom order.
function nextClaim(state,week,now) {
  const ranks=new Map(state.priority.map((seat,i)=>[seat,i]));
  let first;
  for (const c of state.claims) {
    if (c.week>week || c.at>now) continue;
    if (!first || c.at<first.at || c.at===first.at &&
      (c.bid>first.bid || c.bid===first.bid && ranks.get(c.seat)<ranks.get(first.seat))) first=c;
  }
  return first;
}

function denied(g,state,spec,rules,claim,now) {
  const {seat,id,drop,bid,week}=claim;
  if (week!==g.week) return 'The scoring week ended.';
  if (rules.mode!=='fab' && rules.mode!=='rolling') return 'Waivers are closed.';
  if (g.managers.some(m=>m.roster.includes(id))) return 'This player is already rostered.';
  if (capped(rules,state,seat,week)) return 'Weekly pickup limit reached.';
  if (bid>rules.budget-state.spent[seat]) return 'Insufficient FAB after another claim.';
  if (!g.managers[seat].roster.includes(drop)) return 'Your drop was already released.';
  const target=schedule(g,id), release=schedule(g,drop);
  if (!known(target) || !known(release)) return 'Game time unavailable.';
  if (atKickoff(target,now) || atKickoff(release,now)) return 'A player locked before waivers could run.';
  if (!canRelease(g,spec,seat,id,drop,now,week)) return 'The roster no longer covers every position.';
}

// Use a fresh schedule and the actual processing time, even on the first
// request after a long disconnect. Never backdate a lineup change.
export function processWaivers(g,now) {
  if (!hasDueWaivers(g,now) || !fresh(g,now)) return false;
  const state=g.waiverState, spec=rosterSpec(g.config), rules=waiverRules(g);
  let claim;
  while ((claim=nextClaim(state,g.week,now))) {
    state.claims.splice(state.claims.indexOf(claim),1);
    const reason=denied(g,state,spec,rules,claim,now);
    if (reason) unsuccessful(state,claim,now,reason);
    else acquire(g,state,spec,rules,claim,now,true);
  }
  return true;
}

export function closeWaivers(g,now) {
  const state=g.waiverState;
  if (!state) return;
  for (const c of state.claims) unsuccessful(state,c,now,'Regular season complete.');
  state.claims=[];
  state.holds={};
}
