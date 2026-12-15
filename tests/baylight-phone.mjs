import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as T from '../web/vendor/three.module.js';
import {diskGeometry,tableMeshes} from '../web/baylight/disk.js';
import {cameraRig} from '../web/baylight/camera.js';
import {festival} from '../web/baylight/marina.js';
import {sites,at} from '../web/baylight/reach.js';

const hooks=registerHooks({resolve(id,context,next){
  if(id==='three')return {shortCircuit:true,url:new URL('../web/vendor/three.module.js',import.meta.url).href};
  return next(id,context);
}});
const {preparePrograms}=await import('../web/baylight/landscape.js');
hooks.deregister();

function rendererFor(ready){
  const programs=[];
  const gl={isContextLost:()=>false,flush(){},getExtension:()=>({COMPLETION_STATUS_KHR:37297}),
    getProgramParameter:ready};
  return {getContext:()=>gl,info:{programs},compile(program){programs.push({program})}};
}

test('switching maps lets the old shaders finish without blocking the new map',async()=>{
  const first=new AbortController(),next=new AbortController();
  const polls=[];
  let finished=false;
  const renderer=rendererFor(name=>{
    polls.push(name);
    assert.ok(polls.length<=3,'polled another map or a completed program');
    return name==='marina'||finished;
  });
  const loading=preparePrograms(renderer,'reach',null,first.signal);
  first.abort();
  await preparePrograms(renderer,'marina',null,next.signal);
  assert.deepEqual(polls,['reach','marina']);
  finished=true;
  await loading;
  assert.deepEqual(polls,['reach','marina','reach']);
  await preparePrograms(renderer,'cancelled',null,first.signal);
  assert.equal(renderer.info.programs.length,2);
});

test('a missing GPU completion signal cannot keep a player on the relief map forever',async t=>{
  let now=0,polls=0;
  t.mock.method(performance,'now',()=>now);
  const renderer=rendererFor(()=>{now+=1000;assert.ok(++polls<=2,'unbounded wait');return false});
  await preparePrograms(renderer,'marina',null,new AbortController().signal);
  assert.ok(polls>0&&polls<=2);
});

function geometry(){
  const g=new T.BufferGeometry();
  // Entirely inside, beyond the edge, a bridge spanning the full disk,
  // and the corner of a box which misses the disk on a diagonal.
  g.setAttribute('position',new T.Float32BufferAttribute([
    2,0,0, 3,1,1, 4,0,0,    46,1,0, 54,1,0, 52,2,23,
    -52,0,0, 55,1,3, 54,1,-6,   38,0,35, 45,1,42, 50,2,45
  ],3));
  g.setIndex([0,1,2,3,4,5,6,7,8,9,10,11]);
  return g;
}

test('the phone table keeps spans crossing the rim and preserves material groups and index order',()=>{
  const g=geometry(),center={x:3,z:0};
  g.addGroup(0,6,3);g.addGroup(6,6,1);
  const cut=diskGeometry(g,center,40);
  assert.deepEqual([...cut.index.array],[0,1,2,6,7,8]);
  assert.deepEqual(cut.groups,[{start:0,count:3,materialIndex:3},{start:3,count:3,materialIndex:1}]);
  assert.equal(cut.attributes.position,g.attributes.position);
  assert.equal(g.index.count,12);
  g.setDrawRange(3,6);
  assert.deepEqual([...diskGeometry(g,center,40).index.array],[6,7,8]);
  assert.equal(diskGeometry(g,center,200),undefined);
});

test('visiting the water and disposing a table restore its full geometry and leave transformed meshes alone',()=>{
  const g=geometry();
  g.setIndex(Array.from({length:6000},(_,i)=>i%12));
  const scene=new T.Group(),a=new T.Mesh(g),b=new T.Mesh(g);
  b.position.x=1;scene.add(a,b);
  const table=tableMeshes(scene,{x:3,z:0},16);
  table.select(true);const cut=a.geometry;
  assert.equal(cut.index.count,3000);assert.equal(b.geometry,g);
  table.select(false);assert.equal(a.geometry,g);
  table.select(true);assert.equal(a.geometry,cut);
  let disposed=0;
  cut.addEventListener('dispose',()=>disposed++);table.dispose();
  assert.equal(disposed,1);assert.equal(a.geometry,g);assert.equal(b.geometry,g);
});

test('each map’s opening routes fit between the floating score and camera controls after phone rotation',()=>{
  for(const map of [festival,{sites,at,frame:1.13}]){
    const rig=cameraRig({...map,height:()=>.00038});
    rig.frameGame(true);
    for(const [width,height] of [[320,395],[390,589],[376,320],[601,375],[534,372],[393,607],[768,867]]){
      const old=rig.revision;
      rig.resize(width,height);rig.update(1,.016);
      assert.ok(rig.revision>old);
      for(let lane=0;lane<map.sites.length;lane++)for(let j=0;j<=40;j++){
        const [x,y,front]=rig.project(...map.at(lane,j/40),.003);
        assert.ok(front&&x>=12&&x<=width-12&&y>54&&y<height-52,
          JSON.stringify({map:map.marina?'marina':'reach',lane,width,height,x,y}));
      }
    }
  }
});

test('a held stick travels the same distance at 10 and 60 Hz and still respects narrow banks',()=>{
  function walk(frames,step,openWater=()=>true){
    const rig=cameraRig({...festival,openWater,height:()=>.00038});
    rig.resize(390,589);rig.toggle(true,0,true);
    rig.follow([0,0,0,0],1);
    for(let i=0;i<frames;i++)rig.move(1,0,step);
    rig.update(0,step);
    return rig.walk.x;
  }
  assert.ok(Math.abs(walk(10,.1)-walk(60,1/60))<1e-7);
  assert.ok(Math.abs(walk(10,.1)-.058)<1e-7);
  assert.ok(walk(10,.1,x=>x<.002||x>.005)<.002,'bank skipped between long frames');
  assert.equal(walk(1,30),walk(1,.2),'background time does not turn into a long flight');
});
