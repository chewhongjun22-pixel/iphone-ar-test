// Drone scenarios. Each scenario owns its objects and cleans them up in stop().
//
// ctx = {
//   root: THREE.Group (city space, metres), field: HeightField, anchors, data, bounds,
//   hud, toast, labels, sfx,
//   ride(): put the viewer on this scenario's fpvTarget(), leaveRide(), fpv(): riding now?
//   sticks: { left: {x,y}, right: {x,y} }, keys: Set of pressed key codes, viewYaw(): phone heading
//   place(text), viewLabel(text), bigText(text, small): bits of on-screen text
//   fovKick(deg), shake(amount): speed and impact feel; droneScale(): how large drones are drawn
// }

import * as THREE from 'three';
import { Drone, DRONE_SPAN } from './drone.js';
import { toWorld } from './city.js';

const fmtM = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);
const fmtT = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const rnd = (a, b) => a + Math.random() * (b - a);

class Scenario {
  constructor(ctx) {
    this.ctx = ctx;
    this.group = new THREE.Group();
    this.group.name = this.constructor.name;
    ctx.root.add(this.group);
    this.drones = [];
    this.time = 0;
    this.speed = 1;
    this.labelIds = [];
  }
  addDrone(opts) {
    const d = new Drone(this.group, opts);
    this.drones.push(d);
    return d;
  }
  label(id, text, getPos, cls) {
    this.ctx.labels.add(id, text, getPos, cls);
    this.labelIds.push(id);
  }
  speedAction() {
    const self = this;
    return {
      get label() { return `Speed ${self.speed}×`; },
      onClick: (btn) => {
        this.speed = this.speed === 1 ? 3 : this.speed === 3 ? 8 : 1;
        btn.textContent = `Speed ${this.speed}×`;
      },
    };
  }
  tick(dt, t) {
    const sdt = Math.min(dt, 0.05) * this.speed;
    this.time += sdt;
    const steps = Math.ceil(this.speed / 2);
    for (let i = 0; i < steps; i++) this.update(sdt / steps, t);
    this.ctx.hud.clock(fmtT(this.time));
  }
  update() {}
  onStart() {}
  // the drone a viewer can ride in AR ("Ride a drone")
  fpvTarget() { return this.drones[0] || null; }
  stop() {
    for (const d of this.drones) d.dispose();
    this.drones = [];
    for (const id of this.labelIds) this.ctx.labels.remove(id);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && !o.material.map?.isCanvasTexture) o.material.dispose?.();
    });
    this.ctx.root.remove(this.group);
  }
}

// ===================================================================
// 2. Rooftop parcel delivery from Marina Bay Sands
// ===================================================================
export class Delivery extends Scenario {
  static title = 'Rooftop delivery';
  constructor(ctx) {
    super(ctx);
    this.hub = ctx.anchors.skypark.clone();
    this.delivered = 0;
    this.distance = 0;
    const roofs = ctx.data.buildings
      .filter((b) => b.h > 25 && b.h < 180 && b.n)
      .map((b) => {
        let x = 0, y = 0;
        const n = b.p.length / 2;
        for (let i = 0; i < b.p.length; i += 2) { x += b.p[i]; y += b.p[i + 1]; }
        return { name: b.n, pos: toWorld(x / n, y / n, b.h) };
      })
      .filter((r) => r.pos.distanceTo(this.hub) < 1500 && r.pos.distanceTo(this.hub) > 250);
    this.roofs = roofs.length ? roofs : [{ name: 'Raffles Place', pos: ctx.anchors.raffles.clone().setY(60) }];

    // landing pad on the SkyPark
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 0.6, 32), new THREE.MeshStandardMaterial({ color: 0x1e88e5, emissive: 0x1e88e5, emissiveIntensity: 0.4 }));
    pad.position.copy(this.hub);
    this.group.add(pad);

    const colors = [0xff7a45, 0x39d0ff, 0xa3e635, 0xf472b6, 0xfacc15];
    colors.forEach((c, i) => {
      const d = this.addDrone({ color: c, name: `DLV-${i + 1}`, maxSpeed: 24, accel: 10 });
      d.pos.copy(this.hub).add(new THREE.Vector3((i - 2) * 9, 1, 0));
      d.home = d.pos.clone();
      d.state = 'loading';
      d.wait = 1 + i * 1.6;
    });
    this.packages = [];
    this.markers = [];
    ctx.hud.open(Delivery.title, [this.speedAction(), { label: 'Ride next drone', onClick: () => this.rideNext() }]);
    this.rideIdx = -1;
  }
  fpvTarget() { return this.drones[Math.max(0, this.rideIdx)] || null; }
  rideNext() {
    this.rideIdx = (this.rideIdx + 1) % this.drones.length;
    this.ctx.ride();
    this.ctx.toast(`Riding ${this.drones[this.rideIdx].name}`);
  }
  plan(d) {
    const used = new Set(this.drones.map((o) => o.job?.name));
    const pool = this.roofs.filter((r) => !used.has(r.name));
    const job = pool[Math.floor(Math.random() * pool.length)] || this.roofs[0];
    d.job = job;
    const cruise = Math.max(this.hub.y, job.pos.y, this.ctx.field.maxAlong(this.hub, job.pos, 16)) + 28;
    d.route = [
      this.hub.clone().setY(cruise).add(new THREE.Vector3(d.home.x - this.hub.x, 0, 0)),
      job.pos.clone().setY(cruise),
      job.pos.clone().add(new THREE.Vector3(0, 14, 0)),
    ];
    d.cruise = cruise;
    d.leg = 0;
    d.state = 'outbound';
    d.payload = this.makeParcel(d);
    // target marker
    const ring = new THREE.Mesh(new THREE.RingGeometry(8, 11, 32), new THREE.MeshBasicMaterial({ color: d.color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(job.pos).add(new THREE.Vector3(0, 0.8, 0));
    this.group.add(ring);
    d.marker = ring;
  }
  makeParcel(d) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.6, 3.4), new THREE.MeshStandardMaterial({ color: 0xc8955a, roughness: 0.9 }));
    box.castShadow = true;
    d.mesh.add(box);
    box.position.set(0, -DRONE_SPAN * 0.3, 0);
    return box;
  }
  update(dt) {
    for (const d of this.drones) {
      switch (d.state) {
        case 'loading':
          d.wait -= dt;
          if (d.wait <= 0) this.plan(d);
          break;
        case 'outbound':
          d.setTarget(d.route[d.leg], d.leg === 2 ? 8 : 24);
          if (d.arrived(d.leg === 1 ? 6 : 2.5)) {
            d.leg++;
            if (d.leg >= d.route.length) { d.state = 'drop'; d.wait = 1.4; }
          }
          break;
        case 'drop':
          d.wait -= dt;
          if (d.payload && d.wait < 0.8) {
            // release the parcel
            const p = d.payload;
            const world = new THREE.Vector3();
            p.getWorldPosition(world);
            d.mesh.remove(p);
            this.group.add(p);
            this.group.worldToLocal(world);
            p.position.copy(world);
            this.packages.push({ mesh: p, vy: 0, floor: d.job.pos.y + 1.3, life: 8 });
            d.payload = null;
          }
          if (d.wait <= 0) {
            this.delivered++;
            this.ctx.toast(`${d.name} delivered to ${d.job.name}`);
            d.state = 'return';
            d.route = [d.job.pos.clone().setY(d.cruise), d.home.clone().setY(d.cruise), d.home.clone()];
            d.leg = 0;
            if (d.marker) { this.group.remove(d.marker); d.marker.geometry.dispose(); d.marker.material.dispose(); d.marker = null; }
          }
          break;
        case 'return':
          d.setTarget(d.route[d.leg], d.leg === 2 ? 7 : 24);
          if (d.arrived(d.leg === 1 ? 6 : 1.5)) {
            d.leg++;
            if (d.leg >= d.route.length) {
              d.state = 'loading';
              d.wait = 2 + Math.random() * 2;
              d.job = null;
              d.battery = Math.min(1, d.battery + 0.25);
            }
          }
          break;
      }
      const before = d.pos.clone();
      d.update(dt, this.time);
      this.distance += before.distanceTo(d.pos);
    }
    for (let i = this.packages.length - 1; i >= 0; i--) {
      const p = this.packages[i];
      if (p.mesh.position.y > p.floor) {
        p.vy -= 9.8 * dt;
        p.mesh.position.y = Math.max(p.floor, p.mesh.position.y + p.vy * dt);
      }
      p.life -= dt;
      if (p.life < 0) {
        this.group.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.packages.splice(i, 1);
      }
    }
    const status = { loading: 'loading', outbound: 'en route', drop: 'dropping', return: 'returning' };
    this.ctx.hud.summary(`${this.delivered} delivered`);
    this.ctx.hud.rows([
      { k: 'Delivered', v: String(this.delivered), cls: 'ok' },
      { k: 'Fleet distance', v: fmtM(this.distance) },
      ...this.drones.map((d) => ({
        k: d.name,
        v: `${status[d.state]}${d.job && d.state !== 'loading' ? ` · ${d.job.name.slice(0, 16)}` : ''}`,
        cls: d.state === 'drop' ? 'warn' : '',
      })),
    ]);
  }
}

