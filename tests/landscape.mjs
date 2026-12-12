import {strict as assert} from 'node:assert';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const asset=path=>new URL('../public/'+path,import.meta.url);
const aliases=new Map([
  ['three',asset('vendor/three.module.js').href],
  ['three/addons/utils/BufferGeometryUtils.js',asset('vendor/BufferGeometryUtils.js').href],
]);
const hooks=registerHooks({resolve(name,context,next) {
  return aliases.has(name)?{shortCircuit:true,url:aliases.get(name)}:next(name,context);
}});
const {buildCity,HeightField,wallBases}=await import('../public/js/city.js');
const {buildLandmarks}=await import('../public/js/landmarks.js');
const {daylight,bakeSun}=await import('../public/js/sunlight.js');
const {crownAtlas}=await import('../public/js/canopy.js');
hooks.deregister();
const data=JSON.parse(readFileSync(asset('data/marina.json'),'utf8'));
const oldDocument=globalThis.document;
const ctx=new Proxy({},{get:(o,k)=>o[k]??(()=>ctx)});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
let city;
try {
  city=buildCity(data);
} finally {
  if(oldDocument===undefined)delete globalThis.document;
  else globalThis.document=oldDocument;
}
const get=name=>city.group.getObjectByName(name);

test('Overlapping wall segments keep the exposed parts and their original facade grid',()=>{
  const a={x:-765.3,y:213.2},b={x:-769.2,y:221.5},c={x:-784.9,y:229.5};
  const part=(base,top,ring=[a,b,c])=>({base,top,ring});
  const pieces=[part(46.8,175),part(18,175),part(160,190),part(203,220),part(18,175,[c,b,a])];
  assert.equal(wallBases(pieces),12);
  assert.deepEqual(pieces.map(p=>p.bases[0]),[175,18,175,203,18]);
  assert.deepEqual(pieces.map(p=>p.base),[46.8,18,160,203,18]);
});

test('Real Marina Bay facade triangles never share a same-facing edge over an overlapping height',()=>{
  const g=get('buildings').geometry, p=g.attributes.position;
  const spans=new Map();
  for(let i=0;i<g.groups[0].count;i+=6){
    const j=g.index.getX(i);
    const key=[p.getX(j),p.getZ(j),p.getX(j+1),p.getZ(j+1)].join(',');
    const lo=p.getY(j),hi=p.getY(j+2);
    assert.ok(hi>lo);
    const bands=spans.get(key)||[];
    for(const [a,b] of bands)assert.ok(hi<=a||lo>=b,'duplicate glass at '+key);
    bands.push([lo,hi]);spans.set(key,bands);
  }
  assert.ok(spans.size>10000);
});

function underwater(x,z){
  return [...data.sea,...data.water].some(p=>{
    let inside=false;
    for(let i=0,j=p.length-2;i<p.length;j=i,i+=2){
      const ax=p[j],az=-p[j+1],bx=p[i],bz=-p[i+1];
      if((az>z)!==(bz>z)&&x<ax+(bx-ax)*(z-az)/(bz-az))inside=!inside;
    }
    return inside;
  });
}

test('the daylight field projects actual triangles, respects openings, and keeps the highest surface',()=>{
  const vertices=new Float32Array([
    -280,65,-140, 0,65,-140, -280,65,140,
    -380,130,-202, -100,130,-202, -380,130,78,
  ]);
  const mesh={geometry:{attributes:{position:{array:vertices,count:6}}}};
  const raster=bakeSun([mesh],512).image;
  const at=(x,z)=>raster.data[Math.floor((z+1536)/6.5)*512+Math.floor((x+1536)/6.5)]*320/255;
  assert.ok(Math.abs(at(-100,-30)-130)<1);
  assert.equal(at(72,174),0,'empty half of the projected bounding box');
  assert.equal(at(-222,-30),0,'shadow is offset along the sun');
  mesh.geometry.index={array:Uint16Array.of(3,4,5,0,1,2)};
  assert.deepEqual(bakeSun([mesh],512).image.data,raster.data,'independent of submission order');
});

