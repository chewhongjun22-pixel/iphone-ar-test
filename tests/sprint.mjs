import {raceColors,raceGates} from '../public/js/race.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { Flight, distance } from '../public/js/flight.js';

// Stamp the real footprints and hand-built landmarks, omitting only canvas
// drawing for textures. These tests require no network, camera or renderer.
async function cityField() {
  const asset=name=>new URL('../public/'+name,import.meta.url);
  const urls=new Map([
    ['three',asset('vendor/three.module.js').href],
    ['three/addons/utils/BufferGeometryUtils.js',asset('vendor/BufferGeometryUtils.js').href]
  ]);
  const hooks=registerHooks({
    resolve(name,context,next) {
      return urls.has(name)?{shortCircuit:true,url:urls.get(name)}:next(name,context);
    }
  });
  const ctx=new Proxy({}, {get:(obj,key)=>obj[key]??(()=>ctx)});
  const saved=globalThis.document;
  try {
    globalThis.document={createElement:()=>({getContext:()=>ctx})};
    const {buildCity}=await import('../public/js/city.js');
    const {buildLandmarks}=await import('../public/js/landmarks.js');
    const map=JSON.parse(readFileSync(asset('data/marina.json'),'utf8'));
    const {field}=buildCity(map);
    buildLandmarks(map,field);
    return field;
  } finally {
    hooks.deregister();
    if(saved===undefined) delete globalThis.document;
    else globalThis.document=saved;
  }
}
const field=await cityField();
const race=(options={})=>new Flight('sprint',{},field,options);
const forward={forward:1,strafe:0,lift:0,yaw:0};
const neutral={...forward,forward:0};
const near=(a,b,tolerance=1e-6)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b);

// A first-time pilot can keep the right stick forward and tap Line up
// once per gate. Simulate that with no writes to pose, time, stage or score.
function run({gentle=false,hz=60,delay=0,wait=0,ghost=null}={}) {
  const f=race({gentle,ghost});
  for(let i=0;i<wait*hz+3*hz;i++) f.step(1/hz,neutral);
  let nextTurn=0;
  for(let i=0;i<hz*150 && !f.complete;i++) {
    if(i===nextTurn) f.face();
    const prev=f.goal, last=f.stage;
    f.step(1/hz,forward);
    assert.equal(f.blockedUntil,0,'flight blocked before '+prev.name);
    if(f.stage!==last) {
      assert.equal(f.stage,last+1);
      assert.equal(f.score,100*f.stage);
      assert.equal(f.sprint.splits.length,f.stage);
      assert.ok(distance(f.p,prev)<=prev.radius+68/hz,prev.name);
      assert.ok(f.speed>38,'a gate should never require hovering');
      assert.equal(f.guidance().progress,f.stage/f.route.length);
      nextTurn=i+1+Math.round(delay*hz);
    }
  }
  assert.ok(f.complete,'stalled before '+f.goal?.name);
  assert.equal(f.score,800);
  near(f.sprint.splits.at(-1),f.elapsed);
  return f;
}

test('Bay Sprint launch locks controls for three seconds, then counts only active flight',()=>{
  const f=race(), spawn={...f.p}, yaw=f.yaw;
  assert.equal(f.sprint.countdown,3);
  for(let i=0;i<30;i++) {
    f.step(.1,{...forward,yaw:1,lift:1});
    assert.deepEqual(f.p,spawn);
    assert.equal(f.yaw,yaw);
    assert.equal(f.elapsed,0);
    assert.equal(f.score,0);
    if(i%10===9) near(f.sprint.countdown,3-(i+1)/10);
  }
  f.step(.1,forward);
  near(f.elapsed,.1);
  assert.ok(distance(f.p,spawn)>0);
  assert.equal(f.sprint.record(),null);
  assert.equal(f.sprint.ghost(),null);

  const irregular=race();
  for(let i=0;i<39;i++) irregular.step(.077,forward);
  near(irregular.elapsed,.003);
});

