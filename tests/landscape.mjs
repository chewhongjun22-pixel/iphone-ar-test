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
const {streetNetwork,onPadang,contains}=await import('../public/js/civic.js');
const {drives,walks,trees,shores,basins}=await import('../public/js/civic-plan.js');
const {dry,northSkyline,cruisePier,vergeTrees}=await import('../public/js/approaches.js');
const {Vector3}=await import('three');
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

test('the shoreline index preserves survey edges, islands and open water',()=>{
  const coast=[[...shores[0],shores[0].at(-2),-12000,shores[0][0],-12000],...shores.slice(1)];
  function compare(x,z){
    const land=coast.some(p=>contains(x,z,p))&&!basins.some(p=>contains(x,z,p));
    assert.equal(dry(x,z),land,'coast at '+x+', '+z);
  }
  for(let z=-4096;z<=4608;z+=128)for(let x=-5041;x<8740;x+=188)compare(x,z);
  for(const p of [...coast,...basins])for(let i=0;i<p.length;i+=2)compare(p[i],p[i+1]);
});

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
    assert.equal(onPadang(x,z),false,'tree on the cricket field');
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
  assert.equal(batch.userData.trunks,12);
  assert.equal(batch.userData.trunks,plan.mappedTrees.length);
  assert.equal(field.at(490,197),0,'the obsolete central Supertree should not block the path');
  for(const {x,z,h} of plan.mappedTrees)assert.equal(field.at(x,z),h);
  assert.equal(city.field.at(727,18),58,'Cloud Forest flight clearance');
  assert.ok(city.field.at(571,-55)>=38,'Flower Dome flight clearance');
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

test('Bayfront and Sheares have separate graded decks, supported by the flight field',()=>{
  const geometry=get('roads').geometry;
  const {position,road}=geometry.attributes;
  const peaks={bayfront:0,sheares:0};
  for(const {base,end,crossing} of geometry.userData.runs){
    if(!crossing)continue;
    for(let i=base;i<end;i+=2){
      const y=position.getY(i);
      assert.equal(y,position.getY(i+1));
      peaks[crossing]=Math.max(peaks[crossing],y);
      if(i===base)continue;
      const length=road.getX(i)-road.getX(i-2);
      const previous=position.getY(i-2);
      assert.ok(length<=28.01&&Math.abs(previous-y)<=.16*length);
      if(Math.min(previous,y)<2)continue;
      const mid=axis=>(position[axis](i)+position[axis](i+1)+position[axis](i-2)+position[axis](i-1))/4;
      assert.ok(city.field.at(mid('getX'),mid('getZ'))>=(previous+y)/2,'deck missing from flight grid at '+i);
    }
  }
  assert.ok(Math.abs(peaks.bayfront-9)<.01&&Math.abs(peaks.sheares-18.6)<.01);
  for(const [x,z,top] of [[151,-340,9.79],[218,-345,18.65],[-603,-440,10.4]]){
    assert.ok(Math.abs(city.field.at(x,z)-top)<.1);
  }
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

test('Civic District survey adds small streets and paths without changing the race map',()=>{
  const original=JSON.stringify(data.roads);
  const roads=streetNetwork(data);
  assert.ok(drives.length>350&&walks.length>400&&trees.length>300);
  assert.equal(roads.length,drives.length+data.roads.length);
  assert.deepEqual(roads.slice(drives.length),data.roads);
  assert.equal(JSON.stringify(data.roads),original);
  for(const [i,{w,p}] of roads.slice(0,drives.length).entries()){
    assert.ok(w>=5&&w<=8&&p.length>=4&&p.length%2===0);
    assert.ok(p.every((n,k)=>n===(k%2?-1:1)*drives[i][k+1]));
    for(let j=2;j<p.length;j+=2)assert.ok(p[j]!==p[j-2]||p[j+1]!==p[j-1]);
  }
  assert.equal(streetNetwork({...data,meta:{}}),data.roads);
  assert.ok(onPadang(-722,-726)&&onPadang(-761,-672)&&!onPadang(-868,-733));
  assert.equal(city.field.at(-722,-726),0);
});

test('the shoreline continues outside the flight grid without closing the reservoir or river',()=>{
  // The banks should meet both sides of the playable tile at the same cut.
  for(const [x,z,land] of [[-1650,-350,true],[0,1450,true],[0,2140,false],
      [-730,1490,false],[-1050,1590,true],[1590,137,true],[1590,314,false],
      [630,-1391,false],[405,-1391,true],[826,-1391,true],[0,3200,false]]){
    assert.equal(dry(x,z),land,'east '+x+', south '+z);
  }
  const far=northSkyline({value:0},city.fog);
  assert.ok(far.geometry.index.count/3<27000);
  assert.ok(far.geometry.attributes.position.array.every(Number.isFinite));
  assert.equal(far.material.uniforms.uFogNear,city.fog.uFogNear);
  assert.ok(!far.parent,'background cannot affect drone collisions or the AR tabletop');
  const pier=cruisePier({value:0});
  const trees=vergeTrees(get('Bay canopy'));
  assert.ok(pier.geometry.index.count/3<1700,'cruise pier scene budget');
  assert.ok(pier.geometry.attributes.position.array.every(Number.isFinite));
  assert.equal(trees.material,get('Bay canopy').material);
  const stand=trees.geometry.attributes.stand;
  assert.ok(stand.count>500&&stand.count<4400);
  for(let i=0;i<stand.count;i++){
    const x=stand.getX(i),z=stand.getZ(i);
    assert.ok(Math.abs(x)>1558||Math.abs(z)>1382);
    assert.ok(dry(x,z),'outer tree in the water');
  }
  trees.geometry.dispose();
  pier.geometry.dispose();pier.material.dispose();
  far.geometry.dispose();far.material.dispose();
});

test('clock, spire, courts, fan and tower crowns form one finite civic mesh with flight clearance',()=>{
  const mesh=get('Civic District · roofs and bridges');
  assert.ok(mesh.isMesh&&!Array.isArray(mesh.material));
  const {attributes:{position,color,normal},index}=mesh.geometry;
  assert.ok(index.count/3<24000,'civic triangle budget '+index.count/3);
  for(const a of [position,color,normal]){
    assert.equal(a.count,position.count);
    assert.ok(a.array.every(Number.isFinite));
  }
  mesh.geometry.computeBoundingBox();
  const {min,max}=mesh.geometry.boundingBox;
  assert.ok(min.x>=-1560&&max.x<=1562&&min.z>=-1384&&max.z<=1384,'civic mesh leaves the map');
  assert.ok(min.y>-3&&max.y<=226,'civic roof height');
  const a=new Vector3(),b=new Vector3(),c=new Vector3();
  for(let j=0;j<index.count;j+=3){
    a.fromBufferAttribute(position,index.getX(j));
    b.fromBufferAttribute(position,index.getX(j+1));
    c.fromBufferAttribute(position,index.getX(j+2));
    assert.ok(Math.max(a.distanceTo(b),b.distanceTo(c),a.distanceTo(c))<315,'oversize civic face at '+a.toArray());
    assert.ok(b.sub(a).cross(c.sub(a)).lengthSq()>1e-12,'zero area face at '+a.toArray());
  }
  for(const [x,z,top] of [[-901,-466,54],[-822,-894,63.1],[-533,-984,67],[-903,-630,52],
      [-678,-1029,226],[89,-954,223],[-77,-466,4.87],[-410,-895,47.4]]){
    assert.ok(Math.abs(city.field.at(x,z)-top)<.1,[x,z,top,city.field.at(x,z)].join(', '));
  }
});
