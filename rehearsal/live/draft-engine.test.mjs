import test from 'node:test';
import assert from 'node:assert/strict';
import {handlers} from './game.mjs';
import {draftPlan,period,pickSeconds,playoffDraftOrder,playoffTeamOrder,standings} from './field.mjs';

const clubs='DEN NE JAX PIT HOU BUF LAC SEA CHI PHI CAR LAR SF WSH IND BAL MIA CIN KC CLE LV NYJ TEN GB MIN DET TB ATL DAL NO NYG ARI'.split(' ');
const hour=3_600_000;
const kickoff=p=>Date.UTC(2027,0,[1,10,16][p-17],18);
const saved=g=>JSON.parse(JSON.stringify(g));
const reset=g=>({type:'reset-draft',confirm:true,pickCount:g.picks.length,period:period(g)});
const edit=(g,patch)=>({type:'draft-plan',plan:{...draftPlan(g),...patch}});
const start={type:'start'};
const auto={type:'auto'};
const pause={type:'pause'};
const resume={type:'resume'};
const finish={type:'finish'};
const one={type:'force-pick'};
const round={type:'finish-round'};
const undo={type:'undo',reason:'Wrong   selection'};
const timer=seconds=>({type:'timer',seconds});
const advance=period=>({type:'advance',period});

async function setup(config={},count=4){
  const clock={now:kickoff(17)-hour};
  const source={
    async fetchPool(){
      return Array.from({length:512},(_,i)=>({
        id:'espn-'+(i+1),team:clubs[i%32],rank:i+1,name:'Player '+(i+1),
        position:['WR','QB','TE','RB'][Math.floor(i/32)%4],inactive:false,
      }));
    },
    async fetchEliminated(){ return clock.out?.()??[]; },
    async fetchField(){ return {teams:clubs.slice(0,14),byes:[clubs[0],clubs[7]]}; },
    async fetchWeek(p){
      const slate=p===19?clubs.slice(0,14).filter((_,i)=>i!==0&&i!==7):clubs;
      const startsAt=clock.movedTo??kickoff(p);
      const complete=clock.now>=startsAt;
      const games=Array.from({length:slate.length/2},(_,i)=>({
        away:slate[2*i],home:slate[2*i+1],startsAt,id:'game-'+i,
        status:clock.started?'live':complete?'final':'scheduled',complete,winner:complete?slate[2*i]:null,
      }));
      if(clock.missing)games.pop();
      return {games,period:p,asOf:clock.now-(clock.stale?180001:0),complete,points:clock.points??{}};
    },
  };
  const api=handlers(source,()=>clock.now);
  let room=await api.createGame({week:18,maxManagers:8,advance:4,roster:{SUPERFLEX:2,BN:1},...config},'Host');
  for(let i=1;i<count;i++)room=await api.joinGame(room,'Manager '+i);
  const act=(g,action,seat=0)=>api.applyAction(g,seat,action);
  return {clock,room,act,...api};
}

async function toCut(format,order=[2,1,3,0]){
  const api=await setup({format});
  const {act,room,clock}=api;
  const plan=await act(room,edit(room,{order,style:'linear',seconds:60}));
  const week=await act(await act(plan,start),finish);
  clock.now=kickoff(18)+5*hour;
  const cut=await act(week,advance(18));
  assert.equal(cut.phase,'cut');
  return {...api,cut};
}

test('custom playoff priorities survive old clients, changes to the cut and a smaller confirmed field',async()=>{
  const {room,act,clock}=await setup({},3);
  const custom=[3,2,4,1];
  const legacy=saved(room);
  delete legacy.draftPlans;
  const planned=await act(legacy,edit(legacy,{playoffOrder:custom}));
  custom.reverse();
  assert.deepEqual(draftPlan(planned).playoffOrder,[3,2,4,1]);
  const older=edit(planned,{seconds:30});
  delete older.plan.playoffOrder;
  const changed=await act(saved(planned),older);
  assert.deepEqual(playoffDraftOrder(changed,[0,1,2,3]),[2,1,3,0]);
  const wider=await act(changed,{type:'settings',config:{advance:8}});
  assert.deepEqual(draftPlan(wider).playoffOrder,[3,2,4,1,5,6,7,8]);
  const smaller=await act(wider,{type:'settings',config:{advance:2}});
  assert.deepEqual(draftPlan(smaller).playoffOrder,[2,1]);
  const reduced=await act(changed,{type:'start',advance:2});
  const week=await act(reduced,finish);
  clock.now=kickoff(18)+hour;
  const cut=await act(week,advance(18));
  assert.deepEqual(cut.finalists,[2,1]);
  assert.deepEqual(draftPlan(cut).order,[1,2]);
  assert.equal(draftPlan(cut).seconds,0);
});

test('only the commissioner may set a valid playoff policy and only finalists may be ordered at the cut',async()=>{
  const {room,act}=await setup();
  const before=saved(room);
  for(const playoffOrder of [false,0,null,'custom','unknown',[1,2],[0,1,2,3],[4,4,2,1],[1,2,3,5],[1,2,'3',4],{}]){
    await assert.rejects(act(room,edit(room,{playoffOrder})),/qualifying seed/);
  }
  await assert.rejects(act(room,edit(room,{playoffOrder:'reverse'}),2),/commissioner/);
  const playoffs=await toCut('pool');
  await assert.rejects(playoffs.act(playoffs.cut,edit(playoffs.cut,{playoffOrder:'reverse'})),/draft settings/);
  const reversed=await act(room,edit(room,{playoffOrder:'reverse'}));
  const regular=await act(reversed,edit(reversed,{playoffOrder:'standings'}));
  assert.deepEqual(draftPlan(regular),draftPlan(room));
  assert.deepEqual(room,before);
});

