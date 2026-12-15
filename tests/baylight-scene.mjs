import test from 'node:test';
import assert from 'node:assert/strict';
import {sites,paths,at,distance,overlooks,wrap} from '../web/baylight/reach.js';
import {encode,decode} from '../web/baylight/gestures.js';
import {cameraRig} from '../web/baylight/camera.js';
import {festival,ribbons} from '../web/baylight/marina.js';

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

test('Marina has one route to the stage and leaves all three Kestrel paths unchanged',()=>{
  assert.equal(festival.sites.length,1);
  assert.equal(ribbons.length,1);
  for(let i=0;i<festival.sites.length;i++){
    assert.deepEqual(festival.at(i,0),ribbons[i][0]);
    assert.ok(distance(festival.at(i,1),festival.sites[i])<1e-8);
    for(let j=0;j<=200;j++){
      const [x,z]=festival.at(i,j/200);
      assert.ok(x>-.45&&x<.51&&z>-.21&&z<.26);
    }
  }
  for(let i=0;i<3;i++){
    assert.ok(distance(at(i,1),sites[i])<1e-8);
  }
});
test('a steady Marina run holds its speed and the ride looks along the bends',()=>{
  const rig=cameraRig({...festival,height:()=>.00038});
  const unit={id:1,card:0,lane:0,rank:0};
  rig.resize(390,744);rig.toggle(true,0,true);
  const steps=[];
  for(let i=0;i<=400;i++){
    const t=i/400;
    const [x,z]=festival.at(0,t-.0001),[u,v]=festival.at(0,t+.0001);
    const tangent=Math.atan2(u-x,z-v);
    rig.ride(unit,t,null,.01);rig.update(t*4000,.01);
    assert.ok(Math.abs(wrap(rig.mount.heading-tangent))<.27,'looking across the route at '+t);
    if(i)steps.push(distance(festival.at(0,(i-1)/400),festival.at(0,t)));
  }
  assert.ok(Math.max(...steps)/Math.min(...steps)<1.03);
});

test('entering a moving ride across the heading seam never spins the viewer',()=>{
  const unit={id:1,card:0,lane:0,rank:0};
  for(const angle of [0,1.17,2.7,-1.52])for(let start=0;start<32;start++){
    const rig=cameraRig({...festival,height:()=>.00038});
    rig.resize(390,744);
    rig.look((angle-festival.orbit.heading)*390/2.92,0);
    rig.update(0,0);
    const prev=rig.camera.quaternion.clone();
    rig.toggle(true,0);
    const now=performance.now();
    for(let i=0;i<48;i++){
      rig.ride(unit,start/40+i/240,null,1/60);
      rig.update(now+i*1000/60,1/60);
      assert.ok(prev.angleTo(rig.camera.quaternion)<.21,'camera cut at '+[angle,start,i]);
      prev.copy(rig.camera.quaternion);
    }
  }
});

test('Table, touch and the live preview use the same coordinates even after a slow first render',()=>{
  const height=()=>.00038;
  const rig=cameraRig({...festival,height,openWater:()=>false});
  for(const [w,h] of [[320,294],[390,610],[720,320],[1440,810]]){
    rig.resize(w,h);
    for(const [i,p] of festival.sites.entries()){
      rig.toggle(false,i,true);rig.update(0,1);
      const [x,y,on]=rig.project(...p);
      assert.ok(on&&x>=0&&x<w&&y>=0&&y<h);
      assert.ok(distance(rig.hit(x,y),p)<.0002);
      rig.toggle(true,i,true);rig.visit(i);rig.update(0,1);
      assert.equal(rig.blend,1);
      assert.equal(rig.transition,false);
      const [u,v,front]=rig.project(...p);
      assert.ok(front&&Math.abs(u-w*.5)<.01&&v>0&&v<h);
      rig.move(0,1,.5);rig.update(1,.5);
      assert.deepEqual([rig.walk.x,rig.walk.z],festival.viewpoints[i]);
    }
  }
});

test('Small screens frame the festival when playing and preserve the pilot’s pinch zoom',()=>{
  const lens=land=>cameraRig({...land,height:()=>.00038});
  const rig=lens(festival);
  rig.resize(320,275);rig.update(0,.1);
  const lobby=rig.camera.fov;
  rig.frameGame(true);rig.update(0,.1);
  assert.ok(rig.camera.fov<lobby*.7);
  for(const points of ribbons)for(const p of points){
    const [x,y,visible]=rig.project(...p);
    assert.ok(visible&&x>10&&x<310&&y>0&&y<220);
  }
  rig.zoom(.8);rig.update(0,.1);
  const chosen=rig.camera.fov;
  rig.frameGame(false);rig.update(0,.1);
  assert.equal(rig.camera.fov,chosen);
  rig.reset(1);rig.update(0,.1);
  assert.equal(rig.camera.fov,lobby);
  const island=lens({viewpoints:festival.viewpoints});
  island.resize(320,275);island.frameGame(true);island.update(0,.1);
  assert.equal(island.camera.fov,32);
});
