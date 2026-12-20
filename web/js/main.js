import * as THREE from 'three';
import { buildCity } from './city.js';
import { buildLandmarks } from './landmarks.js';
import { CameraAR } from './ar.js';
import { SCENARIOS } from './scenarios.js';
import { glowTexture, droneView } from './drone.js';
import { sfx } from './sfx.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#scene');
const video = $('#camera');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ----------------------------------------------------------- Local controls
const settings = $('#settings'), prompt = $('#prompt');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const coarse = matchMedia('(pointer: coarse)');
const loader = {
  set(text, frac) {
    $('#loader-status').textContent = text;
    if (frac != null) $('#loader-bar').value = frac;
  },
  done() {
    $('#loader').hidden = true;
    $('#btn-settings').focus({ preventScroll: true });
  },
  ready() {
    $('#loader-status').textContent = 'Place the city in your room. Fly the circuit or watch the drones at work.';
    $('#loader-bar').hidden = true;
    $('#start-actions').hidden = false;
  },
};

// A new notice replaces the previous action and timer as well as the text.
const notice = $('#notice'), noticeAction = $('#notice button');
let noticeTimer, launchTip;
function dismissToast() {
  clearTimeout(noticeTimer);
  notice.hidden = true;
  noticeAction.onclick = null;
}
function toast(message, duration = 2800, [action] = []) {
  dismissToast();
  $('#notice span').textContent = message;
  noticeAction.hidden = !action;
  if (action) {
    noticeAction.textContent = action.text;
    noticeAction.onclick = () => { dismissToast(); action.handler(); };
  }
  notice.hidden = false;
  if (duration) noticeTimer = setTimeout(dismissToast, duration);
}

function alertBox(header, message, retry = false) {
  releaseSticks();
  sfx.hum(0);
  $('#prompt-title').textContent = header;
  $('#prompt-message').textContent = message;
  $('#explore').hidden = state.live;
  $('#prompt-action').textContent = retry ? 'Try again' : 'OK';
  $('#prompt-action').onclick = () => { prompt.close(); if (retry) launch(); };
  if (!prompt.open) prompt.showModal();
}

const hud = {
  el: $('#hud'),
  details: $('#hud-details'),
  expand(open) {
    this.last = 0;
    this.details.hidden = !open;
    $('#hud-toggle').setAttribute('aria-expanded', String(open));
  },
  open(title, actions = []) {
    this.el.hidden = false;
    this.expand(false);
    this.summary('');
    $('#hud-title').textContent = title;
    const box = $('#hud-actions');
    box.replaceChildren();
    for (const a of actions) {
      const b = document.createElement('button');
      if (a.primary) b.className = 'primary';
      b.textContent = a.label;
      b.addEventListener('click', () => { sfx.tap(); a.onClick(b); });
      box.appendChild(b);
    }
    this.markup = '';
    $('#hud-body').replaceChildren();
  },
  // one short status shown in the pill
  summary(text, cls = '') {
    const el = $('#hud-summary');
    if (el.textContent !== text) el.textContent = text;
    if (el.className !== cls) el.className = cls;
  },
  rows(rows) {
    if (this.details.hidden) return;
    // throttle DOM writes to ~6 per second
    const now = performance.now();
    if (now - (this.last || 0) < 160) return;
    this.last = now;
    const markup = rows.map((r) => {
      if (r.meter != null) {
        const color = r.meter > 0.5 ? 'ok' : r.meter > 0.2 ? 'warn' : 'bad';
        return `<div class="hud-row"><span class="k">${esc(r.k)}</span><span class="v">${Math.round(r.meter * 100)}%</span></div><progress class="${color}" aria-label="${esc(r.k)}" value="${r.meter}" max="1"></progress>`;
      }
      return `<div class="hud-row"><span class="k">${esc(r.k)}</span><span class="v ${r.cls || ''}">${esc(r.v)}</span></div>`;
    }).join('');
    if (this.markup !== markup) {
      $('#hud-body').innerHTML = markup;
      this.markup = markup;
    }
  },
  clock(t) {
    const el = $('#hud-clock');
    if (el.textContent !== t) el.textContent = t;
  },
  flash(kind) {
    const c = { ok: '74, 222, 128', warn: '251, 191, 36', bad: '248, 113, 113' }[kind] || '255,255,255';
    if (!reduced.matches) this.el.animate([{ boxShadow: `0 0 0 3px rgba(${c},0.9)` }, { boxShadow: `0 0 0 0 rgba(${c},0)` }], { duration: 900 });
    sfx[kind]?.();
    sfx.haptic(kind === 'bad' ? 2 : 1);
  },
  close() { this.expand(false); this.el.hidden = true; },
};
$('#hud-toggle').addEventListener('click', () => { sfx.tap(); hud.expand(hud.details.hidden); });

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
scene.add(sun, sun.target);

