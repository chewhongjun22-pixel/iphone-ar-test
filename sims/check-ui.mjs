// Real input in fresh, isolated profiles. Requires optional playwright-core.
// node sims/check-ui.mjs http://127.0.0.1:8857 smoke-out/sims/ui [webkit] [phone]
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {starter,network} from './client/city.js';
const {chromium,webkit,devices}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const [base='http://127.0.0.1:8857',dir='smoke-out/sims/ui',...args]=process.argv.slice(2);
const safari=args.includes('webkit'),mobile=args.includes('phone'),url=new URL('/sims/',base).href;
const browser=safari?await webkit.launch():await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--mute-audio','--disable-renderer-backgrounding']});
const errors=[];
const phone={...devices['iPhone 13'],viewport:{width:390,height:744},deviceScaleFactor:1};
const desktop={viewport:{width:1366,height:818},deviceScaleFactor:1};
await mkdir(dir,{recursive:true});
async function page(profile){
  const p=await browser.newPage(profile);
  p.setDefaultTimeout(16000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,150))});
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
  return p;
}
async function shot(p,name,coverage=true) {
  await p.waitForTimeout(400);
  const png=await p.screenshot({path:join(dir,name+'.png')});
  if(!coverage)return;
  // Prove terrain is visible after canvas resize. A transparent canvas
  // can still have working buttons and a healthy WebGL context on WebKit.
  const pct=await p.evaluate(async encoded=>{
    const img=new Image();img.src='data:image/png;base64,'+encoded;await img.decode();
    const {x,y,width,height}=document.querySelector('#map').getBoundingClientRect();
    const tmp=document.createElement('canvas');tmp.width=150;tmp.height=100;
    const ctx=tmp.getContext('2d');
    ctx.drawImage(img,x+width*.19,y+height*.26,width*.62,height*.48,0,0,150,100);
    const rgba=ctx.getImageData(0,0,150,100).data;
    let n=0;
    for(let i=0;i<rgba.length;i+=4)if(rgba[i]>80&&rgba[i+1]>80&&rgba[i+2]<rgba[i+1]-9)n++;
    return n/150;
  },png.toString('base64'));
  assert.ok(pct>1,name+' lost the city ('+pct+'% warm land)');
}
const ready=p=>p.waitForSelector('html[data-ready]');
const selector=key=>/^[a-z]+$/.test(key)?'[data-do="'+key+'"]':key;
const hit=async (p,key)=>{
  const b=p.locator(selector(key)).first();
  if(await p.evaluate(()=>navigator.maxTouchPoints>0))await b.tap();else await b.click();
};
const text=(p,s)=>p.locator(s).first().innerText();
async function state(p,key){
  await p.waitForSelector(selector(key));
}
async function aim(p,k){
  const target=await p.locator('.target[data-id="'+k+'"]').boundingBox();
  assert.ok(target,'Eligible site marker missing');
  const x=target.x+target.width/2,y=target.y+target.height/2;
  if(mobile)await p.touchscreen.tap(x,y);else await p.mouse.click(x,y);
}
try{
  const p=await page(mobile?phone:desktop);
  await p.goto(url);await ready(p);
  assert.equal(await text(p,'#cityName'),starter(4).name);
  // Existing harbour users see the new town without losing their draft,
  // even when the first town edit resaves the active layout.
  const prior={...starter(1),name:'Harbour draft'},saved={...starter(0),name:'Old harbour'};
  await p.evaluate(([draft,city])=>{
    localStorage.setItem('sims.draft',JSON.stringify(draft));
    localStorage.setItem('sims.cities',JSON.stringify([city]));
  },[prior,saved]);
  await p.reload();await ready(p);
  assert.equal(await text(p,'#cityName'),starter(4).name);
  await hit(p,'#city');await hit(p,'previous');await hit(p,'confirm');
  await p.reload();await ready(p);
  assert.equal(await text(p,'#cityName'),prior.name);
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('sims.cities'))),[saved]);
  await hit(p,'#city');await hit(p,'[data-do="preset"][data-id="0"]');await hit(p,'confirm');
  await shot(p,'start');
  assert.equal(await text(p,'#connected'),'53 / 53');
  await hit(p,'#city');await p.fill('#newName','North Islands');await hit(p,'save');
  await hit(p,'#city');await hit(p,'[data-do="preset"][data-id="3"]');await hit(p,'confirm');
  assert.equal(await text(p,'#connected'),'0 / 0');
  await hit(p,'#run');assert.equal(await p.locator('[data-do="start"]').count(),0);
  await hit(p,'#modal .content [data-do="dismiss"]');
  await hit(p,'[data-kind="h"]');
  const box=await p.locator('#map').boundingBox();
  const cx=box.x+box.width*.5,cy=box.y+box.height*.45;
  if(mobile)await p.touchscreen.tap(cx,cy);else await p.mouse.click(cx,cy);
  assert.equal(await text(p,'#population'),'84');
  await hit(p,'#undo');assert.equal(await text(p,'#population'),'0');
  await hit(p,'#redo');assert.equal(await text(p,'#population'),'84');
  await hit(p,'[data-kind="r"]');
  await p.mouse.move(cx-60,cy+25);await p.mouse.down();await p.mouse.move(cx+65,cy+25,{steps:12});await p.mouse.up();
  const count=()=>p.evaluate(()=>JSON.parse(localStorage['sims.draft']).cells.split('r').length-1);
  assert.ok(await count()>=2,'Road stroke was not applied');
  await hit(p,'#undo');assert.equal(await count(),0);
  await hit(p,'#city');await hit(p,'load');await hit(p,'saved');await hit(p,'confirm');
  await p.reload();await ready(p);assert.equal(await text(p,'#cityName'),'North Islands');
  await hit(p,'#street');await state(p,'#stick');
  await p.keyboard.down('w');await p.waitForTimeout(545);await p.keyboard.up('w');await shot(p,'street',false);
  await hit(p,'#table');await shot(p,'return');
  await hit(p,'#run');await shot(p,'setup',false);await hit(p,'start');await state(p,'dispatch');
  await shot(p,'calls');
  if(mobile){
    await hit(p,'compact');await shot(p,'compact');await hit(p,'compact');
    await p.setViewportSize({width:844,height:390});await shot(p,'landscape');
    await p.setViewportSize(phone.viewport);await shot(p,'back');
  }
  await hit(p,'pause');await hit(p,'end');await hit(p,'confirm');await hit(p,'#modal [data-do="edit"]');
  await state(p,'#run');
  console.log('Editing, save/load, reload, street, exercise and resize passed.');
  await hit(p,'#invite');if(mobile)await hit(p,'host');
  await state(p,'.roomCode');
  const code=await text(p,'.roomCode');
  assert.match(code,/^[A-Z2-9]{6}$/);
  assert.ok(await p.locator('.qr canvas').isVisible());
  const q=await page(mobile?desktop:phone);
  await q.goto(url+'?room='+code);await ready(q);
  await q.fill('#player','Reef');await hit(q,'enter');
  await state(p,'[data-seat]');await p.selectOption('[data-seat]','m');
  await q.waitForFunction(()=>document.getElementById('hint').textContent.includes('Medics'));
  assert.ok(!await q.locator('#tools').isVisible());
  assert.ok(!await q.locator('#run').isVisible());
  await shot(p,'room',false);
  await hit(p,'#modal [data-do="dismiss"]');await hit(p,'#run');
  await hit(p,'[data-mode="custom"]');await hit(p,'start');await hit(p,'pause');
  await hit(p,'event');await hit(p,'[data-crew="m"]');await shot(p,'placement');
  const net=network(starter().cells);
  const site=net.targets.find(i=>net.routes.get(i)?.some(r=>r.crew==='m'&&r.route.length<6));
  await aim(p,site);await state(p,'resume');
  await hit(p,'resume');await state(q,'dispatch');
  await hit(q,'[data-do="dispatch"][data-air="false"]');
  await p.waitForFunction(()=>document.getElementById('calls')?.innerText.includes('Reef'));
  await state(p,'.travelling');
  const before=await p.locator('.travelling').boundingBox();
  await hit(p,'in');
  await shot(p,'dispatch');await shot(q,'crew');
  const after=await p.locator('.travelling').boundingBox();
  assert.ok(before&&after&&Math.hypot(before.x-after.x,before.y-after.y)>2,'Moving marker stopped');
  await p.waitForFunction(()=>document.getElementById('tally')?.innerText.includes('1/1'));
  await p.reload();await ready(p);await state(p,'resume');
  await hit(p,'end');await hit(p,'confirm');
  await state(q,'.result');await state(p,'.result');
  assert.equal(await text(q,'.result'),await text(p,'.result'));
  await shot(p,'debrief',false);
  await hit(p,'#modal [data-do="edit"]');await state(p,'#run');
  await hit(p,'#invite');await hit(p,'leave');await hit(p,'confirm');
  await state(q,'#run');
  assert.equal(await text(q,'#cityName'),starter(4).name);
  assert.equal(await text(p,'#cityName'),'North Islands');
  assert.deepEqual(errors,[]);
  console.log('PASS',safari?'WebKit':'Chromium',mobile?'phone':'desktop','director, player, assigned crew, custom call, dispatch, reload, debrief and leave.');
}finally{
  if(errors.length)console.error(errors.slice(0,4));await browser.close();
}
