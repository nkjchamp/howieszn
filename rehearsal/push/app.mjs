import {players, clubs, rounds, status, standings, opponent, eligible} from './field.mjs';
const root=document.querySelector('main'), notice=document.querySelector('#notice');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(label,act,cls='',args='')=>'<button type="button" class="'+cls+'" data-act="'+act+'" '+args+'>'+label+'</button>';
const option=(v,label,sel)=>'<option value="'+v+'"'+(sel?' selected':'')+'>'+esc(label)+'</option>';
const select=(label,key,rows)=>'<label>'+label+'<select name="'+key+'">'+rows+'</select></label>';
const panel=(title,body)=>'<section>'+(title?'<h2>'+title+'</h2>':'')+body+'</section>';
const number=n=>(n/10).toFixed(1);
const small=s=>'<p class="hint">'+s+'</p>';
const flag=(s,kind='')=>'<span class="flag '+kind+'">'+s+'</span>';
const summary=(a,b)=>'<div class="row"><div>'+a+'</div><b>'+b+'</b></div>';
const pad=n=>String(n).padStart(2,'0');
const key='howie.push.room.v1';
let invite=location.hash.slice(1);
let current=null, credential='', view='play', filter='',search='',limit=16, pending=false, checking=false;
let g,me,host,own,c,teamChoice=-1,flash,seq=0;
try{credential=localStorage.getItem(key)||''}catch{}
function toast(s,error=false){
  clearTimeout(flash);notice.className=error?'bad':'';notice.textContent=s;
  if(s) flash=setTimeout(()=>notice.textContent='',error?8000:3300);
}
function manager(i){return esc(g.managers[i].name)}
function team(i){const t=g.teams[i];return manager(t.seat)+(c.advance<16?' · '+pad(t.number):'')}
function hero(kicker,title,sub){
  return '<div class="hero"><div class="eyebrow">'+kicker+'</div><h1>'+title+'</h1><p>'+sub+'</p></div>';
}
function setup(){
  const joining=!!invite;
  const choices=(min,max,n,label)=>Array.from({length:max-min+1},(_,i)=>option(i+min,label(i+min),i+min===n)).join('');
  root.innerHTML=hero('HOWIE SZN &nbsp; / &nbsp; PLAYOFF PUSH',joining?'Join the league':'Two drafts.<br>One champion.',joining?
    'Play through the regular season and fight for a spot in the playoff draft.':'Pick a starting week. Survive the cut. Bring your players into January and absorb rivals on the way to the title.')+
    '<form id="room">'+panel(joining?'Your invitation':'Start a rehearsal',
    '<label>Manager nickname<input required maxlength="32" name="name" autocomplete="off" placeholder="Your name"></label>'+
    (joining?'': '<div class="grid">'+select('First week','week',choices(1,18,17,v=>'Week '+v))+
    select('Managers','count',choices(2,32,7,v=>v))+
    select('Advance','advance',[2,4,8,16].map(v=>option(v,'Top '+v,v===4)).join(''))+
    select('Roster size','size',choices(4,8,6,v=>v+' players'))+'</div>'+
    '<div class="call" id="math"></div>'+
    '<details><summary>Commissioner settings</summary>'+
    select('Qualification','method',option('points','Total starter points',true)+option('record','Head-to-head record'))+
    select('Playoff draft','format',option('team','Pick for individual teams',true)+option('pool','Pool picks, then arrange teams'))+
    select('Draft order','style',option('snake','Snake',true)+option('linear','Linear'))+
    '<p>Four starters in qualifying. Six starters and two reserves per playoff team. All positions are flexible. A club missing the playoffs costs you a spot and scores zero.</p></details>')+
    '<button class="primary wide" type="submit">'+(joining?'Join room':'Create room')+' &rarr;</button>'+
    small(joining?'Ask the host to wait for you before starting. Joining switches this browser to the new room.':'Share a private invite or start by yourself. Simulated managers fill the empty seats. Allow about 10 minutes for a quick run.'))+'</form>'+
    (joining?'<a href="/" class="link">Back to home</a>':'');
  if(!joining) refreshMath();
}
function refreshMath(){
  const form=document.querySelector('#room');
  if(!form||invite) return;
  const {count,advance,size,week,method}=form.elements;
  for(const o of advance.options)o.disabled=Number(o.value)>Number(count.value);
  if(+advance.value>+count.value)advance.value=Array.from(advance.options).filter(o=>!o.disabled).at(-1).value;
  const weeks=19-Number(week.value),n=+advance.value, spots=128/n-Number(size.value);
  document.querySelector('#math').innerHTML='<b>'+weeks+' week'+(weeks===1?'':'s')+' to qualify · '+(16/n)+' playoff team'+(n===16?'':'s')+' each</b><br>'+
    (spots?size.value+' keepers + '+spots+' new picks per finalist.':'All slots filled. Reduce roster size for a playoff draft.')+
    (method.value==='record'&&weeks<Number(count.value)-1?'<br>Short schedule. Total points gives everyone the same number of scoring weeks.':'');
}
function rules(){
  return '<details class="card"><summary>League rules &amp; tiebreakers</summary><p>Week '+c.week+' through 18 · '+c.count+' managers · '+c.style+' draft. Start four players of any position. Higher projections usually score more. The commissioner locks everyone’s starters when scoring a week.</p>'+
    '<p>Top '+c.advance+' by '+(c.method==='points'?'total points. Weekly matchups count toward your record only.':'win percentage, then total points. A tie counts as half a win. Byes are excluded. Before your first game you start at .500.')+
    ' Ties go to best week, then the later opening draft seat.</p><p>Keep all '+c.size+' players. Only players from the 14 qualifying clubs can be drafted in January. Eight clubs have clinched. Six of the 16 bubble clubs advance. Two clubs have a first-round bye. Inactive players stay on your roster and score zero.</p>'+
    '<p>16 teams · eight slots each · six flexible starters. Keepers use the last turns '+(c.format==='pool'?'for each manager. After the draft you can swap players between your teams until Wild Card kickoff.':'on their assigned team. You can move them at the cut.')+'</p>'+
    '<p>Higher score wins. An exact playoff tie goes to the earlier playoff draft seat. Winners take the entire losing roster. Suggested starters update after each round. All results are simulated.</p></details>';
}
function lobby(){
  const n=g.managers.filter(m=>!m.bot).length;
  const url=location.origin+'/#'+current.invite;
  return panel('Your draft room',summary('<b>'+n+' of '+c.count+' joined</b>',flag('Week '+c.week))+
    g.managers.filter(m=>!m.bot).map((m,i)=>summary(manager(i),i===0?'Commissioner':i===me?'You':'Ready')).join('')+
    (host?'<div class="call">Invite friends before you start. Anyone with this link can claim an open seat.</div>'+
    '<label>Private invite<input readonly id="invite" value="'+esc(url)+'"></label><div class="buttons">'+button('Copy invite','copy')+(navigator.share?button('Share','share'):'')+'</div>'+
    button('Start draft','start','primary wide')+small('Remaining spots go to bots. Invites close at the first pick. The host can finish both drafts automatically.') :
    small('Waiting for the commissioner to start. This room updates automatically.')));
}
function player(id,detail=''){
  const p=players[id], tag=status(g,id);
  return '<div class="identity"><b>'+esc(p.name)+'</b><small>'+p.pos+' · '+clubs[p.club]+' · '+p.projection+' proj.</small>'+
    (detail?'<small>'+detail+'</small>':'')+'</div>'+flag(tag,tag==='Active'||tag==='Clinched'?'green':tag==='Bubble'||tag==='Bye'?'gold':'');
}
function candidates(){
  return g.available.filter(id=>{
    const p=players[id];return (!filter||p.pos===filter)&&(!search||(p.name+' '+clubs[p.club]).toLowerCase().includes(search.toLowerCase()));
  });
}
function pool(){
  const ids=candidates(), mine=g.turns[g.picks.length].seat===me;
  return ids.slice(0,limit).map(id=>'<div class="row athlete">'+player(id,g.released?.includes(id)?'Released at the cut':'')+
    (mine?button('Pick','pick','mini','data-id="'+id+'" aria-label="Draft '+players[id].name+'"'):'')+'</div>').join('')+
    (ids.length>limit?button('Show more','more','wide'):ids.length?'':small('No players match. Try another position or name.'));
}
function draft(){
  const i=g.picks.length,t=g.turns[i], mine=t.seat===me;
  return panel(mine?'You’re on the clock':'Waiting for '+manager(t.seat),
    '<progress value="'+i+'" max="'+g.turns.length+'"></progress>'+
    summary('Pick '+(i+1)+' of '+g.turns.length,'Round '+t.round)+
    (t.team!==undefined?small(c.format==='team'?'Drafting for '+team(t.team):'One pool per manager. Arrange teams after drafting.'):'')+
    '<div class="buttons">'+(mine?button('Best available','auto','primary'):'')+(host?button('Finish draft','finish'):'')+'</div>'+
    '<details><summary>Recent picks</summary>'+g.picks.slice(-12).reverse().map(p=>summary(players[p.id].name,manager(p.seat))).join('')+'</details>')+
    panel('Available players','<div class="filters"><input aria-label="Filter by player or club" id="search" type="search" placeholder="Find player or club" value="'+esc(search)+'"><select aria-label="Filter by position" id="position">'+['','QB','WR','RB','TE'].map(p=>option(p,p||'All',p===filter)).join('')+'</select></div><div id="pool">'+pool()+'</div>');
}