test('every ring and its approach have room to fly on the supplied Marina Bay map',()=>{
  const f=race();
  let prev=f.p, length=0;
  for(const gate of f.route) {
    near(gate.yaw,Math.atan2(prev.x-gate.x,prev.z-gate.z));
    assert.ok(field.maxAlong(prev,gate,60)+6<Math.min(prev.y,gate.y),gate.name);
    assert.ok(field.maxAround(gate.x,gate.z,gate.radius)+6<gate.y-gate.radius,gate.name);
    assert.ok(distance(prev,gate)>gate.radius*2);
    length+=distance(prev,gate);
    prev=gate;
  }
  near(distance(prev,f.p),0);
  near(length,3406,1);
});

for(const gentle of [false,true]) test('all eight gates with '+(gentle?'Gentle':'standard')+' controls at 30, 60 and 120 Hz',t=>{
  const runs=[30,60,120].map(hz=>run({gentle,hz}));
  for(const f of runs) {
    assert.equal(f.sprint.medal,'Gold');
    near(f.elapsed,runs[1].elapsed,.12);
    near(f.elapsed,gentle?83.5:51.6,.3);
    const finish=f.elapsed, position={...f.p};
    f.step(.1,forward);
    assert.equal(f.elapsed,finish);
    assert.deepEqual(f.p,position);
  }
  const late=run({gentle,delay:1});
  assert.ok(late.elapsed>runs[1].elapsed);
  t.diagnostic(runs.map(f=>f.elapsed.toFixed(2)).join(' / ')+' s. With one-second turn delays, '+late.elapsed.toFixed(2)+' s.');
});

test('a high-speed near miss earns nothing, then Line up recovers through the back of the ring',()=>{
  const f=race(), gate=f.goal;
  for(let i=0;i<900&&!f.sprint.missed;i++) f.step(1/60,{...forward,strafe:.4});
  assert.equal(f.sprint.missed,true);
  assert.equal(f.stage,0);
  assert.equal(f.score,0);
  assert.equal(f.goal,gate);
  assert.match(f.guidance().hint,/back through/);
  f.face();
  for(let i=0;i<600&&!f.stage;i++) f.step(1/60,forward);
  assert.equal(f.stage,1);
  assert.equal(f.sprint.missed,false);
  assert.equal(f.score,100);
  assert.ok(distance(f.p,gate)<gate.radius);
});

test('a pilot must actually cross the gate plane, even if already inside its radius',()=>{
  const f=race(), first=f.goal;
  for(let i=0;i<600&&distance(f.p,first)>35;i++) f.step(1/60,forward);
  for(let i=0;i<120;i++) f.step(1/60,neutral);
  assert.ok(distance(f.p,first)<first.radius);
  assert.equal(f.score,0);
  for(let i=0;i<60;i++) f.step(1/60,forward);
  assert.equal(f.score,100);
  assert.notEqual(f.goal,first);
});

test('medals reward elapsed time, splits compare like presets and only a faster lap replaces a ghost',()=>{
  const old=run({wait:6});
  assert.equal(old.sprint.medal,'Silver');
  const first=old.sprint.record();
  assert.ok(first.length<20000);
  const faster=run({ghost:first});
  near(faster.sprint.best,old.elapsed);
  near(faster.sprint.delta,-6);
  const best=faster.sprint.record();
  assert.ok(best);
  const slower=run({ghost:best,wait:20});
  assert.equal(slower.sprint.medal,'Bronze');
  near(slower.sprint.delta,20);
  assert.equal(slower.sprint.record(),null);
  assert.equal(race({gentle:true,ghost:best}).sprint.best,null);
  const long=run({wait:605,hz:10});
  assert.equal(long.sprint.medal,'Finisher');
  const compact=long.sprint.record();
  assert.ok(compact.length<500);
  const retry=race({ghost:compact});
  near(retry.sprint.best,long.elapsed);
  assert.equal(retry.sprint.ghost(),null);
});

