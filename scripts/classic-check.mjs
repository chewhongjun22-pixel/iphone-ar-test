// Local browser exercise. Install playwright-core and start the packaged Worker first.
// The first camera request is denied. Subsequent requests use simulated media only.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8842');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(base.hostname));
const engine = process.argv[3] || 'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--mute-audio','--enable-unsafe-swiftshader','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']
});
try {
  const context = await browser.newContext({...devices['iPhone 13'], viewport: {width:390,height:844},
    deviceScaleFactor: 1, serviceWorkers: 'block'});
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(45000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0,180)); });
  page.on('request', req => {
    if (new URL(req.url()).origin !== base.origin) errors.push('Non-local asset ' + req.url());
  });
  await page.addInitScript(engine => {
    window.cameraCalls = 0;
    // Exercise the motion-denied path, even on browsers lacking orientation sensors.
    Object.defineProperty(window, 'DeviceOrientationEvent', {value: {requestPermission: async () => 'denied'}});
    const devices = navigator.mediaDevices;
    const camera = devices?.getUserMedia?.bind(devices);
    // Playwright WebKit on Windows has no MediaStream implementation.
    if (engine === 'webkit') {
      Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {writable: true, value: null});
      HTMLMediaElement.prototype.play = async () => {};
    }
    Object.defineProperty(navigator, 'mediaDevices', {value: {
      async getUserMedia(options) {
        if (++window.cameraCalls === 1) throw new DOMException('Denied', 'NotAllowedError');
        return engine === 'webkit' ? {getTracks: () => []} : camera(options);
      }
    }});
  }, engine);
  const tap = selector => page.locator(selector).tap();
  const check = async (width,height) => {
    await page.setViewportSize({width,height});
    const blocked = await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const issues = [];
      for (const el of document.querySelectorAll('button,.gimbal,.stick-hint')) {
        if (!el.getClientRects().length || getComputedStyle(el).visibility !== 'visible') continue;
        const r = el.getBoundingClientRect(), name = el.id || el.textContent.trim();
        if (r.x < 0 || r.y < 0 || r.right > innerWidth + .5 || r.bottom > innerHeight + .5) issues.push(name + ' clipped');
        if (el.matches('.stick-hint')) {
          if (parseFloat(getComputedStyle(el).fontSize) < 12) issues.push(name + ' too small');
        } else if (r.height < 44 || r.width < 44 || !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) {
          issues.push(name + ' unreachable');
        }
      }
      return issues;
    });
    assert.deepEqual(blocked, [], 'Classic AR layout at ' + width + 'x' + height);
  };

  await page.goto(new URL('/ar/classic.html?scenario=pilot',base).href);
  await page.waitForSelector('#btn-start-ar');
  await check(390,844);
  assert.equal(await page.evaluate(() => window.cameraCalls), 0);
  await tap('#btn-start-ar');
  await page.waitForSelector('#prompt[open]');
  assert.equal(await page.locator('#prompt-title').innerText(), 'Camera blocked');
  assert.equal(await page.evaluate(() => window.bay.state.scenario.countdown), 3.4);
  await tap('#prompt-action');
  await page.waitForSelector('#sticks');
  assert.ok(await page.locator('#loader').isHidden());
  // A pointer held beyond the edge must still release and centre its stick.
  const stick = page.locator('#stick-right');
  const r = await stick.boundingBox();
  await page.mouse.move(r.x + r.width / 2,r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width / 2,r.y - 20);
  assert.equal(await stick.evaluate(el => Number(el.style.getPropertyValue('--y'))), -1);
  await page.mouse.up();
  assert.equal(await stick.evaluate(el => Number(el.style.getPropertyValue('--y'))), 0);
  await tap('#btn-settings');
  await page.waitForSelector('#settings[open]');
  const raceState = () => page.evaluate(() => {
    const {clock,countdown} = window.bay.state.scenario;
    return {clock,countdown};
  });
  const paused = await raceState();
  for (const name of ['night','stats','shadows','sound']) await tap('#opt-' + name);
  assert.deepEqual(await raceState(), paused);
  assert.deepEqual(await page.evaluate(() => [window.bay.state.style, window.bay.state.shadows]), ['holo',false]);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#settings[open]', {state:'hidden'});
  await tap('#hud-toggle');
  await page.waitForSelector('#hud-body progress');
  await tap('#hud-toggle');
  for (const view of ['Cockpit','Tabletop','Chase']) {
    await tap('#btn-view');
    assert.equal(await page.locator('#view-label').innerText(), view);
  }
  const sizes = [[844,390],[568,320],[320,568],[390,844],[1024,768],[390,844]];
  for (const size of sizes) await check(...size);
  await tap('#btn-time');
  await tap('[data-scenario=delivery]');
  await tap('#hud-toggle');
  await tap('#hud-actions button:first-child');
  assert.equal(await page.evaluate(() => window.bay.state.scenario.speed), 3);
  await tap('#hud-toggle');
  await tap('[data-view=table]');
  await tap('#btn-recenter');
  assert.ok(await page.evaluate(() => window.bay.camAR.pitchDown(window.bay.camera) > .4));
  await tap('[data-scenario=intercept]');
  for (const size of sizes) await check(...size);
  await tap('#motion-fix');
  await page.waitForSelector('#prompt[open]');
  await tap('#prompt-action');
  await tap('[data-scenario=intercept]');
  assert.equal(await page.evaluate(() => window.bay.state.scenarioKey), null);
  assert.deepEqual(errors, []);
  console.log('Classic AR passed camera retry, settings pause, view switching and phone layouts in ' + engine);
} finally {
  await browser.close();
}
