import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { Tabletop,plotFlight } from '../public/js/tabletop.js';
import { Sprint } from '../public/js/sprint.js';
import { PerspectiveCamera,Vector3,Scene } from '../public/vendor/three.module.js';

const camera=()=>new PerspectiveCamera(48,1,1,24000);
const bounds={width:3116.2,depth:2764.4,cx:0,cz:0};
const level={pitch:0,yaw:0,roll:0};
const pilot={x:-245,y:125,z:80};
const almost=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);

test('tabletop keeps all map corners in frame across device sizes and rotations',()=>{
  const board=new Tabletop({});
  const cam=camera();
  for(const [w,h] of [[320,568],[390,844],[844,390],[640,768],[1440,900],[2560,1080]]){
    for(let turn=0;turn<12;turn++){
      board.azimuth=Math.PI*turn/6;
      board.pose(cam,bounds,pilot,w,h,level);
      for(const x of [-1558.1,1558.1])for(const z of [-1382.2,1382.2]){
        const corner=new Vector3(x,0,z).project(cam);
        assert.ok(Math.abs(corner.x)<.91 && Math.abs(corner.y)<.87 && Math.abs(corner.z)<1);
      }
      const origin=new Vector3().project(cam);
      almost(origin.x,0);
      almost(origin.y,w<h?-.07:0);
    }
  }
});

test('the standalone tabletop opens on the bay and can still fit the entire map',()=>{
  const board=new Tabletop({}),cam=camera();
  for(const [w,h] of [[320,568],[390,844],[844,390],[1366,768]]){
    board.home(true);
    const close=board.pose(cam,bounds,pilot,w,h,level);
    for(const point of [pilot,{x:-29,y:40,z:-233},{x:144,y:210,z:94}]){
      const p=new Vector3().copy(point).project(cam);
      assert.ok(Math.abs(p.x)<.85&&Math.abs(p.y)<.85);
    }
    board.zoomBy(1/board.zoom);
    const full=board.pose(cam,bounds,pilot,w,h,level);
    assert.ok(full>2*close);
    almost(board.pivot.length(),0);
    for(const x of [-1558.1,1558.1])for(const z of [-1382.2,1382.2]){
      const p=new Vector3(x,0,z).project(cam);
      assert.ok(Math.abs(p.x)<.91 && Math.abs(p.y)<.87 && Math.abs(p.z)<1);
    }
  }
});

test('two pointers zoom without yaw and a recenter ends all gestures',()=>{
  const canvas={setPointerCapture(){}};
  const board=new Tabletop(canvas);
  const point=(pointerId,clientX,clientY)=>({pointerId,clientX,clientY});
  canvas.onpointerdown(point(1,0,40));
  assert.equal(board.pointers.size,0);
  board.active=true;
  const initial=board.azimuth;
  canvas.onpointerdown(point(1,40,10));
  canvas.onpointerdown(point(2,100,10));
  canvas.onpointermove(point(2,160,10));
  almost(board.zoom,2);
  almost(board.azimuth,initial);
  canvas.onpointercancel(point(1,40,10));
  canvas.onpointermove(point(2,190,100));
  assert.notEqual(board.azimuth,initial);
  board.home();
  assert.equal(board.pointers.size,0);
  almost(board.zoom,1);
  almost(board.azimuth,initial);
});

test('the pilot marker stays on the drone in follow mode and hides behind the camera',()=>{
  const board=new Tabletop({});
  const cam=camera();
  const marker=()=>({style:{},setAttribute(k,v){this[k]=v}});
  const me=marker(),destination=marker(),line=marker();
  const game={p:pilot,yaw:.9,goal:new Sprint().route[0]};
  board.follow=true;
  board.pose(cam,bounds,pilot,1100,720,level);
  assert.ok(plotFlight(cam,game,1100,720,me,destination,line));
  const [x,y]=me.transform.match(/[0-9.]+/g).map(Number);
  almost(x,550);almost(y,360);
  assert.match(line.d,/^M.+L/);
  board.pose(cam,bounds,pilot,1100,720,{...level,yaw:Math.PI});
  assert.equal(plotFlight(cam,game,1100,720,me,destination,line),false);
  assert.equal(me.style.display,'none');
  assert.equal(line.d,'');
});

test('Swift and browser agree on every gate, the hit radius and both sets of medal times',()=>{
  const swift=readFileSync(new URL('../ios/Skyport/Flight.swift',import.meta.url),'utf8');
  const gates=[...swift.matchAll(/SprintGate\("([^"]+)",\s*(-?\d+),\s*(-?\d+),\s*(-?\d+)\)/g)]
    .map(([,name,x,y,z])=>[name,+x,+y,+z]);
  const race=new Sprint(), gentle=new Sprint({gentle:true});
  assert.deepEqual(gates,race.route.map(p=>[p.name,p.x,p.y,p.z]));
  const radius=Number(swift.match(/struct SprintGate\s*\{\s*static let radius: Float = (\d+)/)?.[1]);
  assert.ok(race.route.every(p=>p.radius===radius));
  for(const medal of ['Gold','Silver','Bronze']){
    assert.ok(swift.includes('gentle ? '+gentle.targets[medal]+' : '+race.targets[medal]+') { return "'+medal+'"'));
  }
});

test('the visible race hoops stay on the simulated crossing planes at every gate',async t=>{
  const hooks=registerHooks({resolve(name,context,next){
    if(name==='three')return {shortCircuit:true,url:new URL('../public/vendor/three.module.js',import.meta.url).href};
    return next(name,context);
  }});
  t.after(()=>hooks.deregister());
  const {RaceCourse}=await import('../public/js/course.js');
  const race=new Sprint(),scene=new Scene(),course=new RaceCourse(scene,false);
  for(let stage=0;stage<race.route.length;stage++){
    course.update({stage,route:race.route},stage);
    const gate=race.route[stage],ring=course.active.root;
    assert.ok(ring.visible);
    assert.equal(course.next.root.visible,stage<race.route.length-1);
    almost(ring.position.distanceTo(gate),0);
    almost(ring.scale.x,gate.radius);
    const normal=new Vector3(0,0,1).applyQuaternion(ring.quaternion);
    almost(normal.x,Math.sin(gate.yaw));
    almost(normal.z,Math.cos(gate.yaw));
  }
  course.update({stage:8,route:race.route},8);
  assert.ok(!course.active.root.visible && course.burst.visible);
  course.update({stage:8,route:race.route},9);
  assert.equal(course.burst.visible,false);
  course.reset();
  assert.ok(scene.children.every(p=>!p.visible));
});