test('ghost interpolation matches the race, wraps yaw and rejects malformed or stale records',()=>{
  const f=run(), record=f.sprint.record();
  const retry=race({ghost:record}), s=retry.sprint;
  assert.ok(distance(s.ghost(),retry.p)<.1);
  assert.ok(distance(s.ghost(f.elapsed),f.p)<.1);
  assert.equal(s.ghost(f.elapsed+.01),null);
  for(let i=0;i<f.route.length;i++) {
    const pos=s.ghost(f.sprint.splits[i]);
    assert.ok(distance(pos,f.route[i])<f.route[i].radius);
  }
  const raw=JSON.parse(record);
  raw.samples[0][3]=31300; raw.samples[1][3]=-31300;
  near(Math.abs(race({ghost:JSON.stringify(raw)}).sprint.ghost(1/16).yaw),Math.PI);
  for(const invalid of [
    'null','{','x'.repeat(200001),JSON.stringify({...raw,version:0}),
    JSON.stringify({...raw,splits:raw.splits.slice().reverse()}),
    JSON.stringify({...raw,samples:raw.samples.slice(1)}),
    record.replace('[-2450','[90000'),record.replace('[-2450','[null')
  ]) {
    const rejected=race({ghost:invalid}).sprint;
    assert.equal(rejected.best,null);
    assert.equal(rejected.ghost(),null);
  }
});

// Use the same built city, collision checks, inputs and clock as the player.
// Only the heading assist is tapped after a gate. Never move the aircraft.
const trio=(gentle=false)=>new Flight('race',{},field,{gentle,pilotControls:true});
function guidedRun({seed=0,gentle=false,ghost,pressure=1,hz=60,reaction=.6}={}){
  const f=new Flight('race',{},field,{seed,gentle,ghost});
  const input={...forward,forward:pressure};
  let turn=null;
  for(let i=0;i<hz*180&&!f.complete;i++){
    if(turn===null&&f.guidance().hint.includes('Line up'))turn=i+Math.round(hz*reaction);
    if(i===turn){f.face();turn=null}
    f.step(1/hz,input);
  }
  return f;
}
test('the actual Line up hint gives time to react on varied rival lines',()=>{
  const lines=new Set();
  for(const gentle of [false,true])for(const hz of [30,60,120]){
    const f=guidedRun({gentle,hz,seed:hz/21});
    const q=f.race;
    lines.add(q.rivals[0].line.join());
    assert.equal(q.winner,'player','hint pilot at '+hz+' Hz with '+q.preset+' controls');
    assert.ok(q.gap>0&&q.gap<80);
    assert.equal(q.splits.length,raceGates.length);
    near(q.splits.at(-1),f.elapsed);
    assert.ok(q.splits.every((t,i)=>t>(q.splits[i-1]||0)));
    assert.ok(q.medal);
    assert.ok(q.record());
  }
  assert.equal(lines.size,3);
});
test('a loss never saves the winning pilot’s time as your best, but you can finish your own lap',()=>{
  const pilot=guidedRun({pressure:.9,reaction:1.2}),q=pilot.race;
  const winningTime=pilot.elapsed,winner=q.winnerName;
  assert.equal(q.winner,'rival');
  assert.equal(q.record(),null);
  assert.equal(q.medal,null);
  assert.ok(q.splits.length<raceGates.length);
  const positions=q.rivals.map(r=>({...r.flight.p}));
  assert.ok(q.continueLap());
  assert.equal(q.continueLap(),false);
  assert.equal(pilot.complete,false);
  for(let i=0;i<60*60&&!pilot.complete;i++){pilot.face();pilot.step(1/60,forward)}
  assert.ok(pilot.complete&&pilot.elapsed>winningTime&&q.medal);
  near(pilot.elapsed,q.splits.at(-1));
  assert.equal(q.winnerName,winner);
  assert.equal(q.winner,'rival');
  assert.equal(q.heat.time,winningTime);
  assert.deepEqual(q.rivals.map(r=>r.flight.p),positions);
  const record=q.record();
  assert.ok(record);
  const better=guidedRun({ghost:record}).race;
  near(better.best,pilot.elapsed);
  assert.ok(better.record());
  assert.ok(better.ghost(3));
  assert.equal(better.ghost(pilot.elapsed+.01),null);
  assert.match(better.tip(),/Gate|best lap/);
  assert.equal(race({ghost:record}).sprint.best,null);
  for(const options of [{gentle:true,ghost:record},{ghost:'corrupt'},{ghost:'x'.repeat(200001)}])
    assert.equal(new Flight('race',{},field,options).race.best,null);
});
test('alignment is requested at twenty degrees, never during the automatic turn',()=>{
  const f=trio();
  f.race.countdown=0;
  f.yaw=f.bearing(f.goal)+19*Math.PI/180;
  assert.doesNotMatch(f.guidance().hint,/Line up/);
  f.yaw+=2*Math.PI/180;
  assert.match(f.guidance().hint,/Line up/);
  f.face();
  assert.doesNotMatch(f.guidance().hint,/Line up/);
});
test('a three-pilot launch holds distinct lanes through the same countdown',()=>{
  const player=trio(),bots=player.race.rivals;
  assert.deepEqual(bots.map(r=>r.name),['Kite','Echo']);
  assert.equal(new Set([0,...bots.map(r=>r.seat)].map(i=>raceColors[i])).size,3);
  const [a,b]=bots.map(r=>r.flight);
  for(const bot of [a,b]){
    near(distance(player.p,bot.p),21);
    assert.equal(bot.field,player.field);
    assert.equal(bot.response,player.response);
    assert.equal(player.route,bot.route);
  }
  near(distance(a.p,b.p),42);
  assert.notEqual(bots[0].stick.travel,bots[1].stick.travel);
  const racers=[player,a,b],start=racers.map(f=>({...f.p}));
  assert.equal(player.sprint,undefined);
  for(let i=0;i<30;i++)player.step(.1,{...forward,lift:1,yaw:1});
  assert.deepEqual(racers.map(f=>f.p),start);
  near(player.elapsed,0);
  player.step(.1,forward);
  for(const [i,f] of racers.entries()){
    near(f.elapsed,.1);
    assert.ok(distance(f.p,start[i])>.5);
  }
  assert.ok(Math.abs(player.race.gap)<.1);
});

