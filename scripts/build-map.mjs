// Turns raw OpenStreetMap extracts (raw/osm.json, raw/osm2.json) into a compact
// local-metre scene description at web/data/marina.json.
//
// Usage: node scripts/build-map.mjs
// Re-fetch raw data with the Overpass queries in raw/q.txt and raw/q2.txt.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const BBOX = { s: 1.2715, n: 1.2965, w: 103.8455, e: 103.8735 };
const LAT0 = 1.284;
const LON0 = 103.8595;
const MX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const MY = 110574;

const toXY = (lat, lon) => [(lon - LON0) * MX, (lat - LAT0) * MY];
const CLIP = {
  x0: (BBOX.w - LON0) * MX,
  x1: (BBOX.e - LON0) * MX,
  y0: (BBOX.s - LAT0) * MY,
  y1: (BBOX.n - LAT0) * MY,
};

const raw = [
  ...JSON.parse(readFileSync('raw/osm.json', 'utf8')).elements,
  ...JSON.parse(readFileSync('raw/osm2.json', 'utf8')).elements,
];
const nodes = new Map();
const ways = new Map();
const rels = [];
for (const e of raw) {
  if (e.type === 'node') nodes.set(e.id, e);
  else if (e.type === 'way') ways.set(e.id, { ...(ways.get(e.id) || {}), ...e });
  else if (e.type === 'relation') rels.push(e);
}

const wayCoords = (w) =>
  w.nodes.map((id) => nodes.get(id)).filter(Boolean).map((n) => toXY(n.lat, n.lon));

// ---------- geometry helpers ----------
const signedArea = (r) => {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
};
const centroid = (r) => {
  let x = 0, y = 0;
  for (const p of r) { x += p[0]; y += p[1]; }
  return [x / r.length, y / r.length];
};
const pointInRing = (p, r) => {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const openRing = (r) => {
  const a = r[0], b = r[r.length - 1];
  return a && b && a[0] === b[0] && a[1] === b[1] ? r.slice(0, -1) : r;
};

// Sutherland–Hodgman against the axis-aligned clip box
const clipRing = (ring) => {
  const edges = [
    [(p) => p[0] >= CLIP.x0, (a, b) => lerpX(a, b, CLIP.x0)],
    [(p) => p[0] <= CLIP.x1, (a, b) => lerpX(a, b, CLIP.x1)],
    [(p) => p[1] >= CLIP.y0, (a, b) => lerpY(a, b, CLIP.y0)],
    [(p) => p[1] <= CLIP.y1, (a, b) => lerpY(a, b, CLIP.y1)],
  ];
  let out = ring;
  for (const [inside, cut] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i], prev = input[(i + input.length - 1) % input.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cut(prev, cur));
    }
    if (!out.length) break;
  }
  return out;
};
const lerpX = (a, b, x) => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];
const lerpY = (a, b, y) => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];

// Ramer–Douglas–Peucker to keep the payload small
const simplify = (pts, tol) => {
  if (pts.length < 4) return pts;
  const sq = tol * tol;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / len));
      const ex = ax + t * dx - pts[i][0], ey = ay + t * dy - pts[i][1];
      const d = ex * ex + ey * ey;
      if (d > max) { max = d; idx = i; }
    }
    if (max > sq) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
};

// Join way segments of a multipolygon into closed rings
const joinRings = (wayList) => {
  const segs = wayList.map((w) => w.nodes.slice()).filter((s) => s.length > 1);
  const rings = [];
  while (segs.length) {
    let cur = segs.shift();
    let guard = 0;
    while (cur[0] !== cur[cur.length - 1] && guard++ < 1000) {
      const end = cur[cur.length - 1];
      const i = segs.findIndex((s) => s[0] === end || s[s.length - 1] === end);
      if (i < 0) break;
      let s = segs.splice(i, 1)[0];
      if (s[0] !== end) s = s.reverse();
      cur = cur.concat(s.slice(1));
    }
    if (cur[0] === cur[cur.length - 1]) rings.push(cur);
  }
  return rings.map((ids) => ids.map((id) => nodes.get(id)).filter(Boolean).map((n) => toXY(n.lat, n.lon)));
};

const q = (v) => Math.round(v * 10) / 10;
const flat = (ring) => ring.flatMap(([x, y]) => [q(x), q(y)]);
const inBox = ([x, y]) => x > CLIP.x0 && x < CLIP.x1 && y > CLIP.y0 && y < CLIP.y1;

// ---------- buildings ----------
const parseLen = (v) => {
  if (!v) return NaN;
  const m = String(v).match(/-?[\d.]+/);
  return m ? parseFloat(m[0]) : NaN;
};
const LEVEL_H = 3.6;
const heightOf = (t, area) => {
  let h = parseLen(t.height);
  if (!(h > 1)) {
    const lv = parseLen(t['building:levels']);
    h = lv > 0 ? lv * LEVEL_H + 2 : NaN;
  }
  if (!(h > 1)) h = area > 4000 ? 18 : area > 800 ? 14 : 9;
  let mh = parseLen(t.min_height);
  if (!(mh > 0)) {
    const ml = parseLen(t['building:min_level']);
    mh = ml > 0 ? ml * LEVEL_H : 0;
  }
  if (mh >= h) mh = 0;
  return [h, mh];
};
const colourOf = (t) => {
  const c = t['building:colour'] || t.colour;
  return c && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : undefined;
};

