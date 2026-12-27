// Only fixed labels and validated, numeric league rates are inserted in markup.
const scopes = {BASE:'League defaults',QB:'Quarterback',RB:'Running back',WR:'Wide receiver',TE:'Tight end',K:'Kicker',DEF:'Team defense'};
const groups = {
  Passing:{passingYards:'Passing yards',passingTouchdowns:'Passing TD',interceptions:'Interceptions thrown'},
  Rushing:{rushingYards:'Rushing yards',rushingTouchdowns:'Rushing TD'},
  Receiving:{receptions:'Receptions',receivingYards:'Receiving yards',receivingTouchdowns:'Receiving TD'},
  Turnovers:{fumblesLost:'Fumbles lost'},
  Kicking:{extraPoints:'Extra points made',fieldGoals:'Field goals made'},
  'Team defense':{sacks:'Sacks',defensiveInterceptions:'Interceptions',defensiveTouchdowns:'Defensive TD'},
  'Team results':{nflTeamWins:'NFL team wins'},
};
const milestones = {
  passing300:'300–399 passing',passing400:'400+ passing',rushing100:'100–199 rushing',rushing200:'200+ rushing',
  receiving100:'100–199 receiving',receiving200:'200+ receiving',combined100:'100–199 combined',combined200:'200+ combined',
};
const labels = Object.assign({},...Object.values(groups),milestones);
const catches = {0:'Standard','0.5':'Half PPR',1:'Full PPR'};
const bandHelp = 'One bonus per category per game. Combined yards add rushing and receiving, and can earn a separate bonus.';
const winHelp = 'Only confirmed participants and team defenses on the winning NFL club earn this once the game is final.';
const amount = rule => rule.enabled ? rule.value : 0;
const rate = rule => !rule.enabled?'Off':rule.mode==='yardsPerPoint'?rule.value+' yd / pt':rule.value+(Math.abs(rule.value)===1?' pt':' pts');
const effective = (draft,scope,key) => draft.positions[scope]?.[key] ?? draft.base[key];
const differs = (a,b) => a.enabled!==b.enabled || amount(a)!==amount(b);
const rows = map => Object.entries(map).map(([k,text])=>'<div class="row"><span>'+labels[k]+'</span><b>'+text+'</b></div>').join('');

export function rateSummary(scoring){
  const perCatch=amount(scoring.base.receptions);
  const ppr=catches[perCatch]??perCatch+' PPR';
  return ppr+' · '+amount(scoring.base.passingTouchdowns)+' pt pass TD'+
    (Object.keys(scoring.positions).length?' · Position rules':'')+
    (Object.values(scoring.bonuses).some(Boolean)?' · Bonuses':'');
}

export function scoringReview(scoring){
  const locks='<p>Each player locks at kickoff. Live totals can change until the commissioner posts the final scores.</p></details>';
  const head='<details class="card" data-scoring><summary>Scoring &amp; lineup locks</summary>';
  if(!scoring)return head+'<p>New leagues start with half PPR. Commissioners can change scoring until the opening draft starts or the first kickoff, whichever comes first.</p>'+locks;
  let body='<p>'+rateSummary(scoring)+'. '+(scoring.fractionalYardage?'Fractional yardage.':'Only full yardage increments count.')+' Same rules in the playoffs.</p>';
  const overrides=Object.entries(scoring.positions);
  if(overrides.length)body+='<h3>Position rules</h3><p>These replace the league rates below, even in a flex slot.</p>';
  for(const [pos,map] of overrides){
    body+='<strong>'+pos+' · '+scopes[pos]+'</strong>'+rows(Object.fromEntries(Object.entries(map).map(([k,r])=>[k,rate(r)])));
  }
  const bonuses=Object.entries(scoring.bonuses).filter(([,n])=>n);
  if(bonuses.length)body+='<h3>Game bonuses</h3><p>'+bandHelp+'</p>'+rows(Object.fromEntries(bonuses.map(([k,n])=>[k,n+' pts'])));
  for(const [group,stats] of Object.entries(groups)){
    body+='<h3>'+group+'</h3>'+rows(Object.fromEntries(Object.keys(stats).map(k=>[k,rate(scoring.base[k])])));
  }
  if(scoring.base.nflTeamWins.enabled||overrides.some(([,r])=>r.nflTeamWins?.enabled))body+='<p>'+winHelp+'</p>';
  return head+body+locks;
}

