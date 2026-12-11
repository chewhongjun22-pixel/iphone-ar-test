// Hand-built landmark models placed at their OSM positions.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toWorld } from './city.js';

const flatToPoints = (flat, y = 0) => {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push(toWorld(flat[i], flat[i + 1], y));
  return out;
};

const rand = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

export const buildLandmarks = (data, field) => {
  const group = new THREE.Group();
  group.name = 'Landmarks';
  const L = data.landmarks;
  const anchors = {};
  const updaters = [];
  const nightHooks = [];

  const white = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.5, metalness: 0.1 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc8ced6, roughness: 0.35, metalness: 0.7 });

  // ---------- Singapore Flyer ----------
  if (L.flyer) {
    const flyer = new THREE.Group();
    flyer.name = 'Singapore Flyer';
    const R = 75, hub = 90;
    const wheel = new THREE.Group();
    const ringMat = new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.3, metalness: 0.6, emissive: 0x66ccff, emissiveIntensity: 0 });
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(R, 1.6, 8, 96), ringMat));
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(R - 5, 0.8, 6, 96), ringMat));
    const spokeGeo = [];
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const s = new THREE.CylinderGeometry(0.25, 0.25, R, 4);
      s.translate(0, R / 2, 0);
      s.rotateZ(a);
      spokeGeo.push(s);
    }
    wheel.add(new THREE.Mesh(mergeGeometries(spokeGeo), steel));
    const capsules = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(2.6, 6, 4, 8).rotateZ(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xdff4ff, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.85, emissive: 0xaee6ff, emissiveIntensity: 0 }),
      28,
    );
    wheel.add(capsules);
    wheel.position.y = hub;
    flyer.add(wheel);
    // A-frame legs and terminal
    const legGeo = new THREE.CylinderGeometry(1.4, 2.2, hub + 4, 8);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, steel);
      leg.position.set(sx * 22, hub / 2, sz * 8);
      leg.rotation.z = -sx * 0.24;
      leg.rotation.x = sz * 0.09;
      flyer.add(leg);
    }
    const terminal = new THREE.Mesh(new THREE.BoxGeometry(110, 12, 40), white);
    terminal.position.set(0, 6, 0);
    flyer.add(terminal);
    const p = toWorld(L.flyer[0], L.flyer[1]);
    flyer.position.copy(p);
    flyer.rotation.y = L.flyerAngle ?? 0.55; // same plane as the real wheel
    flyer.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
    group.add(flyer);
    anchors.flyer = p.clone().setY(hub);
    field.addDisc(L.flyer[0], L.flyer[1], 30, hub + R + 2);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    updaters.push((t) => {
      const spin = t * 0.01;
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2 + spin;
        pos.set(Math.cos(a) * (R + 4.5), Math.sin(a) * (R + 4.5), 0);
        m.compose(pos, q, one);
        capsules.setMatrixAt(i, m);
      }
      capsules.instanceMatrix.needsUpdate = true;
      wheel.children[0].rotation.z = wheel.children[1].rotation.z = wheel.children[2].rotation.z = spin;
    });
    nightHooks.push((n) => {
      ringMat.emissiveIntensity = n ? 1.4 : 0;
      capsules.material.emissiveIntensity = n ? 0.9 : 0;
    });
  }

  // ---------- Supertree Grove + OCBC Skyway ----------
  if (L.supertreeGrove) {
    const ring = flatToPoints(L.supertreeGrove);
    const center = ring.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / ring.length);
    anchors.supertrees = center.clone().setY(40);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4f7a, roughness: 0.7, emissive: 0xb24bff, emissiveIntensity: 0 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x8a5ea8, roughness: 0.6, side: THREE.DoubleSide, emissive: 0xff4fd8, emissiveIntensity: 0 });
    const r = rand(42);
    const trees = [];
    // Place trees inside the grove polygon (rejection sampling)
    const inside = (x, z) => {
      let c = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
      }
      return c;
    };
    let tries = 0;
    while (trees.length < 12 && tries++ < 4000) {
      const x = center.x + (r() - 0.5) * 220, z = center.z + (r() - 0.5) * 220;
      if (!inside(x, z) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 24)) continue;
      trees.push({ x, z, h: trees.length < 2 ? 50 : 25 + r() * 16 });
    }
    // Two tallest at the centre, like the real grove
    trees.sort((a, b) => Math.hypot(a.x - center.x, a.z - center.z) - Math.hypot(b.x - center.x, b.z - center.z));
    trees.forEach((t, i) => { t.h = i < 1 ? 50 : 25 + ((i * 37) % 17); });
    const trunkGeos = [], canopyGeos = [];
    for (const t of trees) {
      const trunk = new THREE.CylinderGeometry(1.4, 3.2, t.h * 0.82, 10, 1, true);
      trunk.translate(t.x, (t.h * 0.82) / 2, t.z);
      trunkGeos.push(trunk);
      const canopy = new THREE.CylinderGeometry(t.h * 0.36, 1.4, t.h * 0.22, 18, 1, true);
      canopy.translate(t.x, t.h * 0.89, t.z);
      canopyGeos.push(canopy);
      field.addDisc(t.x, -t.z, t.h * 0.36, t.h);
    }
    const trunks = new THREE.Mesh(mergeGeometries(trunkGeos), trunkMat);
    const canopies = new THREE.Mesh(mergeGeometries(canopyGeos), canopyMat);
    trunks.castShadow = canopies.castShadow = true;
    group.add(trunks, canopies);
    nightHooks.push((n) => {
      trunkMat.emissiveIntensity = n ? 0.6 : 0;
      canopyMat.emissiveIntensity = n ? 0.9 : 0;
    });
    updaters.push((t, _dt, night) => {
      if (!night) return;
      const k = 0.5 + 0.5 * Math.sin(t * 1.3);
      canopyMat.emissive.setHSL(0.83 - k * 0.25, 1, 0.55);
    });
    if (L.skyway) {
      const pts = flatToPoints(L.skyway, 22);
      const curve = new THREE.CatmullRomCurve3(pts);
      const walk = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, 1.2, 6), steel);
      group.add(walk);
    }
  }

  // ---------- Helix Bridge ----------
  if (L.helix) {
    const path = flatToPoints(L.helix, 8);
    const a = path[0], b = path[path.length - 1];
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    dir.normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const helixMat = new THREE.MeshStandardMaterial({ color: 0xe8eef4, roughness: 0.25, metalness: 0.8, emissive: 0xff2d55, emissiveIntensity: 0 });
    const tubes = [];
    for (const phase of [0, Math.PI]) {
      const pts = [];
      const turns = len / 22;
      for (let i = 0; i <= 240; i++) {
        const t = i / 240;
        const ang = t * turns * Math.PI * 2 + phase;
        const base = a.clone().addScaledVector(dir, t * len);
        base.addScaledVector(side, Math.cos(ang) * 6);
        base.y += Math.sin(ang) * 6;
        pts.push(base);
      }
      tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 400, 0.5, 5));
    }
    const deck = new THREE.BoxGeometry(len, 0.8, 6);
    deck.rotateY(-Math.atan2(dir.z, dir.x));
    deck.translate((a.x + b.x) / 2, 6, (a.z + b.z) / 2);
    group.add(new THREE.Mesh(mergeGeometries(tubes), helixMat));
    group.add(new THREE.Mesh(deck, white));
    anchors.helix = a.clone().lerp(b, 0.5);
    anchors.helixA = a.clone();
    anchors.helixB = b.clone();
    nightHooks.push((n) => { helixMat.emissiveIntensity = n ? 0.9 : 0; });
    updaters.push((t, _dt, night) => {
      if (night) helixMat.emissive.setHSL((t * 0.05) % 1, 0.9, 0.5);
    });
  }

  // ---------- ArtScience Museum (lotus) ----------
  if (L.artScience) {
    const lotus = new THREE.Group();
    const petalMat = new THREE.MeshStandardMaterial({ color: 0xf7f6f2, roughness: 0.35, metalness: 0.15, emissive: 0xffffff, emissiveIntensity: 0 });
    const petals = [];
    const lengths = [62, 55, 50, 44, 40, 38, 40, 44, 50, 55];
    lengths.forEach((l, i) => {
      const g = new THREE.CylinderGeometry(0.6, 9, l, 12, 6);
      // bend the petal outward
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const y = p.getY(k) + l / 2;
        const t = y / l;
        p.setX(k, p.getX(k) + t * t * l * 0.35);
        p.setY(k, y);
      }
      g.computeVertexNormals();
      g.rotateZ(-0.12);
      g.rotateY((i / lengths.length) * Math.PI * 1.25 - Math.PI * 0.62);
      petals.push(g);
    });
    const body = new THREE.SphereGeometry(18, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    body.scale(1.3, 1.1, 1);
    petals.push(body);
    const mesh = new THREE.Mesh(mergeGeometries(petals.map((g) => g.toNonIndexed())), petalMat);
    mesh.castShadow = true;
    lotus.add(mesh);
    const p = toWorld(L.artScience[0], L.artScience[1]);
    lotus.position.copy(p);
    lotus.rotation.y = -0.6;
    group.add(lotus);
    anchors.artScience = p.clone().setY(30);
    field.addDisc(L.artScience[0], L.artScience[1], 40, 62);
    nightHooks.push((n) => { petalMat.emissiveIntensity = n ? 0.25 : 0; });
  }

  // ---------- Merlion ----------
  if (L.merlion) {
    const merlion = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.7 });
    const S = 1.6; // slightly exaggerated so it reads at city scale
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(5 * S, 6 * S, 3 * S, 16), stone);
    plinth.position.y = 1.5 * S;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(2.4 * S, 6 * S, 6, 12), stone);
    body.position.set(0, 7 * S, 0);
    body.rotation.z = 0.25;
    const head = new THREE.Mesh(new THREE.SphereGeometry(2.9 * S, 16, 12), stone);
    head.position.set(1.2 * S, 11.5 * S, 0);
    const mane = new THREE.Mesh(new THREE.TorusGeometry(2.8 * S, 1 * S, 8, 16), stone);
    mane.position.copy(head.position);
    mane.rotation.y = Math.PI / 2;
    const tail = new THREE.Mesh(new THREE.ConeGeometry(2 * S, 6 * S, 10), stone);
    tail.position.set(-2.2 * S, 3.6 * S, 0);
    tail.rotation.z = 2.4;
    merlion.add(plinth, body, head, mane, tail);
    // water jet particles
    const N = 120;
    const jetGeo = new THREE.BufferGeometry();
    const jp = new Float32Array(N * 3);
    jetGeo.setAttribute('position', new THREE.BufferAttribute(jp, 3));
    const jet = new THREE.Points(jetGeo, new THREE.PointsMaterial({ color: 0xcfefff, size: 1.6, transparent: true, opacity: 0.8, depthWrite: false }));
    // point size is in world units and ignores the parent's scale, so track it by hand
    // (otherwise the spray becomes giant squares when the city is shrunk to a tabletop)
    const jetScale = new THREE.Vector3();
    jet.onBeforeRender = () => { jet.material.size = 1.6 * jet.getWorldScale(jetScale).x; };
    jet.frustumCulled = false;
    merlion.add(jet);
    const p = toWorld(L.merlion[0], L.merlion[1]);
    merlion.position.copy(p);
    merlion.rotation.y = 0.15; // faces east across the bay
    merlion.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    group.add(merlion);
    anchors.merlion = p.clone().setY(12);
    const seeds = Array.from({ length: N }, (_, i) => i / N);
    updaters.push((t) => {
      for (let i = 0; i < N; i++) {
        const k = (seeds[i] + t * 0.6) % 1;
        const vx = 14 * S, vy = 4 * S;
        jp[i * 3] = (3.8 * S) + vx * k + Math.sin(i) * 0.3;
        jp[i * 3 + 1] = 11.5 * S + vy * k - 18 * S * k * k;
        jp[i * 3 + 2] = Math.cos(i * 1.7) * 0.4;
      }
      jetGeo.attributes.position.needsUpdate = true;
    });
  }

  // ---------- Marina Bay Sands: SkyPark accent strip ----------
  const mbs = data.buildings.find((b) => b.n === 'SkyPark');
  if (mbs) {
    let x = 0, y = 0;
    for (let i = 0; i < mbs.p.length; i += 2) { x += mbs.p[i]; y += mbs.p[i + 1]; }
    const n = mbs.p.length / 2;
    anchors.skypark = toWorld(x / n, y / n, mbs.h + 2);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const beams = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const g = new THREE.CylinderGeometry(0.6, 6, 700, 8, 1, true);
      g.translate(0, 350, 0);
      const beam = new THREE.Mesh(g, beamMat);
      beam.position.copy(anchors.skypark).add(new THREE.Vector3((i - 2.5) * 30, 0, 0));
      beams.add(beam);
    }
    beams.visible = false;
    group.add(beams);
    nightHooks.push((nt) => { beams.visible = nt; beamMat.opacity = nt ? 0.12 : 0; });
    updaters.push((t, _dt, night) => {
      if (!night) return;
      beams.children.forEach((b, i) => {
        b.rotation.z = Math.sin(t * 0.4 + i) * 0.35;
        b.rotation.x = Math.cos(t * 0.3 + i * 0.7) * 0.2;
      });
    });
  }

  // Other useful anchors for scenarios
  const label = (name) => data.labels.find((l) => l.n === name);
  const toW = (l, h) => (l ? toWorld(l.p[0], l.p[1], h) : null);
  anchors.mbs = anchors.skypark || toW(label('Marina Bay Sands'), 200);
  anchors.barrage = L.barrage ? toWorld(L.barrage[0], L.barrage[1], 10) : toW(label('Marina Barrage'), 10);
  anchors.raffles = toW(label('Raffles Place'), 0);
  anchors.esplanade = toW(label('Esplanade'), 0);
  anchors.bay = new THREE.Vector3(-350, 0, -200); // open water in the middle of the basin

  let night = false;
  return {
    group,
    anchors,
    update: (t, dt) => updaters.forEach((u) => u(t, dt, night)),
    setNight: (n) => { night = n; nightHooks.forEach((h) => h(n)); },
  };
};