const SKY_DAY = new THREE.Color(0xbcd6ea);
const SKY_NIGHT = new THREE.Color(0x060a14);
scene.fog = new THREE.Fog(SKY_DAY, 4000, 14000);

// AR dressing: the tabletop city floats in the air above a small projector. A glow marks the
// projector, a cone of light joins it to the city, and a ring sweeps out while the city builds.
const glowDisc = new THREE.Mesh(
  new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x39d0ff, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }),
);
const pulse = new THREE.Mesh(
  new THREE.RingGeometry(0.93, 1, 72).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x7fe3ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
);
// the projector itself: a dark puck with a bright rim, visible on a white desk as well as a dark floor
const projector = new THREE.Group();
{
  const flat = (g) => g.rotateX(-Math.PI / 2);
  const dark = new THREE.MeshBasicMaterial({ color: 0x06121f, transparent: true, opacity: 0.78, depthWrite: false });
  const lit = new THREE.MeshBasicMaterial({ color: 0x53d8ff, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide });
  const rim = new THREE.Mesh(flat(new THREE.RingGeometry(0.84, 1, 64)), lit);
  const lens = new THREE.Mesh(flat(new THREE.RingGeometry(0.26, 0.4, 48)), new THREE.MeshBasicMaterial({ color: 0x53d8ff, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
  rim.renderOrder = lens.renderOrder = 1;
  projector.add(new THREE.Mesh(flat(new THREE.CircleGeometry(1, 48)), dark), rim, lens);
  projector.userData.lit = lit;
}
projector.visible = false;
projector.renderOrder = -9; // a group's order applies to all its children: drawn before everything else
const beam = new THREE.Mesh(
  new THREE.CylinderGeometry(1, 0.22, 1, 56, 1, true).translate(0, 0.5, 0),
  new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 }, uColor: { value: new THREE.Color(0x39d0ff) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float uTime; uniform float uOpacity; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        float fall = pow(1.0 - vUv.y, 1.7); // brightest at the projector
        float streak = 0.87 + 0.13 * sin(vUv.x * 6.2832 * 28.0);
        float scan = 0.85 + 0.15 * sin(vUv.y * 46.0 - uTime * 4.0); // bands of light climbing the cone
        float top = 1.0 - smoothstep(0.82, 1.0, vUv.y); // melts away just under the city
        gl_FragColor = vec4(uColor, (0.12 + 0.32 * fall) * streak * scan * top * uOpacity);
      }`,
    // blended, not additive: light added to a white wall or desk would not show at all
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }),
);
glowDisc.visible = pulse.visible = beam.visible = false;
glowDisc.renderOrder = beam.renderOrder = -8; // under the see-through city, so it shows through the ground
scene.add(glowDisc, beam, pulse, projector);

// ---------------------------------------------------------------- state
const state = {
  live: false, // camera AR running
  style: 'day', // 'day' = natural daylight model (default), 'holo' = glowing night hologram
  scenario: null,
  scenarioKey: null,
  // mode 'table': the miniature floating in front of you. mode 'stand': life-size, seen from a drone.
  ar: { mode: 'table', scale: 0.5, dist: 1, yaw: 0, spin: 0, height: -0.45, bob: 0, reveal: 1, viewpoint: null, sky: false, fov: 62, fovKick: 0 },
  shake: 0,
  shadows: true,
};
let city, landmarks, data, scenarioRoot;
const camAR = new CameraAR(video);

// ---------------------------------------------------------------- labels (scenario markers only)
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

// ---------------------------------------------------------------- off-screen drone pointers
// Arrows on the screen edge for drones you are not looking at.
const pointersEl = $('#pointers');
const pointerPool = [];
const updatePointers = () => {
  const drones = state.live ? (state.scenario?.drones || []) : [];
  const w = window.innerWidth, h = window.innerHeight;
  const top = 64, bottom = h - 150, side = 22;
  const mine = riding() ? state.scenario?.fpvTarget?.() : null;
  let n = 0;
  const targets = drones.filter((d) => d !== mine && d.mesh.visible).map((d) => ({ pos: d.pos, color: `#${d.mesh.userData.accent.getHexString()}` }));
  if (state.live) targets.push(...(state.scenario?.pointerTargets?.() || []));
  for (const d of targets) {
    v3.copy(d.pos);
    stage.localToWorld(v3);
    v3.applyMatrix4(camera.matrixWorldInverse);
    // direction to the drone in the camera's own axes: right is +x, up is +y, ahead is -z
    let dx = v3.x, dy = -v3.y;
    const behind = v3.z > 0;
    if (!behind) {
      v3.applyMatrix4(camera.projectionMatrix);
      const sx = ((v3.x + 1) / 2) * w, sy = ((1 - v3.y) / 2) * h;
      if (sx > side && sx < w - side && sy > top && sy < bottom) continue; // already in view
    }
    if (Math.hypot(dx, dy) < 1e-6) dx = 1; // directly behind: turn right
    let el = pointerPool[n];
    if (!el) {
      el = document.createElement('div');
      el.className = 'pointer';
      pointersEl.appendChild(el);
      pointerPool.push(el);
    }
    n++;
    // put the arrow on the edge of the safe area, in the direction you would turn to face the drone
    const cx = w / 2, cy = (top + bottom) / 2;
    const k = Math.min((w / 2 - side) / Math.max(1e-6, Math.abs(dx)), ((bottom - top) / 2) / Math.max(1e-6, Math.abs(dy)));
    el.style.display = '';
    el.style.color = d.color;
    el.style.transform = `translate(${cx + dx * k}px, ${cy + dy * k}px) translate(-50%, -50%) rotate(${Math.atan2(dy, dx)}rad)`;
  }
  for (let i = n; i < pointerPool.length; i++) pointerPool[i].style.display = 'none';
};

// ---------------------------------------------------------------- layout
const Y_AXIS = new THREE.Vector3(0, 1, 0);

// Sun and shadow frustum follow the stage, whatever its scale and rotation.
const layoutSun = (k = stage.scale.x) => {
  const b = city.bounds;
  stage.updateMatrixWorld(true);
  sun.position.copy(stage.localToWorld(new THREE.Vector3(b.cx + 1400, 2600, b.cz + 900)));
  sun.target.position.copy(stage.localToWorld(new THREE.Vector3(b.cx, 0, b.cz)));
  const s = sun.shadow.camera;
  const r = 2300 * k;
  s.left = -r; s.right = r; s.top = r; s.bottom = -r; s.near = 100 * k; s.far = 7000 * k;
  s.updateProjectionMatrix();
  sun.shadow.normalBias = Math.max(0.0002, 1.2 * k);
};

// The start screen redraws only on resize. Camera and race clock wait for permission.
const layoutBackdrop = () => {
  stage.position.set(0, 0, 0);
  stage.scale.setScalar(1);
  stage.rotation.set(0, 0, 0);
  camera.near = 5;
  camera.far = 30000;
  camera.fov = 50;
  camera.updateProjectionMatrix();
  layoutSun(1);
  city.setSolid(true);
  city.setPlinth(18);
  droneView.scale = 3;
  droneView.kx = droneView.ky = 1;
  scene.fog.near = 4000; scene.fog.far = 14000;
  const b = city.bounds;
  const a = 0.6;
  camera.position.set(b.cx - 250 + Math.sin(a) * 2300, 1500, b.cz - 120 + Math.cos(a) * 2300);
  camera.lookAt(b.cx - 250, 0, b.cz - 120);
};

const easeOut = (t) => 1 - Math.pow(1 - t, 3);

const layoutAR = () => {
  const b = city.bounds;
  const A = state.ar;
  if (A.mode === 'stand' && A.viewpoint) {
    // life-size: move the world so the viewpoint's eye sits at the phone
    const vp = A.viewpoint;
    // a drone you are piloting keeps its nose where the phone was aimed, so yawing it turns the world
    const live = vp.fpv && vp.drone()?.liveYaw;
    const rot = A.yaw - (live ? vp.yaw() : vp.yaw0) + A.spin;
    stage.scale.setScalar(1);
    stage.rotation.set(0, rot, 0);
    stage.position.copy(vp.eye()).applyAxisAngle(Y_AXIS, rot).negate();
    camera.near = 0.5;
    camera.far = 16000;
    camera.fov = A.fov + A.fovKick; // widens with speed while flying
    camera.updateProjectionMatrix();
    scene.fog.near = A.sky ? 3000 : 1e6;
    scene.fog.far = A.sky ? 12000 : 1e7;
    glowDisc.visible = pulse.visible = beam.visible = projector.visible = false;
    city.setSolid(true);
    city.setPlinth(18);
    droneView.scale = 1.4;
    droneView.kx = droneView.ky = 1;
    layoutSun(1);
    return;
  }
  city.setSolid(false); // see-through, no plinth, edges dissolve
  // on the tabletop a true-scale drone would be a speck; a smaller city gets relatively bigger drones
  droneView.scale = 3.5 * THREE.MathUtils.clamp(0.75 / A.scale, 1, 1.8);
  const k = (1.1 / b.width) * A.scale;
  const e = easeOut(A.reveal);
  const slabThick = 0.02; // the daylight model is a slab two centimetres thick, whatever its size
  city.setPlinth(slabThick / k);
  stage.scale.set(k, k * Math.max(e, 0.002), k); // builds up from flat
  droneView.kx = k;
  droneView.ky = k * Math.max(e, 0.002);
  const rot = A.yaw + A.spin;
  stage.rotation.set(0, rot, 0);
  // the city hangs in the air `dist` metres ahead along the saved heading, bobbing a little.
  // Its projector sits well below it: far enough to be seen under the front edge of the city.
  const anchor = new THREE.Vector3(-Math.sin(A.yaw) * A.dist, A.height + A.bob, -Math.cos(A.yaw) * A.dist);
  const gap = 0.12 + 0.88 * A.scale;
  const c = new THREE.Vector3(b.cx, 0, b.cz).multiplyScalar(k).applyAxisAngle(Y_AXIS, rot);
  stage.position.copy(anchor).sub(c);
  camera.near = 0.01;
  camera.far = 60;
  camera.fov = 62;
  camera.updateProjectionMatrix();
  scene.fog.near = 1e6; scene.fog.far = 1e7;
  glowDisc.visible = beam.visible = projector.visible = true;
  const reach = 0.4 * b.width * k; // radius of the cone where it meets the city
  projector.position.set(anchor.x, A.height - gap, anchor.z);
  projector.scale.setScalar(reach * 0.27);
  glowDisc.position.copy(projector.position).y += 0.002;
  glowDisc.scale.setScalar(reach * 1.1);
  beam.position.copy(projector.position);
  beam.scale.set(reach, Math.max(0.001, anchor.y - slabThick - projector.position.y), reach);
  beam.material.uniforms.uOpacity.value = e * (state.style === 'holo' ? 0.6 : 1); // the hologram is faint itself
  pulse.visible = A.reveal < 1;
  pulse.position.copy(anchor).y += 0.002;
  pulse.scale.setScalar(Math.max(0.02, e * 0.95 * A.scale));
  pulse.material.opacity = 1 - e;
  layoutSun(k);
};

// save: remember the choice for next time (only when the user picked it)
const setStyle = (style, save = false) => {
  state.style = style;
  const h = style === 'holo';
  city.setStyle(style);
  landmarks.setNight(h); // neon accents on the landmarks
  hemi.intensity = h ? 0.4 : 1.1;
  hemi.color.set(h ? 0x7fa8e0 : 0xdfefff);
  sun.intensity = h ? 0.55 : 2.4;
  sun.color.set(h ? 0x9fc4ff : 0xfff1dc);
  sun.castShadow = !h && state.shadows; // the hologram glows, it doesn't cast shadows
  renderer.toneMappingExposure = h ? 1.25 : 1.05;
  glowDisc.material.color.set(h ? 0x39d0ff : 0x9fdcff);
  beam.material.uniforms.uColor.value.set(h ? 0x39d0ff : 0x6fd6ff);
  projector.userData.lit.color.set(h ? 0x53d8ff : 0x8fe0ff);
  applyBackground();
  document.body.classList.toggle('night', h);
  $('meta[name="theme-color"]').content = h ? '#071120' : '#ecf6fc';
  $('#btn-time use').setAttribute('href', h ? '#sun' : '#moon');
  $('#btn-time').setAttribute('aria-label', h ? 'Switch to daylight' : 'Switch to night hologram');
  $('#opt-night').checked = h;
  if (save) { try { localStorage.setItem('bay-look', style); } catch { /* storage unavailable */ } }
};

const applyBackground = () => {
  const skyOn = state.live && state.ar.mode === 'stand' && state.ar.sky;
  document.body.classList.toggle('ar-sky', skyOn);
  if (state.live && !skyOn) {
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
  } else {
    scene.background = state.style === 'holo' ? SKY_NIGHT : SKY_DAY;
    scene.fog.color.copy(state.style === 'holo' ? SKY_NIGHT : SKY_DAY);
  }
};

// ---------------------------------------------------------------- camera AR
let wakeLock = null;
const keepAwake = () => navigator.wakeLock?.request('screen').then((l) => { wakeLock = l; }).catch(() => {});

// Must run inside a tap: iOS only grants camera and motion access from a gesture.
const startAR = async () => {
  if (!CameraAR.supported()) {
    alertBox('Camera unavailable', 'This browser cannot open the camera. Use a browser with camera access or take the 3D tour.');
    return false;
  }
  try {
    const { gyroAllowed } = await camAR.start();
    const first = !state.live;
    state.live = true;
    scenarioRoot.visible = true;
    $('#resume').hidden = true;
    document.body.classList.add('ar-camera');
    $('#topbar').hidden = false;
    $('#dock').hidden = false;
    $('#sticks').hidden = $('#btn-view').hidden = state.scenarioKey !== 'pilot';
    camera.position.set(0, 0, 0);
    camera.quaternion.identity();
    keepAwake();
    if (first) {
      selectViewpoint('table', true);
      state.scenario?.onLive?.();
      // the first gyro reading lands a moment later: aim again once it has
      setTimeout(() => { if (state.live) { recenter(); fitTable(); layoutAR(); } }, 400);
      if (launchTip) toast(...launchTip);
      else if (state.scenarioKey !== 'pilot') toast(coarse.matches ? 'Drag to turn. Pinch to resize. Tap Recenter to bring the city back.' : 'Drag to turn the view. Select Recenter to bring the city back.', 4500);
      launchTip = null;
    } else {
      applyBackground();
    }
    // no motion sensors: offer to switch them on, one tap away
    $('#motion-fix').hidden = gyroAllowed;
    return true;
  } catch (err) {
    camAR.stop();
    const denied = err.name === 'NotAllowedError';
    alertBox(
      denied ? 'Camera blocked' : 'Camera unavailable',
      denied ? 'Allow the camera in your browser’s site settings, then try again.' : (err.message || 'The camera could not start.'),
      true,
    );
    return false;
  }
};

// Float the tabletop city where the phone is pointing right now, a little over a metre
// away. It is always looked down on by at least ~23 degrees: seen level, a flat city
// would be edge-on.
const HOLD = 1.1;
const aimTable = () => {
  const A = state.ar;
  A.yaw = camAR.yaw(camera);
  const down = THREE.MathUtils.clamp(camAR.pitchDown(camera), 0.4, 1.2);
  A.dist = HOLD * Math.cos(down);
  A.height = -HOLD * Math.sin(down);
};
// Size the city so all of it fits across the screen, with a margin. Its front edge is the
// closest part and so the widest on screen; the size is solved against that edge.
const fitTable = () => {
  const A = state.ar, b = city.bounds;
  const halfWidth = Math.tan(THREE.MathUtils.degToRad(31)) * Math.min(camera.aspect, 1.2);
  let w = 1.1 * A.scale;
  for (let i = 0; i < 8; i++) {
    const front = Math.hypot(A.dist - (w * b.depth / b.width) / 2, A.height);
    w = 0.86 * 2 * front * halfWidth;
  }
  A.scale = THREE.MathUtils.clamp(w / 1.1, 0.25, 1);
};

// "Turn on motion": asks again from this tap. iOS shows its prompt once; after a "Don't Allow"
// it answers no without asking, and only restarting Safari brings the prompt back.
const enableMotion = async () => {
  sfx.haptic();
  const motion = await camAR.requestMotion();
  if (motion === 'granted') {
    $('#motion-fix').hidden = true;
    setTimeout(() => { if (state.live) recenter(); }, 400); // once the first reading is in
    toast('Motion is on. Move your phone to look around.', 3200);
    return;
  }
  alertBox('Motion is blocked', 'Allow motion and orientation for this site in your browser settings, then reopen the page. You can also drag to look around.');
};

function alignCamera(table) {
  // Camera-only tracking supplies rotation changes, but no starting tilt.
  // A level gaze would put the miniature below the viewport on short phones.
  if (!camAR.hasGyro) camAR.dragPitch = table ? -0.65 : 0;
  camAR.apply(camera, 1);
}
const recenter = () => {
  if (!state.live) return;
  alignCamera(state.ar.mode === 'table');
  if (state.ar.mode === 'table') aimTable();
  else state.ar.yaw = camAR.yaw(camera);
  state.ar.spin = 0;
  layoutAR();
};

// iOS stops the camera when the app goes to the background; offer a one-tap resume.
document.addEventListener('visibilitychange', () => {
  if (!state.live) return;
  if (document.hidden) {
    camAR.stop();
    sfx.hum(0);
    wakeLock?.release?.().catch(() => {});
    wakeLock = null;
  } else {
    $('#resume').hidden = false;
  }
});

// ---------------------------------------------------------------- viewpoints
let viewpoints = [];
const RIDE_OFFSET = new THREE.Vector3(0, 5, 0); // sit on top of the airframe
const buildViewpoints = () => {
  viewpoints = [
    { id: 'table', name: 'Tabletop' },
    {
      id: 'fpv', name: 'Drone FPV', fpv: true,
      drone: () => state.scenario?.fpvTarget?.() || null,
      eye() { const d = this.drone(); return d ? d.pos.clone().add(d.eyeFn ? d.eyeFn() : RIDE_OFFSET) : new THREE.Vector3(); },
      yaw() { const d = this.drone(); return d ? d.heading : 0; },
    },
  ];
};

const renderViewpoints = () => {
  const cur = state.ar.mode === 'table' ? 'table' : state.ar.viewpoint?.id;
  for (const b of document.querySelectorAll('[data-view]')) {
    b.hidden = b.dataset.view === 'fpv' && !state.scenario?.fpvTarget?.();
    b.setAttribute('aria-pressed', String(cur === b.dataset.view));
  }
};

const selectViewpoint = (id, first = false) => {
  const vp = viewpoints.find((v) => v.id === id) || viewpoints[0];
  const A = state.ar;
  alignCamera(vp.id === 'table');
  A.yaw = camAR.yaw(camera);
  A.spin = 0;
  if (vp.id === 'table') {
    aimTable();
    if (first) fitTable();
    A.mode = 'table';
    A.viewpoint = null;
    A.reveal = reduced.matches ? 1 : 0;
    sfx.reveal();
  } else {
    A.mode = 'stand';
    A.viewpoint = vp;
    vp.yaw0 = vp.yaw();
    A.fov = 62;
    sfx.whoosh();
    if (!first && state.scenarioKey !== 'pilot') toast(coarse.matches ? 'Drone FPV. Look around with your phone and pinch to zoom.' : 'Drone FPV. Drag to look around.', 3200);
  }
  $('#place-label').textContent = vp.name;
  document.body.classList.toggle('riding', !!vp.fpv);
  sfx.haptic();
  applyBackground();
  layoutAR();
  renderViewpoints();
};

// ---------------------------------------------------------------- photo
const capture = async () => {
  renderer.render(scene, camera); // same task as the copy, so the drawing buffer is still valid
  const w = canvas.width, h = canvas.height;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const x = out.getContext('2d');
  const showVideo = state.live && !document.body.classList.contains('ar-sky') && video.videoWidth;
  if (showVideo) {
    const s = Math.max(w / video.videoWidth, h / video.videoHeight);
    const dw = video.videoWidth * s, dh = video.videoHeight * s;
    x.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
  } else {
    x.fillStyle = `#${(state.style === 'holo' ? SKY_NIGHT : SKY_DAY).getHexString()}`;
    x.fillRect(0, 0, w, h);
  }
  x.drawImage(canvas, 0, 0, w, h);
  x.font = `600 ${Math.round(w * 0.028)}px -apple-system, sans-serif`;
  x.fillStyle = 'rgba(255,255,255,0.85)';
  x.shadowColor = 'rgba(0,0,0,0.6)'; x.shadowBlur = 6;
  x.fillText('Marina Bay AR', w * 0.04, h - w * 0.04);
  if (!reduced.matches) $('#flash').animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 350 });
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
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  toast('Photo saved.');
};

