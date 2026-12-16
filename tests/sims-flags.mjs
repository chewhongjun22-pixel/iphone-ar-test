import test from 'node:test';
import assert from 'node:assert/strict';
import {Board,elapsed} from '../sims/client/engine.js';
import {adjacent,starter,readCity,at,valid,streetEdit,paint} from '../sims/client/city.js';
import {
  autoCourse,courseIssue,streetPath,streets,command,position,banked,driver,match,
  advanceMatch,full,progress,cooldown,limits,goalSeconds,seating
} from '../sims/client/flags.js';

const host={id:'director',host:true},guest={id:'guest'};
const actors=['director','guest'];
function ready(city=starter(4),ids=actors,params={}){
  const b=new Board(city);
  b.act({type:'start',mode:'flags',duration:60,rev:b.rev,...params},host,0,ids);
  return b;
}
function move(b,unit,i,t=0,actor=unit<3?host:guest){
  return b.act({type:'move',unit,i,round:b.game.round},actor,t);
}
function rally(b,unit,t,actor=unit<3?host:guest){
  return b.act({type:'rally',unit,round:b.game.round},actor,t);
}

test('Flag courses use one connected set of open roads even in a custom town',()=>{
  for (const city of [starter(4),starter(6),paint(starter(5),'r',[0,1,2,3,4,44,65])]){
    const c=autoCourse(city.cells);
    assert.equal(new Set(c).size,5);assert.equal(courseIssue(city,c),'');
    for (const i of c){
      const p=streetPath(city.cells,c[0],i);
      assert.equal(p.at(-1),i);assert.ok(p.every(valid));
      for(let n=1;n<p.length;n++)assert.ok(adjacent(p[n]).includes(p[n-1]));
    }
  }
  assert.throws(()=>ready(starter(0)),/training town/);
  assert.throws(()=>ready(starter(5)),/five connected/);
  assert.throws(()=>ready(starter(4),actors,{duration:100}),/length/);
  assert.throws(()=>ready(starter(4),actors,{rev:3}),/layout/);
  const map=starter(4),custom=autoCourse(map.cells);
  const closed=streetEdit(map,custom[1],true,1);
  assert.throws(()=>ready({...closed,course:custom}),/Reconnect/);
  assert.equal(streetPath(closed.cells,custom[0],custom[1]).length,0);
  assert.equal(courseIssue(closed,autoCourse(closed.cells)),'');
});
test('The director or co-planner can save a course, undo and round-trip it independently from serials',()=>{
  const b=new Board(starter(4)),c=autoCourse(b.city.cells);
  c[1]=at(8,4);
  const update={type:'course',rev:0,course:c};
  assert.throws(()=>b.act(update,guest,0),/director/);
  b.act(update,{...guest,planner:true},0);
  assert.throws(()=>b.act(update,host,0),/changed/);
  assert.deepEqual(readCity(JSON.parse(JSON.stringify(b.city))).course,c);
  assert.deepEqual(b.city.plan,starter(4).plan);
  assert.deepEqual(ready(b.city).game.course,c);
  assert.throws(()=>readCity({...b.city,course:[0,0,1,2,3]}),/three different/);
  assert.throws(()=>readCity({...b.city,course:[0,5,1,2,'3']}),/three different/);
  b.act({type:'undo'},host,0);assert.equal(b.city.course,undefined);
  b.act({type:'redo'},host,0);assert.deepEqual(b.city.course,c);
  b.act({type:'course',course:null,rev:b.rev},host,0);assert.equal(b.city.course,undefined);
});
test('Authoritative seating assigns every connected player, supports swaps and prevents impersonation',()=>{
  const ids=['director','a','b','c','d','e'];
  const b=ready(starter(4),ids);
  assert.deepEqual(b.game.seats,['director','b','d','a','c','e']);
  for(const [unit,id] of b.game.seats.entries()){
    const to=b.game.posts[unit%3].i;
    assert.throws(()=>move(b,unit,to,0,{...host,id:'stranger'}),/unit you/);
    assert.throws(()=>move(b,unit,to,0,{id:b.game.seats[(unit+1)%6]}),/unit you/);
    assert.equal(move(b,unit,to,0,{id}),true);
  }
  const a={type:'roles',seats:ids.slice().reverse(),round:b.game.round};
  assert.throws(()=>b.act(a,host,0,ids),/Pause/);
  b.act({type:'pause'},host,0);
  assert.throws(()=>b.act(a,guest,0,ids),/director/);
  b.act(a,host,0,ids);assert.deepEqual(b.game.seats,a.seats);
  const watch=seating(ids,['x','b','b',null,'director','z'],true);
  assert.equal(watch.includes('director'),false);assert.equal(watch.filter(Boolean).length,5);
  assert.equal(watch.includes('x'),false);assert.equal(watch.includes('z'),false);
  const before=b.game.seats.indexOf('b');
  b.rejoin(ids.filter(i=>i!=='b'));assert.notEqual(driver(b.game.seats,before),'b');
  b.rejoin(ids,before,'b');assert.equal(driver(b.game.seats,before),'b');
});
test('Two human players can direct three different pieces each, with no AI overriding orders',()=>{
  const b=ready(),g=b.game;
  assert.deepEqual(g.units.map(u=>driver(g.seats,u.id)),[...Array(3).fill('director'),...Array(3).fill('guest')]);
  for(const bad of [null,{},-1,1.2,undefined,'2',-101,357]){
    assert.throws(()=>move(b,bad,g.posts[0].i,0,host));
    assert.throws(()=>move(b,2,bad));
  }
  assert.throws(()=>move(b,0,at(10,5)),/road/);
  assert.throws(()=>rally(b,0,0),/flag/);
  for(const type of ['inject','report','dispatch'])assert.throws(()=>b.act({type},host,0),/Attack/);
  assert.throws(()=>b.act({type:'move',round:0,i:g.posts[0].i,unit:0},host,0),/round/);
  assert.equal(move(b,2,at(10,5)),true);
  assert.equal(move(b,2,at(10,5)),false);
  b.tick(60000);assert.equal(g.winner,1);
  assert.deepEqual(g.units.map(u=>u.orders),[0,0,1,0,0,0]);
});
test('Manual redirects preserve motion, routes and geography on the shared clock',()=>{
  const b=ready(),g=b.game;
  for(const id of [0,1,2])move(b,id,g.posts[0].i);
  for(const id of [0,1,2]) {
    const u=g.units[id],before=position(u,1300);
    move(b,id,g.posts[2].i,1300);
    const after=position(u,1300);
    assert.ok(Math.hypot(before.x-after.x,before.z-after.z)<.04);
    if(id<2)assert.ok(u.route.every(i=>streets(b.city.cells).includes(i)));
    else assert.equal(u.route.length,1);
  }
  const t=Math.max(...g.units.map(u=>u.arrive));
  b.tick(t);assert.deepEqual(g.posts[2].votes,[5,0]);
  assert.equal(g.posts[0].value,0);
});
test('The vote weights, Rally, charge, change of ownership and clock banks resolve at exact boundaries',()=>{
  const b=ready(),g=b.game,[a,m,c]=g.posts;
  move(b,0,m.i);move(b,3,m.i);move(b,1,a.i);move(b,2,c.i);
  const tie=g.units[0].arrive;
  b.tick(tie);assert.deepEqual(m.votes,[1,1]);
  rally(b,0,tie);assert.deepEqual(m.votes,[3,1]);
  assert.throws(()=>rally(b,0,tie+50),/recharging/);
  assert.equal(progress(m,g,tie+1500),full/2);
  b.tick(tie+2999);assert.equal(m.owner,1);
  b.tick(tie+3000);assert.equal(m.owner,0);assert.equal(g.units[0].flips,1);
  b.tick(tie+5000);assert.deepEqual(m.votes,[1,1]);
  const second=g.units[2].arrive+full;
  b.tick(second+600);assert.equal(c.owner,0);
  assert.equal(banked(g,second+600),600);
  rally(b,3,second+600);
  b.tick(second+3600);assert.equal(m.owner,1);
  assert.equal(g.bank,3600);
  const third=g.units[1].arrive+full/2;
  b.tick(third);assert.equal(a.owner,0);
  assert.equal(g.bank,3600);
  assert.throws(()=>rally(b,0,tie+cooldown-1),/recharging/);
  rally(b,0,tie+cooldown);
  const win=third+g.goal-3600;
  b.tick(win-1);assert.equal(g.phase,'live');
  b.tick(win);assert.equal(g.phase,'ended');assert.equal(g.winner,0);
  assert.equal(g.ms,win);assert.equal(g.bank,g.goal);
});
test('Disconnect pause, save and resume retain a match including redirects and debrief',()=>{
  const b=ready(),g=b.game;
  move(b,1,g.posts[0].i);move(b,0,g.posts[1].i);
  b.act({type:'pause'},host,2501);
  const copy=JSON.parse(JSON.stringify(b.snapshot())),saved=new Board(copy.city,copy);
  assert.equal(elapsed(saved.game,202000),2501);
  assert.throws(()=>move(saved,0,g.posts[2].i,29000),/resume/);
  assert.throws(()=>rally(saved,1,83000),/resume/);
  b.tick(110000);assert.deepEqual(saved.game,g);
  for (const board of [b,saved]){
    board.act({type:'resume'},host,12500);
    move(board,0,g.posts[2].i,12600);board.tick(180000);
  }
  assert.deepEqual(saved.game,g);assert.equal(g.winner,0);
  saved.act({type:'start',mode:'flags',rev:saved.rev,duration:90},host,190000);
  assert.notEqual(saved.game.round,g.round);
  saved.act({type:'end'},host,190200);assert.equal(saved.game.winner,null);
  saved.act({type:'edit'},host,190201);assert.equal(saved.game,null);
});
test('AI, both sides and both maps resolve identically under slow ticks and fast ticks',()=>{
  const outcomes=new Set();
  for(const id of [4,6])for(const duration of limits)for(const watch of [false,true]){
    for(const round of [1,2,8,10]){
      const c=starter(id),g=match(c,{duration,watch},0,['director'],round);
      const slow=structuredClone(g);
      if(!watch){
        for(const v of [g,slow])command(v,c,{type:'move',round,unit:0,i:g.posts[1].i},host,0);
      }
      for(let t=0;t<=duration*1000;t+=100)advanceMatch(g,c,t);
      advanceMatch(slow,c,duration*1000);
      assert.equal(g.goal,goalSeconds(duration)*1000);
      assert.deepEqual(g,slow);assert.equal(g.phase,'ended');
      assert.ok(g.units.slice(3).some(u=>u.orders>0));
      if(watch)outcomes.add(g.winner);
    }
  }
  assert.deepEqual([...outcomes].sort(),[0,1]);
});
