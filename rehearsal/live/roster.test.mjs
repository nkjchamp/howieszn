import assert from 'node:assert/strict';
import test from 'node:test';
import {
  positions, normalizeRoster, rosterSpec, starters, rosterSize, allowsPosition,
  fitLine, bestLine, canFill, createEligibility,
} from './roster.mjs';

const players = Object.fromEntries(['QB','RB','WR','TE','K','DEF'].flatMap(position =>
  [1,2,3,4].map(i => [position[0]+i,{position}])));

test('each stage has a separate canonical roster and old drafts retain their original sizes', () => {
  assert.deepEqual(positions,['QB','RB','WR','TE','FLEX','SUPERFLEX','K','DEF','KDEF','BN']);
  assert.deepEqual(rosterSpec({size:7}),{QB:0,RB:0,WR:0,TE:0,FLEX:0,SUPERFLEX:4,K:0,DEF:0,KDEF:0,BN:3});
  assert.deepEqual(rosterSpec({size:4},true),normalizeRoster({SUPERFLEX:6,BN:2}));
  const config = {roster:{QB:1,FLEX:2,BN:2},playoffRoster:{WR:2,TE:1,BN:1}};
  assert.equal(starters(rosterSpec(config)),3);
  assert.equal(rosterSize(rosterSpec(config)),5);
  assert.equal(rosterSize(rosterSpec(config,true)),4);
  assert.equal(rosterSize(normalizeRoster({SUPERFLEX:1,BN:31})),32);
  for (const raw of [null,[],{},false,{BN:2},{QB:'1'},{QB:1,WR:undefined},{QB:1,BN:null},
      {QB:true},{QB:0.5},{QB:1,FLEX:-1},{QB:1,BN:32},{QB:33},{TE:1,DST:0},{QB:Infinity},
      {K:0.5},{DEF:33},{KDEF:-1},{K:1,KDEF:1,DEF:1,BN:30}]) {
    assert.throws(() => normalizeRoster(raw),{public:true});
  }
});

test('K and DEF take their own slots before K/DEF Flex and cannot use offensive slots', () => {
  const spec = normalizeRoster({K:1,DEF:1,KDEF:1,FLEX:1,SUPERFLEX:1,BN:1});
  assert.equal(starters(spec),5);
  assert.equal(rosterSize(spec),6);
  assert.deepEqual(fitLine(spec,['K1','K2','D1','Q1','R1'],players),['K','KDEF','DEF','SUPERFLEX','FLEX']);
  assert.deepEqual(fitLine(spec,['D2','D1','K1'],players),['DEF','KDEF','K']);
  assert.equal(fitLine(spec,['K1','K2','K3'],players),null);
  assert.equal(fitLine(spec,['D1','D2','D3'],players),null);
  assert.equal(fitLine({KDEF:1},['R1'],players),null);
  assert.deepEqual(bestLine(spec,['K1','K2','K3','D1','D2','W1','Q1'],players),['K1','K2','D1','W1','Q1']);
});

test('only enabled specialists enter the pool and neither group can cover shortages in the other', () => {
  const pool = spec => ['QB','RB','WR','TE','K','DEF','KDEF'].filter(p => allowsPosition(spec,p));
  assert.deepEqual(pool({SUPERFLEX:1}),['QB','RB','WR','TE']);
  assert.deepEqual(pool({K:1}),['QB','RB','WR','TE','K']);
  assert.deepEqual(pool({DEF:1}),['QB','RB','WR','TE','DEF']);
  assert.deepEqual(pool({KDEF:1}),['QB','RB','WR','TE','K','DEF']);
  assert.ok(!canFill({QB:1,BN:1},[[]],['Q1','K1'],players));
  const spec = {DEF:1,KDEF:1,SUPERFLEX:1,FLEX:1};
  assert.ok(canFill(spec,[[]],['R1','Q1','D1','K1'],players));
  assert.ok(!canFill(spec,[[]],['R1','K2','D1','K1'],players));
  assert.ok(!canFill(spec,[[]],['R1','Q1','D1','R2'],players));
  assert.ok(!canFill(spec,[[]],['R1','Q1','K1','K2'],players));
  assert.ok(canFill({KDEF:1,BN:1},[[]],['D1','D2'],players));
});

