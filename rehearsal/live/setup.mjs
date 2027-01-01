import {managerLimit, openingIssue, playoffCapacity, playoffCuts, specialistSupply} from './field.mjs';
import {positions, rosterSize, starters} from './roster.mjs';
import {rateSummary} from './score-editor.mjs';
import {draftSummary} from './draft-room.mjs';
import {waiverSummary} from './players.mjs';

const slots = {
  QB: 'Quarterback', RB: 'Running back', WR: 'Wide receiver', TE: 'Tight end',
  FLEX: 'RB, WR or TE', SUPERFLEX: 'QB, RB, WR or TE',
  K: 'Kicker', DEF: 'Team defense', KDEF: 'Kicker or team defense', BN: 'Any position',
};
const labels = {FLEX:'Flex',SUPERFLEX:'Superflex',KDEF:'K/DEF Flex',BN:'Bench'};
export const slotName = key => labels[key] ?? key;
const phases = {roster:'Regular season', playoffRoster:'Playoffs'};
const phaseByDraft = new WeakMap();
const count = (n, name) => n + ' ' + name + (n === 1 ? '' : 's');

export function supplyNotice(spec,players,maximum){
  if(!players||!spec||!(spec.K||spec.DEF||spec.KDEF))return '';
  const {limit}=specialistSupply(spec,players);
  return limit<maximum?'<p class="call">The current pool of kickers and defenses supports up to '+
    count(limit,'manager')+' with these slots. To invite more, reduce K, DEF or K/DEF Flex.</p>':'';
}

function setting(draft, key, label, choices, minimum = 0){
  // Choice labels and values come from fixed lists, never manager input.
  const options = choices.map(([id, name]) =>
    '<option value="'+id+'"'+(draft[key]===id?' selected':'')+(id<minimum?' disabled':'')+'>'+name+'</option>');
  return '<label>'+label+'<select name="'+key+'" id="setting-'+key+'">'+options.join('')+'</select></label>';
}

const startWeek = draft => setting(draft,'week','Start week',[[17,'Week 17'],[18,'Week 18']]);
const weekStatus = '<p class="hint" data-week-status role="status"></p>';

// An unconfirmed week can be selected for planning only when the server allows it.
// Never use a temporary entry limit as a published NFL kickoff.
export function weekOptions(provider){
  return [17,18].map(week=>{
    const game=provider.weeks.find(w=>w.week===week);
    const pending=!game&&!!provider.pendingWeeks?.includes(week);
    const available=pending||!!(game&&game.kickoff>provider.asOf);
    const label='Week '+week+(available?'':game?' · Closed':' · Unavailable');
    return {week,available,pending,label,kickoff:game?.kickoff};
  });
}

function rules(g, draft){
  const joined = g.managers.filter(m => !m.bot).length;
  const limits = Array.from({length:managerLimit-1}, (_,i) => [i+2,i+2]);
  return '<div class="grid">'+
    startWeek(draft)+
    setting(draft,'maxManagers','Manager limit',limits,joined)+'</div>'+weekStatus+
    '<p class="hint"><span data-joined>'+joined+'</span> joined. The limit includes you.</p>'+
    '<div class="grid">'+
    setting(draft,'advance','Playoff cut',playoffCuts.map(n => [n,'Top '+n]))+
    setting(draft,'method','Qualify by',[['points','Total points'],['record','Head-to-head']])+'</div>'+
    '<p class="hint" data-hint="method"></p>'+
    '<fieldset class="playoff-format"><legend>Playoff draft</legend>'+
      [['pool','One pool per manager','Split your players across teams before kickoff.'],
       ['team','Draft for each team','Assign keepers first, then pick for each team.']].map(([id,label,note])=>
        '<label><input type="radio" name="format" value="'+id+'"'+(draft.format===id?' checked':'')+'>'+
          '<span>'+label+'<small>'+note+'</small></span></label>').join('')+
      '<p class="hint" data-hint="format"></p></fieldset>'+
    '<div class="row"><div><b>Opening draft</b><br><small data-draft-summary>'+draftSummary(g)+'</small></div>'+
      '<button type="button" data-act="draft-settings">Edit draft</button></div>'+
    (g.config.scoring?'<div class="row"><div><b>Scoring</b><br><small data-rate-summary>'+rateSummary(g.config.scoring)+'</small></div>'+
      '<button type="button" data-act="scoring">Edit scoring</button></div>':'')+
    '<div class="row"><div><b>Waivers</b><br><small data-waiver-summary>'+waiverSummary(g)+'</small></div>'+
      '<button type="button" data-act="waivers">Edit waivers</button></div>';
}

function slotRow(draft, phase, key){
  const name = slotName(key);
  const id = phase+'-'+key;
  const amount = Number(draft[phase][key] ?? 0);
  return '<div class="slot-row"><label for="'+id+'">'+name+'<small>'+slots[key]+'</small></label>'+
    '<div class="slot-count">'+
      '<button type="button" data-delta="-1" aria-label="Remove '+name+' slot">−</button>'+
      '<input type="number" inputmode="numeric" min="0" max="32" step="1" required id="'+id+'" name="'+phase+'.'+key+'" value="'+amount+'">'+
      '<button type="button" data-delta="1" aria-label="Add '+name+' slot">+</button>'+
    '</div></div>';
}