// ===================================================================
// 4. Fly: a circuit race against two rivals, flown with transmitter sticks
// ===================================================================
const FLY = {
  accel: 26,        // m/s² of horizontal thrust at full stick
  drag: 0.42,       // linear drag (1/s)
  drag2: 0.003,     // quadratic drag (1/m): together they cap speed near 46 m/s
  brake: 2.4,       // sticks centred: the drone actively brakes, like a GPS-hold drone
  climb: 20,        // m/s at full up
  sink: 16,         // m/s at full down
  vertAccel: 18,
  yawRate: 2.5,     // rad/s at full stick
  maxTilt: 0.62,    // rad of lean at full thrust
  radius: 4,        // collision clearance
};
const VIEWS = ['chase', 'cockpit', 'table'];
const VIEW_NAMES = { chase: 'Chase', cockpit: 'Cockpit', table: 'Tabletop' };
const ORDINAL = ['1st', '2nd', '3rd'];

export class Pilot extends Scenario {
  static title = 'Fly';
  constructor(ctx) {
    super(ctx);
    const A = ctx.anchors;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);

    // ---- the circuit: once round the bay, finishing where it starts.
    // `direct` legs are flown in a straight line by the rivals (no climbing over).
    const gates = [];
    const g = (p, name, size = 28, extra = {}) => p && gates.push({ p: p.clone(), name, size, ...extra });
    g(V(-330, 34, -520), 'Esplanade');
    g(A.helix ? A.helix.clone().setY(34) : V(85, 34, -406), 'Helix Bridge');
    g(A.flyer || V(404, 90, -598), 'Flyer hub', 36);
    g(A.supertrees ? A.supertrees.clone().setY(78) : V(497, 78, 208), 'Supertrees', 30);
    g(V(330, 112, -10), 'Line up', 30);
    g(V(160, 118, -10), 'Thread the towers', 15, { direct: true, axis: V(-1, 0, 0) }); // between two Marina Bay Sands towers, under the SkyPark
    g(A.artScience ? A.artScience.clone().setY(92) : V(-29, 92, -233), 'ArtScience', 30);
    g(V(-430, 36, -300), 'Finish', 34);
    this.gates = gates;
    this.spawn = V(-520, 30, -330);

