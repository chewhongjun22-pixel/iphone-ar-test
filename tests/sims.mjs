import test from 'node:test';
import assert from 'node:assert/strict';
import {at,W,H,paint,line,network,readCity,starter,road,adjacent,customise,block,levels,cleanPlan,walkway,walkwayAxis,streetEdit} from '../sims/client/city.js';
import {Board,elapsed,options,score,served,programme,accessTime} from '../sims/client/engine.js';
import {streetImpact} from '../sims/client/planner.js';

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
  for(let id=0;id<7;id++) {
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
  for(const id of [0,1,4,6]) {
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

const setPlan=(b,plan)=>apply(b,'plan',{plan,rev:b.rev});
const planner={id:'user1',name:'Ridge',planner:true};
test('Training towns round trip block modifications with a bounded, credential-free schedule',()=>{
  const c=starter(4),i=c.plan[1].i,mod=customise(c,i,3,12);
  assert.equal(levels(mod,i),12);assert.equal(block(mod,i).turn,3);
  const raw={...mod,plan:mod.plan.map(s=>({...s,token:'bad',crew:'attacker',due:1}))};
  assert.deepEqual(readCity(JSON.parse(JSON.stringify(raw))),mod);
  assert.deepEqual(block(paint(mod,'a',[i]),i),block(paint(c,'a',[i]),i));
  for(const fields of [{i:-1},{i:'0'},{level:13},{level:1.5},{task:'__proto__'},{task:'paint'},{gap:1},{window:1}]){
    assert.throws(()=>cleanPlan([{...c.plan[0],...fields}]));
  }
  for(const p of [Array(11).fill(c.plan[0]),Array(2),{},'text'])assert.throws(()=>cleanPlan(p));
  for(const mods of ['0','?'.repeat(W*H),'8'.repeat(W*H)])assert.throws(()=>readCity({...c,mods}));
  assert.throws(()=>customise(c,i,1,2));assert.throws(()=>customise(c,i,-1,8));
  assert.throws(()=>paint(c,'h',[i]));assert.throws(()=>paint(starter(),'u',[i]));
  assert.throws(()=>readCity({...c,theme:'stadium'}));
  const max={...mod,plan:Array(10).fill(mod.plan[0])};
  assert.ok(JSON.stringify({type:'join',create:true,city:max,v:2}).length<2800);
});
test('A co-planner may change the exercise town and programme, never control the room',()=>{
  const b=new Board(starter(4)),i=b.city.plan[1].i;
  b.act({type:'customise',i,turn:2,floors:9,rev:0},planner,0);
  assert.equal(levels(b.city,i),9);
  assert.throws(()=>b.act({type:'plan',plan:[],rev:0},planner,0),/shared plan/);
  b.act({type:'plan',plan:b.city.plan.slice(0,2),rev:1},planner,0);
  b.act({type:'paint',kind:'a',indices:[0]},planner,0);
  for(const type of ['rename','load','undo','redo','start','pause','end','edit','inject','permit','assign'])
    assert.throws(()=>b.act({type},planner,0),/director/);
  for(const type of ['paint','plan','customise'])assert.throws(()=>b.act({type},medic,0),/director/);
  apply(b,'undo');apply(b,'undo');apply(b,'undo');assert.deepEqual(b.city,starter(4));
  apply(b,'redo');apply(b,'redo');assert.equal(b.city.plan.length,2);
  start(b,'plan');assert.throws(()=>b.act({type:'plan',plan:[],rev:b.rev},planner,0),/Finish/);
});
test('Plans keep broken dependencies visible and block impossible starts',()=>{
  const b=new Board(starter(4)),s=b.city.plan[2];
  assert.equal(programme(b.city).issue,'');
  const bad=(text)=>{
    assert.match(programme(b.city).issue,text);
    assert.throws(()=>start(b,'plan'),text);
    apply(b,'undo');assert.equal(programme(b.city).issue,'');
  };
  apply(b,'paint',{kind:'x',indices:[s.i]});bad(/missing site/);
  apply(b,'paint',{kind:'x',indices:adjacent(s.i).filter(i=>road(b.city.cells[i]))});bad(/Connect by road/);
  apply(b,'paint',{kind:'y',indices:[s.i]});bad(/Level 2/);
  setPlan(b,[{...s,level:3}]);
  apply(b,'customise',{i:s.i,turn:0,floors:2,rev:b.rev});bad(/Level 3/);
  setPlan(b,[s,{...s,gap:15}]);bad(/already booked/);
  setPlan(b,[s,{...s,gap:30}]);assert.equal(programme(b.city).issue,'');
  setPlan(b,[]);bad(/Add a serial/);
  assert.throws(()=>start(new Board(starter(5)),'plan'),/Add a serial/);
});
test('First rehearsal is playable from a blank ground and the authored timing controls the round',()=>{
  const b=new Board(starter(5)),draw=(kind,...indices)=>apply(b,'paint',{kind,indices});
  draw('m',0);draw('r',1,2);draw('c',3);draw('v',W+1);
  setPlan(b,[{i:3,task:'relay',gap:30,window:20,level:3},{i:W+1,task:'aid',gap:20,window:45}]);
  apply(b,'start',{mode:'plan',duration:999,calls:['invalid']});
  assert.equal(b.game.duration,65000);assert.deepEqual(b.game.schedule,[0,20000]);
  assert.throws(()=>apply(b,'inject',{crew:'m',i:W+1}),/Reserved/);
  assert.throws(()=>apply(b,'dispatch',{id:1,air:true}),/No flights/);
  assert.throws(()=>b.act({type:'report',id:1},medic,0),/arrive/);
  b.act({type:'dispatch',id:1},medic,0);
  const call=b.game.calls[0],ready=call.trip.arrive+accessTime(call);
  b.tick(ready-1);assert.equal(call.status,'sent');
  b.tick(ready);assert.equal(call.status,'arrived');assert.equal(served(b.game),0);
  assert.throws(()=>b.act({type:'report',id:1},{...medic,crew:'d'},ready),/different crew/);
  apply(b,'pause',{},ready);b.tick(42000);
  assert.throws(()=>b.act({type:'report',id:1},medic,42000),/resume/);
  apply(b,'resume',{},42000);
  b.act({type:'report',id:1},medic,42000);assert.equal(call.report.at,ready);
  assert.equal(call.status,'done');assert.equal(call.trip.leave,ready);
  assert.throws(()=>b.act({type:'report',id:1},medic,42000),/arrive/);
  b.tick(42000+20000-ready);
  assert.equal(b.game.calls[1].status,'open');
  b.tick(110000);assert.equal(b.game.calls[1].reason,'Not sent');assert.equal(served(b.game),1);
});
test('No report holds a vehicle and costs the team the serial, even when delivery succeeded',()=>{
  const b=new Board(starter(4)),s=b.city.plan[0];
  setPlan(b,[s,{...s,i:b.city.plan[2].i,gap:15,window:45}]);
  start(b,'plan');apply(b,'dispatch',{id:1});b.tick(15500);
  assert.equal(b.game.calls[0].status,'arrived');
  b.tick(30000);assert.equal(b.game.calls[0].reason,'No report');
  assert.equal(served(b.game),0);assert.equal(score(b.game),0);
  b.tick(90000);assert.equal(b.game.phase,'ended');
});
test('Concurrent rehearsal timings and reports persist across reconnects and clock gaps',()=>{
  for(const id of [4,6]){
    let b=new Board(starter(id));
    start(b,'plan');assert.equal(b.game.calls.length,id===4?1:2);
    for(let t=0;t<90000&&b.game.phase==='live';t+=200){
      b.tick(t);
      for(const c of b.game.calls){
        if(c.status==='open'&&!options(b.game,b.net,c,t).roadError)apply(b,'dispatch',{id:c.id},t);
        if(c.status==='arrived')apply(b,'report',{id:c.id},t);
      }
      if(t===3000)b=new Board(b.city,structuredClone(b.snapshot()));
    }
    assert.equal(b.game.phase,'ended');
    assert.equal(served(b.game),b.city.plan.length);
    const fast=new Board(starter(id)),slow=new Board(starter(id));
    for(const x of [fast,slow]){start(x,'plan');apply(x,'dispatch',{id:1})}
    for(let t=0;t<90000;t+=241)fast.tick(t);
    fast.tick(90000);slow.tick(90000);assert.deepEqual(slow.game,fast.game);
    assert.equal(score(slow.game),0);
  }
});

test('A temporary closure previews the detour, changes dispatch and survives a round trip',()=>{
  const b=new Board(starter(5)),draw=(kind,...indices)=>apply(b,'paint',{kind,indices});
  draw('q',0);draw('r',1,2,3,W+1,W+2,W+3);draw('a',4);
  setPlan(b,[{task:'inspect',i:4,gap:0,window:30}]);
  const direct=programme(b.city).rows[0].best;
  assert.deepEqual(direct.route,[0,1,2,3,4]);
  const action={type:'street',rev:b.rev,i:2,closed:true,span:0};
  assert.throws(()=>b.act(action,medic,0),/director/);
  b.act(action,{...medic,planner:true},0);
  assert.throws(()=>b.act(action,host,0),/changed/);
  assert.deepEqual(readCity(JSON.parse(JSON.stringify(b.city))),b.city);
  const detour=programme(b.city).rows[0].best;
  assert.deepEqual(detour.route,[0,1,W+1,W+2,W+3,3,4]);
  assert.ok(detour.time>direct.time);
  apply(b,'street',{rev:b.rev,i:1,closed:true,span:0});
  assert.match(programme(b.city).issue,/Connect by road/);
  apply(b,'undo');assert.equal(b.city.cells[1],'r');
  start(b,'plan');apply(b,'dispatch',{id:1});
  assert.deepEqual(b.game.calls[0].trip.route,detour.route);
  assert.equal(b.game.calls[0].trip.arrive,detour.time);
  assert.throws(()=>b.act({...action,rev:b.rev,closed:false},host,100),/Finish/);
});
test('The street preview reports the time added and saved by a Seraya detour',()=>{
  const base=starter(4),i=at(3,6),modified=streetEdit(base,i,true,0);
  const delta=programme(modified).rows[4].best.arrive-programme(base).rows[4].best.arrive;
  assert.equal(delta,5120);
  assert.equal(streetImpact(base,i,true),'Serial 5 · 5.12s later');
  assert.equal(streetImpact(modified,i,false),'Serial 5 · 5.12s earlier');
});
test('Elevated walkways require paired blocks and never count as a road to a site',()=>{
  let c=paint(starter(5),'r',[W+1]);
  assert.throws(()=>streetEdit(c,W+1,true,2),/both sides/);
  c=paint(c,'u',[W,W+2]);
  assert.equal(walkwayAxis(c,W+1),1);
  const custom=streetEdit(c,W+1,false,2);
  assert.equal(walkway(readCity(custom),W+1),1);
  assert.equal(walkway(paint(custom,'x',[W]),W+1),-1);
  assert.equal(walkway(streetEdit(custom,W+1,false,1),W+1),-1);
  assert.equal(walkway(streetEdit(custom,W+1,true,2),W+1),1);
  for(const v of [null,3,'1',-1])assert.throws(()=>streetEdit(c,W+1,false,v),/valid/);
  assert.throws(()=>streetEdit(c,W,true,0),/valid/);
  assert.throws(()=>streetEdit(c,W+1,'yes',1),/valid/);
  assert.throws(()=>streetEdit(starter(0),at(3,4),true,0),/valid/);
});
