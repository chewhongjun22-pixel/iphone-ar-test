// Fly by following the public HUD. Run against a Skyport release you control.
// This check uses a real renderer and clock without reading the simulation.
import {chromium,webkit,devices} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';

const base=process.argv[2]||'http://127.0.0.1:8796';
const dir=process.argv[3]||'smoke-out/solo';
const engine=process.argv[4]||'chromium';
await mkdir(dir,{recursive:true});
const browser=engine==='webkit'?await webkit.launch():await chromium.launch({
  channel:process.env.CHROME_CHANNEL||'chrome',args:['--enable-unsafe-swiftshader','--mute-audio']
});
const page=await browser.newPage({...devices['iPhone 13'],deviceScaleFactor:1,serviceWorkers:'block'});
page.setDefaultTimeout(60000);
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('response',r=>{if(r.status()>=400)errors.push([r.status(),new URL(r.url()).pathname])});
const shot=name=>page.screenshot({path:dir+'/'+name+'.png'});
const tap=selector=>page.locator(selector).tap();
try{
  await page.goto(base+'/ar/?quality=low');
  await page.locator('#launch:enabled').waitFor();
  assert.equal(await page.locator('#launch').innerText(),'Start tour');
  assert.equal(await page.locator('#missions button').count(),4);
  await shot('hangar');
  await tap('#launch');
  await page.locator('#mapNext').waitFor();
  await tap('#mapNext');
  await shot('tour');
  await tap('#exit');
  await tap('#learn');
  await page.locator('#skip').waitFor();
  await shot('lesson');
  await tap('#exit');
  for(const [mode,total] of [['race',12],['sprint',8]]){
    await tap('[data-mission='+mode+']');
    await tap('#launch');
    await page.locator('#right').waitFor();
    await shot(mode+'-start');
    // Forward is held continuously. A tap only follows a visible prompt.
    await page.keyboard.down('w');
    if(mode==='race'){
      await page.locator('#countdown').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#leaveFlight[open]').waitFor();
      await page.keyboard.up('w');
      await shot('leave');
      await tap('#stay');
      await page.keyboard.down('w');
    }
    await page.evaluate(()=>{
      const hint=document.getElementById('action'),face=document.getElementById('face');
      window.taps=0;
      function steer(){
        if(document.getElementById('complete').open)return;
        if(hint.textContent.includes('Tap Line up')&&hint.getClientRects().length&&face.getClientRects().length){
          face.click();
          window.taps++;
        }
        requestAnimationFrame(steer);
      }
      requestAnimationFrame(steer);
    });
    await page.waitForFunction(()=>window.taps>0);
    await shot(mode+'-flying');
    await page.locator('#complete[open]').waitFor({timeout:240000});
    await page.keyboard.up('w');
    await shot(mode+'-result');
    const result=await page.locator('#result').textContent();
    console.log(engine,mode,result,await page.locator('#lapBest').innerText(),await page.evaluate(()=>window.taps),'taps');
    if(mode==='race')assert.equal(result,'You won!');
    await tap('#splitTitle');
    assert.equal(await page.locator('#splits li:visible').count(),total);
    assert.equal(await page.locator('#medalTargets li:visible').count(),3);
    const saved=await page.evaluate(mode=>JSON.parse(localStorage.getItem('skyport.'+mode+'.v1.standard')),mode);
    assert.equal(saved?.splits.length,total);
    assert.ok(saved.samples.length>200);
    await shot(mode+'-splits');
    await tap('#again');
    await page.locator('#right').waitFor();
    if(mode==='race'){
      await page.keyboard.down('w');
      await page.locator('#countdown').waitFor();
      await page.keyboard.up('w');
    }
    await tap('#exit');
    await tap('#leaveFlight[open] #quit');
    await page.locator('#launch:enabled').waitFor();
  }
  assert.deepEqual(errors,[]);
}catch(error){
  console.log(errors,await page.locator('body').innerText().catch(()=>''));
  await shot('error').catch(()=>{});
  throw error;
}finally{await browser.close()}
