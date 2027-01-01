import assert from 'node:assert/strict';
import test from 'node:test';
import {draftPlan} from './field.mjs';
import {attendance, calendarFile, canReset, countdown, draftActivity, draftControls, draftEditor,
  clockNote, draftSummary, finishEstimate, firstRounds, localDate, meetingText, missingSeats, moveSeat, picksFile, playoffOrderLabel} from './draft-room.mjs';

const now=Date.UTC(2026,11,27,16);
function league(){
  const order=[2,0,1];
  return {label:'Sunday, crew; kickoff',phase:'lobby',config:{style:'snake',size:4},now,
    live:{games:[{startsAt:now+900000,status:'scheduled'}]},deadline:now+900000,
    weeks:[],history:[],picks:[],players:{x:{name:'First pick'}},readySeats:[0,1],
    managers:['Manager','Second','<b>Third</b>'].map(name=>({name,bot:false})),
    draftPlans:{opening:{order,scheduledAt:now+600000,seconds:60,style:'snake'}}};
}

test('League shows joined managers in draft order and distinguishes membership from check-in',()=>{
  const g=league();
  const html=attendance(g,1);
  assert.match(html,/<h2>Managers<\/h2>/);
  assert.doesNotMatch(html,/<details/);
  assert.match(html,/1\. &lt;b&gt;Third&lt;\/b&gt;<\/span><b>Joined<\/b>/);
  assert.match(html,/2\. Manager<small>Commissioner<\/small>/);
  assert.match(html,/3\. Second · You<\/span><b class="checked-in">Ready<\/b>/);
  assert.deepEqual(g.draftPlans.opening.order,[2,0,1]);

  g.phase='cut';
  g.field=['SEA','DEN'];
  g.finalists=[2,1];
  const cut=attendance(g,0);
  assert.match(cut,/Draft order · 1 of 2 ready/);
  assert.doesNotMatch(cut,/Commissioner|<h2>Managers|data-act="ready"/);
});

test('a large lobby keeps every joined name available and excludes empty seats',()=>{
  const g=league();
  delete g.draftPlans;
  g.managers=Array.from({length:32},(_,i)=>({name:'Team '+(i+1),bot:i===31}));
  const html=attendance(g,0);
  const [visible,more]=html.split('<details>');
  assert.match(visible,/2 of 31 ready/);
  assert.match(visible,/6\. Team 6/);
  assert.match(more,/25 more managers/);
  assert.match(more,/31\. Team 31/);
  assert.doesNotMatch(html,/Team 32/);
  assert.equal(html.match(/class="row"/g).length,31);
});

test('the published draft view uses saved seats and escapes labels and undo messages',()=>{
  const g=league(),plan=draftPlan(g);
  assert.deepEqual(missingSeats(g),[2]);
  assert.match(attendance(g,1),/2 of 3 ready/);
  assert.match(attendance(g,1),/1\. &lt;b&gt;Third&lt;\/b&gt;/);
  assert.doesNotMatch(attendance(g,1),/draft-settings|<b>Third/);
  g.draftLog=[{at:now,text:'<button>test</button>'}];
  assert.match(draftActivity(g),/&lt;button&gt;test/);
  assert.match(draftEditor(g,plan),/Save draft settings/);
  const seats=()=>firstRounds(g,plan).map(row=>row.map(t=>t.seat));
  assert.deepEqual(seats(),[[2,0,1],[1,0,2]]);
  moveSeat(plan.order,0,2);
  plan.style='linear';
  assert.deepEqual(seats(),[[0,1,2],[0,1,2]]);
  assert.deepEqual(g.draftPlans.opening.order,[2,0,1]);
  moveSeat(plan.order,2,3);
  assert.deepEqual(plan.order,[0,1,2]);
});

test('the January preview skips earned keepers and keeps bracket ownership fixed',()=>{
  const g=league();
  g.field=['DEN','SEA'];
  g.phase='cut';
  g.config={...g.config,advance:2,format:'team',playoffRoster:{WR:2,BN:1}};
  g.finalists=[2,1];
  g.teams=Array.from({length:16},(_,i)=>({seat:g.finalists[i%2],number:Math.floor(i/2)+1,keepers:[]}));
  g.teams[0].keepers=['a','b','c'];
  g.teams[1].keepers=['d','e'];
  const plan={style:'snake',order:[1,2],seconds:0,scheduledAt:null};
  const before=structuredClone(g.teams);
  const [a,b]=firstRounds(g,plan);
  assert.equal(a.length,15);
  assert.equal(b.length,14);
  assert.deepEqual(a.slice(0,2),[g.teams[1],g.teams[3]]);
  assert.equal(b[0],g.teams[14]);
  assert.deepEqual(g.teams,before);
  g.config.format='pool';
  assert.deepEqual(firstRounds(g,plan).map(row=>row.map(t=>t.seat)),[[1,2],[2,1]]);
  assert.doesNotMatch(attendance(g,0),/data-act="ready"/);
});

