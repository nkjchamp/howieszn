// Private, untimed rehearsal. Only numeric seats, saved rules and the player
// pool enter the simulation. This module has no transport or storage access.
import {draftPlan, eligible, managerLimit, openingIssue, playoffTeamOrder, ranked} from './field.mjs';
import {allowsPosition, bestLine, canFill, createEligibility, fitLine, rosterSize, rosterSpec} from './roster.mjs';
import {rateSummary} from './score-editor.mjs';
import {slotName} from './setup.mjs';

const seats=n=>Array.from({length:n},(_,i)=>i);
const active=(g,seat)=>g?.phase==='lobby'||g?.phase==='cut'&&g.finalists.includes(seat);
const limit=g=>Math.min(managerLimit,g.config.maxManagers??g.config.count);
const invalid=message=>{throw new Error(message);};

export function practiceDefaults(g,seat){
  const {style,order}=draftPlan(g);
  const count=order.length>1?order.length:Math.min(limit(g),Math.max(4,g.config.advance));
  return {count,slot:order.indexOf(seat)+1,style};
}

// Mirror draftLayout.ts without shipping server-only TS to the browser.
// Parity tests run actual games for linear, snake, pooled and per-team turns.
function turnsFor(d){
  const {order,style,teams,spec}=d;
  const width=order.length, perTeam=teams.length&&d.config.format==='team';
  const columns=perTeam?playoffTeamOrder(d):order;
  const size=rosterSize(spec);
  const rounds=teams.length&&!perTeam?size*teams.length/width-d.config.size:size;
  const remaining=teams.map(t=>size-t.roster.length);
  const turns=[];
  for(let i=0;i<rounds;i++){
    const reversed=style==='snake'&&i%2;
    for(const n of reversed?[...columns].reverse():columns){
      const round=i+1;
      if(!teams.length){turns.push({seat:n,round});continue;}
      const seat=perTeam?teams[n].seat:n;
      let team=perTeam?n:teams.findIndex(t=>t.seat===seat&&t.number===i%(teams.length/width)+1);
      if(!remaining[team]&&perTeam)continue; // A keeper uses the final slot.
      if(!remaining[team])team=teams.findIndex((t,j)=>t.seat===seat&&remaining[j]>0);
      if(team<0)invalid('Review the league’s keeper assignments.');
      remaining[team]--;
      turns.push({seat,team,round});
    }
  }
  return turns;
}

export function createPractice(g,seat,options=practiceDefaults(g,seat)){
  const {count,slot,style}=options;
  const plan=draftPlan(g), playoff=g.phase==='cut';
  if(!active(g,seat)||!plan.order.includes(seat))invalid('Practice is available before your draft.');
  if(!Number.isInteger(count)||count<2||(playoff?count!==plan.order.length:count>limit(g))||
    !Number.isInteger(slot)||slot<1||slot>count||!['snake','linear'].includes(style))invalid('Choose a valid draft position.');
  const spec=rosterSpec(g.config,playoff);
  if(!playoff){
    const issue=openingIssue(spec,g.players,count);
    if(issue)invalid('Try fewer practice managers. '+issue);
  }
  const order=playoff?[...plan.order]:seats(count);
  if(playoff){
    order.splice(order.indexOf(seat),1);
    order.splice(slot-1,0,seat);
  }
  const config={size:g.config.size,format:g.config.format,[playoff?'playoffRoster':'roster']:spec};
  const managers=playoff?[]:order.map(()=>({roster:[]}));
  const teams=playoff?g.teams.map(t=>({seat:t.seat,number:t.number,roster:[...t.keepers],keepers:[...t.keepers]})):[];
  const held=new Set(teams.flatMap(t=>t.keepers));
  const d={field:playoff?[...g.field]:null,me:order[slot-1],style,order,config,spec,players:g.players,managers,teams,
    draftPlans:{playoff:{order}},picks:[],available:ranked(g).filter(id=>!held.has(id))};
  d.turns=turnsFor(d);
  if(!d.turns.length)invalid('Keepers fill every playoff spot.');
  if(d.turns.length>d.available.length)invalid('This player pool cannot fill the draft.');
  d.shortHanded=playoff&&!canFill(spec,teams.map(t=>t.roster),d.available,g.players);
  return d;
}

