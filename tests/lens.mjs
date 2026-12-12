// node --test tests/lens.mjs
// A simulated phone exercises the browser lifecycle without opening a camera.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TableLens } from '../public/js/lens.js';

const zero = { yaw: 0, pitch: 0, roll: 0 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b);
const emit = (target, name, fields) => target.dispatchEvent(Object.assign(new Event(name), fields));

function stream() {
  const track = Object.assign(new EventTarget(), {
    stops: 0, readyState: 'live',
    stop() { this.stops++; this.readyState = 'ended'; }
  });
  return { track, getTracks: () => [track], getVideoTracks: () => [track] };
}

function phone(t) {
  const camera = stream(), calls = [];
  const screen = { orientation: Object.assign(new EventTarget(), { angle: 0 }) };
  const win = Object.assign(new EventTarget(), { isSecureContext: true, screen });
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const mediaDevices = { getUserMedia: async opts => { calls.push(opts); return camera; } };
  const video = { srcObject: null, play: async () => {}, pause() {} };
  const events = [];
  const lens = new TableLens(video, () => events.push('ended'));
  const mock = { window: win, document: doc, navigator: { mediaDevices } };
  for (const [key, value] of Object.entries(mock)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const orient = (alpha, beta = 90, gamma = 0) =>
    emit(win, 'deviceorientation', { alpha, beta, gamma });
  return { lens, win, doc, camera, mediaDevices, video, calls, events, orient };
}

test('camera is opt-in, muted and inline, with explicit idempotent shutdown', async t => {
  const { lens, video, camera, orient, calls, events } = phone(t);
  assert.equal(calls.length, 0);
  assert.equal(lens.active, false);
  assert.deepEqual(lens.sample(1), zero);
  assert.deepEqual(await Promise.all([lens.start(), lens.start()]), [true, true]);
  assert.equal(lens.active, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].audio, false);
  assert.equal(calls[0].video.facingMode.ideal, 'environment');
  assert.equal(video.srcObject, camera);
  assert.ok(video.muted && video.autoplay && video.playsInline);
  assert.equal(lens.tracking, false);
  orient(120);
  assert.equal(lens.tracking, true);
  lens.stop();
  lens.stop();
  emit(camera.track, 'ended');
  orient(30);
  assert.equal(camera.track.stops, 1);
  assert.equal(video.srcObject, null);
  assert.equal(lens.active, false);
  assert.equal(lens.tracking, false);
  assert.deepEqual(lens.sample(1), zero);
  assert.deepEqual(events, []);
});

test('orientation wraps smoothly, turns right, tilts up and recenters', async t => {
  const { lens, orient, win } = phone(t);
  await lens.start();
  orient(null, 90, 0);
  assert.equal(lens.tracking, false);
  orient(5);
  near(lens.sample(1).yaw, 0);
  orient(355);
  const first = lens.sample(1 / 60).yaw;
  assert.ok(first < 0 && first > -Math.PI / 18);
  near(lens.sample(1).yaw, -Math.PI / 18);
  orient(355, 110);
  near(lens.sample(1).pitch, Math.PI / 9);
  lens.recenter();
  for (const value of Object.values(lens.sample(.1))) near(value, 0);
  // The long edge of the phone is now the horizontal screen axis.
  win.screen.orientation.angle = 90;
  emit(win.screen.orientation, 'change');
  assert.equal(lens.tracking, false);
  orient(0, 90, 0);
  near(lens.sample(1).roll, 0);
  orient(0, 105, 0);
  near(lens.sample(1).yaw, Math.PI / 12);
  near(lens.sample(1).pitch, 0);
  lens.stop();
});

test('iOS motion consent is requested in the gesture and denial leaves a steady view', async t => {
  const { lens, orient, win } = phone(t);
  let requested = false;
  win.DeviceOrientationEvent = { requestPermission() { requested = true; return 'denied'; } };
  const ready = lens.start();
  assert.ok(requested);
  assert.ok(await ready);
  orient(0);
  orient(45);
  assert.equal(lens.tracking, false);
  assert.deepEqual(lens.sample(.5), zero);
  lens.stop();
});

test('cancel resolves before consent and a late stream cannot replace a newer camera', async t => {
  const { lens, camera, mediaDevices, video, events } = phone(t);
  const old = Promise.withResolvers();
  mediaDevices.getUserMedia = () => old.promise;
  const opening = lens.start();
  lens.stop();
  assert.equal(await opening, false);
  const current = stream();
  mediaDevices.getUserMedia = async () => current;
  assert.ok(await lens.start());
  old.resolve(camera);
  await old.promise;
  assert.equal(camera.track.stops, 1);
  assert.equal(video.srcObject, current);
  assert.equal(lens.active, true);
  assert.deepEqual(events, []);
  lens.stop();
});

test('a track interruption or hidden page releases the stream and signals once', async t => {
  const { lens, doc, win, camera, video, mediaDevices, events } = phone(t);
  await lens.start();
  emit(camera.track, 'ended');
  emit(camera.track, 'ended');
  assert.equal(lens.active, false);
  assert.equal(video.srcObject, null);
  assert.deepEqual(events, ['ended']);
  const fresh = stream();
  mediaDevices.getUserMedia = async () => fresh;
  await lens.start();
  doc.hidden = true;
  emit(doc, 'visibilitychange');
  emit(win, 'pagehide');
  assert.equal(fresh.track.stops, 1);
  assert.equal(lens.active, false);
  assert.deepEqual(events, ['ended', 'ended']);
});

test('insecure contexts, missing APIs, refused camera and playback failure are recoverable', async t => {
  const { lens, win, mediaDevices, video, camera, calls, events } = phone(t);
  win.isSecureContext = false;
  await assert.rejects(lens.start(), /HTTPS/);
  assert.equal(calls.length, 0);
  win.isSecureContext = true;
  mediaDevices.getUserMedia = null;
  await assert.rejects(lens.start(), /Safari/);
  mediaDevices.getUserMedia = async () => { throw new DOMException('refused', 'NotAllowedError'); };
  await assert.rejects(lens.start(), /Allow camera/);
  mediaDevices.getUserMedia = async () => camera;
  video.play = async () => { throw new Error('playback error'); };
  await assert.rejects(lens.start(), /try again/i);
  assert.equal(camera.track.stops, 1);
  assert.equal(video.srcObject, null);
  assert.equal(lens.active, false);
  assert.deepEqual(events, []);
});