test('the shared solar atlas is lazy, reused on relight and covers the folded waterfront pavilion',()=>{
  const glass=get('Pavilion · glass'),quay=get('Pavilion · boardwalk');
  assert.ok(glass&&quay);
  let triangles=0;
  for(const mesh of [glass,quay]){
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    triangles+=mesh.geometry.index.count/3;
  }
  assert.ok(triangles>1500&&triangles<5000);
  assert.equal(city.field.at(-104,-127),14,'the surveyed obstacle stays in the flight grid');
  const update=daylight(city,buildLandmarks(data,city.field));
  update(true);
  assert.equal(city.sunHeight.value,null);
  update(false);
  const solar=city.sunHeight.value;
  const {data:heights,width,height}=solar.image;
  assert.ok(heights.byteLength<=2.25*1024*1024);
  assert.ok(heights.filter(v=>v>12).length>100000);
  const sample=(x,z)=>heights[Math.floor((x+1536)/3328*width)+Math.floor((z+1536)/3328*height)*width];
  assert.ok(sample(-79,-110)>10,'projected roof over the bay');
  update(true);update(false);
  assert.equal(city.sunHeight.value,solar);
});

test('foliage uses one instanced draw, dry locations and a repeatable cutout texture',()=>{
  const layer=get('Bay canopy'),geo=layer.geometry,stand=geo.attributes.stand;
  assert.ok(geo.isInstancedBufferGeometry);
  assert.equal(geo.index.count,6);
  assert.equal(stand.count,geo.instanceCount);
  assert.ok(stand.count>2000&&stand.count<24000,'crown count '+stand.count);
  for(let i=0;i<stand.count;i++){
    const x=stand.getX(i),z=stand.getZ(i);
    assert.equal(city.field.at(x,z),0,'tree on a building');
    assert.ok(!underwater(x,z),'tree in the water');
    assert.ok(stand.getW(i)>2&&stand.getY(i)<10);
  }
  const pixels=layer.material.uniforms.crowns.value.image.data;
  assert.equal(pixels.byteLength,256*1024);
  assert.deepEqual(pixels,crownAtlas().image.data);
  const coverage=pixels.filter((v,i)=>i%4===3&&v===255).length/(pixels.length/4);
  assert.ok(coverage>.37&&coverage<.76,'cutout coverage '+coverage);
  city.setStyle('holo');assert.equal(layer.material.uniforms.uDusk.value,1);
  city.setStyle('day');assert.equal(layer.material.uniforms.uDusk.value,0);
});

test('native meshes and day/dusk surface shaders share the same city light field',()=>{
  city.setStyle('day');
  const objects=[get('ground'),get('parks'),get('roads')];
  const program=objects.map((mesh,i)=>{
    const mat=i===0?mesh.material[2]:mesh.material;
    assert.ok(mat.isMeshStandardMaterial);
    const source={uniforms:{}};
    mat.onBeforeCompile(source);
    assert.equal(source.uniforms.uDay.value,1);
    return source;
  });
  city.setStyle('holo');
  const shared=program[0].uniforms.uDistrict.value;
  objects.forEach((mesh,i)=>{
    const mat=i===0?mesh.material[2]:mesh.material;
    assert.equal(mat.uniforms.uDay.value,0);
    assert.equal(mat.uniforms.uDistrict.value,shared);
    assert.equal(mat.fragmentShader,program[i].fragmentShader);
    assert.equal(mat.vertexShader,program[i].vertexShader);
    assert.equal(mat.uniforms.uAggregate.value,program[0].uniforms.uAggregate.value);
  });
  assert.equal(shared.generateMipmaps,true);
  assert.ok(shared.image.data.length<4*1024*1024);
  const counts=[0,0,0,0];
  shared.image.data.forEach((pixel,i)=>{if(pixel>32)counts[i%4]++});
  assert.ok(counts.every(n=>n>15000),'missing skyline shadows, lamplight, tree contact or vegetation');
  assert.ok(get('roads').renderOrder>get('parks').renderOrder);
  assert.ok(get('roads').renderOrder<get('buildings').renderOrder);
});