export function scoreEditor(){
  return '<form id="settings" data-editor="scoring" aria-labelledby="setup-title" novalidate>'+
    '<section><h2 id="setup-title">Scoring settings</h2>'+
    '<p class="hint">Applies all season, including playoffs. Save before the opening draft or kickoff, whichever comes first.</p>'+
    '<h3>League points per reception</h3><div class="phase-switch catches" role="group" aria-label="League points per reception">'+
    [0,0.5,1].map(n=>'<button type="button" data-ppr="'+n+'">'+catches[n]+'<small>'+n+' per catch</small></button>').join('')+'</div>'+
    '<label class="match-roster"><input type="checkbox" name="fractionalYardage">Fractional yardage</label>'+
    '<p class="hint" data-yardage></p>'+
    '<label>Edit rules for<select id="score-scope">'+Object.keys(scopes).map(k=>'<option value="'+k+'"></option>').join('')+'</select></label>'+
    '<p class="hint" data-scope-hint></p><div data-rates></div>'+
    '<button class="quiet wide" type="button" data-defaults>Restore default scoring</button></section>'+
    '<aside><section class="setup-preview"><h3>Example game</h3><div class="setup-summary" aria-live="polite"></div>'+
    '<p>Draft rankings use season totals under your rules. Players missing the required stats keep their standard rank and show no average.</p></section>'+
    '<div class="setup-footer"><p role="alert" hidden></p><output data-example></output><div>'+
    '<button type="button" data-act="cancel-settings">Cancel</button><button class="primary" type="submit">Save scoring</button>'+
    '</div></div></aside></form>';
}

function ruleRow(key,scope,draft){
  const bonus=Object.hasOwn(milestones,key);
  const rule=bonus?{enabled:!!draft.bonuses[key],value:draft.bonuses[key]}:effective(draft,scope,key);
  const yards=rule.mode==='yardsPerPoint';
  const label=labels[key],unit=yards?'yd / pt':'pts';
  return '<div class="score-row"><label><input type="checkbox" data-enable="'+key+'"'+(rule.enabled?' checked':'')+'>'+label+'</label>'+
    '<div><input type="number" step="any" min="'+(yards?'0.01':'-1000000')+'" max="1000000" required name="'+key+'" aria-label="'+label+' ('+unit+')" value="'+rule.value+'"'+(rule.enabled?'':' disabled')+'><small>'+unit+'</small></div>'+
    (scope!=='BASE'?'<button type="button" class="quiet" data-inherit="'+key+'" aria-label="Use league rate for '+label+'"></button>':'')+'</div>';
}

