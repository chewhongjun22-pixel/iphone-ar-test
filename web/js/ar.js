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

    this.onOrient = (e) => {
      if (e.alpha == null && e.beta == null) return;
      this.hasGyro = true;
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

  // Ask the browser for the motion sensors. Must be called from a tap: both requests are
  // made before the first await, while the tap still counts as a user gesture (one system
  // prompt covers both). Returns 'granted', 'denied' (the user or the browser said no; iOS
  // then stops asking until Safari is restarted) or 'error' (the request itself failed).
  async requestMotion() {
    const ask = (E) => {
      try { return E && typeof E.requestPermission === 'function' ? E.requestPermission() : Promise.resolve('granted'); } catch (err) { return Promise.reject(err); }
    };
    const [orient] = await Promise.allSettled([ask(window.DeviceOrientationEvent), ask(window.DeviceMotionEvent)]);
    this.motion = orient.status !== 'fulfilled' ? 'error' : orient.value === 'granted' ? 'granted' : 'denied';
    return this.motion;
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
      // no orientation sensor (desktop testing): drag to look around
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
