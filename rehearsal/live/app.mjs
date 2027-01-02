import {canQueue, draftChoice, rounds, standings, opponent, eligible, period, schedule, locked, pointValue, withLive, playoffCuts, lobbyMembers, draftPlan} from './field.mjs';
import {openPractice, syncPractice, practiceLabel} from './practice.mjs';
import {redactWaivers} from './waivers.mjs';
import {createPlayers, waiverEditor, bindWaiverEditor, waiverReview, waiverSummary, waiverDraft} from './players.mjs';
import {visibleScore} from './bracket.mjs';
import {renderBracket, matchSection} from './bracket-view.mjs';
import {allowsPosition, positions, rosterSpec, starters, rosterSize, createEligibility, fitLine} from './roster.mjs';
import {setupPanel, bindSetup, slotName, supplyNotice, weekOptions} from './setup.mjs';
import {scoreEditor, bindScoreEditor, rateSummary, scoringReview} from './score-editor.mjs';
import {queueToggle,queueList,queueEdit,drafting,waiting,missingSeats,draftSummary,draftDeadline,canReset,draftEditor,bindDraftEditor,playoffOrderLabel,
  attendance,calendarFile,meetingText,download,reviewReset,countdown,clockNote,draftControls,draftActivity,timerLabel,draftType,pauseLabel} from './draft-room.mjs';