test('all twelve rings have room for all lanes at the starting altitude',()=>{
  const {route,p}=trio();
  assert.equal(route.length,12);
  assert.ok(route.at(-1).end>3600);
  for(const g of route){
    const c=Math.cos(g.yaw),s=Math.sin(g.yaw);
    for(let along=0;along<=g.leg;along+=2){
      for(let side=-g.radius;side<=g.radius;side+=2){
        const x=g.x+along*s+side*c,z=g.z+along*c-side*s;
        const {floor,ceiling}=field.around(x,z,p.y);
        assert.ok(p.y>floor+6&&p.y<ceiling-6,g.name);
        if(!along){
          const rise=Math.sqrt(g.radius*g.radius-side*side);
          assert.ok(g.y-rise>floor+6&&g.y+rise<ceiling-6,g.name);
        }
      }
    }
  }
});

test('the full circuit allows a human reaction against both rivals at multiple frame rates',()=>{
  for(const gentle of [false,true])for(const hz of [30,60,120]){
    const f=trio(gentle),{rivals}=f.race;
    let turn=Infinity;
    for(let i=0;i<hz*105&&!f.complete;i++){
      if(i===turn)f.face();
      const last=f.stage;
      f.step(1/hz,forward);
      assert.ok(f.race.playerProgress>=0&&f.race.playerProgress<=1);
      for(const {flight:b,progress} of rivals){
        assert.ok(progress>=0&&progress<=1);
        assert.ok(Math.hypot(b.v.x,b.v.z)<=f.response.speed+.001);
        assert.equal(b.blockedUntil,0);
      }
      assert.equal(f.blockedUntil,0);
      assert.ok(distance(rivals[0].flight.p,rivals[1].flight.p)>15);
      if(f.stage!==last){
        assert.equal(f.stage,last+1);
        if(f.stage<=2)assert.ok(Math.abs(f.race.gap)<20);
        turn=i+1+Math.round(.4*hz);
      }
    }
    assert.equal(f.race.winner,'player');
    assert.equal(f.race.rank,1);
    assert.equal(f.stage,raceGates.length);
    assert.equal(f.score,100*raceGates.length);
    near(f.race.playerProgress,1);
    for(const r of rivals){
      assert.equal(r.flight.stage,raceGates.length-1);
      assert.ok(r.gap>0&&r.gap<(gentle?190:65));
      near(r.flight.elapsed,f.elapsed);
    }
    near(f.elapsed,gentle?89.1:55.5,.18);
  }
});

