import assert from 'node:assert/strict';
import test from 'node:test';
import {handlers} from './game.mjs';
import {draftPlan} from './field.mjs';
import {createPractice, practiceDefaults, practicePick, simulateOpponents, undoPracticePick} from './practice.mjs';
import {createEligibility} from './roster.mjs';

const clubs='DEN NE JAX PIT HOU BUF LAC SEA CHI PHI CAR LAR SF WSH IND BAL MIA CIN KC CLE LV NYJ TEN GB MIN DET TB ATL DAL NO NYG ARI'.split(' ');
const kickoff=p=>Date.UTC(2027,0,p===18?10:16,18);
async function fixture(config={},count=1){
  let now=kickoff(18)-3600000;
  const source={
    async fetchPool(){
      const players=Array.from({length:512},(_,i)=>({
        id:'espn-'+(i+1),team:clubs[i%32],rank:i+1,name:'Player '+(i+1),
        position:['WR','QB','TE','RB'][Math.floor(i/32)%4],inactive:false,
      }));
      return players.concat(clubs.map((team,i)=>({id:'def-'+team,team,rank:513+i,name:team,position:'DEF',inactive:false})));
    },
    async fetchField(){return {teams:clubs.slice(0,14),byes:[clubs[0],clubs[7]]};},
    async fetchWeek(period){
      const slate=period===19?clubs.slice(0,14).filter((_,i)=>i!==0&&i!==7):clubs;
      const startsAt=kickoff(period),complete=now>=startsAt;
      const games=Array.from({length:slate.length/2},(_,i)=>({
        away:slate[2*i],home:slate[2*i+1],startsAt,id:'game-'+i,
        status:complete?'final':'scheduled',complete,winner:complete?slate[2*i]:null,
      }));
      return {games,period,asOf:now,complete,points:{}};
    },
  };
  const api=handlers(source,()=>now);
  let g=await api.createGame({week:18,maxManagers:32,advance:4,...config},'Host');
  for(let i=1;i<count;i++)g=await api.joinGame(g,'Coach '+i);
  const act=(game,action,seat=0)=>api.applyAction(game,seat,action);
  const advance=async()=>{
    const week=await act(await act(g,{type:'start'}),{type:'finish'});
    now=kickoff(18)+3600000;
    return act(week,{type:'advance',period:18});
  };
  return {g,act,advance};
}
function finish(d){
  simulateOpponents(d);
  while(d.picks.length<d.turns.length)practicePick(d);
}

test('one joined manager can rehearse a 32-seat draft without changing any committed field',async()=>{
  const {g}=await fixture({roster:{WR:1,DEF:1,BN:1},playoffRoster:{WR:1,BN:1}});
  const untouched=structuredClone(g);
  const d=createPractice(g,0,{count:32,slot:32,style:'snake'});
  simulateOpponents(d);
  assert.equal(d.picks.length,31);
  const fits=createEligibility(d);
  const id=d.available.filter(fits).at(-1);
  practicePick(d,id);
  assert.equal(d.picks.length,32); // Last in round one is first in round two.
  assert.equal(d.picks.at(-1).id,id);
  assert.throws(()=>practicePick(d,id),/remaining slots/);
  finish(d);
  assert.equal(d.picks.length,96);
  assert.equal(new Set(d.picks.map(t=>t.id)).size,96);
  assert.ok(d.managers.every(m=>m.roster.some(id=>g.players[id].position==='DEF')));
  assert.throws(()=>practicePick(d),/already/);
  assert.deepEqual(g,untouched);
});

test('defaults follow the saved order and any member can undo picks through the next opponent run',async()=>{
  const {g,act}=await fixture({advance:2},3);
  const plan={...draftPlan(g),style:'linear',order:[2,0,1]};
  const lobby=await act(g,{type:'draft-plan',plan});
  assert.deepEqual(practiceDefaults(lobby,1),{count:3,slot:3,style:'linear'});
  const d=createPractice(lobby,1);
  simulateOpponents(d);
  const snapshot=structuredClone(d);
  practicePick(d);
  assert.equal(d.picks.length,5);
  undoPracticePick(d);
  assert.deepEqual(d,snapshot);
  finish(d);
  const week=await act(await act(lobby,{type:'start'}),{type:'finish'});
  assert.deepEqual(d.picks.map(p=>p.id),week.picks.map(p=>p.id));
  assert.deepEqual(d.managers[d.me].roster,week.managers[1].roster);
  assert.throws(()=>createPractice(week,1),/before your draft/);
  assert.throws(()=>createPractice(lobby,1,{count:3,slot:4,style:'linear'}),/valid draft/);
  assert.throws(()=>createPractice(lobby,3),/before your draft/);
});

for(const format of ['pool','team'])for(const style of ['snake','linear']){
  test('playoff practice matches saved '+format+' '+style+' picks, order and keepers',async()=>{
    const {advance,act}=await fixture({roster:{SUPERFLEX:3,BN:2},format,style},5);
    let cut=await advance();
    const order=[...cut.finalists].reverse();
    cut=await act(cut,{type:'draft-plan',plan:{...draftPlan(cut),order,style}});
    const seat=order[2];
    if(format==='team'){
      const ids=cut.teams.flatMap((t,i)=>t.seat===seat?[i]:[]);
      const [from,to]=ids;
      cut=await act(cut,{type:'move',period:19,from,to,id:cut.teams[from].keepers[0]},seat);
    }
    const out=cut.managers.findIndex((_,i)=>!order.includes(i));
    assert.throws(()=>createPractice(cut,out),/before your draft/);
    const before=structuredClone(cut);
    const d=createPractice(cut,seat);
    simulateOpponents(d);
    const first=structuredClone(d);
    practicePick(d);
    undoPracticePick(d);
    assert.deepEqual(d,first);
    finish(d);
    assert.deepEqual(cut,before);
    const actual=await act(await act(cut,{type:'advance',period:19}),{type:'finish'});
    assert.deepEqual(d.picks,actual.picks);
    assert.deepEqual(d.teams.map(t=>t.roster),actual.teams.map(t=>t.roster));
  });
}
