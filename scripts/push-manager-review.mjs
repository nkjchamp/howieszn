import {chromium} from 'playwright-core';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

const mod=path => import(pathToFileURL('rehearsal/live/'+path+'.mjs'));
const [{openStore},{createServer,dispatcher},{handlers}]=await Promise.all(['store','server','game'].map(mod));
const db=process.env.PUSH_TEST_DATABASE_URL;
assert.equal(new URL(db).hostname,'127.0.0.1');
let store=await openStore(db);
const clubs=Array.from({length:32},(_,i)=>'C'+i);
const now=Date.UTC(2026,11,27,12);
const league=handlers({
  async fetchPool(){return Array.from({length:512},(_,i)=>({name:'Player '+i,team:clubs[i%32],rank:i+1,position:'WR',inactive:false,id:'espn-'+(1000+i)}))},
  async fetchWeek(period){return {period,asOf:now,points:{},games:Array.from({length:16},(_,i)=>({
    home:clubs[2*i],away:clubs[2*i+1],startsAt:Date.UTC(2027,0,1+7*(period-17),1,15),status:'scheduled'
  }))}}
},()=>now);

let server,base;
async function start(port=0){
  server=createServer({store,handlers:league});
  server.listen(port,'127.0.0.1');
  await once(server,'listening');
  base='http://127.0.0.1:'+server.address().port;
}
async function stop(){
  const stopped=once(server,'close'); server.close();server.closeAllConnections();await stopped;
  await store.close();
}
const chrome=await chromium.launch({channel:'chrome',headless:true});
const errors=[];
const click=(p,act)=>p.locator('[data-act='+act+']').first().click();
const page=async width=>{
  const p=await chrome.newPage({viewport:{width,height:width>1000?900:844}});
  p.setDefaultTimeout(8500);
  p.on('pageerror',()=>errors.push('error'));
  return p;
};
async function step(p,width,label){
  const state=await p.evaluate(()=>({width:document.documentElement.scrollWidth,bot:/\bBot \d+/.test(document.body.innerText)}));
  assert.ok(state.width<=width+1);
  assert.equal(state.bot,false);
  console.log('SCREEN',width,label,'passed');
  // Only take pictures of uncredentialed home and create pages.
  if(width!==320 && ['home','create','settings'].includes(label)&&!await p.locator('#invite').count()){
    const jpg=await p.screenshot({type:'jpeg',quality:67});
    for(const text of jpg.toString('base64').match(/.{1,6500}/g)) console.log('SHOT-'+width+'-'+label+' '+text);
  }
}
try{
  await start();
  for(const width of [390,1280,320]){
    const h=await page(width);
    await h.goto(base);
    await h.getByRole('heading',{name:'My leagues'}).waitFor();
    await h.locator('#feed .live').waitFor();
    assert.equal(await h.locator('form#room').count(),0);
    await step(h,width,'home');
    await h.getByRole('link',{name:'Create league',exact:true}).click();
    await h.locator('#feed .live').waitFor();
    assert.equal(await h.locator('[name=count]').count(),0);
    const cap=h.locator('[name=maxManagers]');
    assert.equal(await cap.inputValue(),'32');
    assert.equal(await cap.isVisible(),false);
    await step(h,width,'create');
    const custom=width===320;
    await h.locator('#room summary').click();
    await cap.selectOption('3');
    assert.equal(await h.locator('[name=advance]').inputValue(),'2');
    await step(h,width,'settings');
    if(!custom){await cap.selectOption('32');await h.locator('[name=advance]').selectOption('4');}
    await h.locator('#room summary').click();
    await h.locator('[name=label]').fill('Fictional League '+width);
    await h.locator('[name=name]').fill('Quinn');
    await h.locator('#room button').click();
    const invitation=await h.locator('#invite').inputValue();
    assert.ok(invitation.startsWith(base+'/#'));
    assert.equal(await h.locator('[data-act=start]').count(),0);
    await click(h,'race');await step(h,width,'standings');
    await click(h,'league');await step(h,width,'league');
    await click(h,'play');
    const friend=await page(width);
    await friend.goto(invitation);
    await friend.locator('#room [name=name]').fill('Taylor');
    assert.equal(await friend.locator('[name=label]').count(),0);
    await friend.locator('#room button').click();
    await friend.getByText(/Waiting for the commissioner/).waitFor();
    assert.equal(await friend.locator('#invite,[data-act=start]').count(),0);
    assert.equal(new URL(friend.url()).hash,'');
    await h.reload();await click(h,'open');
    await h.getByRole('button',{name:'Start draft with 2 managers'}).waitFor();
    await step(h,width,'lobby');
    if(!custom)assert.equal(await h.locator('[name=startCut]').inputValue(),'2');
    if(custom){
      const third=await page(width);await third.goto(invitation);
      await third.locator('[name=name]').fill('Third');
      await third.locator('#room button').click();
      await third.getByText(/Waiting for the commissioner/).waitFor();
      await third.close();
      await h.getByRole('button',{name:'Start draft with 3 managers'}).waitFor();
      assert.equal(await h.locator('#invite').count(),0);
    }
    let consent='';
    h.once('dialog',d=>{consent=d.message();d.dismiss()});
    await click(h,'start');
    assert.ok(consent.includes(custom?'3 managers':'Top 4 to Top 2'));
    await h.locator('[data-act=start]').waitFor();
    h.once('dialog',d=>d.accept());await click(h,'start');
    await h.getByText('Pick 1 of '+(custom?18:12),{exact:true}).waitFor();
    await step(h,width,'draft');
    await click(h,'auto');
    await h.getByText('Pick 2 of '+(custom?18:12),{exact:true}).waitFor();
    await friend.reload();await click(friend,'open');await click(friend,'auto');
    await friend.getByText('Pick 3 of '+(custom?18:12),{exact:true}).waitFor();
    const port=server.address().port;
    await stop();store=await openStore(db);await start(port);
    await h.reload();await click(h,'open');
    await h.getByText('Pick 3 of '+(custom?18:12),{exact:true}).waitFor();
    await h.close();await friend.close();
    console.log('PASS',width,'home, create, join, confirm, picks, PostgreSQL reopen');
  }
  const send=dispatcher(store,league);
  const host=await send('/api/create',{name:'Quinn',config:{maxManagers:3,advance:2}});
  const invite=host.invite;
  const friend=await send('/api/join',{invite,name:'Sam'});
  const race=await Promise.allSettled(['A','B'].map(name=>send('/api/join',{invite,name})));
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
  const auth='Bearer '+host.token;
  await assert.rejects(send('/api/act',{revision:1,action:{type:'start'}},auth),{status:409});
  const d=await send('/api/act',{revision:2,action:{type:'start'}},auth);
  assert.equal(d.game.turns.length,18);
  assert.equal((await send('/api/state',{},'Bearer '+friend.token)).seat,1);
  assert.equal(errors.length,0);
  console.log('PASS last seat, stale start, stable seat identity, zero page errors');
} catch(error) {
  console.error('FAIL',String(error).replace(/[A-Za-z0-9_-]{40,}/g,'[redacted]').slice(0,440));
  process.exitCode=1;
} finally {
  await chrome.close();
  if(server?.listening)await stop();
}