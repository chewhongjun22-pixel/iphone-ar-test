import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildCity } from './city.js';
import { buildLandmarks } from './landmarks.js';
import { CameraAR } from './ar.js';
import { SCENARIOS } from './scenarios.js';
import { importModel, exportUSDZ, openQuickLook, saveUSDZ, saveGLB, saveSTL } from './files.js';
import { glowTexture } from './drone.js';
import { sfx } from './sfx.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#scene');
const video = $('#camera');

// ---------------------------------------------------------------- UI helpers
const loader = {
  set(text, frac) {
    $('#loader-status').textContent = text;
    if (frac != null) $('#loader-bar').style.width = `${Math.round(frac * 100)}%`;
  },
  done() { $('#loader').classList.add('done'); },
  ready() {
    $('#loader-status').textContent = 'Put the bay on your table, or stand inside it.';
    document.querySelector('#loader .bar').hidden = true;
    $('#start-actions').hidden = false;
  },
};

let toastTimer = 0;
const toast = (msg, ms = 2800) => {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
};

const hud = {
  el: $('#hud'),
  open(title, actions = []) {
    this.el.hidden = false;
    $('#hud-title').textContent = title;
    const box = $('#hud-actions');
    box.innerHTML = '';
    for (const a of actions) {
      const b = document.createElement('button');
      b.textContent = a.label;
      if (a.primary) b.className = 'primary';
      b.addEventListener('click', () => a.onClick(b));
      box.appendChild(b);
    }
    $('#hud-body').innerHTML = '';
  },
  rows(rows) {
    // throttle DOM writes to ~6 per second
    const now = performance.now();
    if (now - (this.last || 0) < 160) return;
    this.last = now;
    $('#hud-body').innerHTML = rows.map((r) => {
      if (r.meter != null) {
        const c = r.meter > 0.5 ? 'var(--ok)' : r.meter > 0.2 ? 'var(--warn)' : 'var(--bad)';
        return `<div class="hud-row"><span class="k">${r.k}</span><span class="v">${Math.round(r.meter * 100)}%</span></div><div class="meter"><span style="width:${r.meter * 100}%;background:${c}"></span></div>`;
      }
      return `<div class="hud-row"><span class="k">${esc(r.k)}</span><span class="v ${r.cls || ''}">${esc(r.v)}</span></div>`;
    }).join('');
  },
  clock(t) { $('#hud-clock').textContent = t; },
  flash(kind) {
    const c = { ok: '74, 222, 128', warn: '251, 191, 36', bad: '248, 113, 113' }[kind] || '255,255,255';
    this.el.animate([{ boxShadow: `0 0 0 3px rgba(${c},0.9)` }, { boxShadow: `0 0 0 0 rgba(${c},0)` }], { duration: 900 });
    sfx[kind]?.();
    sfx.haptic(kind === 'bad' ? 2 : 1);
  },
  close() { this.el.hidden = true; },
};
$('.hud-head').addEventListener('click', () => $('#hud').classList.toggle('collapsed'));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 5, 30000);
const stage = new THREE.Group(); // everything in city metres lives here
scene.add(stage);

const hemi = new THREE.HemisphereLight(0xdfefff, 0x8a7f6a, 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

const SKY_DAY = new THREE.Color(0xbcd6ea);
const SKY_NIGHT = new THREE.Color(0x060a14);
scene.fog = new THREE.Fog(SKY_DAY, 4000, 14000);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.48;
controls.minDistance = 60;
controls.maxDistance = 7000;
controls.screenSpacePanning = false;

// AR dressing: a soft glow under the tabletop model and a ring that sweeps out while it builds
const glowDisc = new THREE.Mesh(
  new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x39d0ff, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }),
);
const pulse = new THREE.Mesh(
  new THREE.RingGeometry(0.93, 1, 72).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x7fe3ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
);
glowDisc.visible = pulse.visible = false;
glowDisc.renderOrder = -1;
scene.add(glowDisc, pulse);

// ---------------------------------------------------------------- state
const state = {
  view: 'map',
  night: false,
  labels: true,
  scenario: null,
  scenarioKey: null,
  follow: null,
  followOpts: {},
  chase: true,
  // mode 'table': miniature in front of you. mode 'stand': life-size, you stand at a viewpoint.
  ar: { mode: 'table', scale: 1, dist: 1.4, yaw: 0, spin: 0, height: -0.55, reveal: 1, viewpoint: null, sky: false, fov: 62 },
  imported: [],
  pendingPlace: null,
  usdz: null,
};
let city, landmarks, data, scenarioRoot;
const camAR = new CameraAR(video);

