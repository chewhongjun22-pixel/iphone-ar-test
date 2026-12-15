// Optional Baylight cold-start and movement check. Requires Playwright Core
// and Chrome. Use a local release Worker for repeatable comparisons.
// node scripts/baylight-phone-check.mjs http://127.0.0.1:8828 smoke-out/phone 3
import {chromium,devices} from 'playwright-core';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const [root='http://127.0.0.1:8828',out='smoke-out/phone',count='3',track='both']=process.argv.slice(2);
const runs=[],errors=[];
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--enable-unsafe-swiftshader','--mute-audio','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
await mkdir(out,{recursive:true});
async function measure(map,index){
  // Separate contexts, same phone viewport, 8 Mbit/s with 45 ms of added latency.
  const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:744},deviceScaleFactor:3,serviceWorkers:'block'});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.text().startsWith('Using the lighter renderer'))console.error(m.text())});
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname)});
  const session=await page.context().newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.setCacheDisabled',{cacheDisabled:true});
  await session.send('Network.emulateNetworkConditions',{offline:false,latency:45,downloadThroughput:1000000,uploadThroughput:500000});
  await page.addInitScript(()=>{
    const times=window.measurements={};
    const frame=()=>new Promise(requestAnimationFrame);
    const observer=new MutationObserver(()=>{
      const field=document.getElementById('field'),nav=document.getElementById('navView');
      if(document.body?.dataset.ready)times.controls??=Math.round(performance.now());
      if(!field?.classList.contains('presented')||!nav||nav.hidden)return;
      if(!times.playable){
        times.playable=Math.round(performance.now());
        times.first=field.dataset.render;
        times.markers=[...field.querySelectorAll('.beacon:not([hidden])')].map(b=>b.dataset.point);
      }
      if(field.dataset.render==='gl'&&!times.detail){
        times.detail=Math.round(performance.now());
        observer.disconnect();
        frame().then(()=>frame()).then(()=>times.painted=Math.round(performance.now()));
      }
    });
    observer.observe(document,{attributes:true,subtree:true});
    new PerformanceObserver(list=>{
      for(const entry of list.getEntries())(times.tasks??=[]).push([Math.round(entry.startTime),Math.round(entry.duration)]);
    }).observe({type:'longtask',buffered:true});
    // Count primitives submitted, including instanced meshes, independently
    // of the host driver's timing. Browser timings are not iPhone frame rates.
    const metrics=window.drawStats={draws:0,triangles:0,frames:[]};
    const draw=CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
      if(this.canvas.id==='sea'&&source instanceof HTMLCanvasElement){
        const w=args.length===8?args[2]:source.width,h=args.length===8?args[3]:source.height;
        metrics.frames.push(w*h);
      }
      return draw.call(this,source,...args);
    };
    for(const name of ['drawElements','drawElementsInstanced','drawArrays','drawArraysInstanced']){
      const prototype=WebGL2RenderingContext.prototype,original=prototype[name];
      prototype[name]=function(...args){
        metrics.draws++;
        if(args[0]===this.TRIANGLES)metrics.triangles+=(args[name.startsWith('drawArrays')?2:1]/3)*(name.endsWith('Instanced')?args.at(-1):1);
        return original.apply(this,args);
      };
    }
  });
  await page.goto(root+'/ar/baylight.html?map='+map,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.measurements.painted,{},{timeout:60000});
  await page.waitForTimeout(200);
  const start=await page.evaluate(()=>{
    const {tasks=[],...log}=window.measurements;
    const files=performance.getEntriesByType('resource').map(r=>[new URL(r.name).pathname,Math.round(r.responseEnd),r.encodedBodySize]);
    const bytes=files.filter(r=>r[1]<=log.playable).reduce((sum,r)=>sum+r[2],0);
    return {...log,bytes,blocking:tasks.reduce((sum,t)=>sum+Math.max(0,t[1]-50),0),longest:Math.max(0,...tasks.map(t=>t[1])),files,tasks};
  });
  if(!index)await page.screenshot({path:out+'/'+map+'-setup.png'});
  await page.tap('#practice');
  await page.waitForSelector('body[data-phase=playing]');
  await page.waitForTimeout(300);
  if(!index)await page.screenshot({path:out+'/'+map+'-round.png'});
  const move=await page.evaluate(async()=>{
    const field=document.getElementById('field'),surface=document.getElementById('motion');
    const {x,y,width,height}=field.getBoundingClientRect(),stats=window.drawStats;
    const frames=[];
    const next=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())));
    let last=await next();
    stats.draws=stats.triangles=stats.frames.length=0;
    for(let j=0;j<16;j++){
      surface.dispatchEvent(new WheelEvent('wheel',{clientX:x+width*.48,clientY:y+height*.51,deltaY:j<8?-23:23,cancelable:true}));
      const now=await next();
      frames.push(Math.round(now-last));last=now;
    }
    const draws=stats.draws,triangles=stats.triangles,primaryPixels=stats.frames.slice();
    await new Promise(resolve=>setTimeout(resolve,450));
    const front=document.getElementById('sea');
    const full=front.width*front.height;
    return {width,height,frames,draws,triangles,primaryPixels,full,finalPixels:stats.frames.at(-1)};
  });
  const run={map,index,...start,...move};
  runs.push(run);
  const {files,tasks,frames,primaryPixels,...info}=run;
  console.log(map,index,JSON.stringify({...info,meanPrimaryPixels:Math.round(primaryPixels.reduce((a,b)=>a+b,0)/primaryPixels.length),orbitMs:frames.reduce((a,b)=>a+b,0)}));
  assert.ok(start.playable&&start.markers.length===(map==='marina'?1:3)&&start.markers.every(Boolean));
  assert.equal(start.first,'relief','the small map should accept input before WebGL finishes');
  assert.ok(primaryPixels.length>=14,'camera redraws');
  if(map==='marina'){
    // Budget the whole table, including the dial and festival stage. The
    // deepest zoom activates a second range in the same city draw.
    assert.ok(files.some(([url])=>url.endsWith('/marina-table.bin')),'compact city downloaded');
    assert.ok(!files.some(([url])=>url.endsWith('/data/marina.json')),'no runtime district build');
    assert.ok(move.draws<=6*primaryPixels.length,'table draw budget');
    assert.ok(move.triangles<140000*primaryPixels.length,'table triangle budget');
  }
  const movingPixels=primaryPixels.reduce((sum,n)=>sum+n,0)/primaryPixels.length;
  assert.ok(movingPixels<move.full*.6,'render fewer terrain pixels during camera movement');
  assert.equal(move.finalPixels,move.full,'full detail restored after movement');
  if(!index){
    await page.waitForTimeout(440);
    await page.screenshot({path:out+'/'+map+'-settled.png'});
  }
  await page.context().close();
}
try{
  for(let i=0;i<Number(count);i++)for(const map of ['reach','marina']){
    if(track==='both'||track===map)await measure(map,i);
  }
  assert.deepEqual(errors,[]);
}finally{
  await writeFile(out+'/report.json',JSON.stringify({runs,errors},null,2));
  await browser.close();
}