test('draft settings distinguish playoff priority from the opening order and round format',()=>{
  const g=league();
  g.config.advance=2;
  for(const [rule,label] of [[undefined,'Standings'],['reverse','Reverse standings'],[[2,1],'Custom']]){
    g.draftPlans.opening.playoffOrder=rule;
    const form=draftEditor(g,draftPlan(g));
    assert.equal(playoffOrderLabel(g),label);
    assert.match(form,/Opening draft order/);
    assert.match(form,/<select name="playoffOrder"/);
    assert.match(form,new RegExp(' selected>'+label+'</option>'));
    assert.deepEqual(firstRounds(g,draftPlan(g))[0].map(t=>t.seat),[2,0,1]);
  }
  g.phase='week';
  const weekly=draftEditor(g,draftPlan(g));
  assert.match(weekly,/Projected order/);
  assert.match(weekly,/Save playoff order/);
  assert.doesNotMatch(weekly,/name="(meeting|scheduledAt|seconds|style)"|Randomize|Join order|data-draft-seat/);
  g.phase='cut';
  g.field=['DEN','SEA'];
  g.finalists=[2,1,0];
  for(const [order,label] of [[[2,1,0],'Standings'],[[0,1,2],'Reverse standings'],[[2,0,1],'Custom']]){
    // A saved playoff room predating the selector only has its seat order.
    g.draftPlans.playoff={style:'snake',scheduledAt:null,seconds:90,order};
    assert.equal(playoffOrderLabel(g),label);
    const form=draftEditor(g,draftPlan(g));
    assert.match(form,new RegExp(' selected>'+label+'</option>'));
    assert.doesNotMatch(form,/Join order/);
  }
});

test('draft meeting exports use UTC and contain no league credentials',()=>{
  const g=league();
  g.invite='private';g.token='secret';
  const file=calendarFile(g);
  assert.match(file,/DTSTART:20261227T161000Z\r\n/);
  assert.ok(file.includes('SUMMARY:Sunday\\, crew\\; kickoff - Opening draft'));
  assert.equal(new Date(localDate(g.draftPlans.opening.scheduledAt)).getTime(),g.draftPlans.opening.scheduledAt);
  g.picks=[{id:'x',seat:0,round:1}];
  assert.equal(JSON.parse(picksFile(g)).picks[0].player,'First pick');
  assert.doesNotMatch(file+meetingText(g)+picksFile(g),/private|secret/);
});

test('the slow clock is readable in draft settings, meeting details and a paused room',()=>{
  const g=league();
  g.draftPlans.opening.seconds=3600;
  const selected=/<option value="3600" selected>1 hour<\/option>/;
  assert.match(draftEditor(g,draftPlan(g)),selected);
  assert.match(attendance(g,1),/1 hour per pick/);
  assert.match(meetingText(g),/1 hour per pick/);
  g.phase='draft';g.pickDeadline=now+3_600_000;
  assert.equal(countdown(g,now),'1:00:00');
  assert.equal(countdown(g,now+1000),'59:59');
  assert.equal(countdown(g,g.pickDeadline),'0:00');
  g.paused=true;g.remainingMs=3_600_000;
  assert.equal(countdown(g,now+120000),'1:00:00');
  assert.match(draftControls(g,true),selected);
});

test('clock and reset controls distinguish paused, completed and locked drafts',()=>{
  const g=league();
  g.phase='draft';g.pickDeadline=now+60000;
  assert.equal(countdown(g,now+490), '1:00');
  assert.equal(countdown(g,now+59100),'0:01');
  assert.equal(countdown(g,now+60000),'0:00');
  g.paused=true;g.remainingMs=22000;
  assert.equal(countdown(g,now+120000),'0:22');
  assert.equal(draftControls(g,false),'');
  assert.match(draftControls(g,true),/Save clock/);
  assert.equal(canReset(g),true);
  g.phase='week';
  assert.equal(canReset(g),true);
  g.live.games[0].status='live';
  assert.equal(canReset(g),false);
  g.live.games[0].status='scheduled';
  g.now=g.deadline;
  assert.equal(canReset(g),false);
  g.now=now;g.weeks=[{}];
  assert.equal(canReset(g),false);
});

