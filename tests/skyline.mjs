import { strict as assert } from 'node:assert';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {tourStart,tourPose,chapterTime,chapters} from '../public/js/cinema.js';
import {scoreRenderer} from '../public/js/score.js';

const asset=path=>new URL('../public/'+path,import.meta.url);
const aliases=new Map([
  ['three',asset('vendor/three.module.js').href],
  ['three/addons/utils/BufferGeometryUtils.js',asset('vendor/BufferGeometryUtils.js').href]
]);
const hooks=registerHooks({resolve(name,context,next) {
  return aliases.has(name)?{shortCircuit:true,url:aliases.get(name)}:next(name,context);
}});
const {buildCity}=await import(asset('js/city.js'));
const {roofHeight,skylinePlan,glazingMap}=await import(asset('js/skyline.js'));
const {quaySection}=await import(asset('js/quay.js'));
const {daylight}=await import(asset('js/sunlight.js'));
const {PerspectiveCamera}=await import(asset('vendor/three.module.js'));
hooks.deregister();

const raw=readFileSync(asset('data/marina.json'),'utf8'), data=JSON.parse(raw);
const oldDocument=globalThis.document;
const ctx=new Proxy({measureText:t=>({width:24*t.length})},{get:(o,k)=>o[k]??(()=>ctx)});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
let city;
try {
  city=buildCity(data);
} finally {
  if(oldDocument===undefined)delete globalThis.document;
  else globalThis.document=oldDocument;
}
const get=name=>city.group.getObjectByName(name);
const plan=skylinePlan(data.buildings);
const towers=plan.filter(b=>b.site);
const sections=plan.map(quaySection).filter(Boolean);
const quay=['stone','glazing','lights','signs'].map(k=>get('Fullerton · '+k));

test('the west bank is identified by survey features without changing source data',()=>{
  assert.deepEqual(data,JSON.parse(raw));
  assert.deepEqual(new Set(sections),new Set(['monti','hotel','pier','post','tower','customs','mall']));
  assert.equal(sections.length,19);
  assert.equal(new Set(towers.filter(b=>!b.civic).map(b=>b.site)).size,22);
  assert.deepEqual(new Set(towers.filter(b=>b.civic).map(b=>b.site)),
    new Set(['stamford','ribbon','suntec','millenia','seafront','beach','civicStone','ritz']));
  assert.equal(towers.find(b=>b.n==='Capital Tower (1st)').site,'capital');
  assert.ok(towers.length>55 && towers.length<=256);
  assert.equal(towers.filter(b=>b.site==='republic'&&b.h===280).length,1);
  const again=skylinePlan([...data.buildings].reverse());
  assert.deepEqual(again,plan.slice().reverse());
  assert.equal(plan.find(b=>b.n==='Marina Bay Financial Centre Tower 1').h,186);
  assert.equal(plan.find(b=>b.n==='Marina Bay Financial Centre Tower 2').h,245);
  assert.equal(plan.find(b=>b.n==='Marina Bay Residences').h,222);
  assert.equal(plan.find(b=>b.site==='centre'&&b.p[0]===-587.5).h,240);
  assert.equal(plan.find(b=>b.p[0]===-1365.2&&b.p[1]===-859.3).h,155);
  assert.equal(city.field.at(-1367,875),155);
});