// A small, illustrative stat line for the editor. The server calculates all
// official points from verified NFL stats, including final participation.
const examples={
  QB:{passingYards:318,passingTouchdowns:2,interceptions:1},
  RB:{rushingYards:107,rushingTouchdowns:1,receptions:3,receivingYards:27,fumblesLost:1},
  WR:{receptions:7,receivingYards:112,receivingTouchdowns:1},
  TE:{receptions:5,receivingYards:64,receivingTouchdowns:1},
  K:{fieldGoals:2,extraPoints:3},
  DEF:{sacks:3,defensiveInterceptions:1,defensiveTouchdowns:1},
};
const examplesByGroup={Passing:'QB',Rushing:'RB',Receiving:'WR',Turnovers:'RB',Kicking:'K','Team defense':'DEF'};
export function sampleGame(draft,position,edited){
  const stats={...examples[position]};
  if(Object.hasOwn(milestones,edited)){
    if(edited==='passing400')stats.passingYards=416;
    if(edited==='rushing200')stats.rushingYards=212;
    if(edited==='receiving200')stats.receivingYards=207;
    if(edited==='combined200')stats.receivingYards=105;
  }
  if(amount(effective(draft,position,'nflTeamWins')))stats.nflTeamWins=1;
  // Include less common combinations such as a receiver throwing a TD.
  if(draft.base[edited]&&!(edited in stats)&&edited!=='nflTeamWins'){
    stats[edited]=edited.endsWith('Yards')?45:1;
  }
  let total=0;
  const contributions={};
  for(const [key,n] of Object.entries(stats)){
    const rule=effective(draft,position,key);
    const value=!rule.enabled?0:rule.mode==='points'?rule.value*n:
      draft.fractionalYardage?n/rule.value:Math.trunc(n/rule.value);
    contributions[key]=value;
    total+=value;
  }
  const earned={};
  for(const type of ['passing','rushing','receiving','combined']){
    const yards=type==='combined'?(stats.rushingYards??0)+(stats.receivingYards??0):stats[type+'Yards'];
    const min=type==='passing'?300:100;
    if(yards>=min){
      const key=type+(yards>=min+100?min+100:min);
      if(draft.bonuses[key]){
        total+=draft.bonuses[key];
        earned[key]=draft.bonuses[key]+' pts';
      }
    }
  }
  return {stats,earned,contributions,points:Math.sign(total)*Math.round(Math.abs(total)*100+1e-9)/100};
}