function table(){
  const a=standings(g), ready=g.weeks.length>0, useWins=c.method==='record';
  const pos=a.findIndex(m=>m.seat===me), gap=a[c.advance-1].total-a[pos].total;
  let subtitle=ready?(g.field?'Final standings':'Through Week '+(g.week-1)):'Scoring begins in Week '+c.week;
  if(ready&&pos>=c.advance&&!useWins&&gap>0)subtitle+=' · '+number(gap)+' pts behind the cut';
  return panel('Race for the top '+c.advance,small(subtitle)+
    '<table><thead><tr><th>#</th><th>Manager</th><th>W–L–T</th><th>Points</th></tr></thead><tbody>'+
    (ready?a:g.managers.map((m,seat)=>({...m,seat}))).map((m,i)=>
      (ready&&i===c.advance?'<tr class="cut"><td colspan="4">Playoff cut</td></tr>':'')+
      '<tr class="'+(m.seat===me?'me':'')+'"><td>'+(ready?i+1:'–')+'</td><td>'+manager(m.seat)+(m.seat===me?' · You':'')+'</td><td>'+m.w+'–'+m.l+'–'+m.t+'</td><td>'+number(m.total)+'</td></tr>').join('')+
    '</tbody></table>'+small('Ranked by '+(useWins?'head-to-head record, then starter points.':'total starter points. Weekly rivals play for bragging rights.')))+
    g.weeks.slice().reverse().map(w=>{
      const vs=opponent(g,me,w.week);
      return '<details class="card"><summary>Week '+w.week+' · '+(vs===null?'Bye · '+number(w.results[me].total):number(w.results[me].total)+' vs '+manager(vs)+' '+number(w.results[vs].total))+'</summary>'+
        w.results.map((r,i)=>'<details><summary>'+manager(i)+' · '+number(r.total)+'</summary>'+r.line.map((id,j)=>summary(players[id].name,number(r.points[j]))).join('')+'</details>').join('')+'</details>';
    }).join('');
}
function lineup(t,index){
  const extra=t.roster.filter(id=>!t.line.includes(id));
  const full=t.line.length===(g.field?6:4);
  const row=(id,sub)=>{
    const swap=sub&&eligible(g,id)&&(!g.field||t.seat===me);
    const select=sub&&swap&&full?'<label>Replace<select aria-label="Starter to replace">'+t.line.map(p=>option(p,players[p].name,false)).join('')+'</select></label>':'';
    const what=t.inherited?.includes(id)?'Absorbed':t.keepers?.includes(id)?'Keeper':'';
    return '<div class="roster"><div class="row athlete">'+player(id,what)+'</div>'+
      (swap?'<div class="swap">'+select+button('Start','swap','mini','data-id="'+id+'" data-team="'+index+'"')+'</div>':'')+'</div>';
  };
  return '<h3>Starters · '+t.line.length+' of '+(g.field?6:4)+'</h3>'+t.line.map(id=>row(id,false)).join('')+
    (extra.length?'<h3>Reserves</h3>'+extra.map(id=>row(id,true)).join(''):'')+
    (!full?small('Open slots score zero. Players on a bye can return next round.'):'');
}
function advance(label){
  return host?button(label+' &rarr;','advance','primary wide'):small('The commissioner advances the room. Scores and picks refresh automatically.');
}
function week(){
  const rival=opponent(g,me,g.week), last=g.weeks.at(-1);
  return panel('Week '+g.week+(rival===null?' · Bye':' vs '+manager(rival)),
    (last?summary('You scored in Week '+last.week,number(last.results[me].total)+' pts'):'')+
    small('Your four starters score even on a bye. Club labels show projected January availability.')+
    lineup(own,-1)+advance('Score Week '+g.week)) + table();
}
function keepers(){
  const mine=g.finalists.includes(me), per=128/c.advance-c.size;
  const eligibleCount=g.released.filter(id=>g.field.includes(players[id].club)).length;
  let info=summary('Players released',g.released.length)+summary('Released and eligible',eligibleCount)+summary('New picks per finalist',per);
  if(mine)info+=small('You keep all '+c.size+' players. '+own.roster.filter(id=>!g.field.includes(players[id].club)).length+' missed the playoffs. Those players occupy a slot and score zero.');
  const choice=g.teams.map((t,i)=>({...t,i})).filter(t=>t.seat===me);
  let body=panel(mine?'You made the cut':'Your season is complete',
    small(mine?(per?'Review your keepers before the playoff draft.':'All playoff seats are filled by keepers.'):host?'You can still run the draft and playoffs as commissioner.':'Follow the remaining teams through the Super Bowl.')+info+
    advance(per?'Start playoff draft':'Open Wild Card'));
  if(mine)body+=panel('Your keepers',small(c.format==='team'?'Each keeper costs the last available pick on its team.':'Your keepers use your final '+c.size+' turns. You can rearrange teams before the first game.')+
    choice.map(t=>'<h3>'+team(t.i)+' · '+t.keepers.length+' / 8</h3>'+t.keepers.map(id=>{
      const alts=choice.filter(other=>other.i!==t.i&&other.keepers.length<8);
      return '<div class="roster"><div class="row athlete">'+player(id)+'</div>'+
      (c.format==='team'&&alts.length?'<div class="swap"><label>Destination<select>'+alts.map(o=>option(o.i,'Team '+o.number)).join('')+'</select></label>'+
      button('Move','move','mini','data-id="'+id+'" data-team="'+t.i+'"')+'</div>':'')+'</div>';
    }).join('')).join(''));
  return body+table()+panel('Playoff field',small('The first two clubs have Wild Card byes.')+g.field.map((id,i)=>flag(clubs[id],i<2?'gold':'green')).join(' '));
}
function games(){
  return g.draw.flatMap((id,i)=>i%2?[]:[summary(team(id),'vs '+team(g.draw[i+1]))]).join('');
}
function playoffs(){
  const seats=g.draw.filter(i=>g.teams[i].seat===me);
  if(!seats.includes(teamChoice))teamChoice=seats[0]??-1;
  const t=g.teams[teamChoice];
  const options=seats.map(i=>'<option value="'+i+'" '+(teamChoice===i?'selected':'')+'>'+team(i)+'</option>').join('');
  let body=panel(rounds[g.round],small(seats.length?seats.length+' of your teams are still alive. Set each lineup before scoring.':'You’re following the remaining teams.')+
      (g.history.length?'<details><summary>Last round &amp; transfers</summary>'+results(g.round-1)+'</details>':'')+
      games()+advance('Score '+rounds[g.round]));
  if(t){
    const others=seats.filter(i=>i!==teamChoice);
    const trade=c.format==='pool'&&!g.round&&others.length?
      '<details><summary>Arrange pooled players</summary><p>Swap two players between your teams and restore suggested starters on both.</p>'+
       select('Send','send',t.roster.map(id=>option(id,players[id].name)).join(''))+
       select('Receive','receive',others.flatMap(i=>g.teams[i].roster.map(id=>option(i+'/'+id,'Team '+g.teams[i].number+' · '+players[id].name))).join(''))+
       button('Swap players','trade','wide')+'</details>':'';
    body+=panel('My teams','<label>Team<select id="team">'+options+'</select></label>'+trade+lineup(t,teamChoice));
  }
  return body;
}
function results(round){
  return g.history[round].map(({ids,winner,loser,captured,scores})=>'<details><summary>'+team(winner)+' won · '+number(scores[ids.indexOf(winner)].total)+' – '+number(scores[ids.indexOf(loser)].total)+'</summary>'+
    scores.map((r,i)=>'<h3>'+team(ids[i])+' · '+number(r.total)+'</h3>'+r.line.map((id,j)=>summary(players[id].name,number(r.points[j]))).join('')).join('')+
    (scores[0].total===scores[1].total?small('Tied. Earlier playoff draft seat wins.'):'')+
    '<h3>Absorbed from '+team(loser)+'</h3><p>'+captured.map(id=>players[id].name).join(', ')+'</p></details>').join('');
}
function recap(){
  return (g.phase==='champion'?panel('Road to the title',g.history.map((pairs,r)=>{
    const m=pairs.find(p=>p.winner===g.champion);
    const i=m.ids.indexOf(g.champion),line=m.scores[i];
    const inherited=line.line.reduce((sum,id,j)=>sum+(g.teams[g.champion].inherited.includes(id)?line.points[j]:0),0);
    return summary('<b>'+rounds[r]+'</b><small>vs '+team(m.loser)+' · '+number(inherited)+' inherited pts</small>',
      number(line.total)+' – '+number(m.scores[1-i].total));
  }).join('')):'')+g.history.map((pairs,i)=>panel(rounds[i],results(i))).reverse().join('')+
    (!g.history.length?small('Playoff results will appear here.'):'');
}
function myDraft(){
  const list=(picks)=>picks.filter(p=>p.seat===me).map(p=>summary(players[p.id].name,
    (p.team!==undefined&&c.format==='team'?'Team '+g.teams[p.team].number+' · ':'')+'Rd '+p.round)).join('')||small('No selections yet.');
  return (g.openingPicks?panel('My playoff picks',list(g.picks)+'<h3>Keepers</h3>'+list(g.reserved)):'')+
    panel('My first draft',list(g.openingPicks||g.picks));
}
function render(){
  if(!current){setup();return;}
  g=current.game;me=current.seat;host=me===0;own=g.managers[me];c=g.config;
  const row={lobby:'Playoff Push',draft:'Opening draft',week:'Week '+g.week,cut:'The cut',supplemental:'Playoff draft',playoff:rounds[g.round],champion:'Champion'};
  const title=g.phase==='champion'?team(g.champion):row[g.phase];
  const labels={lobby:'Set your field',draft:'Draft 1 of 2',week:'Qualifying',cut:'Week 18 final',supplemental:'Draft 2 of 2',playoff:'NFL playoffs',champion:'League champion'};
  const nav=g.phase==='lobby'?'':'<nav>'+[['play','Game'],['draft','My picks'],['race','Standings'],['recap','Playoffs']].map(([v,label])=>button(label,v,view===v?'active':'')).join('')+'</nav>';
  const action={lobby,draft,week,cut:keepers,supplemental:draft,playoff:playoffs,champion:recap};
  root.innerHTML=hero(labels[g.phase],title,manager(me)+(host?' · Commissioner':'')+' &nbsp;/&nbsp; '+c.count+' managers · Top '+c.advance+' advance')+
    nav+(view==='play'?action[g.phase]():view==='draft'?myDraft():view==='race'?table():recap())+
    rules()+'<div class="buttons end">'+button('Refresh','refresh','quiet')+button('Leave room','leave','quiet')+'</div>';
}

