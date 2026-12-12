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
  [320,480], [320,568], [360,640], [375,547], [375,667], [390,844], [393,852], [412,915], [430,932],
  [370,640], [393,710], [423,900], [430,775], [440,795], [480,820], [540,720], [563,768],
  [568,320], [640,360], [667,375], [740,360], [812,375], [844,390], [932,430],
  [768,1024], [1024,768], [1366,768], [1440,900], [390,664,true], [844,390,true], [375,583,true],
];

async function audit(withInsets) {
  const inset = innerWidth > innerHeight
    ? { top:8, bottom:21, left:52, right:52 } : { top:49, bottom:34, left:16, right:16 };
  for (const [key, value] of Object.entries(inset)) {
    document.documentElement.style.setProperty('--' + key, withInsets ? value + 'px' : '');
  }
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const problems = [];
  const root = document.querySelector('dialog[open]') || document;
  const visible = selector => [...root.querySelectorAll(selector)].filter(el =>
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
  for(const button of visible('.flightbar button')){
    if(!button.innerText.trim()&&!button.querySelector('svg')?.getClientRects().length)
      problems.push(label(button)+' has no visible label or icon');
  }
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
  // Use the normal graphics backend where available. Software rendering is
  // available on CI runners without a supported GPU.
  args: ['--enable-unsafe-swiftshader', '--mute-audio'],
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
  assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('daylight')), true);
  assert.equal(await page.locator('#hangarTime').getAttribute('aria-label'), 'Switch to dusk');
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
  await page.locator('#hudToggle').click();
  await measure('compact');
  await page.locator('#hudToggle').click();
  await page.locator('#table').click();
  await page.waitForSelector('#tableTools:not([hidden])');
  await measure('table');
  await page.locator('#hudToggle').click();
  await measure('compact table');
  // Exercise the persistent stop control with no live camera access.
  await page.evaluate(()=>{
    document.body.classList.add('cameraOn');
    const camera=document.getElementById('cameraToggle');
    camera.setAttribute('aria-pressed','true');
    camera.querySelector('span').textContent='Stop camera';
    camera.querySelector('use').setAttribute('href','#stopCamera');
  });
  await measure('compact camera');
  const phones = layouts.filter(([width,height])=>width<=440 || height<=390);
  // Use the real in-flight picker with the controls collapsed. Verify both
  // the modal touch targets and the different header widths after switching.
  for (const [id, name] of [['delivery','Delivery'],['tag','Air tag'],['sprint','Sprint'],['explore','Explore']]) {
    await page.locator('#switchMode').tap();
    await page.waitForSelector('#modePicker[open]');
    assert.equal(await page.locator('#modeChoices button[aria-pressed=true]').count(),1);
    if (id === 'delivery') await measure('mode picker');
    await page.locator('#play-'+id).tap();
    await page.waitForFunction(name=>document.getElementById('mode').textContent===name, name);
    assert.equal(await page.locator('.tableMode.cameraOn #hud.compact').count(),1);
    await measure('compact camera '+id,phones);
  }
  await page.evaluate(()=>document.body.classList.remove('cameraOn'));
  await page.locator('#hudToggle').click();
  await page.locator('#switchMode').tap();
  await page.locator('#play-sprint').tap();
  await measure('sprint', layouts.filter(([width]) => [320,375,390,568,667,768,844].includes(width)));
  await page.locator('#table').tap();
  await page.locator('#view').tap();
  await page.locator('#switchMode').tap();
  await page.locator('#play-delivery').tap();
  assert.equal(await page.locator('#view span').textContent(),'Cockpit');
  await measure('cockpit delivery',phones);
  assert.deepEqual(errors, []);
  console.log(engine + ' passed ' + count + ' layout checks.');
} finally {
  await browser.close();
}
