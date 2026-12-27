import {chromium} from 'playwright-core';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
const mod=path=>import(pathToFileURL(path));
const [{openStore},{createPushHome},{handlers},{createServer},{PostgresLeagueStore}] = await Promise.all(['rehearsal/live/store.mjs','rehearsal/live/home.mjs','rehearsal/live/game.mjs','apps/server/src/server.ts','apps/server/src/postgres-store.ts'].map(mod));
const db=process.env.PUSH_TEST_DATABASE_URL, database=process.env.TEST_DATABASE_URL;
for (const url of [db,database]) assert.equal(new URL(url).hostname,'127.0.0.1');
assert.notEqual(db,database);
const clubs=Array.from({length:32},(_,i)=>'C'+i);
const now=Date.UTC(2026,11,27,12);
const league=handlers({
  async fetchPool(){return Array.from({length:512},(_,i)=>({name:'Player '+i,team:clubs[i%32],rank:i+1,position:'WR',inactive:false,id:'espn-'+(1000+i)}))},
  async fetchWeek(period){return {period,asOf:now,points:{},games:Array.from({length:16},(_,i)=>({
    home:clubs[2*i],away:clubs[2*i+1],startsAt:Date.UTC(2027,0,1+7*(period-17),1,15),status:'scheduled'
  }))}}
},()=>now);


let server,store,push;
const base='http://127.0.0.1:4337', password=randomBytes(24).toString('hex');
async function start(){
  push=await openStore(db);
  await assert.rejects(PostgresLeagueStore.open(db,{schema:'mistaken_home'}),/cannot host the platform tables/);
  store=await PostgresLeagueStore.open(database,{schema:'home_qa'});
  server=createServer({store,port:4337,host:'127.0.0.1',preview:{username:'preview',password:randomBytes(32).toString('hex'),staticDir:resolve('apps/web/dist'),allowedOrigins:[base]},push:createPushHome(push,league,base)});
  await server.listen();
}
async function stop(){await server?.close();await push?.close();server=push=null}
const chrome=await chromium.launch({channel:'chrome',headless:true});
const errors=[];
const click=(p,act)=>p.locator('[data-act='+act+']').first().click();
const page=async width=>{
  const p=await chrome.newPage({viewport:{width,height:width>1000?900:844}});
  p.setDefaultTimeout(8500);
  p.on('pageerror',()=>errors.push('error'));
  return p;
};

