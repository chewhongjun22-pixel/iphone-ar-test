import test from 'node:test';
import assert from 'node:assert/strict';
import {sites,paths,at,distance,overlooks} from '../web/baylight/reach.js';
import {encode,decode} from '../web/baylight/gestures.js';
import {cameraRig} from '../web/baylight/camera.js';

test('routes stay on the shared table and arrive at the same three beacons',()=>{
  for(let i=0;i<3;i++){
    assert.deepEqual(at(i,0),paths[i][0]);
    assert.ok(distance(at(i,1),sites[i])<1e-8);
    for(let j=0;j<=100;j++)assert.ok(Math.hypot(...at(i,j/100))<=1);
  }
});
test('a long finger stroke keeps its endpoints, bends and bounded wire size',()=>{
  const path=Array.from({length:130},(_,i)=>[Math.cos(i*.042),Math.sin(i*.042)]);
  const line=encode(path),points=decode(line);
  assert.equal(line.length,48);
  assert.ok(distance(points[0],path[0])<.002);
  assert.ok(distance(points.at(-1),path.at(-1))<.002);
  assert.ok(points.every(p=>Math.hypot(...p)<=1));
  assert.ok(JSON.stringify({type:'mark',heat:1,line}).length<1024);
  assert.deepEqual(encode([[0,0]]),[0,0]);
  assert.deepEqual(decode([]),[]);
});
test('projecting and touching land yields the same position after rotation and zoom',()=>{
  const height=(x,z)=>.065+.03*Math.sin(6*x)*Math.cos(z*4);
  const rig=cameraRig({height});
  for(const [width,h] of [[320,248],[844,390],[1220,800]]){
    rig.resize(width,h);
    rig.reset(0);
    for(const offset of [0,81,-43]){
      rig.look(offset,0);rig.zoom(1.035);rig.update(0,.016);
      for(const p of sites){
        const [x,y]=rig.project(...p);
        const touched=rig.hit(x,y);
        assert.ok(touched&&distance(p,touched)<.00019);
      }
    }
  }
});
test('a field visit, walk and return preserve the table camera and stay inside the world',()=>{
  const height=()=>.04;
  const rig=cameraRig({height});
  rig.resize(800,550);rig.look(160,100);rig.update(0,.016);
  const start=rig.project(...sites[0]);
  rig.toggle(true,1);rig.update(performance.now()+1900,.016);
  assert.deepEqual([rig.walk.x,rig.walk.z],overlooks(height)[1]);
  for(let i=0;i<900;i++)rig.move(0,1,.05);
  rig.update(performance.now()+2000,.04);
  assert.ok(rig.walk.z<-.9&&rig.walk.z>=-.97);
  rig.follow([-500,100,76,-15],1);rig.update(performance.now()+2100,.04);
  assert.ok(distance([rig.walk.x,rig.walk.z],[-.5,.1])<1e-9);
  rig.toggle(false,1);rig.update(performance.now()+4050,.04);
  assert.equal(rig.blend,0);assert.deepEqual(rig.project(...sites[0]),start);
});
