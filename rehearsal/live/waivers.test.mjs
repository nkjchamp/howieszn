import assert from 'node:assert/strict';
import test from 'node:test';
import {handlers} from './game.mjs';
import {applyWaiver, closeWaivers, defaultWaivers, hasDueWaivers, market, normalizeWaivers,
  processWaivers, redactWaivers, waiverRules} from './waivers.mjs';

const hour=3600000;
const day=24*hour;
const kickoff=Date.parse('2027-01-03T13:00:00-05:00');
const before=Date.parse('2026-12-30T08:30:00-05:00');
const daily=Date.parse('2026-12-31T03:00:00-05:00');
const wednesday=Date.parse('2027-01-06T03:00:00-05:00');

function tick(g,now) {
  g.now=now;
  g.live.asOf=now;
  return now;
}
function fixture(rules={}) {
  const managers=[0,1,2].map(i=>({
    name:'M'+i, roster:['rb'+i,'wr'+i,'te'+i], line:['rb'+i,'wr'+i],
  }));
  const entries=Array.from({length:10},(_,i)=>['RB','WR','TE','QB','K','DEF'].map(position=>{
    const id=position.toLowerCase()+i;
    return [id,{id,position,name:id,team:i%2?'SEA':'SF'}];
  })).flat();
  const players=Object.fromEntries(entries);
  const games=[
    {home:'SF',away:'ATL',startsAt:kickoff,status:'scheduled'},
    {home:'SEA',away:'CHI',startsAt:kickoff+31*hour,status:'scheduled'},
  ];
  return {
    players, managers, config:{waivers:normalizeWaivers(rules),roster:{RB:1,WR:1,BN:1}},
    draftPlans:{opening:{order:[1,0,2]}}, picks:[{seat:0,id:'rb0'}], weeks:[], phase:'week',week:17,
    live:{period:17,asOf:before,games}, now:before,
  };
}

function advance(g,now) {
  g.weeks.push({week:g.week,games:structuredClone(g.live.games),results:[{line:g.managers[0].line.slice()}]});
  g.week++;
  g.live.period=g.week;
  for (const game of g.live.games) { game.startsAt+=7*day;game.status='scheduled'; }
  tick(g,now);
}
const act=(g,seat,action)=>applyWaiver(g,seat,{period:g.week,...action},g.now);
const add=(g,seat,id,drop)=>act(g,seat,{type:'add-player',id,drop});
const claim=(g,seat,id,drop,bid=0)=>act(g,seat,{type:'claim-player',id,drop,bid});
const cancel=(g,seat,id)=>act(g,seat,{type:'cancel-claim',id});
const move=(g,seat,id,to)=>act(g,seat,{type:'move-claim',id,to});
const view=(g,seat)=>redactWaivers(structuredClone(g),seat);
const settle=(g,now)=>processWaivers(g,tick(g,now));

test('a league download retains awards but omits even the exporting manager’s pending and failed bids',()=>{
  const g=fixture({continuous:true});
  claim(g,0,'rb5','rb0',7);
  claim(g,1,'rb5','rb1',17);
  settle(g,daily);
  claim(g,0,'rb6','rb0',26);
  const personal=view(g,0);
  const record=view(personal,null);
  assert.equal(record.waiverState.claims.length,0);
  assert.deepEqual(record.waiverState.history.map(h=>h.bid),[17]);
  assert.equal(personal.waiverState.claims[0].bid,26);
  assert.ok(personal.waiverState.history.some(h=>h.bid===7));
});

