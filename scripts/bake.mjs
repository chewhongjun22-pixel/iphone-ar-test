// node scripts/bake.mjs (Node 22.15+). No WebGL context, browser or network required.
// Camera-space transforms stay in the app. The bake preserves exact map metres.
import { registerHooks } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import {raceGates,raceStart,raceColors,raceLanes,raceBots,raceProtocol} from '../public/js/race.js';
import {mapStops as stops} from '../public/js/cinema.js';
import {encodeField} from '../cloud/terrain.mjs';
import {fields,lawns,walks} from '../public/js/civic-plan.js';
import { makeTextures } from './materials.mjs';

const asset = path => new URL('../public/' + path, import.meta.url);
const destination = new URL('../ios/Skyport/', import.meta.url);
const aliases = new Map([
  ['three', asset('vendor/three.module.js').href],
  ['three/addons/utils/BufferGeometryUtils.js', asset('vendor/BufferGeometryUtils.js').href],
]);
registerHooks({
  resolve(name, context, next) {
    return aliases.has(name) ? { shortCircuit: true, url: aliases.get(name) } : next(name, context);
  },
});

// Ignore the browser-only canvases for the WebGL day textures, decals and HUD.
// The native material maps are built from scratch by materials.mjs.
const context2d = new Proxy({}, {
  get: (target, name) => target[name] ?? (() => context2d),
});
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    return { getContext: () => context2d };
  },
};

const T = await import('three');
const { buildCity } = await import(asset('js/city.js'));
const { buildLandmarks } = await import(asset('js/landmarks.js'));
const { makeDroneMesh } = await import(asset('js/drone.js'));
const data = JSON.parse(readFileSync(asset('data/marina.json'), 'utf8'));
const city = buildCity(data);
city.setStyle('day');
const landmarks = buildLandmarks(data, city.field);
city.addGrove?.(landmarks.group.userData.grovePlan);
landmarks.setNight(false);
const course={gates:raceGates,start:raceStart,colors:raceColors.map(s=>parseInt(s.slice(1),16)),
  lanes:raceLanes,bots:raceBots,protocolVersion:raceProtocol,stops,field:encodeField(city.field)};
writeFileSync(new URL('Circuit.json',destination),JSON.stringify(course));
landmarks.update(1.5, 0);

const xyz = new T.Vector3(), n = new T.Vector3(), col = new T.Color();
const key = new T.Vector3(.73, .64, .42).normalize();
const grain = new T.Color();
const normalMatrix = new T.Matrix3();
const transform = new T.Matrix4();
const instanceColor = new T.Color();
const strides = new Map([[1, 7], [2, 9], [3, 5], [4, 5], [16, 10], [17, 6], [18, 10], [19, 6], [20, 10], [21, 6]]);
const cityBatches = new Map(), airframe = new Map();
function batch(collection, id) {
  if (!collection.has(id)) collection.set(id, { id, stride: strides.get(id), values: [], indices: [] });
  return collection.get(id);
}

function mode(mesh, group) {
  if (mesh.name === 'Bay architecture • rooms') return 2;
  if (mesh.name === 'buildings' && group.materialIndex === 0) return 2;
  if (mesh.name === 'roads') return 3;
  if (mesh.name === 'water' || mesh.name === 'sea') return 4;
  return 1;
}

