import test from 'node:test';
import assert from 'node:assert/strict';
import {state,cpu,step,dispatch,replay,compareDocks,suggestDock,withoutKeepers,highlights,LAST} from '../web/baylight/game.js';
import {gustAt,gusts,nextGust} from '../web/baylight/festival.js';
import {measure} from '../scripts/balance-check.mjs';

test('practice forecasts are varied, announced, replayable and independent of room weather',()=>{
  const forecasts=new Set();
  for(let seed=0;seed<24;seed++){
    const g=state('marina',seed),schedule=g.lanes[0].gusts,orders=[];
    assert.deepEqual(schedule,state('marina',seed).lanes[0].gusts);
    forecasts.add(JSON.stringify(schedule));
    assert.equal(schedule.length,3);
    for(const [i,[from,to]] of schedule.entries()){
      assert.ok(from>(schedule[i-1]?.[1]??90)&&to>from&&to<LAST);
      assert.equal(nextGust(from-1,schedule)[0],from);
      assert.equal(gustAt(from-1,schedule),false);
      assert.equal(gustAt(from,schedule),true);
      assert.equal(gustAt(to,schedule),false);
    }
    while(g.winner===null){
      step(g);
      cpu(g,orders,0,seed,'normal');cpu(g,orders,1,seed,'normal');
    }
    assert.deepEqual(replay(orders,g.tick,null,'marina',schedule),g);
    assert.deepEqual(withoutKeepers(orders,schedule).lanes[0].gusts,schedule);
    assert.deepEqual(highlights(orders,g.tick,'marina',schedule),
      highlights(structuredClone(orders),g.tick,'marina',schedule));
  }
  assert.equal(forecasts.size,24);
  assert.equal(state('marina').lanes[0].gusts,undefined);
  assert.deepEqual(gusts,[[160,200],[380,430],[610,670]]);
});

test('every solo tier allows a first read, with valid moves and replays on both maps',()=>{
  for(const map of ['marina','reach']){
    const first=[];
    for(const level of ['easy','normal','hard']){
      const g=state(map,123),orders=[];
      while(g.winner===null){
        step(g);cpu(g,orders,0,123,level);
        assert.ok(g.tick<LAST+100);
      }
      assert.ok(orders[0][0]>=30);
      first.push(orders[0][0]);
      assert.equal(g.winner,0);
      assert.deepEqual(replay(orders,g.tick,null,map,g.lanes[0].gusts),g);
    }
    assert.ok(first[0]>first[1]&&first[1]>first[2]);
  }
});

test('dock suggestions use only legal, outcome-changing placements and can be cancelled',async()=>{
  const orders=[],g=state('marina',42),weather=g.lanes[0].gusts;
  for(const [t,card] of [[0,2],[40,5],[120,2],[240,2],[360,2]]){
    while(g.tick<t)step(g);
    const keeper=card===5;
    assert.equal(dispatch(g,orders,keeper?'keeper':'storm',keeper?1:0,card,0,keeper?0:undefined),'');
  }
  const before=structuredClone(orders),tip=await suggestDock(orders,weather);
  assert.equal(tip.index,1);
  assert.ok(tip.hp>0&&tip.pad!==0);
  assert.equal(compareDocks(orders,tip.index,weather)[tip.pad].winner,1);
  assert.equal(await suggestDock(orders,weather,()=>true),null);
  assert.equal(await suggestDock([],weather),null);
  assert.deepEqual(orders,before);
  before[tip.index][4]=tip.pad;
  assert.equal(await suggestDock(before,weather),null);
});

test('normal practice rewards responding to threats and has counters to gust banking',()=>{
  // Seeded regression cases catch runaway strategies, not human win rates.
  for(const map of ['marina','reach']){
    const skilled=measure(map,1,'normal','counter',48);
    assert.ok(skilled.wins>16&&skilled.wins<48);
    assert.ok(skilled.wins>measure(map,1,'normal','random',48).wins);
    assert.ok(measure(map,1,'easy','counter',48).wins>measure(map,1,'hard','counter',48).wins);
    for(const card of ['Dart','Swarm','Atlas'])assert.ok(measure(map,0,'normal',card,48).wins<=29);
  }
  const gusts=measure('marina',0,'normal','gusts',48);
  assert.ok(gusts.wins>0&&gusts.wins<46);
});