test('the collision field follows the inclined crowns and the rebuilt waterfront',()=>{
  const {field}=city;
  for(const [x,z,expected] of [[-661,91,30.9],[-668,5,12.1],[-612,-74.5,10.4],[-694,-224,35.7],
    [-711,-246,47.4],[-719,57,39.5],[-719,69,37],[-645,167,21],[-774,-9,179],
    [-1048,239,245],[-751,-119,95],[-744,-70,96]]){
    assert.ok(Math.abs(field.at(x,z)-expected)<.05,'clearance at '+[x,z]);
  }
  for(const [name,x,z] of [['sail',-709,316],['sail',-745,300],['ocean',-806,93],
    ['ocean',-863,102],['centre',-590,414]]){
    const b=towers.find(b=>b.site===name && (name==='centre'?b.h===186:b.h===245));
    const y=roofHeight(b,x,z);
    assert.ok(y<=b.h && Math.abs(field.at(x,z)-y)<3.5,'sloping roof at '+[x,z]);
  }
  assert.ok(field.at(-709,316)-field.at(-745,300)>14);
  assert.ok(field.at(-806,93)-field.at(-863,102)>31);
  assert.ok(field.around(-719,69,8).ceiling>20);
  assert.equal(field.at(-362,22),0);
  assert.equal(field.around(-767,-33,5).floor,70,'retail block supports the east wing');
  assert.equal(field.around(-846,-20,5).floor,152,'retail block supports the west wing');
  assert.ok(Math.abs(field.at(-637,-12)-4.4)<.01,'Clifford Pier landing');
  assert.ok(Math.abs(field.at(-646,142)-6.35)<.01,'Customs House restaurant wing');
});

test('skyline and hotel share links fly unobstructed over the bay with a continuous score',()=>{
  const start=tourStart('skyline'), rate=24000;
  assert.equal(tourStart('fullerton'),start+1);
  assert.equal(tourStart('unknown'),0);
  assert.equal(tourStart(''),0);
  const camera=new PerspectiveCamera(),drone={mesh:{}};
  const music=scoreRenderer(rate);
  for(const [offset,label] of ['Raffles Place','Fullerton Bay'].entries()){
    const index=start+offset,t=chapterTime(index);
    for(const [w,h] of [[393,710],[844,390],[1280,720]]){
      for(let i=0;i<=20;i++){
        const view=tourPose(camera,drone,w,h,t+chapters[index][1]*i/21,1/30);
        assert.equal(view.name,label);
        assert.equal(view.index,index);
        assert.equal(drone.mesh.visible,false);
        const {x,y,z}=camera.position;
        assert.ok(y>city.field.at(x,z)+10,'camera clears buildings');
        assert.ok(camera.fov>20 && camera.fov<65);
        assert.equal(camera.aspect,w/h);
      }
    }
    music.seek(t+1);
    const L=new Float32Array(rate/2),R=new Float32Array(rate/2);
    music.render(L,R);
    for(const samples of [L,R]){
      const rms=Math.sqrt(samples.reduce((sum,v)=>sum+v*v,0)/samples.length);
      assert.ok(rms>.02 && rms<.5,'audible stereo for '+label);
    }
  }
});

test('each tower has an independent, wrapped pair of reflected horizons',()=>{
  const texture=glazingMap(plan);
  const {data:texels,width,height}=texture.image;
  assert.ok(texels.byteLength<192*1024);
  assert.equal(width,514);
  const rows=parts=>new Set(parts.map(b=>b.frontage[3]));
  assert.equal(height,rows(towers).size);
  assert.equal(rows(towers.filter(b=>b.site==='suntec')).size,4);
  assert.equal(rows(towers.filter(b=>b.site==='uob')).size,1);
  assert.equal(rows(towers.filter(b=>b.site==='millenia')).size,2);
  for(const b of towers){
    const row=b.frontage[3];
    assert.ok(row>=0&&row<height);
    assert.ok(b.frontage.every(Number.isInteger));
    const line=texels.subarray(row*width*4,(row+1)*width*4);
    assert.deepEqual(line.slice(4,8),line.slice(-4),'the angular seam repeats');
    assert.ok(line.subarray(4).some(v=>v>0));
  }
  const {data:empty}=glazingMap([]).image;
  assert.equal(empty.length,width*4);
  assert.deepEqual(data,JSON.parse(raw),'reflection profiles never leak into shared survey objects');
});