// ---------------------------------------------------------------- labels
const labelsEl = $('#labels');
const labelMap = new Map();
const labels = {
  add(id, text, getPos, cls = '') {
    this.remove(id);
    const el = document.createElement('div');
    el.className = `label ${cls}`;
    el.textContent = text;
    labelsEl.appendChild(el);
    labelMap.set(id, { el, getPos });
  },
  remove(id) {
    const l = labelMap.get(id);
    if (l) { l.el.remove(); labelMap.delete(id); }
  },
};
const v3 = new THREE.Vector3();
const updateLabels = () => {
  if (!state.labels) return;
  const w = window.innerWidth, h = window.innerHeight;
  for (const { el, getPos } of labelMap.values()) {
    const p = getPos();
    if (!p) { el.style.display = 'none'; continue; }
    v3.copy(p);
    stage.localToWorld(v3);
    v3.project(camera);
    if (v3.z > 1 || v3.z < -1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1) { el.style.display = 'none'; continue; }
    el.style.display = '';
    el.style.transform = `translate(${((v3.x + 1) / 2) * w}px, ${((1 - v3.y) / 2) * h - 6}px) translate(-50%, -100%)`;
  }
};

// ---------------------------------------------------------------- water test
let waterPolys = [];
const pointInFlat = (x, y, f) => {
  let c = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i], yi = f[i + 1], xj = f[j], yj = f[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const isWater = (x, z) => waterPolys.some((f) => pointInFlat(x, -z, f));

// ---------------------------------------------------------------- layout per view
const Y_AXIS = new THREE.Vector3(0, 1, 0);

// Sun and shadow frustum follow the stage, whatever its scale and rotation.
const layoutSun = () => {
  const b = city.bounds;
  const k = stage.scale.x;
  stage.updateMatrixWorld(true);
  sun.position.copy(stage.localToWorld(new THREE.Vector3(b.cx + 1400, 2600, b.cz + 900)));
  sun.target.position.copy(stage.localToWorld(new THREE.Vector3(b.cx, 0, b.cz)));
  const s = sun.shadow.camera;
  const r = 2300 * k;
  s.left = -r; s.right = r; s.top = r; s.bottom = -r; s.near = 100 * k; s.far = 7000 * k;
  s.updateProjectionMatrix();
  sun.shadow.normalBias = Math.max(0.0002, 1.2 * k);
};

const layoutMap = () => {
  stage.position.set(0, 0, 0);
  stage.scale.setScalar(1);
  stage.rotation.set(0, 0, 0);
  camera.near = 5;
  camera.far = 30000;
  camera.fov = 50;
  camera.updateProjectionMatrix();
  layoutSun();
  scene.fog.near = 4000; scene.fog.far = 14000;
  glowDisc.visible = pulse.visible = false;
};

const easeOut = (t) => 1 - Math.pow(1 - t, 3);

const layoutAR = () => {
  const b = city.bounds;
  const A = state.ar;
  if (A.mode === 'stand' && A.viewpoint) {
    // life-size: move the world so the viewpoint's eye sits at the phone
    const vp = A.viewpoint;
    const rot = A.yaw - vp.yaw0 + A.spin;
    stage.scale.setScalar(1);
    stage.rotation.set(0, rot, 0);
    stage.position.copy(vp.eye()).applyAxisAngle(Y_AXIS, rot).negate();
    camera.near = 0.5;
    camera.far = 16000;
    camera.fov = A.fov;
    camera.updateProjectionMatrix();
    scene.fog.near = A.sky ? 3000 : 1e6;
    scene.fog.far = A.sky ? 12000 : 1e7;
    glowDisc.visible = pulse.visible = false;
    layoutSun();
    return;
  }
  const k = (1.1 / b.width) * A.scale;
  const e = easeOut(A.reveal);
  stage.scale.set(k, k * Math.max(e, 0.002), k);
  const rot = A.yaw + A.spin;
  stage.rotation.set(0, rot, 0);
  // place the model centre `dist` metres ahead along the saved heading, below the eye
  const fwd = new THREE.Vector3(-Math.sin(A.yaw), 0, -Math.cos(A.yaw));
  const anchor = fwd.multiplyScalar(A.dist).add(new THREE.Vector3(0, A.height, 0));
  const c = new THREE.Vector3(b.cx, 0, b.cz).multiplyScalar(k).applyAxisAngle(Y_AXIS, rot);
  stage.position.copy(anchor).sub(c);
  camera.near = 0.01;
  camera.far = 60;
  camera.fov = 62;
  camera.updateProjectionMatrix();
  scene.fog.near = 1e6; scene.fog.far = 1e7;
  // glow under the model and the expanding ring while it builds
  glowDisc.visible = true;
  glowDisc.position.copy(anchor).y -= 0.008;
  glowDisc.scale.setScalar(1.05 * A.scale);
  pulse.visible = A.reveal < 1;
  pulse.position.copy(anchor).y += 0.002;
  pulse.scale.setScalar(Math.max(0.02, e * 0.95 * A.scale));
  pulse.material.opacity = 1 - e;
  stage.scale.x = k; // keep layoutSun reading the true scale
  layoutSun();
};

const setNight = (n) => {
  state.night = n;
  city.setNight(n);
  landmarks.setNight(n);
  hemi.intensity = n ? 0.25 : 1.1;
  hemi.color.set(n ? 0x6f86b8 : 0xdfefff);
  sun.intensity = n ? 0.35 : 2.4;
  sun.color.set(n ? 0x9fb4ff : 0xfff1dc);
  renderer.toneMappingExposure = n ? 1.25 : 1.05;
  applyBackground();
  $('#btn-time').setAttribute('aria-pressed', String(n));
  $('#btn-time').innerHTML = n
    ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
};

const applyBackground = () => {
  const skyOn = state.view === 'ar' && state.ar.mode === 'stand' && state.ar.sky;
  document.body.classList.toggle('ar-sky', skyOn);
  if (state.view === 'ar' && !skyOn) {
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
  } else {
    scene.background = state.night ? SKY_NIGHT : SKY_DAY;
    scene.fog.color.copy(state.night ? SKY_NIGHT : SKY_DAY);
  }
};

// ---------------------------------------------------------------- views
let wakeLock = null;
const setView = async (view) => {
  if (view === 'quicklook') return launchQuickLook();
  if (view === state.view) return;
  const mark = (v) => document.querySelectorAll('.seg button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === v)));
  mark(view);

  if (view === 'ar') {
    if (!CameraAR.supported()) { toast('This browser has no camera access.'); mark('map'); return; }
    try {
      const { gyroAllowed } = await camAR.start();
      state.view = 'ar';
      document.body.classList.add('ar-camera');
      $('#viewpoints').hidden = false;
      $('#btn-capture').hidden = false;
      $('#mode-pill').textContent = 'Camera AR';
      controls.enabled = false;
      state.follow = null;
      camera.position.set(0, 0, 0);
      camera.quaternion.identity();
      navigator.wakeLock?.request('screen').then((l) => { wakeLock = l; }).catch(() => {});
      selectViewpoint('table', true);
      // the first gyro reading lands a moment later: aim again once it has
      setTimeout(() => { if (state.view === 'ar') recenter(); }, 400);
      toast(gyroAllowed ? 'Drag to spin or push away, pinch to resize. Try “Merlion Park” below to stand inside it.' : 'Motion access denied: drag to look around.', 5000);
    } catch (err) {
      console.error(err);
      toast(err.name === 'NotAllowedError' ? 'Camera permission was denied. Allow it in Settings › Safari › Camera.' : err.message || 'Camera unavailable', 5000);
      mark('map');
    }
    return;
  }
  // back to map
  camAR.stop();
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
  state.view = 'map';
  document.body.classList.remove('ar-camera');
  $('#viewpoints').hidden = true;
  $('#btn-capture').hidden = true;
  $('#mode-pill').textContent = '3D map';
  controls.enabled = true;
  layoutMap();
  resetMapCamera(false);
  applyBackground();
};

const recenter = () => {
  if (state.view !== 'ar') return;
  camAR.apply(camera, 1);
  state.ar.yaw = camAR.yaw(camera);
  state.ar.spin = 0;
  layoutAR();
};

// ---------------------------------------------------------------- viewpoints (AR)
let viewpoints = [];
const buildViewpoints = () => {
  const A = landmarks.anchors;
  const f = city.field;
  const ground = (p, min = 0) => Math.max(f.maxAround(p.x, p.z, 6), min) + 1.7;
  const spot = (id, name, at, lookAt, minY = 0) => {
    if (!at || !lookAt) return;
    const eye = at.clone();
    eye.y = ground(at, minY);
    const d = lookAt.clone().sub(eye);
    viewpoints.push({ id, name, eye: () => eye, yaw: () => Math.atan2(-d.x, -d.z) });
  };
  viewpoints = [{ id: 'table', name: 'Tabletop' }];
  spot('merlion', 'Merlion Park', A.merlion && A.merlion.clone().add(new THREE.Vector3(28, 0, 26)), A.mbs);
  spot('skypark', 'SkyPark deck', A.skypark, A.raffles, A.skypark ? A.skypark.y - 2 : 0);
  spot('helix', 'Helix Bridge', A.helix, A.bay, 7);
  spot('flyer', 'Top of the Flyer', A.flyer && A.flyer.clone().add(new THREE.Vector3(0, 76, 0)), A.bay, A.flyer ? A.flyer.y + 76 : 0);
  // north-west corner of the basin: the light show hangs between you and Marina Bay Sands
  spot('water', 'On the water', new THREE.Vector3(-450, 0, -390), A.bay, 3);
  viewpoints.push({
    id: 'fpv', name: 'Ride a drone', fpv: true,
    drone: () => state.scenario?.fpvTarget?.() || null,
    eye() { const d = this.drone(); return d ? d.pos.clone().add(new THREE.Vector3(0, 5, 0)) : new THREE.Vector3(); },
    yaw() { const d = this.drone(); return d ? d.heading : 0; },
  });
};

const renderViewpoints = () => {
  const box = $('#viewpoints');
  box.innerHTML = '';
  const cur = state.ar.mode === 'table' ? 'table' : state.ar.viewpoint?.id;
  for (const vp of viewpoints) {
    if (vp.fpv && !vp.drone()) continue;
    const b = document.createElement('button');
    b.className = `chip${vp.id === cur ? ' active' : ''}`;
    b.textContent = vp.name;
    b.addEventListener('click', () => { sfx.tap(); selectViewpoint(vp.id); });
    box.appendChild(b);
  }
  const tool = (label, fn) => {
    const b = document.createElement('button');
    b.className = 'chip tool';
    b.textContent = label;
    b.addEventListener('click', fn);
    box.appendChild(b);
  };
  if (state.ar.mode === 'stand') tool(state.ar.sky ? 'Sky: on' : 'Sky: off', () => { state.ar.sky = !state.ar.sky; applyBackground(); layoutAR(); renderViewpoints(); });
  tool('Recenter', () => { recenter(); sfx.haptic(); });
};

const selectViewpoint = (id, first = false) => {
  const vp = viewpoints.find((v) => v.id === id) || viewpoints[0];
  const A = state.ar;
  camAR.apply(camera, 1);
  A.yaw = camAR.yaw(camera);
  A.spin = 0;
  if (vp.id === 'table') {
    A.mode = 'table';
    A.viewpoint = null;
    A.reveal = 0; // rebuild animation
    sfx.reveal();
    $('#mode-pill').textContent = 'Camera AR';
  } else {
    A.mode = 'stand';
    A.viewpoint = vp;
    vp.yaw0 = vp.yaw();
    A.fov = 62;
    sfx.whoosh();
    $('#mode-pill').textContent = vp.name;
    if (!first) toast(vp.fpv ? 'You are riding the drone. Look around with your phone.' : `Standing at ${vp.name}, life-size. Turn around to look. Pinch to zoom.`, 3500);
  }
  sfx.haptic();
  applyBackground();
  layoutAR();
  renderViewpoints();
  state.scenario?.onViewChange?.();
};

// ---------------------------------------------------------------- photo
const capture = async () => {
  renderer.render(scene, camera); // same task as the copy, so the drawing buffer is still valid
  const w = canvas.width, h = canvas.height;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const x = out.getContext('2d');
  const showVideo = state.view === 'ar' && !document.body.classList.contains('ar-sky') && video.videoWidth;
  if (showVideo) {
    const s = Math.max(w / video.videoWidth, h / video.videoHeight);
    const dw = video.videoWidth * s, dh = video.videoHeight * s;
    x.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
  } else {
    x.fillStyle = `#${(state.night ? SKY_NIGHT : SKY_DAY).getHexString()}`;
    x.fillRect(0, 0, w, h);
  }
  x.drawImage(canvas, 0, 0, w, h);
  x.font = `600 ${Math.round(w * 0.028)}px -apple-system, sans-serif`;
  x.fillStyle = 'rgba(255,255,255,0.85)';
  x.shadowColor = 'rgba(0,0,0,0.6)'; x.shadowBlur = 6;
  x.fillText('Marina Bay AR', w * 0.04, h - w * 0.04);
  $('#flash').animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 350 });
  sfx.tap(); sfx.haptic();
  const blob = await new Promise((r) => out.toBlob(r, 'image/jpeg', 0.92));
  if (!blob) return toast('Could not take the photo.');
  const file = new File([blob], 'marina-bay-ar.jpg', { type: 'image/jpeg' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
  } catch (err) {
    if (err.name === 'AbortError') return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  toast('Photo saved.');
};

const resetMapCamera = (animate = true) => {
  const b = city.bounds;
  const target = new THREE.Vector3(b.cx - 250, 0, b.cz - 120);
  const pos = new THREE.Vector3(b.cx + 1500, 1500, b.cz + 1900);
  if (!animate) {
    controls.target.copy(target);
    camera.position.copy(pos);
    controls.update();
  }
};

const launchQuickLook = async () => {
  const a = $('#quicklook');
  const supportsAR = a.relList && a.relList.supports && a.relList.supports('ar');
  try {
    if (!state.usdz) {
      toast('Building the AR model…', 8000);
      await new Promise((r) => setTimeout(r, 30));
      state.usdz = await exportUSDZ(city, landmarks, state.imported);
    }
    if (supportsAR) {
      showQuickLookPrompt();
    } else {
      toast('AR Quick Look needs Safari on iPhone or iPad. Downloading the USDZ instead.', 4500);
      const url = URL.createObjectURL(state.usdz);
      const d = document.createElement('a');
      d.href = url; d.download = 'marina-bay.usdz';
      document.body.appendChild(d); d.click(); d.remove();
    }
  } catch (err) {
    console.error(err);
    toast(`Could not build the AR model: ${err.message}`, 5000);
  }
};

// Quick Look must open from a direct tap, so ask for one once the file is ready
const showQuickLookPrompt = () => {
  let dlg = $('#ql-dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'ql-dialog';
    dlg.innerHTML = `<form method="dialog" class="sheet-inner">
      <div class="sheet-grip"></div>
      <h2>Place Marina Bay in your room</h2>
      <p class="muted">Opens Apple AR Quick Look. Move your phone slowly over a table or floor until the model lands, then pinch to resize and walk around it.</p>
      <button type="button" class="primary" id="ql-open">Open in AR</button>
      <button class="ghost" style="width:100%;margin-top:8px" value="close">Not now</button>
    </form>`;
    dlg.style.cssText = 'margin:auto auto 0;padding:0;border:0;width:100%;max-width:560px;background:transparent;color:inherit';
    document.body.appendChild(dlg);
    dlg.querySelector('#ql-open').addEventListener('click', () => {
      openQuickLook(state.usdz, $('#quicklook'));
      dlg.close();
    });
  }
  dlg.showModal();
};

// ---------------------------------------------------------------- scenarios
const ctx = {
  get root() { return scenarioRoot; },
  get field() { return city.field; },
  get anchors() { return landmarks.anchors; },
  get data() { return data; },
  get bounds() { return city.bounds; },
  hud, toast, labels, isWater, sfx,
  // in drone FPV the pilot steers by looking: yaw of the phone in city space
  lookYaw: () => (state.view === 'ar' && state.ar.mode === 'stand' && state.ar.viewpoint?.fpv ? camAR.yaw(camera) - stage.rotation.y : null),
  setNight: (n) => setNight(n),
  follow: (obj, opts = {}) => {
    if (state.view !== 'map') return;
    state.follow = obj;
    state.followOpts = opts;
    if (obj && opts.chase) state.chase = true;
  },
  // smoothly move the map camera to look at `target` (stage metres) from `dist` away
  flyTo: (target, dist, lift = 0.35, fixedDir = null) => {
    if (state.view !== 'map') return;
    const dir = fixedDir ? fixedDir.clone().normalize() : camera.position.clone().sub(controls.target).setY(0).normalize();
    const to = target.clone().addScaledVector(dir, dist).setY(target.y + dist * lift);
    state.tween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: to, t1: target.clone(), k: 0 };
    // place the camera immediately for code that reads it right away (show facing)
    state.tweenPreview = to;
  },
  toggleChase: () => { state.chase = !state.chase; toast(state.chase ? 'Chase camera' : 'Orbit camera'); },
  showSticks: (on) => { $('#sticks').hidden = !on; },
  sticks: { left: { x: 0, y: 0 }, right: { x: 0, y: 0 } },
  keys: new Set(),
  cameraPosInRoot: () => scenarioRoot.worldToLocal(state.tweenPreview && state.view === 'map' ? state.tweenPreview.clone() : camera.getWorldPosition(new THREE.Vector3())),
  pointScale: () => {
    const h = renderer.domElement.height;
    return ((h / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * stage.scale.x * (11 / 9);
  },
};

const setScenario = (key) => {
  if (state.scenario) {
    state.scenario.stop();
    state.scenario = null;
  }
  const same = state.scenarioKey === key;
  state.scenarioKey = null;
  state.follow = null;
  document.querySelectorAll('.scenarios button').forEach((b) => b.classList.remove('active'));
  if (same || !key || !SCENARIOS[key]) {
    hud.close();
    state.scenario = new SCENARIOS.ambient(ctx); // a few drones always keep the city alive
  } else {
    state.scenario = new SCENARIOS[key](ctx);
    state.scenarioKey = key;
    document.querySelector(`.scenarios button[data-scenario="${key}"]`)?.classList.add('active');
  }
  if (state.view === 'ar') {
    if (state.ar.viewpoint?.fpv && !state.scenario.fpvTarget?.()) selectViewpoint('table');
    else renderViewpoints();
  }
};

// ---------------------------------------------------------------- input
const setupSticks = () => {
  for (const side of ['left', 'right']) {
    const el = $(`#stick-${side}`);
    const knob = el.querySelector('.knob');
    let id = null;
    const move = (e) => {
      const r = el.getBoundingClientRect();
      let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      let y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      ctx.sticks[side].x = x;
      ctx.sticks[side].y = -y;
      knob.style.transform = `translate(${x * 36}px, ${y * 36}px)`;
    };
    el.addEventListener('pointerdown', (e) => { id = e.pointerId; el.setPointerCapture(id); move(e); e.stopPropagation(); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      ctx.sticks[side].x = ctx.sticks[side].y = 0;
      knob.style.transform = '';
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  window.addEventListener('keydown', (e) => ctx.keys.add(e.code));
  window.addEventListener('keyup', (e) => ctx.keys.delete(e.code));
  window.addEventListener('blur', () => ctx.keys.clear());
};

// AR gestures. Tabletop: drag sideways spins, drag up/down pushes away or pulls closer, pinch resizes.
// Standing: drag turns the world (so you can look around from the sofa), pinch zooms like binoculars.
const setupARGestures = () => {
  const pts = new Map();
  let startDist = 0, startScale = 1, startFov = 62, lastX = 0, lastY = 0, lastTap = 0, moved = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (state.view !== 'ar') return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      startDist = Math.hypot(a.x - b.x, a.y - b.y);
      startScale = state.ar.scale;
      startFov = state.ar.fov;
    }
    lastX = e.clientX; lastY = e.clientY; moved = 0;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (state.view !== 'ar' || !pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const A = state.ar;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const ratio = Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, startDist);
      if (A.mode === 'table') A.scale = THREE.MathUtils.clamp(startScale * ratio, 0.2, 4);
      else A.fov = THREE.MathUtils.clamp(startFov / ratio, 14, 85);
      layoutAR();
    } else if (pts.size === 1) {
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (!camAR.hasGyro) {
        camAR.dragYaw += dx * 0.005;
        camAR.dragPitch = THREE.MathUtils.clamp(camAR.dragPitch + dy * 0.005, -1.4, 1.4);
      } else if (A.mode === 'table') {
        A.spin += dx * 0.008;
        A.dist = THREE.MathUtils.clamp(A.dist - dy * 0.004, 0.35, 5);
        layoutAR();
      } else {
        A.spin += dx * 0.004 * (A.fov / 62);
        layoutAR();
      }
    }
    lastX = e.clientX; lastY = e.clientY;
  });
  const up = (e) => {
    if (!pts.delete(e.pointerId) || state.view !== 'ar') return;
    // double tap recentres
    const now = performance.now();
    if (moved < 10) {
      if (now - lastTap < 320) { recenter(); sfx.haptic(); lastTap = 0; } else lastTap = now;
    }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
};

// tap-to-place for imported models (map view)
const setupTapPlace = () => {
  let down = null;
  const ray = new THREE.Raycaster();
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || !state.pendingPlace) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8 || performance.now() - down.t > 500) return;
    const ndc = new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects([city.group], true);
    if (!hits.length) return;
    const p = stage.worldToLocal(hits[0].point.clone());
    state.pendingPlace.position.set(p.x, Math.max(0, p.y), p.z);
    toast(`Placed ${state.pendingPlace.name}`);
    state.pendingPlace = null;
    state.usdz = null;
  });
};