test('during qualification only the commissioner may change playoff priority, independent of posted scores and opening picks',async()=>{
  const {room,act,clock}=await setup({week:17},5);
  const priority=(rule,period=17)=>({type:'playoff-order',playoffOrder:rule,period});
  const opening=await act(room,edit(room,{order:[4,2,3,0,1],seconds:60,scheduledAt:clock.now+1000}));
  const draft=await act(opening,start);
  await assert.rejects(act(draft,priority('reverse')),/during qualification/);
  const week=await act(draft,finish);
  clock.now=kickoff(17)+hour;
  const original=saved(week);
  await assert.rejects(act(week,priority('reverse'),1),/commissioner/);
  await assert.rejects(act(week,priority([3,2,2,1])),/qualifying seed/);
  await assert.rejects(act(week,{...priority('reverse'),style:'linear'}),/Only the playoff/);
  await assert.rejects(act(week,{type:'playoff-order',period:17}),/qualifying seed/);
  await assert.rejects(act(week,{...edit(week,{seconds:0}),period:17}),/locks/);
  const reverse=await act(week,priority('reverse'));
  original.draftPlans.opening.playoffOrder='reverse';
  assert.deepEqual(reverse,original);
  const last=await act(reverse,advance(17));
  await assert.rejects(act(last,priority('standings')),/week changed/);
  const seeds=[3,1,2,4];
  const revised=await act(last,priority(seeds,18));
  const expected=saved(last);
  expected.draftPlans.opening.playoffOrder=seeds;
  assert.deepEqual(revised,expected);
  assert.deepEqual(standings(revised),standings(last));
  clock.now=kickoff(18)+hour;
  const cut=await act(revised,advance(18));
  assert.deepEqual(draftPlan(cut).order,seeds.map(n=>cut.finalists[n-1]));
  await assert.rejects(act(cut,priority('reverse',18)),/during qualification/);
  const next=await act(cut,advance(19));
  await assert.rejects(act(next,priority('standings',19)),/during qualification/);
});

for(const [method,format] of [['points','pool'],['record','team']]){
  test(method+' qualification sets playoff pick priority from the final standings without reseeding teams',async()=>{
    const {room,act,clock}=await setup({format,method,week:17},5);
    let original;
    for(const rule of ['standings','reverse',[2,4,1,3]]){
      clock.now=kickoff(17)-hour;
      const opening=rule==='standings'?room:await act(room,edit(room,{playoffOrder:rule}));
      const draft=await act(saved(opening),start);
      assert.deepEqual(draft.turns.slice(0,5).map(t=>t.seat),[0,1,2,3,4]);
      const week=await act(draft,finish);
      const scores=values=>Object.fromEntries(week.managers.map((m,i)=>[m.line[0],values[i]]));
      clock.points=scores([1,2,3,4,5]);
      clock.now=kickoff(17)+hour;
      const last=await act(week,advance(17));
      const provisional=standings(last).slice(0,4).map(m=>m.seat);
      const projected=playoffDraftOrder(last,provisional);
      clock.points=scores([10,4,30,9,15]);
      clock.now=kickoff(18)+hour;
      const cut=await act(saved(last),advance(18));
      const finalists=standings(cut).slice(0,4).map(m=>m.seat);
      assert.deepEqual(cut.finalists,finalists);
      if(method==='points')assert.deepEqual(finalists,[2,4,3,0]);
      const seeds=rule==='standings'?[1,2,3,4]:rule==='reverse'?[4,3,2,1]:rule;
      assert.deepEqual(projected,seeds.map(rank=>provisional[rank-1]));
      const order=seeds.map(rank=>finalists[rank-1]);
      assert.notDeepEqual(order,projected);
      assert.deepEqual(playoffDraftOrder(cut),order);
      assert.deepEqual(draftPlan(cut).order,order);
      original??=cut;
      for(const key of ['managers','finalists','teams','draw','released'])assert.deepEqual(cut[key],original[key]);
      const supplemental=await act(saved(cut),advance(19));
      assert.deepEqual(supplemental.turns.slice(0,4).map(t=>t.seat),order);
      const override=await act(cut,edit(cut,{order:finalists}));
      assert.deepEqual(playoffDraftOrder(override),finalists);
      assert.deepEqual(override.teams,cut.teams);
    }
  });
}

