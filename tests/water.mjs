// Run with node --test tests/water.mjs. These checks use real map data,
// camera transforms and WebGL render targets, with an in-memory renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import * as T from '../public/vendor/three.module.js';

const aliases=new Map([['three','three.module.js'],['three/addons/utils/BufferGeometryUtils.js','BufferGeometryUtils.js']]);
const hooks=registerHooks({resolve(name,context,next) {
  return aliases.has(name)?{shortCircuit:true,url:new URL('../public/vendor/'+aliases.get(name),import.meta.url).href}
    :next(name,context);
}});
const {buildCity}=await import('../public/js/city.js');
const {createWaterfront}=await import('../public/js/waterfront.js');
const {skyOnlyHeight}=await import('../public/js/water.js');
const {flightNear}=await import('../public/js/world.js');
hooks.deregister();
const data=JSON.parse(readFileSync(new URL('../public/data/marina.json',import.meta.url),'utf8'));
const context=new Proxy({}, {get:(obj,key)=>obj[key]??(()=>context)});
globalThis.document={createElement:()=>({getContext:()=>context})};
const city=buildCity(data);
delete globalThis.document;
const {water,sea}=city.layers;
const {uBounds,uShore,uRipples}=water.userData.harbour;
const scene=new T.Scene();
scene.add(city.group);

test('the water mask follows the mapped bay and river, with dry towers and wet quays',()=>{
  const {data,width,height}=uShore.value.image;
  const b=uBounds.value;
  function sample(x,z) {
    const j=Math.floor((z-b.y)/(b.w-b.y)*height),i=Math.floor((x-b.x)/(b.z-b.x)*width);
    return data.slice(4*(i+width*j),4*(i+width*j+1));
  }
  const bay=sample(-305,104), river=sample(-1080,-350),tower=sample(-838,97);
  assert.deepEqual([...bay],[0,0,0,255]);
  assert.equal(river[3],255);
  assert.ok(sample(-75.6,-92.9)[0]>235);
  assert.equal(tower[3],0);
  const field=uRipples.value;
  assert.equal(field.wrapS,T.RepeatWrapping);
  assert.equal(field.minFilter,T.LinearMipmapLinearFilter);
  assert.ok(field.generateMipmaps);
  for(let channel=0;channel<4;channel++){
    const samples=field.image.data.filter((_,i)=>i%4===channel);
    const mean=samples.reduce((s,v)=>s+v,0)/samples.length;
    assert.ok(Math.abs(mean-127.5)<5,'unbalanced wave spectrum');
    assert.ok(Math.max(...samples)-Math.min(...samples)>200,'flat wave channel');
  }
});

test('Water filters travel and turns per frame, with no lag across a camera cut',()=>{
  city.setStyle('holo');
  const camera=new T.PerspectiveCamera(), sweep=water.material.uniforms.uSweep.value;
  camera.position.set(0,105,0);
  const sample=()=>city.update(4,300,null,camera);
  sample();
  assert.deepEqual(sweep.toArray(),[0,0]);
  camera.position.x+=1.2;
  camera.rotateY(.019);
  sample();
  assert.equal(sweep.x,1.2);
  assert.ok(Math.abs(sweep.y-.019)<1e-6);
  sample();
  assert.ok(sweep.x>0 && sweep.x<1.2);
  for(let i=0;i<30;i++)sample();
  assert.ok(sweep.length()<.001);
  camera.position.z+=110;
  sample();
  assert.deepEqual(sweep.toArray(),[0,0]);
  camera.rotateX(1.2);
  sample();
  assert.deepEqual(sweep.toArray(),[0,0]);
});

test('the low preset projects each hotel tower, reuses the strip for turns, and refreshes after moving',()=>{
  city.setStyle('holo');
  const {uStrip,uStripEye}=water.material.uniforms;
  const camera=new T.PerspectiveCamera();
  camera.position.set(-706,122,-280);
  camera.updateMatrixWorld();
  water.onBeforeRender(null,scene,camera);
  assert.deepEqual(uStripEye.value,camera.position);
  const map=uStrip.value;
  const {data:pixels,width,height}=map.image;
  assert.equal(map.format,T.RGFormat);
  assert.equal(map.minFilter,T.LinearMipmapLinearFilter);
  assert.equal(map.generateMipmaps,true);
  assert.equal(map.wrapS,T.RepeatWrapping);
  assert.equal(pixels.byteLength,192*1024);
  const towers=data.buildings.filter(b=>b.n?.startsWith('Marina Bay Sands Tower'));
  assert.equal(towers.length,3);
  for(const {p,h} of towers){
    let x=0,z=0;
    for(let i=0;i<p.length;i+=2){x+=p[i];z-=p[i+1];}
    x=x*2/p.length-camera.position.x;
    z=z*2/p.length-camera.position.z;
    const col=Math.floor(Math.atan2(x,z)*width/(2*Math.PI));
    const row=Math.floor(Math.atan2(camera.position.y+h/2,Math.hypot(x,z))*height*2/Math.PI);
    assert.ok(pixels[2*(row*width+col)]>150,'missing projected hotel');
  }
  const version=map.version;
  camera.lookAt(150,40,126);
  camera.updateMatrixWorld();
  sea.onBeforeRender(null,scene,camera);
  assert.equal(map.version,version);
  camera.position.set(-230,55,-70);
  camera.updateMatrixWorld();
  water.onBeforeRender(null,scene,camera);
  assert.equal(uStrip.value,map);
  assert.equal(map.version,version+1);
  assert.deepEqual(uStripEye.value,camera.position);
});