// ---------------------------------------------------------------- files
const setupFiles = () => {
  const sheet = $('#sheet');
  $('#btn-menu').addEventListener('click', () => sheet.showModal());
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });

  $('#file-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      toast(`Loading ${file.name}…`);
      const obj = await importModel(file);
      // drop it where the camera is looking
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(0, 0), camera);
      const hit = ray.intersectObjects([city.group], true)[0];
      const p = hit ? stage.worldToLocal(hit.point.clone()) : new THREE.Vector3(city.bounds.cx, 0, city.bounds.cz);
      obj.position.set(p.x, Math.max(0, p.y), p.z);
      scenarioRoot.add(obj);
      state.imported.push(obj);
      state.pendingPlace = obj;
      state.usdz = null;
      renderImported();
      sheet.close();
      toast(`${file.name} added. Tap the map to move it.`, 3500);
    } catch (err) {
      console.error(err);
      toast(`Could not open ${file.name}: ${err.message}`, 5000);
    }
  });

  document.querySelectorAll('[data-export]').forEach((b) => b.addEventListener('click', async () => {
    const kind = b.dataset.export;
    b.disabled = true;
    const label = b.textContent;
    b.textContent = 'Exporting…';
    try {
      await new Promise((r) => setTimeout(r, 30));
      if (kind === 'usdz') await saveUSDZ(city, landmarks, state.imported);
      if (kind === 'glb') await saveGLB(city, landmarks, state.imported);
      if (kind === 'stl') await saveSTL(city, landmarks, state.imported);
    } catch (err) {
      console.error(err);
      toast(`Export failed: ${err.message}`, 5000);
    } finally {
      b.disabled = false;
      b.textContent = label;
    }
  }));

  $('#opt-shadows').addEventListener('change', (e) => {
    renderer.shadowMap.enabled = e.target.checked;
    sun.castShadow = e.target.checked;
    scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
  });
  $('#opt-roads').addEventListener('change', (e) => { city.layers.roads.visible = e.target.checked; });
  $('#opt-stats').addEventListener('change', (e) => { $('#stats').hidden = !e.target.checked; });
};

