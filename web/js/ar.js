// "Camera AR" for iPhone Safari: rear camera feed behind a transparent WebGL
// canvas, with the virtual camera driven by the phone's orientation sensors.
// iOS Safari has no WebXR, so this tracks rotation only.

import * as THREE from 'three';

const zee = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const euler = new THREE.Euler();
const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // look out the back of the device
const fwd = new THREE.Vector3();
const up = new THREE.Vector3();
const D2R = Math.PI / 180;

// Compass heading (radians about +Y) a camera with this attitude is facing.
// When the phone points steeply down at a table (or up at the sky) its forward
// vector is almost vertical and useless for a heading, so the top edge of the
// phone is used instead: it points the same way and stays stable.
export const headingOf = (q) => {
  fwd.set(0, 0, -1).applyQuaternion(q);
  if (Math.hypot(fwd.x, fwd.z) > 0.35) return Math.atan2(-fwd.x, -fwd.z);
  up.set(0, 1, 0).applyQuaternion(q);
  const s = fwd.y < 0 ? 1 : -1;
  return Math.atan2(-up.x * s, -up.z * s);
};

export class CameraAR {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.screenAngle = 0;
    this.hasGyro = false;
    this.quat = new THREE.Quaternion(); // latest attitude, heading jumps removed
    this.smoothed = new THREE.Quaternion();
    this.raw = new THREE.Quaternion();
    this.lastRaw = new THREE.Quaternion();
    this.haveLast = false;
    this.lastT = 0;
    this.yawFix = 0; // heading correction accumulated from rejected sensor jumps
    this.rate = null; // rad/s from the gyroscope, when devicemotion is available
    this.rateT = 0;
    this.jumps = 0;
    this.dragYaw = 0;
    this.dragPitch = 0;