test('new meetings are reminders only, order follows claims until customized and seats never move',async()=>{
  const {room,act,viewGame,joinGame,clock,expireDraft}=await setup();
  assert.deepEqual(pickSeconds,[0,30,60,90,120,3600,7200,14400,28800,43200,86400]);
  assert.deepEqual(draftPlan(room),{style:'snake',order:[0,1,2,3],scheduledAt:null,seconds:90});
  const plan=draftPlan(room);
  plan.order.reverse();
  assert.equal(draftPlan(room).order[0],0);
  const scheduledAt=clock.now+hour;
  const ordered=await act(room,edit(room,{order:[3,0,2,1],scheduledAt,style:'linear',seconds:30}));
  const startedEarly=await act(ordered,start);
  assert.equal(startedEarly.phase,'draft');
  assert.equal(startedEarly.pickDeadline,clock.now+30000);
  const joined=await joinGame(saved(ordered),'Last');
  assert.deepEqual(joined.managers.slice(0,4),room.managers.slice(0,4));
  assert.deepEqual(draftPlan(joined).order,[3,0,2,1,4]);
  assert.equal(joined.config.style,'linear');
  assert.deepEqual(draftPlan(await viewGame(joined,2)),draftPlan(joined));
  const resized=await act(joined,{type:'settings',config:{maxManagers:6}});
  assert.deepEqual(draftPlan(resized),draftPlan(joined));
  const edited=await act(resized,{type:'settings',config:{style:'snake'}});
  assert.equal(draftPlan(edited).style,'snake');
  clock.now=scheduledAt+hour;
  assert.equal(expireDraft(resized),null);
  assert.equal((await viewGame(resized,2)).phase,'lobby');
  const draft=await act(resized,start);
  assert.deepEqual(draft.turns.map(t=>t.seat),[3,0,2,1,4,3,0,2,1,4,3,0,2,1,4]);
  assert.deepEqual((await act(edited,start)).turns.slice(5,10).map(t=>t.seat),[4,1,2,0,3]);
  await assert.rejects(act(draft,auto),/turn/);
  assert.equal((await act(draft,auto,3)).picks[0].seat,3);
  assert.deepEqual(standings(draft).map(m=>m.seat),[4,1,2,0,3]);
  await assert.rejects(act(draft,edit(draft,{seconds:0})),/lock/);
});

test('commissioner plans require all and only joined managers, a supported clock and a verified future meeting',async()=>{
  const {room,act,clock}=await setup();
  const original=saved(room);
  await assert.rejects(act(room,edit(room,{}),1),/commissioner/);
  for(const bad of [null,{},[],{...draftPlan(room),unexpected:0}])
    await assert.rejects(act(room,{type:'draft-plan',plan:bad}),{public:true});
  for(const order of [[0,0,1,2],[1,2,3],[0,1,2,8],[0,1,2,'3'],[0,1,2,3,4],null])
    await assert.rejects(act(room,edit(room,{order})),/every participating/);
  for(const seconds of [null,'60',-1,15,30.1,'3600',3599,3601])await assert.rejects(act(room,edit(room,{seconds})),/clock/);
  for(const scheduledAt of [0,clock.now,kickoff(18),kickoff(18)+1,clock.now+.5,String(clock.now+100)])
    await assert.rejects(act(room,edit(room,{scheduledAt})),/future/);
  await assert.rejects(act(room,edit(room,{style:'auction'})),/linear/);
  const later=await act(room,edit(room,{scheduledAt:kickoff(17)+hour}));
  await assert.rejects(act(later,{type:'settings',config:{week:17}}),/scheduled draft/);
  const cleared=await act(later,edit(later,{scheduledAt:null}));
  assert.equal((await act(cleared,{type:'settings',config:{week:17}})).week,17);
  clock.stale=true;
  await assert.rejects(act(room,edit(room,{})),/fresh/);
  clock.stale=false;
  clock.now=kickoff(18);
  await assert.rejects(act(room,edit(room,{})),/Kickoff/);
  assert.deepEqual(room,original);
});

test('opening and playoff drafts each allow one hour per turn up to NFL kickoff',async()=>{
  for(const playoff of [false,true]){
    const {room,cut,act,clock,expireDraft,viewGame}=playoff?await toCut('pool'):await setup();
    const lobby=playoff?cut:room;
    const plan=await act(lobby,edit(lobby,{seconds:3600}));
    assert.equal(draftPlan(await viewGame(saved(plan),1)).seconds,3600);
    assert.deepEqual(draftPlan(plan,!playoff),draftPlan(lobby,!playoff));
    const draft=await act(saved(plan),playoff?advance(19):start);
    assert.equal(draft.pickDeadline,clock.now+hour);
    clock.now+=hour-1;
    assert.equal(expireDraft(draft),null);
    clock.now++;
    const next=expireDraft(saved(draft));
    assert.equal(next.picks.length,1);
    assert.equal(next.pickDeadline,clock.now+hour);
    clock.now+=hour/4;
    const frozen=await act(next,pause);
    assert.equal(frozen.remainingMs,3*hour/4);
    clock.now+=hour;
    assert.equal((await act(saved(frozen),resume)).pickDeadline,clock.now+3*hour/4);
    const switched=await act(await act(frozen,timer(60)),timer(3600));
    assert.equal(switched.remainingMs,hour);
    clock.now=draft.deadline-hour/2;
    const last=await act(switched,resume);
    assert.equal(last.pickDeadline,draft.deadline);
    clock.now=draft.deadline;
    assert.equal(expireDraft(last).phase,playoff?'playoff':'week');
  }
});

