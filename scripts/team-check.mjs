// Optional Playwright regression with five independent, touch-enabled
// contexts and the C3 host. Use this only on your own Skyport deployment.
import {chromium,webkit,devices} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {open,until} from './race-check.mjs';
const origin=process.argv[2]||'http://127.0.0.1:8796';
const out=process.argv[3]||'smoke-out/team';
await mkdir(out,{recursive:true});
const names=['Bay Flyer','Bluejay','Cosmo','Dawn','Echo'];
const layouts=[[390,744],[360,640],[812,375],[375,667],[393,852]];
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:[
  '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows',
  '--enable-unsafe-swiftshader','--mute-audio'
]});
const safari=await webkit.launch();
const errors=[],pilots=[];
const listen=(page,who)=>{
  page.setDefaultTimeout(55000);
  page.on('pageerror',e=>{errors.push([who,e.message]);console.warn(who,e.message)});
  page.on('response',r=>{if(r.status()>=400)errors.push([who,r.status(),new URL(r.url()).pathname])});
  page.on('console',m=>{if(m.type()==='error')errors.push([who,m.text().slice(0,160)])});
  return page;
};
const shot=(page,name)=>page.screenshot({path:out+'/'+name+'.png'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let spectator;
const desk=listen(await browser.newPage({viewport:{width:1360,height:832}}),'C3');
let frame;
desk.on('websocket',socket=>{
  socket.on('framereceived',({payload})=>{
    const data=JSON.parse(payload);
    if(data.type==='state')frame=data;
  });
});
try{
  await desk.goto(origin+'/c3');
  await desk.locator('#link[data-link=live]').waitFor();
  await desk.waitForSelector('#status',{state:'hidden'});
  const code=await desk.locator('#code').textContent();
  assert.match(code,/^[A-Z0-9]{6}$/);
  const link=await desk.locator('#inviteCard .launch').getAttribute('href');
  assert.equal(link,origin+'/ar/?mission=race&room='+code);
  await desk.locator('#link[data-link=live]').waitFor();
  assert.equal(await desk.locator('#collapse').getAttribute('aria-expanded'),'false');
  assert.ok(await desk.locator('#panelBody').isHidden());
  // Before the first pilot arrives, only the compact Timeline control
  // belongs over the map. The course ribbon and chart wait for a heat.
  for(const selector of ['#gates','#leader','#courseHeading','#tlPlot','#playback']){
    assert.ok(await desk.locator(selector).isHidden(),selector+' should be hidden before joining');
  }
  assert.ok(await desk.locator('#tlFold').isVisible());
  assert.equal(await desk.locator('#tlFold').getAttribute('aria-expanded'),'false');
  assert.ok(await desk.evaluate(()=>document.getElementById('stage').getBoundingClientRect().height===innerHeight));
  await shot(desk,'c3-room');
  await desk.locator('#collapse').click();
  await desk.locator('#quickQR canvas').waitFor();
  await shot(desk,'c3-invite');
  await desk.locator('#collapse').click();
  await desk.locator('#share').click();
  await desk.locator('#qr canvas').waitFor();
  await desk.locator('#close').click();
  await desk.reload();
  await desk.locator('#link[data-link=live]').waitFor();
  assert.equal(await desk.locator('#code').textContent(),code);
  console.log('C3 created a private room and retained it on reload.');
  async function join(i){
    const [width,height]=layouts[i];
    const phone=listen(await (i===4?safari:browser).newPage({
      ...devices['iPhone 13'],deviceScaleFactor:1,viewport:{width,height},screen:{width,height},
      serviceWorkers:'block',reducedMotion:'reduce'
    }),names[i]);
    pilots[i]=phone;
    await phone.goto(link+'&quality=low');
    await phone.locator('#launch:enabled').waitFor();
    assert.equal(await phone.locator('#launch').innerText(),'Fly in 3D');
    await phone.locator('#friends').tap();
    await phone.locator('#racerName').fill(names[i]);
    assert.equal(await phone.locator('#racerRoom').inputValue(),code);
    await phone.locator('#useRoom').tap();
    await phone.locator('#launch').tap();
    await phone.locator('#gridPilots').getByText(names[i]+' · You').waitFor();
    await phone.locator('#gridAction').tap();
    await until(()=>frame?.players.find(p=>p.name===names[i])?.ready,'Ready from '+names[i],20000);
  }
  await join(0);
  await Promise.all([join(1),join(2)]);
  await Promise.all([join(3),join(4)]);
  await desk.locator('#start:enabled').waitFor();
  const ids=frame.players.map(p=>p.id);
  assert.equal(ids.length,5);
  assert.equal(new Set(ids).size,5);
  console.log('All five clients ready, including WebKit.');
  const last=pilots[4];
  await last.reload();
  await last.locator('#launch:enabled').waitFor();
  await last.locator('#launch').tap();
  await last.locator('#gridPilots').getByText(names[4]+' · You').waitFor();
  if(await last.locator('#gridAction').innerText()==='Ready')await last.locator('#gridAction').tap();
  await desk.locator('#start:enabled').waitFor();
  assert.deepEqual(frame.players.map(p=>p.id),ids);
  spectator=await open(origin,code,{name:'Extra'});
  assert.match(spectator.errors[0],/five/);
  await desk.locator('#status').waitFor({state:'hidden'});
  await shot(desk,'c3-grid');
  await shot(pilots[0],'pilot-grid');
  // A phone can lose its graphics surface while its socket stays healthy.
  // Everyone gets their own lane back and has to explicitly ready again.
  const lead=pilots[0];
  await lead.evaluate(()=>{
    const gl=document.querySelector('#sky').getContext('webgl2');
    window.testLoss=gl.getExtension('WEBGL_lose_context');
    if(!window.testLoss)throw Error('Graphics loss simulation unavailable');
  });
  await desk.locator('#start').click();
  await until(()=>frame?.phase==='countdown','first countdown');
  await lead.evaluate(()=>window.testLoss.loseContext());
  await lead.locator('#restoreScene[open]').waitFor();
  await until(()=>frame?.phase==='lobby'&&frame.players.every(p=>p.online&&!p.ready),'standby while connecting');
  assert.deepEqual(frame.players.map(p=>p.id),ids);
  await lead.evaluate(()=>window.testLoss.restoreContext());
  await lead.locator('#restoreScene').waitFor({state:'hidden'});
  await Promise.all(pilots.map(p=>p.locator('#gridAction').tap()));
  await desk.locator('#start:enabled').waitFor();
  console.log('Graphics interrupted during countdown. All five pilots resumed in their original lanes.');
  await desk.locator('#start').click();
  await until(()=>frame?.phase==='countdown','start by C3');
  await Promise.all(pilots.map(p=>p.locator('#right').waitFor()));
  await until(()=>frame?.phase==='racing','clock start');
  await Promise.all(pilots.map(async(page,i)=>{
    const b=await page.locator('#right').boundingBox();
    const x=b.x+b.width*.5,y=b.y+b.height*.5;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x,y-b.height*(.51-.047*i),{steps:3});
  }));
  await until(()=>frame.players.every(p=>p.speed>6),'all five moving',14000);
  const moving=frame.players.map(p=>[p.name,p.x,p.y,p.z,p.speed]);
  console.log('C3 received all five moving aircraft',moving);
  await writeFile(out+'/moving.json',JSON.stringify(frame));
  await Promise.all(pilots.map(async p=>{
    assert.equal(await p.locator('#peers .peer').count(),4);
    const hud=await p.locator('#hud.racing #banner').evaluate(el=>({
      colour:getComputedStyle(el).backgroundColor,events:getComputedStyle(el).pointerEvents,
      interactive:getComputedStyle(el.querySelector('#switchMode')).pointerEvents
    }));
    assert.deepEqual(hud,{colour:'rgba(0, 0, 0, 0)',events:'none',interactive:'auto'});
  }));
  assert.equal(await desk.locator('#collapse').getAttribute('aria-expanded'),'false');
  await shot(desk,'c3-clear');
  await desk.locator('#collapse').click();
  await desk.locator('#roster button').first().click();
  await desk.locator('#follow').click();
  await shot(pilots[0],'pilot-race');await shot(last,'webkit-race');
  await until(()=>frame.players.some(p=>p.gate>=1),'first gate',14000);
  await desk.locator('.timeline[data-state=Live] #tlPlot').waitFor();
  await shot(desk,'c3-follow');
  await desk.locator('#home').click();
  await shot(desk,'c3-race');
  await Promise.all(pilots.map(p=>p.mouse.up()));
  await until(()=>frame.players.every(p=>p.speed<.15),'all five hovering',15000);
  assert.equal(await desk.locator('#roster li').count(),5);
  await last.locator('#switchMode').tap();
  await last.locator('#play-tour').tap();
  await last.locator('#hud.touring #mapNext').waitFor();
  await until(()=>frame.players.find(p=>p.name===names[4])?.dnf,'retired pilot');
  await Promise.all(pilots.slice(0,4).map(p=>p.locator('#exit').tap()));
  await until(()=>frame.phase==='results','DNF results');
  await desk.locator('.timeline[data-state=Final]').waitFor();
  await desk.locator('#tlList').click();
  await desk.locator('#tlDrawer button[data-event$="-dnf"]').first().waitFor();
  assert.equal(await desk.locator('#tlDrawer button[data-event$="-dnf"]').count(),5);
  await desk.locator('#tlList').click();
  await desk.locator('#start').click();
  await until(()=>frame.phase==='lobby'&&frame.heat===2,'host rematch');
  assert.equal(frame.players.length,0);
  assert.deepEqual(errors,[]);
  console.log('PASS · C3 host controls, rejoin identity, five real mobile contexts, peer rendering, gate, braking, departure, next heat.');
}catch(e){
  console.error('Failure',e.message,errors.slice(0,8),frame?.players.map(p=>[p.name,p.online,p.ready,p.gate,p.speed]));
  await Promise.allSettled([shot(desk,'error-c3'),...pilots.map((p,i)=>shot(p,'error-'+i))]);
  throw e;
}finally{
  spectator?.close();
  await Promise.all([safari.close(),browser.close()]);
}
