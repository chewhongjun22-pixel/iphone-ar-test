// Exercise two real browser profiles. No private hooks, injected commands
// or accelerated clocks. Use "flat" for the WebGL-free fallback.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium,webkit,devices}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const [root='http://127.0.0.1:8857',dir='smoke-out/sims-flags/ui',...args]=process.argv.slice(2);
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
  await p.waitForTimeout(180);
  await p.screenshot({path:join(dir,name+'.png')});
};
const shows=(p,sel,value)=>p.waitForFunction(([s,v])=>document.querySelector(s)?.textContent.includes(v),[sel,value]);
const piece=(p,n)=>hit(p,'.unitCard[data-id="'+n+'"]');
const mark=(p,n)=>hit(p,'.quickFlag[data-id="'+n+'"]');
const prompt=(p,which)=>see(p,'dialog[open][data-sheet="'+which+'"]');
const pageURL=new URL('/sims/?play=control',root).href;
async function visibleControls(p){
  const clipped=await p.evaluate(()=>[...document.querySelectorAll('#squad button,#matchHUD,#view button,#stick,#pocket')]
    .filter(b=>b.offsetWidth>0).filter(b=>{
      const r=b.getBoundingClientRect();
      return r.x<-.5||r.y<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5;
    }).map(n=>n.outerHTML.slice(0,68)));
  assert.deepEqual(clipped,[]);
}
try{
  await host.goto(pageURL);await prompt(host,'versus');
  await click(host,'pickSide',1);
  await click(host,'roundTime',90);await shows(host,'.goalText','34 seconds');
  await click(host,'pickSide',0);await click(host,'roundTime',60);
  await shot(host,'01-setup');await click(host,'placeFlags');await prompt(host,'course');
  await host.locator('#flagLot').selectOption(String(4*21+8));
  await shot(host,'02-course');await click(host,'saveFlags');await prompt(host,'versus');
  assert.equal(await host.evaluate(()=>JSON.parse(localStorage['sims.draft']).course[1]),4*21+8);
  await click(host,'flagInvite');await prompt(host,'room');
  const invite=host.url();assert.ok(invite.includes('?room='));
  await player.goto(invite);await prompt(player,'join');
  await player.fill('#player','Nova');await click(player,'enter');
  await shows(host,'#seats','1 / 5');
  await hit(host,'#modal [data-do=versus]');await prompt(host,'versus');
  await see(host,'[data-role="director"]');
  const role=host.locator('#flagRoles [data-role]:not([data-role="director"])');
  assert.equal(await role.inputValue(),'3');
  await role.selectOption('5');
  await shot(host,'03-roles');await click(host,'startFlags');
  await Promise.all([see(host,'#squad'),see(player,'#squad')]);
  assert.match(await text(host,'.teamHead'),/Lion/);
  assert.match(await text(player,'.teamHead'),/Orchid/);
  await see(player,'.unitCard[data-id="5"][aria-pressed="true"]');
  await visibleControls(host);await visibleControls(player);
  await shot(host,'04-start');await shot(player,'05-defender');
  console.log('Custom course, invitation and opposing teams passed.');
  if(!flat){
    await hit(host,'#street');await see(host,'#stick');await see(host,'#pocket');
    await shot(host,'06-follow');
    await hit(host,'#pocket');await see(host,'#pocket[aria-expanded=true]');await hit(host,'#pocket');
    // At the first junction the forward direction is east. Hold the pad
    // briefly, release, and confirm both clients reflect the new location.
    const pad=await host.locator('#stick').boundingBox();
    await host.mouse.move(pad.x+pad.width*.5,pad.y+pad.height*.5);
    await host.mouse.down();
    await host.mouse.move(pad.x+pad.width*.5,pad.y+pad.height*.125,{steps:3});
    await shows(host,'#where0','E9');
    await host.mouse.up();
    await shot(host,'07-moved');await hit(host,'#table');
    await piece(host,1);await hit(host,'#street');await shot(host,'08-tank');
    await piece(host,2);await shot(host,'09-drone');await hit(host,'#grid');
  }else assert.equal(await host.locator('#view').isVisible(),false);
  await piece(host,2);await mark(host,1);await mark(player,2);
  await shows(host,'#where2','Flag B');await see(host,'#rally:enabled');await click(host,'rally');
  await see(host,'.unitMark.boosted[data-id="2"]');await see(player,'.unitMark.boosted[data-id="2"]');
  await shows(player,'#redCount','1');
  await click(host,'pause');await shows(player,'#matchTime','Paused');
  await click(host,'flagRoles');await prompt(host,'roles');
  await host.locator('[data-role="director"]').selectOption('5');
  await click(host,'applyRoles');await shows(host,'.teamHead','Orchid');await shows(player,'.teamHead','Lion');
  await see(host,'.unitCard[data-id="5"][aria-pressed="true"]');
  await click(host,'resume');
  await shows(player,'#matchTime','0:');
  await shot(player,'10-swap');
  console.log('Shared movement, Rally, flag capture, pause and mid-round switch passed.');
  await click(host,'end');await click(host,'confirm');await prompt(host,'summary');await prompt(player,'summary');
  assert.doesNotMatch(await text(host,'#modal'),/\b1 (moves|flags)\b/);
  await shot(host,'11-review');await click(host,'swapFlags');await shows(host,'.teamHead','Lion');
  await hit(player,'#invite');await prompt(player,'room');await click(player,'leave');await click(player,'confirm');
  await see(player,'#run');await hit(host,'#invite');await shows(host,'#seats','0 / 5');
  await click(host,'leave');await click(host,'confirm');await see(host,'#run');
  assert.equal(await host.locator('#squad').isVisible(),false);
  assert.equal(await host.locator('#matchPins').isVisible(),false);
  await hit(host,'#run');await click(host,'start');await see(host,'#director');
  assert.deepEqual(errors,[]);
  console.log('PASS · two independent profiles, replay, leave, return to Town exercise.',args.join(' ')||'Chrome');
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