export function bindScoreEditor(form,draft,g){
  const find=selector=>form.querySelector(selector);
  const chooser=find('#score-scope'),fractional=form.elements.fractionalYardage;
  const presets=form.querySelectorAll('[data-ppr]');
  const container=find('[data-rates]');
  let scope='BASE',example='QB',edited;
  function update(){
    const issue=find('input:invalid');
    const warning=find('[role=alert]');
    const locked=g.now>=g.deadline;
    warning.hidden=!locked&&!issue;
    warning.textContent=locked?'Scoring locked at kickoff.':issue?labels[issue.name]+(issue.min==='0.01'?' needs 0.01 to 1,000,000 yards per point.':' needs a number between −1,000,000 and 1,000,000.'):'';
    find('[type=submit]').disabled=chooser.disabled=locked||!!issue;
    for(const preset of presets){
      preset.disabled=!!issue;
      preset.setAttribute('aria-pressed',String(Number(preset.dataset.ppr)===amount(draft.base.receptions)));
    }
    find('[data-example]').hidden=!!issue||locked;
    find('.setup-summary').hidden=!!issue;
    if(issue)return;
    for(const option of chooser.options){
      const n=Object.keys(draft.positions[option.value]??{}).length;
      const name=scopes[option.value]+(n?' · '+n+' custom':'');
      if(option.textContent!==name)option.textContent=name;
    }
    find('[data-yardage]').textContent=fractional.checked?'Count every yard, including partial points.':'Count only full increments for each yardage stat.';
    find('[data-scope-hint]').textContent=scope==='BASE'?'Set points or yards per point. Uncheck a stat to turn it off.':
      'Enter the full '+scope+' rate, even for players in flex slots. Other stats follow the league defaults.';
    for(const button of container.querySelectorAll('[data-inherit]')){
      const key=button.dataset.inherit;
      button.hidden=!draft.positions[scope]?.[key];
      button.textContent='Use league rate · '+rate(draft.base[key]);
    }
    for(const section of container.querySelectorAll('details')){
      const group=section.dataset.group;
      const rates=group==='Game bonuses'?Object.values(draft.bonuses).filter(Boolean).length:
        Object.keys(groups[group]).filter(k=>effective(draft,scope,k).enabled).length;
      section.querySelector('small').textContent=rates?rates+' on':'Off';
    }
    const position=scope==='BASE'?example:scope;
    const {stats,points,earned,contributions}=sampleGame(draft,position,edited);
    const title=position+' · '+points.toFixed(2)+' pts';
    const preview=Object.entries(stats).map(([key,n])=>'<div class="row"><span>'+labels[key]+' × '+n+'</span><b>'+contributions[key].toFixed(2)+'</b></div>').join('');
    find('[data-example]').textContent='Example game · '+title;
    find('.setup-summary').innerHTML='<strong>'+title+'</strong>'+preview+
      (Object.keys(earned).length?'<h3>Game bonuses</h3>'+rows(earned):'');
  }
  function renderRates(){
    fractional.checked=draft.fractionalYardage;
    const categories=scope==='BASE'?{...groups,'Game bonuses':milestones}:groups;
    const first={TE:'Receiving',WR:'Receiving',RB:'Rushing',K:'Kicking',DEF:'Team defense'}[scope]??'Passing';
    container.innerHTML=Object.entries(categories).map(([group,stats])=>{
      const hint=group==='Team results'?winHelp:group==='Game bonuses'?bandHelp+' Set a bonus to zero to turn it off.':'';
      return '<details data-group="'+group+'"'+(group===first?' open':'')+'><summary>'+group+'<small></small></summary>'+
        (hint?'<p class="hint">'+hint+'</p>':'')+Object.keys(stats).map(k=>ruleRow(k,scope,draft)).join('')+'</details>';
    }).join('');
    update();
  }
  function setRate(key,enabled,value){
    edited=key;
    if(Object.hasOwn(milestones,key)){
      draft.bonuses[key]=enabled?value:0;
      example=key.startsWith('passing')?'QB':key.startsWith('receiving')?'WR':'RB';
    }else{
      const rule={...draft.base[key],enabled,value};
      if(scope==='BASE'){
        draft.base[key]=rule;
        for(const [pos,map] of Object.entries(draft.positions)){
          if(map[key]&&!differs(map[key],rule))delete map[key];
          if(!Object.keys(map).length)delete draft.positions[pos];
        }
      }else if(differs(rule,draft.base[key])){
        (draft.positions[scope]??={})[key]=rule;
      }else if(draft.positions[scope]){
        delete draft.positions[scope][key];
        if(!Object.keys(draft.positions[scope]).length)delete draft.positions[scope];
      }
      example=examplesByGroup[form.elements[key].closest('details').dataset.group]??example;
    }
    update();
  }
  chooser.addEventListener('change',()=>{
    scope=chooser.value;
    example='QB';edited=undefined;
    renderRates();
  });
  form.addEventListener('input',({target})=>{
    if(target===fractional){
      draft.fractionalYardage=target.checked;
      update();
    }else if(target.dataset.enable){
      const key=target.dataset.enable;
      const field=form.elements[key];
      field.disabled=!target.checked;
      if(!target.checked)field.value=draft.base[key]?effective(draft,scope,key).value:0;
      else if(Object.hasOwn(milestones,key)&&!field.valueAsNumber)field.value=1;
      setRate(key,target.checked,field.valueAsNumber);
    }else if(target.type==='number'){
      if(target.validity.valid)setRate(target.name,true,target.valueAsNumber);
      else update();
    }
  });
  form.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const {ppr,inherit}=button.dataset;
    if(ppr!==undefined){
      scope=chooser.value='BASE';
      const field=form.elements.receptions;
      field.disabled=false;
      field.value=ppr;
      find('[data-enable=receptions]').checked=true;
      setRate('receptions',true,Number(ppr));
      if(find('[data-inherit]'))renderRates();
    }else if(inherit){
      const base=draft.base[inherit],field=form.elements[inherit];
      field.value=base.value;
      field.disabled=!base.enabled;
      find('[data-enable="'+inherit+'"]').checked=base.enabled;
      setRate(inherit,base.enabled,base.value);
      (field.disabled?find('[data-enable="'+inherit+'"]'):field).focus();
    }else if(button.hasAttribute('data-defaults')&&confirm('Reset all scoring edits to half PPR and remove position rules and bonuses? Save scoring to apply.')){
      Object.assign(draft,structuredClone(g.scoringDefaults));
      example='QB';edited=undefined;scope=chooser.value='BASE';
      renderRates();
      chooser.focus();
    }
  });
  find('[data-defaults]').hidden=!g.scoringDefaults;
  renderRates();
  return next=>{g=next;update();};
}