function save(token){
  credential=token;
  try{if(token)localStorage.setItem(key,token);else localStorage.removeItem(key);}
  catch{toast('Browser storage blocked. Keep this tab open to stay in the room.',true)}
}
async function request(route,body={},silent=false){
  if(pending||silent&&checking)return;
  const stamp=++seq;
  if(silent) checking=true;
  else { pending=true;root.setAttribute('aria-busy','true'); }
  try{
    const headers={'Content-Type':'application/json'};
    if(credential&&(route==='act'||route==='state'))headers.Authorization='Bearer '+credential;
    const r=await fetch('/api/'+route,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store',referrerPolicy:'same-origin',signal:AbortSignal.timeout(20000)});
    const data=await r.json();
    if(stamp!==seq)return;
    if(!r.ok){
      if(r.status===404&&(route==='state'||route==='act')){save('');current=null;setup();}
      if(r.status===409&&route==='act')setTimeout(()=>request('state'),50);
      toast(data.error||'Could not save that action.',true);return;
    }
    if(data.token){save(data.token);invite='';history.replaceState(null,'','/');}
    if(silent&&current&&current.revision===data.revision)return;
    const change=!current||current.game.phase!==data.game.phase||current.game.round!==data.game.round||current.game.week!==data.game.week;
    current=data;
    if(change){view='play';teamChoice=-1;}
    if(change||route==='act'){search='';filter='';limit=16;}
    render();
    if(change||route==='act'&&['pick','auto'].includes(body.action?.type))window.scrollTo(0,0);
    if(!silent)toast('');
  }catch(err){
    if(stamp!==seq)return;
    if(!current&&!invite&&credential){
      root.innerHTML=panel('Reconnect to your room',small('Your saved seat is still on this device.')+button('Try again','refresh','primary')+button('Leave room','leave','quiet'));
    }
    if(!silent)toast('Connection interrupted. Refresh to check what saved.',true);
  }finally{
    if(silent)checking=false;
    else{pending=false;root.removeAttribute('aria-busy');}
  }
}
root.addEventListener('submit',e=>{
  e.preventDefault();
  const data=Object.fromEntries(new FormData(e.target));
  const {name,...config}=data;
  if(invite) request('join',{invite,name});
  else{
    for(const k of ['week','count','advance','size'])config[k]=Number(config[k]);
    request('create',{name,config});
  }
});
root.addEventListener('change',e=>{
  if(!current)refreshMath();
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
  if(['play','draft','race','recap'].includes(type)){view=type;render();return;}
  if(type==='refresh'){request('state');return;}
  if(type==='leave'){
    if(confirm('Leave this practice room? This device will forget your seat. Other managers can stay, but only the original host can run the game.')){
      save('');location.replace('/');
    }return;
  }
  if(type==='copy'||type==='share'){
    const field=document.querySelector('#invite');
    try{if(type==='share')await navigator.share({url:field.value,title:'Howie SZN · Playoff Push'});
      else {await navigator.clipboard.writeText(field.value);toast('Invite copied. Share privately.');}}
    catch(error){if(error.name!=='AbortError'){field.select();toast('Select and copy the invitation link.');}}
    return;
  }
  if(type==='more'){limit+=20;document.querySelector('#pool').innerHTML=pool();return;}
  const action={type};
  if(type==='pick') action.id=Number(b.dataset.id);
  if(type==='move'||type==='swap'){
    const sel=b.closest('.swap').querySelector('select');
    const team=Number(b.dataset.team);
    action.id=Number(b.dataset.id);
    if(type==='swap'){action.team=team;if(sel)action.out=Number(sel.value);}
    else {action.from=team;action.to=Number(sel.value);}
  }
  if(type==='trade'){
    const [to,other]=document.querySelector('[name=receive]').value.split('/').map(Number);
    Object.assign(action,{to,other,id:Number(document.querySelector('[name=send]').value),from:teamChoice});
  }
  if(type==='start'&&!confirm('Close invitations and fill all remaining seats with simulated managers?'))return;
  if(type==='finish'&&!confirm('Autopick every remaining turn for all managers in this draft?'))return;
  if(type==='advance'&&!confirm(g.phase==='cut'?'Lock every keeper and proceed to the playoff bracket?':'Lock everyone’s starters and simulate this round?'))return;
  await request('act',{revision:current.revision,action});
});
function tick(){if(current&&!document.hidden&&g.phase!=='champion')request('state',{},true)}
window.addEventListener('hashchange',()=>location.reload());
document.addEventListener('visibilitychange',tick);
setInterval(tick,4500);
if(!invite&&credential)request('state');else setup();