test('new leagues, older games and commissioner limits',()=>{
  const g=fixture();
  delete g.config.waivers;
  assert.equal(waiverRules(g).mode,'off');
  assert.throws(()=>add(g,0,'rb4','rb0'),/off/);
  g.phase='lobby';
  assert.deepEqual(waiverRules(g),defaultWaivers());
  assert.equal(market(g,0).availability('rb4').status,'locked');
  const custom={mode:'rolling',budget:50,minimum:1,days:7,hour:23,continuous:true,limit:3,clearDay:2};
  assert.deepEqual(normalizeWaivers(custom),custom);
  for (const bad of [null,[],false,{mode:'cash'},{mode:'off',continuous:0},{hour:24},{hour:1.5},
    {limit:-1},{limit:101},{budget:0},{budget:10001},{budget:30,minimum:31},{minimum:-1},{days:8},
    {clearDay:5},{admin:true},JSON.parse('{"__proto__":true}')]) {
    assert.throws(()=>normalizeWaivers(bad),{public:true});
  }
});

test('ordinary pickup exchanges one eligible player and keeps opening picks, opponents and priorities',()=>{
  const g=fixture({limit:1});
  const original=structuredClone(g);
  const m=market(g,0);
  assert.equal(m.balance,100);
  assert.equal(m.priority,2);
  assert.equal(m.adds,0);
  assert.deepEqual(m.availability('rb1'),{status:'owned',owner:1});
  assert.deepEqual(m.availability('rb4'),{status:'free',week:17});
  assert.deepEqual(m.dropOptions('rb4'),['rb0','te0']);
  assert.equal(m.availability('def9').status,'locked');
  assert.throws(()=>add(g,0,'rb4','wr0'),/required positions/);
  assert.throws(()=>add(g,0,'rb4','rb1'),/unlocked drop/);
  assert.throws(()=>add(g,0,'rb1','rb0'),/Availability/);
  assert.throws(()=>add(g,0,'__proto__','rb0'),/position/);
  assert.throws(()=>claim(g,0,'rb4','te0'),/Availability/);
  assert.throws(()=>act(g,0,{type:'add-player',id:'rb4',drop:'te0',bid:4}),/bid/);
  assert.throws(()=>act(g,0,{type:'add-player',id:'rb4',drop:'te0',seat:1}),/details/);
  assert.throws(()=>act(g,0,{type:'add-player',id:'rb4',drop:'te0',period:18}),/week/);
  assert.deepEqual(g,original);
  add(g,0,'rb4','rb0');
  assert.deepEqual(g.managers[0].line,['rb4','wr0']);
  assert.deepEqual(g.managers[0].roster,['rb4','wr0','te0']);
  assert.deepEqual(g.managers.slice(1),original.managers.slice(1));
  assert.deepEqual(g.picks,original.picks);
  assert.equal(market(g,0).adds,1);
  assert.equal(market(g,0).priority,2);
  assert.equal(market(g,0).balance,100);
  assert.deepEqual(view(g,2).waiverState.history,[{seat:0,id:'rb4',drop:'rb0',bid:0,at:before,week:17,kind:'free'}]);
  assert.throws(()=>add(g,1,'rb4','rb1'),/Availability/);
  assert.throws(()=>add(g,0,'rb6','rb4'),/limit/);
});

test('a new bench player cannot dislodge a starter or auto-promote a reserve',()=>{
  const g=fixture({mode:'free'});
  add(g,0,'rb4','te0');
  assert.deepEqual(g.managers[0].line,['rb0','wr0']);
  assert.equal(market(g,1).availability('te0').status,'free');
  add(g,0,'wr5','rb0');
  assert.deepEqual(g.managers[0].line,['wr0']);
  assert.deepEqual(g.managers[0].roster,['wr5','wr0','rb4']);
  tick(g,kickoff);
  assert.equal(market(g,1).availability('rb0').status,'locked');
  assert.throws(()=>add(g,2,'rb7','rb2'),/unlocked drop/);
});

test('K, DEF and K/DEF flex use the same roster constraints and kickoff checks',()=>{
  const g=fixture();
  g.config.roster={WR:1,KDEF:1,BN:1};
  g.managers[0].roster[0]='k0';
  g.managers[0].line[0]='k0';
  assert.deepEqual(market(g,0).dropOptions('def9'),['k0','te0']);
  add(g,0,'def9','k0');
  assert.deepEqual(g.managers[0].line,['def9','wr0']);
  tick(g,kickoff);
  assert.deepEqual(market(g,0).dropOptions('k7'),['def9']);
});

