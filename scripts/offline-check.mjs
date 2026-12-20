// Local release smoke test. Install playwright-core, run npm run build:cloud
// and start Wrangler first. Uses a disposable browser profile with offline caching.
import {chromium,devices} from 'playwright-core';
import assert from 'node:assert/strict';

const base=new URL(process.argv[2]||'http://127.0.0.1:8842');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',
  args:['--enable-unsafe-swiftshader','--mute-audio','--disable-renderer-backgrounding',
    '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{
  const context=await browser.newContext({...devices['iPhone 13'],deviceScaleFactor:2});
  const page=await context.newPage(),errors=[],network=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,160))});
  context.on('request',r=>{
    if(r.serviceWorker())network.push(new URL(r.url()).pathname);
  });
  await page.addInitScript(()=>{
    document.addEventListener('securitypolicyviolation',event=>console.error('CSP',event.blockedURI));
    document.addEventListener('skyport-ready',()=>{window.loadedAt=performance.now()});
  });
  async function launch(suffix=''){
    await page.goto(new URL('/ar/'+suffix,base).href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.loadedAt||!document.getElementById('fault').hidden,null,{timeout:45000});
    const ready=await page.evaluate(()=>Math.round(window.loadedAt));
    assert.ok(ready,'the city must be playable');
    return ready;
  }
  const first=await launch();
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:45000});
  await page.evaluate(async()=>{await navigator.serviceWorker.ready});
  const {name,count}=await page.evaluate(async()=>{
    const name=(await caches.keys()).find(k=>k.startsWith('bay-ar-'));
    const urls=(await (await caches.open(name)).keys()).map(req=>req.url);
    if(!urls.every(url=>url.startsWith(location.origin+'/ar/')))throw Error('wrong scope');
    if(!urls.some(url=>url.endsWith('/skyport/city-bake.js')))throw Error('worker missing from offline copy');
    return {name,count:urls.length};
  });
  const release=(await (await context.request.get(new URL('/c3/status',base).href)).json()).release;
  assert.equal(name,release);
  network.length=0;
  const repeat=await launch('?repeat=1');
  const repeatTraffic=network.slice();
  console.log({first,repeat,count,repeatTraffic});
  assert.ok(repeatTraffic.includes('/ar/'),'the page still checks the release');
  assert.ok(!repeatTraffic.some(path=>path.endsWith('/fly.js')||path.endsWith('/marina.json')),
    'same-release code and map data should come from the installed copy');
  network.length=0;
  await context.setOffline(true);
  const offline=await launch('?offline=1');
  await page.locator('#launch').click();
  await page.waitForFunction(()=>document.getElementById('hangar').hidden);
  await page.goto(new URL('/ar/baylight.html?map=marina',base).href,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#practice:enabled',{timeout:45000,state:'attached'});
  // First-ever Classic visit on this device, with no CDN or prior camera visit.
  await page.goto(new URL('/ar/classic.html?scenario=pilot',base).href,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#btn-start-ar:visible',{timeout:45000});
  await page.locator('#btn-start-ar').tap();
  await page.waitForSelector('#sticks:visible');
  await page.locator('#btn-settings').tap();
  await page.waitForSelector('#settings[open]');
  await page.locator('#opt-night').check();
  assert.ok(await page.locator('body.night').count(),'Classic settings work offline');
  await page.locator('#close-settings').tap();
  console.log('Offline map tour, Baylight and Classic AR are ready',offline,'network attempts',network);
  assert.ok(network.includes('/ar/')&&network.includes('/ar/baylight.html')&&network.includes('/ar/classic.html'));
  assert.ok(!network.some(path=>path.startsWith('/ar/skyport/')||path.startsWith('/ar/data/')||
    path.startsWith('/ar/baylight/')||path.startsWith('/ar/js/')),'the offline shell should open without retrying every module and map');
  assert.deepEqual(errors,[]);
  await context.close();

  // Simulate a previous release in a second fresh profile. Include one
  // changed file and keep all browser requests local to the release server.
  const upgrade=await browser.newContext();
  const client=await upgrade.newPage(),traffic=[];
  await client.goto(new URL('/c3/status',base).href);
  upgrade.on('request',req=>{
    if(req.serviceWorker())traffic.push(new URL(req.url()).pathname);
  });
  const reused=['/ar/vendor/three.module.js','/ar/baylight/marina-table.bin','/ar/baylight/reach.webp'];
  const changed='/ar/skyport/fly.js';
  const after=await client.evaluate(async({reused,changed,name})=>{
    const old=await caches.open('bay-ar-0000000000000000');
    await old.addAll(reused);
    await old.put(changed,new Response('earlier version'));
    const registration=await navigator.serviceWorker.register('/ar/sw.js',{updateViaCache:'none'});
    const worker=registration.installing||registration.waiting||registration.active;
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('Upgrade timed out')),45000);
      function check(){
        if(worker.state==='activated'){clearTimeout(timeout);resolve()}
        if(worker.state==='redundant'){clearTimeout(timeout);reject(Error('Upgrade failed'))}
      }
      worker.addEventListener('statechange',check);
      check();
    });
    const cache=await caches.open(name);
    return {count:(await cache.keys()).length,keys:await caches.keys(),
      sizes:await Promise.all(reused.map(async url=>(await (await cache.match(url)).arrayBuffer()).byteLength)),
      changed:(await (await cache.match(changed)).text()).length};
  },{reused,changed,name});
  assert.equal(after.count,count);
  assert.deepEqual(after.keys,[name]);
  for(const url of reused)assert.ok(!traffic.includes(url),'unexpected refetch of '+url);
  assert.ok(traffic.includes(changed)&&after.changed>1000,'changed script refetched');
  console.log('Upgrade reused',after.sizes.reduce((a,b)=>a+b),'bytes and replaced stale code');
}finally{await browser.close()}
