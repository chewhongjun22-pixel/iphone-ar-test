import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const asset = s=>new URL('../public/'+s,import.meta.url);
const alias = new Map([['three','vendor/three.module.js'],
  ['three/addons/utils/BufferGeometryUtils.js','vendor/BufferGeometryUtils.js']]);
const hooks=registerHooks({resolve(key,ctx,next) {
  return alias.has(key)?{shortCircuit:true,url:asset(alias.get(key)).href}:next(key,ctx);
}});
const T=await import('three');
const { buildLandmarks }=await import('../public/js/landmarks.js');
const { deckPoint, museumShelter }=await import('../public/js/signature.js');
const { isGroveLayer,isExpoStep }=await import('../public/js/city.js');
hooks.deregister();
const input=JSON.parse(readFileSync(asset('data/marina.json'),'utf8'));
const discs=[];
const bay=buildLandmarks(input,{addDisc(...args){discs.push(args);}});
const layer=name=>bay.group.getObjectByName('Bay architecture • '+name);

test('The art pass preserves the Flyer, museum, grove and route anchors',()=>{
  assert.equal(discs.length,14);
  assert.deepEqual(discs[0],[403.5,598.2,30,167]);
  assert.deepEqual(discs[13],[-28.9,233.4,43,62]);
  const grove=discs.slice(1,13);
  assert.deepEqual(grove.map(row=>row[3]),[50,28,31,34,37,40,26,29,32,35,38,41]);
  for(const [, ,radius,height] of grove)assert.equal(radius,height*.36);
  assert.deepEqual(bay.anchors.flyer.toArray(),[403.5,90,-598.2]);
  assert.deepEqual(bay.anchors.merlion.toArray(),[-562,12,-316.2]);
  assert.equal(bay.anchors.skypark.y,209);
  for(let s=-205;s<133;s+=.25){
    const width=deckPoint(s,1).distanceTo(deckPoint(s,0));
    assert.ok(width>0 && width<43);
  }
});

test('Landmarks stay within the draw budget with finite, bakeable geometry',t=>{
  bay.setNight(true);
  bay.update(2.5,.016);
  bay.group.updateMatrixWorld(true);
  let triangles=0,meshes=0;
  bay.group.traverseVisible(o=>{
    if(!o.isMesh)return;
    const geo=o.geometry;
    for(const attr of Object.values(geo.attributes)) assert.ok(attr.array.every(Number.isFinite),o.name);
    if(geo.index)assert.ok(geo.index.array.every(i=>i<geo.attributes.position.count),o.name);
    if(o.isInstancedMesh)assert.ok(o.instanceMatrix.array.every(Number.isFinite),o.name);
    triangles+=(geo.index?.count??geo.attributes.position.count)/3*(o.isInstancedMesh?o.count:1);
    meshes++;
    assert.equal(!!o.material.isShaderMaterial,false,'native bake skips ShaderMaterial');
  });
  t.diagnostic(meshes+' mesh batches, '+triangles+' visible triangles with lights on');
  assert.ok(meshes<=24);
  assert.ok(triangles<=110000);
});

test('All 5,724 glass suites, pool and deck have offline mipmapped textures',()=>{
  assert.equal(layer('rooms').geometry.attributes.position.count,5724*4);
  for(const [key,size] of [['rooms',512],['water',256],['wood',256]]) {
    const mesh=layer(key);
    assert.equal(mesh.geometry.attributes.uv.count,mesh.geometry.attributes.position.count);
    const tex=mesh.material.map;
    assert.equal(tex.image.width,size);
    assert.equal(tex.image.data.length,size*size*4);
    assert.equal(tex.generateMipmaps,true);
    assert.ok(new Set(tex.image.data).size>48,'surface has tonal variation');
  }
  // Test hook wiring against the actual vendored Three.js chunks, without
  // pretending this performs GPU shader compilation.
  for(const key of ['rooms','glass']) {
    const shader={fragmentShader:T.ShaderLib.standard.fragmentShader,uniforms:{}};
    layer(key).material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader,/vec3 bayReflection=/);
    assert.equal(shader.fragmentShader.includes('texture2D(map,vMapUv)'),key==='rooms');
    bay.setNight(true);
    assert.equal(shader.uniforms.uBayDusk.value,1);
    bay.setNight(false);
    assert.equal(shader.uniforms.uBayDusk.value,0);
  }
  const ripple={vertexShader:T.ShaderLib.basic.vertexShader,fragmentShader:T.ShaderLib.basic.fragmentShader,uniforms:{}};
  layer('water').material.onBeforeCompile(ripple);
  bay.setNight(true);
  bay.update(3.25,.016);
  assert.equal(ripple.uniforms.uDusk.value,1);
  assert.equal(ripple.uniforms.uTime.value,3.25);
  assert.match(ripple.fragmentShader,/vec3 caustics=/);
  assert.equal(layer('shade').material.depthWrite,false);
  assert.ok(layer('shade').material.opacity<.34,'transparent deck shadows are omitted by the native bake');
  bay.setNight(false);
});

