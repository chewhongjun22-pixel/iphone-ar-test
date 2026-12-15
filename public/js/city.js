// Builds the Marina Bay city model from the baked OSM data (web/data/marina.json).
// World units are metres. Data is [x east, y north]; three.js uses (x, up, -north).

import * as THREE from 'three';
import { makeHarbourMap, makeWindField, waterFragment, reflectionStrip, installMirror, skyOnlyHeight } from './water.js';
import { addDistrict } from './district.js';
import { addPromenade } from './promenade.js';
import { conservatoryRoofs, isGroveLayer } from './gardens.js';
import { museumShelter } from './signature.js';
import { architecture, facadeSeed, obstruction } from './facades.js';
import { glazingMap, roofHeight, skylinePlan } from './skyline.js';
import { addQuay, quaySection } from './quay.js';
import { streetNetwork, publicRealm } from './civic.js';
import { civicRoofs, suntecLight } from './civic-roofs.js';
import { plantLayers } from './trees.js';
import { terrainLight, daylightSurface, pavement, gardens } from './landscape.js';
import { beds } from './parterre.js';
import { avenue, junctions, traffic } from './avenues.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sunMask } from './sunlight.js';

const TMP_COLOR = new THREE.Color();

export const toWorld = (x, y, h = 0) => new THREE.Vector3(x, h, -y);

export { isGroveLayer };

// The 44 surveyed steps occupy the same space as the three curved vaults.
// Keep their flight clearances, but don't draw a second set of roof faces.
export const isExpoStep = b => !b.n && b.c==='#506674' && b.m===18 && b.h>=26 && b.h<=36 &&
  b.p[0]>-247 && b.p[0]<121 && b.p[1]>-300 && b.p[1]<190;

const ringFromFlat = (flat) => {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push(new THREE.Vector2(flat[i], flat[i + 1]));
  return pts;
};

// ---------- building geometry ----------
const TILE_W = 52;
const TILE_H = 43.2;

// Several OSM building parts share an outward wall over part of their
// height. Two independently shaded quads at exactly the same depth flicker
// with camera motion. Process each directed edge from the ground up, keeping
// the full-height facade coordinates even when only the top is exposed.
export function wallBases(parts) {
  const tops=new Map();
  let count=0;
  const ordered=parts.slice().sort((a,b)=>a.base-b.base || b.top-a.top);
  for(const part of ordered){
    const {ring,base,top}=part;
    part.bases=ring.map((p,i)=>{
      const q=ring[(i+1)%ring.length];
      const key=p.x+','+p.y+'|'+q.x+','+q.y;
      const bottom=Math.max(base,tops.get(key)??base);
      if(bottom<top){
        tops.set(key,top);
        count++;
      }
      return bottom;
    });
  }
  return count;
}