test('both opponents can fly on their own and the race stops at the first finish',()=>{
  const f=trio(),bots=f.race.rivals;
  for(let i=0;i<1000&&!f.complete;i++)f.step(.1,neutral);
  assert.equal(f.race.winner,'rival');
  assert.equal(f.race.rank,3);
  assert.equal(f.score,0);
  for(const r of bots){
    assert.equal(r.flight.blockedUntil,0);
    assert.ok(r.progress>.95);
  }
  const winner=bots.find(r=>r.name===f.race.winnerName);
  assert.equal(winner.flight.score,raceGates.length*100);
  near(winner.progress,1);
  near(f.race.gap,-raceGates.at(-1).end);
  const clock=f.elapsed,final=bots.map(r=>({...r.flight.p}));
  f.step(.1,forward);
  assert.equal(clock,f.elapsed);
  assert.deepEqual(bots.map(r=>r.flight.p),final);
});

test('missing a ring never credits the next gate and a return through it recovers',()=>{
  const f=trio(),q=f.race;
  q.countdown=0;
  const gate=f.goal;
  const side=(along,offset)=>({
    x:gate.x+along*Math.sin(gate.yaw)+offset*Math.cos(gate.yaw),y:gate.y,
    z:gate.z+along*Math.cos(gate.yaw)-offset*Math.sin(gate.yaw)
  });
  Object.assign(q.previous,side(1,50));
  Object.assign(f.p,side(-1,50));
  q.advance(f,.01);
  assert.ok(q.missed&&f.stage===0&&f.score===0);
  assert.match(f.guidance().hint,/Missed/);
  Object.assign(f.p,side(-5,2));q.advance(f,.01);
  Object.assign(f.p,side(1,2));q.advance(f,.01);
  assert.ok(!q.missed&&f.stage===1&&f.score===100);
});

test('photo finishes freeze all three aircraft at the first crossing, including a three-way draw',()=>{
  for(const [a,b,c,winner,first,rank] of [
    [.25,.75,.9,'player',undefined,1],[.75,.25,.9,'rival','Kite',2],
    [.75,.5,.25,'rival','Echo',3],[.5,.5,.5,'draw',undefined,1],[.9,.5,.5,'draw','Kite',3]
  ]){
    const f=trio(),q=f.race,gate=f.route.at(-1);
    const pose=t=>({x:gate.x+t*Math.sin(gate.yaw),y:gate.y,z:gate.z+t*Math.cos(gate.yaw)});
    const racers=[{flight:f,previous:q.previous},...q.rivals],times=[a,b,c];
    q.steer=()=>{};
    for(const [i,{flight,previous}] of racers.entries()){
      flight.stage=f.route.length-1;flight.checkpoint=gate;
      Object.assign(previous,pose(times[i]));Object.assign(flight.p,pose(times[i]-1));
    }
    q.advance(f,.01);
    const t=Math.min(a,b,c);
    assert.equal(q.winner,winner);
    assert.equal(q.winnerName,first);
    assert.equal(q.rank,rank);
    for(const [i,{flight}] of racers.entries()){
      near(flight.elapsed,.01*t);
      near(distance(flight.p,pose(times[i]-t)),0);
      assert.equal(flight.stage,times[i]===t?f.route.length:f.route.length-1);
    }
  }
});