function lineupEditor(draft){
  const keys = Object.keys(phases);
  const selected = phaseByDraft.get(draft) ?? 'roster';
  return '<div class="phase-switch" role="group" aria-label="Roster to edit">'+
    keys.map(k => '<button type="button" data-phase="'+k+'" aria-controls="'+k+'-editor" aria-pressed="'+(k===selected)+'">'+phases[k]+'</button>').join('')+
    '</div>'+keys.map(k =>
      '<div id="'+k+'-editor"'+(k===selected?'':' hidden')+'>'+
      (k==='playoffRoster'?'<label class="match-roster"><input type="checkbox" name="matchRegularSeason"'+
        (draft.matchRegularSeason?' checked':'')+'>Match regular season</label>':'')+
      '<div class="line-stat" aria-live="polite" data-size="'+k+'"></div>'+
      positions.map(key => slotRow(draft,k,key)).join('')+'</div>').join('');
}

export function setupPanel(g, draft, section, wizard){
  if(section==='start-week'){
    return '<form id="settings" class="week-editor" aria-labelledby="setup-title">'+
      '<section><h2 id="setup-title">League start</h2>'+startWeek(draft)+weekStatus+
      '<p class="line-stat" data-week-effect aria-live="polite"></p>'+
      '<div class="setup-footer"><div><button type="button" data-act="cancel-settings">Cancel</button>'+
      '<button type="submit" class="primary" disabled>Save changes</button></div></div></section></form>';
  }
  const roster = section === 'roster';
  const label = roster ? 'Roster settings' : 'Commissioner settings';
  const action = wizard ? (roster?'Save &amp; finish':'Save &amp; continue') : 'Save changes';
  const progress = wizard ? '<div class="setup-progress">Step '+(roster?3:2)+' of 3 · '+(roster?'League settings saved':'League created')+'</div>' : '';
  return '<form id="settings" aria-labelledby="setup-title">'+
    '<section>'+progress+'<h2 id="setup-title">'+label+'</h2>'+
      (roster?lineupEditor(draft):rules(g,draft))+'<div data-supply aria-live="polite"></div></section>'+
    '<aside><section class="setup-preview"><h3>After Week 18</h3>'+
      '<div class="setup-summary" aria-live="polite"></div>'+
      '<p>Players who miss the NFL playoffs keep their spots and score zero in the bracket.</p>'+
      '</section>'+
      '<div class="setup-footer"><p role="alert" hidden></p><div>'+
        '<button type="button" data-act="cancel-settings">'+(wizard?'Skip to league':'Cancel')+'</button>'+
        '<button type="submit" class="primary">'+action+'</button>'+
      '</div></div></aside></form>';
}

function preview(draft, roster, g){
  const cut = Number(draft.advance);
  const teams = 16 / cut;
  const keepers = rosterSize(draft.roster);
  const perTeam = rosterSize(draft.playoffRoster);
  const picks = teams * perTeam - keepers;
  const issue = Object.keys(phases).find(k => starters(draft[k]) < 1 || rosterSize(draft[k]) > 32);
  let problem = '';
  if(g&&draft.maxManagers<g.managers.length) problem = 'Increase the manager limit to include the '+g.managers.length+' managers who have joined.';
  else if(issue) problem = 'Choose at least one starter and at most 32 players for '+phases[issue].toLowerCase()+'.';
  else if(picks < 0){
    const minimum = Math.ceil(keepers/teams);
    problem = roster ? 'To fit all '+keepers+' keepers, raise the playoff roster to '+minimum+' per team or reduce the regular season roster.'
      : 'The playoff cut leaves too few keeper spots. Choose fewer finalists or increase the playoff roster to '+minimum+' per team first.';
  }else if(roster && g?.players){
    const limit = playoffCapacity(g.players,draft.playoffRoster);
    const joined = Math.max(2,g.managers.filter(m => !m.bot).length);
    if(perTeam > limit){
      problem = 'The current NFL pool allows up to '+limit+' players per playoff team. Remove '+count(perTeam-limit,'spot')+
        (draft.matchRegularSeason?' or turn off Match regular season in Playoffs to set a smaller roster.':'.');
    }else problem = openingIssue(draft.roster,g.players,joined);
  }
  const summary = '<strong>Top '+cut+' advance</strong>'+
    '<div class="row">Teams per finalist<b>'+teams+'</b></div>'+
    '<div class="row">Spots per team<b>'+perTeam+'</b></div>'+
    '<div class="line-stat">'+count(keepers,'keeper')+' + '+count(Math.max(0,picks),'pick')+' per finalist</div>'+
    (picks===0 ? '<p class="hint">Keepers fill every spot. Add playoff spots to draft again.</p>' : '')+
    (draft.playoffRoster.DEF||draft.playoffRoster.K||draft.playoffRoster.KDEF>1 ?
      '<p class="call">Only 12 NFL teams play on Wild Card weekend. Some of the 16 fantasy teams may leave slots open for zero points. One K/DEF Flex slot gives each team more options.</p>' : '');
  return {summary,problem};
}