const buildingGeometry = (buildings, pickColor, field) => {
  // Two material groups keep all walls and all roofs in shared buffers.
  let roofIdx = 0, roofVerts = 0;
  const tris = [];
  for (const b of buildings) {
    const ring = ringFromFlat(b.p);
    let faces;
    try { faces = THREE.ShapeUtils.triangulateShape(ring, []); } catch { faces = []; }
    tris.push({ ring, faces, base:b.m||0, top:b.h });
    roofVerts += ring.length;
    roofIdx += faces.length * 3;
  }
  const wallVerts = wallBases(tris) * 4;
  const total = wallVerts + roofVerts;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const col = new Float32Array(total * 3);
  // hologram shader inputs. edge = (metres along this wall, wall length, height above its base, wall height)
  const edge = new Float32Array(total * 4);
  const seed = new Float32Array(total);
  const skyline = new Float32Array(total * 2);
  const frontage = new Uint8Array(total * 4);
  const wallIndexCount = (wallVerts / 4) * 6;
  const index = new Uint32Array(wallIndexCount + roofIdx);

  let v = 0, ii = 0;
  for (let bi = 0; bi < buildings.length; bi++) {
    const b = buildings[bi];
    const { ring } = tris[bi];
    const h = b.h, m = b.m || 0;
    pickColor(b, TMP_COLOR);
    const sd = facadeSeed(b.p,b.n);
    let along = 0, longest = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], c = ring[(i + 1) % ring.length];
      const dx = c.x - a.x, dy = c.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      // outward normal for a CCW ring (x east, y north) is (dy, -dx); in world z = -y
      const nx = dy / len, nz = dx / len;
      if (len>longest) {
        longest=len;
        tris[bi].axis=[nz,-nx];
      }
      const u0 = along / TILE_W, u1 = (along + len) / TILE_W;
      along += len;
      const bottom=tris[bi].bases[i];
      if(bottom>=h)continue;
      const left=roofHeight(b,a.x,-a.y),right=roofHeight(b,c.x,-c.y);
      const v0 = bottom / TILE_H;
      const quad = [
        [a.x, bottom, -a.y, u0, v0, 0, bottom-m, left-m],
        [c.x, bottom, -c.y, u1, v0, len, bottom-m, right-m],
        [c.x, right, -c.y, u1, right/TILE_H, len, right-m, right-m],
        [a.x, left, -a.y, u0, left/TILE_H, 0, left-m, left-m],
      ];
      const base = v;
      // Bias toward the centre of each edge so a corner sample does
      // not accidentally pick up the neighbouring wall on the same tower.
      const inset = Math.min(.33, 4/len);
      obstruction(field,a.x+inset*dx,-a.y-inset*dy,nx,nz,skyline,base*2);
      obstruction(field,c.x-inset*dx,-c.y+inset*dy,nx,nz,skyline,base*2+2);
      skyline[base*2+4]=skyline[base*2+2];
      skyline[base*2+5]=skyline[base*2+3];
      skyline[base*2+6]=skyline[base*2];
      skyline[base*2+7]=skyline[base*2+1];
      for (const q of quad) {
        pos.set([q[0], q[1], q[2]], v * 3);
        nor.set([nx, 0, nz], v * 3);
        uv.set([q[3], q[4]], v * 2);
        col.set([TMP_COLOR.r, TMP_COLOR.g, TMP_COLOR.b], v * 3);
        edge.set([q[5], len, q[6], q[7]], v * 4);
        if(b.frontage)frontage.set(b.frontage,v*4);
        seed[v] = sd;
        v++;
      }
      // seen from outside, a is bottom-left and c bottom-right: CCW = a0, c0, c1
      index.set([base, base + 1, base + 2, base, base + 2, base + 3], ii);
      ii += 6;
    }
  }
  for (let bi = 0; bi < buildings.length; bi++) {
    const b = buildings[bi];
    const { ring, faces, axis:[cos,sin]=[1,0] } = tris[bi];
    pickColor(b, TMP_COLOR);
    TMP_COLOR.multiplyScalar(0.92);
    const base = v;
    let minU=Infinity, maxU=-Infinity, minW=Infinity, maxW=-Infinity;
    for (const p of ring) {
      pos.set([p.x, roofHeight(b,p.x,-p.y), -p.y], v * 3);
      nor.set([0, 1, 0], v * 3);
      uv.set([0, 0], v * 2);
      col.set([TMP_COLOR.r, TMP_COLOR.g, TMP_COLOR.b], v * 3);
      const u = p.x-ring[0].x, w = ring[0].y-p.y;
      const localX=u*cos+w*sin, localZ=w*cos-u*sin;
      minU=Math.min(minU,localX); maxU=Math.max(maxU,localX);
      minW=Math.min(minW,localZ); maxW=Math.max(maxW,localZ);
      edge.set([localX,localZ,0,0],v*4);
      obstruction(field,p.x,-p.y,-.85,-.527,skyline,v*2);
      if(b.frontage)frontage.set(b.frontage,v*4);
      seed[v] = facadeSeed(b.p,b.n);
      v++;
    }
    // Roof masks use the local surface extents, so a fixed-width walkway
    // survives on a narrow tower and a broad exhibition-hall roof alike.
    for(let j=base;j<v;j++) {
      edge[j*4]-=minU;
      edge[j*4+1]-=minW;
      edge[j*4+2]=maxU-minU;
      edge[j*4+3]=maxW-minW;
    }
    for (const f of faces) {
      const [i0, i1, i2] = f;
      const p0 = ring[i0], p1 = ring[i1], p2 = ring[i2];
      const cross = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
      if (cross >= 0) index.set([base + i0, base + i1, base + i2], ii);
      else index.set([base + i0, base + i2, base + i1], ii);
      ii += 3;
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('edge', new THREE.BufferAttribute(edge, 4));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  g.setAttribute('skyline', new THREE.BufferAttribute(skyline, 2));
  g.setAttribute('frontage', new THREE.BufferAttribute(frontage, 4));
  g.setIndex(new THREE.BufferAttribute(index.subarray(0, ii), 1));
  g.addGroup(0, wallIndexCount, 0);
  g.addGroup(wallIndexCount, ii - wallIndexCount, 1);
  g.computeBoundingSphere();
  return g;
};

// ---------- flat polygons (water, parks, ground) ----------
const flatPolys = (polys, y) => {
  const geos = [];
  for (const flat of polys) {
    const ring = ringFromFlat(flat);
    if (ring.length < 3) continue;
    const shape = new THREE.Shape(ring);
    const g = new THREE.ShapeGeometry(shape, 1);
    g.rotateX(-Math.PI / 2); // (x, y) -> (x, 0, -y)
    g.translate(0, y, 0);
    g.deleteAttribute('uv');
    geos.push(g);
  }
  return geos.length ? mergeGeometries(geos) : new THREE.BufferGeometry();
};

// The parts of a polyline that lie inside a rectangle (Liang-Barsky, segment by segment).
const clipLine = (pts, x0, y0, x1, y1) => {
  const out = [];
  let cur = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    let t0 = 0, t1 = 1, inside = true;
    for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]]) {
      if (p === 0) { if (q < 0) { inside = false; break; } continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) { inside = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { inside = false; break; } if (r < t1) t1 = r; }
    }
    if (!inside) { cur = null; continue; }
    if (!cur || t0 > 0) { cur = [new THREE.Vector2(a.x + dx * t0, a.y + dy * t0)]; out.push(cur); }
    cur.push(new THREE.Vector2(a.x + dx * t1, a.y + dy * t1));
    if (t1 < 1) cur = null;
  }
  return out.filter((l) => l.length > 1);
};