const next=d=>d.turns[d.picks.length];
const holder=(d,t)=>t.team===undefined?d.managers[t.seat]:d.teams[t.team];
function pick(d,id){
  const turn=next(d);
  const fits=createEligibility(d);
  const player=id??d.available.find(fits);
  if(!player||!fits(player))invalid('Choose a player who can fill the remaining slots.');
  holder(d,turn).roster.push(player);
  d.available.splice(d.available.indexOf(player),1);
  d.picks.push({...turn,id:player});
}
export function simulateOpponents(d){
  while(next(d)&&next(d).seat!==d.me)pick(d);
}
export function practicePick(d,id){
  if(next(d)?.seat!==d.me)invalid('This pick has already been made.');
  pick(d,id);
  simulateOpponents(d);
}
export function undoPracticePick(d){
  const last=d.picks.findLastIndex(t=>t.seat===d.me);
  if(last<0)return;
  for(const turn of d.picks.splice(last).reverse())holder(d,turn).roster.pop();
  const taken=new Set([...d.teams.flatMap(t=>t.keepers),...d.picks.map(t=>t.id)]);
  d.available=ranked(d).filter(id=>!taken.has(id));
}

const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(key,label,attrs='')=>'<button type="button" data-practice="'+key+'" '+attrs+'>'+label+'</button>';
const option=(key,label,selected)=>'<option value="'+key+'"'+(selected===key?' selected':'')+'>'+label+'</option>';
const choose=(label,key,list)=>'<label>'+label+'<select name="'+key+'">'+list+'</select></label>';
const rosterText=spec=>Object.entries(spec).filter(([,n])=>n).map(([p,n])=>n+' '+slotName(p)).join(' · ');

function setupView(g,options,d,error){
  const {count,slot,style}=options;
  const countOptions=seats(limit(g)-1).map(i=>option(i+2,i+2,count)).join('');
  const slotOptions=seats(count).map(i=>option(i+1,(i+1)+' of '+count,slot)).join('');
  const playoff=g.phase==='cut';
  const picks=d?.turns.flatMap((t,i)=>t.seat===d.me?[i+1]:[]);
  return '<div class="pr-setup"><p>Practice at your pace against simulated opponents. Picks stay in this tab.</p>'+
    '<div class="grid">'+(playoff?'':choose('Managers','count',countOptions))+
    choose('Your draft slot','slot',slotOptions)+
    choose('Draft order','style',option('snake','Snake',style)+option('linear','Linear',style))+'</div>'+
    (d?'<div class="pr-preview"><h3>Your '+picks.length+(picks.length===1?' pick':' picks')+'</h3>'+
      '<strong>'+picks.slice(0,5).map(i=>'#'+i).join(' · ')+(picks.length>5?' …':'')+'</strong>'+
      (playoff?'<p>'+count+' managers · '+(d.config.format==='pool'?'One pool per manager':'Draft for each team')+' · Keepers reserved</p>':'')+
      '<p>'+rosterText(d.spec)+'</p>'+(g.config.scoring?'<p>'+esc(rateSummary(g.config.scoring))+'</p>':'')+'</div>':
      '<p role="alert" class="call">'+esc(error)+'</p>')+
    button('start','Start practice','class="primary wide"'+(error?' disabled':''))+'</div>';
}