export function bindSetup(form, draft, section, g){
  const roster = section === 'roster';
  const fields = form.elements;
  const find = selector => form.querySelector(selector);
  if(section==='start-week'){
    const update=()=>{
      draft.week=Number(fields.week.value);
      find('[data-week-effect]').textContent=draft.week===18?'Only Week 18 counts toward the playoffs.':'Weeks 17 and 18 count toward the playoffs.';
      find('[type="submit"]').disabled=draft.week===g.config.week||fields.week.selectedOptions[0]?.disabled;
    };
    fields.week.addEventListener('change',update);
    update();
    return fresh=>{g=fresh;update();};
  }
  const hint = (key, copy) => { find('[data-hint="'+key+'"]').textContent = copy; };
  function refresh(){
    if(roster){
      if(draft.matchRegularSeason) draft.playoffRoster = {...draft.roster};
      for(const phase of Object.keys(phases)){
        const line = draft[phase];
        const size = rosterSize(line);
        const label = count(size,'player')+(phase==='roster'?' per manager':' per team');
        find('[data-size="'+phase+'"]').textContent = label+' · '+count(starters(line),'starter')+' · '+(line.BN??0)+' bench';
        const linked = phase==='playoffRoster' && draft.matchRegularSeason;
        for(const key of positions){
          const input = fields.namedItem(phase+'.'+key);
          if(linked) input.value = line[key];
          input.disabled = linked;
          input.previousElementSibling.disabled = linked || input.valueAsNumber <= 0;
          input.nextElementSibling.disabled = linked || input.valueAsNumber >= 32;
        }
      }
    }else{
      for(const option of fields.advance.options) option.disabled = Number(option.value) > draft.maxManagers;
      if(draft.advance > draft.maxManagers){
        draft.advance = playoffCuts.filter(n => n<=draft.maxManagers).at(-1);
        fields.advance.value = String(draft.advance);
      }
      hint('method',draft.method==='points' ?
        (draft.week===17 ? 'Rank by total starter points in Weeks 17 and 18.' : 'Rank by Week 18 starter points.') :
        'Rank by win percentage, then points. Total points alone works well for a short season.');
      const teams=16/draft.advance,spots=rosterSize(draft.playoffRoster);
      hint('format',count(teams,'team')+' per finalist · '+count(spots,'spot')+' per team');
    }
    const {summary,problem} = preview(draft,roster,g);
    find('[data-supply]').innerHTML = problem?'':supplyNotice(draft.roster,g.players,draft.maxManagers);
    find('.setup-summary').innerHTML = summary;
    const warning = find('[role="alert"]');
    warning.textContent = problem;
    warning.hidden = !problem;
    find('[type="submit"]').disabled = !!problem;
  }
  function update(event){
    const field = event.target;
    if(field.matches('select')||field.name==='format'){
      draft[field.name] = ['maxManagers','week','advance'].includes(field.name) ? Number(field.value) : field.value;
    }else if(field.name==='matchRegularSeason'){
      draft.matchRegularSeason = field.checked;
    }else if(field.matches('input[type=number]') && !field.disabled && field.validity.valid){
      const [phase,key] = field.name.split('.');
      draft[phase][key] = field.valueAsNumber;
    }else return;
    refresh();
  }
  form.addEventListener('change',update);
  form.addEventListener('input',update);
  form.addEventListener('click',event => {
    const button = event.target.closest('button');
    if(!button) return;
    const {phase,delta} = button.dataset;
    if(phase){
      if(!form.reportValidity()) return;
      phaseByDraft.set(draft,phase);
      for(const tab of form.querySelectorAll('[data-phase]')){
        const active = tab.dataset.phase === phase;
        tab.setAttribute('aria-pressed',String(active));
        find('#'+tab.dataset.phase+'-editor').hidden = !active;
      }
    }else if(delta){
      const input = button.parentElement.querySelector('input');
      if(Number(delta)>0) input.stepUp(); else input.stepDown();
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
  });
  refresh();
  return fresh=>{
    if(!roster)find('[data-draft-summary]').innerHTML=draftSummary(fresh);
    if(!roster)find('[data-waiver-summary]').textContent=waiverSummary(fresh);
    if(!roster&&fresh.config.scoring&&find('[data-rate-summary]'))find('[data-rate-summary]').textContent=rateSummary(fresh.config.scoring);
    if(g.managers.length===fresh.managers.length && g.poolVersion===fresh.poolVersion)return;
    g=fresh;
    const joined=g.managers.filter(m=>!m.bot).length;
    if(!roster){
      find('[data-joined]').textContent=joined;
      for(const opt of fields.maxManagers.options)opt.disabled=+opt.value<joined;
    }
    refresh();
  };
}
