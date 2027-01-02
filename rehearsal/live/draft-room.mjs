// Presentation and local edits only. The server owns order, clocks and picks.
import {draftChoice, queueLimit, draftPlan, pickSeconds, kickoff, period, playoffSeedOrder, standings, withLive} from './field.mjs';
import {slowSeconds, activeMs, clockEnd, quietEnd, validQuietHours} from '../../packages/domain/src/draft-time.mjs';
import {createEligibility, rosterSize, rosterSpec} from './roster.mjs';

const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=ms=>new Date(ms).toLocaleString(undefined,{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
const button=(label,act,cls='')=>'<button type="button" class="'+cls+'" data-act="'+act+'">'+label+'</button>';
const option=(v,label,sel)=>'<option value="'+v+'"'+(sel?' selected':'')+'>'+label+'</option>';
const duration=(s,compact=false)=>slowSeconds.includes(s)?s/3600+(s===3600?' hour':' hours'):s+(compact?'s':' seconds');
const timerOptions=n=>pickSeconds.map(s=>option(s,s?duration(s):'Off',s===n)).join('');
const styleName=plan=>plan.style==='linear'?'Linear':'Snake';
const slow=plan=>slowSeconds.includes(plan.seconds);
export const timerLabel=plan=>plan.autopick?'Autopick':plan.seconds?duration(plan.seconds,true)+' per pick':'No timer';
export const draftType=plan=>plan.autopick?'Autopick':slow(plan)?'Slow draft':'Standard';
function shortTime(value){
  const [hour,minute]=value.split(':');
  return (Number(hour)%12||12)+':'+minute+(Number(hour)<12?' AM':' PM');
}
export const pauseLabel=({quietHours:q})=>q?.start&&q.end&&q.start!==q.end?
  shortTime(q.start)+' – '+shortTime(q.end)+' · '+q.timeZone.replaceAll('_',' '):'';
const pauseLine=plan=>pauseLabel(plan)?'<br>Clock pauses '+esc(pauseLabel(plan)):'';
const phaseTitle=g=>g.field?'Playoff draft':'Opening draft';
const meetingLabel=plan=>plan.scheduledAt?esc(time(plan.scheduledAt)):'On demand';
const seatName=(g,seat)=>esc(g.managers[seat].name);
const invited=g=>g.field?g.finalists:g.managers.map((m,i)=>i).filter(i=>!g.managers[i].bot);
const orderNames={standings:'Standings',reverse:'Reverse standings',custom:'Custom'};
function playoffMode(g,plan){
  if(!g.field)return Array.isArray(plan.playoffOrder)?'custom':plan.playoffOrder??'standings';
  if(plan.order.every((seat,i)=>seat===g.finalists[i]))return 'standings';
  return plan.order.every((seat,i)=>seat===g.finalists.at(-i-1))?'reverse':'custom';
}
export function playoffOrderLabel(g){
  return orderNames[playoffMode(g,draftPlan(g))];
}
export const waiting=g=>g.phase==='lobby'||g.phase==='cut';
export const drafting=g=>g.phase==='draft'||g.phase==='supplemental';
export const missingSeats=g=>draftPlan(g).order.filter(i=>!g.readySeats?.includes(i));
export function draftSummary(g){
  const plan=draftPlan(g);
  return styleName(plan)+' · '+timerLabel(plan)+'<br>'+meetingLabel(plan)+pauseLine(plan);
}
export function draftDeadline(g){
  const first=kickoff(g.live?.games);
  return Math.min(first??Infinity,g.deadline??Infinity);
}
export function canReset(g){
  const beforeGames=g.phase==='week'&&!g.weeks.length||g.phase==='playoff'&&!g.history.length&&g.round===0;
  return (drafting(g)||beforeGames)&&g.now<draftDeadline(g)&&!!g.live?.games?.length&&g.live.games.every(s=>s.status==='scheduled');
}

export function localDate(ms){
  if(!ms)return '';
  const d=new Date(ms);
  return new Date(ms-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
export function moveSeat(order,from,to){
  if(![from,to].every(i=>Number.isInteger(i)&&i>=0&&i<order.length))return;
  order.splice(to,0,order.splice(from,1)[0]);
}
function shuffle(order){
  for(let i=order.length-1;i>0;i--)moveSeat(order,Math.floor(Math.random()*(i+1)),i);
}

// The playoff room can have a keeper occupying a team's final turns.
// Show the actual unreserved seats, without moving anyone's bracket matchup.
export function firstRounds(g,plan){
  const teamMode=g.field&&g.config.format==='team';
  const size=g.field?rosterSize(rosterSpec(g.config,true)):g.config.size;
  const seats=teamMode?g.teams.map((_,i)=>{
    const seat=plan.order[i%plan.order.length],number=1+Math.floor(i/plan.order.length);
    return g.teams.find(t=>t.seat===seat&&t.number===number);
  }):plan.order.map(seat=>({seat}));
  const rounds=g.field&&!teamMode?size*16/plan.order.length-g.config.size:size;
  return Array.from({length:Math.min(2,rounds)},(_,r)=>{
    const open=seats.filter(t=>!teamMode||t.keepers.length+r<size);
    return r&&plan.style==='snake'?open.reverse():open;
  });
}
function preview(g,plan){
  if(g.phase==='week'){
    const current=withLive(g);
    const ranked=current!==g||g.weeks.length?standings(current):null;
    const note=ranked?(g.live?.partial?'Partial scores':'Based on current standings'):'Names appear when scoring begins';
    return '<p>'+note+' · Final after Week 18</p>'+playoffSeedOrder(plan.playoffOrder,g.config.advance).map((seed,i)=>
      '<div class="row"><span>'+(ranked?(i+1)+'. '+seatName(g,ranked[seed-1].seat):'Pick '+(i+1))+'</span><b>Seed '+seed+'</b></div>').join('');
  }
  const turns=firstRounds(g,plan);
  const width=turns[0]?.length??0;
  const lines=turns.map((seats,i)=>'<div><h3>Round '+(i+1)+'</h3>'+
    seats.map(({seat,number},index)=>'<div><small>'+(index+1+(i?width:0))+'</small><span>'+seatName(g,seat)+(number?' · T'+number:'')+'</span></div>').join('')+'</div>');
  return '<strong>'+meetingLabel(plan)+'</strong><p>'+styleName(plan)+' · '+timerLabel(plan)+pauseLine(plan)+'</p>'+
    (width?'<div class="round-preview">'+lines.join('')+'</div>':'<p>Keepers fill every spot.</p>')+
    (g.field?'<p>Keeper slots are skipped. The bracket stays the same.</p>':'');
}

function zoneOptions(selected){
  const common=['America/New_York','America/Chicago','America/Denver','America/Los_Angeles','America/Phoenix',
    'America/Anchorage','Pacific/Honolulu','UTC',Intl.DateTimeFormat().resolvedOptions().timeZone,selected];
  const zones=new Set([...common,...(Intl.supportedValuesOf?.('timeZone')??[])]);
  return [...zones].filter(Boolean).map(zone=>option(esc(zone),esc(zone.replaceAll('_',' ')),zone===selected)).join('');
}
function timingControls(plan){
  const scheduled=!!plan.scheduledAt;
  const q=plan.quietHours??{start:'02:00',end:'10:00',timeZone:'America/New_York'};
  return '<fieldset class="draft-types"><legend>Draft type</legend><div class="phase-switch">'+
    '<button type="button" data-mode="standard">Standard</button><button type="button" data-mode="slow">Slow draft</button>'+
    '<button type="button" data-mode="auto">Autopick</button></div></fieldset>'+
    '<label data-standard>Pick clock<select name="seconds">'+timerOptions(plan.seconds)+'</select></label>'+
    '<div data-slow hidden><fieldset><legend>Time per pick</legend><div class="slow-picks">'+
      slowSeconds.map(s=>'<button type="button" data-hours="'+s/3600+'" aria-label="'+duration(s)+'">'+s/3600+'h</button>').join('')+'</div></fieldset>'+
    '<label class="auto-pause">Overnight auto-pause<input type="checkbox" role="switch" name="autoPause"'+(plan.quietHours?' checked':'')+'></label>'+
    '<div data-pause-hours hidden><div class="grid">'+
      '<label>Pause from<input type="time" name="quietStart" value="'+esc(q.start)+'"></label>'+
      '<label>Resume at<input type="time" name="quietEnd" value="'+esc(q.end)+'"></label></div>'+
      '<label>League time zone<select name="quietZone">'+zoneOptions(q.timeZone)+'</select></label></div></div>'+
    '<p class="hint" data-clock-hint></p>'+
    '<div class="grid"><label>Draft time<select name="meeting">'+option('now','On demand',!scheduled)+option('scheduled','Set a time',scheduled)+'</select></label>'+
    '<label>Draft order<select name="style">'+option('snake','Snake',plan.style==='snake')+option('linear','Linear',plan.style==='linear')+'</select></label></div>'+
    '<div data-schedule'+(scheduled?'':' hidden')+'><label>Your local date and time<input type="datetime-local" name="scheduledAt" value="'+localDate(plan.scheduledAt)+'"></label>'+
    '<button type="button" class="quiet" data-later>Schedule later</button></div>'+
    '<p class="hint" data-time-hint></p><div class="finish-estimate" data-finish role="status"></div>';
}

// Count only open slots. Qualifiers keep the players they drafted in the opening round.
export function finishEstimate(g,plan){
  const count=g.field?16*rosterSize(rosterSpec(g.config,true))-plan.order.length*g.config.size:plan.order.length*g.config.size;
  const start=plan.scheduledAt??g.now,end=draftDeadline(g);
  const pending=g.schedulePending||!Number.isFinite(end);
  const deadline=pending?'NFL kickoff pending.':'Kickoff · '+time(end);
  if(plan.quietHours&&!validQuietHours(plan.quietHours))return {title:'Check the auto-pause times and time zone',note:deadline};
  if(!count)return {title:'Keepers fill every spot',note:'No picks needed.'};
  if(!g.field&&plan.order.length<2)return {title:'Invite another manager for an estimate',note:deadline};
  const picks=count+' picks';
  if(plan.autopick)return {title:picks+' · Filled at start',note:deadline};
  if(!plan.seconds)return {title:picks+' · No time limit per pick',note:pending?deadline:'Remaining picks fill at kickoff · '+time(end)};
  const budget=count*plan.seconds*1000;
  if(pending&&!plan.scheduledAt){
    const minutes=Math.ceil(budget/60000),hours=Math.floor(minutes/60);
    const span=(hours?hours+'h ':'')+(minutes%60?minutes%60+'m ':'');
    return {title:span+'of pick time',note:picks+' at full time'+(plan.quietHours?', plus daily pauses':'')+'. '+deadline};
  }
  // Bound previews for unusually long clocks with very short active windows.
  const year=365*86400000;
  const finish=budget>activeMs(start,start+year,plan.quietHours)?Infinity:clockEnd(start,budget,plan.quietHours);
  const basis=plan.scheduledAt?'scheduled start':'starting now';
  const title=Number.isFinite(finish)?'Estimated finish · '+time(finish):'Over a year at full time';
  const note=picks+' at full time with the room open, '+basis+'. ';
  if(!pending&&finish>=end)return {
    warning:true,title:'The draft could run past kickoff',
    note:note+title+'. Remaining picks fill at kickoff · '+time(end)
  };
  return {title,note:note+deadline};
}

export function draftEditor(g,plan){
  const mode=playoffMode(g,plan);
  const qualifying=g.phase==='week';
  const timing=qualifying?'':timingControls(plan);
  const seats=qualifying?'':
    '<div class="order-header"><h3>'+(g.field?'Finalists':'Opening draft order')+'</h3><span data-seat-count></span></div>'+
    (g.field?'':'<p class="hint">New managers join at the end.</p>')+
    '<div class="buttons order-actions"><button type="button" data-shuffle>Randomize</button><button type="button" data-original>'+(g.field?'Standings':'Join order')+'</button></div>'+
    '<div data-order></div>';
  return '<form id="settings" data-editor="draft" aria-labelledby="setup-title" novalidate>'+
    '<section><h2 id="setup-title">'+(qualifying?'Playoff draft':phaseTitle(g))+' settings</h2>'+timing+
    '<label>Playoff draft order<select name="playoffOrder" aria-describedby="order-hint">'+
      Object.entries(orderNames).map(([value,name])=>option(value,name,value===mode)).join('')+'</select></label>'+
    '<p class="hint" id="order-hint"></p><div data-seed-order hidden></div>'+seats+
    '<span data-announcement class="visually-hidden" role="status"></span></section>'+
    '<aside><section class="setup-preview"><h3>'+(qualifying?'Projected order':'Pick preview')+'</h3><div class="setup-summary"></div></section>'+
    '<div class="setup-footer"><p role="alert" hidden></p><p data-risk hidden>Auto-picks may be needed at kickoff.</p><div>'+button('Cancel','cancel-settings')+
    '<button type="submit" class="primary">'+(qualifying?'Save playoff order':'Save draft settings')+'</button></div></div></aside></form>';
}

export function bindDraftEditor(form,editor,g){
  const plan=editor.draft;
  const get=selector=>form.querySelector(selector);
  const {meeting,scheduledAt,style,seconds,playoffOrder,autoPause,quietStart,quietEnd:resume,quietZone}=form.elements;
  let mode=plan.autopick?'auto':slow(plan)?'slow':'standard';
  let standardTime=mode==='standard'?plan.seconds:60,slowTime=slow(plan)?plan.seconds:3600;
  // Keep the full list in the paused-room control. In setup, show slow durations as buttons.
  if(seconds)for(const item of seconds.options)item.hidden=slowSeconds.includes(Number(item.value));
  const hasRule=!!plan.playoffOrder;
  const positions=()=>g.field?plan.order:playoffSeedOrder(plan.playoffOrder,g.config.advance);
  let custom=playoffOrder.value==='custom'?positions():null;
  function orderRowsFor(order,seeds=false){
    return order.map((id,index)=>{
      const name=seeds?'Seed '+id:seatName(g,id);
      const seed=g.field&&!seeds?'<small>Seed '+(g.finalists.indexOf(id)+1)+'</small>':'';
      const rank=order.map((_,j)=>option(j,j+1,index===j)).join('');
      return '<div class="seat-row" '+(seeds?'data-draft-seed':'data-draft-seat')+'="'+id+'"><select aria-label="Draft position for '+name+'">'+rank+'</select>'+
        '<b>'+name+seed+'</b><button type="button" data-up aria-label="Move '+name+' up"'+(!index?' disabled':'')+'>↑</button>'+
        '<button type="button" data-down aria-label="Move '+name+' down"'+(index===order.length-1?' disabled':'')+'>↓</button></div>';
    }).join('');
  }
  function orderRows(){
    if(g.phase!=='week'){
      const count=plan.order.length;
      get('[data-seat-count]').textContent=count+(g.field?' qualified':' joined');
      get('[data-shuffle]').disabled=get('[data-original]').disabled=count<2;
      get('[data-order]').innerHTML=orderRowsFor(plan.order);
    }
    const seeds=get('[data-seed-order]');
    seeds.hidden=g.field!=null||playoffOrder.value!=='custom';
    seeds.innerHTML=seeds.hidden?'':orderRowsFor(plan.playoffOrder,true);
    const priority=playoffOrder.value==='standings'?'First place picks first.':
      playoffOrder.value==='reverse'?'The last qualifier picks first.':
      g.field?'Set the pick order below.':'Arrange qualifiers by finishing position after Week 18.';
    get('#order-hint').textContent=priority+' Matchups stay the same. Draft order is the last playoff tiebreaker.';
  }
  function update(){
    if(g.phase==='week'){
      get('.setup-summary').innerHTML=preview(g,plan);
      return;
    }
    const scheduled=meeting.value==='scheduled',end=draftDeadline(g);
    get('[data-schedule]').hidden=!scheduled;
    const when=scheduledAt.value?new Date(scheduledAt.value).valueOf():NaN;
    plan.scheduledAt=scheduled&&Number.isFinite(when)?when:null;
    const overnight=mode==='slow'&&autoPause.checked;
    const hours={start:quietStart.value,end:resume.value,timeZone:quietZone.value};
    plan.style=style.value;
    plan.seconds=mode==='slow'?slowTime:mode==='standard'?standardTime:0;
    seconds.value=String(plan.seconds);
    if(mode==='auto')plan.autopick=true;
    else delete plan.autopick;
    if(overnight)plan.quietHours=hours;
    else delete plan.quietHours;
    get('[data-standard]').hidden=mode!=='standard';
    get('[data-slow]').hidden=mode!=='slow';
    get('[data-pause-hours]').hidden=!overnight;
    for(const b of form.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(mode===b.dataset.mode));
    for(const b of form.querySelectorAll('[data-hours]'))b.setAttribute('aria-pressed',String(slowTime===Number(b.dataset.hours)*3600));
    get('[data-clock-hint]').textContent=plan.autopick?'Every roster fills immediately, using private queues first, then league rank.':
      overnight?'Picks stay open. If you pick during the pause, the next manager gets their full clock when it resumes.':
      plan.seconds?'When time runs out, the first eligible player in your queue is picked, then league rank applies.':'Turns stay open until a pick or kickoff.';
    const whenReady=g.schedulePending?'Drafting opens when the NFL confirms kickoff times. ':
      scheduled?'Times display locally. You still start the draft. ':'Start manually or schedule later. ';
    get('[data-time-hint]').textContent=whenReady+(plan.style==='snake'?'Order reverses each round.':'Order repeats each round.');
    let issue='';
    if(g.now>=end)issue='Draft settings locked at kickoff.';
    else if(overnight&&!validQuietHours(hours))issue=!hours.start||!hours.end||hours.start===hours.end?
      'Choose different pause and resume times.':'Choose a league time zone this device supports.';
    else if(scheduled){
      if(!plan.scheduledAt||localDate(when)!==scheduledAt.value)issue='Choose a valid local date and time.';
      else if(when<=g.now)issue='Choose a future time or switch to On demand.';
      else if(when>=end)issue=g.schedulePending?'Choose an earlier meeting or wait for confirmed kickoff times.':'Choose a time before kickoff.';
    }
    const finish=get('[data-finish]');
    finish.hidden=!!issue;
    get('[data-risk]').hidden=true;
    if(!issue){
      const estimate=finishEstimate(g,plan);
      finish.classList.toggle('late',!!estimate.warning);
      get('[data-risk]').hidden=!estimate.warning;
      const content='<b>'+esc(estimate.title)+'</b>'+esc(estimate.note);
      if(finish.innerHTML!==content)finish.innerHTML=content;
    }
    const warning=get('[role=alert]');
    warning.textContent=issue;warning.hidden=!issue;
    get('[type=submit]').disabled=!!issue;
    get('.setup-summary').innerHTML=preview(g,plan);
  }
  function move(row,to,selector){
    const seeds=row.hasAttribute('data-draft-seed');
    const id=Number(seeds?row.dataset.draftSeed:row.dataset.draftSeat);
    const order=seeds?plan.playoffOrder:plan.order;
    moveSeat(order,order.indexOf(id),to);
    if(g.field||seeds){
      playoffOrder.value='custom';
      custom=order.slice();
    }
    orderRows();update();
    const after=get((seeds?'[data-draft-seed="':'[data-draft-seat="')+id+'"]');
    (after.querySelector(selector+':enabled')??after.querySelector('select')).focus({preventScroll:true});
    after.scrollIntoView({block:'nearest'});
    get('[data-announcement]').textContent=(seeds?'Seed '+id:g.managers[id].name)+' moved to position '+(to+1)+'.';
  }
  function setPriority(){
    const mode=playoffOrder.value;
    if(mode==='custom'){
      custom??=positions();
      if(g.field)plan.order=custom.slice();
      else plan.playoffOrder=custom.slice();
    }else if(g.field){
      plan.order=g.finalists.slice();
      if(mode==='reverse')plan.order.reverse();
    }else if(mode==='standings'&&!hasRule){
      delete plan.playoffOrder;
    }else plan.playoffOrder=mode;
    orderRows();
  }
  form.addEventListener('change',event=>{
    if(event.target===playoffOrder)setPriority();
    if(event.target===seconds){
      const next=Number(seconds.value);
      if(slowSeconds.includes(next)){mode='slow';slowTime=next;}
      else standardTime=next;
    }
    const row=event.target.closest('.seat-row');
    if(row)move(row,Number(event.target.value),'select');
    else update();
  });
  for(const input of [scheduledAt,quietStart,resume])input?.addEventListener('input',update);
  form.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if(!b)return;
    if(b.dataset.mode){
      mode=b.dataset.mode;
      update();
    }else if(b.dataset.hours){
      slowTime=Number(b.dataset.hours)*3600;
      update();
    }else if(b.matches('[data-later]')){
      meeting.value='now';
      meeting.focus();update();
    }else if(b.matches('[data-up],[data-down]')){
      const row=b.closest('.seat-row');
      const up=b.hasAttribute('data-up');
      move(row,row.querySelector('select').selectedIndex+(up?-1:1),up?'[data-up]':'[data-down]');
    }else if(b.matches('[data-shuffle],[data-original]')){
      if(b.hasAttribute('data-shuffle')){
        shuffle(plan.order);
        if(g.field){custom=plan.order.slice();playoffOrder.value='custom';}
      }else{
        plan.order=invited(g).slice();
        if(g.field)playoffOrder.value='standings';
      }
      orderRows();update();
      get('[data-announcement]').textContent='Draft order updated. '+g.managers[plan.order[0]].name+' picks first.';
    }
  });
  orderRows();update();
  return next=>{
    g=next;
    if(!g.field&&custom&&custom.length!==g.config.advance){
      custom=playoffSeedOrder(custom,g.config.advance);
      if(Array.isArray(plan.playoffOrder))plan.playoffOrder=custom.slice();
      orderRows();
    }
    // Append arrivals without discarding the commissioner's pending reorder.
    const additions=invited(g).filter(seat=>!plan.order.includes(seat));
    if(additions.length){
      plan.order.push(...additions);
      const initial=JSON.parse(editor.original);
      initial.order.push(...additions);
      editor.original=JSON.stringify(initial);
      orderRows();
    }
    update();
  };
}

export function attendance(g,me){
  const plan=draftPlan(g),ready=g.schedulePending?[]:g.readySeats??[];
  const here=ready.includes(me),waitingCount=missingSeats(g).length;
  const member=plan.order.includes(me);
  const open=!g.schedulePending&&g.now<draftDeadline(g);
  const count=g.schedulePending?'':(plan.order.length-waitingCount)+' of '+plan.order.length+' ready';
  const rows=plan.order.map((seat,i)=>{
    const status=ready.includes(seat)?'<b class="checked-in">Ready</b>':'<b>'+(g.phase==='lobby'?'Joined':'Waiting')+'</b>';
    return '<div class="row"><span>'+(i+1)+'. '+seatName(g,seat)+(seat===me?' · You':'')+
      (seat===0?'<small>Commissioner</small>':'')+'</span>'+status+'</div>';
  });
  // Everyone in the lobby drafts. After the cut, check-in covers finalists only.
  const list=g.phase==='lobby'?
    '<div class="managers"><div class="section-line"><h2>Managers</h2><span>'+count+'</span></div>'+
    '<p class="hint">Draft order</p>'+rows.slice(0,6).join('')+
    (rows.length>6?'<details><summary>'+(rows.length-6)+' more '+(rows.length===7?'manager':'managers')+'</summary>'+rows.slice(6).join('')+'</details>':'')+'</div>':
    '<details class="attendance"><summary>Draft order · '+count+'</summary>'+rows.join('')+'</details>';
  const mode=plan.autopick?'Every roster fills when the commissioner starts.':plan.scheduledAt?'Commissioner starts the draft.':'';
  return '<div class="draft-meeting"><div><b>'+(plan.scheduledAt?meetingLabel(plan):'Manual start')+'</b><small>'+styleName(plan)+' · '+timerLabel(plan)+pauseLine(plan)+'</small>'+(mode?'<small>'+mode+'</small>':'')+'</div>'+
    (open&&member?button(here?'Not ready':'I’m ready','ready',''):'')+'</div>'+
    (here&&open?'<p class="hint">Stay on this page to keep your check-in active.</p>':'')+
    (plan.scheduledAt&&open?'<div class="buttons">'+button('Add to calendar','calendar')+button('Copy details','copy-meeting')+'</div>':'')+list;
}

export function meetingText(g){
  const plan=draftPlan(g);
  return [g.label+' · '+phaseTitle(g),time(plan.scheduledAt),styleName(plan)+' · '+timerLabel(plan),
    plan.quietHours?'Clock pauses '+pauseLabel(plan)+'. Picks stay open.':'',
    plan.autopick?'Every roster fills when the commissioner starts.':'The commissioner starts the draft.'].filter(Boolean).join('\n');
}
export function calendarFile(g){
  const {scheduledAt}=draftPlan(g);
  const stamp=ms=>new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const name=g.label.replaceAll('\\','\\\\').replace(/[,;]/g,c=>'\\'+c).replace(/[\r\n]/g,' ');
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Howie SZN//Draft//EN','BEGIN:VEVENT',
    'UID:'+crypto.randomUUID()+'@howieszn','DTSTAMP:'+stamp(g.now),'DTSTART:'+stamp(scheduledAt),
    'DURATION:PT1H','SUMMARY:'+name+' - '+phaseTitle(g),'DESCRIPTION:The commissioner starts the draft in Howie SZN.',
    'BEGIN:VALARM','TRIGGER:-PT15M','ACTION:DISPLAY','DESCRIPTION:Draft begins soon','END:VALARM',
    'END:VEVENT','END:VCALENDAR',''].join('\r\n');
}

export function countdown(g,now){
  const plan=draftPlan(g);
  if(!plan.seconds)return 'Clock off';
  // Older browsers may not recognize a newer IANA zone. The server deadline is still authoritative.
  const q=validQuietHours(plan.quietHours)?plan.quietHours:undefined;
  const remaining=g.paused?g.remainingMs:g.pickDeadline==null?NaN:activeMs(now,g.pickDeadline,q);
  if(!Number.isFinite(remaining))return 'Waiting';
  // A quiet window can consume the rest of the time before kickoff. Picks still count.
  if(!g.paused&&remaining===0&&now<g.pickDeadline)return 'Frozen';
  const seconds=Math.max(0,Math.ceil(remaining/1000));
  const minutes=Math.floor(seconds/60);
  const prefix=minutes>=60?Math.floor(minutes/60)+':'+String(minutes%60).padStart(2,'0'):minutes;
  return prefix+':'+String(seconds%60).padStart(2,'0');
}
export function clockNote(g,now){
  if(g.paused||now>=g.deadline)return '';
  const {quietHours}=draftPlan(g);
  if(quietHours&&!validQuietHours(quietHours))return g.pickDeadline==null?'':'Pick due · '+time(g.pickDeadline);
  const resumes=quietEnd(now,quietHours);
  if(resumes==null)return '';
  if(resumes>=g.deadline)return 'Clock paused · Picks open until kickoff';
  const local=new Date(resumes).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit',timeZoneName:'short'});
  return 'Picks open · Clock resumes at '+local;
}
export function draftControls(g,host){
  const paused=g.paused,plan=draftPlan(g);
  const last=g.picks.at(-1);
  const reset=canReset(g)?button('Reset draft','reset-review','danger'):'';
  if(!host)return '';
  if(!drafting(g))return reset?'<div class="buttons">'+reset+'</div>':'';
  const options=paused?
    '<label>Pick clock<select name="pausedSeconds">'+timerOptions(plan.seconds)+'</select></label>'+
    '<p class="hint">Changing the clock gives the next pick a full turn.'+(plan.quietHours?' Choosing a clock under one hour or Off removes auto-pause.':'')+'</p>'+button('Save clock','timer','wide')+
    (last?'<p class="hint">Last pick · '+seatName(g,last.seat)+' selected '+esc(g.players[last.id].name)+'.</p>'+button('Undo last pick','undo','wide'):''):
    '<div class="buttons">'+(!plan.seconds?button('Autopick once','force-pick'):'')+
    button('Finish round','finish-round')+button('Finish draft','finish')+'</div>';
  return '<details data-draft-controls'+(paused?' open':'')+'><summary aria-label="Commissioner controls"><span>Commissioner </span>controls</summary>'+options+
    (reset?'<div class="buttons">'+reset+'</div>':'')+'</details>';
}
export function draftActivity(g){
  if(!g.draftLog?.length)return '';
  return '<details class="card"><summary>Draft activity</summary>'+g.draftLog.slice().reverse().map(item=>
    '<p><b>'+esc(time(item.at))+'</b><br>'+esc(item.text)+'</p>').join('')+'</details>';
}

export function download(name,content,type){
  const anchor=document.createElement('a');
  anchor.href=URL.createObjectURL(new Blob([content],{type}));
  anchor.download=name;document.body.appendChild(anchor);anchor.click();anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(anchor.href),60000);
}
export function picksFile(g){
  return JSON.stringify({league:g.label,draft:phaseTitle(g),plan:draftPlan(g),
    picks:g.picks.map(({id,seat,team,round},i)=>({pick:i+1,round,manager:g.managers[seat].name,
      team:team===undefined?undefined:g.teams[team].number,id,player:g.players[id].name}))},null,2);
}
// Bind confirmation to exactly the revision, draft and picks being reviewed.
export function reviewReset({game:g,revision},submit){
  const dialog=document.createElement('dialog');
  dialog.className='reset-draft';dialog.setAttribute('aria-labelledby','reset-title');
  dialog.innerHTML='<h2 id="reset-title">Reset '+phaseTitle(g).toLowerCase()+'?</h2>'+
    '<strong>'+esc(g.label)+' · '+g.picks.length+' of '+g.turns.length+' picks</strong>'+
    '<p>'+(g.field?'Remove playoff picks and lineup changes. Return to the playoff cut with the original keepers, regular-season results and bracket.':
      'Remove opening picks and lineups. Everyone returns to the League tab and invitations reopen.')+'</p>'+
    (!g.field&&g.waiverState?'<p>All pickups and pending claims will be cleared. Waiver budgets and priority will reset.</p>':'')+
    '<p>Draft queues clear. Managers keep access. League rules, draft order and meeting time stay saved. Everyone checks in again.</p>'+
    (g.picks.length?'<button type="button" class="quiet" data-download>Download picks</button>':'')+
    '<label><input type="checkbox" name="confirmReset">I understand these picks will be permanently cleared.</label>'+
    '<div class="buttons"><button type="button" data-back>Cancel</button><button type="button" data-act="reset-draft" disabled>Reset draft</button></div>';
  document.body.appendChild(dialog);
  const ack=dialog.querySelector('input'),reset=dialog.querySelector('[data-act=reset-draft]');
  dialog.querySelector('[data-download]')?.addEventListener('click',()=>download('HowieSZN-picks.json',picksFile(g),'application/json'));
  dialog.querySelector('[data-back]').onclick=()=>dialog.close();
  ack.onchange=()=>{reset.disabled=!ack.checked;};
  reset.onclick=()=>{
    if(!ack.checked)return;
    dialog.close();
    submit({revision,action:{type:'reset-draft',confirm:true,pickCount:g.picks.length,period:period(g)}});
  };
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
  return dialog;
}

