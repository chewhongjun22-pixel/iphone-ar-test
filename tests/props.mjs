import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { Box3, Scene } from '../public/vendor/three.module.js';
import { Sprint } from '../public/js/sprint.js';

const vendor=new Map([
  ['three','three.module.js'],
  ['three/addons/utils/BufferGeometryUtils.js','BufferGeometryUtils.js']
]);
const hooks=registerHooks({resolve(name,ctx,next){
  if(!vendor.has(name))return next(name,ctx);
  return {shortCircuit:true,url:new URL('../public/vendor/'+vendor.get(name),import.meta.url).href};
}});
const {makeRing,makeBuoy,makeParcel}=await import('../public/js/props.js');
const {RaceCourse}=await import('../public/js/course.js');
hooks.deregister();

function checkGeometry(root,draws,triangles){
  let n=0,total=0;
  root.traverse(m=>{
    if(!m.isMesh)return;
    n++;
    const g=m.geometry,p=g.attributes.position;
    assert.ok(!Array.isArray(m.material));
    assert.ok(g.index.array.every(i=>i<p.count));
    for(const attr of Object.values(g.attributes)){
      assert.equal(attr.count,p.count);
      assert.ok(attr.array.every(Number.isFinite));
    }
    total+=g.index.count/3*(m.isInstancedMesh?m.count:1);
  });
  assert.ok(n<=draws && total>0 && total<=triangles,root.name+' uses '+n+' draws and '+total+' triangles');
}

function bounds(obj,lo,hi){
  const b=new Box3().setFromObject(obj,true);
  for(const [actual,expected] of [[b.min.toArray(),lo],[b.max.toArray(),hi]]){
    expected.forEach((v,i)=>assert.ok(Math.abs(v-actual[i])<.005,actual[i]+' != '+v));
  }
}

test('case, beacon and mission ring retain their animation pivots, clearance and rendering budgets',()=>{
  const scene=new Scene(),pack=makeParcel(scene),buoy=makeBuoy(scene),ring=makeRing(scene);
  assert.deepEqual(scene.children,[pack,buoy,ring]);
  assert.deepEqual(scene.children.map(o=>o.visible),[true,false,false]);
  bounds(pack,[-1.90,-4.98,-1.59],[1.90,-.54,1.59]);
  bounds(buoy,[-5.2,-5.15,-5.2],[5.2,8.35,5.2]);
  checkGeometry(pack,2,3500);
  checkGeometry(buoy,2,3200);
  checkGeometry(ring,1,300);
  const p=ring.children[0].geometry.attributes.position;
  for(let i=0;i<p.count;i++){
    const radius=Math.hypot(p.getX(i),p.getY(i));
    assert.ok(radius>.889 && radius<1.121);
  }
});

test('the race cue changes colour at the finish and honours reduced motion without allocating new meshes',()=>{
  const {route}=new Sprint();
  for(const reduced of [true,false]){
    const course=new RaceCourse(new Scene(),reduced);
    const face=course.active.root.getObjectByName('Gate light');
    const lights=face.material.uniforms;
    const preview=course.next.root.getObjectByName('Gate light').material.uniforms;
    course.update({route,stage:0},0);
    const active=lights.tint.value.getHex();
    assert.notEqual(active,preview.tint.value.getHex());
    course.update({route,stage:route.length-1},9);
    assert.equal(course.next.root.visible,false);
    assert.equal(course.active.root.getObjectByName('Gate light'),face);
    assert.notEqual(lights.tint.value.getHex(),active);
    assert.equal(lights.turn.value===0,reduced);
    assert.equal(course.burst.visible,!reduced);
    checkGeometry(course.active.root,5,4000);
    checkGeometry(course.next.root,3,3600);
    course.reset();
    assert.ok(!course.active.root.visible && !course.next.root.visible && !course.burst.visible);
  }
});
