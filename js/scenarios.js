// Drone scenarios. Each scenario owns its objects and cleans them up in stop().
//
// ctx = {
//   root: THREE.Group (city space, metres), field: HeightField, anchors, data, bounds,
//   hud, toast, labels, sfx, isWater(x, z), setNight(bool),
//   ride(): put the viewer on this scenario's fpvTarget(), leaveRide(), fpv(): riding now?
//   sticks: { left: {x,y}, right: {x,y} }, keys: Set of pressed key codes, viewYaw(): phone heading
//   place(text), viewLabel(text), bigText(text, small): bits of on-screen text
// }

import * as THREE from 'three';
import { Drone, Trail, DRONE_SPAN } from './drone.js';
import { toWorld } from './city.js';

const fmtM = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);
const fmtT = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pct = (v) => `${Math.round(v * 100)}%`;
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
// 3. Search & rescue in the bay
// ===================================================================
export class Rescue extends Scenario {
  static title = 'Search & rescue';
  constructor(ctx) {
    super(ctx);
    this.speed = 3;
    ctx.hud.open(Rescue.title, [this.speedAction(), { label: 'New incident', onClick: () => this.reset() }]);
    this.reset();
  }
  reset() {
    for (const d of this.drones) d.dispose();
    this.drones = [];
    for (const id of this.labelIds) this.ctx.labels.remove(id);
    this.labelIds = [];
    while (this.group.children.length) {
      const o = this.group.children.pop();
      o.traverse?.((c) => { c.geometry?.dispose(); });
    }
    this.time = 0;
    this.found = false;
    this.phase = 'search';

    // pick a casualty location on open water near the bay
    const c = this.ctx.anchors.bay;
    let target = null;
    for (let i = 0; i < 400 && !target; i++) {
      const x = c.x + rnd(-420, 420), z = c.z + rnd(-320, 320);
      if (this.ctx.isWater(x, z) && this.ctx.isWater(x + 15, z) && this.ctx.isWater(x, z + 15)) target = new THREE.Vector3(x, 0.6, z);
    }
    this.target = target || c.clone().setY(0.6);

    const person = new THREE.Group();
    const buoy = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.8, 8, 16), new THREE.MeshStandardMaterial({ color: 0xff5a1f, emissive: 0xff5a1f, emissiveIntensity: 0.3 }));
    buoy.rotation.x = Math.PI / 2;
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.2, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffd7b0 }));
    head.position.y = 1;
    person.add(buoy, head);
    person.position.copy(this.target);
    person.visible = false;
    this.person = person;
    this.group.add(person);

    // search area and lanes
    const area = { x0: c.x - 460, x1: c.x + 460, z0: c.z - 340, z1: c.z + 340 };
    this.area = area;
    const box = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(area.x1 - area.x0, 60, area.z1 - area.z0)),
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.6 }),
    );
    box.position.set((area.x0 + area.x1) / 2, 30, (area.z0 + area.z1) / 2);
    this.group.add(box);

    this.sensor = 38;
    const lane = this.sensor * 1.8;
    const n = 4;
    const stripW = (area.x1 - area.x0) / n;
    const launch = this.ctx.anchors.barrage.clone().setY(12);
    const colors = [0x39d0ff, 0xa3e635, 0xf472b6, 0xfacc15];
    for (let i = 0; i < n; i++) {
      const d = this.addDrone({ color: colors[i], name: `SAR-${i + 1}`, maxSpeed: 20, accel: 8 });
      d.pos.copy(launch).add(new THREE.Vector3(i * 10, 0, 0));
      const wps = [];
      const sx0 = area.x0 + i * stripW + lane / 2, sx1 = area.x0 + (i + 1) * stripW - lane / 2;
      let row = 0;
      for (let z = area.z1 - lane / 2; z > area.z0; z -= lane, row++) {
        const xs = row % 2 ? [sx1, sx0] : [sx0, sx1];
        wps.push(new THREE.Vector3(xs[0], 45, z), new THREE.Vector3(xs[1], 45, z));
      }
      d.wps = wps;
      d.wp = 0;
      d.state = 'transit';
      // sensor footprint cone
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(this.sensor, 44, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: colors[i], transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
      );
      cone.position.y = -22;
      d.mesh.add(cone);
      d.cone = cone;
      // coverage trail drawn at sea level
      d.cover = new Trail(this.group, colors[i], 400);
    }
    this.covered = 0;
    this.boat = null;
    this.ctx.toast('Mayday: swimmer reported in Marina Bay. Drones launching from the Barrage.');
  }
  update(dt) {
    const T = this.target;
    for (const d of this.drones) {
      if (this.phase === 'search') {
        const wp = d.wps[d.wp];
        if (wp) {
          d.setTarget(wp, 20);
          if (d.arrived(5)) d.wp++;
        } else d.setTarget(d.pos.clone().setY(60));
        const dx = d.pos.x - T.x, dz = d.pos.z - T.z;
        if (Math.hypot(dx, dz) < this.sensor && d.pos.y < 70 && d.wp > 0) this.onFound(d);
      } else if (this.phase === 'assist') {
        const k = this.drones.indexOf(d);
        const a = this.time * 0.6 + (k / this.drones.length) * Math.PI * 2;
        const r = d === this.finder ? 0 : 28;
        d.setTarget(new THREE.Vector3(T.x + Math.cos(a) * r, d === this.finder ? 18 : 30, T.z + Math.sin(a) * r), 16);
      }
      d.update(dt, this.time);
      d.cover.push(new THREE.Vector3(d.pos.x, 1.2, d.pos.z), dt);
    }
    if (this.phase === 'search') {
      const done = this.drones.reduce((s, d) => s + d.wp / Math.max(1, d.wps.length), 0) / this.drones.length;
      this.covered = done;
      if (done >= 1 && !this.found) {
        this.ctx.toast('Search pattern complete, no contact. Starting a new incident.');
        this.reset();
        return;
      }
    }
    if (this.boat) {
      const b = this.boat;
      const to = new THREE.Vector3().subVectors(T, b.position).setY(0);
      const dist = to.length();
      if (dist > 8) {
        b.position.addScaledVector(to.normalize(), Math.min(dist, 9 * dt));
        b.rotation.y = Math.atan2(-to.x, -to.z);
        this.wake.push(b.position.clone().setY(0.8), dt);
      } else if (this.phase !== 'rescued') {
        this.phase = 'rescued';
        this.person.visible = false;
        this.ctx.toast('Swimmer recovered by the rescue boat.');
        this.ctx.hud.flash('ok');
      }
    }
    if (this.person.visible) this.person.position.y = 0.6 + Math.sin(this.time * 2) * 0.25;
    const rows = [
      { k: 'Status', v: this.phase === 'search' ? 'Searching' : this.phase === 'assist' ? 'Casualty located' : 'Rescued', cls: this.phase === 'search' ? 'warn' : 'ok' },
      { k: 'Area covered', v: pct(this.covered) },
    ];
    if (this.foundAt) rows.push({ k: 'Time to locate', v: fmtT(this.foundAt) });
    if (this.boat && this.phase !== 'rescued') rows.push({ k: 'Boat ETA', v: `${Math.ceil(this.boat.position.distanceTo(T) / 9)} s` });
    rows.push(...this.drones.map((d) => ({ k: d.name, v: `alt ${Math.round(d.pos.y)} m · batt ${pct(d.battery)}` })));
    this.ctx.hud.summary(this.phase === 'search' ? `Searching ${pct(this.covered)}` : this.phase === 'assist' ? 'Swimmer found' : 'Rescued', this.phase === 'search' ? 'warn' : 'ok');
    this.ctx.hud.rows(rows);
  }
  onFound(d) {
    if (this.found) return;
    this.found = true;
    this.finder = d;
    this.foundAt = this.time;
    this.phase = 'assist';
    this.person.visible = true;
    this.label('casualty', 'Casualty', () => this.person.position, 'alert');
    this.ctx.toast(`${d.name} has visual on the swimmer. Holding position, boat dispatched.`);
    this.ctx.hud.flash('warn');
    // beacon
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 120, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    beacon.position.copy(this.target).setY(60);
    this.group.add(beacon);
    // boat starts from the nearest open-water point roughly 350 m away
    const T = this.target;
    let start = null;
    for (let i = 0; i < 200 && !start; i++) {
      const a = Math.random() * Math.PI * 2, r = rnd(250, 420);
      const p = new THREE.Vector3(T.x + Math.cos(a) * r, 0.8, T.z + Math.sin(a) * r);
      let ok = true;
      for (let k = 0; k <= 10 && ok; k++) {
        const q = p.clone().lerp(T, k / 10);
        if (!this.ctx.isWater(q.x, q.z)) ok = false;
      }
      if (ok) start = p;
    }
    start = start || T.clone().add(new THREE.Vector3(200, 0, 0));
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(5, 2, 13), new THREE.MeshStandardMaterial({ color: 0xff6b00 }));
    const cab = new THREE.Mesh(new THREE.BoxGeometry(4, 2.4, 4), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    cab.position.set(0, 2, 1);
    boat.add(hull, cab);
    boat.scale.setScalar(1.6);
    boat.position.copy(start);
    this.group.add(boat);
    this.boat = boat;
    this.wake = new Trail(this.group, 0xffffff, 120);
    this.label('boat', 'Rescue boat', () => boat.position, '');
  }
}