// The two closely spaced crossings east of the Helix have different
// profiles. Keep every mapped bend and add stations along the long spans
// for the grades. Vehicles and the structural soffit use these same points.
function crossingProfile(line) {
  if(line.every(p=>p.x>135&&p.x<173&&p.y>=165&&p.y<=575))return 'bayfront';
  if(line.every(p=>p.x>190&&p.x<275&&p.y>=120&&p.y<=900))return 'sheares';
  return null;
}
function stations(line){
  const pts=[line[0]];
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],steps=Math.ceil(a.distanceTo(b)/28);
    for(let j=1;j<steps;j++)pts.push(a.clone().lerp(b,j/steps));
    pts.push(b);
  }
  return pts;
}
// Approximate elevations above the game waterline, not surveyed clearances.
function deckHeight(crossing,north,base,deck) {
  const {smoothstep,lerp}=THREE.MathUtils;
  if(crossing==='bayfront')return lerp(base,deck,smoothstep(north,189,285)*(1-smoothstep(north,492,574)));
  const rise=smoothstep(north,125,379),fall=smoothstep(north,397,660);
  return lerp(base,18.6,rise)-fall*(18.6-deck);
}

// bounds: roads are cut off at the edge of the map, so none hang out past the ground
const ribbon = (roads, yBase, yBridge, bounds) => {
  const pos = [], idx = [], decks = [], road = []; // road = (metres along, -1/+1 across, random phase)
  const layout = [], runs = [], radius = junctions(roads);
  let n = 0;
  const [bx0, by0, bx1, by1] = bounds;
  for (const r of roads) for (const line of clipLine(ringFromFlat(r.p), bx0 + r.w, by0 + r.w, bx1 - r.w, by1 - r.w)) {
    const crossing=r.b?crossingProfile(line):null;
    const pts=crossing?stations(line):line;
    const half = r.w / 2;
    const ground=yBase+r.w*.002;
    const base = pos.length / 3;
    const phase = hash(++n * 12.9898);
    let along = 0;
    for (let i = 0; i < pts.length; i++) {
      const y=crossing ? deckHeight(crossing,pts[i].y,ground,yBridge) : r.b ? yBridge : ground;
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next.x - prev.x, dy = next.y - prev.y;
      const l = Math.hypot(dx, dy) || 1;
      dx /= l; dy /= l;
      if (i > 0) along += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      const nx = -dy * half, ny = dx * half;
      pos.push(pts[i].x + nx, y, -(pts[i].y + ny), pts[i].x - nx, y, -(pts[i].y - ny));
      road.push(along, 1, phase, along, -1, phase);
      if (i > 0) {
        const a = base + (i - 1) * 2;
        (r.b ? decks : idx).push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const start = r.b ? 0 : radius(pts[0]), finish = r.b ? 0 : radius(pts[pts.length-1]);
    const end = pos.length / 3;
    for (let i = base; i < end; i++) layout.push(r.w, along, start, finish);
    runs.push({base, end, length: along, width: r.w, phase, bridge: !!r.b, crossing});
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('road', new THREE.Float32BufferAttribute(road, 3));
  g.setAttribute('layoutInfo', new THREE.Float32BufferAttribute(layout, 4));
  g.userData.runs = runs;
  g.setIndex(idx.concat(decks));
  g.computeVertexNormals();
  // force up-facing normals regardless of winding
  const nn = g.attributes.normal;
  for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0);
  return g;
};

// ---------- height field for drones ----------
export class HeightField {
  constructor(bounds, cell = 4) {
    const [x0, y0, x1, y1] = bounds;
    this.x0 = x0; this.y0 = y0; this.cell = cell;
    this.w = Math.ceil((x1 - x0) / cell);
    this.h = Math.ceil((y1 - y0) / cell);
    this.data = new Float32Array(this.w * this.h);
    // elevated slabs (parts with a min_height, such as the SkyPark): their underside and top
    this.hiBottom = new Float32Array(this.w * this.h);
    this.hiTop = new Float32Array(this.w * this.h);
  }
  addPolygon(flat, top, bottom = 0, profile = null) {
    const ring = ringFromFlat(flat);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of ring) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    const c = this.cell;
    const gy0 = Math.max(0, Math.floor((minY - this.y0) / c)), gy1 = Math.min(this.h - 1, Math.ceil((maxY - this.y0) / c));
    for (let gy = gy0; gy <= gy1; gy++) {
      const y = this.y0 + (gy + 0.5) * c;
      // scanline intersections
      const xs = [];
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if ((a.y > y) !== (b.y > y)) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const gx0 = Math.max(0, Math.floor((xs[k] - this.x0) / c));
        const gx1 = Math.min(this.w - 1, Math.floor((xs[k + 1] - this.x0) / c));
        for (let gx = gx0; gx <= gx1; gx++) {
          const i = gy * this.w + gx;
          const cap=profile ? roofHeight(profile,this.x0+(gx+.5)*c,-y) : top;
          if (bottom > 8) {
            if (cap > this.hiTop[i]) this.hiTop[i] = cap;
            if (!this.hiBottom[i] || bottom < this.hiBottom[i]) this.hiBottom[i] = bottom;
          } else if (cap > this.data[i]) this.data[i] = cap;
        }
      }
    }
  }
  addDisc(x, y, r, top) {
    const c = this.cell;
    for (let gy = Math.floor((y - r - this.y0) / c); gy <= Math.ceil((y + r - this.y0) / c); gy++) {
      for (let gx = Math.floor((x - r - this.x0) / c); gx <= Math.ceil((x + r - this.x0) / c); gx++) {
        if (gx < 0 || gy < 0 || gx >= this.w || gy >= this.h) continue;
        const cx = this.x0 + (gx + 0.5) * c, cy = this.y0 + (gy + 0.5) * c;
        if ((cx - x) ** 2 + (cy - y) ** 2 > r * r) continue;
        const i = gy * this.w + gx;
        if (top > this.data[i]) this.data[i] = top;
      }
    }
  }
  index(x, z) {
    const gx = Math.floor((x - this.x0) / this.cell);
    const gy = Math.floor((-z - this.y0) / this.cell);
    return gx < 0 || gy < 0 || gx >= this.w || gy >= this.h ? -1 : gy * this.w + gx;
  }
  // world coords (x, z) -> height of the tallest thing there (what a drone must clear from above)
  at(x, z) {
    const i = this.index(x, z);
    return i < 0 ? 0 : Math.max(this.data[i], this.hiTop[i]);
  }
  // For something at altitude y: the surface under it and the ceiling over it.
  // Lets a pilot fly beneath an elevated slab instead of treating it as a solid block.
  around(x, z, y, out = {}) {
    const i = this.index(x, z);
    out.floor = 0; out.ceiling = Infinity;
    if (i < 0) return out;
    const low = this.data[i], hb = this.hiBottom[i], ht = this.hiTop[i];
    if (ht > 0 && y < (hb + ht) / 2 && hb > low + 8) { out.floor = low; out.ceiling = hb; } else out.floor = Math.max(low, ht);
    return out;
  }
  // max height in a disc around (x, z)
  maxAround(x, z, r) {
    let m = 0;
    for (let dz = -r; dz <= r; dz += this.cell) for (let dx = -r; dx <= r; dx += this.cell) m = Math.max(m, this.at(x + dx, z + dz));
    return m;
  }
  // highest point along a straight segment
  maxAlong(a, b, pad = 12) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(2, Math.ceil(len / (this.cell * 2)));
    let m = 0;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      m = Math.max(m, this.maxAround(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, pad));
    }
    return m;
  }
}

