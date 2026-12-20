// Verify that a phone can play while the detailed map is still in flight.
// Hold actual network requests, keeping the navigator, controls and clock live.
import {chromium,webkit,devices} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';

const [origin='http://127.0.0.1:8828',out='smoke-out/ready',engine='chrome']=process.argv.slice(2);
const browser=engine==='webkit'?await webkit.launch():await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--mute-audio']});
await mkdir(out,{recursive:true});
async function exercise(map){
  const p=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:744},deviceScaleFactor:2,
    reducedMotion:'reduce',serviceWorkers:'block'});
  const errors=[],requests=[];
  p.on('request',r=>requests.push(new URL(r.url()).pathname));
  p.on('pageerror',e=>errors.push(e.message));
  const pause=async path=>{
    let resume;
    const gate=new Promise(resolve=>{resume=resolve});
    await p.route('**/'+path,async route=>{await gate;await route.continue()});
    return resume;
  };
  const start=await pause(map==='marina'?'marina-relief.png':'relief.png');
  const finish=await pause(map==='marina'?'marina-table.bin':'reach.webp');
  const read=id=>p.locator('#'+id).textContent();
  const markers=()=>p.locator('.beacon:not([hidden])').evaluateAll(nodes=>nodes.map(n=>n.dataset.point));
  const first=map==='marina'?'Stage':'Pearl';
  const time=async()=>{const [m,s]=(await read('clock')).split(':').map(Number);return m*60+s};
  const background=hide=>p.evaluate(value=>window.setHidden(value),hide);
  const shot=name=>p.screenshot({path:out+'/'+map+'-'+name+'.png',scale:'css'});
  await p.addInitScript(denyMSAA=>{
    let hidden=false;
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
    window.setHidden=value=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'))};
    const ctx=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      if(denyMSAA&&type==='webgl2'&&args[0]?.antialias){
        window.msaaRejected=true;return null;
      }
      const c=ctx.call(this,type,...args);
      if(type==='webgl2'&&c)window.gpu=c;
      return c;
    };
  },map==='marina');
  try{
    await p.goto(origin+'/ar/baylight.html?map='+map+'&app=ios&sound=0',{waitUntil:'domcontentloaded'});
    await p.waitForSelector('body[data-ready=true]');
    assert.ok(await p.isDisabled('#practice'));
    assert.equal(await read('mapName'),map==='marina'?'Marina Bay':'Kestrel Reach');
    start();
    await p.waitForSelector('#field.presented[data-render=relief]');
    // The iOS wrapper removes its loading cover in didFinish. It must not
    // wait for any of the detailed map assets held by this test.
    await p.waitForLoadState('load',{timeout:4500});
    await p.tap('#practice');await p.waitForSelector('body[data-phase=playing]');
    await p.locator('.beacon').first().tap();
    await p.locator('.card').first().tap();
    assert.equal(await read('played'),'Sent Dart · '+first);
    await p.waitForTimeout(1050);
    const points=await markers();
    assert.equal(points.length,map==='marina'?1:3);
    assert.equal(new Set(points).size,points.length);
    assert.equal(await p.getAttribute('#field','data-render'),'relief');
    await shot('early');
    await background(true);
    const frozen=await time();
    await p.waitForTimeout(2100);
    assert.equal(await time(),frozen);
    await background(false);await p.waitForTimeout(350);
    assert.ok(frozen-await time()<=1,'solo time jumped on resume');
    // If the player switches apps while reading the guide, returning
    // to the guide must not resume the CPU until it is dismissed.
    await p.tap('#more');await p.tap('#help');
    const reading=await time();
    assert.equal(await read('rulesClock'),'Practice paused');
    if(await p.evaluate(()=>matchMedia('(pointer: coarse)').matches)){
      assert.ok(await p.locator('#rules .keys').last().isHidden());
      assert.doesNotMatch(await p.getAttribute('#walkPad','aria-label'),/keys/);
    }
    assert.equal(await p.locator('#guide canvas').count(),0);
    await p.tap('#cardGuide summary');await p.waitForSelector('#guide canvas');
    assert.equal(await p.locator('#guide canvas').count(),10);
    await background(true);await background(false);await p.waitForTimeout(1200);
    assert.equal(await time(),reading,'practice resumed while the guide was still open');
    await p.tap('#got');
    finish();
    await p.waitForSelector('#field.presented[data-render=gl]',{timeout:45000});
    assert.deepEqual(await markers(),points);
    assert.equal(await read('focusName'),map==='marina'?'Last Light':first);
    assert.equal(await read('played'),'Sent Dart · '+first);
    await shot('detail');
    if(map==='marina'){
      assert.ok(await p.evaluate(()=>window.msaaRejected&&!gpu.getContextAttributes().antialias),
        'a phone without multisampling still gets the 3D city');
      assert.equal(requests.filter(s=>s.endsWith('/marina-table.bin')).length,1);
      assert.ok(!requests.some(s=>s.endsWith('/data/marina.json')),'no full rebuild after a slow download');
    }
    await p.waitForFunction(before=>{
      const [m,s]=document.getElementById('clock').textContent.split(':').map(Number);
      return m*60+s<before;
    },frozen,{timeout:3000});
    const lost=await p.evaluate(()=>{
      const ext=window.gpu?.getExtension('WEBGL_lose_context');
      ext?.loseContext();return !!ext;
    });
    if(lost){
      await p.waitForSelector('#field.presented[data-render=relief]');
      assert.deepEqual(await markers(),points);
      await p.locator('.beacon:not([hidden])').last().tap();
      await p.locator('.card').first().tap();
      assert.equal(await read('played'),'Sent Dart · '+(map==='marina'?'Stage':'Crown'));
      await shot('restored');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',engine,map,'early tap, practice pause, stable beacons, handoff, context loss:',lost);
  }finally{
    start();finish();await p.context().close();
  }
}
try{for(const map of ['reach','marina'])await exercise(map)}finally{await browser.close()}
