import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlayers, waiverDraft, waiverEditor, waiverReview, waiverSummary} from './players.mjs';
import {defaultWaivers, applyWaiver} from './waivers.mjs';

function game(){
  const now=Date.UTC(2026,11,30,12);
  const player=(id,position)=>[id,{id,name:'Player <'+id+'>',team:'KC',position,rank:3,average:12.1}];
  return {
    phase:'week',week:17,now,config:{waivers:defaultWaivers(),roster:{WR:1,BN:1}},
    managers:[{name:'A',roster:['a','b'],line:['a']},{name:'B',roster:['c','d'],line:['c']}],
    players:Object.fromEntries([player('a','WR'),player('b','WR'),player('c','WR'),player('d','WR'),
      player('e','WR'),player('f','RB'),player('k','K'),player('def','DEF')]),
    live:{period:17,asOf:now,games:[{home:'KC',away:'CLE',status:'scheduled',startsAt:now+48*3600000}]},
  };
}

test('waiver editor and review agree on budget, clearing day and season limits',()=>{
  const g=game();
  const draft=waiverDraft(g);
  for(const key of Object.keys(draft))assert.ok(waiverEditor().includes('name="'+key+'"'));
  Object.assign(draft,{budget:75,minimum:1,hour:1,clearDay:4,limit:3});
  assert.equal(waiverSummary(g),'FAB · $100');
  g.config.waivers=draft;
  assert.match(waiverReview(g),/\$75.*\$1 minimum.*1 AM ET.*Thursday.*3 pickups per week/);
  delete g.config.waivers;
  assert.equal(waiverSummary(g),'Pickups off');
  g.phase='lobby';
  assert.equal(waiverSummary(g),'FAB · $100');
});

test('Players respects specialist slots, live game locks, and old rooms',()=>{
  const g=game(),render=()=>createPlayers().render(g,0);
  assert.match(render(),/Player &lt;e&gt;/);
  assert.doesNotMatch(render(),/Player <e>|value="K"|value="DEF"/);
  g.config.roster.KDEF=1;
  assert.match(render(),/value="K".*value="DEF".*value="K\/DEF"/);
  assert.match(render(),/aria-label="Add Player &lt;e&gt;"/);
  g.live.games[0].status='live';
  assert.match(render(),/aria-label="Claim Player &lt;e&gt;".*Week 18/);
  g.live=null;
  assert.match(render(),/Pickups are paused/);
  assert.doesNotMatch(render(),/data-market="select"/);
  delete g.config.waivers;
  assert.match(render(),/Pickups are off/);
});

test('a manager sees private claims and the league only sees completed acquisitions',()=>{
  const g=game();
  applyWaiver(g,0,{type:'add-player',period:17,id:'e',drop:'a'},g.now);
  const render=seat=>createPlayers().render(g,seat);
  assert.match(render(1),/Added Player &lt;e&gt;<\/b>.*Dropped Player &lt;a&gt;/);
  applyWaiver(g,1,{type:'claim-player',period:17,id:'a',drop:'c',bid:27},g.now);
  assert.match(render(1),/\$27.*Drop Player &lt;c&gt;/);
  assert.doesNotMatch(render(0),/\$27|Edit claim|Cancel claim/);
});

test('a pending bid and starter warning survive a refresh, and a stale move cannot submit',async()=>{
  const g=game(),view=createPlayers(),events={},sent=[];
  g.config.waivers.continuous=true;
  const host={addEventListener:(name,handler)=>events[name]=handler,querySelector:()=>({focus(){}})};
  view.render(g,0);
  view.bind({querySelector:()=>host,getAttribute:()=>null},action=>sent.push(action));
  const click=market=>events.click({target:{closest:()=>({dataset:{market,id:'f'}})}});
  await click('select');
  events.input({target:{id:'market-bid',value:'11'}});
  events.input({target:{id:'market-drop',value:'a'}});
  const review=view.render(structuredClone(g),0);
  assert.match(review,/id="market-bid".*value="11"/);
  assert.match(review,/leaves a slot open/);
  assert.match(review,/\$89 left/);
  g.now+=24*3600000;
  g.live.asOf=g.now;
  assert.match(view.render(g,0),/Availability changed/);
  await click('submit');
  assert.deepEqual(sent,[]);
});

test('My claims shows the latest personal waiver outcome and links to activity',()=>{
  const g=game(),view=createPlayers();
  const award={seat:0,week:17,id:'f',drop:'a',at:g.now,bid:24,kind:'waiver'};
  g.waiverState={priority:[1,0],spent:[24,0],adds:{17:[2,1]},holds:{},claims:[],history:[
    {...award,seat:1,id:'c',bid:12},
    {...award,id:'e',bid:0,kind:'free'},
    award,
  ]};
  view.saved({type:'claim-player'});
  const result=view.render(g,0);
  assert.match(result,/data-pane="claims"/);
  assert.match(result,/Won Player &lt;f&gt; · \$24.*Week 17 · Dropped Player &lt;a&gt;.*View activity/);
  assert.doesNotMatch(result,/Won Player &lt;c&gt;/);
  g.waiverState.history.unshift({...award,id:'b',bid:9,reason:'Another manager won this player.'});
  assert.match(view.render(g,0),/Missed Player &lt;b&gt; · \$9.*Another manager won this player/);
  assert.doesNotMatch(createPlayers().render(g,1),/Another manager won this player/);
});
