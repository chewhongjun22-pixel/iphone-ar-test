// Drone scenarios. Each scenario owns its objects and cleans them up in stop().
//
// ctx = {
//   root: THREE.Group (city space, metres), field: HeightField, anchors, data,
//   hud, toast, labels, setNight(bool), follow(obj|null), isWater(x, z),
//   sticks: { left: {x,y}, right: {x,y} }, keys: Set, mode: () => 'map'|'ar'|...
// }

import * as THREE from 'three';
import { Drone, Trail, glowTexture, DRONE_SPAN } from './drone.js';
import { toWorld } from './city.js';

const fmtM = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);
const fmtT = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pct = (v) => `${Math.round(v * 100)}%`;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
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
    this.ctx.follow(null);
  }
}

// ===================================================================
// 1. Drone light show over the bay
// ===================================================================
export class LightShow extends Scenario {
  static title = 'Drone light show';
  constructor(ctx) {
    super(ctx);
    this.N = 600;
    this.center = ctx.anchors.bay.clone().setY(260);
    this.S = 1;
    this.ctx.setNight(true);
    // frame the show from the current viewing side
    // classic view from the Esplanade side, Marina Bay Sands behind the show
    this.ctx.flyTo?.(this.center, 1300, 0.12, new THREE.Vector3(0.1, 0, -1));

    const N = this.N;
    this.from = new Float32Array(N * 3);
    this.to = new Float32Array(N * 3);
    this.cur = new Float32Array(N * 3);
    this.colFrom = new Float32Array(N * 3);
    this.colTo = new Float32Array(N * 3);
    this.col = new Float32Array(N * 3);
    this.delay = new Float32Array(N);
    for (let i = 0; i < N; i++) this.delay[i] = Math.random() * 0.35;

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.cur, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { map: { value: glowTexture() }, scale: { value: 1 }, minPx: { value: 3.5 } },
      vertexShader: /* glsl */ `
        attribute vec3 color;
        varying vec3 vColor;
        uniform float scale;
        uniform float minPx;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(minPx, scale * 9.0 / -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec3 vColor;
        void main() {
          vec4 t = texture2D(map, gl_PointCoord);
          gl_FragColor = vec4(vColor * 2.2 + t.a * 0.25, t.a);
        }`,
    }));
    this.points.frustumCulled = false;
    this.group.add(this.points);

    // Launch barge on the water
    const barge = new THREE.Mesh(new THREE.BoxGeometry(170, 3, 130), new THREE.MeshStandardMaterial({ color: 0x1d2633, roughness: 0.8 }));
    barge.position.copy(this.center).setY(1.5);
    this.group.add(barge);

    this.aim();
    this.buildProgram();
    this.step = -1;
    this.stepTime = 0;
    const grid = this.formations[0].pos;
    this.cur.set(grid);
    this.col.set(this.formations[0].col);
    this.next();

    ctx.hud.open(LightShow.title, [
      this.speedAction(),
      { label: 'Next shape', onClick: () => this.next() },
      { label: 'Restart', onClick: () => { this.step = -1; this.next(); } },
    ]);
  }
  // Face the viewer, and shrink the formations when they stand close (life-size AR),
  // so the whole shape still fits a portrait phone screen.
  aim() {
    this.facing = this.computeFacing();
    const cam = this.ctx.cameraPosInRoot();
    const dist = Math.hypot(cam.x - this.center.x, cam.z - this.center.z);
    this.S = THREE.MathUtils.clamp((dist * 0.5) / 420, 0.3, 1);
    this.center.y = 90 + 170 * this.S;
  }
  // called when the viewer moves to another viewpoint mid-show
  onViewChange() {
    this.aim();
    this.buildProgram();
    const f = this.formations[this.step];
    this.from.set(this.cur);
    this.colFrom.set(this.col);
    this.to.set(f.pos);
    this.colTo.set(f.col);
    this.stepTime = 0;
    this.transition = 2.5;
  }
  computeFacing() {
    // face the viewer: direction from show centre to the camera, flattened
    const cam = this.ctx.cameraPosInRoot();
    const d = new THREE.Vector3(cam.x - this.center.x, 0, cam.z - this.center.z);
    if (d.lengthSq() < 1) d.set(0, 0, 1);
    return d.normalize();
  }
  // map local (u right, v up, w toward viewer) to world
  place(out, i, u, v, w = 0) {
    const f = this.facing;
    const rx = f.z, rz = -f.x; // right vector
    u *= this.S; v *= this.S; w *= this.S;
    out[i * 3] = this.center.x + rx * u + f.x * w;
    out[i * 3 + 1] = this.center.y + v;
    out[i * 3 + 2] = this.center.z + rz * u + f.z * w;
  }
  sampleCanvas(draw, width, height, colorAt) {
    const W = 220, H = Math.round((220 * height) / width);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true });
    draw(x, W, H);
    const img = x.getImageData(0, 0, W, H).data;
    const filled = (xx, y) => img[(y * W + xx) * 4 + 3] > 128;
    let area = 0;
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) if (filled(xx, y)) area++;
    // grid spacing that yields roughly one sample per drone, so shapes read evenly
    const step = Math.max(1, Math.sqrt(area / this.N));
    const pts = [];
    for (let y = step / 2; y < H; y += step) for (let xx = step / 2; xx < W; xx += step) {
      const ix = Math.floor(xx), iy = Math.floor(y);
      if (!filled(ix, iy)) continue;
      const k = (iy * W + ix) * 4;
      pts.push([ix, iy, img[k], img[k + 1], img[k + 2]]);
    }
    const N = this.N;
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const p = pts[Math.floor((i / N) * pts.length)] || [W / 2, H / 2, 255, 255, 255];
      const u = (p[0] / W - 0.5) * width;
      const v = (0.5 - p[1] / H) * height;
      this.place(pos, i, u, v, 0);
      const cc = colorAt ? colorAt(p) : [p[2] / 255, p[3] / 255, p[4] / 255];
      col.set(cc, i * 3);
    }
    return { pos, col };
  }
  buildProgram() {
    const N = this.N;
    const F = [];
    const solid = (r, g, b) => { const c = new Float32Array(N * 3); for (let i = 0; i < N; i++) c.set([r, g, b], i * 3); return c; };

    // 0: grid on the barge
    {
      const pos = new Float32Array(N * 3);
      const cols = 30;
      for (let i = 0; i < N; i++) {
        const gx = (i % cols) - cols / 2, gz = Math.floor(i / cols) - N / cols / 2;
        pos[i * 3] = this.center.x + gx * 5.5;
        pos[i * 3 + 1] = 4;
        pos[i * 3 + 2] = this.center.z + gz * 5.5;
      }
      F.push({ name: 'Standby on barge', pos, col: solid(0.25, 0.3, 0.4), hold: 2.5 });
    }
    // 1: sphere
    {
      const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963;
        this.place(pos, i, Math.cos(th) * r * 95, y * 95, Math.sin(th) * r * 95);
        const c = new THREE.Color().setHSL(0.55 + y * 0.12, 1, 0.6);
        col.set([c.r, c.g, c.b], i * 3);
      }
      F.push({ name: 'Globe', pos, col, hold: 4, spin: true });
    }
    // 2: Singapore flag style: crescent + five stars over red, white below
    F.push({
      name: 'Red & white',
      hold: 5,
      ...this.sampleCanvas((x, W, H) => {
        x.fillStyle = '#ef3340'; x.fillRect(0, 0, W, H / 2);
        x.fillStyle = '#ffffff'; x.fillRect(0, H / 2, W, H / 2);
        x.fillStyle = '#ffffff';
        x.beginPath(); x.arc(W * 0.2, H * 0.25, H * 0.17, 0, Math.PI * 2); x.fill();
        x.fillStyle = '#ef3340';
        x.beginPath(); x.arc(W * 0.245, H * 0.25, H * 0.16, 0, Math.PI * 2); x.fill();
        x.fillStyle = '#ffffff';
        for (let s = 0; s < 5; s++) {
          const a = -Math.PI / 2 + (s / 5) * Math.PI * 2;
          star(x, W * 0.31 + Math.cos(a) * H * 0.085, H * 0.25 + Math.sin(a) * H * 0.085, H * 0.035);
        }
      }, 420, 280),
    });
    // 3: text
    F.push({
      name: 'Marina Bay',
      hold: 4,
      ...this.sampleCanvas((x, W, H) => {
        x.fillStyle = '#fff';
        x.font = `900 ${H * 0.42}px -apple-system, Helvetica, Arial, sans-serif`;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText('MARINA', W / 2, H * 0.28);
        x.fillText('BAY', W / 2, H * 0.74);
      }, 420, 240, (p) => { const c = new THREE.Color().setHSL(0.08 + (p[0] / 220) * 0.08, 1, 0.6); return [c.r, c.g, c.b]; }),
    });
    // 4: heart
    {
      const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        const t = (i / N) * Math.PI * 2;
        const fill = (i % 3) / 3 + 0.33;
        const hx = 16 * Math.pow(Math.sin(t), 3), hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
        this.place(pos, i, hx * 7 * fill, hy * 7 * fill + 10, 0);
        col.set([1, 0.2 + fill * 0.2, 0.4], i * 3);
      }
      F.push({ name: 'Heart', pos, col, hold: 3.5, beat: true });
    }
    // 5: Supertree-like shape: trunk and canopy
    {
      const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        const k = i / N;
        if (k < 0.35) {
          const y = k / 0.35, a = i * 2.4, r = 10 + (1 - y) * 8;
          this.place(pos, i, Math.cos(a) * r, -110 + y * 140, Math.sin(a) * r);
          col.set([0.6, 0.25, 0.9], i * 3);
        } else {
          const y = (k - 0.35) / 0.65, a = i * 2.4, r = 12 + y * 85;
          this.place(pos, i, Math.cos(a) * r, 30 + y * 60, Math.sin(a) * r);
          const c = new THREE.Color().setHSL(0.85 - y * 0.3, 1, 0.6);
          col.set([c.r, c.g, c.b], i * 3);
        }
      }
      F.push({ name: 'Supertree', pos, col, hold: 4, spin: true });
    }
    // 6: double helix (nod to the Helix Bridge)
    {
      const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        const strand = i % 2, t = i / N;
        const a = t * Math.PI * 8 + strand * Math.PI;
        this.place(pos, i, (t - 0.5) * 300, Math.cos(a) * 40, Math.sin(a) * 40);
        col.set(strand ? [1, 0.3, 0.4] : [0.3, 0.8, 1], i * 3);
      }
      F.push({ name: 'Helix', pos, col, hold: 4, roll: true });
    }
    // 7: hello
    F.push({
      name: 'Hello from the bay',
      hold: 4,
      ...this.sampleCanvas((x, W, H) => {
        x.fillStyle = '#fff';
        x.font = `800 ${H * 0.5}px -apple-system, Helvetica, Arial, sans-serif`;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText('HELLO', W / 2, H * 0.5);
      }, 420, 150, (p) => { const c = new THREE.Color().setHSL((p[0] / 220) * 0.9, 1, 0.62); return [c.r, c.g, c.b]; }),
    });
    // 8: land
    F.push({ name: 'Landing', pos: F[0].pos, col: F[0].col, hold: 3 });
    this.formations = F;
  }
  next() {
    this.step = (this.step + 1) % this.formations.length;
    this.ctx.sfx?.chord(this.step);
    const f = this.formations[this.step];
    this.from.set(this.cur);
    this.colFrom.set(this.col);
    this.to.set(f.pos);
    this.colTo.set(f.col);
    this.stepTime = 0;
    this.transition = this.step === 0 ? 4 : 5;
  }
  update(dt) {
    this.stepTime += dt;
    const f = this.formations[this.step];
    const N = this.N;
    const T = this.transition;
    for (let i = 0; i < N; i++) {
      const k = Math.min(1, Math.max(0, (this.stepTime - this.delay[i] * T * 0.5) / (T * 0.8)));
      const e = ease(k);
      for (let a = 0; a < 3; a++) {
        const j = i * 3 + a;
        this.cur[j] = this.from[j] + (this.to[j] - this.from[j]) * e;
        this.col[j] = this.colFrom[j] + (this.colTo[j] - this.colFrom[j]) * e;
      }
      // arc up when travelling from the barge
      if (this.step === 1 || this.step === 0) this.cur[i * 3 + 1] += Math.sin(e * Math.PI) * 25;
    }
    const after = this.stepTime - T;
    if (after > 0) {
      const c = this.center;
      if (f.spin || f.roll) {
        const ang = after * (f.roll ? 0.6 : 0.35);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        for (let i = 0; i < N; i++) {
          const x = this.to[i * 3] - c.x, y = this.to[i * 3 + 1] - c.y, z = this.to[i * 3 + 2] - c.z;
          if (f.spin) {
            this.cur[i * 3] = c.x + x * ca - z * sa;
            this.cur[i * 3 + 2] = c.z + x * sa + z * ca;
          } else {
            // roll around the formation's long axis
            const f2 = this.facing;
            const w = x * f2.x + z * f2.z;
            const u = x * f2.z - z * f2.x;
            const y2 = y * ca - w * sa, w2 = y * sa + w * ca;
            this.cur[i * 3] = c.x + f2.z * u + f2.x * w2;
            this.cur[i * 3 + 1] = c.y + y2;
            this.cur[i * 3 + 2] = c.z - f2.x * u + f2.z * w2;
          }
        }
      }
      if (f.beat) {
        const s = 1 + 0.06 * Math.max(0, Math.sin(after * 7));
        for (let i = 0; i < N; i++) for (let a = 0; a < 3; a++) {
          const cc = a === 0 ? c.x : a === 1 ? c.y : c.z;
          this.cur[i * 3 + a] = cc + (this.to[i * 3 + a] - cc) * s;
        }
      }
      // twinkle
      for (let i = 0; i < N; i += 7) {
        const tw = 0.75 + 0.25 * Math.sin(this.time * 9 + i);
        for (let a = 0; a < 3; a++) this.col[i * 3 + a] = this.colTo[i * 3 + a] * tw;
      }
      if (after > f.hold) {
        if (this.step === this.formations.length - 1) this.step = 0;
        this.next();
      }
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    this.points.material.uniforms.scale.value = this.ctx.pointScale();

    this.ctx.hud.rows([
      { k: 'Formation', v: f.name },
      { k: 'Drones', v: `${N} airborne` },
      { k: 'Altitude', v: `${Math.round(this.center.y)} m` },
      { k: 'Step', v: `${this.step + 1} / ${this.formations.length}` },
    ]);
  }
  stop() {
    super.stop();
    this.ctx.setNight(false);
  }
}