// ---------------------------------------------------------------- scenarios
const ctx = {
  get root() { return scenarioRoot; },
  get field() { return city.field; },
  get anchors() { return landmarks.anchors; },
  get data() { return data; },
  get bounds() { return city.bounds; },
  hud, labels, sfx,
  toast(...args) {
    // A scenario bookmark can prepare the game before the camera is running.
    if (!state.live) { launchTip = args; return; }
    return toast(...args);
  },
  // jump onto the scenario's current drone ("Drone FPV")
  ride: () => { if (state.live && viewpoints.find((v) => v.fpv)?.drone()) selectViewpoint('fpv'); },
  leaveRide: () => { if (riding()) selectViewpoint('table'); },
  fpv: () => riding(),
  // heading of the phone in city space: lets tabletop flying use "stick up = away from me"
  viewYaw: () => camAR.yaw(camera) - stage.rotation.y,
  sticks: { left: { x: 0, y: 0 }, right: { x: 0, y: 0 } },
  keys: new Set(),
  place: (text) => { $('#place-label').textContent = text; },
  bigText: (text, small = false) => {
    const el = $('#bigtext');
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('small', small);
  },
  viewLabel: (text) => {
    $('#view-label').textContent = text;
    $('#btn-view').setAttribute('aria-label', 'Change view. Current view is ' + text);
  },
  reticle: (on) => { document.body.classList.toggle('cockpit', on); },
  fovKick: (deg) => { state.ar.fovKick = deg; },
  shake: (amount) => { state.shake = Math.max(state.shake, amount); },
  droneScale: () => droneView.scale,
};

