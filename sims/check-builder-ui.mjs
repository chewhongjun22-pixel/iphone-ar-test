// Walk the city editor and Crossing setup through the rendered UI.
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {at,starter} from './client/city.js';
const {chromium,webkit,devices}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const [root='http://127.0.0.1:8857',dir='smoke-out/sims-builder/ui',...args]=process.argv.slice(2);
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
  p.on('console',m=>{if(m.type()==='error'&&!testingFailure)errors.push(m.text().slice(0,140))});
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
  if(flat)await p.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...params){
      return type.startsWith('webgl')?null:original.call(this,type,...params);
    };
  });
  return p;
}
let testingFailure=false;
const p=await profile(phone?mobile:desktop);
const see=(p,sel)=>p.locator(sel).first().waitFor({state:'visible'});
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
const go=cmd=>click(p,cmd);
const draft=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('sims.draft')));
const pick=async k=>{
  const sel='[data-kind="'+k+'"]';
  if(!await p.locator(sel).isVisible())await hit(p,'#more');
  await hit(p,sel);
};
const prepare=k=>hit(p,'#defenceTools [data-effect="'+k+'"]');
const centre=(x,z)=>p.evaluate(([x,z])=>{
  const rect=document.getElementById('map').getBoundingClientRect(),inset=document.getElementById('tools').offsetHeight+21;
  const scale=Math.min(rect.width/23.6,Math.max(rect.height*.65,rect.height-inset)/19);
  return [rect.left+rect.width/2+(x-10)*scale,rect.top+rect.height/2-.41*inset+(z-8)*scale];
},[x,z]);
async function plot(x,z){
  const [u,v]=await centre(x,z);
  if(phone)await p.touchscreen.tap(u,v);else await p.mouse.click(u,v);
}
async function drag(x,z,endX,endZ){
  await p.mouse.move(...await centre(x,z));await p.mouse.down();
  await p.mouse.move(...await centre(endX,endZ),{steps:8});await p.mouse.up();
}
async function fit(){
  const issues=await p.evaluate(()=>{
    const tray=[...document.querySelectorAll('#tools button')].filter(b=>b.offsetWidth);
    const bad=[];
    for(const b of tray){
      const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      if(r.left<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5||r.top<0||
        !b.contains(document.elementFromPoint(x,y))||b.scrollWidth>b.clientWidth+2)bad.push(b.textContent);
    }
    return bad;
  });
  assert.deepEqual(issues,[],'Tray controls hidden or clipped '+JSON.stringify(issues));
}
try{
  const url=root+'/sims/?town=quay';
  if(args.includes('recovery')){
    // Interrupt one local download. The table should offer a real retry
    // and keep the original deep link even before the editor has booted.
    testingFailure=true;
    await p.route('**/v-*/city.js',r=>r.abort());
    await p.goto(url);await see(p,'#loading button');
    await shows(p,'#loading','could not load');await shot(p,'00-recovery');
    await p.unroute('**/v-*/city.js');testingFailure=false;
    await hit(p,'#loading button');
  }else await p.goto(url);
  await prompt(p,'confirm');await go('confirm');await shows(p,'#cityName','Selat Quay');
  assert.equal(new URL(p.url()).searchParams.get('town'),null);
  await p.waitForTimeout(350);await fit();await shot(p,'01-quay');
  await hit(p,'#more');await fit();await shot(p,'02-tools');await hit(p,'#more');
  if(!flat){
    const thumbs=await p.locator('#tools .model img').evaluateAll(a=>a.filter(n=>n.naturalWidth).length);
    assert.ok(thumbs>=19,'Missing model thumbnails · '+thumbs);
    await hit(p,'#grid');
  }
  await see(p,'#axis span');
  const mid=at(10,8),before=starter(7);
  await plot(10,8);await shows(p,'#info','Crossing · Gate');
  await hit(p,'#info [data-do=building]');await p.selectOption('#access','1');
  await shows(p,'#impact','later');await go('keepStreet');
  assert.equal((await draft()).cells[mid],'B');assert.equal((await draft()).defences.length,2);
  await go('undo');await hit(p,'#info [data-do=defendCity]');
  await see(p,'#defenceTools .gate[aria-pressed=true]');await go('build');
  if(!flat){
    await plot(10,8);await go('visit');await see(p,'body.walk');await shot(p,'02-street');
    await hit(p,'#table');await hit(p,'#grid');await see(p,'#axis span');
  }
  await pick('~');await drag(9,8,11,8);
  let city=await draft();
  assert.equal(city.cells.slice(mid-1,mid+2),'~~~');assert.equal(city.defences.length,2);
  await pick('b');await plot(10,8);
  assert.equal((await draft()).cells,before.cells);
  await go('undo');assert.equal((await draft()).cells[mid],'~');
  await go('redo');assert.equal((await draft()).cells[mid],'b');
  await hit(p,'#openDefence');await fit();
  await plot(10,8);await see(p,'.gate[data-plot="'+mid+'"]');
  await plot(12,8);await shows(p,'#status','clear');
  assert.equal((await draft()).defences.find(k=>k.kind==='gate').i,mid);
  await prepare('ice');await plot(6,8);
  await prepare('slow');await plot(7,8);
  await prepare('remove');await plot(7,8);
  city=await draft();assert.equal(city.defences.length,2);assert.equal(city.cells[at(7,8)],'r');
  await go('undo');await prepare('gate');
  const saved=await draft();
  assert.equal(saved.defences.find(k=>k.kind==='ice').i,at(6,8));
  assert.equal(saved.defences.find(k=>k.kind==='slow').i,at(7,8));
  await shot(p,'03-grid');await go('build');await hit(p,'#city');
  const event=p.waitForEvent('download');await go('export');
  const download=await event;
  assert.deepEqual(JSON.parse(await readFile(await download.path(),'utf8')),saved);
  await p.reload();await see(p,'html[data-ready]');
  const urls=await p.evaluate(()=>performance.getEntriesByType('resource').map(r=>new URL(r.name).pathname));
  const entry=await p.locator('script[data-entry]').getAttribute('data-entry');
  const path=new URL(entry,url).pathname.replace(/app\.js$/,'');
  assert.match(path,/^\/sims\/v-[a-f0-9]{12}\/$/);
  for(const file of urls.filter(f=>/\.(js|css|woff2)$/.test(f)&&f!=='/sims/loader.js'))
    assert.ok(file.startsWith(path),'Mixed release '+file);
  assert.equal(await p.locator('#openDefence small').innerText(),'3');
  assert.deepEqual(await draft(),saved);
  await hit(p,'#openDefence');await shot(p,'04-defence');
  await hit(p,'#defenceTools [data-do=crossing]');await prompt(p,'crossing');
  await shows(p,'.planKey','+6s');await shot(p,'05-crossing');
  await hit(p,'dialog [data-do=defendCity]');await see(p,'#buildDots');
  await hit(p,'#defenceTools [data-do=crossing]');await click(p,'runRole',1);await go('playRun');
  await see(p,'.tileButton');
  assert.equal(await p.locator('#pads .prepared').count(),3);
  assert.ok(!await p.locator('#defenceLayer').isVisible());
  await shot(p,'06-play');
  await go('end');await go('confirm');await prompt(p,'summary');await go('edit');
  await see(p,'#palette');assert.equal(await p.locator('#defenceLayer .prepared').count(),3);
  assert.deepEqual(await draft(),saved);
  await hit(p,'#city');await click(p,'preset',5);await go('confirm');
  await hit(p,'#openDefence');await shows(p,'#hint','lay a road');
  await go('build');await hit(p,'#city');
  await p.setInputFiles('#file',await download.path());await go('confirm');
  assert.deepEqual(await draft(),saved);await see(p,'#defenceLayer .gate');
  assert.deepEqual(errors,[]);
  console.log('PASS · Water, bridge, closure, three defences, undo, export, restore, Crossing setup, play and import.',args.join(' ')||'Chrome');
}catch(e){
  console.log(errors,await p.locator('#status').textContent());await shot(p,'error');throw e;
}finally{await browser.close()}
