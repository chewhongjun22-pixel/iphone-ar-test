// Optional local browser regression. Start the static app first (npm run web).
// Install playwright-core and a matching browser in the test environment.
// node scripts/mobile-check.mjs chromium http://localhost:8123/
// node scripts/mobile-check.mjs webkit http://localhost:8123/
import { chromium, webkit, devices } from 'playwright-core';
import assert from 'node:assert/strict';

const [engine = 'chromium', address = 'http://localhost:8123/'] = process.argv.slice(2);
const url = new URL(address);
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a local test server.');
assert.ok(['chromium', 'webkit'].includes(engine));
url.searchParams.set('quality', 'low');
const layouts = [
  [320,568], [360,640], [375,667], [390,844], [393,852], [412,915], [430,932],
  [568,320], [640,360], [667,375], [740,360], [812,375], [844,390], [932,430],
  [768,1024], [1024,768], [1366,768], [1440,900], [390,664,true], [844,390,true],
];

async function audit(withInsets) {
  const inset = innerWidth > innerHeight
    ? { top:8, bottom:21, left:52, right:52 } : { top:49, bottom:34, left:16, right:16 };
  for (const [key, value] of Object.entries(inset)) {
    document.documentElement.style.setProperty('--' + key, withInsets ? value + 'px' : '');
  }
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const problems = [];
  const visible = selector => [...document.querySelectorAll(selector)].filter(el =>
    el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  const label = el => el.id || el.dataset.mission || el.className || el.nodeName;
  const controls = visible('button,select,.stick,#hangar footer a');
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    if (r.width < 43.8 || r.height < 43.8) problems.push(label(el) + ' smaller than 44px');
    if (r.left < -.5 || r.top < -.5 || r.right > innerWidth + .5 || r.bottom > innerHeight + .5)
      problems.push(label(el) + ' outside viewport');
    if (!el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)))
      problems.push(label(el) + ' obscured');
  }
  for (const el of visible('#objective,#action,#range,#missionHint,button,.metrics,#banner,#hangar')) {
    if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2)
      problems.push(label(el) + ' clipped');
  }
  const panels = visible('button,.stick,.stick b,.stick small,.metrics,.attribution,#banner,#guide,#toast,#compass,#hint,#countdown.ready,#classic,header .brand,#turntable,h1,#privacy,#missionHint');
  for (const [i, left] of panels.entries()) for (const right of panels.slice(i + 1)) {
    if (left.contains(right) || right.contains(left)) continue;
    const a = left.getBoundingClientRect(), b = right.getBoundingClientRect();
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2)
      problems.push(label(left) + ' overlaps ' + label(right));
  }
  return problems;
}

const browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'],
});
try {
  const page = await browser.newPage({
    ...devices['iPhone 13'], deviceScaleFactor: 1, serviceWorkers: 'block', reducedMotion: 'reduce',
  });
  const errors = [];
  let count = 0;
  page.on('pageerror', e => errors.push(e.message));
  page.on('websocket', () => errors.push('Solo mode opened a socket'));
  await page.goto(url.href);
  await page.waitForSelector('#launchAR:enabled', { timeout: 45000 });
  await page.evaluate(() => document.fonts.ready);
  async function measure(state, sizes = layouts) {
    for (const [width, height, insets] of sizes) {
      await page.setViewportSize({ width, height });
      const problems = await page.evaluate(audit, !!insets);
      for (const problem of problems) errors.push([state, width, height, insets ? 'insets' : '', problem].join(' '));
      count++;
    }
  }
  await measure('hangar');
  await page.locator('#launch').click();
  await page.waitForSelector('#hud:not([hidden])');
  await measure('flight');
  await page.locator('#table').click();
  await page.waitForSelector('#tableTools:not([hidden])');
  await measure('table');
  await page.locator('#exit').click();
  await page.locator('[data-mission=sprint]').click();
  await page.locator('#launch').click();
  await page.locator('#table').click();
  await measure('sprint', layouts.filter(([width]) => [320,375,390,568,667,768,844].includes(width)));
  assert.deepEqual(errors, []);
  console.log(engine + ' passed ' + count + ' layout checks.');
} finally {
  await browser.close();
}