test('clock expiry uses one committed legal autopick even after a long outage and denies late manual changes',async()=>{
  const {room,act,clock,viewGame,expireDraft}=await setup();
  const draft=await act(room,start);
  assert.equal(expireDraft(draft),null);
  clock.out=()=>['DEN'];
  const filtered=await act(draft,{type:'exclude-eliminated',enabled:true});
  clock.now=filtered.pickDeadline-1;
  assert.equal(expireDraft(filtered),null);
  clock.now++;
  await assert.rejects(act(filtered,auto),/clock expired/);
  await assert.rejects(act(filtered,pause),/clock expired/);
  assert.equal((await viewGame(filtered,1)).picks.length,0);
  clock.now+=hour;
  const next=expireDraft(saved(filtered));
  assert.equal(next.picks.length,1);
  assert.equal(next.picks[0].id,filtered.available[1]);
  assert.equal(next.pickDeadline,clock.now+90000);
  assert.equal(expireDraft(next),null);
  assert.equal(filtered.picks.length,0);
  const taken=await act(next,auto,1);
  assert.equal(taken.picks[1].id,filtered.available[0]);
  assert.equal(taken.pickDeadline,clock.now+90000);
  clock.out=()=>{clock.now=taken.pickDeadline;return [];};
  await assert.rejects(act(taken,round),/clock expired/);
  let running=taken;
  while(running.phase==='draft'){
    const before=running.picks.length;
    clock.now=running.pickDeadline;
    running=expireDraft(running);
    assert.equal(running.picks.length,before+1);
  }
  assert.equal(running.phase,'week');
  assert.equal(running.pickDeadline,null);
  assert.equal(expireDraft(running),null);
});

test('pause, timer edits, undo and one untimed forced pick are separate commissioner controls',async()=>{
  const {room,act,clock,expireDraft,viewGame}=await setup();
  const draft=await act(room,start);
  const first=await act(draft,{type:'pick',id:draft.available[10]});
  for(const command of [pause,resume,undo,timer(0),one,round,finish,reset(first)])
    await assert.rejects(act(first,command,1),/commissioner/);
  for(const command of [resume,undo,timer(0)])await assert.rejects(act(first,command),/Pause/);
  await assert.rejects(act(first,one),/clock/);
  clock.now+=17234;
  const frozen=await act(first,pause);
  assert.equal(frozen.remainingMs,72766);
  assert.equal(frozen.pickDeadline,null);
  clock.now+=hour;
  assert.equal(expireDraft(frozen),null);
  for(const action of [one,round,finish])await assert.rejects(act(frozen,action),/Resume/);
  await assert.rejects(act(frozen,auto,1),/Resume/);
  await assert.rejects(act(frozen,pause),/already/);
  await assert.rejects(act(frozen,timer(7)),/clock/);
  const resumed=await act(await act(saved(frozen),timer(90)),resume);
  assert.equal(resumed.pickDeadline,clock.now+72766);
  const switched=await act(frozen,timer(120));
  assert.equal(switched.remainingMs,120000);
  assert.equal((await act(switched,resume)).pickDeadline,clock.now+120000);
  for(const reason of ['',null,'\0','  ','x'.repeat(161)])
    await assert.rejects(act(frozen,{...undo,reason}),/reason/);
  const restored=await act(frozen,undo);
  assert.equal(restored.paused,true);
  assert.equal(restored.remainingMs,90000);
  assert.deepEqual(restored.available,draft.available);
  assert.deepEqual(restored.managers,draft.managers);
  assert.deepEqual(restored.picks,[]);
  assert.match((await viewGame(restored,1)).draftLog[0].text,/Player 11.*Host.*Wrong selection/);
  await assert.rejects(act(restored,undo),/no picks/);
  const untimed=await act(await act(frozen,timer(0)),resume);
  const forced=await act(untimed,one);
  assert.equal(forced.pickDeadline,null);
  assert.equal(forced.picks.length,2);
  assert.equal(forced.picks[1].seat,1);
  const r1=await act(forced,round);
  assert.deepEqual(r1.picks.map(t=>t.seat),[0,1,2,3]);
  const r2=await act(r1,round);
  assert.deepEqual(r2.picks.slice(4).map(t=>t.seat),[3,2,1,0]);
  assert.equal((await act(r2,round)).phase,'week');
});

test('a legacy room remains untimed and hard kickoff closes untimed, paused, and timed drafts',async()=>{
  const {room,act,expireDraft,viewGame,clock}=await setup();
  delete room.draftPlans;
  assert.deepEqual(draftPlan(room),{style:'snake',seconds:0,scheduledAt:null,order:[0,1,2,3]});
  const untimed=await act(room,start);
  assert.equal(untimed.pickDeadline,null);
  const frozen=await act(await act(untimed,one),pause);
  const timed=await act(await act(frozen,timer(60)),resume);
  clock.now=kickoff(18)-60000;
  const simultaneous=await act(await act(frozen,timer(60)),resume);
  assert.equal(simultaneous.pickDeadline,kickoff(18));
  clock.now+=50000;
  const lastSeconds=await act(await act(frozen,timer(120)),resume);
  assert.equal(lastSeconds.pickDeadline,kickoff(18));
  clock.now=kickoff(18);
  for(const draft of [untimed,frozen,timed,simultaneous,lastSeconds]){
    const ended=expireDraft(draft);
    assert.equal(ended.phase,'week');
    assert.equal(ended.picks.length,12);
    assert.equal(ended.pickDeadline,null);
    assert.equal(ended.paused,false);
    assert.deepEqual((await viewGame(draft,1)).picks,ended.picks);
    assert.deepEqual((await viewGame(draft,1,{persisted:true})).picks,draft.picks);
    await assert.rejects(act(draft,reset(draft)),/Kickoff/);
  }
  const cut=await act(expireDraft(untimed),advance(18));
  assert.equal(draftPlan(cut).seconds,0);
  assert.equal((await act(cut,advance(19))).pickDeadline,null);
});

