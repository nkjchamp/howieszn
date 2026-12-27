// Temporary playtest only. Use the NFL pilot's actual seat rotation and opponent draw.
import { fixtureSeats, defaultBracketOrder } from '../../packages/domain/src/fixtures.ts';
import { draftTeamIdAt, draftSeatIndex } from '../../packages/domain/src/draftLayout.ts';
import { players, eligible, standings, opponent, ranked } from './field.mjs';

function check(ok,why='That move is unavailable. Refresh the room and try again.') {
  if(!ok) throw Error(why);
}
function number(n,low,high) {
  check(Number.isInteger(n) && n>=low && n<=high,'Check the league settings.');
  return n;
}
const seats = n => Array.from({length:n},(_,i)=>i);
const nameOK = name => {
  check(typeof name==='string' && name.trim() && name.length<=32 && !/[\u0000-\u001f\u007f]/.test(name),'Use a name of 1–32 characters.');
  return name.trim();
};
export function createGame(config={},name='Coach') {
  check(config && typeof config==='object');
  const {count=7, advance=4, week=17, size=6, method='points', format='team', style='snake'}=config;
  number(count,2,32); number(week,1,18); number(size,4,8);
  check([2,4,8,16].includes(advance) && advance<=count,'Choose a playoff field no larger than your league.');
  check(['points','record'].includes(method) && ['team','pool'].includes(format) && ['snake','linear'].includes(style));
  const managers=seats(count).map(i=>({name:'Bot '+(i+1),bot:true,roster:[],line:[],w:0,l:0,t:0,best:0,total:0}));
  const g={config:{count,advance,week,size,method,format,style},managers,week,phase:'lobby',
    weeks:[],picks:[],turns:[],finalists:[],teams:[],round:0,draw:[],history:[],seed:Math.floor(Math.random()*1e7)};
  return joinGame(g,name);
}
export function joinGame(game,name){
  check(game.phase==='lobby','This draft has started.');
  name=nameOK(name);
  const g=structuredClone(game), seat=g.managers.find(m=>m.bot);
  check(seat,'The league is full.');
  check(!g.managers.some(m=>!m.bot && m.name.toLowerCase()===name.toLowerCase()),'This name is already in the league.');
  seat.bot=false; seat.name=name;
  return g;
}
function suggest(g,t,count) {
  t.line=t.roster.filter(id=>eligible(g,id)).sort((a,b)=>a-b).slice(0,count);
}
function pick(g,id) {
  const turn=g.turns[g.picks.length];
  check(turn && g.available.includes(id),'This player is no longer available.');
  const holder=turn.team===undefined ? g.managers[turn.seat] : g.teams[turn.team];
  holder.roster.push(id);
  g.available.splice(g.available.indexOf(id),1);
  g.picks.push({...turn,id});
}
function completeTurns(g,all=false) {
  while(g.picks.length<g.turns.length){
    const turn=g.turns[g.picks.length];
    if(!all && !g.managers[turn.seat].bot) return;
    pick(g,g.available[0]);
  }
  g.available=[];
  if(g.phase==='draft'){
    g.managers.forEach(m=>suggest(g,m,4));
    g.phase='week';
  }else{
    g.phase='playoff';
    g.teams.forEach(t=>suggest(g,t,6));
  }
}
function start(g){
  g.phase='draft';
  const {count,size,style}=g.config;
  g.turns=seats(count*size).map(i=>({seat:draftSeatIndex(i,count,style),round:Math.floor(i/count)+1}));
  g.available=ranked(g);
  completeTurns(g);
}