const SKIP_NAMES = /^Singapore Flyer$|ArtScience Museum/i;
const candidates = [];
const pushBuilding = (rings, t, isPart, osmId) => {
  for (const r0 of rings) {
    let r = openRing(r0);
    if (r.length < 3) continue;
    const c = centroid(r);
    if (!inBox(c)) continue;
    const area = Math.abs(signedArea(r));
    if (area < 12) continue;
    if (signedArea(r) < 0) r = r.slice().reverse(); // CCW in x-east / y-north
    r = simplify(r.concat([r[0]]), 0.4).slice(0, -1);
    if (r.length < 3) continue;
    const [h, mh] = heightOf(t, area);
    candidates.push({ r, c, area, h, mh, col: colourOf(t), name: t.name, isPart, osmId });
  }
};

for (const w of ways.values()) {
  const t = w.tags || {};
  const isPart = !!t['building:part'] && t['building:part'] !== 'no';
  if (!(t.building || isPart)) continue;
  if (!w.nodes || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
  if (t.building === 'roof' && !isPart) {
    t.min_height = t.min_height || '6';
  }
  if (SKIP_NAMES.test(t.name || '')) continue;
  if (t.location === 'underground' || parseLen(t.layer) < 0) continue;
  pushBuilding([wayCoords(w)], t, isPart, w.id);
}
for (const r of rels) {
  const t = r.tags || {};
  if (t.type !== 'multipolygon' || !t.building) continue;
  if (SKIP_NAMES.test(t.name || '')) continue;
  const outers = r.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => ways.get(m.ref)).filter(Boolean);
  pushBuilding(joinRings(outers), t, false, r.id);
}

// Drop outlines whose footprint is described by building:parts
const parts = candidates.filter((b) => b.isPart);
const buildings = candidates.filter((b) => {
  if (b.isPart) return true;
  return !parts.some((p) => p.area < b.area * 1.05 && pointInRing(p.c, b.r));
});

// ArtScience Museum parts are skipped too; we model the lotus by hand.
const artScienceRel = rels.find((r) => /ArtScience/.test(r.tags?.name || ''));
const artScienceOutline = artScienceRel
  ? joinRings(artScienceRel.members.filter((m) => m.role === 'outline').map((m) => ways.get(m.ref)).filter(Boolean))[0]
  : null;
const finalBuildings = artScienceOutline
  ? buildings.filter((b) => !pointInRing(b.c, artScienceOutline))
  : buildings;

// ---------- water / parks / roads ----------
const areaFeatures = (pred, tol = 1.5) => {
  const out = [];
  const add = (rings) => {
    for (let r of rings) {
      r = openRing(r);
      if (r.length < 3) continue;
      r = clipRing(r);
      if (r.length < 3 || Math.abs(signedArea(r)) < 40) continue;
      if (signedArea(r) < 0) r = r.reverse();
      r = simplify(r.concat([r[0]]), tol).slice(0, -1);
      if (r.length >= 3) out.push(flat(r));
    }
  };
  for (const w of ways.values()) {
    if (!w.tags || !pred(w.tags)) continue;
    if (w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
    add([wayCoords(w)]);
  }
  for (const r of rels) {
    if (!r.tags || !pred(r.tags)) continue;
    const outers = r.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => ways.get(m.ref)).filter(Boolean);
    add(joinRings(outers));
  }
  return out;
};

const water = areaFeatures((t) => t.natural === 'water' || t.waterway === 'riverbank');
const parks = areaFeatures((t) => ['park', 'garden'].includes(t.leisure) && !/East Coast/.test(t.name || ''), 2);

// Sea: coastline has land on the left, so walking it west -> east puts the sea
// to the south. Close the chain around the southern edge of a large box.
const coast = joinOpen([...ways.values()].filter((w) => w.tags?.natural === 'coastline' && w.nodes[0] !== w.nodes[w.nodes.length - 1]));
function joinOpen(list) {
  const segs = list.map((w) => w.nodes.slice());
  let best = [];
  while (segs.length) {
    let cur = segs.shift();
    let grew = true;
    while (grew) {
      grew = false;
      const i = segs.findIndex((s) => s[0] === cur[cur.length - 1]);
      if (i >= 0) { cur = cur.concat(segs.splice(i, 1)[0].slice(1)); grew = true; }
      const j = segs.findIndex((s) => s[s.length - 1] === cur[0]);
      if (j >= 0) { cur = segs.splice(j, 1)[0].concat(cur.slice(1)); grew = true; }
    }
    if (cur.length > best.length) best = cur;
  }
  return best.map((id) => nodes.get(id)).filter(Boolean).map((n) => toXY(n.lat, n.lon));
}
const sea = [];
if (coast.length > 2) {
  const far = 6000;
  const ring = coast.concat([[far, coast[coast.length - 1][1]], [far, -far], [-far, -far], [-far, coast[0][1]]]);
  let r = clipRing(ring.reverse());
  if (signedArea(r) < 0) r = r.reverse();
  sea.push(flat(simplify(r.concat([r[0]]), 1.5).slice(0, -1)));
}

