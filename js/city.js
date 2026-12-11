// Builds the Marina Bay city model from the baked OSM data (web/data/marina.json).
// World units are metres. Data is [x east, y north]; three.js uses (x, up, -north).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TMP_COLOR = new THREE.Color();

export const toWorld = (x, y, h = 0) => new THREE.Vector3(x, h, -y);

const ringFromFlat = (flat) => {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push(new THREE.Vector2(flat[i], flat[i + 1]));
  return pts;
};

// ---------- window texture (daylight style) ----------
const makeWindowTexture = () => {
  const size = 256, cols = 4, rows = 4; // one tile = 14 m wide, 14.4 m tall
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const d = cv.getContext('2d');
  d.fillStyle = '#ffffff';
  d.fillRect(0, 0, size, size);
  const cw = size / cols, rh = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw + cw * 0.14, y = r * rh + rh * 0.22, w = cw * 0.72, h = rh * 0.56;
      d.fillStyle = '#9fb3c8';
      d.fillRect(x, y, w, h);
      d.fillStyle = 'rgba(255,255,255,0.35)';
      d.fillRect(x, y, w * 0.35, h);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

// ---------- building geometry ----------
const TILE_W = 14;
const TILE_H = 14.4;

const buildingGeometry = (buildings, pickColor) => {
  // Two groups: walls (textured) then roofs (plain). Count first.
  let wallVerts = 0, roofIdx = 0, roofVerts = 0;
  const tris = [];
  for (const b of buildings) {
    const ring = ringFromFlat(b.p);
    wallVerts += ring.length * 4;
    let faces;
    try { faces = THREE.ShapeUtils.triangulateShape(ring, []); } catch { faces = []; }
    tris.push({ ring, faces });
    roofVerts += ring.length;
    roofIdx += faces.length * 3;
  }
  const total = wallVerts + roofVerts;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const col = new Float32Array(total * 3);
  // hologram shader inputs. edge = (metres along this wall, wall length, height above its base, wall height)
  const edge = new Float32Array(total * 4);
  const seed = new Float32Array(total);
  const wallIndexCount = (wallVerts / 4) * 6;
  const index = new Uint32Array(wallIndexCount + roofIdx);

  let v = 0, ii = 0;
  for (let bi = 0; bi < buildings.length; bi++) {
    const b = buildings[bi];
    const { ring } = tris[bi];
    const h = b.h, m = b.m || 0;
    pickColor(b, TMP_COLOR);
    const sd = hash(b.p[0] * 3.7 + b.p[1] * 9.1);
    let along = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], c = ring[(i + 1) % ring.length];
      const dx = c.x - a.x, dy = c.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      // outward normal for a CCW ring (x east, y north) is (dy, -dx); in world z = -y
      const nx = dy / len, nz = dx / len;
      const u0 = along / TILE_W, u1 = (along + len) / TILE_W;
      along += len;
      const v0 = m / TILE_H, v1 = h / TILE_H;
      const quad = [
        [a.x, m, -a.y, u0, v0, 0, 0],
        [c.x, m, -c.y, u1, v0, len, 0],
        [c.x, h, -c.y, u1, v1, len, h - m],
        [a.x, h, -a.y, u0, v1, 0, h - m],
      ];
      const base = v;
      for (const q of quad) {
        pos.set([q[0], q[1], q[2]], v * 3);
        nor.set([nx, 0, nz], v * 3);
        uv.set([q[3], q[4]], v * 2);
        col.set([TMP_COLOR.r, TMP_COLOR.g, TMP_COLOR.b], v * 3);
        edge.set([q[5], len, q[6], h - m], v * 4);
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
    const { ring, faces } = tris[bi];
    pickColor(b, TMP_COLOR);
    TMP_COLOR.multiplyScalar(0.92);
    const base = v;
    for (const p of ring) {
      pos.set([p.x, b.h, -p.y], v * 3);
      nor.set([0, 1, 0], v * 3);
      uv.set([0, 0], v * 2);
      col.set([TMP_COLOR.r, TMP_COLOR.g, TMP_COLOR.b], v * 3);
      edge.set([0, 0, b.h, b.h], v * 4);
      seed[v] = 0;
      v++;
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

// bounds: roads are cut off at the edge of the map, so none hang out past the ground
const ribbon = (roads, yBase, yBridge, bounds) => {
  const pos = [], idx = [], road = []; // road = (metres along, -1/+1 across, random phase)
  let n = 0;
  const [bx0, by0, bx1, by1] = bounds;
  for (const r of roads) for (const pts of clipLine(ringFromFlat(r.p), bx0 + r.w, by0 + r.w, bx1 - r.w, by1 - r.w)) {
    const half = r.w / 2;
    const y = r.b ? yBridge : yBase + r.w * 0.002;
    const base = pos.length / 3;
    const phase = hash(++n * 12.9898);
    let along = 0;
    for (let i = 0; i < pts.length; i++) {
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
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('road', new THREE.Float32BufferAttribute(road, 3));
  g.setIndex(idx);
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
  addPolygon(flat, top, bottom = 0) {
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
          if (bottom > 8) {
            if (top > this.hiTop[i]) this.hiTop[i] = top;
            if (!this.hiBottom[i] || bottom < this.hiBottom[i]) this.hiBottom[i] = bottom;
          } else if (top > this.data[i]) this.data[i] = top;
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

// ---------- hologram shaders ----------
// One set of uniforms drives every hologram material: time, the radar pulse and distance fog.
const HOLO = {
  uTime: { value: 0 },
  uCenter: { value: new THREE.Vector2() },
  uFogColor: { value: new THREE.Color(0x060a14) },
  uFogNear: { value: 1e6 },
  uFogFar: { value: 1e7 },
  uPx: { value: 300 },
  uBounds: { value: new THREE.Vector4(-1, -1, 1, 1) }, // x0, z0, x1, z1 of the map
  // 0 = floating tabletop hologram: see-through, dissolving at the edges. 1 = solid ground (life-size).
  uSolid: { value: 1 },
};

const HOLO_COMMON = /* glsl */ `
  uniform float uTime;
  uniform vec2 uCenter;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec3 vPos;
  varying float vDepth;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  // ring of light that sweeps out from the middle of the bay every few seconds
  float pulseAt(vec2 xz) {
    float ph = fract(length(xz - uCenter) / 2600.0 - uTime * 0.11);
    return smoothstep(0.0, 0.012, ph) * (1.0 - smoothstep(0.012, 0.11, ph));
  }
  vec3 withFog(vec3 c) { return mix(c, uFogColor, smoothstep(uFogNear, uFogFar, vDepth)); }
  uniform vec4 uBounds;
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
  float holoAlpha(float a, vec2 xz) { return mix(clamp(a, 0.0, 1.0), 1.0, uSolid) * edgeFade(xz); }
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

// Dark glass towers: lit windows, glowing corners and rooflines, and the pulse washing over them.
const HOLO_WALLS = {
  vertexShader: /* glsl */ `
    attribute vec4 edge;
    attribute float seed;
    varying vec4 vEdge;
    varying float vSeed;
    varying float vAlong;
    varying vec3 vN;
    varying vec3 vPos;
    varying float vDepth;
    void main() {
      vEdge = edge; vSeed = seed; vAlong = uv.x * 14.0; vN = normal; vPos = position;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragment: /* glsl */ `
    varying vec4 vEdge;
    varying float vSeed;
    varying float vAlong;
    varying vec3 vN;
    void main() {
      float along = vEdge.x, len = vEdge.y, hgt = vEdge.z, tall = vEdge.w;
      // how many metres one pixel covers here: keeps lines the same width at any zoom
      float px = max(length(vec2(dFdx(along), dFdy(along))), length(vec2(dFdx(hgt), dFdy(hgt)))) + 1e-5;
      // Lines are about two pixels wide, but never more than a slice of the wall they sit on:
      // on a wall only a few pixels across they thin out and dim instead of flooding it.
      float cw = min(px * 1.7, len * 0.13), rw = min(px * 2.3, tall * 0.12);
      float corner = (1.0 - smoothstep(cw * 0.3, cw, min(along, len - along))) * min(1.0, cw / (px * 1.2));
      float roof = (1.0 - smoothstep(rw * 0.3, rw, tall - hgt)) * min(1.0, rw / (px * 1.4));
      float foot = (1.0 - smoothstep(px * 0.5, px * 1.5, hgt)) * min(1.0, tall / (px * 10.0));

      // windows: 3.5 m bays and 3.6 m floors, wrapped around the whole perimeter
      vec2 cell = vec2(vAlong / 3.5, hgt / 3.6);
      vec2 id = floor(cell), f = fract(cell);
      float lit = step(0.5, hash(id + vSeed * 91.7));
      float pane = step(0.18, f.x) * step(f.x, 0.82) * step(0.22, f.y) * step(f.y, 0.78);
      // smaller than a couple of pixels: fade to the average brightness so it never shimmers
      float detail = 1.0 - smoothstep(0.55, 1.5, px);
      float win = mix(mix(0.11, 0.035, 1.0 - uSolid), lit * pane, detail);
      vec3 winCol = mix(vec3(1.0, 0.70, 0.36), vec3(0.50, 0.84, 1.0), step(0.7, hash(id * 1.7 + vSeed)));

      float key = 0.62 + 0.38 * dot(normalize(vN), normalize(vec3(0.55, 0.25, 0.8)));
      float up = clamp(hgt / 230.0, 0.0, 1.0);
      vec3 body = mix(vec3(0.014, 0.032, 0.066), vec3(0.045, 0.11, 0.19), up) * key;
      vec3 lineCol = mix(vec3(0.10, 0.70, 1.0), vec3(0.72, 0.95, 1.0), clamp(tall / 190.0, 0.0, 1.0));
      float p = pulseAt(vPos.xz);
      float line = max(corner * 0.75, roof);
      // seen from far away (a whole tower only a few pixels wide) the outlines ease off so the glass stays dark
      float far = 1.0 - mix(0.5, 0.82, 1.0 - uSolid) * smoothstep(1.2, mix(7.0, 4.5, 1.0 - uSolid), px);
      vec3 col = body + winCol * win * 0.85 + lineCol * (line * (0.7 + p * 1.6) * far + foot * 0.22 + p * 0.10);
      // glass you can see the room through; lit windows and outlines stay solid
      gl_FragColor = vec4(withFog(col), holoAlpha(0.93 + win * 0.5 + line, vPos.xz));
      #include <colorspace_fragment>
    }`,
};

const HOLO_ROOFS = /* glsl */ `
  void main() {
    float p = pulseAt(vPos.xz);
    float up = clamp(vPos.y / 230.0, 0.0, 1.0);
    vec3 col = mix(vec3(0.020, 0.045, 0.085), vec3(0.06, 0.15, 0.24), up) + vec3(0.15, 0.6, 0.9) * p * 0.16;
    gl_FragColor = vec4(withFog(col), holoAlpha(0.94, vPos.xz));
    #include <colorspace_fragment>
  }`;

const HOLO_GROUND = /* glsl */ `
  void main() {
    // 100 m survey grid, one-pixel lines at any zoom
    vec2 q = vPos.xz / 100.0;
    vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q);
    float grid = 1.0 - min(min(g.x, g.y), 1.0);
    vec2 q5 = vPos.xz / 500.0;
    vec2 g5 = abs(fract(q5 - 0.5) - 0.5) / fwidth(q5);
    float major = 1.0 - min(min(g5.x, g5.y), 1.0);
    float p = pulseAt(vPos.xz);
    float lines = grid * 0.10 + major * 0.16 + p * 0.20;
    // floating: a faint tint of dark glass with brighter grid lines, so the room shows through
    float see = 1.0 - uSolid;
    vec3 col = vec3(0.010, 0.020, 0.042) + vec3(0.10, 0.55, 0.85) * lines * (1.0 + see * 0.9);
    gl_FragColor = vec4(withFog(col), holoAlpha(0.46 + lines * 1.5, vPos.xz));
    #include <colorspace_fragment>
  }`;

const HOLO_WATER = /* glsl */ `
  void main() {
    vec2 p = vPos.xz;
    float swell = sin((p.x + p.y) * 0.018 + uTime * 0.45);
    // three wave trains at different angles, so the glints drift instead of forming a grid
    float chop = sin(p.x * 0.047 + p.y * 0.021 + uTime * 0.90) + sin(p.y * 0.055 - p.x * 0.017 - uTime * 0.70) + sin((p.x - p.y) * 0.033 + uTime * 0.55);
    float glint = smoothstep(1.5, 2.6, chop);
    float pl = pulseAt(p);
    vec3 col = vec3(0.004, 0.075, 0.16) + vec3(0.0, 0.17, 0.30) * (0.5 + 0.5 * swell)
             + vec3(0.25, 0.85, 1.0) * (glint * 0.30 + pl * 0.30);
    // on the see-through tabletop the water is calmer and dimmer, or it outshines the towers
    float see = 1.0 - uSolid;
    col = mix(col, vec3(0.004, 0.06, 0.13) + vec3(0.0, 0.10, 0.18) * (0.5 + 0.5 * swell) + vec3(0.25, 0.85, 1.0) * (glint * 0.08 + pl * 0.30), see);
    gl_FragColor = vec4(withFog(col), holoAlpha(0.42 + pl * 0.3, p));
    #include <colorspace_fragment>
  }`;

const HOLO_PARKS = /* glsl */ `
  void main() {
    float p = pulseAt(vPos.xz);
    float speck = step(0.86, hash(floor(vPos.xz / 14.0)));
    vec3 col = vec3(0.006, 0.075, 0.050) + vec3(0.10, 0.9, 0.55) * (speck * 0.10 + p * 0.20);
    gl_FragColor = vec4(withFog(col), holoAlpha(0.52 + speck * 0.3 + p * 0.3, vPos.xz));
    #include <colorspace_fragment>
  }`;

// Roads as light: white headlights flow one way, red tail lights the other.
const HOLO_ROADS = {
  vertexShader: /* glsl */ `
    attribute vec3 road;
    varying vec3 vRoad;
    varying vec3 vPos;
    varying float vDepth;
    void main() {
      vRoad = road; vPos = position;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragment: /* glsl */ `
    varying vec3 vRoad;
    void main() {
      float across = abs(vRoad.y);
      float body = 1.0 - smoothstep(0.55, 1.0, across);
      float dir = vRoad.y > 0.0 ? 1.0 : -1.0;
      float lane = 1.0 - smoothstep(0.12, 0.42, abs(across - 0.45));
      float ph = fract(vRoad.x / 150.0 - dir * uTime * 0.20 + vRoad.z);
      float car = smoothstep(0.0, 0.02, ph) * (1.0 - smoothstep(0.02, 0.15, ph));
      float ph2 = fract(vRoad.x / 95.0 - dir * uTime * 0.26 + vRoad.z * 3.7);
      car += 0.6 * smoothstep(0.0, 0.02, ph2) * (1.0 - smoothstep(0.02, 0.10, ph2));
      vec3 lamp = dir > 0.0 ? vec3(0.92, 0.96, 1.0) : vec3(1.0, 0.22, 0.14);
      // brighter on the see-through tabletop, where there is no dark ground behind the roads
      vec3 col = vec3(1.0, 0.52, 0.16) * (0.16 + 0.26 * (1.0 - uSolid)) * body + lamp * car * lane * 0.85;
      float fogK = 1.0 - smoothstep(uFogNear, uFogFar, vDepth);
      float ef = edgeFade(vPos.xz);
      gl_FragColor = vec4(col * fogK * ef * ef, 1.0);
      #include <colorspace_fragment>
    }`,
};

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

// ---------- main builder ----------
const SPECIAL = /^(Esplanade Concert Hall|Esplanade Theatre|Flower Dome|Cloud Forest)$/;

export const buildCity = (data) => {
  const group = new THREE.Group();
  group.name = 'MarinaBay';
  const [bx0, by0, bx1, by1] = data.meta.bounds;
  const width = bx1 - bx0, depth = by1 - by0;
  const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;

  // ----- daylight ("architect's model") materials
  const tex = makeWindowTexture();
  const mats = {
    walls: new THREE.MeshStandardMaterial({ vertexColors: true, map: tex, roughness: 0.82, metalness: 0.05 }),
    roofs: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    ground: new THREE.MeshStandardMaterial({ color: 0xdcd5c5, roughness: 1 }),
    base: new THREE.MeshStandardMaterial({ color: 0x46546a, roughness: 0.9, emissive: 0x2a3446, emissiveIntensity: 0.7 }),
    park: new THREE.MeshStandardMaterial({ color: 0x8fbf7a, roughness: 1 }),
    water: new THREE.MeshStandardMaterial({ color: 0x3f8fc4, roughness: 0.25, metalness: 0.1, emissive: 0x0a2a44, emissiveIntensity: 0.2 }),
    road: new THREE.MeshStandardMaterial({ color: 0xb4ada0, roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.55, emissive: 0x5fb7ff, emissiveIntensity: 0 }),
    dome: new THREE.MeshStandardMaterial({ color: 0xc9b9a3, roughness: 0.6, metalness: 0.3, flatShading: true, emissive: 0xffc27a, emissiveIntensity: 0 }),
  };

  // ----- hologram materials
  HOLO.uCenter.value.set(-350, -200); // the middle of the bay
  HOLO.uBounds.value.set(bx0, -by1, bx1, -by0);
  const holo = {
    walls: holoMaterial(HOLO_WALLS.fragment, { vertexShader: HOLO_WALLS.vertexShader }),
    roofs: holoMaterial(HOLO_ROOFS),
    ground: holoMaterial(HOLO_GROUND, { depthWrite: false }),
    base: new THREE.MeshBasicMaterial({ visible: false }), // no plinth: the hologram has no thickness
    water: holoMaterial(HOLO_WATER, { depthWrite: false }),
    park: holoMaterial(HOLO_PARKS, { depthWrite: false }),
    road: holoMaterial(HOLO_ROADS.fragment, { vertexShader: HOLO_ROADS.vertexShader, transparent: true, depthWrite: false, lightOnly: true, side: THREE.DoubleSide, polygonOffset: true }),
  };

  // Ground slab with a thin plinth so it reads as a model in AR
  const slabH = 18;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(width, slabH, depth), [mats.base, mats.base, mats.ground, mats.base, mats.base, mats.base]);
  slab.position.set(cx, -slabH / 2, -cy);
  slab.receiveShadow = true;
  slab.name = 'ground';
  group.add(slab);
  holo.ground.uniforms.uOffset.value.copy(slab.position); // the grid is drawn in city coordinates

  const sea = new THREE.Mesh(flatPolys(data.sea, 0.25), mats.water);
  const water = new THREE.Mesh(flatPolys(data.water, 0.35), mats.water);
  const parks = new THREE.Mesh(flatPolys(data.parks, 0.15), mats.park);
  for (const m of [sea, water, parks]) { m.receiveShadow = true; group.add(m); }
  sea.name = 'sea'; water.name = 'water'; parks.name = 'parks';

  const roads = new THREE.Mesh(ribbon(data.roads, 0.6, 9, data.meta.bounds), mats.road);
  roads.receiveShadow = true;
  roads.name = 'roads';
  group.add(roads);

  const regular = [], special = [];
  for (const b of data.buildings) (SPECIAL.test(b.n || '') ? special : regular).push(b);

  const pickColor = (b, out) => {
    if (b.c) {
      out.set(b.c).convertSRGBToLinear();
      out.lerp(TMP_WHITE, 0.45);
    } else {
      const k = hash(b.p[0] * 13.1 + b.p[1] * 7.7);
      out.setHSL(0.09 + k * 0.05, 0.06 + k * 0.08, 0.8 + k * 0.12).convertSRGBToLinear();
    }
    if (b.h > 120) out.lerp(TMP_GLASS, 0.35);
  };
  const bGeo = buildingGeometry(regular, pickColor);
  const buildings = new THREE.Mesh(bGeo, [mats.walls, mats.roofs]);
  buildings.castShadow = true;
  buildings.receiveShadow = true;
  buildings.name = 'buildings';
  group.add(buildings);

  // Height field for drone pathing and collisions
  const field = new HeightField(data.meta.bounds, 4);
  for (const b of data.buildings) field.addPolygon(b.p, b.h, b.m || 0);

  // Special shapes: Esplanade "durians" and the Gardens domes
  for (const b of special) {
    const mesh = specialDome(b, /Esplanade/.test(b.n) ? mats.dome : mats.glass, /Esplanade/.test(b.n));
    group.add(mesh);
  }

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
    bp.set([x / n, b.h + 4, -y / n], i * 3);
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
    frame.visible = style === 'holo' && solid;
  };
  // thickness of the plinth under the daylight model, in city metres
  const setPlinth = (h) => {
    slab.scale.y = h / slabH;
    slab.position.y = -h / 2;
  };
  const setStyle = (next) => {
    style = next;
    const h = style === 'holo';
    buildings.material = h ? [holo.walls, holo.roofs] : [mats.walls, mats.roofs];
    slab.material = h ? [holo.base, holo.base, holo.ground, holo.base, holo.base, holo.base] : [mats.base, mats.base, mats.ground, mats.base, mats.base, mats.base];
    sea.material = water.material = h ? holo.water : mats.water;
    parks.material = h ? holo.park : mats.park;
    roads.material = h ? holo.road : mats.road;
    roads.renderOrder = h ? 2 : 0;
    // hologram surfaces blend with the camera behind them, so they are drawn bottom-up and before
    // everything else that is transparent (drone glows, trails, markers)
    slab.renderOrder = h ? -6 : 0;
    sea.renderOrder = h ? -5 : 0;
    water.renderOrder = h ? -4.5 : 0;
    parks.renderOrder = h ? -4 : 0;
    buildings.renderOrder = h ? -1 : 0;
    beacons.visible = h;
    frame.visible = h && solid;
    buildings.castShadow = !h;
    mats.glass.emissiveIntensity = h ? 0.9 : 0;
    mats.glass.color.set(h ? 0x2a6c96 : 0xbfe6ff);
    mats.dome.emissiveIntensity = h ? 0.55 : 0;
    mats.dome.color.set(h ? 0x5a4a38 : 0xc9b9a3);
  };

  // per frame: animate the hologram and keep point sizes and fog in step with the view
  const update = (t, px, fog) => {
    HOLO.uTime.value = t;
    HOLO.uPx.value = px;
    if (fog) {
      HOLO.uFogColor.value.copy(fog.color);
      HOLO.uFogNear.value = fog.near;
      HOLO.uFogFar.value = fog.far;
    }
    if (style === 'day') mats.water.emissiveIntensity = 0.2 + Math.sin(t * 0.8) * 0.04;
  };

  return {
    group, field, mats, setStyle, setSolid, setPlinth, update,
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

const specialDome = (b, mat, spiky) => {
  const pts = ringFromFlat(b.p);
  // principal axis of the footprint
  let mx = 0, my = 0;
  for (const p of pts) { mx += p.x; my += p.y; }
  mx /= pts.length; my /= pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of pts) { const dx = p.x - mx, dy = p.y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const p of pts) {
    const dx = p.x - mx, dy = p.y - my;
    const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
    a0 = Math.min(a0, u); a1 = Math.max(a1, u); b0 = Math.min(b0, v); b1 = Math.max(b1, v);
  }
  const ra = (a1 - a0) / 2, rb = (b1 - b0) / 2;
  const cu = (a0 + a1) / 2, cv = (b0 + b1) / 2;
  const cxw = mx + cu * ca - cv * sa, cyw = my + cu * sa + cv * ca;
  const geo = spiky
    ? new THREE.IcosahedronGeometry(1, 3)
    : new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2);
  if (spiky) {
    // keep the top hemisphere and push vertices out to make the faceted shell
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i);
      if (y < 0) y = 0;
      const k = 1 + (Math.sin(i * 12.9898) * 0.5 + 0.5) * 0.08;
      p.setXYZ(i, p.getX(i) * k, y * k, p.getZ(i) * k);
    }
    geo.computeVertexNormals();
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(ra * 0.98, spiky ? b.h * 1.1 : b.h * 1.25, rb * 0.98);
  mesh.position.set(cxw, 0, -cyw);
  mesh.rotation.y = ang;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = b.n;
  return mesh;
};