test('drop holds use Eastern runs and block the dropping manager. Zero-day waivers release immediately',()=>{
  const g=fixture();
  add(g,0,'rb6','rb0');
  assert.match(market(g,0).availability('rb0').reason,/reclaim/);
  assert.throws(()=>claim(g,0,'rb0','rb6',20),/reclaim/);
  const clears=daily+day;
  assert.deepEqual(market(g,1).availability('rb0'),{status:'waiver',at:clears,week:17});
  assert.throws(()=>add(g,1,'rb0','rb1'),/Availability/);
  claim(g,1,'rb0','rb1',20);
  assert.equal(settle(g,clears-1),false);
  assert.equal(settle(g,clears),true);
  assert.equal(market(g,1).balance,80);
  assert.equal(market(g,1).history[0].kind,'waiver');
  assert.equal(market(g,1).priority,3);
  assert.equal(market(g,0).availability('rb0').owner,1);
  const noHold=fixture({days:0});
  add(noHold,0,'rb6','rb0');
  assert.deepEqual(market(noHold,1).availability('rb0'),{status:'free',week:17});
});

test('when a drop hold crosses kickoff, only another manager may claim in the first actual window',()=>{
  const g=fixture();
  tick(g,kickoff-hour);
  add(g,0,'rb3','rb0');
  tick(g,kickoff+2*day);
  assert.match(market(g,0).availability('rb0').reason,/reclaim/);
  assert.deepEqual(market(g,1).availability('rb0'),{status:'waiver',at:wednesday,week:18});
  advance(g,wednesday-hour);
  assert.match(market(g,0).availability('rb0').reason,/reclaim/);
  tick(g,wednesday);
  assert.equal(market(g,0).availability('rb0').status,'free');
});

test('blind FAB bids can be edited, canceled or moved only by their owner',()=>{
  const g=fixture({continuous:true,minimum:2,budget:30});
  const original=structuredClone(g);
  assert.throws(()=>add(g,1,'rb3','rb1'),/Availability/);
  for (const invalid of [0,-1,1,2.5,31,'30',null]) assert.throws(()=>claim(g,1,'rb3','rb1',invalid),/whole bid/);
  assert.deepEqual(g,original);
  claim(g,1,'rb3','rb1',5);
  claim(g,1,'wr4','wr1',10);
  claim(g,1,'rb3','te1',20);
  assert.deepEqual(market(g,1).claims.map(c=>[c.id,c.drop,c.bid]),[['rb3','te1',20],['wr4','wr1',10]]);
  assert.equal(market(g,1).balance,30);
  assert.deepEqual(view(g,0),original);
  assert.equal(view(g,2).waiverState,undefined);
  assert.throws(()=>cancel(g,0,'rb3'),/no longer pending/);
  assert.throws(()=>move(g,2,'wr4',0),/no longer pending/);
  assert.throws(()=>move(g,1,'rb3',2),/position/);
  move(g,1,'wr4',0);
  assert.deepEqual(view(g,1).waiverState.claims.map(c=>c.id),['wr4','rb3']);
  cancel(g,1,'rb3');
  assert.deepEqual(market(g,1).claims.map(c=>c.id),['wr4']);
  assert.throws(()=>cancel(g,1,'rb3'),/no longer pending/);
  const offer=market(g,1).availability('rb3');
  tick(g,daily);
  assert.throws(()=>cancel(g,1,'wr4'),/processing/);
  settle(g,daily);
  assert.throws(()=>act(g,1,{type:'claim-player',id:'rb3',drop:'rb1',bid:3,at:offer.at}),/window changed/);
});