test('an opening reset reopens the original cap, keeps membership and rules, and requires current confirmation and verified kickoff',async()=>{
  const {room,act,joinGame,viewGame,clock}=await setup();
  const ordered=await act(room,edit(room,{order:[1,0,3,2],scheduledAt:clock.now+hour,seconds:60}));
  const draft=await act(ordered,start);
  const partial=await act(draft,auto,1);
  const complete=await act(partial,finish);
  for(const before of [draft,await act(partial,pause),complete]){
    const command=reset(before);
    await assert.rejects(act(before,{...command,confirm:false}),/confirm/);
    await assert.rejects(act(before,{...command,pickCount:before.picks.length+1}),/current/);
    await assert.rejects(act(before,{...command,period:19}),/changed|current/);
    clock.stale=true;
    await assert.rejects(act(before,command),/fresh/);
    clock.stale=false;
    clock.started=true;
    await assert.rejects(act(before,command),/Kickoff/);
    clock.started=false;
    clock.missing=true;
    await assert.rejects(act(before,command),/fresh/);
    clock.missing=false;
    const lobby=await act(saved(before),command);
    assert.equal(lobby.phase,'lobby');
    assert.equal(lobby.pickDeadline,null);
    assert.deepEqual(lobby.config,ordered.config);
    assert.deepEqual(lobby.managers,ordered.managers);
    assert.deepEqual(lobby.draftPlans,ordered.draftPlans);
    assert.deepEqual(lobby.picks,[]);
    assert.deepEqual(lobby.turns,[]);
    assert.match((await viewGame(lobby,1)).draftLog[0].text,/Reset.*picks cleared/);
    const joined=await joinGame(lobby,'New manager');
    assert.equal(joined.managers[4].name,'New manager');
    assert.deepEqual(draftPlan(joined).order,[1,0,3,2,4]);
    assert.deepEqual((await act(lobby,start)).turns,draft.turns);
  }
  clock.now=kickoff(18);
  await assert.rejects(act(complete,reset(complete)),/Kickoff/);
});

test('undo and reset stop at a newly moved kickoff in both drafts and fail closed on a stale schedule',async()=>{
  for(const playoff of [false,true]){
    const {act,room,cut,clock}=playoff?await toCut('pool'):await setup();
    const draft=playoff?await act(cut,advance(19)):await act(room,start);
    const frozen=await act(await act(draft,round),pause);
    const savedPicks=saved(frozen.picks);
    clock.stale=true;
    await assert.rejects(act(frozen,undo),/fresh/);
    await assert.rejects(act(frozen,reset(frozen)),/fresh/);
    clock.stale=false;
    clock.movedTo=clock.now+10000;
    const restored=await act(frozen,undo);
    assert.equal(restored.deadline,clock.movedTo);
    assert.equal((await act(restored,resume)).pickDeadline,clock.movedTo);
    clock.now=clock.movedTo;
    assert.ok(clock.now<frozen.deadline);
    await assert.rejects(act(frozen,undo),/Kickoff/);
    await assert.rejects(act(frozen,reset(frozen)),/Kickoff/);
    assert.deepEqual(frozen.picks,savedPicks);
  }
});

