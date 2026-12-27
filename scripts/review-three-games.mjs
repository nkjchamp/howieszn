// Run against the self-contained, fictional draft rehearsal. Never read live accounts.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
const url = pathToFileURL('.local/Howie-SZN-Draft.html').href;
await mkdir('.local/review', {recursive:true});
const browser = await chromium.launch({channel:'chrome',headless:true});
let failures=0;
for(const width of [390, 1280, 320]){
 const height=width>1000?900:844;
 const ctx=await browser.newContext({viewport:{width,height},offline:true});
 const p=await ctx.newPage();
 p.setDefaultTimeout(3500);
 const errors=[];
 p.on('pageerror', e=>errors.push(e.message));
 const btn=name=>p.getByRole('button',{name,exact:true});
 const step=async label=>{
   await p.evaluate(()=>document.fonts.ready);
   await p.waitForTimeout(150);
   const shape=await p.evaluate(()=>({
      width:document.documentElement.scrollWidth,
      overflow:[...document.querySelectorAll('dialog[open],dialog[open] .modal-body')].filter(n=>n.scrollWidth>n.clientWidth+2).length,
   }));
   console.log('SCREEN',width,label,shape);
   if(shape.width>width+1 || shape.overflow) failures++;
   const jpg=await p.screenshot({path:'.local/review/'+width+'-'+label+'.jpg',type:'jpeg',quality:58});
   if((width===390 || width===1280) && ['home','history','bracket','swap','kickoff'].includes(label)){
     const lines=jpg.toString('base64').match(/.{1,6500}/g);
     for(const line of lines)console.log('SHOT-'+width+'-'+label+' '+line);
   }
 };
 const run=async(label,test)=>{
   try{
     await p.goto(url);await p.evaluate(()=>sessionStorage.clear());await p.reload();
     await p.locator('.ld-banner').waitFor();
     await test();
     console.log('PASS',width,label);
   }catch(e){
     failures++;
     console.error('FAIL',width,label,String(e).slice(0,640),(await p.locator('body').innerText()).slice(0,630));
   }
 };
 await run('home',async()=>{
   await step('home');
   const input=p.locator('input[type=search]');
   const before=(await input.boundingBox()).y;
   await input.fill('Fall');
   assert.equal((await input.boundingBox()).y,before);
   if(width<=720) await btn('Filters').click();
   await p.getByLabel('Filter seasons').selectOption('past');
   await p.locator('input[type=search]').fill('Fall 2026');
   assert.equal(await p.locator('.ld-league').count(),1);
   assert.match(await p.locator('.ld-league').innerText(),/2026/);
   await step('history');
   await btn('Clear filters').click();
   await p.getByRole('button',{name:/See rivalries/}).click();
   await btn('My leagues in this group').click();
   assert.equal(await p.locator('.ld-league').count(),2);
   await p.getByLabel('View as').selectOption('Morgan');
   assert.equal(await p.locator('.ld-league').count(),1);
   assert.equal(await btn('Playoffs').count(),0);
   assert.equal(await btn('Season Long').count(),0);
 });
 await run('playoffs',async()=>{
   await btn('Playoffs').click();
   await btn('Review all lineups').focus();
   await p.keyboard.press('Enter');
   await p.getByRole('dialog').waitFor();
   await p.keyboard.press('Escape');
   await p.getByRole('dialog').waitFor({state:'hidden'});
   await btn('Simulate first half').click();
   await p.getByRole('dialog').waitFor();
   await step('kickoff');
   await btn('Apply & play').click();
   await btn('Finish round').waitFor();
   await p.reload();
   await btn('Finish round').click();
   await btn('Next round').click();
   await btn('Simulate first half').waitFor();
   await step('divisional');
 });
 await run('season',async()=>{
   await btn('Season Long').click();
   await btn('Compare reserves').click();
   await btn('Keep current lineup').click();
   await btn('Compare reserves').click();
   await p.locator('dialog').getByRole('button',{name:/Avery Chen/}).first().click();
   const target=p.locator('dialog').getByRole('button',{name:/Bench Roy Marks/});
   await target.scrollIntoViewIfNeeded();
   await step('swap');
   await target.click();
   await p.getByText(/lineup updated/).waitFor();
   await p.reload();
   await btn('Start Roy Marks').waitFor();
   await step('roster');
 });
 await run('bracket',async()=>{
   await btn('Bracket').click();
   await btn('Open East play-in').click();
   await btn('Away win').click();
   await btn('Apply play-in').click();
   await btn('Bracket').click();
   await p.locator('details.tt-preview summary').click();
   const box=p.locator('.tt-preview-body');
   const select=p.getByLabel('Matchup to preview');
   await select.selectOption({index:0});
   const before=await p.evaluate(()=>JSON.stringify(sessionStorage));
   for(const example of ['Win by 5','Push','Cover','Upset']){
     await box.getByRole('button',{name:example,exact:true}).click();
     assert.equal(await box.locator('h3').innerText(),{
       'Win by 5':'Casey takes Cedar Heights', Push:'Lee keeps Cedar Heights',
       Cover:'Lee keeps Cedar Heights',Upset:'Casey keeps Summit Tech'
     }[example]);
     if(example==='Push'){
       await p.locator('.tt-preview').evaluate(el=>el.scrollIntoView({block:'center'}));
       await step('bracket');
     }
   }
   assert.equal(await p.evaluate(()=>JSON.stringify(sessionStorage)),before);
 });
 if(errors.length){console.error('PAGE ERROR',errors.slice(0,2));failures++}
 await ctx.close();
}
await browser.close();
if(failures)throw Error(failures+' browser checks need review');