test('varied trees stay on dry ground and below minimum flight height in a single batch',()=>{
  const tree=get('Gardens and street trees');
  const {treeCount,quayside,palms,street}=tree.userData;
  assert.ok(treeCount>=1900&&quayside>=250&&palms>100&&street>=450);
  assert.ok(tree.geometry.index.count/3<125000);
  assert.ok(tree.material.isMeshStandardMaterial && tree.material.vertexColors);
  const {position,foliage,color,normal}=tree.geometry.attributes;
  for(const attr of [foliage,color,normal]){
    assert.equal(attr.count,position.count);
    assert.ok(attr.array.every(Number.isFinite));
  }
  let bases=0;
  for(let i=0;i<position.count;i++){
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    assert.ok(y>=0&&y<10);
    if(y>.03)continue;
    assert.equal(city.field.at(x,z),0,'trunk intersects a building');
    assert.ok(!underwater(x,z),'trunk intersects the reservoir');
    bases++;
  }
  assert.equal(bases,3*treeCount);
});

test('adaptive tree silhouettes reuse the same vertices and stay below 35,000 triangles',()=>{
  const tree=get('Gardens and street trees');
  const geo=tree.geometry,detail=geo.index,positions=geo.attributes.position;
  city.setEconomy(true);
  const compact=geo.index;
  assert.equal(compact.count/3,tree.userData.treeCount*15);
  assert.ok(compact.count/3<35000);
  assert.ok(compact.array.every(k=>k>=0&&k<positions.count));
  assert.equal(geo.attributes.position,positions);
  city.setEconomy(false);
  assert.equal(geo.index,detail);
  city.setEconomy(true);
  assert.equal(geo.index,compact);
  city.setEconomy(false);
});

test('flower beds follow the trellises and leave the west canal open',()=>{
  const field=new HeightField(data.meta.bounds);
  const plan=buildLandmarks(data,field).group.userData.grovePlan;
  const batch=city.addGrove(plan);
  assert.equal(batch,city.addGrove(plan));
  assert.equal(batch.userData.trunks,plan.mappedTrees.length+plan.trees.length);
  assert.ok(batch.userData.beds>batch.userData.trunks);
  const {geometry}=batch;
  assert.ok(geometry.index.count/3<20000);
  const {position}=geometry.attributes;
  for(let i=0;i<position.count;i++){
    assert.ok(!underwater(position.getX(i),position.getZ(i)),'planting in canal');
    assert.ok(position.getY(i)<7);
  }
  city.setEconomy(true);
  assert.ok(geometry.drawRange.count/3<15000);
  city.setEconomy(false);
  assert.equal(geometry.drawRange.count,Infinity);
});

test('street layout retains arc lengths and a single fleet follows the ribbons',()=>{
  const mesh=get('roads'), fleet=get('City traffic'), lights=get('Avenue lights');
  const {position,road,layoutInfo}=mesh.geometry.attributes;
  assert.equal(road.count,position.count);
  assert.equal(layoutInfo.count,position.count);
  let junctions=0;
  for(const {base,end,length,width} of mesh.geometry.userData.runs){
    assert.ok(length>0&&width>0);
    for(let i=base;i<end;i+=2){
      assert.equal(road.getY(i),1);
      assert.equal(road.getY(i+1),-1);
      assert.equal(road.getX(i),road.getX(i+1));
      assert.ok(Math.abs(layoutInfo.getY(i)-length)<.0001);
      assert.equal(layoutInfo.getX(i),width);
      if(i>base)assert.ok(road.getX(i)>=road.getX(i-2));
    }
    if(layoutInfo.getZ(base)>0||layoutInfo.getW(base)>0)junctions++;
  }
  assert.ok(junctions>100);
  for(const item of [fleet,lights]){
    assert.ok(item.isInstancedMesh&&item.count>400);
    assert.ok(item.material.isShaderMaterial);
    assert.ok(item.instanceMatrix.array.every(Number.isFinite));
  }
  const initial=fleet.instanceMatrix.array.slice();
  const lampPositions=lights.instanceMatrix.array.slice();
  for(const t of [1,3.7,609,-13]){
    city.update(t,510);
    assert.notDeepEqual(fleet.instanceMatrix.array,initial);
    assert.ok(fleet.instanceMatrix.array.every(Number.isFinite));
    assert.deepEqual(lights.instanceMatrix.array,lampPositions);
  }
  city.update(0,510);
  assert.deepEqual(fleet.instanceMatrix.array,initial);
});
