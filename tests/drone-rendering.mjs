import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {Scene,Vector3} from '../public/vendor/three.module.js';

const vendor=name=>new URL('../public/vendor/'+name,import.meta.url).href;
const imports=new Map([
  ['three',vendor('three.module.js')],
  ['three/addons/utils/BufferGeometryUtils.js',vendor('BufferGeometryUtils.js')]
]);
const hooks=registerHooks({resolve(name,context,next){
  return imports.has(name)?{shortCircuit:true,url:imports.get(name)}:next(name,context);
}});
const {Drone,makeDroneMesh}=await import('../public/js/drone.js');
const {rotorAssembly}=await import('../public/js/drone-shell.js');
const {buildDroneModel}=await import('../public/vendor/dl01-model.js');
hooks.deregister();

function surfaces(t){
  const previous=globalThis.document;
  const ctx=new Proxy({},{get:(o,k)=>o[k]??(()=>ctx)});
  globalThis.document={createElement:tag=>{
    assert.equal(tag,'canvas');
    return {getContext:()=>ctx};
  }};
  t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous});
}

test('the direct rotor bake matches the original DL-01 motor mounts and blade vertices',t=>{
  surfaces(t);
  const source=buildDroneModel(new Scene());
  const {mounts,rotor}=rotorAssembly();
  assert.deepEqual(mounts.map(v=>v.toArray()),source.rotorBases.map(v=>v.toArray()));
  const geometry=rotor.attributes.position;
  let offset=0;
  const point=new Vector3(),actual=new Vector3();
  for(const part of source.rotors[0].children){
    if(!part.material?.isMeshToonMaterial)continue;
    part.updateMatrix();
    const {attributes:{position},index}=part.geometry;
    for(let i=0;i<(index?.count??position.count);i++){
      point.fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(part.matrix);
      assert.ok(actual.fromBufferAttribute(geometry,offset++).distanceTo(point)<1e-6);
    }
  }
  assert.equal(offset,geometry.count);
});

test('the DL-01 retains the native bake contract and loads the close-up finishes on demand',t=>{
  surfaces(t);
  const fleet=makeDroneMesh(0x00cfff,false).userData;
  assert.equal(fleet.bodyMat.uniforms.uCarbon.value,null);
  assert.equal(fleet.beacons,undefined);
  const pilot=makeDroneMesh().userData;
  assert.equal(pilot.beacons.geometry.attributes.position.count,6*6);
  assert.equal(pilot.beacons.material.depthWrite,false);
  const badge=pilot.bodyMat.uniforms.uBadge.value;
  assert.equal(badge.name,'DL-01');
  const ink=badge.image.data.filter((v,i)=>i%4===3&&v>0).length;
  assert.ok(ink>16000&&ink<50000,'wordmark has a transparent background and filled glyphs');
  const texture=pilot.bodyMat.uniforms.uCarbon.value;
  assert.equal(texture.generateMipmaps,true);
  assert.equal(texture.image.width,128);
  assert.ok(new Set(texture.image.data).size>100,'weave has varying fibre normals and reflectance');
  const body=pilot.frame.children[0].geometry,cheap=fleet.frame.children[0].geometry;
  assert.ok(cheap.attributes.position.count<body.attributes.position.count/6);
  assert.ok(body.attributes.position.count/3<25000);
  assert.ok(cheap.attributes.position.count/3<2000,'the fleet stays light in a five-player race');
  for(const g of [body,cheap]){
    const {finish,color,glow}=g.attributes;
    let ceramic=0,strip=0;
    for(let i=0;i<finish.count;i++){
      if(finish.getX(i)===1&&color.getX(i)>.6)ceramic++;
      if(glow.getX(i)===1)strip++;
    }
    assert.ok(ceramic>100&&strip>100,'matching shoulder and pilot livery at both detail levels');
  }
  assert.deepEqual([...new Set(body.attributes.finish.array)].sort(),[0,1,2,3,4,5,6,7]);
  for(const g of [body,cheap,pilot.rotors[0].blades.geometry]){
    assert.equal(g.index,null);
    for(const attr of ['position','normal','uv','color','glow','finish']){
      const a=g.attributes[attr];
      assert.equal(a.count,g.attributes.position.count);
      assert.ok(a.array.every(Number.isFinite),attr);
    }
    const {glow}=g.attributes;
    assert.ok(glow.array.includes(1)&&glow.array.includes(0));
    for(let i=0;i<glow.count;i+=3){
      assert.equal(glow.array[i],glow.array[i+1]);
      assert.equal(glow.array[i],glow.array[i+2]);
    }
  }
  const {position,normal,finish}=body.attributes;
  for(let i=0;i<position.count;i++)if(finish.getX(i)===5){
    assert.ok(normal.getZ(i)<-.99,'gimbal faces forward');
    assert.ok(position.getZ(i)<-3.95);
  }
});

test('independent pilot liveries share geometry and leave no scene objects on disconnect',t=>{
  surfaces(t);
  const scene=new Scene();
  const a=new Drone(scene,{trail:false}),b=new Drone(scene,{trail:false});
  const peer=new Drone(scene,{trail:true});
  const A=a.mesh.userData,B=b.mesh.userData;
  assert.equal(A.frame.children[0].geometry,B.frame.children[0].geometry);
  assert.equal(A.bodyMat.uniforms.uCarbon.value,B.bodyMat.uniforms.uCarbon.value);
  a.setColor(0x47cdee);
  assert.notEqual(A.accent.getHex(),B.accent.getHex());
  for(const r of A.rotors){
    const {x,y,z}=r.blades.position;
    assert.equal(r.discMat.uniforms.uAccent.value,A.accent);
    assert.deepEqual([Math.abs(x),y,Math.abs(z)],[4.56,1.88,3.76]);
    r.blades.geometry.computeBoundingSphere();
    assert.ok(Math.abs(r.blades.geometry.boundingSphere.radius-r.discMat.uniforms.uRadius.value)<.03);
  }
  a.mix={throttle:.9,pitch:.6,yaw:.3,roll:.2};
  a.pos.copy(new Vector3(-245,125,80));
  let flashes=0;
  for(let i=0;i<120;i++){
    a.orient(1/60,i/60);
    flashes+=Number(A.strobe.visible);
  }
  assert.ok(flashes>0&&flashes<15,'belly light pulses briefly at negative city coordinates');
  assert.equal(A.rotors.filter(r=>r.blades.visible).length,0);
  assert.equal(new Set(A.rotors.map(r=>r.speed)).size,4);
  a.dispose();b.dispose();peer.dispose();
  assert.equal(scene.children.length,0);
});