    this.gateMeshes = gates.map((gt, i) => {
      const m = new THREE.Mesh(
        new THREE.TorusGeometry(gt.size, Math.max(1.3, gt.size * 0.06), 8, 48),
        new THREE.MeshBasicMaterial({ color: 0x39d0ff, transparent: true, opacity: 0.4 }),
      );
      m.position.copy(gt.p);
      const next = gates[i + 1]?.p || gt.p.clone().add(V(1, 0, 0));
      const prev = gates[i - 1]?.p || this.spawn;
      const dir = gt.axis || new THREE.Vector3().subVectors(next, prev).setY(0).normalize();
      m.lookAt(gt.p.clone().add(dir));
      this.group.add(m);
      this.label(`gate${i}`, `${i + 1}. ${gt.name}`, () => (i === this.gate && !this.finished ? m.position : null), '');
      return m;
    });
    const fi = gates.findIndex((x) => x.name.startsWith('Flyer'));
    if (fi >= 0) this.gateMeshes[fi].rotation.set(0, ctx.data.landmarks.flyerAngle ?? 0.55, 0); // sits in the wheel plane
    this.flyer = A.flyer || null;

    // light beam over the next ring so it is easy to find
    this.beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(2.5, 2.5, 500, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.group.add(this.beacon);

    // ---- boost orbs strung along the racing line
    this.orbs = [];
    const field = ctx.field;
    let from = this.spawn;
    for (const gt of gates) {
      for (const t of [0.3, 0.55, 0.8]) {
        const p = from.clone().lerp(gt.p, t);
        if (!gt.direct) p.y = Math.max(p.y, field.maxAround(p.x, p.z, 24) + 16);
        this.orbs.push({ p, taken: false });
      }
      from = gt.p;
    }
    this.orbMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(5.5),
      new THREE.MeshBasicMaterial({ color: 0x7ff3ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
      this.orbs.length,
    );
    this.orbMesh.frustumCulled = false;
    this.group.add(this.orbMesh);

    // ---- rotor wash rings on whatever is below
    this.wash = Array.from({ length: 4 }, () => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xbfeaff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      );
      m.visible = false;
      this.group.add(m);
      return { m, age: 9 };
    });
    this.washT = 0;

    // ---- you
    const d = this.addDrone({ color: 0xfacc15, name: 'YOU' });
    d.lockHeading = true;
    d.liveYaw = true;
    d.tilt = { pitch: 0, roll: 0 };
    d.mix = { throttle: 0.15, pitch: 0, roll: 0, yaw: 0 };
    d.eyeFn = () => this.eyeOffset();
    this.drone = d;

    // ---- two rivals on the same circuit
    this.route = this.buildRoute();
    this.rivals = [
      { name: 'ACE', color: 0xff3d81, speed: 46, accel: 27, lane: -16 },
      { name: 'BOLT', color: 0x39d0ff, speed: 38, accel: 21, lane: 16 },
    ].map((r) => {
      const rd = this.addDrone({ color: r.color, name: r.name, maxSpeed: r.speed, accel: r.accel });
      return { ...r, d: rd, wp: 0, gate: 0, done: 0 };
    });