test('highest bid wins, tied claims follow reverse opening order, only won bids cost FAB and winners rotate',()=>{
  const g=fixture({continuous:true,budget:50});
  claim(g,1,'wr3','wr1',25);
  claim(g,2,'wr3','wr2',20);
  claim(g,1,'rb3','rb1',10);
  claim(g,0,'rb3','rb0',10);
  claim(g,2,'rb3','rb2',10);
  claim(g,0,'rb4','rb0',5);
  claim(g,2,'rb4','te2',5);
  assert.equal(hasDueWaivers(g,daily-1),false);
  assert.equal(hasDueWaivers(g,daily),true);
  assert.equal(settle(g,daily),true);
  assert.deepEqual(g.managers.map(m=>m.roster),[['rb4','wr0','te0'],['rb1','wr3','te1'],['rb3','wr2','te2']]);
  assert.deepEqual(g.waiverState.priority,[1,2,0]);
  assert.deepEqual(g.managers.map((m,i)=>market(g,i).balance),[45,25,40]);
  assert.equal(view(g,0).waiverState.history.some(h=>h.bid===20),false);
  assert.equal(view(g,2).waiverState.history.some(h=>h.bid===20&&!!h.reason),true);
  assert.ok(view(g,0).waiverState.history.every(h=>!h.reason||h.seat===0));
  assert.equal(g.waiverState.claims.length,0);
  const saved=structuredClone(g);
  assert.equal(settle(g,daily),false);
  assert.deepEqual(g,saved);
});

test('claims can back one another up with the same drop or balance and never go negative',()=>{
  const g=fixture({continuous:true,budget:10});
  claim(g,0,'rb3','rb0',4);
  claim(g,0,'rb4','rb0',6);
  claim(g,0,'wr3','wr0',5);
  claim(g,2,'wr3','wr2',1);
  claim(g,0,'wr4','wr0',4);
  claim(g,1,'rb3','rb1',0);
  settle(g,daily);
  assert.deepEqual(g.managers[0].roster,['rb4','wr4','te0']);
  assert.deepEqual(g.managers[1].roster,['rb3','wr1','te1']);
  assert.deepEqual(g.managers[2].roster,['rb2','wr3','te2']);
  assert.equal(market(g,0).balance,0);
  assert.deepEqual(market(g,0).history.filter(h=>h.reason).map(h=>h.id),['wr3','rb3']);
  claim(g,0,'te3','te0',0);
  assert.throws(()=>claim(g,0,'te4','te0',1),/whole bid/);
});

test('rolling priority rotates after every award, respecting each manager’s custom order and weekly limit',()=>{
  const g=fixture({mode:'rolling',continuous:true,limit:1});
  assert.throws(()=>claim(g,2,'rb4','rb2',1),/bid/);
  claim(g,2,'rb3','rb2');
  claim(g,0,'rb4','rb0');
  claim(g,2,'rb4','rb2');
  claim(g,2,'wr5','wr2');
  claim(g,1,'wr5','wr1');
  move(g,2,'rb4',0);
  settle(g,daily);
  assert.equal(market(g,2).availability('rb4').owner,2);
  assert.equal(market(g,0).availability('wr5').owner,1);
  assert.ok(market(g,2).history.some(h=>h.reason&&h.id==='wr5'));
  assert.deepEqual(g.waiverState.priority,[0,2,1]);
  assert.equal(market(g,2).balance,100);
  assert.throws(()=>claim(g,2,'te9','te2'),/limit/);
});

test('claims wait through a schedule outage and fail safely when a kickoff was missed',()=>{
  const g=fixture({continuous:true});
  claim(g,0,'rb3','rb0',20);
  claim(g,1,'rb4','rb1',14);
  const old=structuredClone(g.live);
  g.live=null;
  assert.equal(processWaivers(g,daily),false);
  assert.match(market(g,2).availability('rb8').reason,/schedule/);
  g.live=old;
  assert.equal(processWaivers(g,daily),false);
  assert.equal(g.waiverState.claims.length,2);
  const original=structuredClone(g.managers);
  assert.equal(settle(g,kickoff),true);
  assert.deepEqual(g.managers,original);
  assert.equal(market(g,0).balance,100);
  assert.equal(market(g,1).balance,100);
  assert.ok(g.waiverState.history.every(c=>c.reason.includes('locked')));
  assert.deepEqual(market(g,2).history,[]);
});

