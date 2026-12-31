import assert from 'node:assert/strict';
import test from 'node:test';
import {setupPanel, weekOptions} from './setup.mjs';

test('a pending week can be selected without treating the lobby limit as kickoff',()=>{
  const p={asOf:100,weeks:[{week:17,kickoff:200}],pendingWeeks:[18]};
  const [active,pending]=weekOptions(p);
  assert.equal(active.available,true);
  assert.equal(active.pending,false);
  assert.equal(pending.available,true);
  assert.equal(pending.pending,true);
  assert.equal(pending.kickoff,undefined);
  p.asOf=200;
  assert.deepEqual(weekOptions(p).filter(w=>w.available).map(w=>w.week),[18]);
  const html=setupPanel({}, {week:17},'start-week',false);
  assert.match(html,/id="setting-week"/);
  assert.match(html,/<option value="17" selected>/);
  assert.match(html,/Save changes/);
  assert.doesNotMatch(html,/Manager limit|Playoff cut/);
});

test('an unavailable schedule requires explicit permission for advance planning',()=>{
  const p={asOf:100,weeks:[]};
  assert.equal(weekOptions(p).some(w=>w.available),false);
  p.pendingWeeks=[18];
  p.weeks=[{week:18,kickoff:300}];
  const [,published]=weekOptions(p);
  assert.equal(published.pending,false);
  assert.equal(published.kickoff,300);
  assert.equal(published.available,true);
  p.asOf=310;
  assert.equal(weekOptions(p).some(w=>w.available),false);
});