for(const format of ['pool','team']){
  test(format+' playoff order changes turn priority and tied scores while preserving bracket, keeper choices and seats',async()=>{
    const {cut,act,clock,viewGame,expireDraft}=await toCut(format);
    assert.deepEqual(cut.finalists,[0,3,1,2]);
    assert.deepEqual(draftPlan(cut),{style:'linear',order:cut.finalists,scheduledAt:null,seconds:90});
    const order=[...cut.finalists].reverse();
    const scheduledAt=clock.now+hour;
    await assert.rejects(act(cut,edit(cut,{order}),1),/commissioner/);
    await assert.rejects(act(cut,edit(cut,{order:[0,1,2,4]})),/every participating/);
    await assert.rejects(act(cut,edit(cut,{scheduledAt:kickoff(19)})),/future/);
    const planned=await act(cut,edit(cut,{order,style:'snake',seconds:30,scheduledAt}));
    assert.deepEqual(planned.teams,cut.teams);
    assert.deepEqual(planned.draw,cut.draw);
    assert.deepEqual(planned.managers,cut.managers);
    assert.deepEqual(planned.finalists,cut.finalists);
    assert.deepEqual(draftPlan(planned,false),draftPlan(cut,false));
    assert.equal(planned.config.style,'linear');
    assert.deepEqual(playoffTeamOrder(planned),[3,2,1,0,7,6,5,4,11,10,9,8,15,14,13,12]);
    clock.now=scheduledAt+1;
    assert.equal(expireDraft(planned),null);
    assert.equal((await viewGame(planned,3)).phase,'cut');
    const draft=await act(planned,advance(19));
    assert.equal(draft.phase,'supplemental');
    assert.equal(draft.pickDeadline,clock.now+30000);
    assert.deepEqual(draft.turns.slice(0,4).map(t=>t.seat),order);
    const width=format==='pool'?4:16;
    assert.deepEqual(draft.turns.slice(0,width).map(t=>t.team),playoffTeamOrder(draft).slice(0,width));
    assert.deepEqual(draft.turns.slice(width,width+4).map(t=>t.seat),[...order].reverse());
    assert.deepEqual(draft.openingPicks,cut.picks);
    await assert.rejects(act(draft,edit(draft,{seconds:0})),/lock/);
    await assert.rejects(act(draft,auto,0),/turn/);
    clock.now=draft.pickDeadline;
    const first=expireDraft(saved(draft));
    assert.equal(first.picks[0].seat,order[0]);
    const fixed=await act(await act(first,pause),undo);
    assert.deepEqual(fixed.teams,draft.teams);
    assert.deepEqual(fixed.available,draft.available);
    assert.deepEqual(fixed.reserved,draft.reserved);
    assert.equal(fixed.remainingMs,30000);
    const resumed=await act(await act(fixed,timer(0)),resume);
    const firstRound=await act(await act(resumed,one),round);
    assert.equal(firstRound.picks.length,width);
    assert.deepEqual(firstRound.picks[0],first.picks[0]);
    const final=await act(firstRound,finish);
    assert.equal(final.phase,'playoff');
    assert.equal(final.pickDeadline,null);
    // Equal scores and no surviving starters isolate the final tiebreak.
    for(const team of final.teams)team.line=[];
    clock.now=kickoff(19);
    const timedOut=expireDraft(fixed);
    assert.equal(timedOut.phase,'playoff');
    assert.equal(timedOut.picks.length,draft.turns.length);
    const posted=await act(final,advance(19));
    assert.equal(posted.history[0][0].winner,1);
    assert.equal(posted.history[0][1].winner,3);
    assert.deepEqual(posted.history[0].flatMap(pair=>pair.ids),cut.draw);
    await assert.rejects(act(final,reset(final)),/Kickoff/);
  });

  test(format+' playoff reset restores the cut, including regular picks and exact keeper destinations',async()=>{
    const {act,cut,clock}=await toCut(format);
    let planned=await act(cut,edit(cut,{order:[2,0,3,1],scheduledAt:clock.now+hour,seconds:60}));
    if(format==='team'){
      const id=planned.teams[0].keepers[0];
      planned=await act(planned,{type:'move',from:0,to:12,id},planned.teams[0].seat);
    }
    const draft=await act(planned,advance(19));
    const partial=await act(draft,round);
    let complete=await act(partial,finish);
    if(format==='pool'){
      const id=complete.teams[0].roster[0],other=complete.teams[4].roster[0];
      complete=await act(complete,{type:'trade',period:19,from:0,to:4,id,other},complete.teams[0].seat);
    }
    for(const before of [partial,complete]){
      await assert.rejects(act(before,reset(before),1),/commissioner/);
      await assert.rejects(act(before,{...reset(before),pickCount:-1}),/confirm/);
      clock.stale=true;
      await assert.rejects(act(before,reset(before)),/fresh/);
      clock.stale=false;
      const restored=await act(saved(before),reset(before));
      assert.equal(restored.phase,'cut');
      assert.equal(restored.pickDeadline,null);
      assert.equal(restored.deadline,null);
      for(const field of ['picks','turns','managers','weeks','teams','draw','released','draftPlans','config','finalists'])
        assert.deepEqual(restored[field],planned[field]);
      for(const field of ['reserved','shortHanded','openingPicks'])assert.ok(!Object.hasOwn(restored,field));
      assert.match(restored.draftLog.at(-1).text,/Playoff draft.*Reset/);
      const again=await act(restored,advance(19));
      assert.deepEqual(again.reserved,draft.reserved);
      assert.deepEqual(again.turns,draft.turns);
      assert.deepEqual(again.teams,draft.teams);
    }
  });
}

test('a 16-qualifier draft with all slots reserved neither starts a clock nor loses opening picks when reset',async()=>{
  const {room,act,clock}=await setup({advance:16,maxManagers:16},16);
  const week=await act(await act(room,start),finish);
  clock.now=kickoff(18)+hour;
  const cut=await act(week,advance(18));
  const complete=await act(cut,advance(19));
  assert.equal(complete.phase,'playoff');
  assert.equal(complete.picks.length,0);
  assert.equal(complete.pickDeadline,null);
  const restored=await act(complete,reset(complete));
  assert.deepEqual(restored.picks,week.picks);
  assert.deepEqual(restored.teams,cut.teams);
});

const night={start:'22:00',end:'06:00',timeZone:'UTC'};

test('opening and playoff clocks save the league zone, allow overnight picks and charge only active time',async()=>{
  for(const playoff of [false,true]){
    const {room,cut,act,clock,expireDraft,viewGame}=playoff?await toCut('pool'):await setup();
    const lobby=playoff?cut:room;
    const midnight=Date.UTC(2027,0,playoff?12:3);
    clock.now=midnight-2.5*hour;
    const plan=await act(lobby,edit(lobby,{seconds:3600,quietHours:night}));
    assert.deepEqual(draftPlan(await viewGame(saved(plan),1)).quietHours,night);
    assert.deepEqual(draftPlan(plan,!playoff),draftPlan(lobby,!playoff));
    const draft=await act(plan,playoff?advance(19):start);
    assert.equal(draft.pickDeadline,midnight+6.5*hour);
    clock.now=midnight+hour;
    assert.equal(expireDraft(draft),null);
    const paused=await act(saved(draft),pause);
    assert.equal(paused.remainingMs,hour/2);
    await assert.rejects(act(paused,auto,paused.turns[0].seat),/Resume/);
    const resumed=await act(paused,resume);
    assert.equal(resumed.pickDeadline,draft.pickDeadline);
    const next=await act(resumed,auto,resumed.turns[0].seat);
    assert.equal(next.picks.length,1);
    assert.equal(next.pickDeadline,midnight+7*hour);
    const frozen=await act(next,pause);
    const undone=await act(frozen,undo);
    assert.equal((await act(undone,resume)).pickDeadline,next.pickDeadline);
    const longer=await act(frozen,timer(7200));
    assert.equal((await act(longer,resume)).pickDeadline,midnight+8*hour);
    const quick=await act(frozen,timer(60));
    assert.equal(draftPlan(quick).quietHours,undefined);
    assert.equal((await act(quick,resume)).pickDeadline,clock.now+60000);
    clock.now=next.pickDeadline-1;
    assert.equal(expireDraft(next),null);
    clock.now++;
    const expired=expireDraft(saved(next));
    assert.equal(expired.picks.length,2);
    assert.equal(expired.pickDeadline,clock.now+hour);
  }
});