test('a projected current-week pickup cannot plan to release an already locked player or miss the drop deadline',()=>{
  const g=fixture({continuous:true});
  tick(g,kickoff-hour);
  const m=market(g,0);
  assert.equal(m.availability('rb3').week,17);
  assert.deepEqual(m.dropOptions('rb3'),[]);
  assert.throws(()=>claim(g,0,'rb3','rb0',1),/unlocked/);
  assert.equal(m.availability('rb4').week,18);
  assert.deepEqual(m.dropOptions('rb4'),['rb0','te0']);
});

for (const clearDay of [2,3,4]) {
  test('kickoff claims use Week 18 and the configured game waiver day '+clearDay,()=>{
    const g=fixture({clearDay,limit:1});
    add(g,0,'te4','te0');
    const clear=wednesday+(clearDay-3)*day;
    tick(g,kickoff);
    assert.deepEqual(market(g,0).availability('rb4'),{status:'waiver',week:18,at:clear});
    claim(g,0,'rb4','rb0',9);
    const initial=structuredClone(g.managers);
    assert.equal(settle(g,clear),false);
    assert.deepEqual(g.managers,initial);
    assert.throws(()=>cancel(g,0,'rb4'),/window has closed/);
    advance(g,clear+1);
    const posted=structuredClone(g.weeks);
    assert.equal(market(g,0).adds,0);
    assert.equal(settle(g,clear+1),true);
    assert.deepEqual(g.weeks,posted);
    assert.equal(market(g,0).adds,1);
    assert.equal(market(g,0).balance,91);
    assert.deepEqual(g.managers[0].line,['rb4','wr0']);
    assert.equal(market(g,1).availability('rb6').status,'free');
    tick(g,kickoff+7*day);
    assert.equal(market(g,1).availability('rb6').status,'locked');
  });
}

test('early Week 18 post keeps undrafted players on waivers. A Week 18-only league starts clean',()=>{
  const g=fixture();
  tick(g,kickoff);
  claim(g,0,'rb4','rb0',3);
  advance(g,wednesday-hour);
  assert.deepEqual(market(g,1).availability('rb4'),{status:'waiver',at:wednesday,week:18});
  claim(g,1,'rb4','rb1',4);
  assert.throws(()=>add(g,2,'rb6','rb2'),/Availability/);
  settle(g,wednesday);
  assert.equal(market(g,2).availability('rb4').owner,1);
  assert.equal(market(g,2).availability('rb6').status,'free');

  const fresh=fixture();
  advance(fresh,wednesday-hour);
  fresh.weeks=[];
  assert.equal(market(fresh,0).availability('rb4').status,'free');
});

test('postseason closes unresolved claims, keeps receipts and never mutates old rosters',()=>{
  const g=fixture({continuous:true});
  advance(g,wednesday);
  claim(g,2,'rb4','rb2',5);
  const old=structuredClone(g.managers);
  g.field=['SF','SEA'];
  g.phase='cut';
  g.teams=g.managers.map((m,seat)=>({seat,keepers:m.roster,roster:[]}));
  closeWaivers(g,wednesday+day);
  assert.deepEqual(g.managers,old);
  assert.equal(hasDueWaivers(g,wednesday+day),false);
  assert.equal(market(g,2).availability('rb2').owner,2);
  assert.equal(market(g,2).availability('rb4').status,'locked');
  assert.equal(market(g,1).history.length,0);
  assert.match(market(g,2).history[0].reason,/complete/);
  assert.throws(()=>claim(g,2,'rb4','rb2',5),/regular-season/);
});

