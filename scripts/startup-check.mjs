// Optional local comparison. Each measured page gets a fresh HTTP cache.
// node scripts/startup-check.mjs http://127.0.0.1:8842 http://127.0.0.1:8841 5 chromium
// Use - in place of the baseline for a single build. No service-worker install.
// Append --cold to start a new browser process per visit, with no warm-up.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright-core';

const [candidate='http://127.0.0.1:8842',baseline='-',count='5',engine='chromium',mode]=process.argv.slice(2);
assert.ok(!mode||mode==='--cold','The optional fifth argument is --cold');
const cold=mode==='--cold';
const rounds=Number(count);
assert.ok(Number.isInteger(rounds)&&rounds>0&&rounds<=50);
assert.ok(['chromium','webkit'].includes(engine));
const builds=baseline==='-'?{candidate}:{baseline,candidate};
for(const url of Object.values(builds)){
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname),'Use local release builds');
}
const launch=()=>engine==='webkit'?webkit.launch():chromium.launch({
  channel:process.env.CHROME_CHANNEL||'chrome',
  args:['--enable-unsafe-swiftshader','--mute-audio','--disable-renderer-backgrounding']
});

async function visit(browser,origin){
  const ctx=await browser.newContext({...devices['iPhone 13'],deviceScaleFactor:2,serviceWorkers:'block'});
  try{
    const page=await ctx.newPage(),errors=[];
    let responses=0,policyResponses=0;
    page.on('response',r=>{
      if(new URL(r.url()).origin!==new URL(origin).origin)return;
      if(!r.ok())errors.push(r.status()+' '+r.url());
      responses++;
      // The release Worker adds this policy to all its asset responses.
      // Static Assets serves everything else. This is a local routing proxy.
      if(r.headers()['permissions-policy'])policyResponses++;
    });
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,160))});
    await page.addInitScript(()=>{
      const supports=PerformanceObserver.supportedEntryTypes.includes('longtask');
      const stats=window.startup={tasks:supports?[]:null,ready:0,gap:0};
      if(supports)new PerformanceObserver(list=>{
        for(const {startTime,duration} of list.getEntries())stats.tasks.push([startTime,duration]);
      }).observe({type:'longtask',buffered:true});
      let last=performance.now();
      function sample(){
        const now=performance.now();
        stats.gap=Math.max(stats.gap,now-last);
        last=now;
      }
      requestAnimationFrame(function frame(){
        if(!stats.ready){sample();requestAnimationFrame(frame)}
      });
      document.addEventListener('skyport-ready',()=>{sample();stats.ready=last},{once:true});
      document.addEventListener('securitypolicyviolation',e=>console.error('CSP',e.blockedURI));
    });
    await page.goto(new URL('/ar/',origin).href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.startup.ready||document.querySelector('#fault:not([hidden])'),null,{timeout:60000});
    await page.waitForTimeout(200); // Deliver the observer entry for the first draw.
    assert.deepEqual(errors,[]);
    const result=await page.evaluate(()=>{
      const {ready,gap,tasks}=window.startup;
      const durations=tasks?.filter(([start])=>start<ready)
        .map(([start,duration])=>Math.min(duration,ready-start));
      return {
        readyMs:Math.round(ready),
        blockedMs:durations?Math.round(durations.reduce((n,t)=>n+Math.max(0,t-50),0)):null,
        longestMs:durations?Math.round(Math.max(0,...durations)):null,
        frameGapMs:Math.round(gap)
      };
    });
    assert.ok(result.readyMs,'The initial flight scene did not finish');
    return {...result,responses,policyResponses};
  }finally{await ctx.close()}
}
function median(values){
  if(values.some(n=>n===null))return null;
  values.sort((a,b)=>a-b);
  return (values[Math.floor(values.length/2)]+values[Math.floor((values.length-1)/2)])/2;
}
const shared=cold?null:await launch();
try{
  let first=true;
  const samples={};
  for(let i=cold?1:0;i<=rounds;i++){
    const order=Object.entries(builds);
    if(i%2)order.reverse();
    for(const [label,origin] of order){
      const browser=shared??await launch();
      try{
        if(first){
          console.log(engine,browser.version(),'emulated phone',cold?'· fresh processes':'· fresh contexts · one warm-up per build');
          first=false;
        }
        const record=await visit(browser,origin);
        console.log(label,i||'warm-up',JSON.stringify(record));
        if(i)(samples[label]??=[]).push(record);
      }finally{if(!shared)await browser.close()}
    }
  }
  for(const [label,rows] of Object.entries(samples)){
    const summary=Object.fromEntries(Object.keys(rows[0]).map(k=>[k,median(rows.map(r=>r[k]))]));
    console.log(label,'median',JSON.stringify(summary));
  }
}finally{await shared?.close()}