    this.events = 0; // orientation samples received, for the Settings readout
    this.flow = null; // camera-based tracking, used only when the sensors give nothing
    this.onOrient = (e) => {
      if (e.alpha == null && e.beta == null) return;
      this.hasGyro = true;
      this.events++;
      this.ingest(e.alpha || 0, e.beta || 0, e.gamma || 0, performance.now());
    };
    this.onMotion = (e) => {
      const r = e.rotationRate;
      if (!r || r.alpha == null) return;
      this.rate = Math.hypot(r.alpha, r.beta, r.gamma) * D2R;
      this.rateT = performance.now();
    };
    this.onScreen = () => {
      const a = screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : window.orientation;
      this.screenAngle = a || 0;
    };
  }

  static supported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  // One orientation sample in. iOS reports heading (alpha) from a sensor fusion that
  // occasionally re-bases itself, typically after magnetic interference, which makes
  // the whole scene swing to a new direction in a single sample. A phone in a hand
  // cannot rotate that fast, so such a sample is treated as a re-base: the heading
  // change is absorbed into yawFix and the scene stays where it was.
  ingest(alpha, beta, gamma, now) {
    euler.set(beta * D2R, alpha * D2R, -gamma * D2R, 'YXZ');
    this.raw.setFromEuler(euler);
    this.raw.multiply(q1);
    this.raw.multiply(q0.setFromAxisAngle(zee, -this.screenAngle * D2R));

    if (this.haveLast) {
      const dt = (now - this.lastT) / 1000;
      if (dt > 0 && dt < 0.25) {
        const turned = this.lastRaw.angleTo(this.raw);
        const gyroFresh = this.rate != null && now - this.rateT < 250;
        // what the gyroscope says is possible, with generous slack; without a gyro, 700°/s
        const possible = gyroFresh ? this.rate * dt * 2.5 + 0.14 : Math.max(0.3, 12 * dt);
        if (turned > possible && turned > 0.2) {
          this.yawFix += headingOf(this.lastRaw) - headingOf(this.raw);
          this.jumps++;
        }
      }
    }
    this.lastRaw.copy(this.raw);
    this.lastT = now;
    this.haveLast = true;
    this.quat.setFromAxisAngle(UP, this.yawFix).multiply(this.raw);
  }

  // Ask the browser for the motion sensors. Must be called from a tap: the orientation
  // request is made before the first await, while the tap still counts as a user gesture.
  // Returns 'granted', 'denied' (the user or the browser said no; iOS then stops asking
  // until Safari is restarted) or 'error' (the request itself failed).
  async requestMotion() {
    const O = window.DeviceOrientationEvent, M = window.DeviceMotionEvent;
    let state = 'granted';
    if (O && typeof O.requestPermission === 'function') {
      try { state = (await O.requestPermission()) === 'granted' ? 'granted' : 'denied'; } catch { state = 'error'; }
    }
    // gyroscope rate is a bonus (it only sharpens the jump filter): never let it block anything
    if (state === 'granted' && M && typeof M.requestPermission === 'function') {
      try { await M.requestPermission(); } catch { /* not available */ }
    }
    this.motion = state;
    return state;
  }

  // Must be called from a user gesture on iOS.
  async start() {
    const motion = await this.requestMotion();
    const gyroAllowed = motion === 'granted';
    window.addEventListener('deviceorientation', this.onOrient);
    window.addEventListener('devicemotion', this.onMotion);
    window.addEventListener('orientationchange', this.onScreen);
    window.addEventListener('resize', this.onScreen);
    screen.orientation?.addEventListener?.('change', this.onScreen);
    // keep the page upright where the browser allows it (installed app); Safari tabs ignore this
    screen.orientation?.lock?.('portrait')?.catch?.(() => {});
    this.onScreen();

    if (!window.isSecureContext) throw new Error('Camera needs HTTPS. Open the app from its https:// address.');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    this.video.srcObject = this.stream;
    this.video.setAttribute('playsinline', '');
    await this.video.play().catch(() => {});
    this.first = true;
    this.haveLast = false;
    return { gyroAllowed, motion };
  }

  stop() {
    window.removeEventListener('deviceorientation', this.onOrient);
    window.removeEventListener('devicemotion', this.onMotion);
    window.removeEventListener('orientationchange', this.onScreen);
    window.removeEventListener('resize', this.onScreen);
    screen.orientation?.removeEventListener?.('change', this.onScreen);
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.video.srcObject = null;
    this.haveLast = false;
  }

  // Writes the device attitude into camera.quaternion
  apply(camera, dt) {
    if (!this.hasGyro) {
      // No orientation sensor readings (blocked on the phone, or a desktop). Follow the phone
      // by watching the camera picture slide instead; dragging still works on top of that.
      if (this.stream) {
        this.flow = this.flow || new FlowTracker(this.video);
        const d = this.flow.step();
        if (d) {
          this.dragYaw += d.yaw;
          this.dragPitch = THREE.MathUtils.clamp(this.dragPitch + d.pitch, -1.45, 1.45);
        }
      }
      euler.set(this.dragPitch, this.dragYaw, 0, 'YXZ');
      this.quat.setFromEuler(euler);
    }
    if (this.first) {
      this.smoothed.copy(this.quat);
      this.first = false;
    } else {
      this.smoothed.slerp(this.quat, Math.min(1, dt * 18));
    }
    camera.quaternion.copy(this.smoothed);
  }

  // What is steering the view right now, for the Settings readout
  status() {
    if (this.hasGyro) return `Motion sensors${this.jumps ? ` · ${this.jumps} glitch${this.jumps > 1 ? 'es' : ''} filtered` : ''}`;
    if (this.flow && this.flow.tracked > 5) return `Camera tracking (sensors ${this.motion === 'granted' ? 'silent' : 'blocked'})`;
    return this.stream ? 'Waiting for movement' : 'Not started';
  }

  // Horizontal heading the camera is facing (radians around +Y)
  yaw(camera) {
    return headingOf(camera.quaternion);
  }

  // How far below the horizon the camera is looking, in radians (negative = looking up)
  pitchDown(camera) {
    fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    return Math.asin(THREE.MathUtils.clamp(-fwd.y, -1, 1));
  }
}

// ---------------------------------------------------------------------------
// Camera-based tracking. Each frame the camera picture is shrunk to a thumbnail and
// compared with the previous one to find how far the scene slid sideways and up or
// down; that slide is the phone turning. It needs no permission, so it keeps the AR
// responsive when the motion sensors are blocked. It drifts over time and ignores
// roll, which is why the sensors are preferred whenever they work.
// ---------------------------------------------------------------------------
const FLOW_LONG = 96;   // thumbnail size along the picture's long side
const FLOW_REACH = 10;  // how many thumbnail pixels of slide are searched per frame
const FLOW_FOV = 62 * D2R; // angle the long side of the picture covers (matches the AR camera)

export class FlowTracker {
  constructor(video) {
    this.video = video;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.prev = null;
    this.cur = null;
    this.lastTime = -1;
    this.tracked = 0;
  }

