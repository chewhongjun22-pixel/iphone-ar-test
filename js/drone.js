// Quadcopter model, simple flight kinematics and fading trails.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildDroneModel } from '../vendor/dl01-model.js';

// Drones are drawn larger than life (real ~0.6 m) so they read on a 3 km model.
export const DRONE_SPAN = 12;

// ---------------------------------------------------------------------------
// DL-01 quadcopter from the BrainHack 27 Drone Lab (vendor/dl01-model.js).
// The original is ~150 separate toon meshes with inked outlines, which is too
// many draw calls for a fleet on a phone, so it is built once and baked into:
// one body mesh (vertex colours), one ink hull, and one shared rotor mesh.
// ---------------------------------------------------------------------------
const DL01_SIZE = 3.0; // model units across the rotor tips
let baked = null;

const toonRamp = () => {
  const t = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255, 200, 200, 200, 255, 255, 255, 255, 255]), 3, 1);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
};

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
    const c = o.material.color;
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) { col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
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
    toon: new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp(), emissive: 0x30343c, emissiveIntensity: 0.5 }),
    ink: new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { width: { value: 0.02 * S }, color: { value: new THREE.Color('#1c2638') } },
      vertexShader: 'attribute vec3 inkNormal;uniform float width;void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position+inkNormal*width,1.);}',
      fragmentShader: 'uniform vec3 color;void main(){gl_FragColor=vec4(color,1.);\n#include <colorspace_fragment>\n}',
    }),
    disc: new THREE.CircleGeometry(s * 0.25, 20).rotateX(-Math.PI / 2),
    discMat: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
    led: new THREE.SphereGeometry(s * 0.045, 8, 6),
  };
  return baked;
};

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
  const g = new THREE.Group();
  // the airframe sits in its own group so it can be scaled without resizing payloads or sensors
  const frame = new THREE.Group();
  g.add(frame);
  const body = new THREE.Mesh(P.body, P.toon);
  body.castShadow = true;
  frame.add(body, new THREE.Mesh(P.body, P.ink));
  const rotors = [];
  P.rotorBases.forEach((base, i) => {
    const r = new THREE.Mesh(P.rotor, P.toon);
    r.position.copy(base);
    r.userData.dir = i === 0 || i === 3 ? 1 : -1;
    const blur = new THREE.Mesh(P.disc, P.discMat);
    blur.position.copy(base).y += DRONE_SPAN * 0.012;
    frame.add(r, blur);
    rotors.push(r);
  });
  const ledMat = new THREE.MeshBasicMaterial({ color });
  const led = new THREE.Mesh(P.led, ledMat);
  led.position.set(0, DRONE_SPAN * 0.2, DRONE_SPAN * 0.12);
  frame.add(led);
  // Constant on-screen size, so a drone is easy to find however far away it is:
  // a soft glow plus a tracking ring that also shows through buildings.
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9, sizeAttenuation: false }));
  halo.scale.setScalar(0.06);
  const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), color, transparent: true, depthWrite: false, depthTest: false, opacity: 0.95, sizeAttenuation: false }));
  ring.scale.setScalar(0.05);
  ring.renderOrder = 50;
  g.add(halo, ring);
  g.userData = { rotors, ledMat, halo, ring, frame };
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

export class Trail {
  constructor(parent, color = 0xff7a45, length = 90) {
    this.n = length;
    this.positions = new Float32Array(length * 3);
    this.colors = new Float32Array(length * 3);
    this.base = new THREE.Color(color);
    this.count = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    g.setDrawRange(0, 0);
    this.line = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
    this.line.frustumCulled = false;
    parent.add(this.line);
    this.acc = 0;
  }
  push(p, dt) {
    this.acc += dt;
    if (this.acc < 0.12 && this.count > 0) {
      this.positions.set([p.x, p.y, p.z], 0);
      this.line.geometry.attributes.position.needsUpdate = true;
      return;
    }
    this.acc = 0;
    this.positions.copyWithin(3, 0, (this.n - 1) * 3);
    this.positions.set([p.x, p.y, p.z], 0);
    this.count = Math.min(this.n, this.count + 1);
    for (let i = 0; i < this.count; i++) {
      const k = 1 - i / this.n;
      this.colors.set([this.base.r * k, this.base.g * k, this.base.b * k], i * 3);
    }
    const g = this.line.geometry;
    g.setDrawRange(0, this.count);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }
  clear() { this.count = 0; this.line.geometry.setDrawRange(0, 0); }
  dispose() {
    this.line.parent?.remove(this.line);
    this.line.geometry.dispose();
    this.line.material.dispose();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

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
    this.trail = trail ? new Trail(parent, color, 140) : null;
    this.beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.beam.frustumCulled = false;
    parent.add(this.beam);
    this.battery = 1;
    this.payload = null;
    this.state = 'idle';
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
    const spin = 40 + this.vel.length();
    for (const r of this.mesh.userData.rotors) r.rotation.y += spin * dt * r.userData.dir;
    const u = this.mesh.userData;
    u.frame.scale.setScalar(droneView.scale);
    const blink = Math.max(0, Math.sin(t * 6 + this.pos.x));
    u.halo.material.opacity = 0.6 + 0.4 * blink;
    u.halo.scale.set(0.055 / droneView.kx, 0.055 / droneView.ky, 1);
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
    this.mesh.userData.ledMat.color.set(c);
    this.mesh.userData.halo.material.color.set(c);
    this.mesh.userData.ring.material.color.set(c);
    this.beam.material.color.set(c);
    if (this.trail) this.trail.base.set(c);
  }
  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.trail?.dispose();
    this.mesh.userData.ledMat.dispose();
    this.mesh.userData.halo.material.dispose();
    this.mesh.userData.ring.material.dispose();
    this.beam.parent?.remove(this.beam);
    this.beam.material.dispose();
  }
}