// ---------- Twilight facade, road and water shaders ----------
const HOLO = {
  uTime: { value: 0 },
  uLightMap: { value: null },
  uShore: { value: null },
  uFogColor: { value: new THREE.Color(0x060a14) },
  uFogNear: { value: 1e6 },
  uFogFar: { value: 1e7 },
  uPx: { value: 300 },
  uBounds: { value: new THREE.Vector4(-1, -1, 1, 1) }, // x0, z0, x1, z1 of the map
  // 0 = floating tabletop hologram: see-through, dissolving at the edges. 1 = solid ground (life-size).
  uSolid: { value: 1 },
};

const HOLO_COMMON = /* glsl */ `
  ${sunMask}
  uniform float uTime;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec3 vPos;
  varying float vDepth;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  uniform sampler2D uLightMap;
  uniform vec4 uBounds;
  // Red channel records warm spill from roads, green records tower shadows.
  vec2 surfaceLight(vec2 xz) {
    return texture2D(uLightMap, (xz - uBounds.xy) / (uBounds.zw - uBounds.xy)).rg;
  }
  vec3 withFog(vec3 c) { return mix(c, uFogColor, smoothstep(uFogNear, uFogFar, vDepth)); }
  uniform float uSolid;
  // 1 in the middle of the map, falling to 0 at a rounded border: the floating model has no hard edge
  float edgeFade(vec2 xz) {
    vec2 c = (uBounds.xy + uBounds.zw) * 0.5;
    vec2 h = (uBounds.zw - uBounds.xy) * 0.5;
    float r = 520.0;
    vec2 q = abs(xz - c) - h + r;
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    return mix(smoothstep(0.0, 300.0, -sd), 1.0, uSolid);
  }
  // opacity of a surface: "a" on the floating hologram (the room shows through), solid when life-size
  float holoAlpha(float a, vec2 xz) {
    #ifdef SUNLIT
      return 1.;
    #else
      return mix(clamp(a, 0.0, 1.0), 1.0, uSolid) * edgeFade(xz);
    #endif
  }
`;

