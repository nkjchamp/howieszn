/* Bracket Takeover study. Render the same tournament snapshot at every scale. */
(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const host = el('tournament');
  const popup = document.querySelector('dialog');
  const regions = ['East','South','West','Midwest','Final Four'];
  const rounds = ['Round of 64','Round of 32','Sweet 16','Elite Eight','Final Four','Championship'];
  const phases = ['After the draft', ...rounds.map(r=>'After the '+r)];
  const counts = [2,4,8,16,32,64];
  const small = matchMedia('(max-width: 800px)');
  let count=8, through=2, mode='spread', following='Jordan', section=-1, pair=0;
  let labels='teams';
  let model=HowieBracket.makeBracket(count,through,mode);
  const games = () => model.games;
  const game = id => games()[id];
  const current = () => model.champion ? [model.champion] : games().filter(g=>g.round===through).flatMap(g=>g.sides);
  const owned = name => current().filter(s=>s.owner===name);
  const myName = name => name==='Jordan' ? 'You' : name;
  const signed = value => value>0 ? '+'+value : String(value).replace('-','−');
  const icons={
    expand:'M14 4h6v6M20 4l-7 7M4 14v6h6M4 20l7-7',
    find:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
    settings:'M3 6h6m4 0h8M3 18h11m4 0h3M13 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    left:'M15 5l-7 7 7 7', right:'M9 5l7 7-7 7', back:'M20 12H4m7-7-7 7 7 7'
  };
  const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key]}"/></svg>`;
  const trophy = `<svg viewBox="0 0 96 62" fill="none" aria-hidden="true">
    <defs><path id="leaf" d="M0 0Q-9 -3 -8 -12Q0 -10 0 0" fill="currentColor"/>
      <g id="laurel"><path d="M35 55Q3 43 17 10" stroke="currentColor" stroke-width="1.8"/>
      <use href="#leaf" transform="translate(16 16) rotate(55)"/><use href="#leaf" transform="translate(13 27) rotate(16)"/>
      <use href="#leaf" transform="translate(15 37) rotate(-10)"/><use href="#leaf" transform="translate(20 46) rotate(-30)"/>
      <use href="#leaf" transform="translate(29 52) rotate(-49)"/></g></defs>
    <use href="#laurel"/><use href="#laurel" transform="translate(96 0) scale(-1 1)"/>
    <path stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"
      d="M37 13h22v13a11 11 0 0 1-22 0Zm0 4h-8q0 14 9 14m21-14h8q0 14-9 14M45 37v4l-6 6h18l-6-6v-4m-15 13h24"/>
  </svg>`;
  const wire = d => `<svg class="bt-wire" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${d}</svg>`;
  const attribute = (key,on) => on ? ' data-'+key : '';
  // A team can be eliminated while its manager advances with another team.
  function eliminated(g,k){
    if(!g.advancing)return false;
    if(labels==='managers' && g.sides[0].owner!==g.sides[1].owner)
      return g.sides[k].owner!==g.advancing.owner;
    return g.winner!==k;
  }
  function chip(side,x,y,out,changed,hint='') {
    const data=attribute('out',out)+attribute('change',changed)+attribute('follow',side?.owner===following)+attribute('empty',!side);
    const owners=labels==='managers';
    const name=side && (owners?myName(side.owner):side.short);
    const code=side && (owners?name.slice(0,4):side.code);
    const text=side ? `<i>${owners?side.code:side.seed}</i><b class="bt-name">${name}</b><b class="bt-code">${code}</b>` : hint;
    return `<span class="bt-chip ${code?.length===4?'long':''}" style="--x:${x}%;--y:${y}%"${data}>${text}</span>`;
  }

  // Centers at odd multiples of half a row let each pair feed its exact midpoint.
  function overviewRegion(region,i) {
    const matches=games().filter(g=>g.region===region);
    const xs=[10,30,50,70,90];
    let paths='', nodes='';
    for(let r=0;r<4;r++){
      const list=matches.filter(g=>g.round===r);
      const step=100/list.length;
      list.forEach((g,j)=>{
        const y=(j+.5)*step, x=xs[r], bend=x+10;
        paths+=`<path d="M${x} ${y-step/4}H${bend}V${y+step/4}H${x} M${bend} ${y}H${xs[r+1]}"/>`;
        g.sides.forEach((s,k)=>{
          const cy=y+(k-.5)*step/2;
          const lost=eliminated(g,k);
          const received=r && game(g.parents[k]).transfer;
          nodes+=chip(s,x,cy,lost,received);
          if(s?.owner===following && g.advancing?.owner===following && (g.sides[1-k].owner!==following || !lost))
            paths+=`<path class="follow" d="M${x} ${cy}H${bend}V${y}H${xs[r+1]}"/>`;
        });
        if(r===3) nodes+=chip(g.advancing,xs[4],50,false,g.transfer);
      });
    }
    const n=owned(following).filter(s=>matches.some(g=>g.sides.some(t=>t?.team===s.team))).length;
    return `<button class="bt-region${i>=2?' right':''}" data-zone="${i}" style="grid-area:${region.toLowerCase()}" aria-label="Zoom into ${region}, 16 teams, ${n} still held by ${following}">${wire(paths)}${nodes}
      <span class="bt-region-title">${icon('expand')}${region}</span></button>`;
  }
  function central(){
    const paths='M10 25H20V75H10 M20 50H44 M90 25H80V75H90 M80 50H56';
    let nodes='';
    [60,61].forEach((id,i)=>{
      const g=game(id);
      g.sides.forEach((s,j)=>{
        const label=regions[i*2+j];
        nodes+=chip(s,i?90:10,j?75:25,eliminated(g,j),false,`<b class="bt-name">${label}</b><b class="bt-code">${label==='Midwest'?'MW':label[0]}</b>`);
      });
      nodes+=chip(g.advancing,i?73:27,50,eliminated(game(62),i),g.transfer);
    });
    return `<button class="bt-region bt-final" data-zone="4" aria-label="Zoom into the Final Four and championship">${wire('<path d="'+paths+'"/>')}${nodes}
      <span class="bt-cup"><span class="bt-region-title">${icon('expand')}Final Four</span>${trophy}
        ${model.champion?`<span class="bt-champion"${attribute('change',game(62).transfer)}${attribute('follow',model.champion.owner===following)}>${model.champion.code} · ${myName(model.champion.owner)}</span>`:''}</span>
    </button>`;
  }
  function overview(){
    return `<div class="bt-map" data-labels="${labels}">${regions.slice(0,4).map(overviewRegion).join('')}${central()}</div>`;
  }
  function status(g){
    if(g.push) return 'Push';
    if(g.transfer) return 'Takeover';
    if(g.advancing) return 'Final';
    return g.sides[0] ? 'Next up' : 'Upcoming';
  }
  function source(g,k){
    const p=game(g.parents[k]);
    if(p.round===3) return p.region+' winner';
    if(p.round===4) return 'Semifinal '+(p.index+1)+' winner';
    return 'Winner of game '+(p.id+1);
  }
  function card(g){
    const rows=g.sides.map((s,k)=>{
      if(!s)return `<span class="bt-row unknown">${source(g,k)}</span>`;
      const value=s.score??(s.line===null?'':signed(s.line));
      return `<span class="bt-row"${attribute('follow',s.owner===following)}${attribute('out',g.advancing&&g.winner!==k)}>
        <span><span class="bt-team-name">${s.seed} ${s.short}</span><span class="bt-owner">${myName(s.owner)}</span></span><b>${value}</b></span>`;
    }).join('');
    return `<button class="bt-match" data-game="${g.id}"><span class="bt-info"${attribute('change',g.transfer)}><span>Game ${g.id+1}</span><span>${status(g)}</span></span>${rows}</button>`;
  }
  function detail(){
    const chosen=section===4?games().slice(60):games().filter(g=>g.region===regions[section]);
    const range=section===4?[4,5]:small.matches?[pair,pair+1]:[0,1,2,3];
    const nav=small.matches&&section!==4?`<div class="bt-pager" aria-label="Rounds to show">
      ${['64 & 32','32 & 16','16 & 8'].map((title,i)=>`<button data-pair="${i}" aria-pressed="${i===pair}">${title}</button>`).join('')}</div>`:'';
    let paths='';
    const cols=range.map((round,column)=>{
      const group=chosen.filter(g=>g.round===round);
      const step=100/group.length;
      const cards=group.map((g,i)=>{
        if(column>0){
          const x=100*column/range.length,y=step*(i+.5),half=50/range.length;
          paths+=`<path d="M${x-half} ${y-step/4}H${x}V${y+step/4}H${x-half} M${x} ${y}H${x+half}"/>`;
        }
        return `<div class="bt-station">${card(g)}</div>`;
      }).join('');
      return `<section class="bt-col"><strong>${rounds[round]}</strong>${cards}</section>`;
    }).join('');
    return `<div class="bt-detail">${nav}<div class="bt-tree" style="--cols:${range.length};--rows:${chosen.filter(g=>g.round===range[0]).length}">${wire(paths)}${cols}</div></div>`;
  }
  function actions(){
    return `<div class="bt-actions"><button class="bt-search" data-find aria-label="Find team or manager">${icon('find')}<span>Find team or manager</span></button>
      <button class="bt-settings" data-config aria-label="Replay settings, ${count} managers">${icon('settings')}<span>${count} managers</span></button></div>`;
  }
  function render(){
    const n=owned(following).length;
    const label=following==='Jordan'?'Your teams':following;
    const main=section<0;
    const title=main?`<div><div class="label">Replay · ${through===6?'Champion':rounds[through]}</div><h1>March Madness</h1></div>`:
      `<div class="bt-zoom-nav"><button class="bt-back" data-zone="-1" aria-label="Full bracket">${icon('back')}<span>Full bracket</span></button>
        <button class="bt-arrow" data-zone="${(section+4)%5}" aria-label="Previous section">${icon('left')}</button>
        <h1>${regions[section]}</h1>
        <button class="bt-arrow" data-zone="${(section+1)%5}" aria-label="Next section">${icon('right')}</button></div>`;
    host.innerHTML=`<div class="bt-line">${title}${actions()}</div>
      <div class="bt-board">${main?overview():detail()}
        <div class="bt-caption"><button data-portfolio><span class="bt-swatch"></span>${label} · ${n} left</button>
          ${following!=='Jordan'?'<button data-mine>My teams</button>':''}
          ${main&&mode==='spread'?'<span class="bt-key"><i></i>Takeover</span>':''}
          <span class="bt-hint">${main?'Tap a region to zoom':'Choose a matchup'}</span>
          ${main?`<div class="bt-switch" role="group" aria-label="Bracket labels">
            <button data-view="teams" aria-pressed="${labels==='teams'}">Teams</button>
            <button data-view="managers" aria-pressed="${labels==='managers'}">Managers</button>
          </div>`:''}
        </div>
      </div>`;
    document.title=(main?'Full bracket':regions[section])+' · March Madness · Howieszn';
  }
  function showZone(zone,focus){
    section=zone; pair=0;
    render(); window.scrollTo(0,0);
    if(focus)host.querySelector(focus)?.focus({preventScroll:true});
  }
  function selectGame(id){
    const g=game(id);
    section=g.round>=4 ? 4 : regions.indexOf(g.region);
    pair=Math.min(g.round,2);
    render();
    const button=host.querySelector('[data-game="'+id+'"]');
    button.focus({preventScroll:true});
    button.scrollIntoView({block:'center',behavior:'instant'});
    showGame(id);
  }
  function study(title,html){
    popup.classList.add('bt-dialog');
    openStudy(title,html);
  }
  popup.addEventListener('close',()=>{if(!popup.open)popup.classList.remove('bt-dialog')});
  function summary(g){
    if(!g.advancing)return g.sides[0]?'The pairing is set. Advance the replay in settings to see the result.':'Earlier games will decide this matchup.';
    const win=g.sides[g.winner],lose=g.sides[1-g.winner],next=g.advancing;
    const cover=win.score+win.line>lose.score?win:lose;
    const end=g.next===null;
    let reason=mode==='outright'?'The outright winner advances.':g.push?'The line pushes. The outright winner breaks the tie.':`${cover.team} covers at ${signed(cover.line)}.`;
    if(win.owner===lose.owner)reason+=' '+win.owner+' held both teams.';
    const action=g.transfer?`${next.owner} takes ${next.team} from ${win.owner}`:`${next.owner} keeps ${next.team}`;
    return `<h3>${action}</h3><p>${win.team} wins ${win.score}–${lose.score}. ${reason} ${next.owner} ${end?'wins the league.':'advances to the '+rounds[g.round+1]+'.'}</p>`;
  }
  function showGame(id){
    const g=game(id);
    const rows=g.sides.map((s,i)=>{
      if(!s)return `<div class="bt-game-head">${source(g,i)}</div>`;
      return `<div class="bt-game-head"><div><b>${s.seed} · ${s.team}</b><br><small>${s.owner}${s.original!==s.owner?' · Drafted by '+s.original:''}</small></div>
        <div class="bt-score">${s.line!==null?signed(s.line):''}<strong>${s.score??'–'}</strong></div></div>`;
    }).join('');
    const links=g.parents.map((p,i)=>`<button data-jump="${p}">Game ${p+1} · ${g.sides[i]?.short||source(g,i)}</button>`).join('');
    study(rounds[g.round],`<div class="fields"><p class="label">${g.region} · Game ${id+1} · ${status(g)}</p>
      ${rows}<div class="callout">${summary(g)}</div>
      <p class="sub">${mode==='spread'?'Against the spread · Consensus locks before tipoff':'Outright winner'} · Fictional replay</p>
      ${links?`<div><small>Earlier matchups</small><div class="bt-pager">${links}</div></div>`:''}
      ${g.next!==null?`<button class="btn primary" data-jump="${g.next}">Next matchup · ${rounds[g.round+1]}</button>`:''}</div>`);
  }
  function lastGame(team){
    return games().findLast(g=>g.sides.some(s=>s?.team===team));
  }
  function teamRow(s){
    const g=lastGame(s.team);
    const holder=model.champion?.team===s.team?model.champion:g.sides.find(t=>t.team===s.team);
    const state=current().some(t=>t.team===s.team)?model.champion?'Champion':rounds[g.round]:'Out';
    return `<button class="bt-person" data-jump="${g.id}"><b>${s.seed} · ${s.team}</b><small>${myName(holder.owner)} · ${state}</small></button>`;
  }
  function portfolio(){
    const remaining=owned(following);
    const initial=games().slice(0,32).flatMap(g=>g.sides).filter(s=>s.owner===following);
    const missed=initial.filter(s=>!remaining.some(t=>t.team===s.team));
    const former=missed.map(s=>{
      const last=games().find(g=>g.sides.some(a=>a?.team===s.team) && g.advancing && (g.advancing.team!==s.team||g.advancing.owner!==following));
      return `<button class="bt-person" data-jump="${last.id}"><b>${s.team}</b><small>${rounds[last.round]} · ${last.advancing.team===s.team?'Taken':'Out'}</small></button>`;
    }).join('');
    study(following==='Jordan'?'My teams':following,`<div class="fields"><p>${initial.length} drafted · ${remaining.length} remaining</p>
      ${remaining.length?`<div><h3>Still in</h3>${remaining.map(teamRow).join('')}</div>`:'<p>No teams remaining.</p>'}
      ${former?`<div><h3>Former picks</h3>${former}</div>`:''}
      <button data-find>Find a different manager</button></div>`);
  }
  function finder(){
    study('Find team or manager',`<div id="lookup" class="fields">
      <input type="search" placeholder="Search by name or team code" aria-label="Search by name or team code" id="bt-query">
      <div class="bt-pager"><button data-tab="managers" aria-pressed="true">Managers (${count})</button><button data-tab="teams" aria-pressed="false">Teams (64)</button></div></div>
      <p id="bt-desc" class="sub"></p><div class="bt-results" id="bt-list"></div>`);
    const query=el('bt-query');
    const all=games().slice(0,32).flatMap(g=>g.sides).sort((a,b)=>a.team.localeCompare(b.team));
    let selected='managers';
    function update(){
      const q=query.value.toLowerCase().trim();
      const people=model.managers.filter(name=>name.toLowerCase().includes(q));
      const teams=all.filter(s=>[s.team,s.short,s.code].some(t=>t.toLowerCase().includes(q)));
      const panel=el('bt-list');
      const choice=q && !people.length && teams.length?'teams':q && !teams.length && people.length?'managers':selected;
      popup.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tab===choice));
      el('bt-desc').textContent=choice==='teams'?'Select a team to open its latest matchup.':'Select a manager to highlight their path in every region.';
      panel.innerHTML=(choice==='teams'?teams.map(teamRow).join(''):people.map(name=>
        `<button class="bt-person" data-follow-name="${name}" aria-pressed="${following===name}"><b>${name}${name==='Jordan'?' (you)':''}</b><small>${owned(name).length} left · ${64/count} drafted</small></button>`).join('')) || '<p>No results. Try another name.</p>';
      panel.scrollTop=0;
    }
    popup.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{selected=b.dataset.tab;query.value='';update()});
    query.oninput=update; update(); query.focus();
  }
  function settings(){
    const options=(list,n)=>list.map((text,i)=>`<option value="${i}" ${n===i?'selected':''}>${text}</option>`).join('');
    study('Replay settings',`<form id="bt-form" class="fields">
      <p class="sub">Explore a sample field without changing your league or its recorded results.</p>
      <label>Managers<select id="bt-count">${options(counts.map(n=>n+' managers · '+(64/n)+(n===64?' team each':' teams each')),counts.indexOf(count))}</select></label>
      <label>Replay through<select id="bt-through">${options(phases,through)}</select></label>
      <label>Advancement<select id="bt-mode">${options(['Against the spread','Outright winner'],mode==='spread'?0:1)}</select></label>
      <button class="btn primary" type="submit">Update bracket</button></form>`);
    el('bt-form').onsubmit=e=>{
      e.preventDefault();
      count=counts[Number(el('bt-count').value)];through=Number(el('bt-through').value);
      mode=el('bt-mode').value==='0'?'spread':'outright';
      model=HowieBracket.makeBracket(count,through,mode);
      if(!model.managers.includes(following))following='Jordan';
      popup.close();showZone(-1,'[data-config]');
    };
  }
  function act(e){
    const btn=e.target.closest('button');
    if(!btn||!document.body.classList.contains('bracket-open'))return;
    const d=btn.dataset;
    if('zone'in d){
      const old=section;
      showZone(+d.zone,+d.zone<0?`[data-zone="${old}"]`:'[data-zone="-1"]');
    } else if('pair'in d){pair=+d.pair;render();host.querySelector('[data-pair="'+pair+'"]').focus({preventScroll:true})}
    else if('view'in d){labels=d.view;render();host.querySelector('[data-view="'+labels+'"]').focus({preventScroll:true})}
    else if('game'in d) showGame(+d.game);
    else if('jump'in d){popup.close();selectGame(+d.jump)}
    else if('find'in d) finder();
    else if('config'in d) settings();
    else if('portfolio'in d) portfolio();
    else if('followName'in d||'mine'in d){following=d.followName||'Jordan';popup.close();showZone(-1,'[data-find]')}
  }
  host.addEventListener('click',act);
  popup.addEventListener('click',act);
  small.addEventListener('change',()=>{ if(!host.hidden)render() });
  const originalTitle=document.title;
  function route(){
    const active=location.hash==='#bracket';
    if(popup.open)popup.close();
    document.body.classList.toggle('bracket-open',active);
    host.hidden=!active;
    const board=document.querySelector('.nav-board');
    if(active){
      document.querySelectorAll('nav [aria-current]').forEach(b=>b.removeAttribute('aria-current'));
      board.setAttribute('aria-current','page');
      showZone(-1);
    } else {
      board.removeAttribute('aria-current');
      document.title=originalTitle;
      if(!document.querySelector('nav [aria-current]'))document.querySelector('nav [data-page="home"]').click();
    }
  }
  document.addEventListener('click',event=>{
    // A srcdoc preview inherits its parent’s base URL, so keep the hash in this frame.
    if(location.pathname==='srcdoc' && event.target.closest('a[href="#bracket"]')){
      event.preventDefault(); location.hash='bracket';
    }
    if(host.hidden)return;
    if(event.target.closest('.nav-board')){event.preventDefault(); showZone(-1)}
    if(event.target.closest('[data-page]')){
      window.history.replaceState(null,'',location.href.split('#')[0]);
      route();
    }
  },true);
  document.addEventListener('keydown',e=>{
    if(!host.hidden&&section>=0&&!popup.open&&e.key==='Escape')showZone(-1);
  });
  window.addEventListener('hashchange',route);
  route();
})();