function star(x, cx, cy, r) {
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  x.closePath();
  x.fill();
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
      this.label(`dlv${i}`, d.name, () => d.pos, 'drone');
    });
    this.packages = [];
    this.markers = [];
    ctx.hud.open(Delivery.title, [this.speedAction(), { label: 'Follow drone', onClick: () => this.cycleFollow() }]);
    this.followIdx = -1;
  }
  cycleFollow() {
    this.followIdx = (this.followIdx + 2) % (this.drones.length + 1) - 1;
    this.ctx.follow(this.followIdx >= 0 ? this.drones[this.followIdx].mesh : null);
    this.ctx.toast(this.followIdx >= 0 ? `Following ${this.drones[this.followIdx].name}` : 'Free camera');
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
      this.label(`sar${i}`, d.name, () => d.pos, 'drone');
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
// 4. Fly it yourself: checkpoint race through the landmarks
// ===================================================================
export class Pilot extends Scenario {
  static title = 'Fly: landmark race';
  constructor(ctx) {
    super(ctx);
    const A = ctx.anchors;
    const gates = [];
    const g = (p, name, size = 26) => p && gates.push({ p: p.clone(), name, size });
    g(A.merlion && A.merlion.clone().add(new THREE.Vector3(120, 30, 0)), 'Merlion');
    g(A.helix && A.helix.clone().setY(30), 'Helix Bridge');
    g(A.artScience && A.artScience.clone().setY(85), 'ArtScience');
    g(A.flyer, 'Singapore Flyer hub', 34);
    g(A.supertrees && A.supertrees.clone().setY(70), 'Supertree Grove');
    g(A.skypark && A.skypark.clone().add(new THREE.Vector3(0, 25, 0)), 'SkyPark', 30);
    g(A.barrage && A.barrage.clone().setY(30), 'Marina Barrage');
    this.gates = gates;
    this.gateMeshes = gates.map((gt, i) => {
      const m = new THREE.Mesh(
        new THREE.TorusGeometry(gt.size, 1.6, 8, 40),
        new THREE.MeshBasicMaterial({ color: i === 0 ? 0xfacc15 : 0x39d0ff, transparent: true, opacity: i === 0 ? 1 : 0.35 }),
      );
      m.position.copy(gt.p);
      const next = gates[i + 1]?.p || gt.p.clone().add(new THREE.Vector3(1, 0, 0));
      const prev = gates[i - 1]?.p || gt.p.clone().add(new THREE.Vector3(-1, 0, 0));
      const dir = new THREE.Vector3().subVectors(next, prev).setY(0).normalize();
      m.lookAt(gt.p.clone().add(dir));
      this.group.add(m);
      this.label(`gate${i}`, `${i + 1}. ${gt.name}`, () => m.position, '');
      return m;
    });
    if (A.flyer) {
      // Flyer gate sits in the wheel plane
      const fm = this.gateMeshes[gates.findIndex((x) => x.name.startsWith('Singapore Flyer'))];
      if (fm) fm.rotation.set(0, 0.55, 0);
    }
    this.drone = this.addDrone({ color: 0xfacc15, name: 'YOU', maxSpeed: 30 });
    this.drone.lockHeading = true;
    this.spawn = (A.merlion || A.bay).clone().setY(20).add(new THREE.Vector3(30, 0, 0));
    this.respawn();
    this.gate = 0;
    this.best = Number(safeGet('bay-best') || 0);
    this.crashes = 0;
    this.yaw = Math.atan2(-(gates[0].p.x - this.spawn.x), -(gates[0].p.z - this.spawn.z));
    ctx.follow(this.drone.mesh, { chase: true, getYaw: () => this.yaw });
    ctx.showSticks(true);
    ctx.hud.open(Pilot.title, [{ label: 'Restart', onClick: () => this.restart() }, { label: 'Camera', onClick: () => ctx.toggleChase() }]);
    ctx.toast('Left stick: climb and turn. Right stick: fly. Go through the rings in order.');
  }
  respawn() {
    const d = this.drone;
    const at = this.gate > 0 ? this.gates[this.gate - 1].p : this.spawn;
    d.pos.copy(at);
    d.vel.set(0, 0, 0);
    d.trail.clear();
  }
  restart() {
    this.gate = 0;
    this.time = 0;
    this.crashes = 0;
    this.finished = false;
    this.respawn();
    this.gateMeshes.forEach((m, i) => { m.visible = true; m.material.color.set(i === 0 ? 0xfacc15 : 0x39d0ff); m.material.opacity = i === 0 ? 1 : 0.35; });
  }
  update(dt) {
    const d = this.drone;
    const { left, right } = this.ctx.sticks;
    const k = this.ctx.keys;
    const throttle = left.y + (k.has('KeyR') || k.has('Space') ? 1 : 0) - (k.has('KeyF') || k.has('ShiftLeft') ? 1 : 0);
    const turn = left.x + (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    const fwd = right.y + (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const strafe = right.x + (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);

    // riding the drone in AR: it flies where the phone points
    const look = this.ctx.lookYaw?.();
    if (look != null) this.yaw = look;
    else this.yaw -= turn * 1.8 * dt;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const want = new THREE.Vector3(
      (-sy * fwd + cy * strafe) * 34,
      throttle * 14,
      (-cy * fwd - sy * strafe) * 34,
    );
    d.vel.lerp(want, Math.min(1, dt * 2.2));
    d.pos.addScaledVector(d.vel, dt);
    d.heading = this.yaw;
    d.orient(dt, this.time);
    d.heading = this.yaw;
    d.trail.push(d.pos, dt);
    if (!this.finished) d.battery = Math.max(0, d.battery - dt * 0.004);

    // terrain and buildings
    const ground = this.ctx.field.at(d.pos.x, d.pos.z);
    if (d.pos.y < ground + 2) {
      if (ground > 3 && d.vel.length() > 8) {
        this.crashes++;
        this.ctx.toast('Crash! Respawning at the last ring.');
        this.ctx.hud.flash('bad');
        this.respawn();
      } else {
        d.pos.y = ground + 2;
        d.vel.y = Math.max(0, d.vel.y);
      }
    }
    d.pos.y = Math.min(d.pos.y, 600);
    const b = this.ctx.bounds;
    d.pos.x = THREE.MathUtils.clamp(d.pos.x, b.x0, b.x1);
    d.pos.z = THREE.MathUtils.clamp(d.pos.z, b.z0, b.z1);

    // gates
    const gt = this.gates[this.gate];
    if (gt && !this.finished && d.pos.distanceTo(gt.p) < gt.size) {
      const m = this.gateMeshes[this.gate];
      m.material.color.set(0x4ade80);
      m.material.opacity = 0.25;
      this.gate++;
      this.ctx.sfx?.whoosh();
      this.ctx.sfx?.haptic();
      if (this.gate >= this.gates.length) {
        this.finished = true;
        const t = this.time;
        const newBest = !this.best || t < this.best;
        if (newBest) { this.best = t; safeSet('bay-best', String(t)); }
        this.ctx.toast(newBest ? `Finished in ${fmtT(t)}. New best!` : `Finished in ${fmtT(t)}.`);
        this.ctx.hud.flash('ok');
      } else {
        const nm = this.gateMeshes[this.gate];
        nm.material.color.set(0xfacc15);
        nm.material.opacity = 1;
        this.ctx.toast(`Ring ${this.gate}/${this.gates.length}: ${gt.name}`);
      }
    }
    if (this.finished) this.time -= dt; // freeze clock
    for (let i = 0; i < this.gateMeshes.length; i++) if (i === this.gate) this.gateMeshes[i].rotation.z += dt;

    const next = this.gates[this.gate];
    this.ctx.hud.rows([
      { k: 'Ring', v: this.finished ? 'Finished' : `${this.gate + 1} / ${this.gates.length} · ${next?.name || ''}`, cls: this.finished ? 'ok' : '' },
      { k: 'To ring', v: next ? fmtM(d.pos.distanceTo(next.p)) : '–' },
      { k: 'Speed', v: `${Math.round(d.vel.length() * 3.6)} km/h` },
      { k: 'Altitude', v: `${Math.round(d.pos.y)} m` },
      { k: 'Crashes', v: String(this.crashes), cls: this.crashes ? 'warn' : '' },
      { k: 'Best', v: this.best ? fmtT(this.best) : '–' },
      { meter: d.battery, k: 'Battery' },
    ]);
  }
  fpvTarget() { return this.drone; }
  stop() {
    this.ctx.showSticks(false);
    super.stop();
  }
}

// ===================================================================
// 5. Rogue drone intercept over the restricted zone
// ===================================================================
export class Intercept extends Scenario {
  static title = 'Airspace defence';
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
      this.label(`int${i}`, d.name, () => d.pos, 'drone');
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
      this.label(`r${d.name}`, d.name, () => d.pos, 'alert');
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

export const SCENARIOS = { ambient: Ambient, show: LightShow, delivery: Delivery, rescue: Rescue, pilot: Pilot, intercept: Intercept };