// Edits describe a single viewer's priorities. Send the starting order too,
// so an outdated phone tab can never overwrite newer changes on the desktop.
export function queueEdit(g,command,id){
  const expectedQueue=g.queue??[],assetIds=[...expectedQueue];
  const i=assetIds.indexOf(id);
  if(command==='queue-toggle'){
    if(i===-1)assetIds.push(id);
    else assetIds.splice(i,1);
  }else{
    const next=i+(command==='queue-up'?-1:1);
    if(i===-1||next<0||next>=assetIds.length)return null;
    [assetIds[i],assetIds[next]]=[assetIds[next],assetIds[i]];
  }
  return {type:'queue',assetIds,expectedQueue};
}

export function queueToggle(g,id){
  const rank=(g.queue??[]).indexOf(id)+1,name=esc(g.players[id].name);
  const label=rank?'Remove '+name+' from queue':'Queue '+name;
  return '<button type="button" class="queue-toggle" data-act="queue-toggle" data-id="'+esc(id)+
    '" aria-label="'+label+'" aria-pressed="'+!!rank+'">'+(rank?'✓ '+rank:'Queue')+'</button>';
}

export function queueList(g,seat){
  const queue=g.queue??[],turn=drafting(g)&&g.turns[g.picks.length];
  const mine=turn&&turn.seat===seat&&!g.paused;
  const fits=mine&&createEligibility(g);
  const next=mine&&draftChoice(g,queue,fits,true);
  const hidden=g.phase==='draft'&&g.managers[seat].excludeEliminated;
  const intro='Only you can see this queue. Autopick takes the first eligible player, then falls back to league rank.';
  const note=mine&&next?'<div class="queue-next">Next autopick · <strong>'+esc(g.players[next].name)+'</strong>'+
    (queue.includes(next)?'':' · League rank')+'</div>':'';
  const empty='<p class="hint">Tap Queue beside a player to add them here.</p>';
  const list=queue.map((id,i)=>{
    const p=g.players[id],name=p?esc(p.name):'Unavailable player';
    const skipped=!p?'Missing from the current pool':hidden&&g.eliminated?.includes(p.team)?'Excluded team':mine&&!fits(id)?'Doesn’t fit this pick':'';
    const control=(cmd,icon,title,disabled=false)=>
      '<button type="button" data-act="'+cmd+'" data-id="'+esc(id)+'" aria-label="'+title+'"'+(disabled?' disabled':'')+'>'+icon+'</button>';
    const info=[p?.position,p?.team,p?.inactive?'Inactive':'',skipped].filter(Boolean).join(' · ');
    return '<li><span class="queue-rank">'+(i+1)+'</span><div class="identity"><b>'+name+'</b><small>'+esc(info)+'</small></div>'+
      (mine&&!skipped?'<button type="button" class="mini" data-act="pick" data-id="'+esc(id)+'" aria-label="Draft '+name+'">Pick</button>':'')+
      '<div class="queue-edit">'+control('queue-up','↑','Move '+name+' up',i===0)+control('queue-down','↓','Move '+name+' down',i===queue.length-1)+
      control('queue-toggle','×','Remove '+name+' from queue')+'</div></li>';
  }).join('');
  return '<div class="draft-queue">'+note+'<p class="hint">'+intro+'</p>'+
    (queue.length===queueLimit?'<p class="hint">Queue full. Remove a player to add another.</p>':'')+
    (list?'<ol aria-label="Draft queue">'+list+'</ol>':empty)+'</div>';
}
