// Quadcopter model, simple flight kinematics, reactive rotors and light trails.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildDroneModel } from '../vendor/dl01-model.js';

// Drones are drawn larger than life (real ~0.6 m) so they read on a 3 km model.
export const DRONE_SPAN = 12;

// ---------------------------------------------------------------------------
// DL-01 quadcopter from the BrainHack 27 Drone Lab (vendor/dl01-model.js).
// The original is ~150 separate toon meshes, too many draw calls for a fleet on
// a phone, so it is built once and baked into one body mesh and one shared rotor.
// The bake also re-liveries it: carbon airframe, with the original orange trim
// turned into a per-drone accent colour that glows.
// ---------------------------------------------------------------------------
const DL01_SIZE = 3.0; // model units across the rotor tips
let baked = null;

// original Drone Lab paint -> [new colour, glow]. glow 1 = team accent, 0.5 = lit in its own colour.
const LIVERY = [
  ['#eceee8', '#2b3442', 0],   // cream shell -> carbon
  ['#2c3b55', '#121823', 0],   // navy frame -> near black
  ['#1d2c40', '#0c1017', 0],   // rubber
  ['#26354c', '#0e131b', 0],   // black trim
  ['#e08a4f', '#ffffff', 1],   // orange trim -> accent
  ['#badd8b', '#ffffff', 1],   // status LED -> accent
  ['#3a86a2', '#39d0ff', 0.5], // circuit boards -> lit cyan
  ['#5aa39a', '#9ff0ff', 0.5], // camera glass
  ['#c27a4c', '#d08a52', 0],   // copper windings
  ['#a5b2aa', '#c3cdd6', 0],   // bare metal
  ['#c8684a', '#ff5a3c', 0.5], // battery lead
];
const liveryFor = (() => {
  const table = LIVERY.map(([from, to, glow]) => ({ from: new THREE.Color(from), to: new THREE.Color(to), glow }));
  return (c) => {
    let best = null, bd = 0.02;
    for (const e of table) {
      const d = (e.from.r - c.r) ** 2 + (e.from.g - c.g) ** 2 + (e.from.b - c.b) ** 2;
      if (d < bd) { bd = d; best = e; }
    }
    return best || { to: c, glow: 0 };
  };
})();

const withInkNormals = (geo) => {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const key = (i) => `${pos.getX(i).toFixed(2)},${pos.getY(i).toFixed(2)},${pos.getZ(i).toFixed(2)}`;
  const sum = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = key(i), v = sum.get(k) || [0, 0, 0];
    v[0] += nor.getX(i); v[1] += nor.getY(i); v[2] += nor.getZ(i);
    sum.set(k, v);
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = sum.get(key(i)), l = Math.hypot(v[0], v[1], v[2]) || 1;
    out.set([v[0] / l, v[1] / l, v[2] / l], i * 3);
  }
  geo.setAttribute('inkNormal', new THREE.BufferAttribute(out, 3));
  return geo;
};

const bakeDL01 = () => {
  if (baked) return baked;
  const tmp = new THREE.Scene();
  const model = buildDroneModel(tmp);
  model.forceArrows.forEach((a) => a.removeFromParent());
  model.payloadGroup.removeFromParent();
  model.drone.rotation.set(0, 0, 0);
  model.drone.updateMatrixWorld(true);

  const S = DRONE_SPAN / DL01_SIZE;
  // the DL-01 camera nose points +z; our drones fly toward -z
  const fix = new THREE.Matrix4().makeRotationY(Math.PI).premultiply(new THREE.Matrix4().makeScale(S, S, S));
  const rotorSet = new Set(model.rotors);
  const bodyParts = [], rotorParts = [];
  const m = new THREE.Matrix4();
  model.drone.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.isMeshToonMaterial) return; // skips ink hulls, decal, edge lines
    let rotor = null;
    for (let p = o; p; p = p.parent) if (rotorSet.has(p)) { rotor = p; break; }
    if (rotor && rotor !== model.rotors[0]) return; // one rotor is shared by all four
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    if (rotor) m.copy(rotor.matrixWorld).invert().multiply(o.matrixWorld);
    else m.copy(o.matrixWorld);
    g.applyMatrix4(m);
    const paint = liveryFor(o.material.color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3), glow = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      col[i * 3] = paint.to.r; col[i * 3 + 1] = paint.to.g; col[i * 3 + 2] = paint.to.b;
      glow[i] = paint.glow;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    (rotor ? rotorParts : bodyParts).push(g);
  });
  const body = withInkNormals(mergeGeometries(bodyParts).applyMatrix4(fix));
  const rotor = mergeGeometries(rotorParts).applyMatrix4(new THREE.Matrix4().makeScale(S, S, S));
  const rotorBases = model.rotorBases.map((v) => v.clone().applyMatrix4(fix));
  for (const g of [...bodyParts, ...rotorParts]) g.dispose();

  const s = DRONE_SPAN;
  baked = {
    body,
    rotor,
    rotorBases,
    S,
    disc: new THREE.CircleGeometry(s * 0.255, 40).rotateX(-Math.PI / 2),
    strobe: new THREE.SphereGeometry(s * 0.035, 8, 6),
  };
  return baked;
};