test('a hard kickoff in quiet hours takes precedence, including after pausing and resuming with no active time',async()=>{
  const {room,act,clock,expireDraft}=await setup();
  const plan=await act(room,edit(room,{seconds:86400,quietHours:{...night,start:'16:00'}}));
  clock.now=kickoff(18)-hour;
  const draft=await act(plan,start);
  const paused=await act(draft,pause);
  assert.equal(paused.remainingMs,0);
  const resumed=await act(paused,resume);
  assert.equal(resumed.pickDeadline,kickoff(18));
  assert.equal(expireDraft(resumed),null);
  clock.now=kickoff(18);
  assert.equal(expireDraft(resumed).phase,'week');
});

test('all slow durations survive JSON, invalid plans cannot change the clock and auto-pause is optional',async()=>{
  const {room,act}=await setup();
  for(const seconds of pickSeconds.filter(t=>t>=3600)){
    const plan=await act(room,edit(room,{seconds,quietHours:night}));
    assert.equal(draftPlan(saved(plan)).seconds,seconds);
    const cleared=await act(plan,edit(room,{seconds}));
    assert.equal(draftPlan(cleared).quietHours,undefined);
  }
  for(const quietHours of [false,null,{},[],{...night,timeZone:'no-zone'},{...night,end:'22:00'},{...night,start:'01:60'}]){
    await assert.rejects(act(room,edit(room,{seconds:3600,quietHours})),/pause/);
  }
  await assert.rejects(act(room,edit(room,{seconds:60,quietHours:night})),/pause/);
  await assert.rejects(act(room,edit(room,{seconds:60,autopick:true})),/Autopick/);
  await assert.rejects(act(room,edit(room,{seconds:0,autopick:1})),/Autopick/);
  await assert.rejects(act(room,edit(room,{seconds:3600,quietHours:night}),1),/commissioner/);
  assert.equal(draftPlan(room).seconds,90);
});

test('Autopick is explicit for each draft, preserves legal picks, and requires a fresh start confirmation after reset',async()=>{
  for(const playoff of [false,true]){
    const {room,cut,act}=playoff?await toCut('pool'):await setup();
    const lobby=playoff?cut:room;
    const launch=playoff?advance(19):start;
    const plan=await act(lobby,edit(lobby,{seconds:0,autopick:true}));
    await assert.rejects(act(plan,launch),/Confirm Autopick/);
    await assert.rejects(act(plan,{...launch,confirmAutopick:true},1),/commissioner/);
    const done=await act(saved(plan),{...launch,confirmAutopick:true});
    assert.equal(done.phase,playoff?'playoff':'week');
    assert.equal(done.pickDeadline,null);
    assert.ok(done.picks.length>0);
    assert.equal(new Set(done.picks.map(p=>p.id)).size,done.turns.length);
    const back=await act(done,reset(done));
    assert.deepEqual(draftPlan(back),draftPlan(plan));
    await assert.rejects(act(back,launch),/Confirm Autopick/);
    const manual=await act(back,edit(back,{autopick:false}));
    const draft=await act(manual,launch);
    assert.equal(draft.picks.length,0);
    assert.equal(draft.pickDeadline,null);
  }
});

const queue=(assetIds,expectedQueue=[])=>({type:'queue',assetIds,expectedQueue});

test('a lobby queue belongs to its seat and is revalidated on roster changes and the real draft refresh',async()=>{
  const {room,act,viewGame}=await setup();
  room.config.roster.K=1;
  room.players['espn-38'].position='K';
  const first=['espn-18','espn-38','espn-92'];
  const prepared=await act(room,queue(first),1);
  assert.deepEqual((await viewGame(prepared,1)).queue,first);
  assert.equal((await viewGame(prepared,0)).queue,undefined);
  assert.equal((await viewGame(prepared,0)).draftQueues,undefined);
  await assert.rejects(act(room,{...queue(first),seat:1}),/only edit your own/);
  await assert.rejects(act(prepared,queue([]),1),/queue changed/);
  await assert.rejects(act(room,queue(['espn-1','espn-1'])),/only once/);
  await assert.rejects(act(room,queue(['ghost'])),/only once/);
  await assert.rejects(act(room,queue(Object.keys(room.players).slice(0,101))),/100 players/);
  assert.equal((await act(prepared,queue([],first),1)).draftQueues[1],undefined);
  const changed=await act(prepared,{type:'settings',config:{roster:{WR:1,TE:1}}});
  assert.deepEqual(changed.draftQueues[1],['espn-18','espn-92']);
  changed.players.gone={...changed.players['espn-18'],id:'gone'};
  const revised=await act(changed,queue(['gone','espn-92','espn-18'],changed.draftQueues[1]),1);
  const live=await act(saved(revised),start);
  assert.deepEqual(live.draftQueues[1],['espn-92','espn-18']);
  assert.equal(live.picks.length,0);
  assert.equal(live.pickDeadline,live.changedAt+90000);
});