// Seeded rehearsal scores in tenths. Once a week closes its published lineups stay frozen.
function noise(g,n) {
  let x=Math.imul(g.seed+n,0x9e3779b1);
  x=Math.imul(x^(x>>>16),0x45d9f3b);
  return (x^(x>>>16))>>>0;
}
function score(g,t,period){
  const points=t.line.map(id=>eligible(g,id) ? Math.max(0,players[id].projection*10 + (noise(g,period*1000+id)%201)-100) : 0);
  return {line:[...t.line], points, total:points.reduce((s,p)=>s+p,0)};
}
function advanceWeek(g) {
  const results=g.managers.map(m=>score(g,m,g.week));
  for(const [i,m] of g.managers.entries()){
    const them=opponent(g,i,g.week), n=results[i].total;
    if(them!==null) m[n===results[them].total?'t':n>results[them].total?'w':'l']++;
    m.total+=n; m.best=Math.max(m.best,n);
  }
  g.weeks.push({week:g.week,results});
  if(g.week<18){g.week++;return;}
  g.phase='cut';
  const {advance}=g.config;
  g.finalists=standings(g).slice(0,advance).map(m=>m.seat);
  // Eight clinched clubs, six bubble clubs and two first-round byes.
  const shuffle=(list,n)=>list.sort((a,b)=>noise(g,n+a)-noise(g,n+b));
  g.field=[...shuffle(seats(8),50000),...shuffle(seats(16).map(i=>i+8),51000).slice(0,6)];
  g.alive=[...g.field];
  const base=fixtureSeats(advance);
  g.teams=base.teams.map((t,i)=>({seat:g.finalists[i%advance],number:Math.floor(i/advance)+1,
    roster:[],line:[],keepers:[],out:false,inherited:[]}));
  g.draw=defaultBracketOrder(base).map(id=>base.teams.findIndex(t=>t.id===id));
  g.released=[];
  for(const [i,m] of g.managers.entries()){
    const owned=g.teams.filter(t=>t.seat===i);
    if(!owned.length){g.released.push(...m.roster);continue;}
    m.roster.forEach((id,j)=>owned[j%owned.length].keepers.push(id));
  }
}
function supplemental(g) {
  const {advance,format,style}=g.config;
  const pooled=format==='pool';
  const base=fixtureSeats(advance);
  const layout={...base,rules:{benchSpots:2,draftStyle:style,draftDestination:pooled?'pool':'team',benchAllocation:'team'}};
  g.openingPicks=g.picks;
  g.turns=[];g.picks=[];g.reserved=[];
  for(const t of g.teams) t.roster=t.keepers.slice();
  const held=new Set(g.teams.flatMap(t=>t.roster));
  g.available=ranked(g).filter(id=>!held.has(id));
  // Reserve the last turns of the chosen team or the manager's single column.
  const remaining=g.teams.map(t=>8-t.roster.length);
  const costs=g.teams.map(t=>t.keepers.slice());
  const byOwner=g.managers.map((m,i)=>g.finalists.includes(i)?m.roster.slice():[]);
  for(const index of seats(128)){
    const dest=base.teams.findIndex(t=>t.id===draftTeamIdAt(layout,index));
    const seat=g.teams[dest].seat;
    const round=Math.floor(index/(pooled?advance:16))+1;
    const item={seat,team:dest,round};
    const list=pooled?byOwner[seat]:costs[dest];
    if(pooled ? round>128/advance-g.config.size : !remaining[dest]){
      g.reserved.push({...item,id:list.shift()}); continue;
    }
    // Pooled seats rotate among open teams. Owners can rearrange before kickoff.
    if(!remaining[dest]) item.team=g.teams.findIndex((t,i)=>t.seat===seat && remaining[i]>0);
    check(remaining[item.team]>0);remaining[item.team]--;g.turns.push(item);
  }
  check(g.available.length>=g.turns.length);
  g.phase='supplemental';completeTurns(g);
}
function advanceRound(g){
  const pairs=[], winners=[];
  for(let i=0;i<g.draw.length;i+=2){
    const ids=g.draw.slice(i,i+2), scores=ids.map(id=>score(g,g.teams[id],19+g.round));
    const winner=scores[1].total>scores[0].total ? ids[1] : scores[0].total>scores[1].total ? ids[0] : Math.min(...ids);
    const loser=ids.find(id=>id!==winner), lost=g.teams[loser], won=g.teams[winner];
    const captured=lost.roster.slice();
    pairs.push({ids,scores,winner,loser,captured});
    winners.push(winner);
    won.roster.push(...captured);won.inherited.push(...captured);
    lost.roster=[];lost.line=[];lost.out=true;
  }
  g.history.push(pairs);g.draw=winners;
  if(g.round===3){g.phase='champion';g.champion=winners[0];return;}
  const byes=g.round===0 ? g.field.slice(0,2):[];
  const sides=g.alive.filter(c=>!byes.includes(c));
  g.alive=[...byes,...sides.filter((c,i)=>i%2===noise(g,66000+g.round*100+Math.floor(i/2))%2)];
  g.round++;
  for(const t of g.teams) if(!t.out) suggest(g,t,6);
}
export function applyAction(game,seat,a){
  const g=structuredClone(game);
  number(seat,0,g.managers.length-1);
  check(a && typeof a==='object' && !g.managers[seat].bot);
  const m=g.managers[seat];
  const owns=i=>Number.isInteger(i)&&g.teams[i]?.seat===seat&&!g.teams[i].out;
  const host=()=>check(seat===0,'Only the commissioner can run this step.');
  switch(a.type){
    case 'start':host();check(g.phase==='lobby');start(g);break;
    case 'pick':case 'auto':case 'finish':{
      check(['draft','supplemental'].includes(g.phase));
      if(a.type==='finish'){host();completeTurns(g,true);break;}
      check(g.turns[g.picks.length].seat===seat,'Wait for your turn.');
      pick(g,a.type==='auto'?g.available[0]:a.id);completeTurns(g);break;
    }
    case 'swap':{
      const weekly=g.phase==='week';
      check(weekly || (g.phase==='playoff' && owns(a.team)));
      const t=weekly?m:g.teams[a.team];
      check(t.roster.includes(a.id)&&eligible(g,a.id)&&!t.line.includes(a.id),'Choose an available reserve.');
      const at=t.line.indexOf(a.out);
      if(at<0){check(t.line.length<(weekly?4:6)); t.line.push(a.id);}
      else t.line[at]=a.id;
      break;
    }
    case 'move':{
      check(g.phase==='cut' && g.config.format==='team' && owns(a.from) && owns(a.to) && a.from!==a.to);
      const from=g.teams[a.from].keepers,to=g.teams[a.to].keepers;
      check(from.includes(a.id)&&to.length<8);
      from.splice(from.indexOf(a.id),1);to.push(a.id);break;
    }
    case 'trade':{
      check(g.phase==='playoff' && g.round===0 && g.config.format==='pool' && owns(a.from) && owns(a.to) && a.from!==a.to);
      const x=g.teams[a.from],y=g.teams[a.to];
      check(x.roster.includes(a.id)&&y.roster.includes(a.other));
      x.roster[x.roster.indexOf(a.id)]=a.other;
      y.roster[y.roster.indexOf(a.other)]=a.id;
      suggest(g,x,6);suggest(g,y,6);break;
    }
    case 'advance':{
      host();
      if(g.phase==='week') advanceWeek(g);
      else if(g.phase==='cut') supplemental(g);
      else if(g.phase==='playoff') advanceRound(g);
      else throw Error('Finish the current phase first.');
      break;
    }
    default:throw Error('Unknown action.');
  }
  return g;
}