function playerRow(g,id,action){
  const p=g.players[id],playoff=g.phase==='cut';
  const status=playoff&&!g.field.includes(p.team)?'0 playoff pts':playoff&&g.byes.includes(p.team)?'Wild Card bye':
    p.inactive?'Inactive':Number.isFinite(p.average)?p.average.toFixed(1)+' avg':'';
  return '<div class="row athlete"><span class="position" data-pos="'+esc(p.position)+'">'+esc(p.position)+'</span>'+
    '<div class="identity"><b>'+esc(p.name)+'</b><small>'+esc(p.team)+(status?' · '+status:'')+'</small></div>'+action+'</div>';
}
const mark=text=>'<b class="pr-tag">'+text+'</b>';
function myRoster(g,d){
  const mine=d.teams.length?d.teams.filter(t=>t.seat===d.me):[d.managers[d.me]];
  return mine.map(t=>{
    const available=t.roster.filter(id=>eligible(g,id)).sort((a,b)=>
      Number(d.players[a].inactive)-Number(d.players[b].inactive)||d.players[a].rank-d.players[b].rank);
    const starters=bestLine(d.spec,available,d.players);
    const labels=fitLine(d.spec,starters,d.players);
    const line=[...starters,...t.roster.filter(id=>!starters.includes(id))];
    return '<h3>'+(d.teams.length?'Team '+t.number:'My roster')+' · '+line.length+' / '+rosterSize(d.spec)+'</h3>'+
      (line.map((id,i)=>playerRow(g,id,mark((t.keepers?.includes(id)?'Keeper · ':'')+(eligible(g,id)?slotName(labels[i]??'BN'):'Out')))).join('')||
        '<p class="hint">No picks yet</p>');
  }).join('');
}
const searchKey=text=>text.normalize('NFKD').replace(/\p{Mark}/gu,'').toLowerCase();
function availableRows(g,d,{search,position,shown}){
  const fits=createEligibility(d);
  const query=searchKey(search.trim());
  const matches=d.available.filter(id=>{
    const p=d.players[id];
    return (!position||p.position===position)&&fits(id)&&searchKey(p.name+' '+p.team).includes(query);
  });
  if(!matches.length)return '<p class="hint">No eligible players match.</p>'+button('clear','Clear filters');
  return matches.slice(0,shown).map(id=>playerRow(g,id,button('pick','Pick',
    'class="mini" data-id="'+esc(id)+'" aria-label="Pick '+esc(d.players[id].name)+'"'))).join('')+
    (matches.length>shown?button('more','Show more','class="wide"'):'');
}

function draftView(g,d,ui){
  const turn=next(d),at=d.picks.length;
  const mine=d.picks.filter(t=>t.seat===d.me);
  const upcoming=d.turns.findIndex((t,i)=>i>at&&t.seat===d.me);
  const seat=turn?.team===undefined?'':d.config.format==='pool'?' · Pooled':' · Team '+d.teams[turn.team].number;
  const heading=turn?'Your pick · #'+(at+1)+seat:'Practice complete';
  const info=turn?'Round '+turn.round+' · '+d.turns.length+' total picks'+(upcoming<0?' · Last pick':' · Next #'+(upcoming+1)):
    mine.length+' picks · '+d.order.length+' managers · '+(d.style==='snake'?'Snake':'Linear');
  const tabs=[...(turn?[['players','Available']]:[]),['roster','My roster'],['history','All picks']];
  const nav=tabs.map(([key,label])=>button(key,label,'aria-pressed="'+(ui.tab===key)+'"')).join('');
  const options=['QB','RB','WR','TE','K','DEF'].filter(p=>allowsPosition(d.spec,p));
  const roster=myRoster(g,d);
  const body=ui.tab==='players'?
    '<div class="filters"><input type="search" aria-label="Search players" placeholder="Player or NFL team" value="'+esc(ui.search)+'">'+
    '<select aria-label="Position" name="position">'+option('','All',ui.position)+options.map(p=>option(p,p,ui.position)).join('')+'</select></div>'+
    '<div class="pr-players">'+availableRows(g,d,ui)+'</div>':
    ui.tab==='roster'?roster:
    d.picks.map((t,i)=>playerRow(g,t.id,mark('#'+(i+1)+' · '+(t.seat===d.me?'You':'Seat '+(d.order.indexOf(t.seat)+1))))).reverse().join('')||'<p class="hint">No picks yet</p>';
  return '<div class="pr-status" tabindex="-1"><strong>'+heading+'</strong><small>'+info+'</small></div>'+
    (mine.length&&turn?'<p class="pr-last">Your last pick · <b>'+esc(d.players[mine.at(-1).id].name)+'</b></p>':'')+
    '<div class="pr-controls">'+(turn?button('auto','Auto-pick')+button('finish','Auto-finish'):button('reset','Practice again','class="primary"'))+
      (mine.length?button('undo','Undo pick'):'')+(turn?button('reset','Reset'):'')+'</div>'+
    (d.shortHanded?'<p class="hint">Some starting spots may stay empty in this field.</p>':'')+
    '<div class="pr-desk"><div><div class="pr-tabs" role="group" aria-label="Practice views">'+nav+'</div>'+body+'</div>'+
    (ui.tab==='roster'?'':'<aside>'+roster+'</aside>')+'</div>';
}

// A practice can resume after dismissal in this page. Discard its snapshot
// when the account leaves, a live draft begins, or its saved inputs change.
let practice=null;
const keyFor=(g,seat)=>JSON.stringify([seat,g.phase,g.createdAt,g.poolVersion,g.label,draftPlan(g).order.indexOf(seat),
  limit(g),draftPlan(g).style,rosterSpec(g,!!g.field),g.config.format,
  g.field&&[g.field,draftPlan(g).order,g.teams.map(t=>t.keepers)]]);
