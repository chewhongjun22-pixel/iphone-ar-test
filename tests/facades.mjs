import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import test from 'node:test';

const asset=name=>new URL('../public/'+name,import.meta.url);
const aliases=new Map([
  ['three',asset('vendor/three.module.js').href],
  ['three/addons/utils/BufferGeometryUtils.js',asset('vendor/BufferGeometryUtils.js').href]
]);
const hooks=registerHooks({resolve(spec,ctx,next) {
  return aliases.has(spec)?{url:aliases.get(spec),shortCircuit:true}:next(spec,ctx);
}});
const { Group }=await import('three');
const { buildCity }=await import('../public/js/city.js');
const { officeMap,facadeSeed }=await import('../public/js/facades.js');
const { addDistrict }=await import('../public/js/district.js');
hooks.deregister();

test('office lighting is deterministic, clustered in suites and mipmapped',()=>{
  const tex=officeMap(), bytes=tex.image.data;
  assert.equal(tex.generateMipmaps,true);
  assert.deepEqual(bytes,officeMap().image.data);
  let lit=0,adjacent=0,warm=0,cool=0;
  for(let i=0;i<bytes.length;i+=4) {
    if(bytes[i]<=40) continue;
    lit++;
    if(bytes[i+4]>40) adjacent++;
    if(bytes[i+1]<80) warm++;
    if(bytes[i+1]>211) cool++;
  }
  const fraction=lit/(bytes.length/4);
  assert.ok(fraction>.24 && fraction<.55);
  assert.ok(adjacent/lit>fraction+.24);
  assert.ok(warm>lit*.18 && cool>lit*.10);
});

test('the city keeps two building draws, six profiles and the native bake materials',t=>{
  const ctx=new Proxy({},{get:(o,p)=>o[p]??(()=>ctx)});
  const saved=globalThis.document;
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  let city;
  try {
    city=buildCity(JSON.parse(readFileSync(asset('data/marina.json'),'utf8')));
  } finally {
    if(saved===undefined) delete globalThis.document;
    else globalThis.document=saved;
  }
  const buildings=city.group.getObjectByName('buildings');
  const {groups,attributes}=buildings.geometry;
  assert.equal(groups.length,2);
  const {skyline,seed,position}=attributes;
  assert.equal(skyline.count,position.count);
  assert.ok(skyline.array.every(Number.isFinite));
  const roofStart=groups[0].count*4/6;
  for(let i=roofStart;i<position.count;i++) {
    const edge=attributes.edge;
    assert.ok(edge.getX(i)>=-.001 && edge.getX(i)<=edge.getZ(i)+.001);
    assert.ok(edge.getY(i)>=-.001 && edge.getY(i)<=edge.getW(i)+.001);
  }
  const profiles=Array(6).fill(0);
  let sheltered=0;
  for(let i=0;i<groups[0].count*4/6;i+=4) {
    profiles[Math.round(seed.getX(i)*4096)%6]++;
    if(skyline.getX(i)>100) sheltered++;
  }
  assert.ok(profiles.every(n=>n>1000));
  assert.ok(sheltered>500);
  const [walls,roofs]=buildings.material;
  assert.ok(walls.vertexColors && roofs.vertexColors);
  assert.ok(!walls.isShaderMaterial && !roofs.isShaderMaterial);
  assert.notEqual(walls.customProgramCacheKey(),roofs.customProgramCacheKey());
  const day={uniforms:{}};
  walls.onBeforeCompile(day);
  city.setStyle('holo');
  const dusk=buildings.material[0];
  assert.equal(day.uniforms.uOffice.value,dusk.uniforms.uOffice.value);
  assert.equal(day.vertexShader,dusk.vertexShader);
  assert.notEqual(day.fragmentShader,dusk.fragmentShader);
  city.setStyle('day');
  assert.equal(buildings.material[0],walls);
  t.diagnostic(profiles.join(', ')+' wall sections by family, '+sheltered+' sheltered by high buildings');
});

test('roof machinery clears the simulated flight floor and avoids delivery pads',()=>{
  const data={meta:{bounds:[-100,-100,100,100]},water:[],roads:[]};
  function highest(name,offset) {
    const group=new Group();
    addDistrict(group,data,[{n:name,h:151,p:[offset,0,offset+40,0,offset+40,40,offset,40]}]);
    let top=0;
    for(const key of ['roofscape','crownLights']) {
      const geometry=group.getObjectByName(key).geometry;
      const position=geometry.attributes.position;
      for(let i=0;i<position.count;i++) top=Math.max(top,position.getY(i));
      assert.ok(geometry.index.array.every(index=>index<position.count));
    }
    return top;
  }
  for(let x=-30;x<30;x+=3) {
    const top=highest('Test tower',x);
    assert.ok(top>153 && top<157);
    assert.ok(highest('Millenia Tower',x)<=152);
  }
  for(const name of ['Marina Bay Tower','One Raffles Quay North Tower']) {
    const top=highest(name,0);
    assert.ok(top>155 && top<157,'crown sits in the upper five metres');
  }
});

test('named commercial, hospitality and residential profiles persist across map wings',()=>{
  const family=(name,x)=>Math.round(facadeSeed([x,-350],name)*4096)%6;
  const names=['Marina Bay Financial Centre Tower 1','Swissôtel The Stamford',
    'Marina Bay Residences','One Raffles Quay North Tower'];
  assert.equal(new Set(names.map(n=>family(n,0))).size,names.length);
  for(const n of names) assert.equal(family(n,13),family(n,96));
});