const riding = () => state.live && state.ar.mode === 'stand' && !!state.ar.viewpoint?.fpv;

const setScenario = (key) => {
  if (state.live) dismissToast();
  if (state.scenario) {
    state.scenario.stop();
    state.scenario = null;
  }
  const same = state.scenarioKey === key;
  state.scenarioKey = null;
  if (same || !key || !Object.hasOwn(SCENARIOS, key)) {
    hud.close();
    state.scenario = new SCENARIOS.ambient(ctx); // a few drones always keep the city alive
  } else {
    state.scenario = new SCENARIOS[key](ctx);
    state.scenarioKey = key;
  }
  for (const b of document.querySelectorAll('[data-scenario]')) {
    b.setAttribute('aria-pressed', String(state.scenarioKey === b.dataset.scenario));
  }
  if (state.live) {
    if (state.ar.viewpoint?.fpv && !state.scenario.fpvTarget?.()) selectViewpoint('table');
    else {
      $('#place-label').textContent = state.ar.viewpoint?.name || 'Tabletop';
      renderViewpoints();
    }
  }
  const flying = state.scenarioKey === 'pilot';
  document.body.classList.toggle('pilot', flying);
  $('#sticks').hidden = $('#btn-view').hidden = !(flying && state.live);
  ctx.bigText('');
  state.ar.fovKick = 0;
  state.scenario.onStart?.();
};

