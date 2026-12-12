import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Vector3 } from '../public/vendor/three.module.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const hooks = registerHooks({
  resolve(name, context, next) {
    return name === 'three'
      ? { shortCircuit: true, url: new URL('../public/vendor/three.module.js', import.meta.url).href }
      : next(name, context);
  },
});
const { waterfrontRoutes } = await import('../public/js/waterfront.js');
hooks.deregister();
const routes = waterfrontRoutes();

test('six river launches share control points, speeds and starting phases with iOS', () => {
  const web = read('../public/js/waterfront.js');
  const ios = read('../ios/Skyport/Harbour.swift');
  const points = [...web.matchAll(/points:\s*(\[[\d\s,.\[\]-]*\])\s*}/g)];
  const loops = [...ios.matchAll(/HarbourLoop\(([\d.]+),\s*(\[[^\]]+\]),\s*(\[[\d\s,.\[\]-]*\])\s*\)/g)];
  assert.equal(routes.length, 3);
  assert.equal(routes.flatMap(r => r.boats).length, 6);
  assert.equal(points.length, routes.length);
  assert.equal(loops.length, routes.length);
  routes.forEach(({name, speed, boats}, i) => {
    const [, velocity, phases, controls] = loops[i];
    assert.equal(Number(velocity), speed, name);
    assert.deepEqual(JSON.parse(phases), boats, name);
    assert.deepEqual(JSON.parse(controls), JSON.parse(points[i][1]), name);
  });
});

// OSM stores north, whereas the simulator's positive Z points south.
function clearanceSquared(polygon, {x, z}) {
  let inside = false, nearest = Infinity;
  for (let i = 0; i < polygon.length; i += 2) {
    const j = (i + 2) % polygon.length;
    const ax = polygon[i], az = -polygon[i+1], bx = polygon[j], bz = -polygon[j+1];
    const dx = bx - ax, dz = bz - az;
    if ((az > z) !== (bz > z) && x < ax + (z-az)*dx/dz) inside = !inside;
    const t = Math.min(1, Math.max(0, ((x-ax)*dx + (z-az)*dz)/(dx*dx + dz*dz || 1)));
    nearest = Math.min(nearest, (x-ax-dx*t)**2 + (z-az-dz*t)**2);
  }
  return inside ? nearest : 0;
}

const { water } = JSON.parse(read('../public/data/marina.json'));
for (const { name, length, at } of routes) {
  test(name + ' keeps a water corridor for the hull and wake', () => {
    const point = at(0, new Vector3());
    const basin = water.find(p => clearanceSquared(p, point) > 0);
    assert.ok(basin, 'Launch starts on land');
    assert.ok(point.distanceTo(at(length, new Vector3())) < 1e-6, 'Loop does not close');
    // Widest half-wake is 12.7 m × 1.26 scale. Check the entire radius,
    // allowing an extra metre between samples and the nearest shoreline.
    for (let d = 0; d < length; d += 0.5) {
      at(d, point);
      assert.ok(clearanceSquared(basin, point) >= 17**2, name + ' too close to shore at ' + d + ' m');
    }
  });
}