test('dark and pale reflected buildings cover the sky equally, including a stationary change to dusk',()=>{
  const camera=new T.PerspectiveCamera();
  camera.position.set(-247,83,-94);
  camera.updateMatrixWorld();
  city.setStyle('holo');
  const {uStrip}=water.material.uniforms;
  city.setStyle('day');
  water.onBeforeRender(null,scene,camera);
  const texture=uStrip.value, version=texture.version, day=texture.image.data.slice();
  city.setStyle('holo');
  sea.onBeforeRender(null,scene,camera);
  const dusk=texture.image.data;
  assert.equal(uStrip.value,texture);
  assert.equal(texture.version,version+1);
  let changed=0,sky=0,occupied=0;
  for(let i=0;i<day.length;i+=2){
    assert.equal(day[i],dusk[i]);
    if(!day[i]){
      sky++;
      assert.equal(day[i+1]+dusk[i+1],0);
    }else{
      occupied++;
      assert.equal(day[i],255);
      if(day[i+1]!==dusk[i+1])changed++;
    }
  }
  assert.ok(sky>0 && occupied>1000 && changed>occupied*.8);
  water.onBeforeRender(null,scene,camera);
  assert.equal(texture.version,version+1,'second water surface reuses the new strip');
  city.setStyle('day');
  water.onBeforeRender(null,scene,camera);
  assert.deepEqual(texture.image.data,day);
});