test('line labels preserve input order, use narrow slots first and keep bench picks out', () => {
  const spec = normalizeRoster({QB:1,RB:1,FLEX:1,SUPERFLEX:1,BN:2});
  const initial = ['W1','Q1','Q2','R1'];
  assert.deepEqual(fitLine(spec,initial,players),['FLEX','QB','SUPERFLEX','RB']);
  assert.equal(fitLine(spec,['Q1','Q2','Q3'],players),null);
  assert.equal(fitLine(spec,['Q1','Q1'],players),null);
  assert.equal(fitLine(spec,['missing'],players),null);
  assert.equal(fitLine(spec,[...initial,'T1'],players),null);
  assert.deepEqual(fitLine(spec,['T1','T2'],players),['FLEX','SUPERFLEX']);
  const ranked = ['W1','W1','Q1','Q2','T1','Q3','R1','R2'];
  assert.deepEqual(bestLine(spec,ranked,players),initial);
  assert.deepEqual(bestLine(spec,['Q1','Q2','Q3'],players),['Q1','Q2']);
  assert.deepEqual(bestLine(rosterSpec({size:6}),ranked,players),['W1','Q1','Q2','T1']);
  assert.equal(spec.FLEX,1);
});

test('aggregate supply covers mandatory positions, non-QB FLEX and distinct bench players', () => {
  const spec = normalizeRoster({TE:1,FLEX:1,BN:1});
  const rosters = [['Q1'],['T1']];
  assert.ok(canFill(spec,rosters,['T2','W1','R1','Q2'],players));
  assert.ok(!canFill(spec,rosters,['W1','W2','R1','Q2'],players));
  assert.ok(!canFill(spec,rosters,['T2','W1','Q2','Q3'],players));
  assert.ok(!canFill(spec,rosters,['T2','W1','R1','R1','Q1'],players));
  assert.ok(!canFill(spec,[['Q1','Q2'],['T1']],['T2','W1','R1','T3'],players));
  assert.ok(canFill(rosterSpec({size:4}),[[]],['Q1','W1','Q2','W2'],players));
});

function draft(roster, rows, available, turns) {
  return {
    config:{roster}, players, managers:rows.map(ids => ({roster:ids})),
    picks:[], turns:turns.map(seat => ({seat})), available,
  };
}

test('bench picks protect other managers’ dedicated and shared specialty slots', () => {
  const room = draft({DEF:1,KDEF:1,BN:1},[['K1','D1'],['Q1']],['D2','K2','W1'],[0,1,1]);
  assert.deepEqual(room.available.filter(createEligibility(room)),['W1']);
  room.available.push('K3');
  assert.deepEqual(room.available.filter(createEligibility(room)),['K2','W1','K3']);
  const old = draft({SUPERFLEX:1,BN:1},[['W1']],['D1','K1','Q1'],[0]);
  assert.deepEqual(old.available.filter(createEligibility(old)),['Q1']);
});

test('a short playoff field protects the last defense for a strict slot even with extra kickers', () => {
  const g = {
    config:{playoffRoster:{DEF:1,KDEF:1,SUPERFLEX:1}},players,shortHanded:true,
    teams:[{roster:['D1','D2']},{roster:[]}],picks:[],
    turns:[0,1,1,1].map(team => ({team})),available:['D3','K1','K2','Q1'],
  };
  assert.deepEqual(g.available.filter(createEligibility(g)),['K1','K2','Q1']);
});

