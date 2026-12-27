// The same schedule and lineup rules run on both sides of the draft room.
export const rounds=['Wild Card','Divisional','Conference','Super Bowl'];
export function eligible(g,id){
  const p=g.players[id];
  return !!p && (!g.field || (g.alive.includes(p.team) && !(g.round===0 && g.byes.includes(p.team))));
}
export function period(g){
  return g.field ? 19+g.round : g.week;
}
export function schedule(g,id){
  const club=g.players[id]?.team;
  return g.live?.games?.find(s=>s.home===club||s.away===club);
}
export function locked(g,id,now){
  const match=schedule(g,id);
  return !match || match.status!=='scheduled' || match.startsAt<=now;
}
export function kickoff(games){
  return games?.length ? Math.min(...games.map(s=>s.startsAt)) : null;
}
export function ranked(g){
  return Object.values(g.players).filter(p=>!g.field||g.field.includes(p.team))
    .sort((a,b)=>Number(a.inactive)-Number(b.inactive)||a.rank-b.rank||a.id.localeCompare(b.id))
    .map(p=>p.id);
}
export function pointValue(g,id){
  if(!eligible(g,id))return 0;
  const match=schedule(g,id);
  if(!match||match.status==='scheduled') return null;
  const value=g.live?.points?.[id];
  if(Number.isFinite(value))return Math.round(value*100);
  return match.complete ? 0 : null;
}
export function lineScore(g,t){
  const points=t.line.map(id=>pointValue(g,id));
  return {line:t.line.slice(),points,total:points.reduce((s,p)=>s+(p??0),0)};
}
export function withLive(g){
  if(g.phase!=='week'||!g.live?.games?.some(x=>x.status!=='scheduled'))return g;
  const managers=g.managers.map(m=>({...m})), scores=managers.map(m=>lineScore(g,m));
  tally({...g,managers},scores);
  return {...g,managers};
}
export function tally(g,scores){
  for(const [i,m] of g.managers.entries()){
    const them=opponent(g,i,g.week), n=scores[i].total;
    if(them!==null)m[n===scores[them].total?'t':n>scores[them].total?'w':'l']++;
    m.total+=n; m.best=m.best===null?n:Math.max(m.best,n);
  }
}
export function standings(g) {
  const pct = m => (m.w + 0.5*m.t)/(m.w + m.l + m.t) || (m.w + m.l + m.t ? 0 : .5);
  return g.managers.map((m,seat)=>({ ...m,seat,pct:pct(m) })).sort((a,b)=>
    (g.config.method==='record' ? b.pct-a.pct : 0) || b.total-a.total || (b.best??0)-(a.best??0) || b.seat-a.seat);
}
export function opponent(g,seat,week){
  const n=g.managers.length;
  const size=n+(n%2), ring=Array.from({length:size},(_,i)=>i);
  for(let i=0;i<(week-g.config.week)%(size-1);i++) ring.splice(1,0,ring.pop());
  const other=ring[size-1-ring.indexOf(seat)];
  return other===n ? null : other;
}

export const managerLimit=32;
export const playoffCuts=[2,4,8,16];

// Size for any 14 qualifying clubs, even before the field is confirmed.
export function playoffCapacity(players){
  const teams=new Map();
  for(const p of Object.values(players))teams.set(p.team,(teams.get(p.team)||0)+1);
  return Math.floor([...teams.values()].sort((a,b)=>a-b).slice(0,14).reduce((n,x)=>n+x,0)/16);
}

// Lobby seat numbers also identify the saved credentials. Only the unclaimed
// suffix can be dropped. Keep all historical seats once a draft has started.
export function lobbyMembers(game) {
  if(game.phase!=='lobby')return game.managers;
  const first=game.managers.findIndex(m=>m.bot);
  if(first<0)return game.managers;
  if(game.managers.slice(first).some(m=>!m.bot))throw Error('Inconsistent lobby seats.');
  return game.managers.slice(0,first);
}