test('the quay has four finite batches with no repeated or collapsed triangles',()=>{
  const seen=new Set();
  for(const mesh of quay){
    const {attributes,index}=mesh.geometry;
    for(const buffer of Object.values(attributes))assert.ok(buffer.array.every(Number.isFinite));
    const xyz=attributes.position.array;
    for(let i=0;i<index.count;i+=3){
      const triangle=[];
      for(let k=i;k<i+3;k++){
        const j=index.getX(k)*3;
        assert.ok(j+2<xyz.length);
        triangle.push([xyz[j],xyz[j+1],xyz[j+2]].map(m=>Math.round(m*1000)).join(','));
      }
      const key=triangle.sort().join('|');
      assert.equal(new Set(triangle).size,3,'collapsed triangle at '+key);
      assert.ok(!seen.has(key),'duplicate triangle at '+key);
      seen.add(key);
    }
  }
  assert.ok(seen.size>12000 && seen.size<36500,'quay triangle budget '+seen.size);
  assert.equal(get('roads').material.depthWrite,false);
  for(const mesh of quay.slice(0,3)){
    const {reveal,position}=mesh.geometry.attributes;
    assert.equal(reveal.count,position.count);
    assert.ok(reveal.array.some(n=>n<8)&&reveal.array.some(n=>n>48));
  }
  for(const fixtures of [quay[2],get('crownLights'),get('quayLights')]){
    const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <opaque_fragment>'};
    fixtures.material.onBeforeCompile(shader);
    const {reveal,position}=fixtures.geometry.attributes;
    assert.equal(reveal.count,position.count);
    assert.equal(shader.uniforms.uQuayPx,city.layers.water.userData.harbour.uPx);
    assert.match(shader.fragmentShader,/vReveal\*gl_FragCoord.w/);
  }
});

test('local shade and daylight persist across appearance changes and leave coast masks intact',()=>{
  const shoreline=city.layers.water.userData.harbour.uShore.value;
  const before=shoreline.image.data.slice();
  const light=daylight(city,{group:{getObjectByName:()=>null}});
  light(false);
  const programs=quay.slice(0,2).map(({material})=>{
    const program={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <opaque_fragment>'};
    material.onBeforeCompile(program);
    return program;
  });
  const [a,b]=programs.map(p=>p.uniforms);
  assert.equal(a.uBayFill.value,b.uBayFill.value);
  assert.equal(a.uBayFill.value.image.data.byteLength,1024*1024);
  assert.equal(a.uQuayGrain.value,b.uQuayGrain.value);
  assert.equal(a.uSunHeight,city.sunHeight);
  assert.equal(b.uSunHeight,city.sunHeight);
  const version=shoreline.version;
  let penumbra=0,shadow=0;
  for(let i=0;i<before.length;i+=4){
    const now=shoreline.image.data;
    if(before[i]!==now[i]||before[i+3]!==now[i+3])assert.fail('changed wet or distance mask');
    if(now[i+3]&&now[i+1]>0) {
      shadow++;
      if(now[i+1]<255)penumbra++;
    }
  }
  assert.ok(shadow>900 && penumbra>200);
  for(const [style,value] of [['holo',1],['day',0]]) {
    light(!!value);city.setStyle(style);
    assert.equal(a.uEvening.value,value);
    assert.equal(b.uEvening.value,value);
    assert.equal(a.uShadeDusk.value,value);
    assert.equal(shoreline.version,version);
  }
});

test('Ocean Financial Centre has two solar banks over the sloping crown',()=>{
  const b=towers.find(b=>b.site==='ocean'&&b.h>220);
  const {position,color}=quay[0].geometry.attributes;
  const banks=new Set();
  for(let i=0;i<position.count;i++){
    const x=position.getX(i),z=position.getZ(i),y=position.getY(i);
    const u=(2*(x+832)-(z-100))/Math.sqrt(5),v=((x+832)+2*(z-100))/Math.sqrt(5);
    // The pale tubular supports can reach the same height as a cell.
    if(color.getX(i)>.06 || Math.abs(u)>28 || Math.abs(v)>14)continue;
    if(Math.abs(y-roofHeight(b,x,z)-1.24)>.001)continue;
    assert.ok(Math.abs(v)>2.9,'central service aisle stays clear');
    banks.add(Math.sign(v));
  }
  assert.equal(banks.size,2);
});
