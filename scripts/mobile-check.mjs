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
  for (const el of visible('#objective,#action,#range,#missionHint,#partyName,#raceTrack b,button,.metrics,#banner,#hangar,#locationName,#counter')) {
    if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2)
      problems.push(label(el) + ' clipped');
  }
  const panels = visible('button,.stick,.stick b,.stick small,.metrics,.attribution,#banner,#guide,#toast,#compass,#hint,#countdown.ready,#classic,header .brand,#turntable,h1,#privacy,#missionHint,#locationName,#counter');
  const bar=visible('.flightbar button');
  if(bar.length){
    const map=document.getElementById('hud').classList.contains('touring');
    const camera=document.body.matches('.cameraOn,.cameraPending');
    const expected=map?['exit',camera?'stopLens':'mapCamera']:camera?['exit','stopLens','flightMenu']:['exit','flightMenu'];
    if(bar.map(label).join()!==expected.join())problems.push('Unexpected flight controls '+bar.map(label).join());
    if(map){
      const card=visible('#banner,#guide,#objective,#action,#progress,#modeStage');
      if(card.length)problems.push('Map tour card visible: '+card.map(label).join());
      const picker=visible('#switchMode')[0]?.getBoundingClientRect();
      const exit=document.getElementById('exit').getBoundingClientRect();
      if(!picker||picker.width>125||picker.height>45||Math.abs(picker.top-exit.top)>1||picker.left-exit.right>10)
        problems.push('Map tour picker should sit beside Exit');
    }else if(!visible('#banner').length||!visible('#objective').length){
      problems.push('Missing game objective');
    }
  }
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
  await page.evaluate(() => {
    const canvas=document.getElementById('sky');
    window.surfaceChanges=0;
    new MutationObserver(changes=>window.surfaceChanges+=changes.length)
      .observe(canvas,{attributes:true,attributeFilter:['width','height']});
    canvas.addEventListener('webglcontextlost',()=>window.surfaceChanges++);
  });
  // readPixels can still return good data when WebKit has dropped the
  // presented layer. Inspect the composited frame between the HUD panels.
  async function visibleCity() {
    const {width,height}=page.viewportSize();
    const clip={x:Math.floor(width*.38),y:Math.floor(height*.43),
      width:Math.floor(width*.24),height:Math.floor(height*.18)};
    const png=await page.screenshot({clip});
    const contrast=await page.evaluate(async src=>{
      const img=new Image();
      img.src='data:image/png;base64,'+src;
      await img.decode();
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.drawImage(img,0,0,96,64);
      const pixels=ctx.getImageData(0,0,96,64).data;
      let sum=0,squares=0;
      for(let i=0;i<pixels.length;i+=4){
        const value=(pixels[i]+2*pixels[i+1]+pixels[i+2])/4;
        sum+=value;squares+=value*value;
      }
      const count=pixels.length/4;
      return Math.sqrt(squares/count-(sum/count)**2);
    },png.toString('base64'));
    assert.ok(contrast>6,'Missing or flat city at '+width+'×'+height+', contrast '+contrast);
  }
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
  const games=['tour','race','sprint','baylight'];
  assert.deepEqual(await page.locator('#missions button').evaluateAll(bs=>bs.map(b=>b.dataset.mission||b.id)),games);
  assert.equal(await page.locator('#missions [aria-pressed=true]').getAttribute('data-mission'),'tour');
  assert.equal(await page.locator('#launch').innerText(),'Start tour');
  await measure('hangar');
  const launches=page.locator('#launches button');
  assert.deepEqual(await launches.allInnerTexts(),['Start tour','Start AR']);
  await page.locator('[data-mission=sprint]').tap();
  await measure('sprint launch');
  await page.locator('[data-mission=race]').tap();
  assert.deepEqual(await launches.allInnerTexts(),['Fly in 3D','Start AR']);
  assert.ok(await launches.evaluateAll(([first,second])=>first.offsetWidth>second.offsetWidth &&
    getComputedStyle(first).backgroundImage.includes('gradient') && getComputedStyle(second).backgroundImage==='none'));
  await measure('race launch');
  const flightAction=async id=>{
    await page.locator('#flightMenu').tap();
    await page.locator('#flightPanel[open] #'+id).tap();
    await page.locator('#flightPanel').waitFor({state:'hidden'});
  };
  await launches.first().tap();
  await page.waitForSelector('body:not(.tableMode) #hud.racing #raceTrack');
  const startingGrid=await page.locator('#raceTrack b').evaluateAll(labels=>labels
    .map(el=>[el.getBoundingClientRect().left,el.innerText,getComputedStyle(el,'::before').backgroundColor])
    .sort((a,b)=>a[0]-b[0]));
  assert.deepEqual(startingGrid.map(row=>row[1]),['Echo','You','Kite']);
  assert.equal(new Set(startingGrid.map(row=>row[2])).size,3);
  await page.locator('#kiteBadge').waitFor();
  await page.locator('#echoBadge').waitFor();
  assert.equal(await page.locator('#view span').textContent(),'Chase');
  assert.equal(await page.locator('#lens').evaluate(el=>el.srcObject),null);
  for(const [width,height] of [[393,710],[393,767],[767,393],[568,320],[393,710]]){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.ok(await page.locator('#objective').evaluate(el=>{
      const range=document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length===1;
    }),'first gate title wrapped at '+width+'×'+height);
    await visibleCity();
  }
  await measure('flight');
  await page.locator('#flightMenu').tap();
  await measure('flight controls');
  await page.locator('#closePanel').tap();
  await flightAction('hudToggle');
  await measure('compact');
  await flightAction('hudToggle');
  await flightAction('table');
  await page.waitForSelector('#tableTools:not([hidden])',{state:'attached'});
  await measure('table');
  await flightAction('hudToggle');
  await measure('compact table');
  // Use a synthetic camera so switching games exercises the actual lens lifecycle.
  await page.evaluate(()=>{
    const track=Object.assign(new EventTarget(),{readyState:'live',stop(){this.readyState='ended'}});
    const stream={getVideoTracks:()=>[track],getTracks:()=>[track]};
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>stream}});
    const video=document.getElementById('lens');
    Object.defineProperty(video,'srcObject',{writable:true,value:null});
    video.play=async()=>{};
  });
  await flightAction('cameraToggle');
  await page.waitForSelector('body.cameraOn');
  await measure('compact camera');
  const phones = layouts.filter(([width,height])=>width<=440 || height<=390);
  // Use the real in-flight picker with the controls collapsed. Verify both
  // the modal touch targets and the different header widths after switching.
  for (const [id, name] of [['tour','Map tour'],['race','Race']]) {
    await page.locator('#switchMode').tap();
    await page.waitForSelector('#modePicker[open]');
    assert.equal(await page.locator('#modeChoices button[aria-pressed=true]').count(),1);
    if (id === 'tour') {
      assert.deepEqual(await page.locator('#modeChoices button').evaluateAll(bs=>bs.map(b=>b.id)),games.map(id=>'play-'+id));
      await measure('mode picker');
    }
    await page.locator('#play-'+id).tap();
    await page.waitForFunction(name=>document.getElementById('mode').textContent===name, name);
    assert.equal(await page.locator('.tableMode.cameraOn #hud.compact').count(),1);
    await measure('compact camera '+id,phones);
  }
  await page.locator('#stopLens').tap();
  assert.equal(await page.locator('#stopLens').isVisible(),false);
  await page.locator('#right').waitFor();
  await flightAction('hudToggle');
  await flightAction('table');
  await page.waitForSelector('body:not(.tableMode) #hud.racing #raceTrack');
  await measure('head-to-head race');
  await flightAction('view');
  assert.equal(await page.locator('#view span').textContent(),'Cockpit');
  await page.locator('#switchMode').tap();
  await page.locator('#play-tour').tap();
  await page.locator('#hud.touring #mapNext').waitFor();
  assert.equal(await page.locator('.stick:visible').count(),0);
  await page.locator('#mapNext').tap();
  assert.equal(await page.locator('#mapPlace').innerText(),'Helix Bridge');
  await measure('map tour',layouts);
  await page.locator('#mapHome').tap();
  await page.locator('#switchMode').tap();
  await page.locator('#play-race').tap();
  await page.waitForSelector('body:not(.tableMode) #hud.racing #raceTrack');
  assert.equal(await page.locator('#view span').textContent(),'Chase');
  assert.equal(await page.evaluate(()=>window.surfaceChanges),0,'real flight resized or lost its WebGL surface');
  // Finished the normal run. Where the driver supports deliberate context
  // loss, verify the page keeps this mission, its score and the visible city.
  const saved=await page.evaluate(()=>{
    const sky=document.getElementById('sky');
    const ext=sky.getContext('webgl2')?.getExtension('WEBGL_lose_context');
    if(!ext)return null;
    window.restoreGraphics=()=>ext.restoreContext();
    const values=['mode','objective','score'].map(id=>document.getElementById(id).textContent);
    ext.loseContext();
    return values;
  });
  if(saved){
    await page.waitForSelector('#restoreScene[open]');
    await page.evaluate(()=>window.restoreGraphics());
    await page.waitForSelector('#restoreScene',{state:'hidden'});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.deepEqual(await page.evaluate(()=>['mode','objective','score'].map(id=>document.getElementById(id).textContent)),saved);
    assert.equal(await page.evaluate(()=>document.getElementById('sky').getContext('webgl2').getError()),0);
    await visibleCity();
    console.log(engine+' restored the same flight after simulated graphics loss.');
  }
  // Exercise the chapter links with real touch events. Pause the camera
  // before iterating so a slow compositor cannot advance the chapter.
  for(const [key,title,next] of [
    ['drone','DL-01','Marina Bay'],['helix','Helix Bridge','Singapore Flyer'],
    ['gardens','Gardens by the Bay','SkyPark'],['artscience','ArtScience Museum','Esplanade'],
    ['esplanade','Esplanade','Merlion Park'],['merlion','Merlion Park','Raffles Place'],
    ['skyline','Raffles Place','Fullerton Bay'],['fullerton','Fullerton Bay','Last light']
  ]){
    const link=new URL(url);
    link.searchParams.set('tour',key);
    await page.goto(link.href);
    await page.waitForSelector('#tour:not([hidden])',{timeout:45000});
    await page.locator('#playback').tap();
    const chapter=page.locator('#locationName');
    assert.equal(await chapter.textContent(),title);
    await page.evaluate(()=>document.fonts.ready);
    await measure(title);
    await page.locator('#nextSite').tap();
    await page.waitForFunction(label=>document.getElementById('locationName').textContent===label,next);
    await page.locator('#endTour').tap();
    await page.locator('#hangar').waitFor({state:'visible'});
  }
  assert.deepEqual(errors, []);
  console.log(engine + ' passed ' + count + ' layout checks.');
} finally {
  await browser.close();
}