const HOLO_VERT = /* glsl */ `
  uniform vec3 uOffset;
  varying vec3 vPos;
  varying float vDepth;
  void main() {
    vPos = position + uOffset;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

// Additive light that leaves the canvas alpha alone. The canvas sits over the camera feed, and
// plain additive blending also adds the fragment's alpha to it: a surface with alpha 1 and a dark
// colour (the unlit part of a road, the faded tail of a trail) would paint black over the camera.
const LIGHT_ONLY = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

const holoMaterial = (fragment, extra = {}) => Object.assign(new THREE.ShaderMaterial({
  uniforms: { ...HOLO, uOffset: { value: new THREE.Vector3() }, ...(extra.uniforms || {}) },
  vertexShader: extra.vertexShader || HOLO_VERT,
  fragmentShader: `${HOLO_COMMON}\n${fragment}`,
  transparent: extra.transparent !== false,
  depthWrite: extra.depthWrite !== false,
  blending: extra.blending || THREE.NormalBlending,
  side: extra.side || THREE.FrontSide,
  polygonOffset: !!extra.polygonOffset,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
}), extra.lightOnly ? LIGHT_ONLY : {});

// Aircraft warning lights on the tall towers.
const BEACONS = {
  vertexShader: /* glsl */ `
    attribute float seed;
    uniform float uTime;
    uniform float uPx;
    varying float vOn;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float blink = sin(uTime * 2.6 + seed * 6.2832);
      vOn = smoothstep(0.55, 0.95, blink);
      gl_PointSize = clamp(uPx * 14.0 / -mv.z, 2.0, 16.0) * (0.55 + 0.45 * vOn);
    }`,
  fragmentShader: /* glsl */ `
    varying float vOn;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      float a = (1.0 - smoothstep(0.0, 1.0, d)) * (0.25 + 0.75 * vOn);
      gl_FragColor = vec4(vec3(1.0, 0.16, 0.12) * a * 1.6, a);
      #include <colorspace_fragment>
    }`,
};

// Each texel of the facade texture is one window. Mipmap filtering averages
// whole suites in distant views without aliasing or per-frame random noise.
function makeNoiseMap(office) {
  const size = 128, bytes = new Uint8Array(size * size * 4);
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const i = (x+y*size)*4, suite = hash(Math.floor(x/4)*13.6 + y*2.341);
    const r = hash(x*17.8+y*3.31), g = hash(x*1.42+y*7.35);
    const lit = 0.48*suite + 0.33*r + 0.19*hash(y*3.1) > 0.56;
    bytes[i] = 255*(office ? (lit ? (0.34 + 0.66*g) : 0.006) : r);
    bytes[i+1] = 255*(office ? (suite > 0.79 ? 0.92 : 0.12) : g);
    bytes[i+3] = 255;
  }
  const map = new THREE.DataTexture(bytes,size,size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = office ? THREE.NearestFilter : THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function makeSurfaceMap(data) {
  const size = 512, bytes = new Uint8Array(size*size*4);
  const [x0,y0,x1,y1] = data.meta.bounds;
  const sx=size/(x1-x0), sz=size/(y1-y0);
  function trace(p, channel, radius, gain, close) {
    for (let i=0; i<p.length - (close ? 0 : 2); i+=2) {
      const j = (i+2)%p.length;
      const x = (p[i]-x0)*sx, z = (y1-p[i+1])*sz;
      const dx=(p[j]-p[i])*sx, dz=(p[i+1]-p[j+1])*sz;
      const count = Math.max(1,Math.ceil(Math.hypot(dx,dz)));
      for(let k=0; k<count; k++) {
        const u = Math.round(x+dx*k/count), v = Math.round(z+dz*k/count);
        for(let b=Math.max(0,v-radius); b<=Math.min(size-1,v+radius); b++) {
          for(let a=Math.max(0,u-radius); a<=Math.min(size-1,u+radius); a++) {
            const d = ((a-u)**2 + (b-v)**2)/(radius*radius);
            const off=(b*size+a)*4+channel;
            bytes[off]=Math.max(bytes[off], gain*Math.max(0,1-d));
          }
        }
      }
    }
  }
  for (const r of data.roads) trace(r.p,0,r.w>12 ? 5 : 3,127,false);
  for (const p of data.water) if (p.length>=150) trace(p,0,4,172,true);
  for (const b of data.buildings) trace(b.p,1,b.h>80 ? 6 : 3,198,true);
  const map = new THREE.DataTexture(bytes,size,size);
  map.magFilter=map.minFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return map;
}

// ---------- main builder ----------
const SPECIAL = /^(Esplanade Concert Hall|Esplanade Theatre|Esplanade Theatres on the Bay|Esplanade Annexe|DBS Foundation Outdoor Theatre|The Canopy|Flower Dome|Cloud Forest)$/;

// The native bake and flight renderer still build synchronously. An already
// playable table can yield between the same layers without changing their
// order, height samples, materials or seeded random sequences.
export function buildCity(data) {
  const layers=cityLayers(data);
  let result=layers.next();
  while(!result.done)result=layers.next();
  return result.value;
}
export function* cityLayers(data) {
  data={...data,buildings:skylinePlan(data.buildings),roads:streetNetwork(data)};
  // Each world owns its sun atlas, including when C3 and flight run in split view.
  const sunHeight={value:null};
  const lighting={...HOLO,uSunHeight:sunHeight};
  const group = new THREE.Group();
  group.name = 'MarinaBay';
  const [bx0, by0, bx1, by1] = data.meta.bounds;
  const width = bx1 - bx0, depth = by1 - by0;
  const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;

  // ----- daylight ("architect's model") materials
  const envelope = architecture(HOLO_COMMON, lighting, holoMaterial, glazingMap(data.buildings));
  const mats = {
    walls: envelope.walls.day,
    roofs: envelope.roofs.day,
    ground: new THREE.MeshStandardMaterial({ color: 0xdcd5c5, roughness: 1 }),
    base: new THREE.MeshStandardMaterial({ color: 0x46546a, roughness: 0.9, emissive: 0x2a3446, emissiveIntensity: 0.7 }),
    park: new THREE.MeshStandardMaterial({ color: 0x8fbf7a, roughness: 1 }),
    water: new THREE.MeshStandardMaterial({ color: 0x3f8fc4, roughness: 0.25, metalness: 0.1, emissive: 0x0a2a44, emissiveIntensity: 0.2 }),
    road: new THREE.MeshStandardMaterial({ color: 0xb4ada0, roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };

  // ----- hologram materials
  yield;
  const strip = reflectionStrip(data);
  const wash=new THREE.Vector4(0,0,0,0);
  const mirror = {...strip.uniforms, uSweep:{value:new THREE.Vector2()}, uSunHeight:sunHeight, uWash:{value:wash}, uMirror:{value:null}, uReflect:{value:new THREE.Matrix4()}, uGlass:{value:0},
    uTime:HOLO.uTime, uWaterTime:{value:0}, uRipples:{value:makeWindField()}};
  HOLO.uLightMap.value = makeSurfaceMap(data);
  yield;
  HOLO.uShore.value = makeHarbourMap(data);
  HOLO.uBounds.value.set(bx0, -by1, bx1, -by0);
  const terrain = terrainLight(data.meta.bounds);
  const gardenDusk = { value: 0 };
  let grove;
  const addGrove = plan => grove ??= beds(plan, group, {...HOLO, ...terrain.uniforms, uDusk:gardenDusk});
  const groundUniforms = {...terrain.uniforms, uRealm:{value:publicRealm(data.roads)}, uSunHeight:sunHeight, uDay: {value: 0}};
  const holo = {
    walls: envelope.walls.dark,
    roofs: envelope.roofs.dark,
    ground: holoMaterial(pavement, { depthWrite: false, uniforms: groundUniforms }),
    base: new THREE.MeshBasicMaterial({ visible: false }), // no plinth: the hologram has no thickness
    water: holoMaterial(waterFragment, { depthWrite: false, uniforms:mirror }),
    park: holoMaterial(gardens, { depthWrite: false, uniforms: groundUniforms }),
    road: holoMaterial(avenue.fragment, { vertexShader: avenue.vertexShader, uniforms: groundUniforms,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true }),
  };

  // Ground slab with a thin plinth so it reads as a model in AR
  const slabH = 18;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(width, slabH, depth), [mats.base, mats.base, mats.ground, mats.base, mats.base, mats.base]);
  slab.position.set(cx, -slabH / 2, -cy);
  slab.receiveShadow = true;
  slab.name = 'ground';
  group.add(slab);
  holo.ground.uniforms.uOffset.value.copy(slab.position);
  daylightSurface(mats.ground, holo.ground, 'plaza');
  daylightSurface(mats.park, holo.park, 'gardens');
  daylightSurface(mats.road, holo.road, 'avenue');
  // Road ends overlap at intersections by design. Paint them in survey
  // order, then the bridges, testing against buildings and traffic but
  // never against a coplanar strip from this same draw.
  mats.road.depthWrite = false;

  // Retain the ordinary daylight material for the offline SceneKit mesh
  // bake. The WebGL day pass shares the dusk renderer's water and optics.
  mats.water.onBeforeCompile = program => {
    Object.assign(program.uniforms, holo.water.uniforms);
    program.vertexShader = holo.water.vertexShader;
    program.fragmentShader = holo.water.fragmentShader;
  };
  yield;
  const sea = new THREE.Mesh(flatPolys(data.sea, 0.25), mats.water);
  const water = new THREE.Mesh(flatPolys(data.water, 0.35), mats.water);
  sea.onBeforeRender = water.onBeforeRender = (renderer,scene,camera) => {
    if(camera.position.y<skyOnlyHeight && !mirror.uGlass.value)strip.draw(renderer,scene,camera);
  };
  // Pier glints and boat wakes share the same wave texture and shore mask.
  water.userData.harbour = { uRipples:mirror.uRipples, uShore:HOLO.uShore,
    uBounds:HOLO.uBounds, uPx:HOLO.uPx };
  const parks = new THREE.Mesh(flatPolys(data.parks, 0.15), mats.park);
  for (const m of [sea, water, parks]) { m.receiveShadow = true; group.add(m); }
  sea.name = 'sea'; water.name = 'water'; parks.name = 'parks';

  const roads = new THREE.Mesh(ribbon(data.roads, 0.6, 9, data.meta.bounds), mats.road);
  roads.receiveShadow = true;
  roads.name = 'roads';
  group.add(roads);

  const regular = [];
  const waterfront = new Set();
  const pavilion=data.buildings.find(b=>b.n==='Crystal Pavilion North');
  const setPromenade=pavilion && addPromenade(group,pavilion);
  for (const b of data.buildings) {
    const shore=quaySection(b);
    if(shore){waterfront.add(shore);continue;}
    // Sculpted MBS solids live in landmarks.js. The underlying OSM slabs
    // are retained in the flight field, including the elevated SkyPark.
    if (b===pavilion || /^(Marina Bay Sands Tower [123]|SkyPark)$/.test(b.n)) continue;
    // Preserve every layer in the height field below.
    // The fountain's surveyed ring has an open centre, not a solid disc.
    if (b.h===6&&b.m===5.5&&b.p[0]===-60.3&&b.p[1]===1207.7)continue;
    if (suntecLight(b) || isGroveLayer(b) || isExpoStep(b) || museumShelter(b,data.landmarks?.artScience)) continue;
    // The two conservatories and the Esplanade complex have complete shells
    // in the landmark batch. Extra transparent hemispheres bled through.
    if (!SPECIAL.test(b.n || '')) regular.push(b);
  }
  yield;
  const setDistrict = addDistrict(group, data, regular, HOLO.uPx);

  const pickColor = (b, out) => {
    if (b.c) {
      out.set(b.c).lerp(TMP_WHITE, 0.35);
    } else {
      const k = hash(b.p[0] * 13.1 + b.p[1] * 7.7);
      out.setHSL(0.09 + k * 0.05, 0.06 + k * 0.08, 0.8 + k * 0.12).convertSRGBToLinear();
    }
    if (b.h > 120) out.lerp(TMP_GLASS, 0.35);
  };
  // Height field for drone pathing and collisions
  const field = new HeightField(data.meta.bounds, 4);
  for (const b of data.buildings) {
    const h = Object.hasOwn(conservatoryRoofs,b.n) ? Math.max(b.h,40,conservatoryRoofs[b.n]) : b.h;
    field.addPolygon(b.p, h, b.m || 0, b.site ? b : null);
  }
  yield;
  const setCivic=civicRoofs(group,regular,field,roads.geometry);
  yield;
  const setQuay=addQuay(group,waterfront,regular,field,terrain.uniforms.uAggregate,HOLO.uPx);
  yield;
  const bGeo = buildingGeometry(regular, pickColor, field);
  const buildings = new THREE.Mesh(bGeo, [mats.walls, mats.roofs]);
  buildings.castShadow = true;
  buildings.receiveShadow = true;
  buildings.name = 'buildings';
  group.add(buildings);

  yield;
  const {setNight: setCanopy, setEconomy: simplifyTrees} = yield* plantLayers(group, data, field, terrain, HOLO);
  function setEconomy(on) {
    simplifyTrees(on);
    if (grove) grove.geometry.setDrawRange(0, on ? grove.userData.baseIndices : Infinity);
  }
  yield;
  const vehicles = traffic(group, roads.geometry, terrain, field, HOLO);
  yield;
  terrain.finish(group, field);

  // ----- hologram dressing: a map frame around the plinth and warning lights on the towers
  const frame = new THREE.Mesh(frameGeometry(bx0, -by1, bx1, -by0), new THREE.MeshBasicMaterial({ color: 0x53d8ff, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  frame.name = 'frame';
  group.add(frame);

  const tall = data.buildings.filter((b) => b.h >= 140);
  const bp = new Float32Array(tall.length * 3), bs = new Float32Array(tall.length);
  tall.forEach((b, i) => {
    let x = 0, y = 0;
    for (let k = 0; k < b.p.length; k += 2) { x += b.p[k]; y += b.p[k + 1]; }
    const n = b.p.length / 2;
    bp.set([x / n, roofHeight(b,x/n,-y/n) + 4, -y / n], i * 3);
    bs[i] = hash(i * 7.31);
  });
  const beaconGeo = new THREE.BufferGeometry();
  beaconGeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  beaconGeo.setAttribute('seed', new THREE.BufferAttribute(bs, 1));
  const beacons = new THREE.Points(beaconGeo, new THREE.ShaderMaterial({
    uniforms: { uTime: HOLO.uTime, uPx: HOLO.uPx },
    vertexShader: BEACONS.vertexShader,
    fragmentShader: BEACONS.fragmentShader,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  beacons.frustumCulled = false;
  beacons.name = 'beacons';
  group.add(beacons);

  // 'holo': glowing command-table look. 'day': the white architect's model.
  let style = 'day';
  let solid = true;
  // false while the city floats on the tabletop, true when it is drawn life-size around the viewer
  const setSolid = (on) => {
    if (on === solid) return;
    solid = on;
    HOLO.uSolid.value = on ? 1 : 0;
    frame.visible = false;
  };
  // thickness of the plinth under the daylight model, in city metres
  const setPlinth = (h) => {
    slab.scale.y = h / slabH;
    slab.position.y = -h / 2;
    holo.ground.uniforms.uOffset.value.copy(slab.position);
  };
  const setStyle = (next) => {
    style = next;
    const h = style === 'holo';
    buildings.material = h ? [holo.walls, holo.roofs] : [mats.walls, mats.roofs];
    slab.material = h ? [holo.base, holo.base, holo.ground, holo.base, holo.base, holo.base] : [mats.base, mats.base, mats.ground, mats.base, mats.base, mats.base];
    mirror.uNight.value = +h;
    sea.material = water.material = h ? holo.water : mats.water;
    parks.material = h ? holo.park : mats.park;
    roads.material = h ? holo.road : mats.road;
    roads.renderOrder = h ? -3.5 : .25;
    // hologram surfaces blend with the camera behind them, so they are drawn bottom-up and before
    // everything else that is transparent (drone glows, trails, markers)
    slab.renderOrder = h ? -6 : 0;
    sea.renderOrder = h ? -5 : 0;
    water.renderOrder = h ? -4.5 : 0;
    parks.renderOrder = h ? -4 : 0;
    buildings.renderOrder = h ? -1 : 0;
    beacons.visible = h;
    setDistrict(h);
    setCivic?.(h);
    setQuay?.(h);
    setPromenade?.(h);
    setCanopy(h);
    gardenDusk.value = +h;
    vehicles.setNight(h);
    frame.visible = false;
    buildings.castShadow = !h;
  };

  // per frame: animate the hologram and keep point sizes and fog in step with the view
  const lastEye=new THREE.Vector3(), lastView=new THREE.Quaternion();
  let sampled=false;
  const update = (t, px, fog, camera, waterTime=t) => {
    mirror.uWaterTime.value=waterTime;
    if(camera){
      // Measure displacement per presented frame, including free look.
      // Reset across cuts and ease back to fine ripples after braking.
      const d=lastEye.distanceTo(camera.position), turn=lastView.angleTo(camera.quaternion);
      const sweep=mirror.uSweep.value;
      if(!sampled || d>16 || turn>.24)sweep.set(0,0);
      else sweep.set(Math.max(d,sweep.x*.78),Math.max(turn,sweep.y*.78));
      lastEye.copy(camera.position);
      lastView.copy(camera.quaternion);
      sampled=true;
    }
    HOLO.uTime.value = t;
    vehicles.update(t);
    HOLO.uPx.value = px;
    if (fog) {
      HOLO.uFogColor.value.copy(fog.color);
      HOLO.uFogNear.value = fog.near;
      HOLO.uFogFar.value = fog.far;
    }
  };

  const installReflections = (renderer, scene, camera) =>
    installMirror(renderer, scene, camera, mirror, water, [sea, water, parks, slab, roads], () => solid);

  setStyle('day');
  return {
    fog:{uFogColor:HOLO.uFogColor,uFogNear:HOLO.uFogNear,uFogFar:HOLO.uFogFar},
    group, field, mats, wash, sunHeight, setStyle, setSolid, setPlinth, update, installReflections, setEconomy, addGrove,
    layers: { roads, buildings, water, sea, parks },
    bounds: { x0: bx0, x1: bx1, z0: -by1, z1: -by0, cx, cz: -cy, width, depth },
  };
};

// Flat bars: a border around the plinth, corner brackets, a tick every 250 m and a north arrow.
const frameGeometry = (x0, z0, x1, z1) => {
  const pos = [], idx = [];
  const y = 1.5;
  const bar = (ax, az, bx, bz, w) => {
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
    const nx = (-dz / l) * w * 0.5, nz = (dx / l) * w * 0.5;
    const b = pos.length / 3;
    pos.push(ax + nx, y, az + nz, ax - nx, y, az - nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz);
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  };
  const o = 26; // how far outside the plinth the frame sits
  const X0 = x0 - o, X1 = x1 + o, Z0 = z0 - o, Z1 = z1 + o;
  bar(X0, Z0, X1, Z0, 4); bar(X1, Z0, X1, Z1, 4); bar(X1, Z1, X0, Z1, 4); bar(X0, Z1, X0, Z0, 4);
  const c = 150, e = 46;
  for (const [cx, cz, sx, sz] of [[X0, Z0, 1, 1], [X1, Z0, -1, 1], [X1, Z1, -1, -1], [X0, Z1, 1, -1]]) {
    bar(cx - sx * e, cz - sz * e, cx + sx * c, cz - sz * e, 12);
    bar(cx - sx * e, cz - sz * e, cx - sx * e, cz + sz * c, 12);
  }
  for (let x = Math.ceil(x0 / 250) * 250; x <= x1; x += 250) { bar(x, Z0, x, Z0 - (x % 1000 === 0 ? 46 : 24), 5); bar(x, Z1, x, Z1 + (x % 1000 === 0 ? 46 : 24), 5); }
  for (let z = Math.ceil(z0 / 250) * 250; z <= z1; z += 250) { bar(X0, z, X0 - (z % 1000 === 0 ? 46 : 24), z, 5); bar(X1, z, X1 + (z % 1000 === 0 ? 46 : 24), z, 5); }
  // north arrow on the north edge (north is -z)
  const mx = (x0 + x1) / 2, nz = Z0 - 70;
  bar(mx, nz + 50, mx, nz - 60, 8); bar(mx, nz - 60, mx - 34, nz - 10, 8); bar(mx, nz - 60, mx + 34, nz - 10, 8);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
};

const TMP_WHITE = new THREE.Color(1, 1, 1);
const TMP_GLASS = new THREE.Color(0.55, 0.68, 0.8);
const hash = (n) => {
  const s = Math.sin(n) * 43758.5453;
  return s - Math.floor(s);
};
