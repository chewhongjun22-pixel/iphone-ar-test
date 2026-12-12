// Run from Skyport with node --test tests/missions.mjs.
// Exercise the shipping browser physics against the same map as the renderer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Flight, distance } from '../public/js/flight.js';

const asset = file => new URL('../public/' + file, import.meta.url);
const load = name => JSON.parse(readFileSync(asset('data/' + name + '.json'), 'utf8'));
const routes = load('missions');

async function collisionField() {
  const urls = new Map([
    ['three', asset('vendor/three.module.js').href],
    ['three/addons/utils/BufferGeometryUtils.js', asset('vendor/BufferGeometryUtils.js').href],
  ]);
  const hooks = registerHooks({
    resolve(name, context, next) {
      return urls.has(name) ? { shortCircuit: true, url: urls.get(name) } : next(name, context);
    }
  });
  // The buildings and handcrafted landmarks both stamp collision volumes.
  // Their material builders also draw canvases, which we don't need for physics.
  const ctx = new Proxy({}, { get: (obj, prop) => obj[prop] ?? (() => ctx) });
  const previous = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  try {
    const { buildCity } = await import('../public/js/city.js');
    const { buildLandmarks } = await import('../public/js/landmarks.js');
    const map = load('marina');
    const { field } = buildCity(map);
    buildLandmarks(map, field);
    return field;
  } finally {
    hooks.deregister();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}
const field = await collisionField();
const create = (mission = 'tag') => new Flight(mission, routes, field);
const idle = { forward: 0, strafe: 0, lift: 0, yaw: 0 };
function hold(game, seconds, input = {}, hz = 60) {
  const stick = { ...idle, ...input };
  for (let i = 0; i < Math.round(seconds * hz); ++i) game.step(1 / hz, stick);
}

// Follow a target with the ordinary virtual sticks, including rotational
// transforms. Never write the position, velocity, score or waypoint index.
function steer(game, target = game.goal) {
  const dx = target.x - game.p.x, dz = target.z - game.p.z;
  const c = Math.cos(game.yaw), s = Math.sin(game.yaw);
  const clamp = x => Math.max(-1, Math.min(1, x));
  game.step(1 / 60, {
    lift: clamp((target.y - game.p.y) / 20),
    strafe: clamp((dx * c - dz * s) / 40),
    forward: clamp((-dx * s - dz * c) / 40),
    yaw: 0,
  });
}

test('sticks have a dead zone, bounded diagonal speed, braking and consistent flight across refresh rates', () => {
  const f = create();
  const start = { ...f.p };
  hold(f, 1, { forward: .04, strafe: -.02, yaw: -.04, lift: .03 });
  assert.deepEqual(f.p, start);
  assert.equal(f.yaw, 0);
  hold(f, 1, { forward: 1, strafe: 1 });
  assert.ok(f.speed > 67 && f.speed <= 68 && f.p.x > start.x && f.p.z < start.z);
  hold(f, 1);
  assert.ok(f.speed < .1);
  hold(f, 1, { yaw: 1 });
  assert.ok(f.yaw < 0);
  for (const hz of [30, 60, 120]) {
    const run = create();
    hold(run, 3, { forward: 1 }, hz);
    hold(run, 2, {}, hz);
    assert.ok(Math.abs(run.p.z + 123) < 1, 'unexpected position at ' + hz + ' Hz');
  }
});

test('Sands tower blocks low flight, climbing clears it, and map edges cannot be crossed', () => {
  const f = create();
  hold(f, .5, { forward: 1 });
  hold(f, 1);
  hold(f, 9, { strafe: 1 });
  assert.ok(f.p.x > 60 && f.p.x < 140);
  assert.ok(f.blockedUntil > f.elapsed);
  assert.match(f.guidance().hint, /blocked/i);
  hold(f, 5, { lift: 1 });
  hold(f, 3, { strafe: 1 });
  assert.ok(f.p.x > 200);
  hold(f, 10, { lift: 1 });
  assert.equal(f.p.y, 380);
  hold(f, 45, { forward: 1, strafe: 1 });
  assert.ok(f.p.x > 1519 && f.p.x <= 1520 && f.p.z < -1349 && f.p.z >= -1350);
  hold(f, 20, { lift: -1 });
  assert.ok(f.p.y >= 10 && f.p.y < 320);
});

for (const [mission, count] of [['explore', 5], ['delivery', 4]]) {
  test(mission + ' can finish its complete route on the actual city map', t => {
    const f = create(mission);
    let score = 0;
    assert.equal(f.route.length, count);
    for (const [index, point] of routes[mission].entries()) {
      assert.equal(f.goal.name, point.name);
      const start = f.elapsed;
      while (f.stage === index && f.elapsed - start < 50) {
        steer(f);
        const progress = f.guidance().progress;
        assert.ok(progress >= 0 && progress <= 1);
        if (f.stage === index) assert.equal(f.score, score);
      }
      assert.equal(f.stage, index + 1, 'unreachable waypoint ' + point.name + ' from ' + JSON.stringify(f.p));
      assert.ok(f.elapsed - start >= point.hold - 1 / 60);
      assert.ok(distance(f.p, point) <= point.radius && f.speed <= f.limit);
      assert.equal(f.cargo, mission === 'delivery' && index % 2 === 0);
      score += point.points;
      assert.equal(f.score, score);
    }
    assert.ok(f.complete && !f.goal && !f.cargo);
    const end = { ...f.p };
    hold(f, 2, { forward: 1, lift: 1 });
    assert.equal(f.score, 500);
    assert.deepEqual(f.p, end);
    t.diagnostic(count + ' stops in ' + f.elapsed.toFixed(1) + ' simulation seconds');
  });
}

test('solo museum scan accepts a 53 m approach 43 m above the beacon, only after hovering', () => {
  for(const hz of [10,30,60,120]){
    const f=new Flight('explore',routes,field,{scanZone:true});
    Object.assign(f.p,{x:-59,y:157,z:-276.2});
    assert.equal(Math.round(distance(f.p,f.goal)),68);
    assert.equal(Math.round(f.range),53);
    assert.equal(f.scanLift,0);
    assert.match(f.guidance().hint,/Scanning/);
    hold(f,1-1/hz,{},hz);
    assert.equal(f.score,0);
    assert.ok(f.guidance().progress>=.89);
    hold(f,1/hz,{},hz);
    assert.equal(f.score,100);
    assert.equal(f.stage,1);
    assert.equal(f.goal.name,'Merlion Park');
  }
  const event=create('explore');
  Object.assign(event.p,{x:-59,y:157,z:-276.2});
  hold(event,1.2);
  assert.equal(event.score,0,'shared event scoring retains the spherical radius');
});

test('solo scan calls out the exact remaining height or ground distance, and never scores a fly-through', () => {
  const f=new Flight('explore',routes,field,{scanZone:true});
  const g=f.goal;
  Object.assign(f.p,{x:g.x-64.01,y:g.y,z:g.z});
  assert.equal(f.guidance().hint,'Move 1 m closer');
  hold(f,1.1);
  assert.equal(f.dwell,0);
  Object.assign(f.p,{x:g.x-64,y:g.y+64,z:g.z});
  hold(f,.5);
  assert.ok(f.dwell>.4,'the rim and top of the cylinder are inclusive');
  f.p.y+=1.5;
  assert.equal(f.guidance().hint,'Descend 2 m to scan');
  hold(f,1.1);
  assert.equal(f.dwell,0);
  f.p.y=g.y-68;
  assert.equal(f.guidance().hint,'Climb 4 m to scan');
  hold(f,1.1);
  assert.equal(f.score,0);
  const flyby=new Flight('explore',routes,field,{scanZone:true});
  hold(flyby,5.6,{forward:1});
  assert.match(flyby.guidance().hint,/Release/);
  hold(flyby,2,{forward:1});
  assert.equal(flyby.score,0);
  const delivery=new Flight('delivery',routes,field,{scanZone:true});
  assert.equal(delivery.scanning,false);
  assert.equal(delivery.range,distance(delivery.p,delivery.goal));
});

test('a high-speed pass cannot scan and a C3 diversion cancels a partial hold', () => {
  const f = create('explore'), original = f.goal;
  hold(f, 5.6, { forward: 1 });
  assert.ok(distance(f.p, original) <= original.radius && f.speed > f.limit);
  assert.equal(f.dwell, 0);
  hold(f, .7);
  assert.ok(f.dwell > .3 && f.dwell < original.hold);
  f.order = { text: 'Bay gathering', x: f.p.x + 100, y: f.p.y, z: f.p.z };
  f.face();
  hold(f, 3);
  assert.equal(f.guidance().title, 'Bay gathering');
  assert.ok(Math.abs(f.yaw - f.bearing(f.order)) < .02);
  assert.equal(f.score, 0);
  assert.equal(f.dwell, 0);
  f.order = null;
  assert.equal(f.goal, original);
  hold(f, .65);
  assert.equal(f.stage, 0);
  hold(f, .4);
  assert.equal(f.score, 100);
  assert.equal(f.stage, 1);
});

test('the practice bot needs separation to score again and never awards live points', () => {
  const f = create();
  assert.ok(f.bot);
  for (let i = 0; i < 900; i++) steer(f);
  assert.equal(f.score, 100, 'continuous proximity must not farm tags');
  assert.equal(f.separated, false);
  assert.equal(f.points, 0);
  hold(f, 4);
  assert.ok(f.separated);
  for (let i = 0; i < 600; i++) steer(f);
  assert.equal(f.score, 200);
  const peer = (name, mission, x) => ({ name, mission, x: f.p.x + x, y: f.p.y, z: f.p.z });
  const near = peer('Comet', 'tag', 8), far = peer('Nova', 'tag', 20);
  f.peers = [peer('Kite', 'delivery', 1), far, near];
  f.me = { score: 0, it: true };
  hold(f, 5);
  assert.equal(f.bot, null);
  assert.equal(f.score, 0, 'only the server can award a multiplayer tag');
  assert.equal(f.goal, near);
  assert.match(f.guidance().title, /Tag Comet/);
  f.me = { score: 100, it: false };
  far.it = true;
  hold(f, .1);
  assert.equal(f.goal, far);
  assert.equal(f.score, 100);
  assert.match(f.guidance().title, /Evade Nova/);
  f.peers = f.peers.slice(0, 1);
  hold(f, .1);
  assert.ok(f.bot);
  assert.equal(f.score, 200);
  assert.equal(f.points, 100);
});