test('14 NFL defenses cover as many of the 16 playoff teams as possible without stalling', () => {
  const playoffRoster = {DEF:1,SUPERFLEX:1};
  const pool = Object.fromEntries(Array.from({length:32}, (_,i) => [String(i), {position:i<14?'DEF':'QB'}]));
  const teams = Array.from({length:16}, () => ({roster:[]}));
  const turns = teams.flatMap((_,team) => [{team},{team}]);
  const g = {config:{playoffRoster},teams,players:pool,turns,picks:[],available:Object.keys(pool)};
  assert.ok(!canFill(playoffRoster,teams.map(t => t.roster),g.available,pool));
  g.shortHanded = true;
  for (const {team} of turns) {
    const id = g.available.find(createEligibility(g));
    assert.ok(id);
    teams[team].roster.push(id);
    g.picks.push({team,id});
    g.available.splice(g.available.indexOf(id),1);
  }
  const lines = teams.map(t => bestLine(playoffRoster,t.roster,pool));
  assert.equal(lines.filter(line => line.length===2).length,14);
  assert.equal(lines.flat().length,30);
});

test('an opening pick may not exhaust another team’s strict position or FLEX supply', () => {
  const g = draft({TE:1,FLEX:1,BN:1},[['T1','W1'],['Q1']],['Q2','T2','R1'],[0,1,1]);
  const original = structuredClone(g);
  assert.deepEqual(g.available.filter(createEligibility(g)),['Q2']);
  assert.deepEqual(g,original);
  assert.equal(createEligibility(g)('T1'),false);
  assert.equal(createEligibility(g)('missing'),false);
  // Reversing the next owner changes the outcome. Check the actual next
  // turn after an earlier pick, including the team's remaining turn count.
  g.turns = [{seat:0},{seat:1},{seat:1},{seat:0}];
  g.picks = [{seat:0,id:'T1'}];
  assert.deepEqual(g.available.filter(createEligibility(g)),['T2','R1']);
  g.turns.pop();
  assert.deepEqual(g.available.filter(createEligibility(g)),['T2','R1']);
  g.turns.pop();
  assert.deepEqual(g.available.filter(createEligibility(g)),[]);
  g.picks = g.turns.slice();
  assert.equal(createEligibility(g)('T2'),false);
});

for (const format of ['team','pool']) test(format+' picks protect the assigned playoff team and count keepers once', () => {
  const g = {
    config:{format,playoffRoster:{QB:1,FLEX:1}},
    // Keeper Q1 missed the NFL playoffs. It still consumes a QB draft spot.
    players:{...players,Q1:{position:'QB',team:'OUT'}}, field:['IN'],
    teams:[{seat:0,roster:['W1'],keepers:['W1']},{seat:0,roster:['Q1'],keepers:['Q1']}],
    picks:[],turns:[{seat:0,team:1},{seat:0,team:0}],available:['Q2','R1','Q1'],
  };
  assert.deepEqual(g.available.filter(createEligibility(g)),['R1']);
  g.turns.reverse();
  assert.deepEqual(g.available.filter(createEligibility(g)),['Q2']);
});

test('short-handed playoffs preserve maximum achievable coverage and still finish the draft', () => {
  const g = {
    config:{playoffRoster:{TE:1,QB:1}},players,
    teams:[{seat:0,roster:['W1']},{seat:1,roster:['Q1']}],
    picks:[], turns:[{seat:0,team:0},{seat:1,team:1}],available:['T1','Q2','R1'],
  };
  assert.deepEqual(g.available.filter(createEligibility(g)),[]);
  g.shortHanded = true;
  assert.deepEqual(g.available.filter(createEligibility(g)),['Q2']);
  g.teams[0].roster.push('Q2');
  g.picks.push({seat:0,team:0,id:'Q2'});
  g.available = ['T1','R1'];
  assert.deepEqual(g.available.filter(createEligibility(g)),['T1']);
  g.available = ['R1'];
  assert.deepEqual(g.available.filter(createEligibility(g)),['R1']);
  const opening = draft({QB:1},[[]],['R1'],[0]);
  assert.equal(createEligibility(opening,true)('R1'),false);
});