test('timeouts honor private priority, skip taken and hidden clubs, and keep the next manager’s entire clock',async()=>{
  const {room,act,clock,expireDraft,viewGame}=await setup();
  const first=await act(room,queue(['espn-33','espn-27','espn-43']));
  const second=await act(first,queue(['espn-27','espn-13']),1);
  clock.out=()=>['DEN'];
  const live=await act(await act(second,start),{type:'exclude-eliminated',enabled:true});
  assert.equal(live.picks.length,0);
  assert.equal((await act(live,auto)).picks[0].id,'espn-27');
  clock.now=live.pickDeadline;
  await assert.rejects(act(live,queue([],first.draftQueues[0])),/expired/);
  const next=expireDraft(saved(live));
  assert.equal(next.pickDeadline,clock.now+90000);
  assert.deepEqual(next.picks.map(p=>p.id),['espn-27']);
  assert.deepEqual((await viewGame(next,1)).queue,['espn-13']);
  assert.deepEqual((await viewGame(next,0)).queue,['espn-33','espn-43']);
  await assert.rejects(act(next,queue(['espn-27'],['espn-13']),1),/only once/);
  const picked=await act(next,auto,1);
  assert.equal(picked.picks[1].id,'espn-13');
  const fallback=await act(picked,auto,2);
  assert.equal(fallback.picks[2].id,'espn-1');
  const done=await act(fallback,finish);
  assert.equal(done.draftQueues,undefined);
  assert.doesNotMatch(JSON.stringify(done.picks),/queue/i);
});

test('queue eligibility honors remaining positions and protects every roster, including at kickoff',async()=>{
  const {room,act,clock,expireDraft}=await setup({roster:{WR:1,QB:1}});
  const prepared=await act(room,queue(['espn-14','espn-15','espn-40']));
  const live=await act(prepared,start);
  const manual=await act(live,{type:'pick',id:'espn-2'});
  assert.equal(manual.picks[0].id,'espn-2');
  clock.now=manual.deadline;
  const done=expireDraft(manual);
  assert.deepEqual(done.managers[0].roster,['espn-2','espn-40']);
  assert.ok(done.managers.every(m=>m.roster.some(id=>done.players[id].position==='QB')));
  assert.equal(done.phase,'week');
  const allQb=await setup({roster:{QB:1}});
  const autoPlan=await allQb.act(allQb.room,edit(allQb.room,{seconds:0,autopick:true}));
  const savedQueue=await allQb.act(autoPlan,queue(['espn-57']));
  const immediate=await allQb.act(savedQueue,{...start,confirmAutopick:true});
  assert.equal(immediate.picks[0].id,'espn-57');
  assert.equal(immediate.draftQueues,undefined);
});

test('queue edits never advance a paused draft and undo keeps the latest order without resurrecting old preferences',async()=>{
  const {room,act}=await setup();
  const live=await act(room,start);
  const prepared=await act(live,queue(['espn-40','espn-21']));
  const paused=await act(await act(prepared,auto),pause);
  const edited=await act(paused,queue(['espn-3','espn-21'],['espn-21']));
  assert.equal(edited.picks.length,1);
  assert.equal(edited.remainingMs,paused.remainingMs);
  assert.equal(edited.pickDeadline,null);
  const back=await act(edited,undo);
  assert.ok(back.available.includes('espn-40'));
  assert.deepEqual(back.draftQueues[0],['espn-3','espn-21']);
  const running=await act(back,resume);
  assert.equal((await act(running,auto)).picks[0].id,'espn-3');
  assert.equal((await act(running,reset(running))).draftQueues,undefined);
});

for(const format of ['team','pool']){
  test(format+' playoff draft respects private priority at the cut and timeout, excluding keepers',async()=>{
    const {cut,act,viewGame,expireDraft,clock}=await toCut(format);
    const seat=draftPlan(cut).order[0],held=cut.teams.flatMap(t=>t.keepers)[0];
    await assert.rejects(act(cut,queue([held]),seat),/only once/);
    await assert.rejects(act(cut,queue(['espn-128']),seat),/only once/);
    const waiting=await act(cut,queue(['espn-199','espn-106']),seat);
    const live=await act(waiting,advance(19));
    assert.equal(live.turns[0].seat,seat);
    assert.deepEqual((await viewGame(live,seat)).queue,['espn-199','espn-106']);
    const reordered=await act(live,queue(['espn-106','espn-199'],live.draftQueues[seat]),seat);
    assert.equal(reordered.pickDeadline,live.pickDeadline);
    clock.now=live.pickDeadline;
    const next=expireDraft(reordered);
    assert.equal(next.picks[0].id,'espn-106');
    assert.equal(next.teams[next.picks[0].team].roster.at(-1),'espn-106');
    assert.deepEqual(next.draftQueues[seat],['espn-199']);
    assert.equal((await act(next,reset(next))).draftQueues,undefined);
    const done=await act(next,finish);
    assert.equal(done.draftQueues,undefined);
    assert.equal(done.phase,'playoff');
  });
}

test('a manager outside the playoff cut cannot prepare a queue even from an old tab',async()=>{
  const {room,act,clock}=await setup({},5);
  const week=await act(await act(room,start),finish);
  clock.now=kickoff(18)+5*hour;
  const cut=await act(week,advance(18));
  const out=cut.managers.findIndex((_,seat)=>!cut.finalists.includes(seat));
  assert.ok(out>=0);
  await assert.rejects(act(cut,queue(['espn-106']),out),/No draft turns/);
  const live=await act(cut,advance(19));
  await assert.rejects(act(live,queue(['espn-106']),out),/No draft turns/);
});