function cityVertex(out, mesh, mat, index, attrs) {
  xyz.fromBufferAttribute(attrs.position, index).applyMatrix4(transform);
  if (attrs.normal) n.fromBufferAttribute(attrs.normal, index).applyNormalMatrix(normalMatrix);
  else n.set(0, 1, 0);
  const {x, y, z} = xyz;
  const v = out.values;
  if (out.id === 3) {
    const r = attrs.road;
    // Ease out the ground decal lift as the road climbs onto a bridge.
    // A hard cutoff at two metres produced an inverted step on the ramp.
    const lift=Math.min(y*.9,Math.max(0,2-y)*.45);
    v.push(x, y+lift, z, r.getX(index) / 162 + r.getZ(index), (r.getY(index) + 1) * .5);
    return;
  }
  if (out.id === 4) {
    v.push(x, y * 1.9, z, x / 413, z / 413);
    return;
  }
  const direct = Math.max(0, n.dot(key));
  if (out.id === 2) {
    if (mesh.name === 'Bay architecture • rooms') {
      // The browser's glass shader suppresses its warm night colours in
      // daylight. Bake that response into the suite tint for SceneKit.
      const pane=grain.fromBufferAttribute(attrs.color,index);
      const glow=pane.r>pane.b ? .09 : Math.min(.3,pane.b*.48);
      const tint=.6+.2*direct+.24*Math.min(1,y/195)+glow;
      v.push(x,y,z,.53*tint,.78*tint,.86*tint,1,attrs.uv.getX(index)/12,attrs.uv.getY(index)/10);
      return;
    }
    // 3.25 m bays with 3.6 m floors. Change the reflective tint from tower to
    // tower and lift it gradually toward the sky without per-frame shaders.
    const seed = attrs.seed.getX(index);
    const height = Math.min(1, y / 210);
    const coeff = .57 + .29 * direct + .22 * height;
    col.setRGB(.81 + .39 * seed, .98 + .12 * seed, 1.22 - .29 * seed).multiplyScalar(coeff);
    // SceneKit uses a single 48 x 40 atlas. Preserve the civic buildings'
    // pier spacing and the contrast between masonry and dark glass.
    const face=attrs.frontage.getX(index);
    if(face>=23){
      if(face===29||face===30||face===24||face===23){
        col.setRGB(2.16,1.88,1.48).multiplyScalar(.8+.28*direct);
      }else if(face===28){
        col.setRGB(.54,1.23,1.05).multiplyScalar(coeff);
      }else{
        col.setRGB(.89,1.1,1.17).multiplyScalar(coeff);
      }
      const pitch=attrs.frontage.getY(index)*.05, floor=attrs.frontage.getZ(index)*.05;
      v.push(x,y,z,col.r,col.g,col.b,1,attrs.edge.getX(index)/(48*pitch),-y/(40*floor));
      return;
    }
    const u = attrs.uv.getX(index) * (52 / 156);
    v.push(x, y, z, col.r, col.g, col.b, 1, u + seed * 5, -y / 144 + Math.floor(seed * 40) / 40);
    return;
  }

  col.copy(mat.color ?? new T.Color(0xffffff)).multiply(instanceColor);
  if (attrs.color && mat.vertexColors) col.multiply(grain.fromBufferAttribute(attrs.color, index));
  // Static shading on the city avoids thousands of dynamic lights. The
  // airframe retains its normals for real-time response to the AR lighting.
  if (mesh.name === 'ground') {
    col.set(n.y > .9 ? 0xabb6ab : 0x667674);
  } else if (mesh.name === 'parks') {
    xyz.y *= 1.9;
    col.set(0x699a56);
  } else if (mesh.name === 'buildings') {
    col.set(0xb6c4cc).multiplyScalar(.64 + .26 * Math.min(y / 220, 1));
  } else if (!mat.isMeshBasicMaterial) {
    col.r *= .52 + .56 * direct;
    col.g *= .57 + .52 * direct;
    col.b *= .63 + .39 * direct;
    if (mat.emissive) col.add(grain.copy(mat.emissive).multiplyScalar(mat.emissiveIntensity * .74));
  }
  v.push(x, xyz.y, z, col.r, col.g, col.b, 1);
}

// Index within each group. Split by rendering state rather than by source
// building or by landmark, preserving instance transforms and face colors.
function bakeCityObject(mesh) {
  if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
  const geo = mesh.geometry;
  const groups = Array.isArray(mesh.material) ? geo.groups : [
    { start: 0, count: geo.index?.count ?? geo.attributes.position.count, materialIndex: 0 },
  ];
  for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
    instanceColor.setRGB(1, 1, 1);
    if (mesh.isInstancedMesh) {
      mesh.getMatrixAt(i, transform);
      transform.premultiply(mesh.matrixWorld);
      if (mesh.instanceColor) mesh.getColorAt(i, instanceColor);
    } else transform.copy(mesh.matrixWorld);
    normalMatrix.getNormalMatrix(transform);
    for (const group of groups) {
      const mat = Array.isArray(mesh.material) ? mesh.material[group.materialIndex] : mesh.material;
      if (!mat?.visible || mat.opacity < .34 || mat.isShaderMaterial) continue;
      const out = batch(cityBatches, mode(mesh, group));
      const remap = new Int32Array(geo.attributes.position.count).fill(-1);
      for (let j = group.start; j < group.start + group.count; j++) {
        const src = geo.index ? geo.index.getX(j) : j;
        if (remap[src] < 0) {
          remap[src] = out.values.length / out.stride;
          cityVertex(out, mesh, mat, src, geo.attributes);
        }
        out.indices.push(remap[src]);
      }
    }
  }
}
for (const group of [city.group, landmarks.group]) {
  group.updateMatrixWorld(true);
  group.traverseVisible(bakeCityObject);
}

