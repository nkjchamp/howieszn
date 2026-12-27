import assert from 'node:assert/strict';
import test from 'node:test';
import { baseScoring, scoreFixturePerformance } from '../../packages/domain/src/scoring.ts';
import { pointValue } from './field.mjs';
import {
  defaultScoring, normalizeScoring, isDefaultScoring, scoreLine, scoreFeed,
} from './scoring.mjs';

const points = (value, enabled = true) => ({enabled,value,mode:'points'});
const players = {
  te:{team:'SEA',position:'TE'}, wr:{team:'SEA',position:'WR'},
  qb:{team:'SEA',position:'QB'}, rb:{team:'SEA',position:'RB'},
  kicker:{team:'SEA',position:'K'}, defense:{team:'SEA',position:'DEF'},
  other:{team:'PIT',position:'WR'},
};
const final = {away:'SEA',home:'PIT',status:'final',winner:'SEA',scores:[17,10],complete:true};
const fact = (stats,team='SEA') => ({stats,winBonusEligible:true,team});
const slate = (facts,game=final) => ({
  period:17,games:[game],points:{},facts,complete:game.complete,partial:false,
});

test('fresh league defaults reproduce Classic half-PPR without sharing editable rules', () => {
  const rules = defaultScoring();
  assert.deepEqual(rules.base,baseScoring());
  assert.equal(Object.keys(rules.base).length,15);
  assert.deepEqual(Object.values(rules.bonuses),Array(8).fill(0));
  assert.equal(rules.base.nflTeamWins.enabled,false);
  assert.ok(isDefaultScoring(undefined));
  const {bonuses,...older} = rules;
  assert.ok(isDefaultScoring(older));
  assert.deepEqual(normalizeScoring(older),rules);
  const stats = {passingYards:157,passingTouchdowns:2,interceptions:1,rushingYards:-7,
    receivingYards:153,receptions:8,fieldGoals:2,extraPoints:3,defensiveTouchdowns:1,sacks:2};
  assert.equal(scoreLine(stats,'QB',rules),scoreFixturePerformance({position:'QB'},stats).total);
  assert.equal(scoreLine(stats,'QB',older),scoreLine(stats,'QB',rules));
  rules.base.receptions.value = 1;
  bonuses.rushing100 = 3;
  assert.equal(defaultScoring().base.receptions.value,0.5);
  assert.equal(defaultScoring().bonuses.rushing100,0);
  assert.ok(!isDefaultScoring(rules));
});

test('custom rates replace Base for natural positions, explicit Off sticks and a reset inherits again', () => {
  const raw = defaultScoring();
  raw.positions = {
    TE:{receptions:points(1.5),receivingTouchdowns:points(6)},
    RB:{receptions:points(0,false)},
    WR:{nflTeamWins:points(0,false)},
  };
  const rules = normalizeScoring(JSON.parse(JSON.stringify(raw)));
  assert.deepEqual(rules.positions,{TE:{receptions:points(1.5)},RB:{receptions:points(0,false)}});
  rules.base.receptions.value = 1;
  const stats = {receptions:2,receivingYards:22};
  assert.equal(scoreLine(stats,'TE',rules),5.2);
  assert.equal(scoreLine(stats,'WR',rules),4.2);
  assert.equal(scoreLine(stats,'RB',rules),2.2);
  raw.positions.TE.receptions.value = 0.5;
  assert.ok(!normalizeScoring(raw).positions.TE);
  assert.equal(rules.positions.TE.receptions.value,1.5);
});

test('scoring rejects bad keys, malformed overrides, unsupported units and unsafe values', () => {
  for (const value of [null,[],{},false,'half',Object.create(defaultScoring())]) {
    assert.throws(() => normalizeScoring(value),{public:true});
  }
  for (const corrupt of [
    r => delete r.base.sacks,
    r => delete r.positions,
    r => r.extra = true,
    r => r.fractionalYardage = 'yes',
    r => r.base.receivingYards = points(1),
    r => r.base.receptions.mode = 'yardsPerPoint',
    r => r.base.passingYards.value = 0.009,
    r => r.base.interceptions.value = -1_000_001,
    r => r.base.receptions.enabled = 1,
    r => r.base.receptions.extra = true,
    r => r.positions.FLEX = {receptions:points(2)},
    r => r.positions.KDEF = {},
    r => r.positions.TE = [],
    r => r.positions.TE = {receivingTargets:points(1)},
    r => r.positions.TE = {receptions:points('2')},
    r => r.positions.QB = {interceptions:points(Infinity)},
    r => r.positions = JSON.parse('{"__proto__":{}}'),
    r => r.bonuses = null,
    r => r.bonuses.rushing300 = 1,
    r => r.bonuses.passing300 = NaN,
    r => r.bonuses.combined100 = 1_000_001,
  ]) {
    const rules = defaultScoring();
    corrupt(rules);
    assert.throws(() => normalizeScoring(rules),{public:true});
  }
});

test('yardage ratios obey fractional and whole increments, including negative yards', () => {
  const rules = defaultScoring();
  rules.positions.QB = {passingYards:{enabled:true,value:20,mode:'yardsPerPoint'}};
  assert.equal(scoreLine({passingYards:39,rushingYards:-19},'QB',rules),0.05);
  rules.fractionalYardage = false;
  assert.equal(scoreLine({passingYards:39,rushingYards:-19},'QB',rules),0);
  assert.equal(scoreLine({rushingYards:-19},'RB',rules),-1);
});

