import {market, waiverRules} from './waivers.mjs';
import {canQueue, queuePool, ranked, period, schedule} from './field.mjs';
import {queueList, queueToggle} from './draft-room.mjs';
import {rosterSpec, fitLine, allowsPosition} from './roster.mjs';

const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hint=s=>'<p class="hint">'+s+'</p>';
const options=(entries,selected)=>entries.map(([value,label])=>'<option value="'+esc(value)+'"'+
  (String(value)===String(selected)?' selected':'')+'>'+esc(label)+'</option>').join('');
const modes={fab:'FAB',rolling:'Rolling priority',free:'Free agents only',off:'Pickups off'};
const weekdays={2:'Tuesday',3:'Wednesday',4:'Thursday'};
const hours=n=>(n%12||12)+' '+(n<12?'AM':'PM')+' ET';
const when=ms=>new Date(ms).toLocaleString(undefined,{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
const usesClaims=r=>r.mode==='fab'||r.mode==='rolling';
const weekly=r=>r.limit?r.limit+' pickup'+(r.limit===1?'':'s')+' per week':'Unlimited pickups';
const priority='Priority starts in reverse draft order. Each winner moves to the back.';

export const waiverDraft=g=>({...waiverRules(g)});
export function waiverSummary(g){
  const r=waiverRules(g);
  return modes[r.mode]+(r.mode==='fab'?' · $'+r.budget:'');
}
function terms(r){
  if(r.mode==='off')return hint('Rosters change only through drafts and playoff absorption.');
  const base=hint(weekly(r)+'. Pickups close after the regular season.');
  if(r.mode==='free')return hint('Add available players immediately until kickoff. Dropped players return to free agency.')+base;
  return hint(r.mode==='fab'?'Each manager has $'+r.budget+' in fantasy funds. The highest bid wins, with a $'+r.minimum+
    ' minimum. Priority breaks ties. Only winning bids count.':'The manager with the highest priority wins each claim.')+
    hint(priority)+hint((r.continuous?'Every pickup goes through waivers. ':'Free agents can be added right away. ')+
    'Claims run daily at '+hours(r.hour)+'. Game waivers clear '+weekdays[r.clearDay]+'. '+
    (r.days?'Dropped players wait at least '+r.days+' day'+(r.days===1?'':'s')+'.':'No extra hold on drops.'))+base;
}
export function waiverReview(g){
  return '<details class="card"><summary>Player pickups · '+waiverSummary(g)+'</summary>'+terms(waiverRules(g))+'</details>';
}

export function waiverEditor(){
  const number=(key,label,min,max)=>'<label>'+label+'<input name="'+key+'" type="number" inputmode="numeric" min="'+min+'" max="'+max+'" step="1" required></label>';
  const select=(key,label,entries)=>'<label>'+label+'<select name="'+key+'">'+options(entries)+'</select></label>';
  return '<form id="settings" data-editor="waivers" aria-labelledby="setup-title" novalidate><section>'+
    '<h2 id="setup-title">Waivers &amp; free agency</h2>'+
    select('mode','Pickup method',[['fab','Free agent budget (FAB)'],['rolling','Rolling priority'],['free','Free agents only'],['off','Pickups off']])+
    '<p class="hint" data-method></p>'+
    '<div data-fab class="grid">'+number('budget','Season budget ($)',1,10000)+number('minimum','Minimum bid ($)',0,10000)+'</div>'+
    '<div data-wire>'+select('continuous','Available players',[['false','Allow instant free agent pickups'],['true','All pickups through waivers']])+
    '<div class="grid wire-schedule">'+select('clearDay','Game waivers clear',Object.entries(weekdays))+
    select('hour','Daily processing',Array.from({length:24},(_,i)=>[i,hours(i)]))+'</div>'+
    select('days','Dropped player hold',Array.from({length:8},(_,i)=>[i,i===0?'No hold':i===1?'1 day':i+' days']))+
    hint('After the hold, claims clear at the next processing time.')+'</div>'+
    '<div data-pickups>'+number('limit','Weekly pickup limit',0,100)+hint('Use 0 for unlimited pickups.')+'</div></section>'+
    '<aside><section class="setup-preview"><h3>League preview</h3><div class="setup-summary"></div></section>'+
    '<div class="setup-footer"><p role="alert" hidden></p><div><button type="button" data-act="cancel-settings">Cancel</button>'+
    '<button type="submit" class="primary">Save waivers</button></div></div></aside></form>';
}

export function bindWaiverEditor(form,draft,g){
  const control=key=>form.elements.namedItem(key),get=selector=>form.querySelector(selector);
  const error=get('[role=alert]'),submit=get('[type=submit]');
  for(const el of form.querySelectorAll('[name]'))el.value=String(draft[el.name]);
  function update(){
    const mode=control('mode').value,fab=mode==='fab',wire=usesClaims({mode});
    get('[data-fab]').hidden=!fab;
    get('[data-wire]').hidden=!wire;
    get('[data-pickups]').hidden=mode==='off';
    get('[data-method]').textContent={
      fab:'Managers bid with fantasy funds. The highest bid wins. Priority breaks ties.',
      rolling:'The manager closest to the front of the line wins. Winners move to the back.',
      free:'Unrostered players can be added immediately until kickoff.',
      off:'Managers keep their drafted players through qualification.',
    }[mode];
    let problem='';
    for(const el of form.querySelectorAll('[name]')){
      el.removeAttribute('aria-invalid');
      if(el.closest('[hidden]'))continue;
      draft[el.name]=el.type==='number'?el.valueAsNumber:el.name==='continuous'?el.value==='true':el.value;
      if(['days','hour','clearDay'].includes(el.name))draft[el.name]=Number(el.value);
      if(!el.validity.valid){
        el.setAttribute('aria-invalid','true');
        problem||='Enter a whole number from '+el.min+' to '+el.max+' for '+el.parentElement.textContent.toLowerCase()+'.';
      }
    }
    if(fab&&!problem&&draft.minimum>draft.budget){
      control('minimum').setAttribute('aria-invalid','true');
      problem='The minimum bid cannot exceed the season budget.';
    }
    // Hidden settings keep their last valid values if the manager changes methods.
    const current=waiverDraft(g);
    if(!fab&&(!control('minimum').validity.valid||!control('budget').validity.valid||draft.minimum>draft.budget)){
      draft.budget=current.budget;draft.minimum=current.minimum;
    }
    if(mode==='off'&&!control('limit').validity.valid)draft.limit=current.limit;
    const legacy=g.phase==='week'&&!g.config.waivers&&!g.waiverState;
    if(legacy){
      get('[data-method]').textContent=mode==='off'?'Choose a method to enable pickups. Saving locks these rules for this season.':
        'Saving turns on pickups immediately and locks these rules for this season.';
      submit.textContent='Enable pickups';
    }
    const locked=g.phase==='lobby'&&g.now>=g.deadline;
    if(locked)problem='Kickoff has passed. League rules are locked.';
    error.textContent=problem;error.hidden=!problem;submit.disabled=!!problem||legacy&&mode==='off';
    get('.setup-summary').innerHTML=problem?hint('Check the highlighted settings.'):
      '<strong>'+modes[mode]+'</strong>'+terms(draft);
  }
  form.addEventListener('input',update);
  form.addEventListener('change',update);
  update();
  return next=>{g=next;update();};
}

const actionButton=(action,text,id='',cls='',attrs='')=>'<button type="button" class="'+cls+'" data-market="'+action+
  '" data-id="'+esc(id)+'" '+attrs+'>'+text+'</button>';
const label=text=>'aria-label="'+esc(text)+'"';
const pressed=on=>'aria-pressed="'+on+'"';
const timeFor=m=>'Week '+m.week+' · '+when(m.at);
const name=(g,id)=>esc(g.players[id]?.name??'Unknown player');
function identity(g,id){
  const p=g.players[id],game=!g.field&&schedule(g,id);
  const meta=[p.team];
  if(game){
    meta.push(game.home===p.team?'vs '+game.away:'at '+game.home);
    meta.push(game.status==='scheduled'?new Date(game.startsAt).toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'}).replaceAll(' ','\u00a0'):
      game.status==='final'?'Final':'Live');
  }
  if(p.inactive)meta.push(g.phase==='lobby'?'Inactive':'Inactive at draft');
  if(g.eliminated?.includes(p.team))meta.push('0 playoff pts');
  return '<span class="position" data-pos="'+esc(p.position)+'">'+esc(p.position)+'</span>'+
    '<div class="identity"><b>'+esc(p.name)+'</b><small>'+esc(meta.join(' · '))+'</small></div>';
}
function filterList(g){
  const spec=rosterSpec(g.config,!!g.field);
  const positions=['QB','RB','WR','TE','K','DEF'].filter(pos=>allowsPosition(spec,pos));
  if(spec.KDEF)positions.push('K/DEF');
  return [['','All positions'],...positions.map(p=>[p,p])];
}
function statuses(g,m){
  const choices=[['open','Unrostered'],['all','All players'],['owned','Rostered'],['mine','My roster']];
  if(g.phase==='week'&&m.rules.mode!=='off'){
    if(!m.rules.continuous||!usesClaims(m.rules))choices.push(['free','Free agents']);
    if(usesClaims(m.rules))choices.push(['waiver','Waivers']);
  }
  return choices;
}
function matches(g,me,m,state){
  const search=state.q.trim().toLowerCase(),pos=state.position;
  return ranked(g).filter(id=>{
    const p=g.players[id];
    if(pos&&(pos==='K/DEF'?!['K','DEF'].includes(p.position):p.position!==pos))return false;
    if(search&&!(p.name+' '+p.team).toLowerCase().includes(search))return false;
    const a=m.availability(id);
    if(state.status==='mine')return a.owner===me;
    if(state.status==='open')return a.status!=='owned';
    return state.status==='all'||a.status===state.status;
  });
}
function lockedLabel(g,a){
  if(['draft','lobby'].includes(g.phase))return 'Undrafted';
  if(g.field)return 'Unrostered';
  if(a.reason?.includes('reclaim'))return 'On hold';
  if(a.reason?.includes('schedule'))return 'Pending';
  if(a.reason?.includes('limit'))return 'At limit';
  if(a.reason?.includes('minimum bid'))return 'Low FAB';
  return 'Locked';
}
function browserRows(g,me,m,state){
  const list=matches(g,me,m,state);
  const draftable=canQueue(g,me)&&new Set(queuePool(g));
  if(!list.length)return hint('No players match these filters.')+actionButton('reset','Clear filters');
  const rows=list.slice(0,state.limit).map(id=>{
    const p=g.players[id],a=m.availability(id),claim=m.claims.find(c=>c.id===id);
    let command;
    if(claim)command=actionButton('select','Edit',id,'',label('Edit claim for '+p.name));
    else if(a.status==='owned')command='<span class="market-owner">'+(a.owner===me?'You':esc(g.managers[a.owner].name))+'</span>';
    else if(draftable&&draftable.has(id))command=queueToggle(g,id);
    else if(a.status==='free'||a.status==='waiver'){
      const instant=a.status==='free',title=instant?'Add':'Claim';
      command=actionButton('select',title,id,instant?'mini':'',label(title+' '+p.name))+
        (a.week>g.week?'<small>Week '+a.week+'</small>':'');
    }else command='<span class="market-owner" title="'+esc(a.reason||'')+'">'+lockedLabel(g,a)+'</span>';
    return '<div class="row athlete">'+identity(g,id)+'<b class="market-avg">'+(p.average==null?'–':p.average.toFixed(1))+
      '</b><div class="market-action">'+command+'</div></div>';
  });
  return '<div class="market-head"><span aria-live="polite">'+list.length+' player'+(list.length===1?'':'s')+'</span>'+
    '<span title="Average fantasy points per game at the draft">Avg</span><span>'+(draftable?'Draft':g.phase==='week'?'Status':'Roster')+'</span></div>'+
    rows.join('')+(state.limit<list.length?actionButton('more','Show more','','wide'):'');
}

function browser(g,me,m,state){
  const status=statuses(g,m),positions=filterList(g);
  if(!positions.some(([value])=>value===state.position))state.position='';
  if(!status.some(([value])=>value===state.status))state.status='open';
  return '<section class="market-browser"><div class="market-filters">'+
    '<input id="market-search" type="search" autocomplete="off" placeholder="Search player or NFL team" aria-label="Search player or NFL team" value="'+esc(state.q)+'">'+
    '<select id="market-position" aria-label="Position">'+options(positions,state.position)+'</select>'+
    '<select id="market-status" aria-label="Player status">'+options(status,state.status)+'</select></div>'+
    '<div class="market-rows">'+browserRows(g,me,m,state)+'</div></section>';
}
function latestResult(g,me,m){
  const last=m.history.find(item=>item.seat===me&&(item.reason||item.kind==='waiver'));
  if(!last)return '';
  const outcome=(last.reason?'Missed ':'Won ')+name(g,last.id)+
    (m.rules.mode==='fab'?' · $'+last.bid:'');
  const details=last.reason?esc(last.reason):'Dropped '+name(g,last.drop);
  return '<div class="market-result"><b>'+outcome+'</b><small>Week '+last.week+' · '+details+'</small>'+
    actionButton('history','View activity →','activity','market-view')+'</div>';
}
function claims(g,m){
  if(!m.claims.length)return hint('No pending claims.');
  const fab=m.rules.mode==='fab';
  const move=(id,direction,first)=>actionButton(direction,direction==='up'?'↑':'↓',id,'',
    label('Move '+g.players[id].name+' '+direction)+(first?' disabled':''));
  return hint(fab?'Higher bids go first in each run. Reorder equal bids here.':'Your claims run in this order when you have priority.')+
    m.claims.map(({id,drop,bid,week,at},index)=>
      '<div class="market-claim"><div class="section-line"><b>'+(index+1)+'. '+name(g,id)+'</b>'+(fab?'<b>$'+bid+'</b>':'')+
      '</div><small>Drop '+name(g,drop)+' · '+timeFor({week,at})+'</small>'+
      '<div class="market-actions">'+actionButton('select','Edit',id,'',label('Edit claim for '+g.players[id].name))+
      actionButton('remove','Cancel',id,'quiet',label('Cancel claim for '+g.players[id].name))+
      (m.claims.length===1?'':move(id,'up',index===0)+move(id,'down',index===m.claims.length-1))+'</div></div>').join('');
}
function history(g,me,m,state){
  if(!m.history.length)return hint('Completed pickups will appear here.');
  return m.history.slice(0,state.receipts).map(h=>{
    const owner=h.seat===me?'You':esc(g.managers[h.seat].name);
    return '<div class="market-move"><small>'+owner+' · Week '+h.week+' · '+when(h.at)+'</small>'+
      '<b>'+(h.reason?'Missed ':h.kind==='waiver'?'Claimed ':'Added ')+name(g,h.id)+(h.kind!=='free'&&h.bid!=null&&m.rules.mode==='fab'?' · $'+h.bid:'')+'</b>'+
      '<small>'+(h.reason?esc(h.reason):'Dropped '+name(g,h.drop))+'</small></div>';
  }).join('')+(m.history.length>state.receipts?actionButton('older','Older activity','','wide'):'');
}
function balance(m){
  const {rules}=m;
  const items=[];
  if(rules.mode==='fab')items.push(['$'+m.balance,'FAB left']);
  if(usesClaims(rules))items.push(['#'+m.priority,'Priority']);
  items.push([m.adds+(rules.limit?' / '+rules.limit:''),'Adds this week']);
  return '<div class="market-balance">'+items.map(([value,text])=>'<span><b>'+value+'</b>'+text+'</span>').join('')+'</div>';
}
function drawer(g,me,m,state){
  const queue=canQueue(g,me);
  const open=g.phase==='week'&&m.rules.mode!=='off';
  const wire=open&&usesClaims(m.rules);
  const notice=g.field?'Regular season pickups have closed.':m.rules.mode==='off'?'Pickups are off in this league.':'Pickups open after the draft.';
  if(!wire&&state.page==='claims')state.page='activity';
  const tab=(key,title)=>actionButton('page',title,key,'',pressed(state.page===key));
  const count=m.claims.length?' ('+m.claims.length+')':'';
  return '<section class="market-drawer">'+
    (open?balance(m):queue?'':hint(notice))+
    (open&&!g.live?hint('NFL schedule unavailable. Pickups are paused.'):
      open&&m.rules.limit&&m.adds>=m.rules.limit?hint('Weekly limit reached for Week '+g.week+'.'):
      open&&m.rules.mode==='fab'&&m.balance<m.rules.minimum?hint('Claims require at least $'+m.rules.minimum+' in FAB.'):'')+
    ((open||queue||m.history.length)?'<div class="market-tabs" role="group" aria-label="Players view">'+tab('browse','Browse')+
      (queue?tab('queue','Queue ('+(g.queue?.length??0)+')'):'')+
      (wire?tab('claims','My claims'+count):'')+((open||m.history.length)?tab('activity','Activity'):'')+'</div>':'')+
    (queue?'<div class="market-queue"><h2>Draft queue ('+(g.queue?.length??0)+')</h2>'+queueList(g,me)+'</div>':'')+
    (wire?'<div class="market-claims"><h2>My claims'+count+'</h2>'+latestResult(g,me,m)+claims(g,m)+'</div>':'')+
    ((open||m.history.length)?'<div class="market-activity"><h2>Activity</h2>'+history(g,me,m,state)+'</div>':'')+
    '</section>';
}

function reviewFields(g,me,m,edit){
  const {id,drop,bid}=edit,claim=edit.status==='waiver',fab=claim&&m.rules.mode==='fab';
  const a=m.availability(id);
  const original=m.claims.find(c=>c.id===id);
  const choices=m.dropOptions(id);
  const own=g.managers[me],isStarter=id=>own.line.includes(id);
  const budget=m.balance-Number(bid);
  let error='',consequence='';
  if(a.status!==edit.status||a.week!==edit.week||a.at!==edit.at||JSON.stringify(original)!==edit.original)
    error='Availability changed. Go back and review the latest details.';
  else if(!choices.length)error='No eligible drop. Your roster must still fill every starter slot and locked players must stay.';
  else if(drop&&!choices.includes(drop))error='That player is no longer eligible to drop.';
  else if(fab&&m.balance<m.rules.minimum)error='Your FAB is below the minimum bid.';
  else if(fab&&(!/^\d+$/.test(bid)||budget<0||Number(bid)<m.rules.minimum))
    error='Bid a whole dollar amount from $'+m.rules.minimum+' to $'+m.balance+'.';
  if(drop&&choices.includes(drop)){
    const line=own.line.map(x=>x===drop?id:x);
    consequence=!isStarter(drop)?'Joins your bench.':fitLine(rosterSpec(g.config),line,g.players)?
      'Replaces '+name(g,drop)+' in your starting lineup.':
      'Drops a starter and leaves a slot open. Update your lineup before kickoff.';
    if(m.claims.some(c=>c.id!==id&&c.drop===drop))consequence+=' Other claims dropping this player will fail if this move goes through.';
  }
  const title=claim?(original?'Save claim':'Submit claim'):'Confirm pickup';
  const message=(consequence?'<p class="call">'+consequence+'</p>':'')+
    (fab&&!error?hint('$'+budget+' left if you win. Only winning bids count.'):'')+
    (error?'<p role="alert">'+error+'</p>':'');
  const action={type:claim?'claim-player':'add-player',period:period(g),id,drop,...(claim?{targetWeek:edit.week,at:edit.at}:{}),...(fab?{bid:Number(bid)}:{})};
  return {message,action:drop&&!error?action:null,choices,title,fab,isStarter};
}
function review(g,me,m,edit){
  const {id,bid,drop}=edit,claim=edit.status==='waiver';
  const {message,action,choices,title,fab,isStarter}=reviewFields(g,me,m,edit);
  const details=claim?timeFor(edit):'Week '+g.week+' · Immediate pickup';
  const drops=choices.map(x=>[x,g.players[x].name+' · '+g.players[x].position+' · '+(isStarter(x)?'Starter':'Bench')]);
  return '<section class="market-review"><h2 tabindex="-1">'+(claim?'Waiver claim':'Add free agent')+'</h2>'+
    '<div class="row">'+identity(g,id)+'</div>'+hint(details)+
    (claim&&edit.week>g.week?hint('Your current lineup stays in place until Week '+g.week+' is posted.'):'')+
    (fab?'<label>Private bid ($) · $'+m.balance+' available'+(m.rules.minimum?' · $'+m.rules.minimum+' min':'')+'<input id="market-bid" type="text" inputmode="numeric" autocomplete="off" maxlength="5" value="'+esc(bid)+'"></label>':'')+
    '<label>'+(claim?'Drop if you win':'Drop from your roster')+'<select id="market-drop">'+
    options([['','Choose a player'],...drops],drop)+'</select></label>'+
    '<div class="market-note" aria-live="polite">'+message+'</div>'+
    '<div class="buttons">'+actionButton('back','Back')+actionButton('submit',title,'','primary',action?'':'disabled')+'</div></section>';
}

// Keep filters, review selections, and private bids in this page only. An
// incoming room revision revalidates the same choice before allowing a save.
export function createPlayers(){
  const filters=()=>({q:'',position:'',status:'open',limit:20});
  const state={...filters(),page:'browse',receipts:10,edit:null};
  let g,me,m;
  function panels(){
    if(state.page==='queue'&&!canQueue(g,me)||state.page==='activity'&&g.phase!=='week'&&!m.history.length)state.page='browse';
    const pane=state.edit?'review':state.page;
    return '<div class="layout" data-pane="'+pane+'">'+browser(g,me,m,state)+
      '<aside class="stack">'+(state.edit?review(g,me,m,state.edit):drawer(g,me,m,state)+waiverReview(g))+'</aside></div>';
  }
  function render(game,seat){
    g=game;me=seat;m=market(g,me);
    return '<div class="market">'+panels()+'</div>';
  }
  function bind(root,send){
    const host=root.querySelector('.market');
    const find=selector=>host.querySelector(selector);
    function rows(){
      find('.market-rows').innerHTML=browserRows(g,me,m,state);
    }
    function redraw(focus){
      host.innerHTML=panels();
      if(focus)find(focus)?.focus();
    }
    host.addEventListener('input',event=>{
      const el=event.target;
      if(el.id==='market-search'){
        state.q=el.value;state.limit=20;rows();
      }else if(el.id==='market-drop'||el.id==='market-bid'){
        state.edit[el.id==='market-drop'?'drop':'bid']=el.value;
        const {message,action}=reviewFields(g,me,m,state.edit);
        find('.market-note').innerHTML=message;
        find('[data-market=submit]').disabled=!action;
      }
    });
    host.addEventListener('change',event=>{
      const el=event.target;
      if(el.id==='market-status'||el.id==='market-position'){
        state[el.id==='market-status'?'status':'position']=el.value;
        state.limit=20;rows();
      }
    });
    host.addEventListener('click',async event=>{
      const b=event.target.closest('[data-market]');
      if(!b||root.getAttribute('aria-busy')==='true')return;
      const {market:cmd,id}=b.dataset;
      let action;
      switch(cmd){
        case 'page':case 'history':
          state.page=id;
          if(cmd==='history')state.receipts=Math.max(state.receipts,1+m.history.findIndex(h=>h.seat===me&&(h.reason||h.kind==='waiver')));
          redraw('.market-tabs [aria-pressed=true]');return;
        case 'more':
          state.limit+=20;rows();return;
        case 'older':
          state.receipts+=10;redraw();return;
        case 'reset':
          Object.assign(state,filters());redraw('#market-search');return;
        case 'select':{
          if(state.edit){
            if(state.edit.id===id){find('.market-review h2').focus();return;}
            if((state.edit.drop||state.edit.bid!==String(m.rules.minimum))&&!confirm('Discard this unsaved pickup to review another player?'))return;
          }
          const claim=m.claims.find(c=>c.id===id);
          const {status,week,at}=m.availability(id);
          state.edit={id,status:claim?'waiver':status,week:claim?.week??week,at:claim?.at??at,
            drop:claim?.drop??'',bid:String(claim?.bid??m.rules.minimum),original:JSON.stringify(claim)};
          redraw('.market-review h2');return;
        }
        case 'back':{
          const prior=state.edit.id;
          state.edit=null;redraw();
          [...host.querySelectorAll('[data-market=select]')].find(el=>el.dataset.id===prior&&el.offsetWidth)?.focus();
          return;
        }
        case 'submit':
          action=reviewFields(g,me,m,state.edit).action;break;
        case 'remove':
          if(confirm('Cancel your claim for '+g.players[id].name+'?'))action={type:'cancel-claim',period:period(g),id};
          break;
        case 'up':case 'down':{
          const index=m.claims.findIndex(c=>c.id===id);
          action={type:'move-claim',period:period(g),id,to:index+(cmd==='up'?-1:1)};
          break;
        }
      }
      if(!action)return;
      host.inert=true;
      try{await send(action);}finally{host.inert=false;}
    });
  }
  function saved(action){
    state.edit=null;
    state.page=action.type==='add-player'?'activity':'claims';
  }
  function close(){
    state.edit=null;
    state.page='browse';
    g=m=me=null;
  }
  function prepare(game){
    Object.assign(state,filters(),{page:game.queue?.length?'queue':'browse',edit:null});
  }
  return {render,bind,saved,close,prepare};
}