    // medal times from the course length
    let len = this.spawn.distanceTo(gates[0].p);
    for (let i = 1; i < gates.length; i++) len += gates[i].p.distanceTo(gates[i - 1].p);
    this.legs = gates.map((gt, i) => gt.p.distanceTo(i ? gates[i - 1].p : this.spawn));
    this.medals = { gold: len / 36, silver: len / 29, bronze: len / 21 };
    this.best = Number(safeGet('bay-best-circuit') || 0);
    this.view = 'chase';
    this.yaw = 0;
    this.yawV = 0;
    this.windT = Math.random() * 100;
    this.wind = new THREE.Vector3();
    this.prev = new THREE.Vector3();
    this.env = {};
    this.kick = 0;
    this.reset();
    ctx.hud.open(Pilot.title, [
      { label: 'Restart', onClick: () => this.reset() },
      { label: 'Change view', primary: true, onClick: () => this.cycleView() },
    ]);
  }
  onStart() {
    this.applyView();
    this.ctx.toast('Left stick: throttle and yaw. Right stick: pitch and roll. Beat ACE and BOLT round the bay.', 5600);
  }
  // AR was started after this scenario was chosen: take the seat now
  onLive() { this.applyView(); }
  fpvTarget() { return this.drone; }
  pointerTargets() {
    const gt = this.gates[this.gate];
    return gt && !this.finished ? [{ pos: gt.p, color: '#facc15' }] : [];
  }

  // Waypoints for the rivals: the rings, with a hop over anything tall in between.
  buildRoute() {
    const f = this.ctx.field, out = [];
    let from = this.spawn;
    this.gates.forEach((gt, gi) => {
      if (!gt.direct) {
        const top = f.maxAlong(from, gt.p, 18) + 22;
        if (top > Math.max(from.y, gt.p.y) + 6) {
          out.push({ p: from.clone().lerp(gt.p, 0.25).setY(top), gate: -1 });
          out.push({ p: from.clone().lerp(gt.p, 0.72).setY(top), gate: -1 });
        }
      }
      out.push({ p: gt.p.clone(), gate: gi });
      from = gt.p;
    });
    // direction each waypoint is approached from: rivals fly straight through it along this
    let prev = this.spawn;
    for (const wp of out) {
      wp.dir = this.gates[wp.gate]?.axis?.clone() || new THREE.Vector3().subVectors(wp.p, prev).normalize();
      prev = wp.p;
    }
    return out;
  }

  // ---- views
  eyeOffset() {
    if (this.view === 'cockpit') return new THREE.Vector3(0, 1.2, 0);
    // chase: behind and a little above, along the drone's own heading
    return new THREE.Vector3(Math.sin(this.yaw) * 78, 17, Math.cos(this.yaw) * 78);
  }
  cycleView() {
    this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length];
    this.applyView();
  }
  applyView() {
    const c = this.ctx;
    this.rode = false;
    if (this.view === 'table') c.leaveRide();
    else c.ride();
    if (this.view !== 'table') c.place(this.view === 'chase' ? 'Chase cam' : 'Cockpit');
    c.viewLabel(VIEW_NAMES[this.view]);
    c.reticle(this.view === 'cockpit');
    // from the drone you don't need help finding it: drop its tracking ring and ground beam
    this.drone.quiet = this.view !== 'table';
  }

  // What is under and over a point. The height map treats the Flyer as a solid 165 m
  // cylinder so other drones route around it; the pilot may thread the wheel, so here
  // it is only the low terminal building.
  around(x, z, y) {
    const e = this.env;
    if (this.flyer && Math.hypot(x - this.flyer.x, z - this.flyer.z) < 46) { e.floor = 12; e.ceiling = Infinity; return e; }
    return this.ctx.field.around(x, z, y, e);
  }

  // ---- race state
  reset() {
    this.gate = 0;
    this.race = 0;
    this.clock = 0; // keeps running after you finish, to time the rivals
    this.crashes = 0;
    this.penalty = 0;
    this.finished = false;
    this.medal = '';
    this.boost = 0;
    this.orbCount = 0;
    this.countdown = 3.4;
    this.drone.battery = 1;
    this.orbs.forEach((o) => { o.taken = false; });
    this.gateMeshes.forEach((m, i) => { m.material.color.set(i === 0 ? 0xfacc15 : 0x39d0ff); m.material.opacity = i === 0 ? 1 : 0.4; });
    // line the three of us up on the start, facing the first ring
    const first = this.gates[0].p;
    const dir = new THREE.Vector3().subVectors(first, this.spawn).setY(0).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    for (const r of this.rivals) {
      r.d.pos.copy(this.spawn).addScaledVector(side, r.lane);
      r.d.vel.set(0, 0, 0);
      r.d.heading = Math.atan2(-dir.x, -dir.z);
      r.d.trail.clear();
      r.wp = 0; r.gate = 0; r.done = 0;
    }
    this.respawn();
    this.ctx.bigText('');
  }
  respawn() {
    const d = this.drone;
    const at = this.gate > 0 ? this.gates[this.gate - 1].p : this.spawn;
    d.pos.copy(at);
    d.vel.set(0, 0, 0);
    d.trail.clear();
    this.hull = 1;
    this.yawV = 0;
    // face the next ring (or straight down the slot when that is next)
    const nextGate = this.gates[Math.min(this.gate, this.gates.length - 1)];
    const to = nextGate.axis || new THREE.Vector3().subVectors(nextGate.p, at);
    this.yaw = Math.atan2(-to.x, -to.z);
    d.heading = this.yaw;
    this.prev.copy(d.pos);
  }
  crash(reason) {
    this.crashes++;
    this.penalty += 5;
    this.race += 5;
    this.ctx.toast(`${reason} +5 s. Back at the last ring.`);
    this.ctx.hud.flash('bad');
    this.ctx.shake(1);
    this.respawn();
  }
  // how far round the circuit something is: rings passed plus the fraction of the current leg
  progress(pos, gate) {
    if (gate >= this.gates.length) return gate;
    const left = pos.distanceTo(this.gates[gate].p);
    return gate + Math.max(0, 1 - left / Math.max(1, this.legs[gate]));
  }

  update(dt) {
    const d = this.drone, c = this.ctx, F = FLY;
    const riding = c.fpv();
    // if the viewer stepped off the drone some other way, the sticks switch to tabletop rules
    if (riding) this.rode = true;
    else if (this.rode && this.view !== 'table') { this.view = 'table'; c.viewLabel(VIEW_NAMES.table); }
    d.mesh.visible = !(riding && this.view === 'cockpit'); // don't draw our own airframe across the cockpit view

    // ---- countdown: motors idle, then spool up on GO
    let locked = this.finished;
    if (this.countdown > 0) {
      this.countdown -= dt;
      locked = true;
      const n = Math.ceil(this.countdown - 0.4);
      c.bigText(n > 0 ? String(n) : 'GO');
      if (this.countdown <= 0) { c.bigText(''); c.sfx?.ok(); c.sfx?.haptic(2); } else if (n !== this.lastCount) { this.lastCount = n; c.sfx?.tap(); c.sfx?.haptic(); }
    }
    const running = !locked;

    // ---- inputs: dead zone, then a curve so small movements are gentle
    const k = c.keys, S = c.sticks;
    const key = (code) => (k.has(code) ? 1 : 0);
    const curve = (v) => {
      const a = Math.min(1, Math.abs(v));
      return a < 0.08 ? 0 : Math.sign(v) * Math.pow((a - 0.08) / 0.92, 1.5);
    };
    let lx = curve(S.left.x + key('KeyE') - key('KeyQ'));
    let ly = curve(S.left.y + key('KeyR') + key('Space') - key('KeyF') - key('ShiftLeft'));
    let rx = curve(S.right.x + key('KeyD') + key('ArrowRight') - key('KeyA') - key('ArrowLeft'));
    let ry = curve(S.right.y + key('KeyW') + key('ArrowUp') - key('KeyS') - key('ArrowDown'));
    if (locked) lx = ly = rx = ry = 0;
    const dead = d.battery <= 0;
    if (dead) { ly = Math.min(ly, -0.45); rx *= 0.3; ry *= 0.3; } // no power: it sinks

    // ---- wind: slow drift plus gusts, stronger higher up
    this.windT += dt;
    const wt = this.windT, gust = 0.5 + d.pos.y / 220;
    this.wind.set((Math.sin(wt * 0.13) * 3 + Math.sin(wt * 0.71) * 1.6) * gust, 0, (Math.cos(wt * 0.17) * 3 + Math.sin(wt * 0.53 + 1) * 1.6) * gust);

    // ---- yaw with a little inertia
    this.yawV += (-lx * F.yawRate - this.yawV) * Math.min(1, dt * 9);
    this.yaw += this.yawV * dt;

    // ---- horizontal: thrust from tilt, drag, braking, wind
    // From the drone (chase/cockpit) sticks are relative to its nose; on the tabletop
    // they are relative to you, so "up" always means "away from me".
    const fy = riding ? this.yaw : c.viewYaw();
    const fx = -Math.sin(fy), fz = -Math.cos(fy), sx = Math.cos(fy), sz = -Math.sin(fy);
    const boosting = this.boost > 0;
    this.boost = Math.max(0, this.boost - dt);
    const acc = F.accel * (boosting ? 1.6 : 1);
    let ax = (fx * ry + sx * rx) * acc, az = (fz * ry + sz * rx) * acc;
    const vx = d.vel.x, vz = d.vel.z, sp = Math.hypot(vx, vz);
    if (rx === 0 && ry === 0 && !dead) {
      // hands off: lean against the motion to stop
      let bx = -vx * F.brake, bz = -vz * F.brake;
      const bl = Math.hypot(bx, bz);
      if (bl > 22) { bx *= 22 / bl; bz *= 22 / bl; }
      ax = bx; az = bz;
    }
    const thrustX = ax, thrustZ = az; // what the rotors are doing, for the lean
    ax += -vx * F.drag - vx * sp * F.drag2 + this.wind.x * 0.12;
    az += -vz * F.drag - vz * sp * F.drag2 + this.wind.z * 0.12;

    // ---- vertical: the stick commands a climb rate, the drone holds height otherwise
    const here = this.around(d.pos.x, d.pos.z, d.pos.y);
    const wantVy = ly > 0 ? ly * F.climb : ly * F.sink;
    let ay = THREE.MathUtils.clamp((wantVy - d.vel.y) * 4, -F.vertAccel, F.vertAccel);
    const clearance = d.pos.y - here.floor - F.radius;
    if (clearance < 7 && d.vel.y < 0) ay += (1 - Math.max(0, clearance) / 7) * 7; // ground effect cushions a landing

    d.vel.x += ax * dt; d.vel.z += az * dt; d.vel.y += ay * dt;
    this.prev.copy(d.pos);
    d.pos.addScaledVector(d.vel, dt);

    // ---- lean into the thrust, in the drone's own frame
    const nfx = -Math.sin(this.yaw), nfz = -Math.cos(this.yaw), nsx = Math.cos(this.yaw), nsz = -Math.sin(this.yaw);
    const cmdP = (thrustX * nfx + thrustZ * nfz) / F.accel, cmdR = (thrustX * nsx + thrustZ * nsz) / F.accel;
    const tp = THREE.MathUtils.clamp(cmdP * F.maxTilt, -0.78, 0.78);
    const tr = THREE.MathUtils.clamp(cmdR * F.maxTilt, -0.78, 0.78);
    d.tilt.pitch += (tp - d.tilt.pitch) * Math.min(1, dt * 7);
    d.tilt.roll += (tr - d.tilt.roll) * Math.min(1, dt * 7);
    d.heading = this.yaw;

    // ---- what the four motors are doing, straight from the sticks, so the props answer every input
    const m = d.mix;
    if (this.countdown > 0) {
      m.throttle = 0.14 + 0.22 * (1 - Math.max(0, this.countdown) / 3.4); // spooling up on the line
      m.pitch = m.roll = m.yaw = 0;
    } else {
      m.throttle = THREE.MathUtils.clamp(0.5 + ay / 38 + Math.hypot(cmdP, cmdR) * 0.2 + (boosting ? 0.12 : 0), 0.1, 1.1);
      m.pitch = THREE.MathUtils.clamp(tp - d.tilt.pitch, -1, 1) * 2.4 + cmdP * 0.35;
      m.roll = THREE.MathUtils.clamp(tr - d.tilt.roll, -1, 1) * 2.4 + cmdR * 0.35;
      m.yaw = lx * 1.2;
    }

    // ---- collisions: bounce and take damage instead of instantly failing
    const e = this.around(d.pos.x, d.pos.z, d.pos.y);
    if (d.pos.y < e.floor + F.radius) {
      const wasAbove = this.prev.y >= e.floor + F.radius - 0.5;
      if (wasAbove) {
        // came down onto a roof, the ground or the water
        const impact = -d.vel.y;
        d.pos.y = e.floor + F.radius;
        d.vel.y = impact > 6 ? impact * 0.25 : 0;
        d.vel.x *= Math.max(0, 1 - dt * 3); d.vel.z *= Math.max(0, 1 - dt * 3); // skid
        if (impact > 13) this.damage((impact - 13) * 0.06, 'Hard landing');
      } else {
        // flew into the side of something
        const hit = Math.hypot(d.vel.x, d.vel.z);
        d.pos.x = this.prev.x; d.pos.z = this.prev.z;
        d.vel.x *= -0.35; d.vel.z *= -0.35;
        if (hit > 5) this.damage((hit - 5) * 0.03, 'Hit a building');
        else c.sfx?.tap();
      }
    } else if (d.pos.y > e.ceiling - F.radius) {
      // bumped the underside of something overhead (the SkyPark)
      d.pos.y = e.ceiling - F.radius;
      if (d.vel.y > 0) { if (d.vel.y > 8) this.damage((d.vel.y - 8) * 0.03, 'Hit the deck above'); d.vel.y *= -0.3; }
    }
    d.pos.y = Math.min(d.pos.y, 520);
    const b = c.bounds;
    if (d.pos.x < b.x0 || d.pos.x > b.x1) { d.pos.x = THREE.MathUtils.clamp(d.pos.x, b.x0, b.x1); d.vel.x *= -0.3; }
    if (d.pos.z < b.z0 || d.pos.z > b.z1) { d.pos.z = THREE.MathUtils.clamp(d.pos.z, b.z0, b.z1); d.vel.z *= -0.3; }

    d.orient(dt, this.race + this.windT);
    d.trail.push(d.pos, dt);

    // ---- speed feel: the view widens as you go faster, more when boosting
    const speed = d.vel.length();
    this.kick += ((riding ? speed / 46 * 9 + (boosting ? 9 : 0) : 0) - this.kick) * Math.min(1, dt * 4);
    c.fovKick(this.kick);

    // ---- battery: every ring and orb tops it up
    if (running) {
      this.race += dt;
      d.battery = Math.max(0, d.battery - dt * (0.007 + 0.009 * d.throttle));
      if (dead && d.pos.y <= e.floor + F.radius + 0.2 && speed < 2) {
        d.battery = 0.5;
        this.crash('Battery flat.');
      }
    }

    // ---- orbs
    const orbScale = Math.max(1, this.ctx.droneScale() * 0.7);
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (!o.taken && running && d.pos.distanceToSquared(o.p) < 18 * 18) {
        o.taken = true;
        this.orbCount++;
        this.boost = Math.min(3.6, this.boost + 1.3);
        d.battery = Math.min(1, d.battery + 0.02);
        c.sfx?.tap();
        c.sfx?.haptic();
      }
      ORB_M.makeRotationY(this.windT * 1.6 + i);
      const s = o.taken ? 0.0001 : orbScale * (1 + 0.15 * Math.sin(this.windT * 4 + i));
      ORB_M.scale(ORB_S.set(s, s * 1.3, s));
      ORB_M.setPosition(o.p);
      this.orbMesh.setMatrixAt(i, ORB_M);
    }
    this.orbMesh.instanceMatrix.needsUpdate = true;

    // ---- rings
    const gt = this.gates[this.gate];
    if (gt && running && d.pos.distanceTo(gt.p) < gt.size * 0.95) {
      const gm = this.gateMeshes[this.gate];
      gm.material.color.set(0x4ade80);
      gm.material.opacity = 0.2;
      this.gate++;
      this.boost = Math.min(3.6, this.boost + 2.4); // slingshot out of every ring
      d.battery = Math.min(1, d.battery + 0.09);
      this.hull = Math.min(1, this.hull + 0.15);
      c.sfx?.whoosh();
      c.sfx?.haptic();
      if (this.gate >= this.gates.length) this.finish();
      else {
        const nm = this.gateMeshes[this.gate];
        nm.material.color.set(0xfacc15);
        nm.material.opacity = 1;
        c.bigText(`${this.gate}/${this.gates.length}`, true);
        this.flashUntil = this.race + 0.9;
      }
    }
    if (this.flashUntil && this.race > this.flashUntil && this.countdown <= 0 && !this.finished) { c.bigText(''); this.flashUntil = 0; }
    const next = this.gates[this.gate];
    this.beacon.visible = !!next && !this.finished;
    if (next) {
      this.beacon.position.copy(next.p).y += 250 + next.size;
      this.gateMeshes[this.gate].rotation.z += dt;
    }

    if (this.countdown <= 0) this.clock += dt;
    this.updateRivals(dt, running);
    this.updateWash(dt, d, e.floor);
    this.time = this.race;

    // ---- HUD
    const myProgress = this.finished ? 99 : this.progress(d.pos, this.gate);
    this.place = 1 + this.rivals.filter((r) => (r.done ? !this.finished || r.done < this.finishTime : this.progress(r.d.pos, r.gate) > myProgress && !this.finished)).length;
    const kmh = Math.round(speed * 3.6);
    c.hud.summary(
      this.finished ? `${ORDINAL[this.place - 1]} · ${fmtT(this.race)}${this.medal ? ` · ${this.medal}` : ''}` : `${ORDINAL[this.place - 1]} · Ring ${this.gate + 1}/${this.gates.length} · ${kmh} km/h`,
      this.finished ? 'ok' : d.battery < 0.2 || this.hull < 0.35 ? 'bad' : this.place === 1 ? 'ok' : '',
    );
    c.hud.rows([
      { k: 'Position', v: `${ORDINAL[this.place - 1]} of 3`, cls: this.place === 1 ? 'ok' : '' },
      { k: 'Ring', v: this.finished ? 'Finished' : `${this.gate + 1} / ${this.gates.length} · ${next?.name || ''}` },
      { k: 'Speed', v: `${kmh} km/h${boosting ? ' · boost' : ''}` },
      { k: 'Altitude', v: `${Math.round(d.pos.y)} m` },
      { k: 'Orbs', v: `${this.orbCount} / ${this.orbs.length}` },
      { k: 'Gold / silver', v: `${fmtT(this.medals.gold)} / ${fmtT(this.medals.silver)}` },
      { k: 'Best', v: this.best ? fmtT(this.best) : '–' },
      { meter: this.hull, k: 'Airframe' },
      { meter: d.battery, k: 'Battery' },
    ]);
  }

  // Rivals fly the same rings on their own. They ease off a little when far ahead and
  // push when far behind, so the race stays close without ever being handed to you.
  updateRivals(dt, running) {
    const myProgress = this.finished ? this.gates.length : this.progress(this.drone.pos, this.gate);
    for (const r of this.rivals) {
      const rd = r.d;
      if (!running && !this.finished) { rd.setTarget(null); rd.vel.set(0, 0, 0); rd.orient(dt, this.windT); continue; }
      if (r.done) { rd.setTarget(rd.pos.clone().setY(60)); rd.update(dt, this.windT); continue; }
      const wp = this.route[r.wp];
      const gap = this.progress(rd.pos, r.gate) - myProgress;
      rd.maxSpeed = r.speed * THREE.MathUtils.clamp(1 - gap * 0.18, 0.8, 1.12);
      // slow right down to line up for the gap between the towers, as a careful pilot would
      const tight = (wp.gate >= 0 && this.gates[wp.gate].direct) || this.gates[r.gate + 1]?.direct;
      if (tight) rd.maxSpeed = Math.min(rd.maxSpeed, 28);
      // aim through the waypoint, not at it, so they carry speed round the course
      rd.setTarget(RV.copy(wp.p).addScaledVector(wp.dir, 55));
      rd.update(dt, this.windT);
      // reached once it has crossed the waypoint's plane
      if (RV.subVectors(rd.pos, wp.p).dot(wp.dir) > -8) {
        if (wp.gate >= 0) r.gate = wp.gate + 1;
        r.wp++;
        if (r.wp >= this.route.length) {
          r.done = this.clock; // raw time: rivals collect no penalties
          if (!this.finished) this.ctx.toast(`${r.name} has finished.`);
        }
      }
    }
  }

  // Expanding rings on the surface under the drone when it is low: stronger with more throttle.
  updateWash(dt, d, floor) {
    const height = d.pos.y - floor;
    this.washT -= dt * (0.6 + d.throttle * 2.2);
    if (this.washT <= 0 && height < 45 && d.mesh.visible) {
      this.washT = 0.5;
      const w = this.wash.reduce((a, b) => (a.age > b.age ? a : b));
      w.age = 0;
      w.m.position.set(d.pos.x, floor + 0.8, d.pos.z);
      w.power = d.throttle * (1 - height / 45);
    }
    for (const w of this.wash) {
      w.age += dt;
      const k = w.age / 1.1;
      w.m.visible = k < 1;
      if (k < 1) {
        w.m.scale.setScalar(6 + k * 34);
        w.m.material.opacity = (1 - k) * 0.55 * (w.power || 0);
      }
    }
  }

  damage(amount, why) {
    this.hull -= amount;
    this.ctx.sfx?.bad();
    this.ctx.sfx?.haptic(2);
    this.ctx.shake(Math.min(1, 0.35 + amount * 3));
    if (this.hull <= 0) this.crash(`${why}: airframe wrecked.`);
  }
  finish() {
    this.finished = true;
    this.finishTime = this.race;
    const t = this.race;
    const place = 1 + this.rivals.filter((r) => r.done).length;
    this.medal = t <= this.medals.gold ? 'Gold' : t <= this.medals.silver ? 'Silver' : t <= this.medals.bronze ? 'Bronze' : '';
    const newBest = !this.best || t < this.best;
    if (newBest) { this.best = t; safeSet('bay-best-circuit', String(t)); }
    this.ctx.bigText(ORDINAL[place - 1]);
    this.ctx.toast(
      `${place === 1 ? 'You won' : `You finished ${ORDINAL[place - 1]}`} in ${fmtT(t)}${this.medal ? `, ${this.medal.toLowerCase()} time` : ''}${this.penalty ? ` (${this.penalty} s of penalties)` : ''}${newBest ? '. New best!' : '.'}`,
      7000, [{ text: 'Race again', handler: () => { this.reset(); } }],
    );
    this.ctx.hud.flash('ok');
  }
  stop() {
    this.ctx.bigText('');
    this.ctx.reticle(false);
    this.ctx.fovKick(0);
    this.ctx.leaveRide();
    super.stop();
  }
}
const ORB_M = new THREE.Matrix4();
const ORB_S = new THREE.Vector3();
const RV = new THREE.Vector3();