import {openSwitcher,closeSwitcher} from './leagueJump.mjs';
const market=createPlayers();
const pickupFeedback={
  'add-player':'Player added', 'claim-player':'Claim saved', 'move-claim':'Claim order saved', 'cancel-claim':'Claim canceled',
};
const root=document.querySelector('main'), notice=document.querySelector('#notice');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(label,act,cls='',args='')=>'<button type="button" class="'+cls+'" data-act="'+act+'" '+args+'>'+label+'</button>';
const option=(v,label,sel)=>'<option value="'+esc(v)+'"'+(sel?' selected':'')+'>'+esc(label)+'</option>';
const select=(label,key,rows)=>'<label>'+label+'<select name="'+key+'">'+rows+'</select></label>';
const panel=(title,body)=>'<section>'+(title?'<h2>'+title+'</h2>':'')+body+'</section>';
const number=n=>n==null?'–':(n/100).toFixed(2);
const small=s=>'<p class="hint">'+s+'</p>';
const flag=(s,kind='')=>'<span class="flag '+kind+'">'+s+'</span>';
const summary=(a,b)=>'<div class="row"><div>'+a+'</div><b>'+b+'</b></div>';
// Shared line icons are decorative. The visible action name stays on each control.
const icons={
  copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1"/>',
  share:'<path d="M12 15V3m-5 5 5-5 5 5M6 11H4v10h16V11h-2"/>',
  arrow:'<path d="m9 6 6 6-6 6"/>',
  time:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  zoom:'<path d="M14 4h6v6M20 4l-6 6M4 14v6h6M4 20l6-6"/>',
  trophy:'<path d="M7 3h10v6c0 8-10 8-10 0zM7 5H3c0 5 2 7 5 7m9-7h4c0 5-2 7-5 7m-4 3v5m-5 1h10"/>',
};
const icon=k=>'<svg aria-hidden="true" class="symbol" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9">'+icons[k]+'</svg>';
const pad=n=>String(n).padStart(2,'0');
const key='howie.push.nfl.v1';
const combined=document.documentElement.hasAttribute('data-push-home');
const pushPath=combined?'/push':'/';
const apiPath=combined?'/push/api/':'/api/';
const links=combined&&location.pathname==='/push'?new URLSearchParams(location.search).getAll('seat'):[];
let linked=links.length>0;
// Keep action keys stable. The 'settings' action opens the commissioner editor.
const leagueTabs=[
  ['play','League'], ['picks','Team'], ['players','Players'], ['league','Settings']
];
let viewer='', hiddenAt=-1, ended=false;
let invite=location.hash.slice(1),current=null,credential='',view='play',filter='',search='',limit=16;
let savedRows=[],unfinished=[],editor=null;
let queueOpen=false;
let checkInId=null,clockOrigin=0,lastExpiryCheck=0;
let pending=false,checking=false,g,me,host,own,c,players,teamChoice=-1,flash,seq=0;
const time = ms=>new Date(ms).toLocaleString(undefined,{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
const gameTime=ms=>new Date(ms).toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'});
const hour = ms=>new Date(ms).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit',second:'2-digit'});
const layout=(a,b,extra='')=>'<div class="layout '+extra+'"><div class="stack">'+a+'</div><aside class="stack">'+b+'</aside></div>';
const step=(n,title,desc)=>'<div class="step"><b>'+n+'</b><div><strong>'+title+'</strong><p>'+desc+'</p></div></div>';
const valid=s=>typeof s==='string'&&/^[\w-]{43}$/.test(s);
function saved(){
  try{return JSON.parse(localStorage.getItem(key)||'[]').filter(x=>valid(x.token));}catch{return [];}
}
const pendingKey=key+'.pending.';
function beginClaim(name,username){
  const key=pendingKey+crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(32));
  const proof=btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const claim={key,proof,name,username};
  try{localStorage.setItem(key,JSON.stringify({proof,name,username}));}catch{}
  return claim;
}
function interrupted(){
  try{return Object.keys(localStorage).filter(k=>k.startsWith(pendingKey)).map(key=>{
    const {name,proof,username}=JSON.parse(localStorage.getItem(key));
    return {key,name,proof,username};
  }).filter(row=>valid(row.proof));}catch{return [];}
}
function clearClaim(claim){
  try{if(claim)localStorage.removeItem(claim.key);}catch{}
}
function remember(){
  try{
    const list=saved().filter(x=>x.token!==credential);
    localStorage.setItem(key,JSON.stringify([{token:credential,label:g.label,name:own.name},...list]));
    return true;
  }catch{return false;}
}
function toast(s,error=false){
  clearTimeout(flash);notice.className=error?'bad':'';notice.textContent=s;
  if(s) flash=setTimeout(()=>notice.textContent='',error?8000:3300);
}
function manager(i){return esc(g.managers[i].name)}
function team(i){const t=g.teams[i];return manager(t.seat)+(c.advance<16?' · '+pad(t.number):'')}
function howItWorks(){
  return '<details class="card"><summary>How Playoff Push works</summary>'+
    step(1,'Draft your roster','Choose players from all 32 NFL teams before kickoff.')+
    step(2,'Make the cut','Qualify through Week 18 and keep your players. Those who miss the NFL playoffs score zero.')+
    step(3,'Draft again','Fill out your playoff teams. Win a matchup to take your opponent’s players.')+'</details>';
}
function setup(){
  const joining=!!invite;
  const creating=!joining && new URLSearchParams(location.search).get('create')==='1';
  const choices=(min,max,n,label)=>Array.from({length:max-min+1},(_,i)=>option(i+min,label(i+min),i+min===n)).join('');
  const list=savedRows=saved();
  unfinished=interrupted();
  const resume=unfinished.length?panel('Interrupted setup',small('Check for a saved seat before trying to join again.')+
    unfinished.map((x,i)=>'<div class="row"><b>'+esc(x.name)+'</b>'+button('Check seat','resume-claim','mini','data-i="'+i+'"')+
    button('Dismiss','dismiss','quiet','data-i="'+i+'"')+'</div>').join('')):'';
  const recent=list.map((x,i)=>'<div class="row"><div class="identity"><b>'+esc(x.label)+'</b><small>'+esc(x.name)+'</small></div>'+
    button('Open','open','mini','data-i="'+i+'" aria-label="Open '+esc(x.label)+' as '+esc(x.name)+'"')+'</div>').join('');
  const recover='<details class="card" id="access"><summary>Return with a recovery code</summary><form id="restore"><label>Private code<input name="code" type="password" autocomplete="off" required maxlength="60"></label><button type="submit" class="wide">Open my league</button></form></details>';
  const nickname='<label>Your nickname<input required maxlength="32" name="name" autocomplete="off" placeholder="Manager name"></label>';
  const back='<a class="link" href="/">Back to my leagues</a>';
  let main,header;
  root.dataset.screen=joining?'invite':creating?'create':'access';
  if(joining){
    header='<div class="hero compact"><div class="eyebrow">Playoff Push · NFL 2026</div><h1>Join a league</h1></div>';
    main='<form id="room" data-closed="true">'+panel('',
      '<div id="invitation" role="status">Checking this invitation…</div><div data-join hidden>'+nickname+
      '<button class="primary wide" type="submit" disabled>Join league</button></div><div id="invite-rules"></div>')+'</form>'+
      '<details class="card"><summary>Already joined?</summary>'+back+recent+recover+'</details>';
  }else if(creating){
    header='<div class="hero compact"><div class="eyebrow">Playoff Push · Step 1 of 3</div><h1>Create a league</h1></div>';
    main='<form id="room" data-closed="true">'+panel('',
      '<label>League name<input required maxlength="32" name="label" autocomplete="off" placeholder="Sunday crew"></label>'+(combined?'':nickname)+
      select('Start week','week',choices(17,18,17,v=>'Week '+v))+
      '<div id="feed" role="status">Checking NFL schedule…</div>'+
      '<button class="primary wide" type="submit" disabled>Create league</button>'+
      small('Next up · League rules and roster spots'))+'</form>';
  }else if(combined){
    header='<div class="hero compact"><div class="eyebrow">Playoff Push</div><h1>Open a saved league</h1></div>';
    main=(recent?panel('On this device',recent):small('Use your private recovery code to reopen a seat.'))+recover+
      '<a class="link" href="/">Sign in or create a league in My leagues</a>';
  }else{
    header='<div class="hero"><div class="eyebrow">Playoff Push</div><h1>My leagues</h1><p>'+
      (list.length?'Open a league saved on this device.':'Draft twice. Make the cut and take your keepers to the Super Bowl.')+
      '</p><img class="pitch" src="/pitch.svg" width="480" height="300" alt=""></div>';
    main=panel(recent?'On this device':'Start a Playoff Push league',recent+
      (recent?'':small('Invite friends now. Start the draft with 2–32 managers when you’re ready.'))+
      '<a class="create-league" href="'+pushPath+'?create=1">Create league <span aria-hidden="true">&rarr;</span></a>'+
      small('Joining friends? Open the private link from your commissioner.'))+recover;
  }
  if(combined&&!joining&&!creating){
    root.innerHTML=header+resume+main;
    return;
  }
  root.innerHTML=header+layout(resume+main,howItWorks());
  const form=root.querySelector('#room');
  if(combined&&form)void checkAccount(form);
  if(joining)void previewInvite(form);
  if(creating)void checkSchedule();
}

// The account and invitation requests can finish in either order. Only show
// a join action once both the league and the identity are known.
function showJoinAction(form){
  if(form.dataset.closed||form.dataset.checkingAccount)return;
  const submit=form.querySelector('[type=submit]');
  if(!combined||formViewers.has(form))submit.textContent='Join '+form.dataset.leagueName;
  form.querySelector('[data-join]').hidden=false;
  submit.disabled=false;
}

// Verify the private fragment without consuming a spot or revealing the roster.
async function previewInvite(form){
  const el=form.querySelector('#invitation');
  const unavailable='This invitation is unavailable. Ask the commissioner for a new link.';
  try{
    if(!valid(invite)){el.textContent=unavailable;return;}
    const res=await fetch(apiPath+'invitation',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({invite}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
    const info=await res.json();
    if(!form.isConnected)return;
    if(!res.ok){
      if(res.status>=500)throw Error();
      el.textContent=res.status===404?unavailable:info.error||unavailable;
      return;
    }
    const when=info.scheduledAt?time(info.scheduledAt):info.schedulePending?'Awaiting schedule':'On demand';
    root.querySelector('h1').textContent=info.label;
    form.dataset.leagueName=info.label;
    el.innerHTML='<strong>Week '+info.week+' · '+info.joined+' of '+info.maxManagers+' joined</strong>'+
      summary('Draft',esc(when))+summary(info.autopick?'Draft type':'Pick clock',esc(timerLabel(info)))+
      (info.quietHours?summary('Clock pauses',esc(pauseLabel(info))):'');
    form.querySelector('#invite-rules').innerHTML=(info.schedulePending?
      summary('Week '+info.week,'Kickoff times pending'):summary('Draft before',esc(time(info.deadline))))+
      summary('Roster',info.size+' players')+summary('Scoring',esc(info.scoringLabel))+
      summary('Playoff cut','Top '+info.advance+' by '+(info.method==='record'?'record':'points'));
    delete form.dataset.closed;
    showJoinAction(form);
  }catch{
    el.innerHTML=small('Couldn’t check the invitation. You haven’t joined yet.')+button('Retry','retry-invite');
  }
}

// Bind the submitted form to the account that the manager actually saw.
// Existing local seats and interrupted claims never inherit a different login.
const formViewers=new WeakMap();
let linkStatus='';
async function checkAccount(form){
  const submit=form.querySelector('button[type="submit"]');
  form.dataset.checkingAccount='true';
  submit.disabled=true;
  try{
    const r=await fetch('/api/platform',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
    const tag=r.headers.get('X-Howieszn-Viewer');
    if(!r.ok)throw Error();
    const {username,phoneOnly,name}=await r.json();
    if(!form.isConnected)return;
    if(username){
      if(typeof username!=='string'||!tag)throw Error();
      formViewers.set(form,{tag,username});
      const nickname=form.elements.namedItem('name');
      if(nickname&&!nickname.value)nickname.value=(phoneOnly?name:username)??'';
      submit.insertAdjacentHTML('beforebegin',small('Playing as '+(phoneOnly?esc(name):'@'+esc(username))));
    }else if(!invite){
      // A signed-out legacy creation bookmark opens the same account entry as New league.
      location.replace('/');
      return;
    }else{
      if(valid(invite))form.querySelector('[data-join]').insertAdjacentHTML('afterbegin',
        '<a class="create-league" href="/#pushSignIn='+invite+'">Sign in or create an account</a>'+
        '<p class="divider">or join as a guest</p>');
      submit.classList.remove('primary');
      submit.textContent='Join as guest';
      submit.insertAdjacentHTML('afterend',small('Guest access stays on this device. Keep your recovery code.'));
    }
    delete form.dataset.checkingAccount;
    if(invite)showJoinAction(form);
    else submit.disabled=!!form.dataset.closed;
  }catch{
    if(!form.isConnected)return;
    const retry=document.createElement('button');
    retry.type='button';
    retry.textContent='Couldn’t check your account. Try again';
    retry.addEventListener('click',()=>{retry.remove();void checkAccount(form);});
    (form.querySelector('[data-join]')||submit).before(retry);
  }
}
async function saveAccountSeat(tag,data,claim){
  // Normally the same request has already saved both records. Recover a
  // partially committed claim or an older server response using seat proof.
  let id=data.linkId;
  if(!validLink(id)&&valid(data.token))try{
    const r=await fetch('/api/platform',{method:'POST',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json','X-Howieszn-Viewer':tag},
      body:JSON.stringify({action:'link-push',code:data.token}),signal:AbortSignal.timeout(15000)});
    if([401,403].includes(r.status))return endLinked('Sign in again and check your interrupted setup.');
    if(r.ok){
      const result=await r.json();
      if(result.ok===true)id=result.id;
    }
  }catch{/* Keep the seat and its recovery code even when linking fails. */}
  if(ended)return;
  if(!validLink(id)){
    linkStatus='Seat saved. Choose My account → Link Playoff Push to finish linking.';
    return;
  }
  // Stay in the setup wizard, but from this response onward use exactly the
  // same authenticated path as a second device opening the league from home.
  links[0]=id;
  viewer=tag;
  linked=true;
  invite=credential='';
  delete data.token;
  clearClaim(claim);
  history.replaceState(null,'',pushPath+'?seat='+id);
}
function linkSummary(){
  return (linkStatus?small(esc(linkStatus)):'')+
    '<a class="link" href="/?linkPush=1">Link this league to my account</a>';
}
async function checkSchedule(editWeek=null){
  const week=editWeek??root.querySelector('#room [name=week]');
  const el=editWeek?week.form.querySelector('[data-week-status]'):root.querySelector('#feed');
  if(!week||!el)return;
  try{
    const s=await (await fetch(apiPath+'status',{cache:'no-store'})).json();
    if(!s.ok||!s.provider?.ready)throw Error();
    if(!week.isConnected)return;
    const options=weekOptions(s.provider);
    const first=options.find(w=>w.available);
    for(const o of week.options){
      const choice=options.find(w=>w.week===Number(o.value));
      o.disabled=!choice.available;
      o.textContent=choice.label;
    }
    // Never change an existing league's saved week in response to a feed refresh.
    if(!editWeek&&week.selectedOptions[0]?.disabled&&first)week.value=first.week;
    function showKickoff(){
      const choice=options.find(w=>w.week===Number(week.value));
      if(!choice.available)el.textContent=first?'Choose an available start week.':'No start weeks available.';
      else if(choice.pending)el.textContent='You can invite managers now. Drafting opens when the NFL confirms kickoff times.';
      else el.innerHTML=icon('time')+'<span>Draft before <b>'+esc(time(choice.kickoff))+'</b></span>';
    }
    week.onchange=showKickoff;
    showKickoff();
    if(editWeek)return;
    const form=week.form;
    if(!first)form.dataset.closed='true';
    else delete form.dataset.closed;
    form.querySelector('button[type=submit]').disabled=!first||!!form.dataset.checkingAccount;
  }catch{
    if(!el.isConnected)return;
    if(editWeek)el.textContent='Schedule unavailable. We’ll check again when you save.';
    else el.innerHTML=small('Waiting for the NFL feed. New drafts require a verified schedule and all 32 rosters.')+button('Check again','check');
  }
}
function rosterText(playoff=false){
  const spec=rosterSpec(c,playoff);
  return positions.filter(p=>spec[p]).map(p=>spec[p]+' '+slotName(p)).join(' · ');
}

function settingsDraft(config){
  const {maxManagers,advance,week,method,format}=config;
  return {maxManagers,advance,week,method,format,
    matchRegularSeason:config.matchRegularSeason===true,
    roster:rosterSpec(config),playoffRoster:rosterSpec(config,true)};
}
function beginEdit(section,config,wizard=false){
  const draft=section==='start-week'?{week:config.week}:section==='draft'?draftPlan(g):section==='waivers'?waiverDraft(g):section==='scoring'?structuredClone(config.scoring):settingsDraft(config);
  editor={section,draft,wizard,original:JSON.stringify(draft),parent:editor};
}
// Nested draft and scoring editors can sit above unsaved league rules.
function canLeave(){
  if(pending)return false;
  for(let step=editor;step;step=step.parent){
    if(JSON.stringify(step.draft)!==step.original)return confirm('Leave league setup and discard unsaved changes?');
  }
  return true;
}
const changeLeague=document.querySelector('.hz-jump-trigger');
function enableSwitcher(enabled){
  if(!changeLeague)return;
  changeLeague.hidden=!enabled;
  document.querySelector('.home-link').hidden=enabled;
}
changeLeague?.addEventListener('click',()=>{
  if(linked&&viewer&&!ended&&!pending)openSwitcher(links[0],viewer,canLeave);
});
document.querySelector('header').addEventListener('click',event=>{
  if(!event.target.closest('a')||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  if(!canLeave())event.preventDefault();
});
function submitSettings(form){
  if(!editor||form.querySelector('[type=submit]').disabled)return;
  const {section,draft,original}=editor;
  // Joins change the room revision. Only ask about a conflicting edit to the rules.
  const saved=section==='start-week'?{week:c.week}:section==='draft'?draftPlan(g):section==='waivers'?waiverDraft(g):section==='scoring'?c.scoring:settingsDraft(c);
  if(original!==JSON.stringify(saved)&&!confirm('Settings changed on another device. Replace the saved '+(section==='roster'?'rosters':'rules')+' with your edits?'))return;
  const {roster,playoffRoster,matchRegularSeason,...rules}=draft;
  const config=section==='waivers'?{waivers:draft}:section==='scoring'?{scoring:draft}:section==='roster'?{roster,playoffRoster,matchRegularSeason}:rules;
  form.inert=true;
  const submit=form.querySelector('[type=submit]'),label=submit.textContent;
  submit.textContent='Saving…';
  const action=section==='start-week'?{type:'start-week',week:draft.week}:
    section==='waivers'&&g.phase==='week'?{type:'enable-waivers',period:period(g),waivers:draft}:
    section!=='draft'?{type:'settings',config}:g.phase==='week'?
    {type:'playoff-order',period:period(g),playoffOrder:draft.playoffOrder??'standings'}:
    {type:'draft-plan',plan:draft};
  return request('act',{revision:current.revision,action}).finally(()=>{
    form.inert=false;
    submit.textContent=label;
  });
}
function canPlanDraft(game){
  return game.phase==='week'||waiting(game)&&game.now<draftDeadline(game);
}
function settingsButtons(){
  if(host&&g.phase==='week')return button('Playoff draft order','draft-settings','wide')+
    (!c.waivers&&!g.waiverState?button('Enable player pickups','waivers','wide'):'');
  if(!host||!waiting(g))return '';
  const open=g.now<draftDeadline(g);
  if(g.phase==='cut')return open?button('Playoff draft settings','draft-settings','wide'):'';
  const item=(action,label,value)=>button('<span>'+label+'</span><small>'+value+'</small>'+icon('arrow'),action,'','aria-label="'+label+'"');
  if(!open&&c.week!==17)return '';
  const start=item('start-week','Start week','Week '+c.week);
  const controls=open?item('settings','Commissioner settings','Top '+c.advance+' · '+(c.method==='points'?'Points':'Record'))+
    item('draft-settings','Draft settings',draftType(draftPlan(g)))+
    item('roster','Roster settings',starters(rosterSpec(c,false))+' starters')+
    (c.scoring?item('scoring','Scoring settings',esc(rateSummary(c.scoring).split(' · ')[0])):'')+
    item('waivers','Waiver settings',esc(waiverSummary(g))):'';
  return '<div class="edit-rules">'+start+controls+'</div>';
}

function scoring(){
  return scoringReview(c?.scoring);
}
function rules(){
  const season=c.week===18?'Week 18 only':'Weeks 17 and 18';
  return '<details class="card"><summary>League rules &amp; tiebreakers</summary><p>'+season+' · '+(g.phase==='lobby'?'up to '+c.maxManagers:c.count)+' managers · '+c.style+' order.</p><p>Regular season · '+rosterText()+'. Automatic picks use season production and fill required positions.'+(c.week===17?' Lineups carry over to Week 18.':'')+'</p>'+
    '<p>Top '+c.advance+' by '+(c.method==='points'?'total points. Weekly matchups are for bragging rights.':'win percentage, then total points. Ties count as half a win. Byes are excluded. Before your first game you start at .500.')+
    ' Ties go to best week, then later opening draft seat.</p><p>Keep all '+c.size+' players. Only players from the 14 qualifying clubs can be drafted in January. Players who miss the playoffs keep a slot and score zero. Two clubs have a first-round bye.</p>'+
    '<p>16 playoff teams · '+rosterText(true)+'. Keepers use the final picks '+(c.format==='pool'?'for each manager. Swap players between your teams before Wild Card kickoff.':'on each assigned team. Move keepers at the cut before the draft.')+'</p>'+
    (c.roster?.KDEF||c.playoffRoster?.KDEF?'<p>Start a kicker or a team defense in each K/DEF Flex slot. Regular Flex and Superflex are for offensive players.</p>':'')+
    '<p>Higher score wins. If scores tie, the team with more starters on advancing NFL clubs wins. If still tied, the earlier playoff draft seat wins. Winners take the entire losing roster. Suggested starters update after each round.</p></details>';
}
function access(){
  if(linked)return '';
  const connect=combined?'<div data-link-status role="status">'+linkSummary()+'</div>':'';
  return connect+'<details class="card"><summary>Save my recovery code</summary>'+small('Keep this private. Anyone with your code controls your seat. Save it before changing phones or clearing browser data.')+
    button('Reveal code','reveal','wide')+'<input hidden type="text" readonly id="code" aria-label="Private seat recovery code"></details>';
}
function inviteControls(n){
  if(!host||g.now>=g.deadline||n>=c.maxManagers)return '';
  const invitation=current.invite;
  return !valid(invitation)?
    small('Couldn’t load the invitation. Refresh this page to try again.') :
    '<div class="invitation"><div class="buttons">'+
    button(icon('copy')+'Copy invite','copy',n<2?'primary':'')+(navigator.share?button(icon('share')+'Share','share'):'')+'</div>'+
    '<label hidden>Private invitation<input readonly id="invite" value="'+esc(location.origin+pushPath+'#'+invitation)+'"></label></div>';
}
function entryControls(n){
  if(g.now>=g.deadline)return small(g.week===17&&host?'Week 17 is closed. Check Settings for a later start week.':'Entry is closed for this week.');
  if(g.schedulePending)return small('Check-in and drafting open when the NFL confirms kickoff times.');
  if(!host)return small('Waiting for the commissioner to start. This page updates automatically.');
  if(n<2)return small('Invite one more manager to start drafting.');
  const cuts=playoffCuts.filter(v=>v<=n);
  const choice=n<c.advance?
    '<div class="call">'+
      'Wait for '+c.advance+' managers to keep the Top '+c.advance+' cut, or choose a smaller cut for this draft.'+
      select('Playoff cut if starting now','startCut',cuts.map(v=>option(v,'Top '+v,v===cuts.at(-1))).join(''))+
    '</div>':'';
  return choice+
    button(draftPlan(g).autopick?'Start autopick draft':missingSeats(g).length?'Start draft with '+n+' managers':'Start draft now','start','primary wide')+
    small('Starting closes invitations. Only the managers listed here will draft.');
}
function practiceButton(withQueue=false){
  const opening=g.phase==='lobby'&&g.now<g.deadline;
  const playoffs=g.phase==='cut'&&g.finalists.includes(me)&&g.now<draftDeadline(g)
    &&rosterSize(rosterSpec(c,true))*16/c.advance>c.size;
  if(!opening&&!playoffs)return '';
  if(!withQueue||!canQueue(g,me))return button(practiceLabel(g),'practice','wide');
  const label=g.queue?.length?'Queue ('+g.queue.length+')':'Build queue';
  return '<div class="buttons">'+button(label,'build-queue')+button(practiceLabel(g),'practice')+'</div>';
}
function lobby(){
  const n=g.managers.length;
  const plan=draftPlan(g);
  const deadline=g.schedulePending?'Week '+c.week+' · Kickoff times pending':'Start before <b>'+esc(time(g.deadline))+'</b>';
  const main='<section class="meeting">'+
    '<div class="section-line"><h2>Opening draft</h2><span>'+n+' joined · '+c.maxManagers+' max</span></div>'+
    '<div class="deadline">'+icon('time')+'<span>'+deadline+'</span></div>'+
    (host?supplyNotice(c.roster,players,c.maxManagers):'')+
    inviteControls(n)+attendance(g,me)+entryControls(n)+practiceButton(true)+'</section>';
  const format=panel('League format',
    summary('Start','Week '+c.week)+summary('Draft order',plan.style==='snake'?'Snake':'Linear')+
    summary('Playoff cut','Top '+c.advance+' by '+(c.method==='points'?'points':'record'))+
    summary('Playoff draft',c.format==='team'?'Per team':'Manager pool')+
    summary('Playoff draft order',esc(playoffOrderLabel(g)))+
    (c.scoring?summary('Scoring',rateSummary(c.scoring)):'')+
    '<h3>Regular season</h3>'+small(rosterText())+
    (rosterText()===rosterText(true)?small('Same lineup for each playoff team.'):'<h3>Playoffs · per team</h3>'+small(rosterText(true))));
  return layout(howItWorks()+main+access()+draftActivity(g),format);
}
const eliminatedAtDraft=p=>g.phase==='draft'&&g.eliminated?.includes(p.team);
function player(id,detail=''){
  const p=players[id], match=schedule(g,id);
  const opponentName=match?(match.home===p.team?'vs '+match.away:'at '+match.home):'';
  const meta=[p.team,opponentName,eliminatedAtDraft(p)?'Eliminated · 0 playoff pts':'',p.average==null||!drafting(g)?'':p.average.toFixed(1)+' avg',p.inactive?'Inactive at draft':''].filter(Boolean);
  if(!eligible(g,id))detail=g.round===0&&g.byes?.includes(p.team)?'Wild Card bye':'Out · 0 pts';
  else if(match)detail=[detail,match.status==='scheduled'?gameTime(match.startsAt):match.status==='final'?'Final':'In progress'].filter(Boolean).join(' · ');
  return '<span class="position" data-pos="'+esc(p.position)+'">'+esc(p.position)+'</span><div class="identity"><b>'+esc(p.name)+'</b><small>'+esc(meta.join(' · '))+'</small>'+
    (detail?'<small>'+esc(detail)+'</small>':'')+'</div>';
}
function eliminationFilter(){
  if(g.phase!=='draft')return '';
  const known=Array.isArray(g.eliminated);
  const enabled=known&&own.excludeEliminated;
  const help=known?(enabled?'Auto-finish may use hidden teams if needed.':''):'Status unavailable. All teams shown.';
  return '<label class="exclude"><input id="exclude-eliminated" type="checkbox"'+
    (enabled?' checked':'')+(known?'':' disabled')+' aria-describedby="eligibility-help">Exclude eliminated teams'+
    (known?' ('+g.eliminated.length+')':'')+'</label><p class="hint" id="eligibility-help">'+help+'</p>';
}
function pool(){
  const mine=!g.paused&&g.turns[g.picks.length].seat===me;
  const permitted=mine&&createEligibility(g);
  const draftable=canQueue(g,me);
  const hidden=g.phase==='draft'&&own.excludeEliminated&&Array.isArray(g.eliminated);
  const query=search.trim().toLowerCase();
  const ids=g.available.filter(id=>{
    const p=players[id];
    const matches=filter==='KDEF'?p.position==='K'||p.position==='DEF':!filter||p.position===filter;
    return (!hidden||!g.eliminated.includes(p.team))&&matches&&
      (!query||(p.name+' '+p.team).toLowerCase().includes(query))&&(!mine||permitted(id));
  });
  const empty=hidden?'No eligible players match. Clear your search or turn off Exclude eliminated teams.':
    'No eligible players match. Try another position or name.';
  return ids.slice(0,limit).map(id=>'<div class="row athlete">'+player(id,g.released?.includes(id)?'Released at the cut':'')+
    (draftable?queueToggle(g,id):'')+
    (mine?button('Pick','pick','mini','data-id="'+esc(id)+'" aria-label="Draft '+esc(players[id].name)+'"'):'')+'</div>').join('')+
    (ids.length>limit?button('Show more','more','wide'):ids.length?'':small(empty));
}
function turnHeading(){
  const seat=g.turns[g.picks.length].seat;
  return g.paused?'Paused · '+manager(seat):seat===me?'Your pick':manager(seat)+' is picking';
}
function clockMessage(){
  const note=clockNote(g,g.now);
  return '<small data-clock-note'+(note?'':' hidden')+'>'+esc(note)+'</small>';
}
function backToDraft(){
  if(view==='play'||!drafting(g))return '';
  return button('<span>'+turnHeading()+clockMessage()+'</span><b data-clock>'+countdown(g,g.now)+'</b>'+icon('arrow'),
    'play','draft-return','aria-label="Return to draft"');
}
function draft(){
  const i=g.picks.length,t=g.turns[i], mine=!g.paused&&t.seat===me;
  const playoff=g.phase==='supplemental';
  const drafted=g.picks.filter(p=>p.seat===me);
  const spec=rosterSpec(c,playoff);
  const filters=['',...['QB','WR','RB','TE','K','DEF'].filter(p=>allowsPosition(spec,p))];
  if(spec.KDEF)filters.push('KDEF');
  const title=turnHeading();
  const clock=countdown(g,g.now);
  const next=g.turns.slice(i+1).findIndex(turn=>turn.seat===me);
  const pick='Round '+t.round+' · Pick '+(i+1)+' of '+g.turns.length;
  const upNext=next<0?'':' · Your next #'+(i+next+2);
  const turns='<div class="draft-status'+(mine?' mine':'')+'"><div class="turn-heading"><span>'+title+'</span><b data-clock>'+clock+'</b></div>'+
    '<div class="draft-numbers">'+pick+upNext+'</div>'+clockMessage()+
    '<progress aria-label="Picks made" value="'+i+'" max="'+g.turns.length+'"></progress></div>';
  const details=playoff?small(c.format==='team'?'Drafting for '+team(t.team):'One pool for all your teams. Arrange players before kickoff.'):'';
  const warning=playoff&&g.shortHanded?small('Some starting spots may stay open and score zero.'):'';
  const actions=(mine||host)?'<div class="buttons draft-actions">'+
    (mine?button('Auto-pick','auto'):'')+
    (host?(g.paused?button('Resume draft','resume','primary'):button('Pause draft','pause')):'')+'</div>':'';
  const tools=draftControls(g,host);
  const last=g.picks.at(-1);
  const board='<section class="board">'+turns+
    (last?'<div class="last-pick"><span>Last pick · '+manager(last.seat)+'</span><b>'+esc(players[last.id].name)+'</b></div>':'')+
    '<details><summary>Draft rules</summary>'+small(draftSummary(g))+small((playoff?'Per playoff team':'Roster')+' · '+rosterText(playoff))+
    (c.scoring?small(rateSummary(c.scoring)+' · Full rules in Settings'):'')+
    small('Only eligible picks appear on your turn. Remaining picks fill automatically at '+esc(time(g.deadline))+', even if paused.')+'</details>'+
    '<details><summary>My picks · '+drafted.length+'</summary>'+(drafted.length?drafted.map(p=>summary(esc(players[p.id].name),esc(players[p.id].position+' · '+players[p.id].team))).join(''):small('Your first pick will appear here.'))+'</details>'+
    '<details><summary>Recent picks</summary>'+(last?g.picks.slice(-12).reverse().map(p=>summary(esc(players[p.id].name),manager(p.seat))).join(''):small('No picks yet.'))+'</details></section>';
  const draftable=canQueue(g,me);
  if(!draftable)queueOpen=false;
  const mode=(name,key,on)=>button(name,'queue-view','','data-id="'+key+'" aria-pressed="'+on+'"');
  const tabs=draftable?'<div class="queue-tabs" role="group" aria-label="Draft view">'+
    mode('Available','available',!queueOpen)+mode('Queue ('+(g.queue?.length??0)+')','queue',queueOpen)+'</div>':'';
  const controls='<div class="filters">'+
    '<div class="pool-turn'+(mine?' mine':'')+'"><div><strong>'+title+'</strong><small>'+pick+upNext+'</small></div><b data-mobile-clock>'+clock+'</b>'+clockMessage()+'</div>'+
    tabs+(queueOpen?'':'<label class="search-field">'+icon('search')+'<input aria-label="Filter by player or club" id="search" type="search" placeholder="Search" value="'+esc(search)+'"></label>'+
    '<select aria-label="Filter by position" id="position">'+filters.map(p=>option(p,p==='KDEF'?'K/DEF':p||'All',p===filter)).join('')+'</select>')+'</div>';
  const available='<section class="available">'+(draftable?'':'<h2>Available players</h2>')+controls+details+warning+
    '<div class="draft-options">'+actions+tools+'</div>'+eliminationFilter()+'<div id="pool">'+(queueOpen?queueList(g,me):pool())+'</div></section>';
  return '<div class="layout draft">'+available+'<aside class="stack">'+board+managers()+draftActivity(g)+'</aside></div>';
}

function table(){
  const metrics=m=>{
    if(!ready)return '–</td><td>–';
    const record=m.w+'–'+m.l+'–'+m.t, pts=number(m.total);
    return (useWins?[record,pts]:[pts,record]).join('</td><td>');
  };
  const projected=withLive(g),a=standings(projected), ready=projected!==g||g.weeks.length>0, useWins=c.method==='record';
  const pos=a.findIndex(m=>m.seat===me), gap=(a[c.advance-1]?.total??0)-a[pos].total;
  let subtitle=ready?(g.field?'Final standings':projected!==g?'Week '+g.week+(g.live.partial?' · Partial scores':' · Provisional'):'Through Week '+(g.week-1)):'Scoring begins in Week '+c.week;
  if(g.phase==='week'&&!g.live)subtitle=ready?subtitle+' · Current scores unavailable':'Waiting for Week '+g.week+' scores';
  if(ready&&pos>=c.advance&&!useWins&&gap>0)subtitle+=' · '+number(gap)+' pts behind the cut';
  return panel('Race for the top '+c.advance,small(subtitle)+
    '<table><thead><tr><th>#</th><th>Manager</th>'+(useWins?'<th>W–L–T</th><th>Points</th>':'<th>Points</th><th>W–L–T</th>')+'</tr></thead><tbody>'+
    (ready?a:g.managers.map((m,seat)=>({...m,seat}))).map((m,i)=>
      (ready&&i===c.advance?'<tr class="cut"><td colspan="4">Playoff cut</td></tr>':'')+
      '<tr class="'+(m.seat===me?'me':'')+'"><td>'+(ready?i+1:'–')+'</td><td>'+manager(m.seat)+(m.seat===me?' · You':'')+'</td><td>'+metrics(m)+'</td></tr>').join('')+
    '</tbody></table>'+small('Ranked by '+(useWins?'head-to-head record, then starter points.':'total starter points. Weekly rivals play for bragging rights.')))+
    g.weeks.slice().reverse().map(w=>{
      const vs=opponent(g,me,w.week);
      return '<details class="card"><summary>Week '+w.week+' · '+(vs===null?'Bye · '+number(w.results[me].total):number(w.results[me].total)+' vs '+manager(vs)+' '+number(w.results[vs].total))+'</summary>'+
        w.results.map((r,i)=>'<details><summary>'+manager(i)+' · '+number(r.total)+'</summary>'+r.line.map((id,j)=>summary(esc(players[id].name),number(r.points[j]))).join('')+'</details>').join('')+'</details>';
    }).join('');
}
function lineup(t,index,readonly=false){
  const spec=rosterSpec(c,!!g.field);
  const labels=fitLine(spec,t.line,players)??[];
  const extra=t.roster.filter(id=>!t.line.includes(id));
  const full=t.line.length===starters(spec);
  const free=t.line.filter(id=>!locked(g,id,g.now));
  const row=(id,sub,slot)=>{
    const available=!readonly&&sub&&eligible(g,id)&&!locked(g,id,g.now);
    const direct=available&&!full&&fitLine(spec,[...t.line,id],players);
    const swaps=available&&!direct?free.filter(out=>fitLine(spec,t.line.map(p=>p===out?id:p),players)):[];
    const controls=swaps.length?'<label>Replace<select aria-label="Starter to replace">'+swaps.map(p=>option(p,players[p].name,false)).join('')+'</select></label>':'';
    const origin=t.inherited?.includes(id)?'Absorbed':t.keepers?.includes(id)?'Keeper':'';
    const awaiting=eligible(g,id)&&g.live&&locked(g,id,g.now)&&pointValue(g,id)===null;
    const what=[slot,origin,awaiting?'Locked · Awaiting stats':g.live&&locked(g,id,g.now)?'Locked':''].filter(Boolean).join(' · ');
    return '<div class="roster"><div class="row athlete">'+player(id,what)+'<b>'+number(pointValue(g,id))+'</b></div>'+
      (direct||swaps.length?'<div class="swap">'+controls+button('Start','swap','mini','data-id="'+id+'" data-team="'+index+'" aria-label="Start '+esc(players[id].name)+'"')+'</div>':'')+'</div>';
  };
  const missing=starters(spec)-t.line.length;
  return (!full?'<div class="call">'+missing+' open starter '+(missing===1?'slot':'slots')+' · Empty slots score zero.</div>':'')+
    '<h3>Starters · '+t.line.length+' of '+starters(spec)+'</h3>'+
    t.line.map((id,i)=>row(id,false,slotName(labels[i]))).join('')+
    (extra.length?'<h3>Reserves</h3>'+extra.map(id=>row(id,true)).join(''):'')+
    (!full&&g.field&&g.round===0?small('Players on a bye can return next round.'):'');
}
function nflGames(){
  if(!g.live)return '';
  return '<details class="card"><summary>NFL schedule &amp; scores</summary>'+
    g.live.games.map(s=>summary(esc(s.away)+' at '+esc(s.home),s.status==='scheduled'?esc(time(s.startsAt)):
    (s.scores?s.scores.join(' – ')+' · ':'')+(s.status==='final'?'Final':'Live'))).join('')+'</details>';
}
function feed(){
  const l=g.live;
  if(!l)return '<p class="call" role="status">Waiting for the '+(g.field?rounds[g.round]:'Week '+g.week)+' schedule and scores. Lineup changes are paused. We’ll retry automatically.</p>';
  const active=l.games.some(x=>x.status==='live');
  const status=l.partial?'Incomplete feed':l.complete?'Final':active?'In progress':l.games.every(x=>x.status==='scheduled')?'Upcoming':'Pending';
  return small(flag(status,active&&!l.partial?'green':'')+' &nbsp; Updated '+esc(hour(l.asOf))+
    (l.partial?'<br>Some scores may be delayed. Results cannot be posted yet.':''));
}
function advance(label){
  if(!host)return '';
  if(!g.live)return g.phase==='cut'?small('Waiting for the Wild Card schedule. The draft will unlock when all kickoff times are confirmed.'):'';
  if(g.phase!=='cut'&&(!g.live.complete||g.live.partial))return '';
  return button(label,'advance','primary wide');
}
// A missing feed or an entirely unplayed lineup is not a confirmed zero.
function visibleTotal(t){return number(visibleScore(g,t));}
function raceSummary(){
  const live=withLive(g), ranked=standings(live);
  const pos=ranked.findIndex(m=>m.seat===me);
  const byPoints=c.method==='points';
  const leader=live!==g||g.weeks.length>0;
  if(!leader){
    const weeks=19-g.week;
    return '<section class="race-score"><div class="section-line"><h2>Top '+c.advance+' advance</h2><span>'+
      (byPoints?'Total points':'Head to head')+'</span></div><p class="qualification">'+ranked.length+' managers · '+
      weeks+(weeks===1?' week':' weeks')+' to qualify</p></section>';
  }
  const rank='#'+(pos+1);
  const m=ranked[pos];
  const outside=pos>=c.advance;
  const boundary=ranked[outside?c.advance-1:c.advance];
  const gap=boundary?Math.abs(m.total-boundary.total):null;
  let note='Win percentage decides the cut. Points break ties.';
  if(!boundary)note='All '+ranked.length+' managers advance.';
  else if(byPoints)note=(gap===0?'Tied with ':number(gap)+' pts '+(outside?'behind ':'ahead of '))+manager(boundary.seat)+' (#'+(outside?c.advance:c.advance+1)+')';
  const points=number(m.total);
  const metric=byPoints?points:m.w+'–'+m.l+'–'+m.t;
  const status=live!==g?(g.live.partial?'Partial scores':'Provisional'):'Through Week '+(g.week-1);
  return '<section class="race-score"><div class="section-line"><h2>Top '+c.advance+' advance</h2><span>'+status+'</span></div>'+
    '<div class="totals"><div><small>Your rank</small><strong>'+rank+'</strong></div>'+
    '<div><small>'+(byPoints?'Total points':'Record')+'</small><strong>'+metric+'</strong></div>'+
    (byPoints&&!g.weeks.length?'<div><small>Yet to play</small><strong>'+own.line.filter(id=>!locked(g,id,g.now)).length+'</strong></div>':
      '<div><small>This week</small><strong>'+visibleTotal(own)+'</strong></div>')+'</div>'+
    '<p>'+note+'</p></section>';
}
function nextLock(t){
  if(!g.live)return '';
  const next=t.roster.filter(id=>eligible(g,id)&&!locked(g,id,g.now))
    .map(id=>schedule(g,id).startsAt).sort((a,b)=>a-b)[0];
  return next?'<div class="deadline">'+icon('time')+'<span>Next lock · <b>'+esc(time(next))+'</b></span></div>':
    small('No unlocked players left for this '+(g.field?'round':'week')+'.');
}
function weeklyLineup(postResults=false){
  return panel('My lineup',feed()+(postResults?advance('Post Week '+g.week+' results'):'')+nextLock(own)+lineup(own,me));
}
function week(){
  const vs=opponent(g,me,g.week);
  const side=i=>'<div><b>'+manager(i)+'</b><div class="stat">'+visibleTotal(g.managers[i])+'</div><small>'+(i===me?'You':'Opponent')+'</small></div>';
  const duel='<div class="duel">'+side(me)+'<span>vs</span>'+(vs===null?'<div><b>Bye</b><small>Points still count</small></div>':side(vs))+'</div>';
  const theirs=vs===null?'':'<details><summary>View '+manager(vs)+'’s lineup</summary>'+lineup(g.managers[vs],vs,true)+'</details>';
  const points=c.method==='points';
  const matchup=panel('Week '+g.week+(points?' · Friendly matchup':' · Matchup'),duel+theirs);
  return layout(raceSummary()+(points?'':matchup)+weeklyLineup(true),
    (points?matchup:'')+managers()+nflGames()+scoring());
}
function keepers(){
  const mine=g.finalists.includes(me), size=rosterSize(rosterSpec(c,true)), per=size*16/c.advance-c.size;
  const spec=rosterSpec(c,true);
  const eligibleCount=g.released.filter(id=>g.field.includes(players[id].team)&&allowsPosition(spec,players[id].position)).length;
  let info=summary('Players released',g.released.length)+summary('Released and eligible',eligibleCount)+summary('New picks per finalist',per);
  if(mine){
    const out=own.roster.filter(id=>!g.field.includes(players[id].team)).length;
    if(out)info+=small(out===1?'One keeper missed the NFL playoffs. That player keeps a roster spot and scores zero.':
      out+' keepers missed the NFL playoffs. They keep their roster spots and score zero.');
  }
  const body=panel(mine?'You made the cut':'Your season is complete',
    small(mine?(per?'Review your keepers before the playoff draft.':'All playoff seats are filled by keepers.'):host?'You can still run the draft and playoffs as commissioner.':'Follow the remaining teams through the Super Bowl.')+info+
    (per?attendance(g,me):'')+advance(per?(draftPlan(g).autopick?'Start playoff autopick draft':'Start playoff draft'):'Open Wild Card')+practiceButton(true))+draftActivity(g);
  return layout(body+keeperRoster(),managers()+panel('Playoff field',small('Gold clubs have Wild Card byes.')+g.field.map((id,i)=>flag(esc(id),g.byes.includes(id)?'gold':'green')).join(' ')));
}
function keeperRoster(){
  if(!g.finalists.includes(me))return '';
  const size=rosterSize(rosterSpec(c,true));
  const choice=g.teams.map((t,i)=>({...t,i})).filter(t=>t.seat===me);
  return panel('Your keepers',small(c.format==='team'?'Each keeper costs the last available pick on its team.':'Your keepers use your final '+c.size+' turns. You can rearrange teams before the first game.')+
    choice.map(t=>'<h3>'+team(t.i)+' · '+t.keepers.length+' / '+size+'</h3>'+t.keepers.map(id=>{
      const alts=choice.filter(other=>other.i!==t.i&&other.keepers.length<size);
      return '<div class="roster"><div class="row athlete">'+player(id)+'</div>'+
      (c.format==='team'&&alts.length?'<div class="swap"><label>Destination<select>'+alts.map(o=>option(o.i,'Team '+o.number)).join('')+'</select></label>'+
      button('Move','move','mini','data-id="'+id+'" data-team="'+t.i+'"')+'</div>':'')+'</div>';
    }).join('')).join(''));
}
function games(){
  return g.draw.flatMap((id,i)=>i%2?[]:['<details><summary>'+team(id)+' '+visibleTotal(g.teams[id])+' vs '+team(g.draw[i+1])+' '+visibleTotal(g.teams[g.draw[i+1]])+'</summary>'+[id,g.draw[i+1]].map(k=>'<h3>'+team(k)+'</h3>'+lineup(g.teams[k],k,true)).join('')+'</details>']).join('');
}
function myPlayoffSeats(){
  return g.draw.filter(i=>g.teams[i].seat===me);
}
function playoffLineup(seats,scoringStatus){
  if(!seats.includes(teamChoice))teamChoice=seats[0]??-1;
  const t=g.teams[teamChoice];
  if(!t)return '';
  const needed=starters(rosterSpec(c,true));
  const incomplete=seats.filter(i=>g.teams[i].line.length<needed);
  const options=seats.map(i=>'<option value="'+i+'" '+(teamChoice===i?'selected':'')+'>'+team(i)+(incomplete.includes(i)?' · '+(needed-g.teams[i].line.length)+' open':'')+'</option>').join('');
  const others=seats.filter(i=>i!==teamChoice);
  const trade=c.format==='pool'&&!g.round&&g.deadline>g.now&&others.length?
    '<details><summary>Arrange pooled players</summary><p>Swap two players between your teams and restore suggested starters on both.</p>'+
     select('Send','send',t.roster.map(id=>option(id,players[id].name)).join(''))+
     select('Receive','receive',others.flatMap(i=>g.teams[i].roster.map(id=>option(i+'/'+id,'Team '+g.teams[i].number+' · '+players[id].name))).join(''))+
     button('Swap players','trade','wide')+'</details>':'';
  const openSummary=incomplete.length?small(incomplete.length+' of '+seats.length+' teams have open starter slots.'+(trade?' Arrange pooled players before kickoff.':'')):'';
  return panel('My teams',scoringStatus+openSummary+'<label>Team<select id="team">'+options+'</select></label>'+nextLock(t)+trade+lineup(t,teamChoice));
}
function playoffs(){
  const scoringStatus=feed()+advance('Post '+rounds[g.round]);
  const seats=myPlayoffSeats();
  const mine=playoffLineup(seats,scoringStatus);
  const count=seats.length;
  const body=panel(rounds[g.round],small(count?count+' of your teams are still alive. Set each lineup before scoring.':'You’re following the remaining teams.')+
      (g.history.length?'<details><summary>Last round &amp; transfers</summary>'+results(g.round-1)+'</details>':'')+
      (mine?'':scoringStatus)+games());
  return mine?layout(mine,body+managers()):layout(body,managers());
}
function results(round){
  return g.history[round].map(({ids,winner,loser,captured,scores,survivors})=>'<details><summary>'+team(winner)+' won · '+number(scores[ids.indexOf(winner)].total)+' – '+number(scores[ids.indexOf(loser)].total)+'</summary>'+
    scores.map((r,i)=>'<h3>'+team(ids[i])+' · '+number(r.total)+'</h3>'+r.line.map((id,j)=>summary(esc(players[id].name),number(r.points[j]))).join('')).join('')+
    (scores[0].total===scores[1].total?small(survivors&&survivors[0]!==survivors[1]?'Tiebreak · '+survivors.join(' vs ')+' advancing starters.':'Tied. Earlier playoff draft seat wins.'):'')+
    '<h3>Absorbed from '+team(loser)+'</h3><p>'+captured.map(id=>esc(players[id].name)).join(', ')+'</p></details>').join('');
}
function seasonResult(){
  const final=g.history.at(-1)[0], i=final.ids.indexOf(g.champion);
  const winner='<section class="winner"><div>'+icon('trophy')+' League champion</div><h2>'+team(g.champion)+'</h2>'+
    '<p>'+number(final.scores[i].total)+' – '+number(final.scores[1-i].total)+' vs '+team(final.loser)+'</p></section>';
  return layout(winner+roadToTitle()+button('Download league history','export','wide'),recap(false)+managers());
}
function roadToTitle(){
  return panel('Road to the title',g.history.map((pairs,r)=>{
    const m=pairs.find(p=>p.winner===g.champion);
    const i=m.ids.indexOf(g.champion),line=m.scores[i];
    const inherited=line.line.reduce((sum,id,j)=>sum+(g.teams[g.champion].inherited.includes(id)?line.points[j]:0),0);
    return summary('<b>'+rounds[r]+'</b><small>vs '+team(m.loser)+' · '+number(inherited)+' inherited pts</small>',
      number(line.total)+' – '+number(m.scores[1-i].total));
  }).join(''));
}
function recap(includeRoad=true){
  return (includeRoad&&g.phase==='champion'?roadToTitle():'')+g.history.map((pairs,i)=>panel(rounds[i],results(i))).reverse().join('')+
    (!g.history.length?small('Playoff results will appear here.'):'');
}
function myTeam(){
  const list=(picks)=>picks.filter(p=>p.seat===me).map(p=>summary(esc(players[p.id].name),
    (p.team!==undefined&&c.format==='team'?'Team '+g.teams[p.team].number+' · ':'')+'Rd '+p.round)).join('')||small('No selections yet.');
  const first=panel('My opening picks',list(g.openingPicks||g.picks));
  const second=g.openingPicks?panel('My playoff picks',list(g.picks)+'<h3>Keepers</h3>'+list(g.reserved)):'';
  const active=g.phase==='week'?weeklyLineup():g.phase==='cut'?keeperRoster():
    g.phase==='playoff'?playoffLineup(myPlayoffSeats(),feed()):'';
  if(active)return layout(active,second+first);
  if(g.phase==='lobby')return layout(panel('Roster spots',small(rosterText())+practiceButton()),first);
  return second?layout(second,first):
    '<div class="layout"><div class="stack">'+first+'</div></div>';
}
function managers(){
  const rosterLabel=g.field?small('Regular season rosters'):'';
  const rows=g.managers.map((m,i)=>'<details><summary>'+manager(i)+(i===me?' · You':'')+(i===0?' · Commissioner':'')+'</summary>'+
    (m.roster.length?m.roster.map(id=>summary(esc(players[id].name),esc(players[id].team))).join(''):small('No draft picks yet.'))+'</details>').join('');
  return '<section class="managers"><div class="section-line"><h2>Managers</h2><span>'+g.managers.length+' joined</span></div>'+rosterLabel+rows+'</section>';
}
function leagueSettings(){
  const edits=settingsButtons();
  const controls=host&&drafting(g)?button('Go to draft controls','play','wide'):draftControls(g,host);
  return layout((edits?panel('Manage league',edits):'')+panel('League access',summary('Playing as',manager(me))+summary('Commissioner',manager(0))+
    summary(g.field?'Playoff draft':'Opening draft',draftSummary(g))+summary('Playoff draft order',esc(playoffOrderLabel(g)))+controls+practiceButton()+
    small(linked?'This league is saved to your Howie SZN account.':'Access is saved on this browser. Save your private recovery code for a second device.')+button('My leagues','home','wide'))+access()+
    panel('Save league history',small('Includes manager names, rosters, picks and results. Keep the file private. It can’t restore a league or sign you in.')+
      button('Download league data','export','wide')),
    draftActivity(g)+rules()+scoring()+waiverReview(g));
}
// Only section and matchup indices go in history. Keep account and guest
// credentials out, and ignore old entries from another page or signed-out tab.
const bracketSession=crypto.randomUUID();
let bracketPath={},backSection='';
function bracketPage(path,method){
  if(method)history[method]({bracketSession,path},'');
  view='bracket';
  bracketPath=path;
  render();
  window.scrollTo(0,0);
  root.querySelector('h2[tabindex]')?.focus({preventScroll:true});
}
window.addEventListener('popstate',event=>{
  if(!current||ended||editor||event.state?.bracketSession!==bracketSession)return;
  const section=backSection;
  backSection='';
  if(section)bracketPage({section},'replaceState');
  else bracketPage(event.state.path);
});
function openMatch(game){
  bracketPage({section:matchSection(game),game},bracketPath.game?'replaceState':'pushState');
}
function bracketNav(type,id){
  if(type==='bracket'){
    if(view!=='bracket')bracketPage({},'replaceState');
    else if(bracketPath.section)history.go(bracketPath.game?-2:-1);
    else window.scrollTo(0,0);
    return;
  }
  if(type==='bracket-team'){
    teamChoice=Number(id);view='play';render();window.scrollTo(0,0);return;
  }
  if(type==='bracket-back'){
    if(bracketPath.game)backSection=bracketPath.section;
    history.back();return;
  }
  if(type==='bracket-match')return openMatch(id);
  const old=root.querySelector('[data-section="'+id+'"]')?.getBoundingClientRect();
  bracketPage({section:id},type==='bracket-zoom'?'pushState':'replaceState');
  const zoom=root.querySelector('.bt-zoom');
  if(old&&zoom?.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    const box=zoom.getBoundingClientRect();
    const transform='translate('+(old.x-box.x)+'px,'+(old.y-box.y)+'px) scale('+(old.width/box.width)+','+(old.height/box.height)+')';
    zoom.animate([{transformOrigin:'top left',transform,opacity:.7},{transformOrigin:'top left',transform:'none',opacity:1}],{duration:180,easing:'ease-out'});
  }
}
function render(){
  enableSwitcher(linked&&viewer&&!ended);
  g=current.game;
  // A fallback state response can include unclaimed slots when the provider is unavailable.
  if(g.phase==='lobby'){
    g.managers=lobbyMembers(g);
    g.config.maxManagers??=g.config.count;
    g.config.count=g.managers.length;
  }
  players=g.players;c=g.config;me=current.seat;own=g.managers[me];host=me===0;
  syncPractice(g,me);
  if(view!=='players')market.close();
  const stage={lobby:'Draft room',draft:'Opening draft',week:'Week '+g.week,cut:'Playoff cut',supplemental:'Playoff draft',playoff:rounds[g.round],champion:'Season complete'}[g.phase];
  root.dataset.screen=editor?editor.section:view==='play'?g.phase:view;
  const initials=g.label.trim().split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase();
  const title='<div class="league-head"><div class="crest" aria-hidden="true">'+esc(initials)+'</div>'+
    '<div><h1>'+esc(g.label)+'</h1><p>Playoff Push · '+(editor?'League setup':stage)+' · 2026</p></div>'+
    '<div class="member-info">'+manager(me)+(host?'<span>Commissioner</span>':'')+'</div></div>';
  document.title=g.label+' · '+stage+' · Howie SZN';
  if(editor){
    if(editor.section==='waivers'){
      root.innerHTML=title+waiverEditor();
      editor.refresh=bindWaiverEditor(root.querySelector('#settings'),editor.draft,g);
      return;
    }
    if(editor.section==='draft'){
      root.innerHTML=title+draftEditor(g,editor.draft);
      editor.refresh=bindDraftEditor(root.querySelector('#settings'),editor,g);
      return;
    }
    if(editor.section==='scoring'){
      root.innerHTML=title+scoreEditor();
      editor.refresh=bindScoreEditor(root.querySelector('#settings'),editor.draft,g);
      return;
    }
    root.innerHTML=title+setupPanel(g,editor.draft,editor.section,editor.wizard);
    editor.refresh=bindSetup(root.querySelector('#settings'),editor.draft,editor.section,g);
    if(editor.section==='settings'||editor.section==='start-week')void checkSchedule(root.querySelector('#setting-week'));
    return;
  }
  const tab=view==='bracket'||view==='race'?'play':view;
  const head=title+'<nav aria-label="League navigation">'+leagueTabs.map(([key,label])=>button(label,key,tab===key?'active':'',tab===key?'aria-current="page"':'')).join('')+'</nav>';
  const switcher=tab==='play'?'<div class="league-switch" role="group" aria-label="League view">'+
    button('Overview','overview','','aria-pressed="'+(view==='play')+'"')+
    button('Standings','rankings','','aria-pressed="'+(view==='race')+'"')+
    button('Bracket','bracket','','aria-pressed="'+(view==='bracket')+'"')+'</div>':'';
  const contents=view==='bracket'?()=>renderBracket(g,me,bracketPath,{esc,manager,icon,number,lineup,canEdit:host&&canPlanDraft(g)}):
    view==='players'?()=>market.render(g,me):view==='league'?leagueSettings:view==='race'?()=>layout(table(),recap()):view==='picks'?myTeam:
    ({lobby,draft,week,cut:keepers,supplemental:draft,playoff:playoffs,champion:seasonResult})[g.phase];
  root.innerHTML=head+backToDraft()+switcher+contents();
  if(view==='players')market.bind(root,action=>request('act',{revision:current.revision,action}));
}
function refresh(data){
  const focus=document.activeElement, id=focus?.id;
  const revealing=!!document.getElementById('code')?.value;
  const action=focus?.dataset.act??focus?.dataset.market, target=focus?.dataset.id;
  const open=[...root.querySelectorAll('details')].map(d=>d.open);
  const choices=[...root.querySelectorAll('select')].map(d=>d.value);
  const pos=['search','market-search','market-bid'].includes(id)&&focus.selectionStart!==null?[focus.selectionStart,focus.selectionEnd]:null;
  const x=window.scrollX,y=window.scrollY;
  const sidebar='.market .layout > aside',scroll=root.querySelector(sidebar)?.scrollTop;
  current=data;render();
  if(scroll)root.querySelector(sidebar)?.scrollTo(0,scroll);
  if(revealing&&document.getElementById('code')){
    const field=document.getElementById('code');field.hidden=false;field.value=credential;
    root.querySelector('[data-act=reveal]').textContent='Hide code';
  }
  root.querySelectorAll('details').forEach((el,i)=>{if(open[i])el.open=true;});
  root.querySelectorAll('select').forEach((el,i)=>{
    if(view!=='players'&&[...el.options].some(o=>o.value===choices[i])&&el.id!=='team')el.value=choices[i];
  });
  if(id){
    const el=document.getElementById(id);
    el?.focus({preventScroll:true});
    if(pos)el?.setSelectionRange(...pos);
  }else if(action){
    const next=[...root.querySelectorAll('[data-act],[data-market]')].find(b=>
      (b.dataset.act??b.dataset.market)===action&&b.dataset.id===target&&b.offsetWidth);
    next?.focus({preventScroll:true});
  }
  window.scrollTo(x,y);
}
function endLinked(message='Sign in to My leagues to open this seat again.'){
  closeSwitcher();
  enableSwitcher(false);
  document.querySelector('dialog.reset-draft')?.close();
  syncPractice();market.close();
  ended=true;seq++;viewer='';credential='';
  current=g=players=c=own=null;
  document.title='Playoff Push · Howie SZN';
  toast('');root.hidden=false;
  root.innerHTML=panel('Playoff Push',small(message)+'<a class="link" href="/">Back to my leagues</a>');
}
function validLink(id){return typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);}
async function openLinked(){
  if(links.length!==1||invite||!validLink(links[0]))return endLinked();
  try{
    const r=await fetch('/api/platform',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
    if(ended)return;
    viewer=r.headers.get('X-Howieszn-Viewer');
    if(!r.ok||!viewer)return endLinked();
    await request('state');
  }catch{
    endLinked('Could not verify this seat. Reload the page to try again.');
  }
}
async function request(route,body={},silent=false,claim=null,linkTag=null){
  if(ended||pending||silent&&checking)return;
  const stamp=++seq;
  if(silent)checking=true;
  else { pending=true;root.setAttribute('aria-busy','true'); }
  try{
    const headers={'Content-Type':'application/json'};
    if(linked){
      if(!viewer||claim||!['state','act'].includes(route))return endLinked();
      headers['X-Push-Link']=links[0];
      headers['X-Howieszn-Viewer']=viewer;
    }else{
      if(credential&&(route==='act'||route==='state'))headers.Authorization='Bearer '+credential;
      if(claim)headers.Authorization='Claim '+claim.proof;
      if(linkTag&&claim&&(route==='create'||route==='join')){
        headers['X-Howieszn-Viewer']=linkTag;
        body.accountSession=true;
      }
    }
    if(route==='state'&&current){
      body.poolVersion=g.poolVersion;
      if(waiting(g)&&!g.schedulePending&&checkInId&&body.checkedIn===undefined){
        Object.assign(body,{checkedIn:true,checkInId,checkInPhase:g.phase,revision:current.revision});
      }
    }
    const r=await fetch(apiPath+route,{method:'POST',headers,...(linked&&{redirect:'error'}),body:JSON.stringify(body),cache:'no-store',referrerPolicy:'same-origin',signal:AbortSignal.timeout(45000)});
    if(linked&&!ended&&[401,403,404].includes(r.status))return endLinked();
    const data=await r.json();
    if(stamp!==seq)return;
    if(!r.ok){
      if(linked&&(!current||root.hidden))return endLinked('Could not reopen this seat. Reload the page to try again.');
      if((r.status===409||body.action?.type==='queue')&&route==='act')setTimeout(()=>request('state',{},true),50);
      if(claim&&route!=='state'){
        if(r.status<500&&r.status!==401)clearClaim(claim);
        else showInterrupted(claim);
      }
      toast(data.error||'Could not save that action.',true);return;
    }
    if(combined&&claim&&linkTag){
      await saveAccountSeat(linkTag,data,claim);
      if(ended||stamp!==seq)return;
    }
    if(linked){
      if(stamp>hiddenAt&&!document.hidden)root.hidden=false;
    }else{
      if(data.token)credential=data.token;
      if(!current&&(invite||location.search)){invite='';history.replaceState(null,'',pushPath);}
    }
    if(!data.game.players&&data.game.poolVersion===g?.poolVersion)data.game.players=g.players;
    if(data.game.schedulePending||!data.game.readySeats?.includes(data.seat))checkInId=null;
    clockOrigin=performance.now()-data.game.now;
    const review=document.querySelector('dialog.reset-draft[open]');
    if(review&&(current.revision!==data.revision||!canReset(data.game))){
      review.close();
      toast(canReset(data.game)?'The draft changed. Review the latest picks before resetting.':'Reset is unavailable. Check the NFL schedule.',true);
    }
    // A lobby reschedule keeps the current editor and setup step. Advancing a
    // scoring week still resets the selected team and returns to League.
    const change=!current||g.phase!==data.game.phase||g.round!==data.game.round||
      (g.phase!=='lobby'&&g.week!==data.game.week);
    const editingAllowed=waiting(data.game)||data.game.phase==='week'&&['draft','waivers'].includes(editor?.section);
    if(silent&&editor&&!change&&editingAllowed){
      // Keep in-progress form values, focus and scroll intact while others join.
      const scheduleChanged=g.schedulePending!==data.game.schedulePending||g.deadline!==data.game.deadline;
      current=data;g=data.game;c=g.config;players=g.players;
      editor.refresh(g);
      if(scheduleChanged&&['settings','start-week'].includes(editor.section))void checkSchedule(root.querySelector('#setting-week'));
      return;
    }
    if(silent&&!change){
      const next=data.game;
      const changed=current.revision!==data.revision||g.poolVersion!==next.poolVersion||
        JSON.stringify(g.queue)!==JSON.stringify(next.queue)||
        JSON.stringify(g.readySeats)!==JSON.stringify(next.readySeats)||
        canReset(g)!==canReset(next)||
        g.phase==='draft'&&JSON.stringify(g.eliminated)!==JSON.stringify(next.eliminated)||
        waiting(g)&&(g.schedulePending!==next.schedulePending||g.deadline!==next.deadline||
          (g.now<draftDeadline(g))!==(next.now<draftDeadline(next)));
      const marketTick=view==='players'&&g.phase==='week'&&Math.floor(g.now/60000)!==Math.floor(next.now/60000);
      if(!changed&&!marketTick&&(view==='league'||!['week','playoff','cut'].includes(g.phase)||g.live?.asOf===next.live?.asOf))return;
      if(!changed&&document.activeElement?.matches('input,select:not(#bracket-game)'))return;
      refresh(data);return;
    }
    if(body.checkedIn!==undefined&&!change){
      refresh(data);
      if(body.checkedIn!==!!g.readySeats?.includes(me))toast('The room changed. Check in again.',true);
      return;
    }
    if(body.action?.type==='queue'&&!change){
      // The checked button, rank and count already confirm each save. Announce
      // it without covering the clock or the league switcher on a short screen.
      refresh(data);
      const count=g.queue?.length??0;
      toast('Queue saved. '+count+(count===1?' player.':' players.'));
      notice.className='visually-hidden';
      return;
    }
    if(body.action?.type==='exclude-eliminated'&&!change){
      refresh(data);toast('Draft filter saved');return;
    }
    current=data;
    const planned=['draft-plan','playoff-order'].includes(body.action?.type);
    const edited=['settings','start-week','enable-waivers'].includes(body.action?.type)||planned;
    const waiverEdit=edited&&editor?.section==='waivers';
    const pickup=pickupFeedback[body.action?.type];
    if(pickup)market.saved(body.action);
    const scored=edited&&editor?.section==='scoring';
    if(change){if(view!=='bracket'||editor)view='play';teamChoice=-1;queueOpen=false;}
    if(change||route==='act'){search='';filter='';limit=16;}
    if(change||!editingAllowed)editor=null;
    if(route==='create')beginEdit('settings',data.game.config,true);
    else if(edited){
      if(scored||planned||waiverEdit)editor=editor?.parent??null;
      else if(editor?.section==='settings'&&editor.wizard)beginEdit('roster',data.game.config,true);
      else editor=null;
    }
    render();
    if(change||edited||pickup||['pick','auto'].includes(body.action?.type))window.scrollTo(0,0);
    if(!silent){
      const feedback={'start-week':'Start week saved · Week '+c.week,'reset-draft':'Draft reset. Check in again.',pause:'Draft paused',resume:'Draft resumed',
        undo:'Pick undone. Draft is paused.',timer:'Pick clock saved','draft-plan':'Draft settings saved','playoff-order':'Playoff draft order saved',swap:'Lineup saved',trade:'Players swapped. Check both lineups.',move:'Keeper moved'};
      toast(pickup??feedback[body.action?.type]??(waiverEdit?'Waiver settings saved':scored?'Scoring saved':edited&&!editor?'Settings saved':''));
      if(linked)return;
      const stored=remember();
      if(stored)clearClaim(claim);
      else toast('Storage is blocked. Save your recovery code in Settings now.',true);
      if(stored&&linkStatus)toast(linkStatus,true);
    }
  }catch(error){
    if(stamp!==seq)return;
    if(linked&&(!current||root.hidden))return endLinked('Could not reopen this seat. Reload the page to try again.');
    if(claim&&!current)showInterrupted(claim);
    if(!silent)toast('Connection interrupted. Check your league before retrying.',true);
    else toast('Connection interrupted. Scores may be delayed.',true);
  }finally{
    if(silent)checking=false;
    else{pending=false;root.removeAttribute('aria-busy');}
    if(linked&&!ended&&current&&root.hidden&&!document.hidden&&!checking&&!pending)tick();
  }
}
function showInterrupted(claim){
  if(unfinished.some(x=>x.key===claim.key))return;
  const i=unfinished.push(claim)-1;
  root.insertAdjacentHTML('afterbegin',panel('Did your seat save?',button('Check seat','resume-claim','primary wide','data-i="'+i+'"')));
  window.scrollTo(0,0);
}
async function resumeClaim(claim){
  if(!claim.username)return request('state',{},false,claim);
  // Keep a lost signed-in response out of the guest recovery flow. The
  // receipt still proves seat ownership, and linking verifies this session.
  try{
    const r=await fetch('/api/platform',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
    const tag=r.headers.get('X-Howieszn-Viewer');
    if(!r.ok||!tag||(await r.json()).username!==claim.username){
      return toast('Sign in with the account that started this setup.',true);
    }
    if(!current&&!ended)await request('state',{},false,claim,tag);
  }catch{toast('Couldn’t check your account. Try again.',true);}
}
root.addEventListener('submit',e=>{
  e.preventDefault();
  if(pending||e.target.dataset.checkingAccount||e.target.dataset.closed)return;
  if(e.target.id==='settings')return submitSettings(e.target);
  if(linked)return;
  const data=Object.fromEntries(new FormData(e.target));
  if(e.target.id==='restore'){
    if(!valid(data.code?.trim()))return toast('Check your recovery code.',true);
    credential=data.code.trim();return request('state');
  }
  const {name,...config}=data;
  const account=formViewers.get(e.target);
  const linkTag=account?.tag;
  if(invite) request('join',{invite,name},false,beginClaim(name,account?.username),linkTag);
  else{
    config.week=Number(config.week);
    // The username here identifies an interrupted setup on this device.
    // The server assigns the commissioner's name from the verified session.
    request('create',combined?{config}:{name,config},false,beginClaim(account?.username??name,account?.username),linkTag);
  }
});
root.addEventListener('change',e=>{
  if(e.target.id==='bracket-game')return openMatch(e.target.value);
  if(e.target.id==='exclude-eliminated'){
    const box=e.target,enabled=box.checked;
    if(pending){box.checked=!!own.excludeEliminated;return;}
    box.disabled=true;
    return request('act',{revision:current.revision,action:{type:'exclude-eliminated',enabled}})
      .finally(()=>{
        // On failure the original control is still mounted. Restore the last saved preference.
        if(box.isConnected){box.checked=!!own.excludeEliminated;box.disabled=false;}
      });
  }
  if(e.target.id==='position'){filter=e.target.value;limit=16;document.querySelector('#pool').innerHTML=pool();}
  if(e.target.id==='team'){teamChoice=Number(e.target.value);render();}
});
root.addEventListener('input',e=>{
  if(e.target.id!=='search')return;
  search=e.target.value;limit=16;document.querySelector('#pool').innerHTML=pool();
});
root.addEventListener('click',async e=>{
  const b=e.target.closest('[data-act]'); if(!b||pending)return;
  const type=b.dataset.act;
  if(type==='bracket'||type.startsWith('bracket-'))return bracketNav(type,b.dataset.id);
  if(type==='practice')return openPractice(g,me);
  if(type==='build-queue'){
    view='players';
    market.prepare(g);
    render();window.scrollTo(0,0);
    const tab=root.querySelector('.market-tabs [aria-pressed="true"]');
    (tab?.offsetWidth?tab:root.querySelector('nav [aria-current="page"]'))?.focus({preventScroll:true});
    return;
  }
  if(type==='queue-view'){
    queueOpen=b.dataset.id==='queue';
    render();window.scrollTo(0,0);
    root.querySelector('.queue-tabs [aria-pressed=true]')?.focus({preventScroll:true});
    return;
  }
  if(['queue-toggle','queue-up','queue-down'].includes(type)){
    const action=queueEdit(g,type,b.dataset.id);
    if(action)await request('act',{revision:current.revision,action});
    return;
  }
  if(type==='draft-settings'){
    beginEdit('draft',c);render();window.scrollTo(0,0);return;
  }
  if(type==='start-week'||type==='settings'||type==='roster'||type==='scoring'||type==='waivers'){
    beginEdit(type,c);render();window.scrollTo(0,0);return;
  }
  if(type==='cancel-settings'){
    if(editor&&JSON.stringify(editor.draft)!==editor.original&&!confirm('Discard the unsaved changes on this step?'))return;
    if(['scoring','draft','waivers'].includes(editor?.section))editor=editor.parent;
    else editor=null;
    render();window.scrollTo(0,0);return;
  }
  if(type==='overview'||type==='rankings'){
    view=type==='overview'?'play':'race';render();window.scrollTo(0,0);
    root.querySelector('.league-switch [aria-pressed=true]').focus({preventScroll:true});return;
  }
  if(leagueTabs.some(([key])=>key===type)){
    view=type;render();window.scrollTo(0,0);
    root.querySelector('nav [aria-current="page"]')?.focus({preventScroll:true});
    return;
  }
  if(type==='check'){checkSchedule();return;}
  if(type==='retry-invite')return previewInvite(root.querySelector('#room'));
  if(type==='home'){location.assign('/');return;}
  if(type==='open'){credential=savedRows[+b.dataset.i]?.token;request('state');return;}
  if(type==='resume-claim')return resumeClaim(unfinished[+b.dataset.i]);
  if(type==='dismiss'){
    if(confirm('Forget this interrupted setup? You will lose this way to recover that seat.')){
      clearClaim(unfinished[+b.dataset.i]);setup();
    }
    return;
  }
  if(type==='reveal'){
    const field=root.querySelector('#code');
    field.hidden=!field.hidden;field.value=field.hidden?'':credential;b.textContent=field.hidden?'Reveal code':'Hide code';
    if(!field.hidden)field.select();return;
  }
  if(type==='ready'){
    const checkedIn=!g.readySeats?.includes(me);
    const id=checkedIn?crypto.randomUUID():checkInId??crypto.randomUUID();
    checkInId=checkedIn?id:null;
    return request('state',{checkedIn,checkInId:id,checkInPhase:g.phase,revision:current.revision});
  }
  if(type==='reset-review'){
    if(canReset(g)&&performance.now()-clockOrigin<draftDeadline(g))reviewReset(current,body=>request('act',body));
    else {toast('The draft is locked. Refreshing your league.',true);tick();}
    return;
  }
  if(type==='calendar')return download('HowieSZN-draft.ics',calendarFile(g),'text/calendar;charset=utf-8');
  if(type==='copy-meeting'){
    try{await navigator.clipboard.writeText(meetingText(g));toast('Meeting details copied');}
    catch{prompt('Copy your draft details',meetingText(g));}
    return;
  }
  if(type==='export'){
    // A league record may be shared. Only completed moves belong in it.
    const game=redactWaivers(structuredClone(g),null);
    delete game.queue;
    return download('HowieSZN-Push-2026.json',JSON.stringify({revision:current.revision,game},null,2),'application/json');
  }
  if(type==='copy'||type==='share'){
    const field=document.querySelector('#invite');
    try{if(type==='share')await navigator.share({url:field.value,title:'Howie SZN · Playoff Push'});
      else {await navigator.clipboard.writeText(field.value);toast('Invite copied. Share privately.');}}
    catch(error){if(error.name!=='AbortError'){field.parentElement.hidden=false;field.focus();field.select();toast('Select and copy the invitation link.');}}
    return;
  }
  if(type==='more'){limit+=20;document.querySelector('#pool').innerHTML=pool();return;}
  const action={type,period:period(g)};
  if(type==='pick') action.id=b.dataset.id;
  if(type==='move'||type==='swap'){
    const sel=b.closest('.swap').querySelector('select');
    const team=Number(b.dataset.team);
    action.id=b.dataset.id;
    if(type==='swap'){action.team=team;if(sel)action.out=sel.value;}
    else {action.from=team;action.to=Number(sel.value);}
  }
  if(type==='trade'){
    const [to,other]=document.querySelector('[name=receive]').value.split('/');
    Object.assign(action,{to:Number(to),other,id:document.querySelector('[name=send]').value,from:teamChoice});
    if(!confirm('Swap '+players[action.id].name+' on Team '+g.teams[teamChoice].number+' for '+players[other].name+' on Team '+g.teams[action.to].number+'? Both starting lineups will be reset to suggested starters.'))return;
  }
  if(type==='start'||type==='advance'&&g.phase==='cut'){
    const cut=root.querySelector('[name=startCut]');
    if(cut)action.advance=Number(cut.value);
    const count=g.managers.length, field=action.advance??c.advance;
    const missing=missingSeats(g);
    const playoff=g.phase==='cut';
    const keepersOnly=playoff&&rosterSize(rosterSpec(c,true))*16===field*c.size;
    const autopick=!keepersOnly&&draftPlan(g).autopick;
    if(!missing.length&&!cut&&!keepersOnly)action.readyOnly=true;
    if(!action.readyOnly||autopick){
      const absences=keepersOnly||!missing.length?'':'Not checked in — '+missing.map(i=>g.managers[i].name).join(', ')+'. ';
      const message=playoff?(keepersOnly?'Lock keepers and open Wild Card?':'Lock keepers and start the playoff draft now?'):
        (cut?'Change the playoff cut from Top '+c.advance+' to Top '+field+' and start now? ':'Start the draft now? ')+
        'Invitations close with '+count+' managers. '+(count===field?'Everyone advances.':'The top '+field+' advance.');
      const autofill=autopick?' Autopick fills every open spot immediately using each manager’s queue, then league rank.':'';
      if(!confirm(absences+message+autofill))return;
      if(!action.readyOnly)action.confirmMissing=true;
      if(draftPlan(g).autopick)action.confirmAutopick=true;
    }
  }
  if(type==='timer')action.seconds=Number(root.querySelector('[name=pausedSeconds]').value);
  if(type==='undo'){
    const last=g.picks.at(-1);
    const reason=prompt('Undo '+players[last.id].name+' for '+g.managers[last.seat].name+'? Give the league a reason (1–160 characters).');
    if(reason===null)return;
    if(!reason.trim()||reason.length>160)return toast('Give a reason in 1–160 characters.',true);
    action.reason=reason.trim();
  }
  if(type==='auto'){
    const fits=createEligibility(g);
    const id=draftChoice(g,g.queue,fits);
    if(!id)return toast('No eligible players. Check your eliminated teams filter.',true);
    const p=players[id];
    const note=eliminatedAtDraft(p)?p.team+' is eliminated. This pick scores zero in the playoffs.':g.queue?.includes(id)?'First eligible pick from your queue.':'Top eligible pick by league rank.';
    if(!confirm('Draft '+p.name+' ('+p.team+' · '+p.position+') now? '+note))return;
    action.type='pick';action.id=id;
  }
  if(type==='force-pick'&&!confirm('Autopick for '+g.managers[g.turns[g.picks.length].seat].name+' now? Their queue is used first, then league rank.'))return;
  if(type==='finish-round'&&!confirm('Automatically make the rest of this round’s picks?'))return;
  if(type==='finish'&&!confirm('Autopick every remaining turn for all managers in this draft?'))return;
  if(type==='advance'&&g.phase!=='cut'){
    const round=g.phase==='week'?'Week '+g.week:rounds[g.round];
    const effect=g.phase==='playoff'?'Winners absorb the losing rosters.':g.week===18?'This sets the playoff field and releases eliminated rosters.':'This locks scores and opens Week 18.';
    if(!confirm('Post '+round+' results? '+effect+' Posted scores are final.'))return;
  }
  await request('act',{revision:current.revision,action});
});
function tick(){if(current&&!document.hidden&&(linked||g.phase!=='champion'))request('state',{},true)}
window.addEventListener('hashchange',()=>location.reload());
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)document.querySelector('dialog.reset-draft')?.close();
  if(linked&&document.hidden&&!ended){root.hidden=true;hiddenAt=seq;}
  else tick();
});
// The browser only displays the server's deadline. Expiry is resolved
// once per draft revision on the server, including after a reconnect.
setInterval(()=>{
  if(!g||document.hidden||ended)return;
  const now=performance.now()-clockOrigin;
  const review=document.querySelector('dialog.reset-draft[open]');
  if(review&&now>=draftDeadline(g)){
    review.close();
    toast('Reset locked at kickoff.',true);tick();
  }
  if(!drafting(g))return;
  const remaining=countdown(g,now);
  for(const clock of root.querySelectorAll('[data-clock],[data-mobile-clock]')){
    if(clock.textContent!==remaining)clock.textContent=remaining;
  }
  const status=clockNote(g,now);
  for(const note of root.querySelectorAll('[data-clock-note]')){
    if(note.textContent!==status){note.textContent=status;note.hidden=!status;}
  }
  if((now>=g.deadline||!g.paused&&g.pickDeadline!=null&&now>=g.pickDeadline)&&performance.now()-lastExpiryCheck>1500){
    lastExpiryCheck=performance.now();tick();
  }
},250);
function poll(){
  tick();setTimeout(poll,g&&(waiting(g)||drafting(g))?4500:16000);
}
if(combined){
  // Include tabs that switch to account access during creation or join.
  try{
    const sessions=new BroadcastChannel('howieszn-session');
    sessions.onmessage=event=>{
      if(event.data!=='changed')return;
      if(linked)endLinked();
      else if(invite&&!current&&!pending)location.reload();
    };
  }catch{/* Session changes are also checked on every poll and tab return. */}
  window.addEventListener('pagehide',()=>{if(linked)root.hidden=true;});
  window.addEventListener('pageshow',event=>{if((linked||invite)&&event.persisted)location.reload();});
}
if(linked)openLinked();
else setup();
setTimeout(poll,4500);