  // Returns { yaw, pitch } in radians turned since the last call, or null.
  step() {
    const v = this.video;
    if (!v.videoWidth || v.readyState < 2 || v.currentTime === this.lastTime) return null;
    this.lastTime = v.currentTime;
    const k = FLOW_LONG / Math.max(v.videoWidth, v.videoHeight);
    const W = Math.max(16, Math.round(v.videoWidth * k)), H = Math.max(16, Math.round(v.videoHeight * k));
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W; this.canvas.height = H;
      this.prev = null;
      this.cur = new Uint8Array(W * H);
    }
    let px;
    try {
      this.ctx.drawImage(v, 0, 0, W, H);
      px = this.ctx.getImageData(0, 0, W, H).data;
    } catch { return null; }
    const cur = this.cur;
    for (let i = 0, j = 1; i < cur.length; i++, j += 4) cur[i] = px[j]; // green is close enough to brightness

    let out = null;
    const prev = this.prev;
    if (prev) {
      const R = FLOW_REACH, x0 = R, x1 = W - R, y0 = R, y1 = H - R;
      // is there enough detail to lock on to? (a blank wall or a covered lens gives nothing)
      let detail = 0, n = 0;
      for (let y = y0; y < y1; y += 3) for (let x = x0; x < x1 - 2; x += 3) { detail += Math.abs(cur[y * W + x] - cur[y * W + x + 2]); n++; }
      if (n && detail / n > 1.5) {
        const sad = (dx, dy) => {
          let s = 0;
          for (let y = y0; y < y1; y += 2) {
            const a = y * W, b = (y + dy) * W + dx;
            for (let x = x0; x < x1; x += 2) s += Math.abs(cur[a + x] - prev[b + x]);
          }
          return s;
        };
        let best = Infinity, bx = 0, by = 0;
        // coarse pass every 2 px, then refine around the winner
        for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) { const s = sad(dx, dy); if (s < best) { best = s; bx = dx; by = dy; } }
        const cx = bx, cy = by;
        for (let dy = cy - 1; dy <= cy + 1; dy++) for (let dx = cx - 1; dx <= cx + 1; dx++) {
          if (Math.abs(dx) > R || Math.abs(dy) > R) continue;
          const s = sad(dx, dy);
          if (s < best) { best = s; bx = dx; by = dy; }
        }
        const still = sad(0, 0);
        // a slide must explain the change clearly better than "nothing moved"; a best match at
        // zero still gets the sub-pixel fit below, so slow, steady turns are followed too
        const moved = bx !== 0 || by !== 0;
        if ((!moved || best < still * 0.8) && Math.abs(bx) < R && Math.abs(by) < R) {
          // Sub-pixel part, from brightness gradients (Lucas-Kanade over the whole thumbnail):
          // whatever difference is left after the whole-pixel slide is explained by a small
          // extra shift along the picture's gradients. A still picture gives exactly zero.
          let gxx = 0, gxy = 0, gyy = 0, gxt = 0, gyt = 0;
          for (let y = y0; y < y1; y += 2) {
            const a = y * W, bo = (y + by) * W + bx;
            for (let x = x0; x < x1; x += 2) {
              const ix = (cur[a + x + 1] - cur[a + x - 1]) * 0.5, iy = (cur[a + x + W] - cur[a + x - W]) * 0.5;
              const it = cur[a + x] - prev[bo + x];
              gxx += ix * ix; gxy += ix * iy; gyy += iy * iy; gxt += ix * it; gyt += iy * it;
            }
          }
          const det = gxx * gyy - gxy * gxy;
          let sx = bx, sy = by;
          if (det > 1e-3) {
            sx += THREE.MathUtils.clamp((gyy * gxt - gxy * gyt) / det, -1, 1);
            sy += THREE.MathUtils.clamp((gxx * gyt - gxy * gxt) / det, -1, 1);
          }
          if (Math.abs(sx) < 0.02) sx = 0; // sensor noise, not movement
          if (Math.abs(sy) < 0.02) sy = 0;
          const rad = FLOW_FOV / FLOW_LONG;
          // the scene sliding left means the phone turned right; sliding down means it tipped up
          out = { yaw: -sx * rad, pitch: -sy * rad };
          if (sx || sy) this.tracked++;
        }
      }
    }
    // keep this frame for next time
    if (!this.prev) this.prev = new Uint8Array(cur.length);
    this.prev.set(cur);
    return out;
  }
}
