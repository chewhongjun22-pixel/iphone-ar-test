import test from 'node:test';
import assert from 'node:assert/strict';
import {finishSummary,latestLeg,margin} from '../c3/results.js';

test('C3 uses the first finish and the room scoreboard, even for millisecond margins and joint winners',()=>{
  const players=[
    {name:'Dawn',finish:null,dnf:true},
    {name:'Bree',finish:55234},
    {name:'Aster',finish:55234},
    {name:'Kian',finish:55236},
    {name:'Sky',finish:59254}
  ];
  const result=finishSummary(players);
  assert.deepEqual(result,{time:55234,winners:['Bree','Aster']});
  assert.deepEqual(players.map(p=>margin(p,result)),['','Joint first','Joint first','+0.002 s','+4.02 s']);
  assert.equal(margin(players[1],finishSummary(players.slice(0,2))),'Winner');
  assert.deepEqual(finishSummary([players[0]]),{time:null,winners:[]});
});

test('the projector compares leg times at the latest gate with two crossings',()=>{
  const a={name:'Aster',splits:[4200,8100,12000]};
  const b={name:'Bree',splits:[]};
  assert.equal(latestLeg([a,b]),null);
  b.splits.push(4800);
  assert.deepEqual(latestLeg([a,b]),{gate:1,time:4200,names:['Aster']});
  b.splits.push(8270);
  assert.deepEqual(latestLeg([a,b]),{gate:2,time:3470,names:['Bree']});
  b.splits.push(12170);
  assert.deepEqual(latestLeg([a,b]),{gate:3,time:3900,names:['Aster','Bree']});
});