// ---------------------------------------------------------------- gestures
// Tabletop: drag sideways spins, drag up/down pushes away or pulls closer, pinch resizes.
// Drone FPV: drag turns the world (so you can look around from the sofa), pinch zooms like binoculars.
const setupARGestures = () => {
  const pts = new Map();
  let startDist = 0, startScale = 1, startFov = 62, lastX = 0, lastY = 0, moved = 0, downX = 0, downY = 0;
  const SLOP = 14; // px a finger must travel before it counts as a drag, so stray touches do nothing
  canvas.addEventListener('pointerdown', (e) => {
    if (!state.live) return;
    canvas.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      startDist = Math.hypot(a.x - b.x, a.y - b.y);
      startScale = state.ar.scale;
      startFov = state.ar.fov;
    }
    lastX = e.clientX; lastY = e.clientY; moved = 0;
    downX = e.clientX; downY = e.clientY;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!state.live || !pts.has(e.pointerId)) return;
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
      // distance from where the finger landed, so a thumb resting on the glass never adds up to a drag
      moved = Math.max(moved, Math.hypot(e.clientX - downX, e.clientY - downY));
      if (moved < SLOP) {
        // not a drag yet
      } else if (!camAR.hasGyro) {
        camAR.dragYaw += dx * 0.005;
        camAR.dragPitch = THREE.MathUtils.clamp(camAR.dragPitch + dy * 0.005, -1.4, 1.4);
      } else if (riding() && state.scenarioKey === 'pilot') {
        // flying from the drone: the view is locked to its nose, the left stick turns it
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
    pts.delete(e.pointerId);
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('lostpointercapture', up);
};

// ---------------------------------------------------------------- thumb sticks (Fly)
// Two fixed gimbals laid out like a real transmitter (mode 2): left is throttle and yaw,
// right is pitch and roll. Both spring back to centre.
const setupSticks = () => {
  const reset = [];
  for (const side of ['left', 'right']) {
    const el = $(`#stick-${side}`);
    let id = null;
    const set = (x, y) => {
      ctx.sticks[side].x = x;
      ctx.sticks[side].y = y;
      el.style.setProperty('--x', x.toFixed(3));
      el.style.setProperty('--y', (-y).toFixed(3));
    };
    const move = (e) => {
      const r = el.getBoundingClientRect();
      const reach = r.width * 0.36; // how far the stick travels
      let x = (e.clientX - (r.left + r.width / 2)) / reach, y = (e.clientY - (r.top + r.height / 2)) / reach;
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      set(x, -y);
    };
    el.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId;
      try { el.setPointerCapture(id); } catch { /* pointer already gone */ }
      el.classList.add('held');
      move(e);
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const release = () => {
      id = null;
      set(0, 0);
      el.classList.remove('held');
    };
    reset.push(release);
    const end = (e) => { if (e.pointerId === id) release(); };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }
  if (!coarse.matches) {
    $('#stick-left').setAttribute('aria-label', 'Left stick. Use R and F to climb and descend, Q and E to turn.');
    $('#stick-right').setAttribute('aria-label', 'Right stick. Use W A S D or arrow keys to move.');
  }
  window.addEventListener('keydown', e => {
    if (state.scenarioKey !== 'pilot' || settings.open || prompt.open || !camAR.stream || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space' && e.target.closest('button,a,input')) return;
    ctx.keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => ctx.keys.delete(e.code));
  const releaseAll = () => { ctx.keys.clear(); for (const release of reset) release(); };
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', releaseAll);
  return releaseAll;
};

// ---------------------------------------------------------------- frame loop
const clock = new THREE.Clock();
let fpsAcc = 0, fpsN = 0, slowTicks = 0;
let needsBackdrop = true;

const frame = () => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.elapsedTime;

  if (state.live) {
    if (!camAR.stream || document.hidden || settings.open || prompt.open) return;
    camAR.apply(camera, dt);
    const A = state.ar;
    if (A.mode === 'table') {
      A.reveal = Math.min(1, A.reveal + dt / 1.6);
      A.bob = reduced.matches ? 0 : Math.sin(t * 1.15) * 0.007;
      beam.material.uniforms.uTime.value = t;
      layoutAR();
    } else if (A.mode === 'stand' && A.viewpoint?.fpv) {
      if (A.viewpoint.drone()) layoutAR();
      else selectViewpoint('table');
    }
    glowDisc.material.opacity = 0.6 + Math.sin(t * 1.7) * 0.12;
    if (camAR.hasGyro && !$('#motion-fix').hidden) $('#motion-fix').hidden = true; // readings are arriving after all
  } else {
    if (!needsBackdrop) return;
    needsBackdrop = false;
    layoutBackdrop();
  }

  landmarks.update(t, dt);
  if (state.live) state.scenario?.tick(dt, t);
  // rotor hum while flying or riding a drone
  const humDrone = state.live && (state.scenarioKey === 'pilot' || riding()) ? state.scenario?.fpvTarget?.() : null;
  sfx.hum(humDrone ? (riding() ? 1 : 0.6) : 0, humDrone ? Math.min(1, (humDrone.throttle ?? humDrone.vel.length() / 34)) : 0);
  // hologram animation; point sprites and fog follow the current view
  const px = (renderer.domElement.height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * stage.scale.x;
  city.update(t, px, scene.fog);
  if (!reduced.matches && state.shake > 0.002) {
    // a knock: rattle the view for a moment
    camera.rotateZ((Math.random() - 0.5) * state.shake * 0.08);
    camera.rotateX((Math.random() - 0.5) * state.shake * 0.05);
    state.shake *= Math.exp(-dt * 7);
  }

  renderer.render(scene, camera);
  if (!state.live) return;
  updateLabels();
  updatePointers();

  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) {
    const fps = fpsN / fpsAcc;
    if (!$('#stats').hidden) $('#stats').textContent = `${Math.round(fps)} fps · ${renderer.info.render.calls} draws · ${Math.round(renderer.info.render.triangles / 1000)}k tris`;
    // drop resolution a notch if the phone can't hold a smooth frame rate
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
  needsBackdrop = true;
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
    scenarioRoot.visible = false;
    stage.add(scenarioRoot);

    resize();
    // daylight unless the user chose the night hologram before
    let saved = 'day';
    try { saved = localStorage.getItem('bay-look') || 'day'; } catch { /* storage unavailable */ }
    setStyle(saved === 'holo' ? 'holo' : 'day');
    applyBackground();
    buildViewpoints();
    renderer.setAnimationLoop(frame);
    loader.set('Ready', 1);
    const q = new URLSearchParams(location.search);
    setScenario(q.get('scenario'));
    if (q.get('style')) setStyle(q.get('style') === 'day' ? 'day' : 'holo');
    loader.ready();
  } catch (err) {
    console.error(err);
    loader.set(`Failed to load: ${err.message}`);
  }
};

window.addEventListener('resize', resize);
document.querySelectorAll('[data-scenario]').forEach(b => b.addEventListener('click', () => {
  sfx.tap(); sfx.haptic(); releaseSticks(); setScenario(b.dataset.scenario);
}));
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
  sfx.tap(); selectViewpoint(b.dataset.view);
}));
$('#btn-recenter').addEventListener('click', () => { sfx.haptic(); recenter(); });
$('#btn-time').addEventListener('click', () => { sfx.tap(); setStyle(state.style === 'holo' ? 'day' : 'holo', true); });
$('#btn-capture').addEventListener('click', capture);
$('#motion-fix').addEventListener('click', enableMotion);
async function launch() {
  const start = $('#btn-start-ar'), resume = $('#resume');
  if (!viewpoints.length || start.disabled) return;
  start.disabled = resume.disabled = true;
  try {
    sfx.unlock();
    if (await startAR()) loader.done();
  } finally {
    start.disabled = resume.disabled = false;
  }
}
$('#btn-start-ar').addEventListener('click', launch);
$('#resume').addEventListener('click', launch);
document.addEventListener('pointerdown', () => sfx.unlock(), { once: true });

