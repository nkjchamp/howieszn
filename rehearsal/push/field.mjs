// Synthetic players, clubs and scores. No live feed or real league data.
export const clubs = ('Harbor Delta Mesa Bayview Grove Canyon Valley Heights Summit River North Easton Brook Westport Ridge Haven Pines Bayou Oaks Rapids Fulton Camden Vista Lincoln Bluff Cedar Union Albany Belmont Jackson Milton Lakes').split(' ');
const first = 'Sam Cal Ty Malik Ari Otis Jay Eli Finn Max Drew Ray Cole Jayden Leon Reid Jack Brady Vince Micah Ben Don Leo Trey Sean Quinn Noel Myles Ross Kyle Wes Nico'.split(' ');
const last = 'Banks Rowe West Dale Ward Morgan Hall Chase Pine Bright Kelly Silva Park Sato Cole Norris Rios Mason Ford Law Young Gray Noble Díaz Dean Tate Miles Bowen Clark Reed Cruz Ito'.split(' ');
const positions = ['WR','RB','QB','WR','TE','RB','WR','TE','RB','WR','TE','RB'];
export const players = Array.from({ length: 384 }, (_, id) => {
  const depth = Math.floor(id / 32), club = (id * 19 + depth * 7) % 32;
  return {id, name: first[(club + depth * 5) % 32] + ' ' + last[(club + depth * 2) % 32],
    pos:positions[depth], club, projection: 19 - Math.floor(id / 27)};
});
export const rounds = ['Wild Card','Divisional','Conference','Super Bowl'];
export function status(game, id) {
  const club = players[id].club;
  if (!game.field) return club < 8 ? 'Clinched' : club < 24 ? 'Bubble' : 'Out of playoffs';
  if (!game.field.includes(club)) return 'Missed playoffs';
  if (!game.alive.includes(club)) return 'Eliminated';
  if (game.round === 0 && game.field.slice(0, 2).includes(club)) return 'Bye';
  return 'Active';
}
export function eligible(g,id) {
  return !g.field || status(g,id)==='Active';
}
export function ranked(g) {
  return players.filter(p=>!g.field || g.field.includes(p.club))
    .sort((a,b)=> (b.projection+bonus(b))-(a.projection+bonus(a)) || a.id-b.id)
    .map(p=>p.id);
  function bonus(p){ return g.field ? 0 : p.club<8 ? 3 : p.club<24 ? 1 : -2; }
}
export function standings(g) {
  const pct = m => (m.w + 0.5*m.t)/(m.w + m.l + m.t) || (m.w + m.l + m.t ? 0 : .5);
  return g.managers.map((m,seat)=>({ ...m,seat,pct:pct(m) })).sort((a,b)=>
    (g.config.method==='record' ? b.pct-a.pct : 0) || b.total-a.total || b.best-a.best || b.seat-a.seat);
}
export function opponent(g,seat,week){
  const n=g.managers.length;
  const size=n+(n%2), ring=Array.from({length:size},(_,i)=>i);
  for(let i=0;i<(week-g.config.week)%(size-1);i++) ring.splice(1,0,ring.pop());
  const other=ring[size-1-ring.indexOf(seat)];
  return other===n ? null : other;
}