// ===================================================================
// 4. Fly it yourself: twin sticks, a real flight model, a ring race against the clock
// ===================================================================
const FLY = {
  accel: 26,        // m/s² of horizontal thrust at full stick
  drag: 0.42,       // linear drag (1/s)
  drag2: 0.003,     // quadratic drag (1/m): together they cap speed near 46 m/s
  brake: 2.4,       // sticks centred: the drone actively brakes, like a GPS-hold drone
  climb: 18,        // m/s at full up
  sink: 14,         // m/s at full down
  vertAccel: 16,
  yawRate: 2.4,     // rad/s at full stick
  maxTilt: 0.6,     // rad of lean at full thrust
  radius: 4,        // collision clearance
};
const VIEWS = ['chase', 'cockpit', 'table'];
const VIEW_NAMES = { chase: 'Chase', cockpit: 'Cockpit', table: 'Tabletop' };

export class Pilot extends Scenario {
  static title = 'Fly';
  constructor(ctx) {
    super(ctx);
    const A = ctx.anchors;
    const gates = [];
    const g = (p, name, size = 28) => p && gates.push({ p: p.clone(), name, size });
    g(A.merlion && A.merlion.clone().add(new THREE.Vector3(140, 30, 0)), 'Merlion');
    g(A.helix && A.helix.clone().setY(34), 'Helix Bridge');
    g(A.artScience && A.artScience.clone().setY(90), 'ArtScience');
    g(A.flyer, 'Flyer hub', 36);
    g(A.supertrees && A.supertrees.clone().setY(75), 'Supertrees');
    g(A.skypark && A.skypark.clone().add(new THREE.Vector3(0, 28, 0)), 'SkyPark', 32);
    g(A.barrage && A.barrage.clone().setY(34), 'Barrage');
    this.gates = gates;
    this.gateMeshes = gates.map((gt, i) => {
      const m = new THREE.Mesh(
        new THREE.TorusGeometry(gt.size, 1.8, 8, 40),
        new THREE.MeshBasicMaterial({ color: 0x39d0ff, transparent: true, opacity: 0.35 }),
      );
      m.position.copy(gt.p);
      const next = gates[i + 1]?.p || gt.p.clone().add(new THREE.Vector3(1, 0, 0));
      const prev = gates[i - 1]?.p || gt.p.clone().add(new THREE.Vector3(-1, 0, 0));
      const dir = new THREE.Vector3().subVectors(next, prev).setY(0).normalize();
      m.lookAt(gt.p.clone().add(dir));
      this.group.add(m);
      this.label(`gate${i}`, `${i + 1}. ${gt.name}`, () => (i === this.gate && !this.finished ? m.position : null), '');
      return m;
    });
    const fi = gates.findIndex((x) => x.name.startsWith('Flyer'));
    if (fi >= 0) this.gateMeshes[fi].rotation.set(0, ctx.data.landmarks.flyerAngle ?? 0.55, 0); // sits in the wheel plane
    // light beam over the next ring so it is easy to find
    this.beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(2.5, 2.5, 500, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.group.add(this.beacon);

    const d = this.addDrone({ color: 0xfacc15, name: 'YOU' });
    d.lockHeading = true;
    d.liveYaw = true;
    d.tilt = { pitch: 0, roll: 0 };
    d.eyeFn = () => this.eyeOffset();
    this.drone = d;
    this.spawn = (A.merlion || A.bay).clone().setY(26).add(new THREE.Vector3(40, 0, 0));
    this.flyer = A.flyer || null;

    // medal times from the course length
    let len = this.spawn.distanceTo(gates[0].p);
    for (let i = 1; i < gates.length; i++) len += gates[i].p.distanceTo(gates[i - 1].p);
    this.medals = { gold: len / 37, silver: len / 29, bronze: len / 21 };
    this.best = Number(safeGet('bay-best-fly') || 0);
    this.view = 'chase';
    this.yaw = 0;
    this.yawV = 0;
    this.windT = Math.random() * 100;
    this.wind = new THREE.Vector3();
    this.prev = new THREE.Vector3();
    this.reset();
    ctx.hud.open(Pilot.title, [
      { label: 'Restart', onClick: () => this.reset() },
      { label: 'Change view', primary: true, onClick: () => this.cycleView() },
    ]);
  }
  onStart() {
    this.applyView();
    this.ctx.toast('Left stick: up, down and turn. Right stick: move. Fly through the rings in order.', 5200);
  }
  // AR was started after this scenario was chosen: take the seat now
  onLive() { this.applyView(); }
  fpvTarget() { return this.drone; }
  pointerTargets() {
    const gt = this.gates[this.gate];
    return gt && !this.finished ? [{ pos: gt.p, color: '#facc15' }] : [];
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

  // Height of whatever is under (x, z). The height map treats the Flyer as a solid
  // 165 m cylinder so other drones route around it; the pilot may thread the wheel,
  // so here it is only its low terminal building.
  groundAt(x, z) {
    if (this.flyer && Math.hypot(x - this.flyer.x, z - this.flyer.z) < 46) return 12;
    return this.ctx.field.at(x, z);
  }

  // ---- race state
  reset() {
    this.gate = 0;
    this.race = 0;
    this.crashes = 0;
    this.penalty = 0;
    this.finished = false;
    this.boost = 0;
    this.countdown = 3.4;
    this.drone.battery = 1;
    this.gateMeshes.forEach((m, i) => { m.material.color.set(i === 0 ? 0xfacc15 : 0x39d0ff); m.material.opacity = i === 0 ? 1 : 0.35; });
    this.respawn();
  }
  respawn() {
    const d = this.drone;
    const at = this.gate > 0 ? this.gates[this.gate - 1].p : this.spawn;
    d.pos.copy(at);
    d.vel.set(0, 0, 0);
    d.trail.clear();
    this.hull = 1;
    this.yawV = 0;
    // face the next ring
    const next = this.gates[Math.min(this.gate, this.gates.length - 1)].p;
    this.yaw = Math.atan2(-(next.x - at.x), -(next.z - at.z));
    d.heading = this.yaw;
    this.prev.copy(d.pos);
  }
  crash(reason) {
    this.crashes++;
    this.penalty += 5;
    this.race += 5;
    this.ctx.toast(`${reason} +5 s. Back at the last ring.`);
    this.ctx.hud.flash('bad');
    this.respawn();
  }

  update(dt) {
    const d = this.drone, c = this.ctx, F = FLY;
    const riding = c.fpv();
    // if the viewer stepped off the drone some other way, the sticks switch to tabletop rules
    if (riding) this.rode = true;
    else if (this.rode && this.view !== 'table') { this.view = 'table'; c.viewLabel(VIEW_NAMES.table); }
    d.mesh.visible = !(riding && this.view === 'cockpit'); // don't draw our own airframe across the cockpit view

    // ---- countdown
    let locked = this.finished;
    if (this.countdown > 0) {
      this.countdown -= dt;
      locked = true;
      const n = Math.ceil(this.countdown - 0.4);
      c.bigText(n > 0 ? String(n) : 'GO');
      if (this.countdown <= 0) { c.bigText(''); c.sfx?.ok(); } else if (n !== this.lastCount) { this.lastCount = n; c.sfx?.tap(); }
    }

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
    const boost = this.boost > 0 ? 1.6 : 1;
    this.boost = Math.max(0, this.boost - dt);
    const acc = F.accel * boost;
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
    const ground = this.groundAt(d.pos.x, d.pos.z);
    const wantVy = ly > 0 ? ly * F.climb : ly * F.sink;
    let ay = THREE.MathUtils.clamp((wantVy - d.vel.y) * 4, -F.vertAccel, F.vertAccel);
    const clearance = d.pos.y - ground - F.radius;
    if (clearance < 7 && d.vel.y < 0) ay += (1 - Math.max(0, clearance) / 7) * 7; // ground effect cushions a landing

    d.vel.x += ax * dt; d.vel.z += az * dt; d.vel.y += ay * dt;
    this.prev.copy(d.pos);
    d.pos.addScaledVector(d.vel, dt);

    // ---- lean into the thrust, in the drone's own frame
    const nfx = -Math.sin(this.yaw), nfz = -Math.cos(this.yaw), nsx = Math.cos(this.yaw), nsz = -Math.sin(this.yaw);
    const tp = THREE.MathUtils.clamp(((thrustX * nfx + thrustZ * nfz) / F.accel) * F.maxTilt, -0.75, 0.75);
    const tr = THREE.MathUtils.clamp(((thrustX * nsx + thrustZ * nsz) / F.accel) * F.maxTilt, -0.75, 0.75);
    d.tilt.pitch += (tp - d.tilt.pitch) * Math.min(1, dt * 7);
    d.tilt.roll += (tr - d.tilt.roll) * Math.min(1, dt * 7);
    d.heading = this.yaw;
    d.throttle = Math.min(1, 0.25 + Math.hypot(thrustX, thrustZ) / (F.accel * 1.6) + Math.max(0, ay) / 30);

    // ---- collisions: bounce and take damage instead of instantly failing
    const gNow = this.groundAt(d.pos.x, d.pos.z);
    if (d.pos.y < gNow + F.radius) {
      const wasAbove = this.prev.y >= gNow + F.radius - 0.5;
      if (wasAbove) {
        // came down onto a roof, the ground or the water
        const impact = -d.vel.y;
        d.pos.y = gNow + F.radius;
        d.vel.y = impact > 6 ? impact * 0.25 : 0;
        d.vel.x *= Math.max(0, 1 - dt * 3); d.vel.z *= Math.max(0, 1 - dt * 3); // skid
        if (impact > 13) this.damage((impact - 13) * 0.06, 'Hard landing');
      } else {
        // flew into the side of something
        const hit = Math.hypot(d.vel.x, d.vel.z);
        d.pos.x = this.prev.x; d.pos.z = this.prev.z;
        d.vel.x *= -0.35; d.vel.z *= -0.35;
        if (hit > 5) this.damage((hit - 5) * 0.035, 'Hit a building');
        else c.sfx?.tap();
      }
    }
    d.pos.y = Math.min(d.pos.y, 520);
    const b = c.bounds;
    if (d.pos.x < b.x0 || d.pos.x > b.x1) { d.pos.x = THREE.MathUtils.clamp(d.pos.x, b.x0, b.x1); d.vel.x *= -0.3; }
    if (d.pos.z < b.z0 || d.pos.z > b.z1) { d.pos.z = THREE.MathUtils.clamp(d.pos.z, b.z0, b.z1); d.vel.z *= -0.3; }

    d.orient(dt, this.race + this.windT);
    d.trail.push(d.pos, dt);

    // ---- battery: it is the clock you fly against; every ring tops it up
    const running = !locked && !this.finished;
    if (running) {
      this.race += dt;
      d.battery = Math.max(0, d.battery - dt * (0.005 + 0.007 * d.throttle));
      if (dead && d.pos.y <= gNow + F.radius + 0.2 && d.vel.length() < 2) {
        d.battery = 0.5;
        this.crash('Battery flat.');
      }
    }

    // ---- rings
    const gt = this.gates[this.gate];
    if (gt && running && d.pos.distanceTo(gt.p) < gt.size * 0.95) {
      const m = this.gateMeshes[this.gate];
      m.material.color.set(0x4ade80);
      m.material.opacity = 0.2;
      this.gate++;
      this.boost = 2.6; // slingshot out of every ring
      d.battery = Math.min(1, d.battery + 0.14);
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
    this.time = this.race;

    // ---- HUD
    const kmh = Math.round(d.vel.length() * 3.6);
    c.hud.summary(
      this.finished ? `${this.medal || 'Done'} · ${fmtT(this.race)}` : `Ring ${this.gate + 1}/${this.gates.length} · ${fmtT(this.race)} · ${kmh} km/h`,
      this.finished ? 'ok' : d.battery < 0.2 || this.hull < 0.35 ? 'bad' : '',
    );
    c.hud.rows([
      { k: 'Ring', v: this.finished ? 'Finished' : `${this.gate + 1} / ${this.gates.length} · ${next?.name || ''}`, cls: this.finished ? 'ok' : '' },
      { k: 'To ring', v: next ? fmtM(d.pos.distanceTo(next.p)) : '–' },
      { k: 'Speed', v: `${kmh} km/h${this.boost > 0 ? ' · boost' : ''}` },
      { k: 'Altitude', v: `${Math.round(d.pos.y)} m` },
      { k: 'Wind', v: `${Math.round(this.wind.length() * 3.6)} km/h` },
      { k: 'Gold / silver', v: `${fmtT(this.medals.gold)} / ${fmtT(this.medals.silver)}` },
      { k: 'Best', v: this.best ? fmtT(this.best) : '–' },
      { meter: this.hull, k: 'Airframe' },
      { meter: d.battery, k: 'Battery' },
    ]);
  }
  damage(amount, why) {
    this.hull -= amount;
    this.ctx.sfx?.bad();
    this.ctx.sfx?.haptic(2);
    if (this.hull <= 0) this.crash(`${why}: airframe wrecked.`);
  }
  finish() {
    this.finished = true;
    const t = this.race;
    this.medal = t <= this.medals.gold ? 'Gold' : t <= this.medals.silver ? 'Silver' : t <= this.medals.bronze ? 'Bronze' : 'Finished';
    const newBest = !this.best || t < this.best;
    if (newBest) { this.best = t; safeSet('bay-best-fly', String(t)); }
    this.ctx.bigText(this.medal === 'Finished' ? fmtT(t) : this.medal, true);
    this.ctx.toast(`${fmtT(t)}${this.penalty ? ` including ${this.penalty} s of penalties` : ''}${newBest ? '. New best!' : '.'}`, 6000, [{ text: 'Fly again', handler: () => { this.reset(); } }]);
    this.ctx.hud.flash('ok');
  }
  stop() {
    this.ctx.bigText('');
    this.ctx.reticle(false);
    this.ctx.leaveRide();
    super.stop();
  }
}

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

export const SCENARIOS = { ambient: Ambient, delivery: Delivery, rescue: Rescue, pilot: Pilot, intercept: Intercept };