const renderImported = () => {
  const list = $('#imported-list');
  list.innerHTML = '';
  for (const obj of state.imported) {
    const row = document.createElement('div');
    row.className = 'imported';
    row.innerHTML = `<span>${esc(obj.name)}</span>`;
    const size = document.createElement('input');
    size.type = 'range'; size.min = '0.1'; size.max = '5'; size.step = '0.05'; size.value = String(obj.scale.x / obj.userData.baseScale);
    size.style.flex = '1';
    size.addEventListener('input', () => { obj.scale.setScalar(obj.userData.baseScale * Number(size.value)); state.usdz = null; });
    const move = document.createElement('button');
    move.type = 'button'; move.textContent = 'Move'; move.style.color = 'var(--accent-2)';
    move.addEventListener('click', () => { state.pendingPlace = obj; $('#sheet').close(); toast('Tap the map to place it.'); });
    const del = document.createElement('button');
    del.type = 'button'; del.textContent = 'Remove';
    del.addEventListener('click', () => {
      scenarioRoot.remove(obj);
      state.imported = state.imported.filter((o) => o !== obj);
      state.usdz = null;
      renderImported();
    });
    row.append(size, move, del);
    list.appendChild(row);
  }
};

// ---------------------------------------------------------------- frame loop
const clock = new THREE.Clock();
let fpsAcc = 0, fpsN = 0, slowTicks = 0;
const followTmp = new THREE.Vector3();
const lastFollow = new THREE.Vector3();

