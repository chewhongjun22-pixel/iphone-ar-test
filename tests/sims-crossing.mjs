import {test} from 'node:test';
import assert from 'node:assert/strict';
import {starter,at,address,readCity} from '../sims/client/city.js';
import {Board} from '../sims/client/engine.js';
import {streetPath} from '../sims/client/flags.js';
import {courseFor,newCrossing,advanceRun,stepTime,readyTime,charges,runnerAt,routeBudget,
  crossingIssue,spotIssue,readyIn,roleOf,effects} from '../sims/client/crossing.js';

const host={id:'director',host:true},guest={id:'guest'},watch={id:'observer'};
const people=[host.id,guest.id,watch.id];
const duo=people.slice(0,2);
function play(city=starter(4),seats=duo){
  const b=new Board(city);
  b.act({type:'start',mode:'crossing',rev:0,seats,pace:'normal'},host,0,people);
  return b;
}
const act=(b,type,actor,t,extra={})=>b.act({type,round:b.game.round,...extra},actor,t,people);
const run=(b,i,t)=>act(b,'runTo',host,t,{i});
const tile=(b,kind,i,t)=>act(b,'tile',guest,t,{kind,i});
const pass=(b,t)=>act(b,'pass',host,t);
const road=x=>at(x,8);
test('Crossing · Follow starts along an open street on a bent course and resets on rematch',()=>{
  const base=starter(4),tiles=[at(3,4),at(4,4),at(5,4),at(6,4),at(6,5),at(6,6),at(6,7)];
  const city={...base,cells:Array.from(base.cells,(_,i)=>tiles.includes(i)?'r':'.').join(''),
    crossing:[tiles[0],tiles[1],tiles[2],tiles[4],tiles[6]]};
  const b=play(city);
  assert.equal(runnerAt(b.game,0).angle,Math.PI/2);
  run(b,tiles[6],100);b.tick(14000);
  assert.equal(b.game.winner,0);
  assert.equal(runnerAt(b.game,b.game.ms).angle,0);
  b.act({type:'start',mode:'crossing',pace:'normal',seats:duo.toReversed(),rev:b.rev},host,15000,people);
  assert.equal(runnerAt(b.game,0).angle,Math.PI/2);
});
test('Crossing · a course on connected streets survives edits, save, undo and redo independently of the flags',()=>{
  const city=starter(4),b=new Board(city),base=courseFor(city);
  const c=base.slice();c[1]=at(8,4);
  b.act({type:'crossingCourse',rev:0,course:c},{...guest,planner:true},1,people);
  assert.deepEqual(readCity(b.city).crossing,c);assert.equal(b.city.course,undefined);
  b.act({type:'undo'},host,2);assert.deepEqual(courseFor(b.city),base);
  b.act({type:'redo'},host,3);assert.deepEqual(courseFor(b.city),c);
  const bad=c.slice();bad[1]=bad[0];
  assert.throws(()=>readCity({...city,crossing:bad}));
  assert.throws(()=>b.act({type:'crossingCourse',course:bad,rev:b.rev},host,4));
  assert.throws(()=>b.act({type:'crossingCourse',course:null,rev:0},host,4));
  assert.ok(crossingIssue(starter(5),[]));
  assert.throws(()=>play(starter(0)));
  assert.throws(()=>play({...city,crossing:[c[0],0,...c.slice(2)]}));
  const small={...city,cells:'.'.repeat(21*17-6)+'rrrrrr'};
  assert.ok(crossingIssue(small,courseFor(small)));
  for(const k of [4,6]){
    const town=starter(k),course=courseFor(town);
    assert.equal(crossingIssue(town,course),'');
    const p=pace=>routeBudget(town.cells,course,pace).seconds;
    assert.ok(p('easy')>p('normal')&&p('normal')>p('fast'));
  }
});
test('Crossing · exactly two active roles, no orders from spectators, no stale or cross-game actions',()=>{
  assert.throws(()=>play(starter(4),[host.id,host.id]));
  assert.throws(()=>play(starter(4),[host.id,'stranger']));
  const b=play(),g=b.game;
  assert.equal(roleOf(g,watch.id),-1);
  assert.throws(()=>act(b,'runTo',guest,1,{i:road(5)}),/runner/);
  assert.throws(()=>act(b,'tile',host,1,{i:road(5),kind:'ice'}),/defender/);
  assert.throws(()=>act(b,'pass',watch,2),/runner/);
  assert.throws(()=>act(b,'runTo',watch,3,{i:road(5)}));
  assert.throws(()=>act(b,'runTo',host,4,{i:road(5),round:0}));
  assert.throws(()=>act(b,'runTo',host,5,{i:0}));
  assert.throws(()=>act(b,'dispatch',host,7,{}),/Crossing/);
  assert.throws(()=>act(b,'move',guest,7,{i:road(5)}));
  assert.throws(()=>act(b,'rally',host,7,{}));
  assert.throws(()=>act(b,'runSeats',host,8,{seats:duo}));
  assert.throws(()=>act(b,'pause',watch,10));
  act(b,'pause',host,20);
  assert.throws(()=>b.act({type:'resume'},host,30,[host.id]),/rejoin/);
  act(b,'runSeats',host,100,{seats:[watch.id,host.id]});
  act(b,'resume',host,120);
  assert.throws(()=>run(b,road(5),130),/runner/);
  act(b,'runTo',watch,140,{i:road(5)});
  assert.equal(g.route.at(-1),road(5));
});
test('Crossing · two distinct checkpoints in either order and the exit decide the result',()=>{
  for(const order of [[1,2],[3,2],[2,3],[2,1]]){
    const b=play(),g=b.game;
    let t=0;
    for(const id of [...order,4]){
      run(b,g.course[id],t);
      t=Math.max(readyTime,t)+(g.route.length-1)*stepTime;
      b.tick(t);
    }
    assert.deepEqual(g.marks,order);
    assert.equal(g.phase,'ended');assert.equal(g.winner,0);assert.equal(g.ms,t);
    assert.equal(g.route[0],g.course[4]);
  }
  const b=play(),g=b.game;run(b,g.course[4],0);b.tick(19500);
  assert.deepEqual(g.marks,[2]);assert.equal(g.phase,'live');assert.equal(g.route[0],g.course[4]);
  run(b,g.course[2],20000);b.tick(29000);assert.deepEqual(g.marks,[2]);
  b.tick(90000);assert.equal(g.winner,1);assert.equal(g.ms,g.duration);
});
test('Crossing · a defender tile can decide a close round and a pass can reverse the result',()=>{
  for(const preset of [4,6]){
    const city=starter(preset),c=courseFor(city),waypoints=[c[0],c[2],c[1],c[4]];
    const routes=waypoints.slice(1).map((i,k)=>streetPath(city.cells,waypoints[k],i));
    const travel=routes.reduce((ms,r)=>ms+(r.length-1)*stepTime,0);
    for(const mode of ['clear','delay','skip']){
      const b=play(city),g=b.game;
      let t=g.duration-travel-1000;
      assert.ok(t>readyTime);
      for(const route of routes){
        run(b,route.at(-1),t);
        if(route===routes[0]&&mode!=='clear'){
          tile(b,'ice',route[2],t+100);
          if(mode==='skip')pass(b,t+200);
          else t+=3500;
        }
        t+=stepTime*(route.length-1);
        b.tick(t);
      }
      assert.deepEqual(g.marks,[2,1]);
      assert.equal(g.winner,mode==='delay'?1:0);
      assert.equal(g.duration-g.ms,mode==='delay'?0:1000);
    }
  }
});
test('Crossing · visible Gate stops before the tile, expires automatically and allows an immediate turn',()=>{
  for(const next of ['wait','turn','pass']){
    const b=play(),g=b.game;
    run(b,road(9),0);tile(b,'gate',road(5),500);
    b.tick(3899);assert.equal(g.wait,null);b.tick(3900);
    assert.equal(g.wait.kind,'gate');assert.equal(g.route[0],road(4));assert.equal(g.hits,1);
    if(next==='wait'){
      b.tick(6999);assert.equal(g.moves,1);b.tick(7000);
      assert.equal(g.wait,null);assert.equal(g.pads.length,0);b.tick(7900);assert.equal(g.route[0],road(5));
    }else if(next==='turn'){
      run(b,road(3),4010);assert.equal(g.wait,null);b.tick(4910);assert.equal(g.route[0],road(3));
    }else{
      pass(b,4200);assert.equal(g.passes,1);assert.equal(g.wait,null);b.tick(5100);assert.equal(g.route[0],road(5));
    }
  }
});
test('Crossing · Freeze, Slow and passes have separate finite timing and affect actual travel',()=>{
  const b=play(),g=b.game;run(b,road(10),0);tile(b,'ice',road(5),300);tile(b,'slow',road(6),2000);
  b.tick(4800);assert.equal(g.wait.kind,'ice');assert.equal(g.moves,2);
  b.tick(8299);assert.equal(g.moves,2);b.tick(8300);assert.equal(g.wait,null);
  b.tick(9200);assert.equal(g.slow,3);assert.equal(g.step,2*stepTime);
  b.tick(14599);assert.equal(g.slow,1);b.tick(14600);assert.equal(g.slow,0);assert.equal(g.step,stepTime);
  b.tick(15500);assert.equal(g.route[0],road(10));assert.deepEqual(g.marks,[2]);
  const c=play(),h=c.game;pass(c,50);pass(c,70);assert.equal(h.passes,2);assert.equal(h.armed,false);
  run(c,road(9),90);tile(c,'ice',road(5),300);tile(c,'slow',road(6),2000);pass(c,3100);
  c.tick(4800);assert.equal(h.wait,null);assert.equal(h.passes,1);assert.equal(h.armed,false);
  c.tick(6000);assert.equal(h.slow,3);
  const before=runnerAt(h,6000);pass(c,6000);assert.equal(h.step,900);
  assert.deepEqual(runnerAt(h,6000),before);assert.equal(h.passes,0);assert.throws(()=>pass(c,6100));
  assert.equal(h.hits,1);assert.equal(h.skips,2);
});
test('Crossing · placement budget, recharge, reserved squares, expired tiles and committed stride',()=>{
  const b=play(),g=b.game;
  assert.equal(charges(g,0),2);
  for(const i of [...g.course,0,999,-1,NaN])assert.throws(()=>tile(b,'ice',i,0));
  for(const kind of ['constructor',[],null,'missing'])assert.throws(()=>tile(b,kind,road(4),0));
  run(b,road(10),20);tile(b,'gate',road(9),100);
  assert.equal(charges(g,150),1);assert.ok(readyIn(g,150)>0);
  assert.throws(()=>tile(b,'ice',road(8),1000));assert.throws(()=>tile(b,'ice',road(9),1600));
  assert.throws(()=>tile(b,'gate',road(8),1700));tile(b,'ice',road(8),2000);
  assert.equal(charges(g,2000),0);assert.equal(readyIn(g,2000),4100);
  assert.throws(()=>tile(b,'slow',road(7),3300));
  b.tick(6100);
  assert.equal(charges(g,6100),1);
  assert.match(spotIssue(g,road(6),'slow',6100),/taken/);assert.match(spotIssue(g,road(7),'slow',6100),/taken/);
  b.tick(7200);assert.equal(g.pads.some(p=>p.kind==='gate'),false);
  assert.equal(effects.ice.life,12000);
});
test('Crossing · continuous rerouting, timed pause, restored state and side swap',()=>{
  const b=play(),g=b.game;run(b,road(9),0);
  const pos=runnerAt(g,3400);run(b,road(3),3400);assert.deepEqual(runnerAt(g,3400),pos);
  b.tick(3900);assert.equal(address(g.route[0]),'E9');
  act(b,'pause',host,3980);assert.throws(()=>pass(b,3990));
  const saved=structuredClone(b.snapshot()),c=new Board(saved.city,saved);
  b.tick(88000);assert.deepEqual(g,saved.game);
  for(const board of [b,c]){act(board,'resume',host,90000);board.tick(93000)}
  assert.deepEqual(c.game,g);assert.equal(g.route[0],road(3));
  act(b,'end',host,94000);assert.equal(g.winner,null);assert.equal(g.phase,'ended');
  b.act({type:'start',mode:'crossing',pace:'normal',seats:duo.slice().reverse(),rev:b.rev},host,95000,people);
  assert.equal(roleOf(b.game,guest.id),0);assert.notEqual(g.round,b.game.round);
  assert.throws(()=>act(b,'runTo',guest,95100,{i:road(6),round:g.round}));
});
test('Crossing · AI, direct clock jumps and continuous ticks agree on both towns and both outcomes',()=>{
  for(const id of [4,6]){
    const city=starter(id),winners=new Set();
    for(let n=1;n<=48;n++){
      const a=newCrossing(city,{seats:[null,null],pace:'normal'},0,people,n);
      const b=structuredClone(a);
      for(let t=0;t<=a.duration+211;t+=211)advanceRun(a,city,t);
      advanceRun(b,city,600000);
      assert.deepEqual(a,b);assert.equal(a.phase,'ended');assert.ok(a.used>0&&a.moves>0);
      winners.add(a.winner);
    }
    assert.deepEqual(winners,new Set([0,1]));
  }
});
