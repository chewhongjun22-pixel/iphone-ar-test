// A rear-camera backdrop with rotation relative to the pilot's last recenter.
// There is no positional tracking or image processing. Frames stay in <video>.
import { Euler, Quaternion, Vector3 } from '../vendor/three.module.js';

const radians = Math.PI / 180;
const backCamera = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const zAxis = new Vector3(0, 0, 1);
const zero = Object.freeze({ yaw: 0, pitch: 0, roll: 0 });
const screenAngle = () => window.screen?.orientation?.angle ?? window.orientation ?? 0;
const release = stream => stream?.getTracks().forEach(track => track.stop());

async function requestOrientation() {
  // Call synchronously inside the gesture handler, before waiting for the camera.
  const sensor = window.DeviceOrientationEvent;
  try {
    return !sensor?.requestPermission || await sensor.requestPermission() === 'granted';
  } catch {
    return false; // Camera mode also works with touch controls alone.
  }
}

function cameraError(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new Error('Allow camera access in your browser settings, then try again.');
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new Error('No camera found. Use Tabletop or try a phone with a camera.');
    case 'NotReadableError':
      return new Error('Close other apps using the camera, then try again.');
    default:
      return new Error('Could not start the camera. Try again or use Tabletop.');
  }
}

export class TableLens {
  constructor(video, onEnded = () => {}) {
    this.video = video;
    this.onEnded = onEnded;
    this.session = null;
    this.raw = new Quaternion();
    this.inverseCenter = new Quaternion();
    this.target = new Quaternion();
    this.smoothed = new Quaternion();
    this.screenTurn = new Quaternion();
    this.angles = new Euler(0, 0, 0, 'YXZ');
  }

  get active() { return !!this.session?.playing; }
  get tracking() { return this.active && this.session.hasPose; }

  async start() {
    if (this.session) return this.session.ready;
    if (!window.isSecureContext)
      throw new Error('Open Skyport over HTTPS to enable the camera, or use Tabletop.');
    if (!navigator.mediaDevices?.getUserMedia)
      throw new Error('Camera unavailable. Open the game in Safari or Chrome, or use Tabletop.');
    if (document.hidden) return false;

    // A pending browser permission prompt cannot be dismissed from JS. Resolve
    // the caller immediately on stop and release any late stream in open().
    const session = this.session = { playing: false, hasPose: false };
    const cancelled = new Promise(resolve => { session.cancel = () => resolve(false); });
    session.interrupt = () => {
      if (this.session !== session) return;
      this.stop();
      this.onEnded();
    };
    session.hide = () => { if (document.hidden) session.interrupt(); };
    window.addEventListener('pagehide', session.interrupt);
    document.addEventListener('visibilitychange', session.hide);
    session.ready = Promise.race([cancelled, this.open(session)]).catch(error => {
      if (this.session !== session) return false;
      this.stop();
      throw cameraError(error);
    });
    return session.ready;
  }

  async open(session) {
    // Keep the sensor request independent. Some browsers send no response.
    requestOrientation().then(allowed => {
      if (!allowed || this.session !== session) return;
      session.rotate = () => {
        const angle = screenAngle();
        if (session.angle === angle) return;
        session.angle = angle;
        this.screenTurn.setFromAxisAngle(zAxis, -angle * radians);
        // Start again with a fresh sample in the new screen orientation.
        session.hasPose = false;
      };
      session.orient = ({ alpha, beta, gamma }) => {
        if (!session.playing || ![alpha, beta, gamma].every(Number.isFinite)) return;
        session.rotate();
        this.angles.set(beta * radians, alpha * radians, -gamma * radians, 'YXZ');
        this.raw.setFromEuler(this.angles).multiply(backCamera).multiply(this.screenTurn);
        if (!session.hasPose) {
          session.hasPose = true;
          this.recenter();
        } else {
          this.target.multiplyQuaternions(this.inverseCenter, this.raw);
        }
      };
      window.addEventListener('deviceorientation', session.orient);
      window.addEventListener('orientationchange', session.rotate);
      window.screen?.orientation?.addEventListener?.('change', session.rotate);
    });

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    if (this.session !== session) {
      release(stream);
      return false;
    }
    session.stream = stream;
    session.track = stream.getVideoTracks()[0];
    if (!session.track || session.track.readyState === 'ended') throw new Error();
    session.track.addEventListener('ended', session.interrupt);
    const video = this.video;
    video.muted = video.autoplay = video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    if (this.session !== session) return false;
    session.playing = true;
    return true;
  }

  stop() {
    const session = this.session;
    if (!session) return;
    this.session = null;
    session.cancel();
    window.removeEventListener('pagehide', session.interrupt);
    document.removeEventListener('visibilitychange', session.hide);
    if (session.orient) {
      window.removeEventListener('deviceorientation', session.orient);
      window.removeEventListener('orientationchange', session.rotate);
      window.screen?.orientation?.removeEventListener?.('change', session.rotate);
    }
    session.track?.removeEventListener('ended', session.interrupt);
    release(session.stream);
    if (session.stream && this.video.srcObject === session.stream) {
      this.video.pause();
      this.video.srcObject = null;
    }
  }

  recenter() {
    this.inverseCenter.copy(this.raw).invert();
    this.target.identity();
    this.smoothed.identity();
  }

  // Compose camera.quaternion * YXZ(pitch, yaw, roll). Interpolating the
  // relative quaternion takes the short path when compass heading wraps.
  sample(dt) {
    if (!this.tracking) return zero;
    const seconds = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    this.smoothed.slerp(this.target, 1 - Math.exp(-22 * seconds));
    this.angles.setFromQuaternion(this.smoothed, 'YXZ');
    return { yaw: this.angles.y, pitch: this.angles.x, roll: this.angles.z };
  }
}