test('The Flyer rotates, all 28 cabins stay upright and a day switch turns the beams off',()=>{
  const cabins=bay.group.getObjectByName('Flyer · panoramic capsules');
  const wheel=bay.group.getObjectByName('Flyer · rotating truss');
  const lights=bay.group.getObjectByName('SkyPark · roof lights');
  assert.equal(cabins.count,28);
  assert.equal(lights.count,6);
  assert.equal(lights.geometry.index.count,6,'one camera-facing strip per beam');
  const shader={fragmentShader:T.ShaderLib.basic.fragmentShader,vertexShader:T.ShaderLib.basic.vertexShader};
  lights.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader,/vBeam=uv/);
  assert.match(shader.fragmentShader,/diffuseColor\.a\*=profile\*fade/);
  bay.setNight(true);
  assert.ok(lights.visible);
  for(const time of [0,15,175,900]) {
    bay.update(time,.016);
    for(let i=0;i<28;i++) {
      const m=new T.Matrix4();
      cabins.getMatrixAt(i,m);
      const pos=new T.Vector3().setFromMatrixPosition(m);
      const up=new T.Vector3(0,1,0).transformDirection(m);
      assert.ok(Math.abs(pos.length()-76.7)<.0001);
      assert.ok(Math.abs(pos.y-76.7*Math.sin(i*Math.PI/14+wheel.rotation.z))<.0001);
      assert.deepEqual(up.toArray(),[0,1,0]);
    }
  }
  bay.setNight(false);
  assert.equal(lights.visible,false);
});

test('The grove replaces only the mapped tree stacks, and all three Shoppes vaults have glazed bands',()=>{
  assert.equal(input.buildings.filter(isExpoStep).length,44);
  const canopies=input.buildings.filter(b=>museumShelter(b,input.landmarks.artScience));
  assert.deepEqual(canopies.map(b=>b.h).sort(),[3,3,6]);
  const levels=input.buildings.filter(isGroveLayer);
  assert.equal(levels.length,40);
  assert.ok(levels.every(b=>!b.n && b.p.length>=16));
  const locate=(name,predicate)=>{
    const a=layer(name).geometry.attributes.position;
    let count=0;
    for(let i=0;i<a.count;i++)if(predicate(a.getX(i),a.getY(i),a.getZ(i)))count++;
    return count;
  };
  for(const [cx,cz] of [[471,267],[519,185],[493,228]]) {
    assert.ok(locate('blossom',(x,y,z)=>y>28 && Math.hypot(x-cx,z-cz)<12)>30);
  }
  for(const [cx,cz] of [[-120,233],[5,31],[68,-110]]) {
    const onRoof=(x,y,z)=>y>30 && y<42 && Math.hypot(x-cx,z-cz)<34;
    assert.ok(locate('glass',onRoof)>50);
    assert.ok(locate('warm',onRoof)>8);
  }
});

test('The Merlion is a single stone mesh and the stream meets its animated splash',()=>{
  const stone=bay.group.getObjectByName('Merlion · carved limestone and mosaic');
  const jet=bay.group.getObjectByName('Merlion · fountain arc');
  const foam=bay.group.getObjectByName('Merlion · pool of foam');
  const spray=bay.group.getObjectByName('Merlion · spray');
  assert.ok(stone.material.vertexColors && stone.geometry.index.count>10500);
  assert.ok(jet.geometry.parameters.path.getPoint(1).distanceTo(foam.position)<.0001);
  assert.ok(foam.position.y>.35 && foam.position.y<.65);
  const shader=()=>({uniforms:{},vertexShader:T.ShaderLib.basic.vertexShader,
    fragmentShader:T.ShaderLib.basic.fragmentShader});
  const flow=shader(),rings=shader();
  jet.material.onBeforeCompile(flow);
  foam.material.onBeforeCompile(rings);
  assert.equal(flow.uniforms.uJetTime,rings.uniforms.uJetTime);
  bay.update(1,.016);
  const initial=spray.geometry.attributes.position.array.slice();
  bay.update(2,.016);
  assert.equal(rings.uniforms.uJetTime.value,2);
  assert.ok(spray.geometry.attributes.position.array.every(Number.isFinite));
  assert.notDeepEqual(initial,spray.geometry.attributes.position.array);
});

test('Both Esplanade shells have steel sunshades and a separate glass skin',()=>{
  const counts=(key,x,z)=>{
    const p=layer(key).geometry.attributes.position;
    let n=0;
    for(let i=0;i<p.count;i++) {
      if(Math.abs(p.getX(i)-x)<25 && Math.abs(p.getZ(i)-z)<25 && p.getY(i)>18)n++;
    }
    return n;
  };
  for(const [x,z] of [[-480,-594],[-441,-686]]){
    assert.ok(counts('solid',x,z)>500);
    assert.ok(counts('glass',x,z)>100);
  }
});
