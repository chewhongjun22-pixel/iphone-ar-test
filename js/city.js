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

// ---------- window textures ----------
const makeWindowTextures = () => {
  const size = 256;
  const cols = 4; // windows across one texture tile (tile = 14 m wide)
  const rows = 4; // floors per tile (tile = 14.4 m tall)

  const day = document.createElement('canvas');
  day.width = day.height = size;
  const d = day.getContext('2d');
  d.fillStyle = '#ffffff';
  d.fillRect(0, 0, size, size);
  const night = document.createElement('canvas');
  night.width = night.height = size;
  const n = night.getContext('2d');
  n.fillStyle = '#000';
  n.fillRect(0, 0, size, size);

  const cw = size / cols, rh = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw + cw * 0.14, y = r * rh + rh * 0.22, w = cw * 0.72, h = rh * 0.56;
      d.fillStyle = '#9fb3c8';
      d.fillRect(x, y, w, h);
      d.fillStyle = 'rgba(255,255,255,0.35)';
      d.fillRect(x, y, w * 0.35, h);
      const lit = Math.random();
      if (lit > 0.55) {
        const warm = Math.random() > 0.3;
        n.fillStyle = warm ? `hsl(${38 + Math.random() * 12}, 90%, ${55 + Math.random() * 20}%)` : `hsl(200, 70%, ${70 + Math.random() * 15}%)`;
        n.globalAlpha = 0.55 + Math.random() * 0.45;
        n.fillRect(x, y, w, h);
        n.globalAlpha = 1;
      }
    }
  }
  const mk = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { day: mk(day, true), night: mk(night, true) };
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
  const wallIndexCount = (wallVerts / 4) * 6;
  const index = new Uint32Array(wallIndexCount + roofIdx);

  let v = 0, ii = 0;
  for (let bi = 0; bi < buildings.length; bi++) {
    const b = buildings[bi];
    const { ring } = tris[bi];
    const h = b.h, m = b.m || 0;
    pickColor(b, TMP_COLOR);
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
        [a.x, m, -a.y, u0, v0],
        [c.x, m, -c.y, u1, v0],
        [c.x, h, -c.y, u1, v1],
        [a.x, h, -a.y, u0, v1],
      ];
      const base = v;
      for (const q of quad) {
        pos.set([q[0], q[1], q[2]], v * 3);
        nor.set([nx, 0, nz], v * 3);
        uv.set([q[3], q[4]], v * 2);
        col.set([TMP_COLOR.r, TMP_COLOR.g, TMP_COLOR.b], v * 3);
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

const ribbon = (roads, yBase, yBridge) => {
  const pos = [], idx = [];
  for (const r of roads) {
    const pts = ringFromFlat(r.p);
    if (pts.length < 2) continue;
    const half = r.w / 2;
    const y = r.b ? yBridge : yBase + r.w * 0.002;
    const base = pos.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next.x - prev.x, dy = next.y - prev.y;
      const l = Math.hypot(dx, dy) || 1;
      dx /= l; dy /= l;
      const nx = -dy * half, ny = dx * half;
      pos.push(pts[i].x + nx, y, -(pts[i].y + ny), pts[i].x - nx, y, -(pts[i].y - ny));
      if (i > 0) {
        const a = base + (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // force up-facing normals regardless of winding
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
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
  }
  addPolygon(flat, top) {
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
          if (top > this.data[i]) this.data[i] = top;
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
  // world coords (x, z) -> top height in metres
  at(x, z) {
    const gx = Math.floor((x - this.x0) / this.cell);
    const gy = Math.floor((-z - this.y0) / this.cell);
    if (gx < 0 || gy < 0 || gx >= this.w || gy >= this.h) return 0;
    return this.data[gy * this.w + gx];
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

// ---------- main builder ----------
const SPECIAL = /^(Esplanade Concert Hall|Esplanade Theatre|Flower Dome|Cloud Forest)$/;

export const buildCity = (data) => {
  const group = new THREE.Group();
  group.name = 'MarinaBay';
  const [bx0, by0, bx1, by1] = data.meta.bounds;
  const width = bx1 - bx0, depth = by1 - by0;
  const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;

  const tex = makeWindowTextures();
  const mats = {
    walls: new THREE.MeshStandardMaterial({
      vertexColors: true, map: tex.day, emissiveMap: tex.night, emissive: 0xffffff, emissiveIntensity: 0,
      roughness: 0.82, metalness: 0.05,
    }),
    roofs: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    ground: new THREE.MeshStandardMaterial({ color: 0xdcd5c5, roughness: 1 }),
    base: new THREE.MeshStandardMaterial({ color: 0x2a3446, roughness: 0.9 }),
    park: new THREE.MeshStandardMaterial({ color: 0x8fbf7a, roughness: 1 }),
    water: new THREE.MeshStandardMaterial({ color: 0x3f8fc4, roughness: 0.25, metalness: 0.1, emissive: 0x0a2a44, emissiveIntensity: 0.2 }),
    road: new THREE.MeshStandardMaterial({ color: 0xb4ada0, roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.55, emissive: 0x5fb7ff, emissiveIntensity: 0 }),
    dome: new THREE.MeshStandardMaterial({ color: 0xc9b9a3, roughness: 0.6, metalness: 0.3, flatShading: true, emissive: 0xffc27a, emissiveIntensity: 0 }),
  };

  // Ground slab with a thin plinth so it reads as a model in AR
  const slabH = 18;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(width, slabH, depth), [mats.base, mats.base, mats.ground, mats.base, mats.base, mats.base]);
  slab.position.set(cx, -slabH / 2, -cy);
  slab.receiveShadow = true;
  slab.name = 'ground';
  group.add(slab);

  const sea = new THREE.Mesh(flatPolys(data.sea, 0.25), mats.water);
  const water = new THREE.Mesh(flatPolys(data.water, 0.35), mats.water);
  const parks = new THREE.Mesh(flatPolys(data.parks, 0.15), mats.park);
  for (const m of [sea, water, parks]) { m.receiveShadow = true; group.add(m); }
  sea.name = 'sea'; water.name = 'water'; parks.name = 'parks';

  const roads = new THREE.Mesh(ribbon(data.roads, 0.6, 9), mats.road);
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

  // Height field for drone pathing
  const field = new HeightField(data.meta.bounds, 4);
  for (const b of data.buildings) field.addPolygon(b.p, b.h);

  // Special shapes: Esplanade "durians" and the Gardens domes
  for (const b of special) {
    const mesh = specialDome(b, /Esplanade/.test(b.n) ? mats.dome : mats.glass, /Esplanade/.test(b.n));
    group.add(mesh);
  }

  const setNight = (night) => {
    mats.walls.emissiveIntensity = night ? 0.95 : 0;
    mats.walls.color.setScalar(night ? 0.42 : 1);
    mats.roofs.color.setScalar(night ? 0.35 : 1);
    mats.ground.color.set(night ? 0x3b3f4a : 0xdcd5c5);
    mats.park.color.set(night ? 0x2f4a32 : 0x8fbf7a);
    mats.water.color.set(night ? 0x0f2b45 : 0x3f8fc4);
    mats.water.emissiveIntensity = night ? 0.6 : 0.2;
    mats.road.color.set(night ? 0x8a7a5c : 0xb4ada0);
    mats.road.emissive.set(night ? 0x3a2a10 : 0x000000);
    mats.glass.emissiveIntensity = night ? 0.7 : 0;
    mats.dome.emissiveIntensity = night ? 0.45 : 0;
  };

  return {
    group, field, mats, setNight,
    layers: { roads, buildings, water, sea, parks },
    bounds: { x0: bx0, x1: bx1, z0: -by1, z1: -by0, cx, cz: -cy, width, depth },
  };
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