const frame = () => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.elapsedTime;

  if (state.view === 'ar') {
    camAR.apply(camera, dt);
    const A = state.ar;
    if (A.mode === 'table' && A.reveal < 1) {
      A.reveal = Math.min(1, A.reveal + dt / 1.6);
      layoutAR();
    } else if (A.mode === 'stand' && A.viewpoint?.fpv) {
      if (A.viewpoint.drone()) layoutAR();
      else selectViewpoint('table');
    }
    glowDisc.material.opacity = 0.42 + Math.sin(t * 1.7) * 0.1;
  } else {
    if (state.follow) {
      const p = state.follow.getWorldPosition(followTmp);
      if (state.followOpts.chase && state.chase) {
        const yaw = state.followOpts.getYaw ? state.followOpts.getYaw() : 0;
        const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
        const want = p.clone().addScaledVector(fwd, -70).add(new THREE.Vector3(0, 26, 0));
        camera.position.lerp(want, Math.min(1, dt * 3));
        controls.target.lerp(p.clone().addScaledVector(fwd, 30), Math.min(1, dt * 5));
        camera.lookAt(controls.target);
      } else {
        if (lastFollow.lengthSq() === 0) lastFollow.copy(p);
        const delta = p.clone().sub(lastFollow);
        camera.position.add(delta);
        controls.target.add(delta);
        controls.update();
      }
      lastFollow.copy(p);
    } else {
      lastFollow.set(0, 0, 0);
      if (state.tween) {
        const tw = state.tween;
        tw.k = Math.min(1, tw.k + dt / 2.2);
        const e = tw.k < 0.5 ? 2 * tw.k * tw.k : 1 - Math.pow(-2 * tw.k + 2, 2) / 2;
        camera.position.lerpVectors(tw.p0, tw.p1, e);
        controls.target.lerpVectors(tw.t0, tw.t1, e);
        if (tw.k >= 1) { state.tween = null; state.tweenPreview = null; }
      }
      controls.update();
    }
  }

  landmarks.update(t, dt);
  if (state.scenario) state.scenario.tick(dt, t);
  // rotor hum while you fly or ride a drone
  const ride = state.view === 'ar' && state.ar.viewpoint?.fpv && state.ar.mode === 'stand';
  const humDrone = state.scenarioKey === 'pilot' || ride ? state.scenario?.fpvTarget?.() : null;
  sfx.hum(humDrone ? (ride ? 1 : 0.7) : 0, humDrone ? Math.min(1, humDrone.vel.length() / 34) : 0);
  // keep the water a touch alive
  city.mats.water.emissiveIntensity = (state.night ? 0.6 : 0.2) + Math.sin(t * 0.8) * 0.04;

  renderer.render(scene, camera);
  updateLabels();

  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) {
    if (!$('#stats').hidden) $('#stats').textContent = `${Math.round(fpsN / fpsAcc)} fps · ${renderer.info.render.calls} draws · ${Math.round(renderer.info.render.triangles / 1000)}k tris`;
    // drop resolution a notch if the phone can't hold a smooth frame rate
    const fps = fpsN / fpsAcc;
    slowTicks = fps < 38 ? slowTicks + 1 : 0;
    if (slowTicks >= 4 && renderer.getPixelRatio() > 1.2 && !document.hidden) {
      renderer.setPixelRatio(Math.max(1, renderer.getPixelRatio() - 0.25));
      resize();
      slowTicks = 0;
    }
    fpsAcc = 0; fpsN = 0;
  }
};