let phase='starting', current;
const stage=(label,p)=>{phase=label;current=p;console.log('CHECK',label)};
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const field=(p,name)=>p.locator('.me-form input[name='+name+']');
async function shot(p,label){
  const width=p.viewportSize().width;
  await p.evaluate(()=>document.fonts.ready);
  await p.waitForTimeout(200);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  console.log('SCREEN',width,label,'passed');
  if (width!==320 && ['welcome','directory'].includes(label) && !(await p.locator('dialog, #invite, input[type=password]:not(:placeholder-shown)').count() && label==='directory')){
    const jpg=await p.screenshot({type:'jpeg',quality:72});
    for(const t of jpg.toString('base64').match(/.{1,6500}/g))console.log('SHOT-'+width+'-'+label+' '+t);
  }
}
async function account(p,create=false,name='casey_27'){
  stage('welcome '+p.viewportSize().width,p);
  await p.goto(base);
  await field(p,'username').waitFor();
  if(name==='casey_27')await shot(p,'welcome');
  stage(create?'registration':'sign-in',p);
  if(create)await button(p,'Create account').click();
  await field(p,'username').fill(name);
  await field(p,'password').fill(password);
  await p.locator('.me-form button[type=submit]').click();
  await button(p,'New league').waitFor();
  assert.equal(await p.locator('.ld-user').innerText(),'@'+name);
}
const names=['Spring Invitational','Sunday League','Tuesday Crew'];
async function create(p,i){
  stage('new '+names[i],p);
  await button(p,'New league').click();
  const dialog=p.getByRole('dialog');
  await dialog.getByText(['Fantasy Bracket','Season Long','Playoff Push'][i],{exact:true}).click();
  if(i===2){
    await button(dialog,'Set up Playoff Push').click();
    await p.locator('#room [name=label]').fill(names[i]);
    await p.locator('#room [name=name]').fill('Quinn');
    await p.locator('#room button').click();
    await p.locator('#invite').waitFor();
    stage('link saved Push',p);
    await p.goto(base);
    await button(p,'Link Playoff Push').click();
    await button(dialog,'Link Tuesday Crew as Quinn').click();
    await dialog.waitFor({state:'hidden'});
  }else{
    await p.getByPlaceholder(names[i]).fill(names[i]);
    if(i===0)await p.getByLabel('Member limit').selectOption('2');
    else await p.getByLabel('Member limit').fill('12');
    await button(dialog,'Create league').click();
    await button(dialog,'Create invite link').waitFor();
    if(i===0){
      await button(dialog,'Create invite link').click();
      await dialog.locator('input[readonly]').first().waitFor();
    }
  }
  await p.goto(base);
  await p.locator('.ld-league').filter({hasText:names[i]}).first().waitFor();
}
async function directory(p){
  stage('directory '+p.viewportSize().width,p);
  await p.goto(base);
  await p.locator('.ld-league').nth(2).waitFor();
  const cards=await p.locator('.ld-league').allInnerTexts();
  assert.equal(cards.length,3);
  for(const name of names)assert.ok(cards.some(text=>text.includes(name)));
  await shot(p,'directory');
}
async function logout(p){
  stage('sign out',p);
  await button(p,'My account').click();
  await button(p,'Sign out').click();
  await button(p.getByRole('dialog'),'Sign out').click();
  await field(p,'username').waitFor();
}
try{
  await start();
  const phone=await page(390),laptop=await page(1280),small=await page(320);
  await account(phone,true);
  for(let i=0;i<3;i++)await create(phone,i);
  await directory(phone);
  await account(laptop);
  await directory(laptop);
  stage('linked seat on another device',laptop);
  const opened=laptop.waitForResponse(r=>r.url().endsWith('/push/api/state'));
  await laptop.locator('a[href^="/push?seat="]').first().click();
  const state=await opened;
  assert.equal(state.status(),200);
  await laptop.getByText('Draft before kickoff',{exact:true}).waitFor();
  assert.equal(await laptop.locator('#invite, #code').count(),0);
  assert.equal(await laptop.evaluate(()=>localStorage.getItem('howie.push.nfl.v1')),null);
  const id=new URL(laptop.url()).searchParams.get('seat');
  assert.ok(id);
  await account(small,true,'avery_11');
  stage('separate account',small);
  assert.equal(await small.locator('.ld-league').count(),0);
  const status=await small.evaluate(async id=>{
    const r=await fetch('/api/platform');
    return (await fetch('/push/api/state',{method:'POST',headers:{'X-Howieszn-Viewer':r.headers.get('X-Howieszn-Viewer'),'X-Push-Link':id,'Content-Type':'application/json'},body:'{}'})).status;
  },id);
  assert.equal(status,403);
  await logout(small);
  await account(small);
  await directory(small);
  await logout(small);
  await laptop.goto('about:blank');
  stage('restart both stores',phone);
  await stop(); await start();
  await phone.reload();
  await phone.locator('.ld-league').nth(2).waitFor();
  await laptop.goto(base);
  await laptop.locator('.ld-league').nth(2).waitFor();
  await small.goto(base);
  await field(small,'username').waitFor();
  stage('new Push auto-link opt-in',laptop);
  await laptop.goto(base+'/?create=1');
  await laptop.locator('#room [name=label]').fill('Overtime');
  await laptop.locator('#room [name=name]').fill('Casey');
  const box=laptop.locator('#room input[type=checkbox]');
  await box.waitFor();
  assert.equal(await box.isChecked(),false);
  await box.check();
  await laptop.locator('#room button').click();
  const invite=await laptop.locator('#invite').inputValue();
  await laptop.locator('[data-link-status]').getByText('League linked.',{exact:false}).waitFor();
  await phone.goto(base);
  await phone.locator('.ld-league').filter({hasText:'Overtime'}).waitFor();
  stage('existing invite and opted-in member',small);
  await account(small,false,'avery_11');
  await small.goto(base+'/'+new URL(invite).hash);
  await small.locator('#room [name=name]').fill('Avery');
  const option=small.locator('#room input[type=checkbox]');
  await option.waitFor();
  assert.equal(await option.isChecked(),false);
  await option.check();
  await small.locator('#room button').click();
  await small.locator('[data-link-status]').getByText('League linked.',{exact:false}).waitFor();
  await small.goto(base);
  await small.locator('.ld-league').filter({hasText:'Overtime'}).waitFor();
  assert.equal(await small.locator('.ld-league').count(),1);
  await phone.reload();
  await phone.locator('.ld-league').filter({hasText:'Overtime'}).getByText('2 of 32 joined').waitFor();
  assert.equal(errors.length,0);
  console.log('PASS register, create, invite, link, all games, separate sessions, access denied, logout, restart');
}catch(e){
  console.log('FAIL',phase,e.name,e.code||'');
  if(phase==='starting')console.log(String(e.message).slice(0,160));
  if(current)console.log('UI',await current.evaluate(()=>[...document.querySelectorAll('h1,h2,h3,[role=alert],button')].map(n=>n.innerText.slice(0,70)).slice(0,28)).catch(()=>[]));
  process.exitCode=1;
}finally{await chrome.close();await stop()}