export function syncPractice(g,seat){
  if(practice&&(!active(g,seat)||practice.key!==keyFor(g,seat))){
    practice.dialog.close();
    practice.dialog.remove();
    practice=null;
  }
}
export function practiceLabel(g){
  if(practice?.draft)return next(practice.draft)?'Resume practice':'Practice results';
  return g.phase==='cut'?'Practice playoff draft':'Practice draft';
}
function makePractice(g,seat){
  const dialog=document.createElement('dialog');
  dialog.className='practice';
  dialog.setAttribute('aria-labelledby','practice-heading');
  const state={key:keyFor(g,seat),dialog,draft:null};
  const options=practiceDefaults(g,seat);
  const ui={search:'',position:'',shown:16,tab:'players'};
  const clear=()=>Object.assign(ui,{search:'',position:'',shown:16,tab:'players'});
  let draft;
  const get=selector=>dialog.querySelector(selector);
  function render(focus){
    let content;
    if(state.draft)content=draftView(g,draft,ui);
    else{
      let error='';
      try{draft=createPractice(g,seat,options);}
      catch(e){draft=null;error=e.message;}
      content=setupView(g,options,draft,error);
    }
    dialog.classList.toggle('playing',!!state.draft);
    dialog.innerHTML='<div class="pr-top"><div><span>'+esc(g.label)+' · Private</span><h2 id="practice-heading">'+
      (g.phase==='cut'?'Practice playoff draft':'Practice draft')+'</h2></div>'+button('exit','Close')+'</div>'+
      '<div class="pr-content">'+content+'</div>';
    dialog.scrollTop=0;
    if(focus)get(focus)?.focus({preventScroll:true});
  }
  function filter(){
    get('.pr-players').innerHTML=availableRows(g,draft,ui);
  }
  dialog.addEventListener('input',e=>{
    if(e.target.type!=='search')return;
    ui.search=e.target.value;ui.shown=16;filter();
  });
  dialog.addEventListener('change',e=>{
    const {name,value}=e.target;
    if(name==='position'){ui.position=value;ui.shown=16;filter();return;}
    if(!Object.hasOwn(options,name))return;
    options[name]=name==='style'?value:Number(value);
    options.slot=Math.min(options.slot,options.count);
    render('[name="'+name+'"]');
  });
  dialog.addEventListener('click',e=>{
    const b=e.target.closest('button[data-practice]');
    if(!b||!dialog.contains(b))return;
    const {practice:act,id}=b.dataset;
    if(act==='exit')return dialog.close();
    if(act==='more'){ui.shown+=16;filter();return;}
    if(act==='clear'){clear();render('input');return;}
    if(['players','roster','history'].includes(act)){
      ui.tab=act;render('[data-practice="'+act+'"]');return;
    }
    if(act==='reset'){
      if(next(draft)&&!confirm('Discard the picks in this practice draft?'))return;
      clear();state.draft=null;render('select');return;
    }
    if(act==='finish'&&!confirm('Draft the remaining players automatically for this practice?'))return;
    if(act==='start'){state.draft=draft;simulateOpponents(draft);}
    if(act==='pick'||act==='auto')practicePick(draft,id);
    if(act==='finish')while(next(draft))practicePick(draft);
    if(act==='undo')undoPracticePick(draft);
    clear();
    if(!next(draft))ui.tab='roster';
    render('.pr-status');
  });
  dialog.addEventListener('close',()=>{
    if(practice===state){
      for(const b of document.querySelectorAll('button[data-act="practice"]'))b.textContent=practiceLabel(g);
    }
  });
  render();
  document.body.append(dialog);
  return state;
}

export function openPractice(g,seat){
  syncPractice(g,seat);
  if(!active(g,seat))return;
  if(!practice){
    // No saved seats, contact details, scores, claim history or private bids.
    const {config,field,alive,byes,round,phase,players,label,poolVersion,createdAt,finalists}=g;
    practice=makePractice({config,field,alive,byes,round,phase,players,label,poolVersion,createdAt,finalists,
      teams:g.teams?.map(({seat,number,keepers})=>({seat,number,keepers})),
      draftPlans:{[field?'playoff':'opening']:draftPlan(g)}},seat);
  }
  practice.dialog.showModal();
}