const resize = () => {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
};

// ---------------------------------------------------------------- boot
const boot = async () => {
  try {
    loader.set('Downloading Marina Bay map data…', 0.1);
    const res = await fetch('data/marina.json');
    if (!res.ok) throw new Error(`map data ${res.status}`);
    data = await res.json();
    loader.set(`Extruding ${data.buildings.length.toLocaleString()} buildings…`, 0.45);
    await new Promise((r) => setTimeout(r, 20));
    city = buildCity(data);
    stage.add(city.group);
    loader.set('Adding landmarks…', 0.75);
    await new Promise((r) => setTimeout(r, 20));
    landmarks = buildLandmarks(data, city.field);
    stage.add(landmarks.group);
    scenarioRoot = new THREE.Group();
    scenarioRoot.name = 'Scenarios';
    stage.add(scenarioRoot);
    waterPolys = [...data.water, ...data.sea];

    for (const l of data.labels) {
      const p = new THREE.Vector3(l.p[0], 0, -l.p[1]);
      p.y = Math.max(city.field.maxAround(p.x, p.z, 30), 20) + 25;
      labels.add(`lm-${l.n}`, l.n, () => p);
    }

    city.group.traverse((o) => { if (o.isMesh) o.matrixAutoUpdate = true; });
    resize();
    layoutMap();
    resetMapCamera(false);
    setNight(false);
    applyBackground();
    buildViewpoints();
    renderer.setAnimationLoop(frame);
    loader.set('Ready', 1);
    const q = new URLSearchParams(location.search);
    setScenario(q.get('scenario'));
    if (q.get('night')) setNight(true);
    // deep links (and the smoke test) skip the start screen; AR itself always needs a tap
    if (q.has('scenario') || q.has('skip')) loader.done();
    else loader.ready();
  } catch (err) {
    console.error(err);
    loader.set(`Failed to load: ${err.message}`);
  }
};

