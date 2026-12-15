// Local release smoke test. Install playwright-core, run npm run build:cloud
// and start Wrangler first. Uses a disposable browser profile with offline caching.
import {chromium,devices} from 'playwright-core';
import assert from 'node:assert/strict';

const base=new URL(process.argv[2]||'http://127.0.0.1:8842');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',
  args:['--enable-unsafe-swiftshader','--mute-audio','--disable-renderer-backgrounding']});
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
  await context.setOffline(true);
  const offline=await launch('?offline=1');
  await page.locator('#launch').click();
  await page.waitForFunction(()=>document.getElementById('hangar').hidden);
  await page.goto(new URL('/ar/baylight.html?map=marina',base).href,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#practice:enabled',{timeout:45000,state:'attached'});
  console.log('Offline map tour and Baylight are ready',offline);
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