const ROAD_W = { motorway: 22, trunk: 18, primary: 14, secondary: 11, tertiary: 9, motorway_link: 8, trunk_link: 8 };
const roads = [];
for (const w of ways.values()) {
  const t = w.tags || {};
  if (!ROAD_W[t.highway] || t.tunnel === 'yes' || t.layer < 0) continue;
  const pts = simplify(wayCoords(w), 1.5);
  if (!pts.some(inBox)) continue;
  roads.push({ w: ROAD_W[t.highway], b: t.bridge === 'yes' ? 1 : 0, p: flat(pts) });
}

// ---------- landmarks ----------
const named = (re, kind = 'way') => [...(kind === 'way' ? ways.values() : rels)].find((e) => re.test(e.tags?.name || ''));
const wayCentroid = (w) => (w ? centroid(openRing(wayCoords(w))).map(q) : null);
const pathOf = (re) => {
  const segs = [...ways.values()].filter((w) => re.test(w.tags?.name || '') && w.tags?.highway);
  return segs.length ? flat(joinOpen(segs)) : null;
};
const supertreeGarden = named(/^Supertree Grove$/);
const flyer = [...ways.values()].find((w) => w.tags?.attraction === 'big_wheel') || named(/^Singapore Flyer$/);
const skyway = [...ways.values()].find((w) => /OCBC_Skyway/.test(w.tags?.image || ''));

// OSM draws the Flyer's wheel as a row of tall slabs (building:part slices with min_height).
// Extruded they make a solid disc, so drop them: the app builds the wheel itself, and
// keeps the direction of the row so its wheel faces the same way.
const flyerXY = wayCentroid(flyer);
let flyerAngle = 0.55;
let cityBuildings = finalBuildings;
if (flyerXY) {
  const near = (b) => Math.hypot(b.c[0] - flyerXY[0], b.c[1] - flyerXY[1]) < 90 && b.h > 100;
  const slabs = finalBuildings.filter(near);
  if (slabs.length > 4) {
    const a = slabs.reduce((m, b) => (b.c[0] < m.c[0] ? b : m)), z = slabs.reduce((m, b) => (b.c[0] > m.c[0] ? b : m));
    flyerAngle = Math.atan2(z.c[1] - a.c[1], z.c[0] - a.c[0]);
    cityBuildings = finalBuildings.filter((b) => !near(b));
  }
}

const landmarks = {
  flyerAngle: Math.round(flyerAngle * 1000) / 1000,
  flyer: flyerXY,
  supertreeGrove: supertreeGarden ? flat(simplify(openRing(wayCoords(supertreeGarden)), 2)) : null,
  skyway: skyway ? flat(wayCoords(skyway)) : null,
  helix: pathOf(/^The Helix$/),
  merlion: toXY(1.28686, 103.85445).map(q),
  artScience: artScienceOutline ? centroid(openRing(artScienceOutline)).map(q) : toXY(1.28628, 103.85929).map(q),
  barrage: wayCentroid(named(/Marina Barrage Pump House/)),
};

const labels = [
  ['Marina Bay Sands', 1.28393, 103.86077],
  ['ArtScience Museum', 1.28628, 103.85929],
  ['Singapore Flyer', 1.28928, 103.86311],
  ['Gardens by the Bay', 1.28158, 103.86396],
  ['Esplanade', 1.28977, 103.85567],
  ['Merlion', 1.28686, 103.85445],
  ['Raffles Place', 1.28406, 103.85133],
  ['Marina Barrage', 1.28064, 103.87092],
  ['Helix Bridge', 1.28762, 103.86037],
  ['MBFC', 1.27958, 103.85434],
].map(([n, la, lo]) => ({ n, p: toXY(la, lo).map(q) }));

const out = {
  meta: {
    source: '© OpenStreetMap contributors (ODbL)',
    origin: { lat: LAT0, lon: LON0 },
    bounds: [q(CLIP.x0), q(CLIP.y0), q(CLIP.x1), q(CLIP.y1)],
    generated: new Date().toISOString().slice(0, 10),
  },
  buildings: cityBuildings.map((b) => {
    const o = { h: q(b.h), p: flat(b.r) };
    if (b.mh) o.m = q(b.mh);
    if (b.col) o.c = b.col;
    if (b.name) o.n = b.name;
    return o;
  }),
  water,
  sea,
  parks,
  roads,
  landmarks,
  labels,
};

mkdirSync('web/data', { recursive: true });
const json = JSON.stringify(out);
writeFileSync('web/data/marina.json', json);
console.log(
  `buildings=${out.buildings.length} water=${water.length} sea=${sea.length} parks=${parks.length} roads=${roads.length} size=${(json.length / 1024).toFixed(0)}KB`,
);
console.log('landmarks', Object.fromEntries(Object.entries(landmarks).map(([k, v]) => [k, v && (v.length > 4 ? `${v.length / 2} pts` : v)])));