// ===================================================================
// 5. Rogue drone intercept over the restricted zone
// ===================================================================
export class Intercept extends Scenario {
  static title = 'Counter-drone';
  constructor(ctx) {
    super(ctx);
    this.zoneCenter = (ctx.anchors.skypark || ctx.anchors.bay).clone().setY(0);
    this.zoneR = 520;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(this.zoneR, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide }),
    );
    dome.scale.y = 0.5;
    dome.position.copy(this.zoneCenter);
    this.group.add(dome);
    const ring = new THREE.Mesh(new THREE.RingGeometry(this.zoneR - 3, this.zoneR, 96), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(this.zoneCenter).setY(1.5);
    this.group.add(ring);
    // radar sweep
    const sweep = new THREE.Mesh(
      new THREE.CircleGeometry(this.zoneR, 48, 0, 0.5),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }),
    );
    sweep.rotation.x = -Math.PI / 2;
    sweep.position.copy(this.zoneCenter).setY(2);
    this.group.add(sweep);
    this.sweep = sweep;

    this.base = ctx.anchors.barrage.clone().setY(12);
    this.interceptors = [0x39d0ff, 0x60a5fa, 0x22d3ee].map((c, i) => {
      const d = this.addDrone({ color: c, name: `INT-${i + 1}`, maxSpeed: 42, accel: 22 });
      d.pos.copy(this.base).add(new THREE.Vector3(i * 12, 0, 0));
      d.home = d.pos.clone();
      d.state = 'ready';
      return d;
    });
    this.rogues = [];
    this.caught = 0;
    this.breaches = 0;
    this.wave = 0;
    this.nextWave = 2;
    this.auto = true;
    ctx.hud.open(Intercept.title, [
      this.speedAction(),
      { label: 'Auto defend: on', onClick: (btn) => { this.auto = !this.auto; btn.textContent = `Auto defend: ${this.auto ? 'on' : 'off'}`; } },
      { label: 'Launch now', primary: true, onClick: () => this.launchAll() },
    ]);
    ctx.toast('Restricted airspace over Marina Bay Sands. Rogue drones incoming from the sea.');
  }
  fpvTarget() { return this.interceptors[0]; }
  spawnWave() {
    this.wave++;
    const count = Math.min(3, 1 + Math.floor(this.wave / 2));
    for (let i = 0; i < count; i++) {
      const a = -Math.PI / 2 + rnd(-0.9, 0.9); // from the south (sea side)
      const r = 1250;
      const d = this.addDrone({ color: 0xff3b30, name: `UNK-${this.wave}${String.fromCharCode(65 + i)}`, maxSpeed: rnd(14, 19), accel: 6 });
      d.pos.set(this.zoneCenter.x + Math.cos(a) * r, rnd(60, 140), this.zoneCenter.z - Math.sin(a) * r);
      d.goal = (this.ctx.anchors[['skypark', 'flyer', 'artScience', 'merlion'][Math.floor(Math.random() * 4)]] || this.zoneCenter).clone();
      d.goal.y += 30;
      d.state = 'inbound';
      this.rogues.push(d);
    }
    this.ctx.toast(`Wave ${this.wave}: ${count} unidentified drone${count > 1 ? 's' : ''} detected.`);
    this.ctx.hud.flash('warn');
  }
  launchAll() {
    for (const d of this.interceptors) if (d.state === 'ready') d.state = 'hunt';
  }
  update(dt) {
    this.sweep.rotation.z += dt * 1.6;
    this.nextWave -= dt;
    if (this.nextWave <= 0 && this.rogues.filter((r) => r.state === 'inbound').length === 0) {
      this.spawnWave();
      this.nextWave = 18;
    }
    const active = this.rogues.filter((r) => r.state === 'inbound');
    for (const r of this.rogues) {
      if (r.state === 'inbound') {
        r.setTarget(r.goal);
        if (r.pos.distanceTo(r.goal) < 20) {
          r.state = 'breach';
          this.breaches++;
          this.ctx.toast(`${r.name} reached its target!`);
          this.ctx.hud.flash('bad');
        }
      } else if (r.state === 'captured') {
        r.pos.copy(r.captor.pos).add(new THREE.Vector3(0, -DRONE_SPAN * 1.2, 0));
        r.vel.copy(r.captor.vel);
      } else if (r.state === 'breach') {
        r.setTarget(r.goal.clone().add(new THREE.Vector3(Math.sin(this.time) * 15, 0, Math.cos(this.time) * 15)));
      }
      if (r.state !== 'captured') r.update(dt, this.time);
      else { r.orient(dt, this.time); r.trail.push(r.pos, dt); }
    }
    // interceptor logic
    for (const d of this.interceptors) {
      if (d.state === 'ready' && this.auto && active.some((r) => r.pos.distanceTo(this.zoneCenter) < this.zoneR * 1.6)) d.state = 'hunt';
      if (d.state === 'hunt') {
        const taken = new Set(this.interceptors.filter((o) => o !== d && o.prey).map((o) => o.prey));
        if (!d.prey || d.prey.state !== 'inbound') {
          d.prey = active.filter((r) => !taken.has(r)).sort((a, b) => a.pos.distanceTo(d.pos) - b.pos.distanceTo(d.pos))[0] || active[0] || null;
        }
        if (!d.prey) { d.state = 'rtb'; continue; }
        // lead the target
        const p = d.prey;
        const tti = d.pos.distanceTo(p.pos) / d.maxSpeed;
        d.setTarget(p.pos.clone().addScaledVector(p.vel, Math.min(tti, 6)), 42);
        if (d.pos.distanceTo(p.pos) < 10) {
          p.state = 'captured';
          p.captor = d;
          d.state = 'tow';
          this.caught++;
          this.ctx.toast(`${d.name} netted ${p.name}. Towing to the Barrage.`);
          this.addNet(d);
        }
      } else if (d.state === 'tow') {
        d.setTarget(d.home.clone().add(new THREE.Vector3(0, 20, 0)), 22);
        if (d.arrived(6)) {
          const p = d.prey;
          p.state = 'impounded';
          p.dispose();
          this.ctx.labels.remove(`r${p.name}`);
          this.rogues = this.rogues.filter((x) => x !== p);
          d.prey = null;
          d.state = active.length ? 'hunt' : 'rtb';
          if (d.net) { d.mesh.remove(d.net); d.net = null; }
          d.battery = Math.min(1, d.battery + 0.3);
        }
      } else if (d.state === 'rtb') {
        d.setTarget(d.home);
        if (d.arrived(2)) d.state = 'ready';
        if (active.length && this.auto) d.state = 'hunt';
      }
      d.update(dt, this.time);
    }
    const nearest = active.map((r) => Math.hypot(r.pos.x - this.zoneCenter.x, r.pos.z - this.zoneCenter.z)).sort((a, b) => a - b)[0];
    this.ctx.hud.summary(active.length ? `${active.length} threat${active.length > 1 ? 's' : ''} · ${this.caught} caught` : `Clear · ${this.caught} caught`, active.length ? 'bad' : 'ok');
    this.ctx.hud.rows([
      { k: 'Wave', v: String(this.wave) },
      { k: 'Threats airborne', v: String(active.length), cls: active.length ? 'bad' : 'ok' },
      { k: 'Nearest threat', v: nearest != null ? (nearest < this.zoneR ? `INSIDE · ${fmtM(nearest)}` : fmtM(nearest - this.zoneR) + ' out') : '–', cls: nearest != null && nearest < this.zoneR ? 'bad' : '' },
      { k: 'Captured', v: String(this.caught), cls: 'ok' },
      { k: 'Breaches', v: String(this.breaches), cls: this.breaches ? 'bad' : '' },
      ...this.interceptors.map((d) => ({ k: d.name, v: `${d.state}${d.prey ? ` → ${d.prey.name}` : ''}` })),
    ]);
  }
  addNet(d) {
    const net = new THREE.Mesh(new THREE.SphereGeometry(DRONE_SPAN * 0.9, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.6 }));
    net.position.y = -DRONE_SPAN * 1.2;
    d.mesh.add(net);
    d.net = net;
  }
}

