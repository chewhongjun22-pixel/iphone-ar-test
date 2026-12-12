// Quadcopter model, simple flight kinematics, reactive rotors and light trails.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildDroneModel } from '../vendor/dl01-model.js';
import { buildShell, coatGeometry, carbonTexture, insigniaTexture, beaconGeometry } from './drone-shell.js';
import { bodyVertex, bodyFragment, discVertex, discFragment, beaconVertex, beaconFragment } from './drone-light.js';

// Drones are drawn larger than life (real ~0.6 m) so they read on a 3 km model.
export const DRONE_SPAN = 12;

// Reuse the original rotor blades and motor locations. All four rotors share
// one mesh, and each surface finish on the static airframe is batched at build
// time. A busy C3 room only pays for the fleet version.
let baked;
const bakeDL01 = high => {
  if(!baked){
    const model=buildDroneModel(new THREE.Scene());
    model.drone.rotation.set(0,0,0);
    model.drone.updateMatrixWorld(true);
    const S=DRONE_SPAN/3;
    const fix=new THREE.Matrix4().makeScale(-S,S,-S);
    const prop=model.rotors[0],parts=[];
    const toLocal=prop.matrixWorld.clone().invert();
    prop.traverse(o=>{
      if(!o.isMesh || !o.material?.isMeshToonMaterial)return;
      const g=o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toLocal,o.matrixWorld));
      const hex=o.material.color.getHex();
      const accent=hex===0xe08a4f,bright=hex===0xa5b2aa||hex===0xeceee8;
      parts.push(coatGeometry(g,{
        colour:new THREE.Color(accent?0xffffff:bright?0x99aaca:0x263348),
        glow:accent?1:0,finish:accent?4:bright?2:0
      }));
    });
    const rotor=mergeGeometries(parts).scale(S,S,S);
    for(const g of parts)g.dispose();
    const mounts=model.rotorBases;
    const radius=S*.735;
    baked={
      fix,mounts,rotor,radius,
      rotorBases:mounts.map(v=>v.clone().applyMatrix4(fix)),
      disc:new THREE.CircleGeometry(radius,64).rotateX(-Math.PI/2),
      strobe:new THREE.SphereGeometry(S*.046,10,6)
    };
  }
  const key=high?'body':'fleet';
  if(!baked[key])baked[key]=buildShell(baked.mounts,high).applyMatrix4(baked.fix);
  if(high&&!baked.carbon){
    baked.carbon=carbonTexture();
    baked.badge=insigniaTexture();
    baked.beacons=beaconGeometry(baked.mounts,baked.fix);
  }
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

export const makeDroneMesh = (color = 0xff7a45, high = true) => {
  const P = bakeDL01(high);
  const accent = new THREE.Color(color);
  const g = new THREE.Group();
  const tablePilot = { value: false };
  // the airframe sits in its own group so it can be scaled without resizing payloads or sensors
  const frame = new THREE.Group();
  frame.userData.radius = Math.max(...P.rotorBases.map(p => p.length())) + P.radius;
  g.add(frame);

  const bodyMat = new THREE.ShaderMaterial({
    defines: high ? {} : { FLEET: 1 },
    uniforms: { uTablePilot: tablePilot, uAccent: { value: accent }, uTime: { value: 0 }, uPower: { value: 0.5 },
      uCarbon: { value: high?P.carbon:null }, uBadge: { value: high?P.badge:null } },
    vertexShader: bodyVertex, fragmentShader: bodyFragment, vertexColors: true,
  });
  const body = new THREE.Mesh(high?P.body:P.fleet, bodyMat);
  body.castShadow = true;
  frame.add(body);
  let beacons;
  if(high){
    beacons=new THREE.Mesh(P.beacons,new THREE.ShaderMaterial({
      vertexShader:beaconVertex,fragmentShader:beaconFragment,vertexColors:true,
      transparent:true,depthWrite:false,blending:THREE.AdditiveBlending
    }));
    frame.add(beacons);
  }

  const rotors = [];
  P.rotorBases.forEach((base, i) => {
    const blades = new THREE.Mesh(P.rotor, bodyMat);
    blades.position.copy(base);
    const discMat = new THREE.ShaderMaterial({
      uniforms: { uTablePilot: tablePilot, uAccent: { value: accent }, uSpeed: { value: 0.5 }, uPhase: { value: i * 0.9 }, uRadius: { value: P.radius } },
      vertexShader: discVertex, fragmentShader: discFragment,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass:true,
    });
    const disc = new THREE.Mesh(P.disc, discMat);
    disc.position.copy(base).y += .065;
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
  strobe.position.set(0, -.629, .42);
  frame.add(strobe);

  // Constant on-screen size, so a drone is easy to find however far away it is:
  // a soft glow plus a tracking ring that also shows through buildings.
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9, sizeAttenuation: false }));
  halo.scale.setScalar(0.06);
  const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), color, transparent: true, depthWrite: false, depthTest: false, opacity: 0.95, sizeAttenuation: false }));
  ring.scale.setScalar(0.05);
  ring.renderOrder = 50;
  g.add(halo, ring);
  g.userData = { rotors, accent, bodyMat, beacons, strobe, strobeMat, halo, ring, frame, tablePilot };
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
  constructor(parent, { color = 0xff7a45, name = 'D', maxSpeed = 22, accel = 9, trail = true, high = !trail } = {}) {
    this.mesh = makeDroneMesh(color,high);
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
    u.strobe.visible = THREE.MathUtils.euclideanModulo(t * 1.1 + this.pos.x * .01,1)<.065;

    // A map pose is presentation-only and lasts for a single frame.
    if(u.tablePilot.value){
      u.frame.position.set(0,0,0);
      u.halo.position.set(0,0,0);
      u.halo.material.blending=THREE.AdditiveBlending;
      u.halo.material.color.copy(u.accent);
      u.tablePilot.value=false;
    }
    u.frame.scale.setScalar(droneView.scale);
    if(u.beacons)u.beacons.visible=droneView.scale<1.5;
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
    u.accent.set(c); // shared by the trim and rotor markings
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
    u.beacons?.material.dispose();
    u.strobeMat.dispose();
    for (const r of u.rotors) r.discMat.dispose();
    u.halo.material.dispose();
    u.ring.material.dispose();
    this.beam.parent?.remove(this.beam);
    this.beam.material.dispose();
  }
}