test('six launches animate on shared water materials and switch their lights with the city',()=>{
  const traffic=createWaterfront(scene,city,data);
  const wakes=scene.getObjectByName('Launch wakes'),pier=scene.getObjectByName('Pier reflections');
  const lights=scene.getObjectByName('Navigation and promenade lights');
  const launch=scene.getObjectByName('Bay and river traffic').children.find(m=>m.geometry.attributes.beam);
  const {beam,position}=launch.geometry.attributes;
  assert.equal(beam.count,position.count);
  assert.ok(beam.array.every(v=>Number.isFinite(v)&&v>0));
  assert.ok(beam.array.some(v=>v<.1)&&beam.array.some(v=>v>4));
  const hullProgram={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <opaque_fragment>'};
  launch.material.onBeforeCompile(hullProgram);
  assert.equal(hullProgram.uniforms.uLaunchNight,wakes.material.uniforms.night);
  assert.equal(hullProgram.uniforms.uLaunchPx,city.layers.water.userData.harbour.uPx);
  assert.ok(pier.count>50);
  assert.equal(lights.geometry.attributes.position.count,pier.count+6*4);
  const lanterns=city.group.getObjectByName('Fullerton · lights').userData.shoreLights;
  const transform=new T.Matrix4(),point=new T.Vector3();
  assert.ok(lanterns.length>=20 && lanterns.length<=32);
  for(let i=0;i<lanterns.length;i++){
    const {x,z}=lanterns[i];
    pier.getMatrixAt(i,transform);
    point.setFromMatrixPosition(transform);
    assert.ok(Math.hypot(point.x-x,point.z-z)<.001,'light path must start at its modelled fixture');
  }
  assert.equal(pier.material.uniforms.uShore,uShore);
  assert.equal(wakes.material.uniforms.uRipples,uRipples);
  traffic.update(0);
  const old=wakes.geometry.attributes.position.getX(0);
  traffic.update(31);
  assert.notEqual(old,wakes.geometry.attributes.position.getX(0));
  for(const mesh of [lights,wakes])assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
  for(const night of [false,true]){
    traffic.setNight(night);
    city.setStyle(night?'holo':'day');
    assert.equal(pier.visible,night);
    assert.equal(lights.visible,night);
    assert.equal(water.material,sea.material);
    let shader=water.material;
    if(!night) {
      // This material also supplies standard colors to the native mesh bake.
      assert.ok(water.material.isMeshStandardMaterial);
      shader={uniforms:{}};
      water.material.onBeforeCompile(shader);
    }
    assert.equal(shader.uniforms.uNight.value,+night);
    assert.equal(shader.uniforms.uRipples,uRipples);
  }
  traffic.dispose();
  assert.equal(scene.getObjectByName('Launch wakes'),undefined);
});

test('one reflected view serves both surfaces, mirrors the roster offset, and restores state',t=>{
  city.setStyle('holo');
  const camera=new T.PerspectiveCamera(43,1.5,1,13500);
  camera.position.set(805,330,-640);camera.lookAt(-200,80,-110);
  camera.setViewOffset(1200,800,-132,0,1200,800);
  camera.updateMatrixWorld();scene.updateMatrixWorld();
  const uniforms=water.material.uniforms;
  const marker=new T.Group(),landmarks=new T.Group();
  landmarks.name='Landmarks';
  scene.add(marker,landmarks);
  let target=null,count=0;
  const renderer={
    domElement:{width:1200,height:800},autoClear:true,shadowMap:{autoUpdate:true},xr:{enabled:true},
    getRenderTarget:()=>target,setRenderTarget:value=>{target=value},
    render(s,eye) {
      count++;
      assert.equal(s,scene);
      assert.ok(!water.visible&&!sea.visible&&!marker.visible&&landmarks.visible);
      assert.ok(target.width<=576&&target.height<=576);
      assert.ok(Math.abs(eye.position.y-(.7-camera.position.y))<1e-8);
      const point=new T.Vector3(-270,.35,-170);
      const a=point.clone().project(camera),b=point.clone().project(eye);
      assert.ok(Math.abs(b.x+.91*a.x)<1e-6&&Math.abs(b.y-.85*a.y)<1e-6);
    }
  };
  const before=[water.onBeforeRender,sea.onBeforeRender];
  const mirror=city.installReflections(renderer,scene,camera);
  t.after(()=>scene.remove(marker,landmarks));
  const draw=()=>{
    mirror.capture();
    for(const m of [sea,water])m.onBeforeRender(renderer,scene,camera);
  };
  draw();
  assert.equal(count,1);
  assert.equal(uniforms.uGlass.value,1);
  assert.ok(uniforms.uMirror.value.isTexture);
  city.setStyle('day');
  draw();
  assert.equal(count,2);
  camera.position.y=skyOnlyHeight;
  draw();
  camera.position.y=1310;
  draw();
  assert.equal(count,2,'aerial frames do not render an invisible second city');
  assert.equal(uniforms.uGlass.value,0);
  camera.position.y=330;
  draw();
  assert.equal(count,3,'descending forces a new projection, even on a stopped clock');
  assert.equal(uniforms.uGlass.value,1);
    draw();
    assert.equal(count,3,'a stopped clock may reuse an unchanged view');
    camera.setViewOffset(390,744,0,18,390,744);
    draw();
    assert.equal(count,4,'a paused view still updates the mirror after the phone rotates');
  assert.ok(water.visible&&sea.visible&&marker.visible&&renderer.xr.enabled&&renderer.shadowMap.autoUpdate);
  assert.equal(target,null);
  camera.position.x+=100;
  city.update(1,600);
  renderer.render=()=>{throw new Error('interrupted pass');};
  assert.throws(draw,/interrupted pass/);
  assert.equal(target,null);
  assert.ok(water.visible&&sea.visible&&marker.visible&&renderer.xr.enabled&&renderer.shadowMap.autoUpdate);
  mirror.dispose();
  assert.equal(uniforms.uGlass.value,0);
  assert.equal(uniforms.uMirror.value,null);
  assert.deepEqual([water.onBeforeRender,sea.onBeforeRender],before);
});

test('high flight keeps the bay above the ground without clipping close flybys',()=>{
  for(const y of [0,18,169,290,338])assert.equal(flightNear(y),1);
  for(const y of [450,650,1310,2500]){
    // Resolution of a 24-bit perspective depth buffer at 2x eye altitude.
    const step=(2*y)**2*(1/flightNear(y)-1/13500)/(2**24-1);
    assert.ok(step<.1 && flightNear(y)<=24);
  }
});

test('the tabletop can hold its water phase while traffic and the flight clock advance',()=>{
  city.setStyle('holo');
  const u=water.material.uniforms;
  const camera=new T.PerspectiveCamera();
  camera.position.set(0,1800,0);
  const version=u.uStrip.value?.version;
  for(const t of [1,3,50]){
    city.update(t,300,null,camera,.4);
    assert.equal(u.uTime.value,t);
    assert.equal(u.uWaterTime.value,.4);
    water.onBeforeRender(null,scene,camera);
    assert.equal(u.uStrip.value?.version,version);
  }
});
