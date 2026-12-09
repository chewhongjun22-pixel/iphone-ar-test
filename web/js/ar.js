// "Camera AR" for iPhone Safari: rear camera feed behind a transparent WebGL
// canvas, with the virtual camera driven by the gyroscope. iOS Safari has no
// WebXR, so this tracks rotation only; for world-locked placement use the
// AR Quick Look export (see exporters.js).

import * as THREE from 'three';

const zee = new THREE.Vector3(0, 0, 1);
const euler = new THREE.Euler();
const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // look out the back of the device

export class CameraAR {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.orientation = null;
    this.screenAngle = 0;
    this.hasGyro = false;
    this.quat = new THREE.Quaternion();
    this.smoothed = new THREE.Quaternion();
    this.dragYaw = 0;
    this.dragPitch = 0;
    this.onOrient = (e) => {
      if (e.alpha == null && e.beta == null) return;
      this.orientation = e;
      this.hasGyro = true;
    };
    this.onScreen = () => {
      this.screenAngle = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    };
  }

  static supported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  // Must be called from a user gesture on iOS.
  async start() {
    let gyroAllowed = true;
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        gyroAllowed = (await DeviceOrientationEvent.requestPermission()) === 'granted';
      } catch {
        gyroAllowed = false;
      }
    }
    window.addEventListener('deviceorientation', this.onOrient);
    window.addEventListener('orientationchange', this.onScreen);
    screen.orientation?.addEventListener?.('change', this.onScreen);
    this.onScreen();

    if (!window.isSecureContext) throw new Error('Camera needs HTTPS. Open the app from its https:// address.');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    this.video.srcObject = this.stream;
    this.video.setAttribute('playsinline', '');
    await this.video.play().catch(() => {});
    this.smoothed.identity();
    this.first = true;
    return { gyroAllowed };
  }

  stop() {
    window.removeEventListener('deviceorientation', this.onOrient);
    window.removeEventListener('orientationchange', this.onScreen);
    screen.orientation?.removeEventListener?.('change', this.onScreen);
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.video.srcObject = null;
    this.orientation = null;
    this.hasGyro = false;
  }

  // Writes the device attitude into camera.quaternion
  apply(camera, dt) {
    if (this.orientation) {
      const { alpha = 0, beta = 0, gamma = 0 } = this.orientation;
      const d2r = Math.PI / 180;
      euler.set(beta * d2r, alpha * d2r, -gamma * d2r, 'YXZ');
      this.quat.setFromEuler(euler);
      this.quat.multiply(q1);
      this.quat.multiply(q0.setFromAxisAngle(zee, -this.screenAngle * d2r));
    } else {
      // no gyro (desktop testing): drag to look around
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
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    return Math.atan2(-f.x, -f.z);
  }
}
