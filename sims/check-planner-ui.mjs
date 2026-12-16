// Exercise the town editor and both sides of an invitation with real inputs.
// node sims/check-planner-ui.mjs http://127.0.0.1:8857 smoke-out/sims/planner [webkit] [phone] [flat]
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {at,block,starter} from './client/city.js';
const {chromium,webkit,devices}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const [base='http://127.0.0.1:8857',dir='smoke-out/sims/planner',...args]=process.argv.slice(2);
const safari=args.includes('webkit'),mobile=args.includes('phone'),url=new URL('/sims/',base).href;
const flat=args.includes('flat');
const browser=safari?await webkit.launch():await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--mute-audio','--disable-renderer-backgrounding']});
const errors=[];
const phone={...devices['iPhone 13'],viewport:{width:390,height:744},deviceScaleFactor:1};
const desktop={viewport:{width:1440,height:870},deviceScaleFactor:1};
await mkdir(dir,{recursive:true});
async function page(profile) {
  const p=await browser.newPage(profile);
  if(flat)await p.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...params){
      return type.startsWith('webgl')?null:original.call(this,type,...params);
    };
  });
  p.setDefaultTimeout(12500);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,190))});
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
  return p;
}
const see=async(p,s)=>p.locator(s).first().waitFor({state:'visible'});
const shown=(p,s)=>p.locator(s).first().isVisible();
const click=async(p,s)=>{
  const b=p.locator(s).first();
  if(await p.evaluate(()=>navigator.maxTouchPoints>0))await b.tap();else await b.click();
};
const save=async(p,name)=>{
  await p.waitForTimeout(250);
  await p.screenshot({path:join(dir,name+'.png')});
};
const draft=p=>p.evaluate(()=>JSON.parse(localStorage['sims.draft']));
const ready=p=>see(p,'html[data-ready]');
async function inspect(p,x,z) {
  const {u,v}=await p.evaluate(([x,z])=>{
    const rect=document.getElementById('map').getBoundingClientRect();
    const inset=document.getElementById('tools').offsetHeight+21;
    const scale=Math.min(rect.width/23.6,Math.max(rect.height*.65,rect.height-inset)/19);
    return {u:rect.left+rect.width/2+(x-10)*scale,v:rect.top+rect.height/2-.41*inset+(z-8)*scale};
  },[x,z]);
  if(mobile)await p.touchscreen.tap(u,v);else await p.mouse.click(u,v);
}
let p;
try{
  p=await page(mobile?phone:desktop);
  const hit=s=>click(p,s),go=cmd=>hit('[data-do="'+cmd+'"]');
  const downloadSheet=async name=>{
    const event=p.waitForEvent('download');await go('sheet');
    const path=join(dir,name+'.png');await (await event).saveAs(path);
    const data=await readFile(path);
    assert.equal(data.readUInt32BE(16),2400);assert.equal(data.readUInt32BE(20),1698);
  };
  const select=async(k)=>{if(!await shown(p,'[data-kind="'+k+'"]'))await go('extra');await hit('[data-kind="'+k+'"]')};
  const panel=async()=>{if(!await shown(p,'#planner'))await hit('#planButton')};
  await p.goto(url);await ready(p);
  assert.equal(await p.locator('#cityName').innerText(),starter(4).name);
  await save(p,'start');
  if(flat){await see(p,'#axis span');assert.ok(!await shown(p,'#street'))}
  else {await hit('#street');await see(p,'#stick');await save(p,'street');await hit('#table')}
  await panel();await hit('.serialSelect[data-id="2"]');await save(p,'serial');
  if(!flat){await hit('[data-do=walkSite]');await see(p,'#stick');await save(p,'at-site');await hit('#table');await see(p,'.serialDetail')}
  await go('changeSerial');assert.equal(await p.inputValue('#level'),'6');
  await p.selectOption('#level','5');await p.selectOption('#reportWindow','45');
  await save(p,'editor');await go('keepSerial');
  assert.equal((await draft(p)).plan[1].level,5);assert.equal((await draft(p)).plan[1].window,45);
  await go('later');assert.equal((await draft(p)).plan[2].task,'comms');
  await go('earlier');assert.equal((await draft(p)).plan[1].task,'comms');
  await go('brief');await see(p,'.briefList');await save(p,'brief');await downloadSheet('briefing');await hit('#modal [data-do="dismiss"]');
  await hit('#city');await hit('[data-do="preset"][data-id="5"]');await go('confirm');
  if(mobile&&await shown(p,'#planner'))await hit('#planner [data-do="plan"]');
  if(!flat)await hit('#grid');
  await p.waitForTimeout(230);
  await select('q');await inspect(p,6,8);
  await select('r');for(let x=7;x<=10;x++)await inspect(p,x,8);
  await select('a');await inspect(p,11,8);await inspect(p,9,7);await select('a');
  const dest=at(11,8);
  assert.equal((await draft(p)).cells.slice(at(6,8),at(12,8)),'qrrrra');
  await inspect(p,11,8);await go('building');await p.selectOption('#floors','6');await p.selectOption('#turn','2');
  await go('keepBlock');assert.deepEqual(block(await draft(p),dest),{floors:6,turn:2});
  await go('here');await p.selectOption('#activity','comms');await p.selectOption('#level','4');await go('keepSerial');
  assert.equal((await draft(p)).plan[0].i,dest);
  await panel();await go('addSerial');await p.selectOption('#activity','inspect');await go('pickSite');
  await hit('.target[data-id="'+at(9,7)+'"]');await go('keepSerial');
  assert.equal((await draft(p)).plan[1].i,at(9,7));
  await save(p,'custom');
  if(mobile)await hit('#planner [data-do=plan]');
  await inspect(p,8,8);await save(p,'road-detail');await go('building');await p.selectOption('#access','1');
  assert.match(await p.locator('#impact').innerText(),/Connect by road/);
  await save(p,'closure');await go('keepStreet');
  assert.equal((await draft(p)).cells[at(8,8)],'w');
  await hit('#info [data-do=cancel]');await hit('#undo');
  assert.equal((await draft(p)).cells[at(8,8)],'r');
  await select('x');await inspect(p,8,8);await select('x');
  await hit('#run');assert.ok(!await shown(p,'[data-do=start]'));
  await save(p,'blocked');
  await hit('#modal .content [data-do=dismiss]');await hit('#undo');
  assert.equal((await draft(p)).cells[at(8,8)],'r');
  await hit('#city');
  const download=p.waitForEvent('download');await go('export');
  const file=await download,path=join(dir,'plan.sims.json');await file.saveAs(path);
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),await draft(p));
  await p.reload();await ready(p);assert.equal(await p.locator('#cityName').innerText(),starter(5).name);
  await hit('#city');await p.setInputFiles('#file',path);await go('confirm');
  console.log('PASS · block configuration, timed serials, reorder, pick, broken road, undo, export, reload and import');
  await hit('#invite');if(mobile)await go('host');
  await see(p,'.roomCode');const code=await p.locator('.roomCode').innerText();
  const q=await page(mobile?desktop:phone);await q.goto(url+'?room='+code);await ready(q);
  await q.fill('#player','Oak');await click(q,'[data-do="enter"]');
  await see(p,'.permit');await hit('.permit');await see(q,'body.building.guest');
  if(!await shown(q,'#planner'))await click(q,'#planButton');
  await see(q,'#planner [data-do=addSerial]');
  assert.ok(!await shown(q,'#undo'),'Only the director controls shared undo');
  await click(q,'.serialSelect[data-id="1"]');await click(q,'[data-do=changeSerial]');
  await q.selectOption('#reportWindow','60');await click(q,'[data-do=keepSerial]');
  await p.waitForFunction(()=>JSON.parse(localStorage['sims.draft']).plan[0].window===60);
  await save(q,'co-planning');await hit('.permit');await q.waitForSelector('body.guest:not(.building)');
  await p.selectOption('[data-seat]','q');await p.waitForFunction(()=>document.querySelector('[data-seat] option[selected]')?.value==='q');
  if(!await shown(q,'#planner'))await click(q,'#planButton');
  await click(q,'[data-do=brief]');await click(q,'[data-do=ackBrief]');
  await see(q,'[data-do=ackBrief]:disabled');await see(p,'#roster .confirmed');
  await save(p,'briefed');await hit('#modal [data-do="dismiss"]');
  await hit('#run');assert.match(await p.locator('.briefStatus').innerText(),/1 \/ 1 briefed/);await go('start');
  await see(q,'[data-do=dispatch]');await click(q,'[data-do=dispatch]');await see(p,'.travelling');
  await save(p,'dispatched');await see(q,'[data-do=checkIn]');await save(q,'report');
  await click(q,'[data-do=checkIn]');await p.waitForFunction(()=>document.querySelector('#tally')?.textContent.includes('1/2'));
  await go('end');await go('confirm');
  await see(q,'.debrief');await see(p,'.debrief');
  assert.equal(await p.locator('.debrief').innerText(),await q.locator('.debrief').innerText());
  await save(p,'review');await downloadSheet('results');await hit('#modal [data-do="edit"]');await see(p,'#run');
  await hit('#invite');await go('leave');await go('confirm');await see(q,'#run');
  assert.deepEqual(errors,[]);
  console.log('PASS · planning, grant and revoke, briefing, dispatch, floor, report, common debrief, close',safari?'WebKit':'Chromium',mobile?'phone':'desktop',flat?'2D':'3D');
}catch(e){
  if(p)await save(p,'failure').catch(()=>{});
  throw e;
}finally{
  if(errors.length)console.log(errors.slice(0,4));await browser.close();
}