// ---- airframe: banded toon shading, a rim light in the team colour, glowing trim
const BODY_VERT = /* glsl */ `
  attribute float glow;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vC;
  varying float vGlow;
  void main() {
    vC = color; vGlow = glow;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const BODY_FRAG = /* glsl */ `
  uniform vec3 uAccent;
  uniform float uTime;
  uniform float uPower;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vC;
  varying float vGlow;
  void main() {
    vec3 N = normalize(vN), V = normalize(vV);
    vec3 L = normalize(vec3(0.35, 0.85, 0.45)); // key light rides with the camera so the drone always reads
    float nl = dot(N, L);
    float band = nl > 0.4 ? 1.0 : (nl > -0.1 ? 0.66 : 0.38);
    float isAccent = step(0.75, vGlow);
    vec3 base = mix(vC, uAccent, isAccent);
    float spec = smoothstep(0.90, 0.94, dot(N, normalize(L + V))) * (1.0 - step(0.25, vGlow));
    float rim = pow(1.0 - max(dot(N, V), 0.0), 2.6);
    float lit = step(0.25, vGlow) * (0.85 + 0.35 * uPower + 0.12 * sin(uTime * 5.0));
    vec3 col = base * band * (1.0 - 0.6 * step(0.25, vGlow)) + vec3(0.55, 0.7, 0.9) * spec * 0.35
             + uAccent * rim * (0.35 + 0.45 * uPower) + base * lit * 1.5;
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

// ---- rotor disc: blade blur that tightens into a solid disc, plus a tip ring that brightens with rpm
const DISC_VERT = /* glsl */ `
  varying vec2 vP;
  uniform float uRadius;
  void main() {
    vP = position.xz / uRadius;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const DISC_FRAG = /* glsl */ `
  uniform vec3 uAccent;
  uniform float uSpeed;
  uniform float uPhase;
  varying vec2 vP;
  void main() {
    float r = length(vP);
    float a = atan(vP.y, vP.x);
    float lobes = 0.5 + 0.5 * cos(2.0 * (a - uPhase));
    float blur = mix(lobes * lobes * lobes, 0.55 + 0.45 * lobes, smoothstep(0.25, 0.95, uSpeed));
    float disc = (1.0 - smoothstep(0.86, 0.94, r)) * smoothstep(0.10, 0.22, r);
    float tip = smoothstep(0.86, 0.93, r) * (1.0 - smoothstep(0.95, 1.0, r));
    vec3 col = vec3(0.70, 0.85, 1.0) * blur * disc * (0.05 + 0.22 * uSpeed)
             + uAccent * tip * (0.12 + 1.5 * uSpeed * uSpeed) * (0.75 + 0.25 * lobes);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

// How big the airframe is drawn. The app raises this in tabletop AR, where the
// whole city is about a metre wide and a 12 m drone would be a few millimetres.
// kx / ky are the stage's current world scale: the glow and ring are sized in screen space,
// so they have to cancel it or they shrink with the city.
export const droneView = { scale: 1, kx: 1, ky: 1 };

let ringTex = null;
const ringTexture = () => {
  if (ringTex) return ringTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.strokeStyle = '#fff';
  x.lineWidth = 9;
  // target ring with four gaps, like a tracking bracket
  for (let i = 0; i < 4; i++) {
    x.beginPath();
    x.arc(64, 64, 52, i * Math.PI / 2 + 0.28, (i + 1) * Math.PI / 2 - 0.28);
    x.stroke();
  }
  ringTex = new THREE.CanvasTexture(c);
  ringTex.colorSpace = THREE.SRGBColorSpace;
  return ringTex;
};

export const makeDroneMesh = (color = 0xff7a45) => {
  const P = bakeDL01();
  const accent = new THREE.Color(color);
  const g = new THREE.Group();
  // the airframe sits in its own group so it can be scaled without resizing payloads or sensors
  const frame = new THREE.Group();
  g.add(frame);

  const bodyMat = new THREE.ShaderMaterial({
    uniforms: { uAccent: { value: accent }, uTime: { value: 0 }, uPower: { value: 0.5 } },
    vertexShader: BODY_VERT, fragmentShader: BODY_FRAG, vertexColors: true,
  });
  // inverted hull pushed out along smoothed normals: a neon outline in the team colour
  const inkMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { width: { value: 0.028 * P.S }, uAccent: { value: accent } },
    vertexShader: 'attribute vec3 inkNormal;uniform float width;void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position+inkNormal*width,1.);}',
    fragmentShader: 'uniform vec3 uAccent;void main(){gl_FragColor=vec4(uAccent*0.9,1.);\n#include <colorspace_fragment>\n}',
  });
  const body = new THREE.Mesh(P.body, bodyMat);
  body.castShadow = true;
  frame.add(body, new THREE.Mesh(P.body, inkMat));

  const rotors = [];
  P.rotorBases.forEach((base, i) => {
    const blades = new THREE.Mesh(P.rotor, bodyMat);
    blades.position.copy(base);
    const discMat = new THREE.ShaderMaterial({
      uniforms: { uAccent: { value: accent }, uSpeed: { value: 0.5 }, uPhase: { value: i * 0.9 }, uRadius: { value: DRONE_SPAN * 0.255 } },
      vertexShader: DISC_VERT, fragmentShader: DISC_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const disc = new THREE.Mesh(P.disc, discMat);
    disc.position.copy(base).y += DRONE_SPAN * 0.014;
    frame.add(blades, disc);
    rotors.push({
      blades, disc, discMat,
      dir: i === 0 || i === 3 ? 1 : -1, // two spin each way, like the real thing
      front: base.z < 0, right: base.x > 0,
      speed: 0.5,
    });
  });

  // white anti-collision strobe under the belly
  const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const strobe = new THREE.Mesh(P.strobe, strobeMat);
  strobe.position.set(0, -DRONE_SPAN * 0.06, 0);
  frame.add(strobe);

  // Constant on-screen size, so a drone is easy to find however far away it is:
  // a soft glow plus a tracking ring that also shows through buildings.
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9, sizeAttenuation: false }));
  halo.scale.setScalar(0.06);
  const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), color, transparent: true, depthWrite: false, depthTest: false, opacity: 0.95, sizeAttenuation: false }));
  ring.scale.setScalar(0.05);
  ring.renderOrder = 50;
  g.add(halo, ring);
  g.userData = { rotors, accent, bodyMat, inkMat, strobe, strobeMat, halo, ring, frame };
  return g;
};

