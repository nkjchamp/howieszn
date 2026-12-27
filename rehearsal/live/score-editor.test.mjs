import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultScoring, normalizeScoring, scoreLine } from './scoring.mjs';
import { rateSummary, scoringReview, sampleGame } from './score-editor.mjs';

test('commissioner examples agree with the official scorer for all positions and yardage bands', () => {
  for (const fractionalYardage of [true,false]) {
    const draft=defaultScoring();
    draft.base.passingTouchdowns.value=6;
    draft.base.passingYards.value=30;
    draft.fractionalYardage=fractionalYardage;
    draft.base.nflTeamWins={enabled:true,value:1.25,mode:'points'};
    draft.positions.TE={receptions:{enabled:true,value:1.5,mode:'points'}};
    draft.positions.K={extraPoints:{enabled:false,value:1,mode:'points'}};
    draft.base.fumblesLost.value=-3.5;
    draft.base.sacks.value=1.5;
    Object.keys(draft.bonuses).forEach((k,i)=>draft.bonuses[k]=i+1);
    const settings=normalizeScoring(draft);
    for(const position of ['QB','RB','WR','TE','K','DEF']){
      for(const edited of [undefined,...Object.keys(settings.base)]){
        const {stats,points}=sampleGame(settings,position,edited);
        assert.equal(points,scoreLine(stats,position,settings),position+' '+edited);
      }
    }
    for(const key of Object.keys(draft.bonuses)){
      const position=key.startsWith('passing')?'QB':key.startsWith('receiving')?'WR':'RB';
      const {stats,points,earned}=sampleGame(settings,position,key);
      assert.ok(Object.hasOwn(earned,key));
      assert.equal(points,scoreLine(stats,position,settings),key);
    }
  }
});

test('league summaries show only the saved reception rates, position rules and active bonuses', () => {
  const settings=defaultScoring();
  assert.equal(rateSummary(settings),'Half PPR · 4 pt pass TD');
  assert.equal(sampleGame(settings,'QB').points,18.72);
  settings.base.receptions.value=1;
  settings.base.passingTouchdowns.value=6;
  settings.positions.TE={receptions:{enabled:true,value:1.5,mode:'points'}};
  settings.bonuses.passing300=3;
  const summary=scoringReview(settings);
  assert.match(summary,/Full PPR · 6 pt pass TD/);
  assert.match(summary,/TE · Tight end.*Receptions.*1\.5 pts/);
  assert.match(summary,/300–399 passing.*3 pts/);
  assert.doesNotMatch(summary,/Half PPR|400\+ passing|<input|<button/);
  settings.base.receptions.enabled=false;
  assert.match(rateSummary(settings),/^Standard/);
});
