// Playoff Push uses Classic's section layout, team markers and shared bracket.css.
// Only the five section buttons are interactive at overview scale.
import {playoffBracket} from './bracket.mjs';
import {rounds,playoffDraftOrder} from './field.mjs';
import {playoffOrderLabel} from './draft-room.mjs';

const sections=['A','B','C','D','final'];
const label=s=>s==='final'?'Final four':'Section '+s;
const title=m=>rounds[m.round]+(m.round===3?'':' '+(m.index+1));
const key=m=>m.round+'-'+m.index;
const routes=m=>' data-act="bracket-match" data-id="'+key(m)+'" data-game="'+key(m)+'"';
const wires=path=>'<svg class="bt-wires" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="'+path+'"/></svg>';
const cup='<svg viewBox="0 0 96 62" fill="none"><defs><path id="bp-leaf" d="M0 0Q-9 -3 -8 -12Q0 -10 0 0" fill="currentColor"/>'+
  '<g id="bp-sprig"><path d="M35 55Q3 43 17 10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>'+
  [[16,16,55],[13,27,16],[15,37,-10],[20,46,-30],[29,52,-49]].map(([x,y,a])=>
    '<use href="#bp-leaf" transform="translate('+x+' '+y+') rotate('+a+')"/>').join('')+
  '</g></defs><use href="#bp-sprig"/><use href="#bp-sprig" transform="translate(96 0) scale(-1 1)"/></svg>';

export function matchSection(game){
  const [round,index]=game.split('-').map(Number);
  return round>=2?'final':sections[round?index:Math.floor(index/2)];
}

function sectionGames(draw,s){
  const i=sections.indexOf(s),r=draw.rounds;
  return s==='final'?[...r[2],r[3][0]]:[r[0][2*i],r[0][2*i+1],r[1][i]];
}

function projection(g,draw){
  if(!draw.projected)return g.phase==='champion'?'Final':g.phase==='playoff'?
    (draw.partial?'Partial scores':!g.live?'Scores pending':rounds[g.round]):'Field set';
  if(!draw.ready)return 'Top '+g.config.advance+' qualify';
  if(draw.partial)return 'Partial scores';
  if(g.live?.games?.some(s=>s.status!=='scheduled'))return 'Week '+g.week+' standings';
  return 'Through Week '+g.weeks.at(-1).week;
}

