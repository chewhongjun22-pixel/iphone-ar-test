import test from 'node:test';
import assert from 'node:assert/strict';
import {at,W,H,paint,line,network,readCity,starter,road,adjacent} from '../sims/client/city.js';
import {Board,elapsed,options,score,served} from '../sims/client/engine.js';

const host={id:'director',host:true,name:'Director'},medic={id:'m1',name:'Reef',crew:'m'};
const apply=(b,type,fields={},now=0)=>b.act({type,...fields},host,now);
const start=(b,mode='custom',duration=90)=>apply(b,'start',{mode,duration});
const small=()=>{
  const b=new Board(starter(3));
  const draw=(kind,...indices)=>apply(b,'paint',{kind,indices});
  draw('m',0);draw('h',3,4+W);draw('r',1,2,2+W,3+W);
  return b;
};
test('Sims city files round trip without room or callback data',()=>{
  for(let id=0;id<4;id++) {
    const c=starter(id);
    assert.equal(c.cells.length,W*H);
    assert.deepEqual(readCity({...c,role:'host',token:'private'}),c);
    assert.deepEqual(c,starter(id));
  }
  for(const data of [null,[],{name:'X',cells:'?'.repeat(W*H)},{name:' ',cells:starter().cells},{cells:3}])
    assert.throws(()=>readCity(data));
});
test('Sims brush continuity, bridges and restoration',()=>{
  for(const [a,b] of [[0,89],[79,2],[118,275],[343,13],[89,89],[0,356]]) {
    const path=line(a,b);
    assert.equal(path[0],a);assert.equal(path.at(-1),b);
    path.slice(1).forEach((v,j)=>assert.ok(adjacent(path[j]).includes(v)));
  }
  const water=paint(starter(3),'~',[11,12,13]);
  assert.equal(paint(water,'d',[11]).cells,water.cells);
  const crossed=paint(water,'r',line(10,14));
  assert.equal(crossed.cells.slice(10,15),'rbbbr');
  assert.equal(paint(crossed,'x',line(10,14)).cells,water.cells);
  for(const invalid of [['q',[null]],['l',[-1]],['.',[W*H]],['t',''],['b',[2]],[['q'],[5]]])
    assert.throws(()=>paint(water,...invalid));
});
test('Sims all starter destinations have legal roads and a working crew',()=>{
  for(const id of [0,1]) {
    const city=starter(id),net=network(city.cells);
    assert.equal(net.routes.size,net.targets.length);
    assert.equal(net.available.size,3);
    for (const [i,ways] of net.routes){
      for(const {route,from} of ways) {
        assert.equal(route[0],from);assert.equal(route.at(-1),i);
        assert.ok(route.length>=3);
        assert.ok(route.slice(1,-1).every(k=>road(city.cells[k])));
        assert.equal(route.length,new Set(route).size);
        for(const [j,k] of route.slice(1).entries())assert.ok(adjacent(k).includes(route[j]));
      }
    }
  }
});
test('Sims a cut road changes reachability, undo and redo are complete strokes',()=>{
  const b=small();
  assert.deepEqual(b.net.routes.get(3)[0].route,[0,1,2,3]);
  apply(b,'paint',{kind:'~',indices:[1,2]});assert.equal(b.net.routes.size,0);
  assert.throws(()=>start(b),/Connect/);
  apply(b,'undo');assert.equal(b.net.routes.size,2);
  apply(b,'redo');assert.equal(b.net.routes.size,0);
  apply(b,'paint',{kind:'r',indices:[1,2]});assert.equal(b.net.routes.size,2);
  assert.equal(b.snapshot().canRedo,false);
  assert.throws(()=>apply(b,'load',{city:{}}));
});
test('Sims director and crew limits apply to shared state',()=>{
  const b=small();start(b);
  for(const type of ['undo','end','pause','rename','load','inject','edit','start','paint'])
    assert.throws(()=>b.act({type},medic,0),/director/);
  assert.throws(()=>apply(b,'undo'),/Finish/);
  assert.throws(()=>apply(b,'inject',{i:3,crew:'q'}),/connected/);
  apply(b,'inject',{i:3,crew:'m'});
  assert.throws(()=>apply(b,'inject',{i:3,crew:'m'}),/already/);
  assert.throws(()=>b.act({type:'dispatch',id:1},{...medic,crew:'d'},100),/different crew/);
  b.act({type:'dispatch',id:1},medic,100);
  assert.throws(()=>apply(b,'dispatch',{id:1},130),/taken/);
  const call=b.game.calls[0];assert.equal(call.trip.name,medic.name);
  assert.deepEqual(call.trip.route,[0,1,2,3]);
  b.tick(call.trip.arrive);assert.equal(served(b.game),1);
  assert.ok(score(b.game)>100);
});
test('Sims crews stay busy on the return trip, airlifts are shared and finite',()=>{
  const b=small();start(b);
  const calls=b.game.calls;
  for(const i of [3,4+W])apply(b,'inject',{i,crew:'m'});
  apply(b,'dispatch',{id:1});
  assert.throws(()=>apply(b,'dispatch',{id:2}),/busy/);
  apply(b,'dispatch',{id:2,air:true});
  assert.equal(b.game.air,1);
  b.tick(calls[1].trip.arrive);
  assert.equal(calls[1].status,'done');
  apply(b,'inject',{i:4+W,crew:'m'},calls[1].trip.arrive);
  assert.throws(()=>apply(b,'dispatch',{id:3,air:true},calls[1].trip.arrive),/Returning/);
  const t=Math.ceil(calls[1].trip.back);b.tick(t);
  apply(b,'dispatch',{id:3,air:true},t);
  assert.equal(b.game.air,0);assert.equal(options(b.game,b.net,calls[2],t).airError,'No flights left');
  assert.equal(options(b.game,b.net,calls[2],calls[0].trip.back).roadError,'');
});
test('Sims pause freezes deadlines, end scores outstanding jobs, restart clears old trips',()=>{
  const b=small();start(b);apply(b,'inject',{i:3,crew:'m'});
  apply(b,'pause',{},1500);b.tick(85000);
  assert.equal(elapsed(b.game,85000),1500);
  assert.throws(()=>apply(b,'dispatch',{id:1},85000),/resume/);
  apply(b,'resume',{},90000);b.tick(91000);
  assert.equal(elapsed(b.game,91000),2500);
  apply(b,'end',{},92000);assert.equal(b.game.calls[0].status,'missed');
  assert.equal(elapsed(b.game,300000),3500);
  start(b,'joint');assert.equal(b.game.calls.length,1);assert.equal(b.game.calls[0].status,'open');
  b.tick(90000);assert.equal(b.game.phase,'ended');
  apply(b,'edit',{},91000);assert.equal(b.game,null);assert.equal(b.net.routes.size,2);
});
test('Sims slow and fast simulation clocks agree across layouts, modes and lengths',()=>{
  for(const mode of ['joint','surge','custom'])for(const duration of [90,180,300])for(const id of [0,1]){
    const fast=new Board(starter(id)),slow=new Board(starter(id));
    for(const b of [fast,slow])start(b,mode,duration);
    for(let t=0;t<=duration*1000;t+=251)fast.tick(t);
    fast.tick(duration*1000);slow.tick(duration*1000);
    assert.deepEqual(fast.game,slow.game);
    assert.equal(fast.game.phase,'ended');
    assert.equal(score(fast.game),0);
    assert.ok(fast.game.calls.every(c=>c.status==='missed'));
  }
});
test('Sims correct responses outperform inaction in both starter cities',()=>{
  for(const id of [0,1]) {
    const b=new Board(starter(id));start(b,'joint');
    for(let t=0;t<=90000;t+=100) {
      b.tick(t);
      for(const c of b.game.calls)if(c.status==='open'&&!options(b.game,b.net,c,t).roadError)
        apply(b,'dispatch',{id:c.id},t);
    }
    assert.equal(served(b.game),9);
    assert.ok(score(b.game)>=900);
  }
});
