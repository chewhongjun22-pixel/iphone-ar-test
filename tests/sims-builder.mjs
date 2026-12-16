import {test} from 'node:test';
import assert from 'node:assert/strict';
import {at,line,starter,readCity,paint,bridgeStroke,streetEdit,walkway,network,road} from '../sims/client/city.js';
import {Board,programme} from '../sims/client/engine.js';
import {autoCourse,streetPath,courseIssue} from '../sims/client/flags.js';
import {courseFor,crossingIssue,editDefence,routeBudget,readyTime,stepTime,effects,advanceRun} from '../sims/client/crossing.js';

const director={id:'director',host:true},planner={id:'May',planner:true},guest={id:'Jai'};
const ids=[director.id,planner.id,guest.id];
const action=(b,a,actor=director,t=0)=>b.act({rev:b.rev,round:b.game?.round,...a},actor,t,ids);
const start=(b,t=0)=>action(b,{type:'start',mode:'crossing',pace:'normal',seats:ids.slice(0,2)},director,t);
const mid=at(10,8),span=[mid-1,mid,mid+1],tile=(kind,i)=>({kind,i});
const bothSides=c=>streetPath(c.cells,c.crossing[0],c.crossing[4]);

test('Builder · one tap spans a canal between roads, dragging bounds a span and clearing leaves water',()=>{
  const banks=line(at(8,8),at(12,8));
  let c=paint(starter(5),'r',banks);
  c=paint(c,'~',line(at(9,3),at(9,12)).flatMap(i=>[i,i+1,i+2]));
  assert.equal(streetPath(c.cells,banks[0],banks.at(-1)).length,0);
  assert.deepEqual(bridgeStroke(c.cells,[mid]).sort(),span);
  const deck=paint(c,'b',[mid]);
  assert.equal(deck.cells.slice(mid-2,mid+3),'rbbbr');
  assert.deepEqual(streetPath(deck.cells,banks[0],banks.at(-1)),banks);
  assert.deepEqual(paint(c,'r',banks),deck);
  assert.deepEqual(paint(c,'b',banks),deck);
  assert.deepEqual(paint(deck,'x',span),c);
  assert.equal(paint(c,'b',span.slice(1)).cells[mid-1],'~');
  assert.equal(paint(paint(deck,'x',[mid]),'.',[mid]).cells[mid],'.');
  assert.equal(paint(paint(c,'q',[banks[0]]),'b',[banks[0]]).cells[banks[0]],'q');
  assert.deepEqual(bridgeStroke('~'.repeat(357),[0]),[0]);
  assert.throws(()=>paint(starter(1),'b',[0]));
  assert.throws(()=>paint(c,'b',new Array(1)));
});
test('Builder · Selat Quay connects both districts in drills, flag control and Crossing',()=>{
  const c=starter(7);
  assert.equal(c.cells.split('b').length-1,9);
  assert.deepEqual(readCity(c),c);
  assert.equal(programme(c).issue,'');
  assert.equal(crossingIssue(c,courseFor(c)),'');
  assert.equal(courseIssue(c,autoCourse(c.cells)),'');
  assert.ok(bothSides(c).includes(mid));
  const b=new Board(c);action(b,{type:'start',mode:'flags',duration:60});
  action(b,{type:'move',unit:0,i:mid});
  assert.ok(b.game.units[0].route.includes(mid));
  const closed=streetEdit(c,mid,true,0);
  assert.equal(closed.cells[mid],'B');
  assert.equal(closed.defences.length,2);
  assert.equal(walkway(closed,mid),-1);
  assert.throws(()=>streetEdit(c,mid,true,2));
  assert.ok(bothSides(closed).length>bothSides(c).length);
  const cut=[3,8,13].reduce((city,z)=>streetEdit(city,at(10,z),true,0),c);
  assert.equal(bothSides(cut).length,0);
  assert.ok(programme(cut).issue);
  assert.match(crossingIssue(cut,cut.crossing),/Reconnect/);
  const back=streetEdit(cut,mid,false,0);
  assert.equal(back.cells[mid],'b');
  assert.deepEqual(bothSides(back),bothSides(c));
  assert.equal(programme(back).issue,'');
  assert.equal(paint(closed,'x',[mid]).cells[mid],'~');
  for(const c of [starter(7),back]){
    const n=network(c.cells);
    assert.ok([...n.routes.values()].flat().some(r=>r.route.includes(mid)));
    for(const r of [...n.routes.values()].flat())assert.ok(r.route.slice(1,-1).every(i=>road(c.cells[i])));
  }
});
test('Builder · a co-planner may move and erase each piece before a round with shared undo and redo',()=>{
  const b=new Board(starter(4)),old=b.city,first=at(5,8),second=at(7,8);
  const put=(kind,i,actor=planner,rev=b.rev)=>action(b,{type:'defence',kind,i,rev},actor);
  assert.throws(()=>put('ice',first,guest),/director/);
  assert.throws(()=>put('slow',0),/open road/);
  assert.throws(()=>put('slow',courseFor(b.city)[2]),/clear/);
  assert.throws(()=>put('__proto__',first));
  assert.throws(()=>put('gate',357));
  put('ice',first);assert.equal(put('ice',first),false);
  assert.throws(()=>put('gate',first),/existing/);
  assert.throws(()=>put('gate',second,director,0),/changed/);
  put('ice',second);assert.deepEqual(b.city.defences,[tile('ice',second)]);
  put('gate',first);assert.equal(b.city.defences.length,2);
  const course=courseFor(b.city);course[2]=first;
  assert.throws(()=>action(b,{type:'crossingCourse',course}),/Move Gate/);
  put('remove',first);assert.equal(b.city.cells,old.cells);
  assert.throws(()=>put('remove',first));
  action(b,{type:'undo'});assert.equal(b.city.defences.length,2);
  action(b,{type:'redo'});assert.equal(b.city.defences.length,1);
  action(b,{type:'paint',kind:'~',indices:[second]});assert.ok(!b.city.defences);
  action(b,{type:'undo'});assert.equal(b.city.defences[0].i,second);
  start(b);assert.throws(()=>put('remove',second),/before building/);
  assert.throws(()=>editDefence(starter(2),'gate',first));
});
test('Builder · loaded defence plans are bounded, typed and contain only kind and plot',()=>{
  const c=starter(7);
  const add=defences=>readCity({...c,defences});
  assert.deepEqual(add(c.defences.map(p=>({...p,token:'ignored',until:9999}))),c);
  for(const v of [0,{},new Array(1),[null],[tile('gate','1')],[tile(['ice'],mid)],[tile('fire',mid)],
    [tile('gate',mid),tile('gate',mid+1)],[tile('gate',mid),tile('slow',mid)], [tile('gate',at(10,7))],
    [tile('gate',999)], [...c.defences,c.defences[0]]])assert.throws(()=>add(v));
  const max={...c,plan:Array(10).fill(c.plan[0]),course:autoCourse(c.cells)};
  assert.ok(JSON.stringify({type:'join',create:true,city:max,v:5}).length<2800);
});
test('Builder · a prepared gate waits for arrival, counts down once and resets on replay',()=>{
  const b=new Board(starter(7));start(b);
  const g=b.game,plain=routeBudget(b.city.cells,g.course,g.pace);
  assert.equal(g.duration,readyTime+plain.seconds*1000+6000);
  const late=16000;
  b.tick(late);assert.equal(g.pads.length,3);assert.equal(g.hits,0);
  action(b,{type:'runTo',i:g.course[2]},director,late);
  const stop=late+6*stepTime;
  b.tick(stop);
  assert.equal(g.wait.kind,'gate');assert.equal(g.wait.until,stop+effects.gate.life);
  const saved=structuredClone(b.snapshot()),other=new Board(saved.city,saved);
  for(const board of [b,other])board.tick(stop+effects.gate.life+1);
  assert.deepEqual(b.game,other.game);
  assert.equal(g.wait,null);assert.equal(g.pads.length,2);
  assert.deepEqual(b.city.defences,starter(7).defences);
  action(b,{type:'end'},director,35000);start(b,36000);
  assert.equal(b.game.pads.length,3);assert.equal(b.game.hits,0);
});
test('Builder · prepared effects change real travel and accept passes without modifying the saved layout',()=>{
  for(const kind of ['ice','slow','gate']){
    for(const usePass of [false,true]){
      const c=editDefence(starter(4),kind,at(6,8)),b=new Board(c);
      start(b);action(b,{type:'runTo',i:b.game.course[2]});
      if(usePass)action(b,{type:'pass'});
      b.tick(readyTime+7*stepTime);
      assert.equal(b.game.marks.length,usePass?1:0);
      assert.equal(b.game.skips,usePass?1:0);
      assert.equal(b.game.hits,usePass?0:1);
      b.tick(18000);assert.equal(b.game.marks.length,1);assert.equal(b.game.pads.length,0);
      assert.deepEqual(b.city,c);
    }
  }
});
test('Builder · two computer roles finish Selat Quay consistently across different frame rates',()=>{
  const results=new Set();
  for(let rev=0;rev<60;rev++){
    const b=new Board(starter(7));b.rev=rev;
    action(b,{type:'start',mode:'crossing',pace:'normal',seats:[null,null]});
    const a=structuredClone(b.game);b.tick(65000);
    for(let t=0;t<=65000;t+=217)advanceRun(a,b.city,t);
    assert.deepEqual(a,b.game);results.add(a.winner);
  }
  assert.deepEqual(results,new Set([0,1]));
});

test('Builder · moving one prepared piece can change the winner with the same course and clock',()=>{
  function run(gate,pass=false){
    const city=starter(7);
    city.defences=[tile('gate',gate)];
    const b=new Board(city);start(b);
    const g=b.game;
    action(b,{type:'runTo',i:g.course[2]},director,18000);
    for(let t=18050;t<=g.duration&&g.phase==='live';t+=50){
      b.tick(t);if(g.phase!=='live')break;
      if(pass&&g.wait)action(b,{type:'pass'},director,t);
      if(g.route.length===1)action(b,{type:'runTo',i:g.course[g.marks.length===1?1:4]},director,t);
    }
    return [g.duration,g.winner,g.hits,g.skips];
  }
  assert.deepEqual(run(at(10,3)),[45000,0,0,0]);
  assert.deepEqual(run(mid),[45000,1,1,0]);
  assert.deepEqual(run(mid,true),[45000,0,1,1]);
});