window.addEventListener('resize', resize);
document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
document.querySelectorAll('.scenarios button').forEach((b) => b.addEventListener('click', () => { sfx.tap(); sfx.haptic(); setScenario(b.dataset.scenario); }));
$('#btn-time').addEventListener('click', () => setNight(!state.night));
$('#btn-labels').addEventListener('click', (e) => {
  state.labels = !state.labels;
  labelsEl.classList.toggle('off', !state.labels);
  e.currentTarget.setAttribute('aria-pressed', String(state.labels));
});
$('#btn-capture').addEventListener('click', capture);
$('#btn-start-ar').addEventListener('click', async () => {
  if (!viewpoints.length) return; // city still loading
  sfx.unlock();
  await setView('ar'); // must run inside this tap: iOS only grants camera and motion from a gesture
  loader.done();
});
$('#btn-start-map').addEventListener('click', () => { sfx.unlock(); sfx.tap(); loader.done(); });
document.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
$('#opt-sound').checked = !sfx.muted;
$('#opt-sound').addEventListener('change', (e) => sfx.setMuted(!e.target.checked));
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.view === 'ar') setView('map');
});

setupSticks();
setupARGestures();
setupTapPlace();
setupFiles();
boot();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// exposed for debugging from the console
window.bay = { state, scene, camera, stage, setScenario, setNight, setView, selectViewpoint, capture, get city() { return city; }, get landmarks() { return landmarks; } };