// The native renderer has no canvas street mask. Bake the civic lawns,
// walks and cricket squares into the existing solid-colour draw instead.
function bakeCivicGround(out) {
  function patch(flat, h, rgb) {
    const ring=[],offset=out.values.length/out.stride;
    col.setHex(rgb);
    for(let i=0;i<flat.length;i+=2){
      ring.push(new T.Vector2(flat[i],flat[i+1]));
      out.values.push(flat[i],h,flat[i+1],col.r,col.g,col.b,1);
    }
    for(const face of T.ShapeUtils.triangulateShape(ring,[])){
      out.indices.push(...face.map(i=>offset+i));
    }
  }
  for(const p of lawns)patch(p,.41,0x568351);
  for(const p of walks)for(let i=2;i<p.length;i+=2){
    const a=p[i-2],b=p[i-1],x=p[i],z=p[i+1];
    const d=Math.hypot(x-a,z-b),dx=1.12*(z-b)/d,dz=1.12*(a-x)/d;
    patch([a-dx,b-dz,a+dx,b+dz,x+dx,z+dz,x-dx,z-dz],.59,0xbdb9a8);
  }
  patch(fields[0],.79,0x83a34c);
  for(const s of [-71,71]){
    const p=[];
    for(const [u,v] of [[-7,-7],[-7,7],[17,7],[17,-7]]){
      p.push(-722+.879*u-.477*(v+s),-726+.477*u+.879*(v+s));
    }
    patch(p,.94,0x418467);
  }
}
bakeCivicGround(batch(cityBatches,1));

const drone = makeDroneMesh();
const {frame, rotors} = drone.userData;
const blades = rotors[0].blades.geometry;
blades.computeBoundingSphere();
const scale = 12 / (Math.abs(rotors[0].blades.position.x) + blades.boundingSphere.radius);
const hubs = rotors.flatMap(({ blades }) => blades.position.clone().multiplyScalar(scale).toArray());
assert.equal(hubs.length, 12);
// Bake one light shell for all remote pilots. Its motor centres, scale and
// colour split are identical to the detailed aircraft's.
const fleet = makeDroneMesh(0xff7a45, false).userData;
assert.deepEqual(fleet.rotors.flatMap(r => r.blades.position.clone().multiplyScalar(scale).toArray()), hubs);
for (const [part, geo] of [frame.children[0].geometry, blades, fleet.frame.children[0].geometry].entries()) {
  const { position, normal, glow, color } = geo.attributes;
  assert(!geo.index);
  const welded = new Map();
  for (let i = 0; i < position.count; i++) {
    const accent = glow.getX(i) > .75;
    const out = batch(airframe, 16 + part * 2 + Number(accent));
    xyz.fromBufferAttribute(position, i).multiplyScalar(scale);
    n.fromBufferAttribute(normal, i);
    const values = [...xyz.toArray(), ...n.toArray()];
    if (!accent) {
      col.fromBufferAttribute(color, i).multiplyScalar(glow.getX(i) > 0 ? 1.5 : 1.7);
      values.push(col.r, col.g, col.b, 1);
    }
    const token = values.map(f => Math.round(f * 1e5)).join('/');
    if (!welded.has(token)) {
      welded.set(token, out.values.length / out.stride);
      out.values.push(...values);
    }
    out.indices.push(welded.get(token));
  }
}

// SPB2: LE words [magic, batch count, hub count], hubs as float3,
// then [material, stride in floats, vertex count, index count], Float32
// interleaved vertices and UInt32 indices. No JSON decoding on the phone.
const words = numbers => Buffer.from(Uint32Array.from(numbers).buffer);
const floats = numbers => Buffer.from(Float32Array.from(numbers).buffer);
function write(name, batches, centers = []) {
  const parts = [Buffer.from('SPB2'), words([batches.size, centers.length / 3]), floats(centers)];
  for (const { id, stride, values, indices } of batches.values()) {
    const count = values.length / stride;
    assert(Number.isInteger(count) && count > 0);
    assert(indices.length > 0 && indices.length % 3 === 0);
    assert(indices.every(i => Number.isInteger(i) && i >= 0 && i < count));
    assert(values.every(Number.isFinite));
    parts.push(words([id, stride, count, indices.length]), floats(values), words(indices));
    console.info(name, 'material', id, count, 'vertices,', indices.length / 3, 'triangles');
  }
  const bytes = Buffer.concat(parts);
  console.info(name, (bytes.length / 1048576).toFixed(2), 'MiB');
  writeFileSync(new URL(name, destination), bytes);
}
assert.deepEqual([...cityBatches.keys()].sort(), [1, 2, 3, 4]);
assert.deepEqual([...airframe.keys()].sort(), [16, 17, 18, 19, 20, 21]);
write('Marina.bin', cityBatches);
write('DL01.bin', airframe, hubs);
makeTextures(destination);