test('slow drafts publish league hours and count only the active part of a turn',()=>{
  const g=league(), start=Date.UTC(2027,0,6,6,30);
  const quietHours={start:'02:00',end:'10:00',timeZone:'America/New_York'};
  Object.assign(g.draftPlans.opening,{seconds:7200,quietHours});
  const form=draftEditor(g,draftPlan(g));
  for(const hours of [1,2,4,8,12,24])assert.match(form,new RegExp('data-hours="'+hours+'"'));
  assert.match(form,/name="autoPause" checked/);
  for(const view of [draftSummary(g),meetingText(g),attendance(g,0)]){
    assert.match(view,/2 hours per pick/);
    assert.match(view,/2:00 AM – 10:00 AM · America\/New York/);
  }
  g.phase='draft';
  g.deadline=start+86400000;
  g.pickDeadline=start+10*3600000;
  assert.equal(countdown(g,start),'2:00:00');
  assert.equal(countdown(g,start+3600000),'1:30:00');
  assert.equal(countdown(g,start+8*3600000),'1:30:00');
  assert.equal(countdown(g,start+9*3600000),'1:00:00');
  assert.match(clockNote(g,start+3600000),/Picks open · Clock resumes at/);
  assert.equal(clockNote(g,start+9*3600000),'');
  g.pickDeadline=g.deadline=start+2*3600000;
  assert.equal(countdown(g,start+3600000),'Frozen');
  assert.match(clockNote(g,start+3600000),/Picks open until kickoff/);
  assert.equal(countdown(g,g.deadline),'0:00');
  assert.equal(clockNote(g,g.deadline),'');
  g.paused=true;
  g.remainingMs=123000;
  assert.equal(countdown(g,start+3600000),'2:03');
  assert.equal(clockNote(g,start+3600000),'');
});

test('finish estimates include pauses, distinguish pending schedules and skip playoff keepers',()=>{
  const g=league();
  const plan={...draftPlan(g),scheduledAt:null,seconds:3600};
  g.deadline=g.live.games[0].startsAt=now+13*3600000;
  assert.equal(!!finishEstimate(g,plan).warning,false);
  assert.match(finishEstimate(g,plan).title,/Estimated finish/);
  assert.match(finishEstimate(g,plan).note,/at full time with the room open/);
  plan.quietHours={start:'22:00',end:'06:00',timeZone:'UTC'};
  assert.equal(finishEstimate(g,plan).warning,true);
  g.schedulePending=true;
  const estimate=finishEstimate(g,plan);
  assert.equal(!!estimate.warning,false);
  assert.match(estimate.note,/12 picks.*kickoff pending/);
  g.phase='cut';g.field=['SEA','DEN'];g.config.playoffRoster={WR:2,BN:1};
  assert.match(finishEstimate(g,plan).note,/36 picks/);
  plan.scheduledAt=now+60000;
  plan.quietHours={start:'22:00',end:'21:59',timeZone:'UTC'};
  assert.match(finishEstimate(g,plan).title,/Over a year/);
});

test('autopick is distinct from an untimed manual draft',()=>{
  const g=league();
  Object.assign(g.draftPlans.opening,{autopick:true,seconds:0});
  assert.match(draftSummary(g),/Autopick/);
  assert.match(attendance(g,0),/Every roster fills/);
  assert.match(finishEstimate(g,draftPlan(g)).title,/Filled at start/);
  delete g.draftPlans.opening.autopick;
  assert.match(draftSummary(g),/No timer/);
});

test('an unsupported league zone falls back to the server deadline',()=>{
  const g=league();
  Object.assign(g.draftPlans.opening,{seconds:3600,quietHours:{start:'22:00',end:'06:00',timeZone:'Example/Unsupported'}});
  assert.match(finishEstimate(g,draftPlan(g)).title,/time zone/);
  g.phase='draft';g.pickDeadline=now+180000;
  assert.equal(countdown(g,now),'3:00');
  assert.match(clockNote(g,now),/^Pick due/);
});

test('pending lobbies show joined managers and keep check-in closed until kickoff times are confirmed',()=>{
  const g=league();
  g.schedulePending=true;
  const pending=attendance(g,0);
  assert.doesNotMatch(pending,/data-act="ready"|class="checked-in"|of 3 ready|data-act="calendar"/);
  assert.equal(pending.match(/>Joined</g).length,3);
  delete g.schedulePending;
  const open=attendance(g,0);
  assert.match(open,/data-act="ready"/);
  assert.match(open,/2 of 3 ready/);
});