// ===================================================================
// 0. Ambient traffic: runs whenever no scenario is selected, with no HUD
// ===================================================================
export class Ambient extends Scenario {
  constructor(ctx) {
    super(ctx);
    const A = ctx.anchors;
    const stops = [A.merlion, A.helix, A.artScience, A.flyer, A.supertrees, A.skypark, A.barrage, A.bay].filter(Boolean);
    const colors = [0xff7a45, 0x39d0ff, 0xa3e635, 0xf472b6];
    colors.forEach((c, i) => {
      const d = this.addDrone({ color: c, name: `P-${i + 1}`, maxSpeed: 20, accel: 7, trail: true });
      d.stop = (i * 2) % stops.length;
      d.pos.copy(stops[d.stop]).setY(120 + i * 25);
      d.dirn = i % 2 ? 1 : -1;
    });
    this.stops = stops;
  }
  tick(dt, t) {
    const sdt = Math.min(dt, 0.05);
    this.time += sdt;
    for (const d of this.drones) {
      const a = this.stops[d.stop];
      // cruise above whatever is under the next leg
      const want = Math.max(this.ctx.field.maxAround(a.x, a.z, 40), a.y) + 45;
      d.setTarget(new THREE.Vector3(a.x, want, a.z));
      if (Math.hypot(d.pos.x - a.x, d.pos.z - a.z) < 30) d.stop = (d.stop + d.dirn + this.stops.length) % this.stops.length;
      d.update(sdt, t);
    }
  }
}

function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k, v) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } }

export const SCENARIOS = { ambient: Ambient, delivery: Delivery, pilot: Pilot, intercept: Intercept };