test('daily runs stay at the Eastern calendar hour across US daylight transitions',()=>{
  const g=fixture({hour:2});
  tick(g,Date.parse('2027-03-13T15:00:00-05:00'));
  assert.equal(market(g,0).nextRun,Date.parse('2027-03-14T03:00:00-04:00'));
  g.config.waivers.hour=1;
  tick(g,Date.parse('2027-11-06T17:00:00-04:00'));
  assert.equal(market(g,0).nextRun,Date.parse('2027-11-07T01:00:00-04:00'));
  tick(g,Date.parse('2027-11-07T01:10:00-04:00'));
  assert.equal(market(g,0).nextRun,Date.parse('2027-11-08T01:00:00-05:00'));
});

test('a pickup scores, a game waiver updates the next week and only the latest roster becomes keepers',async()=>{
  const clubs=Array.from({length:32},(_,i)=>'club'+i);
  const pool=Array.from({length:512},(_,i)=>({
    id:'espn-'+i,name:'Player '+i,team:clubs[i%32],position:i%2?'WR':'RB',rank:i,
  }));
  let now=before;
  const first='espn-132',second='espn-164';
  const api=handlers({
    async fetchPool(){return pool;},
    async fetchField(){return {teams:clubs.slice(0,14),byes:clubs.slice(12,14)};},
    async fetchWeek(period){
      const startsAt=kickoff+(period-17)*7*day;
      const complete=now>startsAt+4*hour;
      const games=Array.from({length:period===19?6:16},(_,i)=>({
        startsAt,complete,status:complete?'final':now>=startsAt?'live':'scheduled',
        home:clubs[i*2],away:clubs[i*2+1],
      }));
      return {period,games,asOf:now,complete,partial:false,points:{[first]:17,[second]:18}};
    },
  },()=>now);
  let g=await api.createGame({advance:2,roster:{WR:1,RB:1,BN:1}},'A');
  g=await api.joinGame(g,'B');
  g=await api.joinGame(g,'C');
  const act=async(type,data={})=>{
    g=await api.applyAction(g,0,{type,period:g.week,...data});
  };
  await act('start');
  await act('finish');
  const picks=structuredClone(g.picks);
  const drop=g.managers[0].line.find(id=>g.players[id].position==='RB');
  await act('add-player',{id:first,drop});
  now=kickoff;
  await act('claim-player',{id:second,drop:first,bid:21,at:wednesday,targetWeek:18});
  assert.equal((await api.viewGame(g,1)).waiverState.claims.length,0);
  now=kickoff+5*hour;
  await act('advance');
  const old=structuredClone(g.weeks[0]);
  assert.equal(old.results[0].total,1700);
  assert.ok(old.results[0].line.includes(first));
  assert.equal(await api.settleWaivers(g),null);
  now=wednesday;
  g=await api.settleWaivers(JSON.parse(JSON.stringify(g)));
  assert.equal(await api.settleWaivers(g),null);
  assert.ok(g.managers[0].line.includes(second));
  assert.equal(market(g,0,now).balance,79);
  now=kickoff+7*day+5*hour;
  await act('advance');
  assert.equal(g.phase,'cut');
  assert.equal(g.managers[0].total,3500);
  assert.deepEqual(g.weeks[0],old);
  assert.deepEqual(g.picks,picks);
  const keepers=g.teams.filter(t=>t.seat===0).flatMap(t=>t.keepers);
  assert.ok(keepers.includes(second));
  assert.ok(!keepers.includes(first) && !keepers.includes(drop));
  await act('advance',{period:19});
  assert.equal(g.phase,'supplemental');
  assert.deepEqual(g.openingPicks,picks);
  assert.equal(g.reserved.find(p=>p.id===second).seat,0);
  assert.ok(!g.available.includes(second) && g.available.includes(first));
});