test('per-game yardage bands are exclusive within each category and independent across categories', () => {
  const rules = defaultScoring();
  for (const key of ['passingYards','rushingYards','receivingYards']) rules.base[key].enabled = false;
  rules.bonuses = {passing300:1,passing400:2,rushing100:3,rushing200:4,
    receiving100:5,receiving200:6,combined100:7,combined200:8};
  const score = (passingYards,rushingYards,receivingYards) =>
    scoreLine({passingYards,rushingYards,receivingYards},'QB',rules);
  assert.equal(score(299,10,89),0);
  assert.equal(score(300,10,90),1+7);
  assert.equal(score(399,100,99),1+3+7);
  assert.equal(score(400,100,100),2+3+5+8);
  assert.equal(score(401,199,199),2+3+5+8);
  assert.equal(score(0,200,200),4+6+8);
  assert.equal(score(0,-1,100),5);
  rules.bonuses.passing400 = 0;
  assert.equal(score(400,0,0),0);
});

test('signed milestone awards and regular stats share one exact rounding boundary', () => {
  const raw = defaultScoring();
  raw.base.receptions = points(0.004);
  raw.base.receivingYards.enabled = false;
  raw.bonuses = {receiving100:0.001};
  const stats = {receptions:1,receivingYards:115};
  assert.equal(scoreLine(stats,'WR',normalizeScoring(raw)),0.01);
  raw.bonuses.receiving100 = -0.009;
  assert.equal(scoreLine(stats,'WR',normalizeScoring(raw)),-0.01);
});

test('shared facts are rescored independently, replace earlier totals and never leave the server', () => {
  const raw = slate({te:fact({receptions:3}),wr:fact({receptions:3}),stranger:fact({receptions:9})});
  raw.points = {te:1.5,wr:1.5,stranger:4.5};
  const copy = structuredClone(raw);
  const rules = defaultScoring();
  rules.positions.TE = {receptions:points(2)};
  const first = scoreFeed(raw,players,rules);
  assert.deepEqual(first.points,{te:6,wr:1.5});
  assert.ok(!Object.hasOwn(first,'facts'));
  assert.deepEqual(scoreFeed(raw,players,rules),first);
  assert.deepEqual(scoreFeed(raw,players).points,{te:1.5,wr:1.5});
  assert.deepEqual(raw,copy);
  raw.facts.te.stats.receptions = 1;
  assert.equal(scoreFeed(raw,players,rules).points.te,2);
  assert.equal(first.points.te,6);
});

test('team wins use official final results, participation and natural position for all six roles', () => {
  const rules = defaultScoring();
  const raw = slate({});
  let i = 0;
  for (const [id,{position,team}] of Object.entries(players)) {
    if (id !== 'other') rules.positions[position] = {nflTeamWins:points(++i)};
    raw.facts[id] = fact({nflTeamWins:100},team);
  }
  assert.deepEqual(scoreFeed(raw,players,rules).points,{te:1,wr:2,qb:3,rb:4,kicker:5,defense:6,other:0});
  assert.equal(scoreLine({nflTeamWins:1},'K',rules),5);
  const tie = {...final,winner:null,scores:[10,10]};
  for (const game of [tie,{...final,status:'live'},{...final,complete:false},{...final,scores:[0,7]},{...final,scores:null}]) {
    const view = scoreFeed(slate(raw.facts,game),players,rules);
    assert.ok(Object.values(view.points).every(n => n === 0));
  }
  raw.facts.qb.winBonusEligible = false;
  raw.facts.kicker.team = 'PIT';
  assert.equal(scoreFeed(raw,players,rules).points.qb,0);
  assert.equal(scoreFeed(raw,players,rules).points.kicker,0);
  raw.facts.defense.winBonusEligible = null;
  const pending = scoreFeed(raw,players,rules);
  assert.equal(pending.points.defense,0);
  assert.equal(pending.complete,false);
  assert.equal(pending.partial,true);
});

test('legacy totals apply only to default leagues and unresolved custom scores cannot settle as zero', () => {
  const raw = slate(undefined);
  raw.points = {te:1.5};
  const rules = defaultScoring();
  rules.base.receptions = points(1);
  assert.deepEqual(scoreFeed(raw,players).points,raw.points);
  assert.deepEqual(scoreFeed({...raw,facts:{}},players).points,raw.points);
  assert.deepEqual(scoreFeed(raw,players,defaultScoring()).points,raw.points);
  for (const facts of [undefined,{}, {wr:fact({receptions:2})},{te:fact({receptions:'3'})}]) {
    const live = scoreFeed({...raw,facts},players,rules);
    assert.equal(live.complete,false);
    assert.equal(live.partial,true);
    assert.equal(live.games[0].complete,false);
    assert.equal(pointValue({players,live},'te'),null);
    assert.equal(raw.games[0].complete,true);
    assert.ok(!Object.hasOwn(live,'facts'));
  }
  const scheduled = slate(undefined,{...final,status:'scheduled',winner:null,complete:false});
  scheduled.points = raw.points;
  assert.equal(scoreFeed(scheduled,players,rules).partial,false);
  assert.deepEqual(scoreFeed(scheduled,players,rules).points,{});
  assert.equal(scoreFeed(null,players,rules),null);
});