// Thin light beam from a drone down to the ground, so its position over the city is readable.
const beamGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1, true).translate(0, -0.5, 0);

let glowTex = null;
export const glowTexture = () => {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const grd = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = grd;
  x.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
};

// ---------------------------------------------------------------------------
// Light trail: a glowing ribbon (two crossed strips, so it has width from every
// angle) that fades out behind the drone.
// ---------------------------------------------------------------------------
const tA = new THREE.Vector3(), tB = new THREE.Vector3(), tS = new THREE.Vector3();
export class Trail {
  constructor(parent, color = 0xff7a45, length = 56, width = 1.5) {
    this.n = length;
    this.width = width;
    this.pts = new Float32Array(length * 3);
    this.count = 0;
    this.acc = 0;
    const verts = length * 4; // per point: left/right of the flat strip, bottom/top of the upright strip
    this.positions = new Float32Array(verts * 3);
    this.colors = new Float32Array(verts * 3);
    const idx = [];
    for (let i = 0; i < length - 1; i++) {
      for (const o of [0, 2]) {
        const a = i * 4 + o, b = (i + 1) * 4 + o;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    g.setIndex(idx);
    // light only: the canvas alpha is left alone, or the faded tail would paint black over the camera feed
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    parent.add(this.mesh);
    this.base = new THREE.Color(color);
    this.paint();
  }
  paint() {
    for (let i = 0; i < this.n; i++) {
      const k = Math.pow(1 - i / (this.n - 1), 1.6) * 0.85;
      for (let j = 0; j < 4; j++) this.colors.set([this.base.r * k, this.base.g * k, this.base.b * k], (i * 4 + j) * 3);
    }
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
  setColor(c) { this.base.set(c); this.paint(); }
  push(p, dt) {
    if (this.count === 0) {
      for (let i = 0; i < this.n; i++) this.pts.set([p.x, p.y, p.z], i * 3);
      this.count = 1;
      this.mesh.visible = true;
    }
    this.acc += dt;
    if (this.acc >= 0.07) {
      this.acc = 0;
      this.pts.copyWithin(3, 0, (this.n - 1) * 3);
      this.count = Math.min(this.n, this.count + 1);
    }
    this.pts.set([p.x, p.y, p.z], 0);
    // rebuild the strips: side vector is horizontal and square to the direction of travel
    const P = this.pts, w = this.width * droneView.scale * 0.5, n = this.n;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3, c = i * 3;
      tA.set(P[a] - P[b], 0, P[a + 2] - P[b + 2]);
      if (tA.lengthSq() < 1e-6) tA.set(1, 0, 0);
      tS.set(-tA.z, 0, tA.x).normalize().multiplyScalar(w);
      tB.set(P[c], P[c + 1], P[c + 2]);
      const o = i * 12;
      this.positions[o] = tB.x + tS.x; this.positions[o + 1] = tB.y; this.positions[o + 2] = tB.z + tS.z;
      this.positions[o + 3] = tB.x - tS.x; this.positions[o + 4] = tB.y; this.positions[o + 5] = tB.z - tS.z;
      this.positions[o + 6] = tB.x; this.positions[o + 7] = tB.y - w; this.positions[o + 8] = tB.z;
      this.positions[o + 9] = tB.x; this.positions[o + 10] = tB.y + w; this.positions[o + 11] = tB.z;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
  clear() { this.count = 0; this.mesh.visible = false; }
  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const clamp = THREE.MathUtils.clamp;

export class Drone {
  constructor(parent, { color = 0xff7a45, name = 'D', maxSpeed = 22, accel = 9, trail = true } = {}) {
    this.mesh = makeDroneMesh(color);
    this.mesh.name = name;
    this.name = name;
    this.color = color;
    parent.add(this.mesh);
    this.pos = this.mesh.position;
    this.vel = new THREE.Vector3();
    this.heading = 0;
    this.maxSpeed = maxSpeed;
    this.accel = accel;
    this.target = null;
    this.arriveRadius = 3;
    this.trail = trail ? new Trail(parent, color) : null;
    this.beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.beam.frustumCulled = false;
    parent.add(this.beam);
    this.battery = 1;
    this.payload = null;
    this.state = 'idle';
    // motor state for the reactive rotors
    this.mix = null;                 // { throttle, pitch, roll, yaw } set by a pilot; estimated from motion otherwise
    this.throttle = 0.5;             // average rotor speed, 0..1
    this.lastVel = new THREE.Vector3();
    this.lastHeading = 0;
    this.est = { throttle: 0.5, pitch: 0, roll: 0, yaw: 0 };
  }
  setTarget(v, speed) {
    this.target = v ? v.clone() : null;
    if (speed) this.maxSpeed = speed;
  }
  arrived(r = this.arriveRadius) {
    return !this.target || this.pos.distanceTo(this.target) < r;
  }
  update(dt, t) {
    if (this.target) {
      tmp.subVectors(this.target, this.pos);
      const dist = tmp.length();
      const slow = Math.min(1, dist / 40);
      const desired = dist > 0.01 ? tmp.multiplyScalar((this.maxSpeed * Math.max(0.12, slow)) / dist) : tmp.set(0, 0, 0);
      tmp2.subVectors(desired, this.vel);
      const maxDv = this.accel * dt;
      if (tmp2.length() > maxDv) tmp2.setLength(maxDv);
      this.vel.add(tmp2);
      if (dist < 0.6) this.vel.multiplyScalar(0.8);
    } else {
      this.vel.multiplyScalar(Math.max(0, 1 - dt * 2));
    }
    this.pos.addScaledVector(this.vel, dt);
    this.orient(dt, t);
    this.battery = Math.max(0, this.battery - dt * (0.0009 + this.vel.length() * 0.00003));
    this.trail?.push(this.pos, dt);
  }
  // What the four motors are being asked to do. A piloted drone supplies this from the
  // sticks; for the others it is worked out from how the drone is accelerating and turning.
  motorMix(dt) {
    if (this.mix) return this.mix;
    const e = this.est;
    const k = Math.min(1, dt * 6);
    const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    const ax = (this.vel.x - this.lastVel.x) / dt, ay = (this.vel.y - this.lastVel.y) / dt, az = (this.vel.z - this.lastVel.z) / dt;
    const af = -(sh * ax + ch * az), ar = ch * ax - sh * az;
    let dh = this.heading - this.lastHeading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    e.throttle += (clamp(0.5 + ay / 20 + Math.hypot(af, ar) / 36 + this.vel.length() / 260, 0.12, 1) - e.throttle) * k;
    e.pitch += (clamp(af / 10, -1, 1) - e.pitch) * k;
    e.roll += (clamp(ar / 10, -1, 1) - e.roll) * k;
    e.yaw += (clamp(-dh / dt / 2.2, -1, 1) - e.yaw) * k;
    return e;
  }
  orient(dt, t) {
    const hv = Math.hypot(this.vel.x, this.vel.z);
    if (hv > 0.8 && !this.lockHeading) {
      const want = Math.atan2(-this.vel.x, -this.vel.z);
      let d = want - this.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.heading += d * Math.min(1, dt * 4);
    }
    // bank into the direction of travel
    const fwd = -(Math.sin(this.heading) * this.vel.x + Math.cos(this.heading) * this.vel.z);
    const right = Math.cos(this.heading) * this.vel.x - Math.sin(this.heading) * this.vel.z;
    this.mesh.rotation.set(0, 0, 0);
    this.mesh.rotateOnAxis(UP, this.heading);
    if (this.tilt) {
      // a piloted drone leans by its real thrust angle, not a guess from velocity
      this.mesh.rotateX(-this.tilt.pitch);
      this.mesh.rotateZ(-this.tilt.roll);
    } else {
      this.mesh.rotateX(-Math.min(0.35, fwd * 0.012));
      this.mesh.rotateZ(-Math.min(0.35, Math.max(-0.35, right * 0.012)));
    }

    // ---- rotors: each motor's speed follows the mix, like a real flight controller.
    // Pitch forward and the rear pair spins up; roll right and the left pair does;
    // yaw speeds up the pair turning one way and slows the other.
    const u = this.mesh.userData;
    if (dt > 0) {
      const m = this.motorMix(dt);
      let sum = 0;
      for (const r of u.rotors) {
        const want = clamp(m.throttle + 0.2 * m.pitch * (r.front ? -1 : 1) + 0.2 * m.roll * (r.right ? -1 : 1) + 0.16 * m.yaw * r.dir, 0.04, 1.25);
        r.speed += (want - r.speed) * Math.min(1, dt * 11); // motors take a moment to spool
        sum += r.speed;
        r.blades.rotation.y += r.speed * 62 * dt * r.dir;
        r.blades.visible = r.speed < 0.42;                  // above that the blades are a blur
        r.discMat.uniforms.uSpeed.value = Math.min(1, r.speed);
        r.discMat.uniforms.uPhase.value += dt * (2.5 + r.speed * 13) * r.dir;
      }
      this.throttle = Math.min(1, sum / 4);
      this.lastVel.copy(this.vel);
      this.lastHeading = this.heading;
    }
    u.bodyMat.uniforms.uTime.value = t;
    u.bodyMat.uniforms.uPower.value = this.throttle;
    u.strobe.visible = (t * 1.1 + this.pos.x * 0.01) % 1 < 0.08; // short flash about once a second

    u.frame.scale.setScalar(droneView.scale);
    const blink = Math.max(0, Math.sin(t * 6 + this.pos.x));
    u.halo.material.opacity = 0.42 + 0.3 * blink;
    u.halo.scale.set(0.044 / droneView.kx, 0.044 / droneView.ky, 1);
    u.ring.scale.set(0.042 / droneView.kx, 0.042 / droneView.ky, 1);
    u.ring.material.rotation = t * 0.8;
    u.ring.visible = u.halo.visible = !this.quiet;
    this.beam.visible = this.mesh.visible && this.pos.y > 3 && !this.quiet;
    this.beam.position.copy(this.pos);
    const w = 1.2 * droneView.scale;
    this.beam.scale.set(w, Math.max(0.01, this.pos.y), w);
  }
  setColor(c) {
    this.color = c;
    const u = this.mesh.userData;
    u.accent.set(c); // shared by the body, outline and rotor rings
    u.halo.material.color.set(c);
    u.ring.material.color.set(c);
    this.beam.material.color.set(c);
    this.trail?.setColor(c);
  }
  dispose() {
    const u = this.mesh.userData;
    this.mesh.parent?.remove(this.mesh);
    this.trail?.dispose();
    u.bodyMat.dispose();
    u.inkMat.dispose();
    u.strobeMat.dispose();
    for (const r of u.rotors) r.discMat.dispose();
    u.halo.material.dispose();
    u.ring.material.dispose();
    this.beam.parent?.remove(this.beam);
    this.beam.material.dispose();
  }
}