export function renderBracket(g,me,path,{esc,manager,icon,number,lineup,canEdit}){
  const draw=playoffBracket(g);
  const {teams,projected,ready,finalists}=draw;
  const mine=t=>t?.seat===me;
  const display=t=>t.seat===null?'Seed '+t.seed:manager(t.seat);
  const full=t=>display(t)+(g.config.advance===16?'':' · Team '+t.number);
  const order=playoffDraftOrder(g,ready?finalists:Array.from({length:g.config.advance},(_,i)=>i));
  const game=path.game&&draw.rounds.flat().find(m=>key(m)===path.game);
  const section=game?matchSection(path.game):path.section;
  const status=projection(g,draw);
  const slot=(m,i)=>m.ids[i]==null?null:teams[m.ids[i]];
  const source=(m,i)=>draw.rounds[m.round-1][2*m.index+i];
  const sideName=(m,i)=>slot(m,i)?full(slot(m,i)):'Winner of '+title(source(m,i));
  const pairing=m=>sideName(m,0)+' vs '+sideName(m,1);
  const chip=(m,i,fallback='')=>{
    const t=i==='winner'?teams[m.winner]:slot(m,i);
    if(!t)return '<span class="bt-chip">'+fallback+'</span>';
    return '<span class="bt-chip" data-code="'+esc(t.code)+'" data-chars="'+Array.from(t.code).length+
      '" data-mine="'+mine(t)+'" data-out="'+(m.posted&&t.id!==m.winner)+'" title="'+full(t)+'">'+
      '<b>'+esc(t.code)+'</b>'+(ready?'<span>'+display(t)+'</span>':'')+'</span>';
  };
  function tile(s){
    const [a,b,c]=sectionGames(draw,s);
    const name=label(s);
    const more='<span class="bt-region">'+icon('zoom')+name+'</span>';
    const start='<button type="button" data-act="bracket-zoom" data-id="'+s+'" data-section="'+s+'" aria-label="Zoom into '+name+', ';
    if(s==='final'){
      return start+'Conference games and Super Bowl" class="bt-center">'+wires('M9 25H17V75H9M17 50H83M91 25H83V75H91')+
        chip(a,0,'A')+chip(a,1,'B')+chip(b,0,'C')+chip(b,1,'D')+chip(c,0)+chip(c,1)+
        '<span class="bt-medallion">'+more+'<span class="bt-cup" aria-hidden="true">'+cup+icon('trophy')+'</span>'+
        (c.posted?'<strong>'+esc(teams[c.winner].code)+'</strong>':'')+'</span></button>';
    }
    return start+pairing(a)+', '+pairing(b)+'" class="bt-quarter">'+
      wires('M17 11H33.5V32H17M33.5 21.5H50 M17 68H33.5V89H17M33.5 78.5H50 M50 21.5H66.5V78.5H50 M66.5 50H83')+
      chip(a,0)+chip(a,1)+chip(b,0)+chip(b,1)+chip(c,0)+chip(c,1)+chip(c,'winner')+more+'</button>';
  }
  function zoomCard(m){
    const rows=m.ids.map((id,i)=>{
      const t=teams[id],won=m.winner===id&&m.posted;
      if(!t)return '<span class="bt-side bt-wait">'+sideName(m,i)+'</span>';
      return '<span class="bt-side" data-mine="'+mine(t)+'" data-out="'+(m.posted&&!won)+'"><b>'+esc(t.code)+'</b>'+
        (ready?'<span>'+display(t)+'</span>':'')+
        (m.posted||m.current?'<strong>'+number(m.scores[i])+(won?'<i aria-label="Winner"></i>':'')+'</strong>':'')+'</span>';
    }).join('');
    return '<button type="button" class="bt-game"'+routes(m)+'><span class="bt-game-label">'+title(m)+icon('arrow')+'</span>'+rows+'</button>';
  }
  function toolbar(){
    const current=sections.indexOf(section);
    const move=delta=>'<button type="button" data-act="bracket-cycle" data-id="'+sections[(current+delta+5)%5]+
      '" aria-label="'+(delta<0?'Previous':'Next')+' section">'+icon('arrow')+'</button>';
    return '<div class="bt-zoom-bar"><button type="button" data-act="bracket-back" class="bt-return">'+icon('arrow')+
      (game?label(section):'Full bracket')+'</button>'+
      (game?'<select aria-label="Matchup" id="bracket-game">'+draw.rounds.flat().map(m=>'<option value="'+key(m)+'"'+(key(m)===key(game)?' selected':'')+'>'+title(m)+'</option>').join('')+'</select>':
        '<h2 tabindex="-1">'+label(section)+'</h2><div>'+move(-1)+move(1)+'</div>')+'</div>';
  }
  function board(){
    const mineCount=teams.filter(mine).length;
    const who=!ready?(g.config.advance===16?'Qualifying seed':'Seed · team number'):mineCount?'<i></i>'+(mineCount===1?'Your team':'Your '+mineCount+' teams'):
      projected?'Outside the top '+g.config.advance:'Following the field';
    const body=section?'<div class="bt-zoom" data-zoom="'+section+'">'+sectionGames(draw,section).map(zoomCard).join('')+'</div>':
      '<div class="bt-map">'+sections.map(tile).join('')+'</div>';
    return '<section class="bt-board" aria-label="'+(projected?'Projected':'Playoff')+' bracket"><div class="bt-field">'+body+'</div>'+
      '<div class="bt-legend"><span>'+who+'</span><span>'+(section?(projected?'Projected matchups':'Choose a matchup'):'Tap a section to zoom')+'</span></div></section>';
  }
  function draftList(){
    const rows=order.map((seat,i)=>{
      const seed=ready?finalists.indexOf(seat)+1:seat+1;
      const group=teams.filter(t=>t.seed===seed);
      const codes=group.length===1?group[0].code:group[0].code+'–'+group.at(-1).code;
      return '<tr'+(ready&&seat===me?' class="me"':'')+'><td>'+(i+1)+'</td><td>'+display(group[0])+(ready&&seat===me?' · You':'')+'</td>'+
        (ready?'<td>'+seed+'</td>':'')+'<td>'+esc(codes)+'</td></tr>';
    }).join('');
    return '<section class="bp-order"><div class="section-line"><h2>'+(projected?'Projected playoff draft':'Playoff draft order')+'</h2>'+
      (canEdit?'<button type="button" data-act="draft-settings">Draft settings</button>':'')+'</div>'+
      '<p class="hint">'+esc(playoffOrderLabel(g))+(projected?' · Final after Week 18':'')+'</p>'+
      '<table><thead><tr><th>Order</th><th>'+(ready?'Manager':'Finish')+'</th>'+(ready?'<th>Seed</th>':'')+'<th>Teams</th></tr></thead><tbody>'+rows+'</tbody></table></section>';
  }
  function detail(m){
    const posted=g.history[m.round]?.[m.index];
    const tag=m.posted?'Final':m.current?(!g.live?'Scores pending':draw.partial?'Partial scores':g.live.complete?'Awaiting results':
      g.live.games.every(s=>s.status==='scheduled')?'Upcoming':'Provisional'):projected?'Projected':m.round?'Upcoming':g.phase==='cut'?'Keepers':'Drafting';
    const hero=m.ids.map((id,i)=>{
      const t=teams[id];
      if(!t)return '<div>'+sideName(m,i)+'</div>';
      const info=(mine(t)?'You · ':'')+(ready?'Seed '+t.seed+' · ':'')+
        (m.current||m.posted?(id===m.winner?'Winner':esc(t.code)):'Draft order '+(order.indexOf(ready?t.seat:t.seed-1)+1));
      return '<div><b>'+full(t)+'</b><small>'+info+'</small>'+
        (m.posted||m.current?'<strong>'+number(m.scores[i])+'</strong>':'')+'</div>';
    });
    const head='<section class="bp-duel"><div class="section-line"><h2 tabindex="-1">'+title(m)+'</h2><span>'+tag+'</span></div>'+
      '<div class="bp-pair">'+hero[0]+'<span>vs</span>'+hero[1]+'</div></section>';
    const link=(destination,text)=>'<button type="button" class="bt-link"'+routes(destination)+'><span><small>'+text+'</small><strong>'+
      title(destination)+'</strong></span>'+icon('arrow')+'</button>';
    let related='';
    if(m.round)related+=link(source(m,0),'Feeds this matchup')+link(source(m,1),'Feeds this matchup');
    if(m.round<3)related+=link(draw.rounds[m.round+1][Math.floor(m.index/2)],m.posted?'Winner advanced to':'Winner advances to');
    const note=text=>'<p class="hint">'+text+'</p>';
    const athlete=(id,points)=>'<div class="row"><div>'+esc(g.players[id].name)+'<small>'+esc(g.players[id].team+' · '+g.players[id].position)+
      '</small></div><b>'+(points===undefined?'':number(points))+'</b></div>';
    const teamCard=(t,i)=>{
      const team=g.teams[t.id];
      let body;
      if(posted){
        const score=posted.scores[i];
        body=score.line.map((id,j)=>athlete(id,score.points[j])).join('')||note('No starters');
      }else if(m.current){
        body=(mine(t)?'<button type="button" data-act="bracket-team" data-id="'+t.id+'">My lineup</button>':'')+lineup(team,t.id,true);
      }else if(g.phase==='supplemental'&&g.config.format==='pool'){
        const picks=g.picks.filter(p=>p.seat===t.seat);
        const count=g.turns.filter(p=>p.seat===t.seat).length;
        body=note(picks.length+' of '+count+' picks made across all teams.')+picks.map(p=>athlete(p.id)).join('');
      }else{
        const ids=g.phase==='cut'?team.keepers:team.roster;
        body=note(g.phase==='cut'?'Keepers':'Draft picks and keepers')+(ids.map(id=>athlete(id)).join('')||note('No players yet.'));
      }
      return '<section><h3>'+full(t)+'</h3>'+body+'</section>';
    };
    let result='';
    if(posted){
      const tied=m.scores[0]===m.scores[1];
      const tie=tied?note(posted.survivors&&posted.survivors[0]!==posted.survivors[1]?
        'Tiebreak · More starters advanced in the NFL ('+posted.survivors.join(' vs ')+').':'Tiebreak · Earlier playoff draft seat.'):'';
      result='<section class="bp-transfer"><h3>'+full(teams[m.winner])+' won</h3>'+tie+
        '<details><summary>Absorbed '+posted.captured.length+' players from '+full(teams[posted.loser])+'</summary>'+
        posted.captured.map(id=>athlete(id)).join('')+'</details></section>';
    }else if(projected){
      result=note(ready?'Based on current standings. Seeds lock when the commissioner posts Week 18.':'Manager names appear once scoring begins.');
    }
    const players=!projected&&(m.posted||m.current||!m.round)?
      '<div class="bp-lineups">'+m.ids.map((id,i)=>teamCard(teams[id],i)).join('')+'</div>':'';
    return '<div class="bp-details">'+toolbar()+head+result+'<div class="bp-links">'+related+'</div>'+players+'</div>';
  }
  if(game)return detail(game);
  const header='<div class="bp-heading"><h2 tabindex="-1">'+(projected?'Projected bracket':'Playoff bracket')+'</h2><span>'+status+'</span></div>';
  return (section?toolbar():header)+board()+(section?'':draftList());
}