// Native dialogs contain keyboard focus and return it to the opener on dismissal.
const tracking = () => { $('#motion-status').textContent = camAR.status(); };
let trackingTimer;
$('#btn-settings').addEventListener('click', () => {
  releaseSticks();
  sfx.hum(0);
  tracking();
  settings.showModal();
  trackingTimer = setInterval(tracking, 700);
});
settings.addEventListener('close', () => clearInterval(trackingTimer));
$('#close-settings').addEventListener('click', () => settings.close());
$('#close-prompt').addEventListener('click', () => prompt.close());
prompt.addEventListener('close', () => {
  if (!state.live) $('#btn-start-ar').focus();
  else if (!camAR.stream) $('#resume').focus();
});
$('#opt-sound').checked = !sfx.muted;
$('#opt-sound').addEventListener('change', e => sfx.setMuted(!e.target.checked));
$('#opt-night').addEventListener('change', e => setStyle(e.target.checked ? 'holo' : 'day', true));
$('#opt-shadows').addEventListener('change', (e) => {
  state.shadows = e.target.checked;
  sun.castShadow = state.shadows && state.style === 'day';
});
$('#opt-stats').addEventListener('change', e => { $('#stats').hidden = !e.target.checked; });
$('#opt-recenter').addEventListener('click', () => { recenter(); sfx.haptic(); settings.close(); });

setupARGestures();
const releaseSticks = setupSticks();
$('#btn-view').addEventListener('click', () => { sfx.tap(); sfx.haptic(); state.scenario?.cycleView?.(); });
boot();

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
}

// exposed for debugging from the console
window.bay = { state, scene, camera, stage, camAR, setScenario, setStyle, startAR, selectViewpoint, capture, get city() { return city; }, get landmarks() { return landmarks; } };
