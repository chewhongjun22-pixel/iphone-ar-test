// Exercise two real browser profiles. No private hooks, injected commands
// or accelerated clocks. Use "flat" for the WebGL-free fallback.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium,webkit,devices}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const [root='http://127.0.0.1:8857',dir='smoke-out/sims-crossing/ui',...args]=process.argv.slice(2);
const phone=args.includes('phone'),safari=args.includes('webkit'),flat=args.includes('flat');
const browser=safari?await webkit.launch():await chromium.launch({channel:'chrome',args:[
  '--enable-unsafe-swiftshader','--disable-renderer-backgrounding','--disable-background-timer-throttling','--mute-audio']});
const errors=[];
const desktop={viewport:{width:1360,height:830},deviceScaleFactor:1};
const mobile={...devices['iPhone 13'],viewport:{width:390,height:744},deviceScaleFactor:1};
await mkdir(dir,{recursive:true});
async function profile(size){
  const p=await browser.newPage(size);
  p.setDefaultTimeout(25000);
  p.on('pageerror',e=>{errors.push(e.message);console.log('page error',e.message,e.stack?.slice(0,190))});
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,140))});
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
  if(flat)await p.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...params){
      return type.startsWith('webgl')?null:original.call(this,type,...params);
    };
  });
  return p;
}
const host=await profile(phone?mobile:desktop),player=await profile(phone?desktop:mobile);
const see=(p,sel)=>p.locator(sel).first().waitFor({state:'visible'});
const text=(p,sel)=>p.locator(sel).first().innerText();
const hit=async(p,sel)=>{
  const b=p.locator(sel).first();
  if(await p.evaluate(()=>navigator.maxTouchPoints>0))await b.tap();else await b.click();
};
const click=(p,key,n)=>hit(p,'[data-do="'+key+'"]'+(n==null?'':'[data-id="'+n+'"]'));
const shot=async(p,name)=>{
  await p.waitForTimeout(130);
  await p.screenshot({path:join(dir,name+'.png')});
};
const shows=(p,sel,value)=>p.waitForFunction(([s,v])=>document.querySelector(s)?.textContent.includes(v),[sel,value]);
const prompt=(p,sheet)=>see(p,'dialog[open][data-sheet="'+sheet+'"]');
const pick=(p,n)=>hit(p,'.moveTo[data-id="'+n+'"]');
const path='.unitRoutes .routeLine';
const moving=p=>p.waitForFunction(s=>!!document.querySelector(s)?.getAttribute('d'),path);
async function placeOnPath(p,n){
  // Click an actual rendered plot on the visible dotted route.
  const {x,y}=await p.locator(path).evaluate((el,n)=>{
    const r=el.ownerSVGElement.getBoundingClientRect();
    const stops=[...el.getAttribute('d').matchAll(/[ML]([\d.\-]+) ([\d.\-]+)/g)];
    if(!stops[n])throw Error('Route too short');
    return {x:r.left+Number(stops[n][1]),y:r.top+Number(stops[n][2])};
  },n);
  if(await p.evaluate(()=>navigator.maxTouchPoints>0))await p.touchscreen.tap(x,y);else await p.mouse.click(x,y);
}
async function checkPanel(p){
  const bad=await p.evaluate(()=>{
    const buttons=[...document.querySelectorAll('#view button,#squad button,#stick,#pocket,.runMarker,#runSpot,#matchHUD')];
    return buttons.filter(n=>n.offsetWidth).filter(n=>{
      const r=n.getBoundingClientRect();
      if(r.left<-.5||r.top<-.5||r.bottom>innerHeight+.5||r.right>innerWidth+.5)return true;
      const over=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return n.tagName==='BUTTON'&&!n.disabled&&!n.contains(over);
    }).map(n=>n.outerHTML.slice(0,64));
  });
  assert.deepEqual(bad,[]);
}
async function checkPlacementDots(p){
  const result=await p.locator('#streetDots').evaluate(path=>{
    const svg=path.ownerSVGElement.getBoundingClientRect();
    const markers=[...document.querySelectorAll('.runMarker')].map(b=>b.getBoundingClientRect());
    const dots=[...path.getAttribute('d').matchAll(/M([\d.\-]+) ([\d.\-]+)/g)];
    const covered=dots.filter(([,u,v])=>{
      const x=svg.left+Number(u),y=svg.top+Number(v);
      return markers.some(r=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom);
    });
    return {count:dots.length,covered:covered.length};
  });
  assert.ok(result.count>5);
  assert.equal(result.covered,0,'Checkpoint labels must leave placement dots visible');
}
try{
  await host.goto(new URL('/sims/?play=crossing',root).href);await prompt(host,'crossing');
  await click(host,'runRole',1);await click(host,'runRole',0);
  await click(host,'runPace',0);await shot(host,'01-setup');
  await click(host,'editRun');await prompt(host,'runCourse');await click(host,'chooseMarker',1);
  await host.locator('#flagLot').selectOption(String(4*21+8));
  await shot(host,'02-course');await click(host,'saveFlags');await prompt(host,'crossing');
  assert.equal(await host.evaluate(()=>JSON.parse(localStorage['sims.draft']).crossing[1]),4*21+8);
  await click(host,'inviteRun');await prompt(host,'room');
  const invite=host.url();assert.ok(invite.includes('?room='));
  await player.goto(invite);await prompt(player,'join');
  await player.fill('#player','Nova');await click(player,'enter');
  await shows(host,'#seats','1 / 5');
  await hit(host,'#modal [data-do=crossing]');await prompt(host,'crossing');
  const slot=n=>host.locator('[data-cross-seat="'+n+'"]');
  assert.equal(await slot(1).locator('option:checked').innerText(),'Nova');
  const nova=await slot(1).inputValue();
  await slot(0).selectOption(nova);assert.equal(await slot(1).inputValue(),'director');
  await slot(0).selectOption('director');assert.equal(await slot(1).inputValue(),nova);
  await shot(host,'03-roles');await click(host,'playRun');
  await Promise.all([see(host,'.moveTo'),see(player,'.tileButton')]);
  await pick(host,2);await moving(player);await click(player,'runTile',0);await placeOnPath(player,3);
  await see(host,'.crossPad.gate');await see(player,'.crossPad.gate');
  await checkPanel(host);await checkPanel(player);await checkPlacementDots(player);
  await shot(host,'04-runner');await shot(player,'05-defender');
  console.log('Course editor, invitation, seat selection, map placement and movement passed.');
  if(!flat){
    await hit(host,'#street');await see(host,'#stick');await see(host,'#pocket');
    await hit(host,'#pocket');await see(host,'#pocket[aria-expanded=true]');await hit(host,'#pocket');
    await checkPanel(host);
  }else assert.equal(await host.locator('#view').isVisible(),false);
  await shows(host,'#runHint','Gate');await shot(host,'06-delay');
  await click(host,'passRun');await shows(host,'#passCount','1');
  await host.locator('.crossPad.gate').waitFor({state:'detached'});
  await shows(host,'#runProgress','1 / 2');
  await click(host,'pause');await shows(player,'#runClock','Paused');
  await player.reload();await shows(player,'#runClock','Paused');await see(player,'.tileButton');
  await click(host,'resume');await pick(host,1);await moving(player);
  await click(player,'runTile',1);await placeOnPath(player,3);
  await see(player,'.crossPad.ice');await shows(host,'#runHint','Freeze');
  await shot(host,'07-freeze');await click(host,'passRun');await shows(host,'#passCount','0');
  if(!flat)await hit(host,'#table');
  await shows(host,'#runProgress','2 / 2');await shows(player,'#runTarget','Exit open');
  await pick(host,4);await moving(player);await click(player,'runTile',2);await placeOnPath(player,4);
  await see(player,'.crossPad.slow');await shows(host,'#runHint','Slow');
  await shot(host,'08-slow');await shot(player,'09-live');
  console.log('Pausing, player reload, all three tiles, passes and both checkpoints passed.');
  await Promise.all([prompt(host,'summary'),prompt(player,'summary')]);
  assert.equal(await text(host,'#modalTitle'),'Runner wins');
  assert.equal(await text(player,'#modalTitle'),'Runner wins');
  for(const p of [host,player])assert.deepEqual(await p.locator('.runResult b').allTextContents(),['2/2','2','3','3']);
  await shot(host,'10-result');
  await click(host,'switchRun');await see(host,'.tileButton');await see(player,'.moveTo');
  if(!flat){
    await hit(player,'#street');await see(player,'#stick');
    const pad=await player.locator('#stick').boundingBox();
    await player.mouse.move(pad.x+pad.width*.5,pad.y+pad.height*.5);await player.mouse.down();
    await player.mouse.move(pad.x+pad.width*.5,pad.y+pad.height*.11,{steps:4});
    await shows(player,'#inventory','E9');await player.mouse.up();
    await shot(player,'11-stick');await hit(player,'#grid');
  }
  await click(host,'pause');await click(host,'rolesRun');await prompt(host,'runSeats');
  await slot(0).selectOption('director');await click(host,'applyRunSeats');
  await see(host,'.moveTo');await see(player,'.tileButton');await click(host,'resume');
  await click(host,'end');await click(host,'confirm');await prompt(host,'summary');
  await click(host,'edit');await see(host,'#versus');
  await hit(player,'#invite');await prompt(player,'room');await click(player,'leave');await click(player,'confirm');
  await see(player,'#run');await hit(host,'#invite');await shows(host,'#seats','0 / 5');
  await click(host,'leave');await click(host,'confirm');await see(host,'#run');
  await hit(host,'#run');await click(host,'versus');await prompt(host,'versus');
  await click(host,'dismiss');await hit(host,'#versus');await prompt(host,'crossing');
  assert.deepEqual(errors,[]);
  console.log('PASS · natural finish, role reversal, handoff, return to editor and flag game.',args.join(' ')||'Chrome');
}finally{
  if(errors.length)console.log('Errors',errors.slice(0,5));
  for(const [p,n] of [[host,'last-host'],[player,'last-player']]){
    await shot(p,n).catch(()=>{});
  }
  if(host.url().includes('?room=')){
    await host.keyboard.press('Escape').catch(()=>{});
    await host.locator('#invite').click({timeout:1000}).catch(()=>{});
    await host.locator('[data-do=leave]').click({timeout:1000}).catch(()=>{});
    await host.locator('[data-do=confirm]').click({timeout:1000}).catch(()=>{});
  }
  await browser.close();
}
