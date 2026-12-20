// C3 layout, pointer and keyboard checks against the running Worker.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright-core';
import {mkdir,writeFile} from 'node:fs/promises';
import {raceGates} from '../public/js/race.js';
const root=process.argv[2]||'http://127.0.0.1:8796', out=process.argv[3]||'smoke-out/course';
const web=process.argv.includes('webkit'),phone=process.argv.includes('phone');
await mkdir(out,{recursive:true});
const browser=web?await webkit.launch():await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--enable-unsafe-swiftshader','--mute-audio','--disable-renderer-backgrounding']});
const issues=[],report=[];
try{
 const profile=phone?{...devices['iPhone 13'],viewport:{width:390,height:744},deviceScaleFactor:2}:
   {viewport:{width:1703,height:1107},deviceScaleFactor:1};
 const p=await browser.newPage({...profile,serviceWorkers:'block',reducedMotion:'reduce'});
 // Record the ranges actually submitted for 3D drawing. A course can
 // still be visible while its camera quietly zooms during a pure turn.
 await p.addInitScript(()=>{
   Object.defineProperty(navigator,'share',{value:async data=>{window.pilotInvitation=data},configurable:true});
   Object.defineProperty(navigator,'canShare',{value:()=>true,configurable:true});
   const send=Worker.prototype.postMessage;
   window.orbitViews=[];
   Worker.prototype.postMessage=function(view,...rest){
     if(Number.isFinite(view?.range)&&Array.isArray(view.position)){
       const [x,y,z,w]=view.rotation;
       window.orbitViews.push({range:view.range,
         yaw:Math.atan2(2*(x*z+w*y),1-2*(x*x+y*y)),elevation:Math.asin(2*(y*z-w*x))});
     }
     return send.call(this,view,...rest);
   };
 });
 p.setDefaultTimeout(48000);
 p.on('pageerror',e=>issues.push(e.message));
 p.on('console',e=>{if(e.type()==='error')issues.push(e.text().slice(0,400))});
 // Check what actually reached the screen. A healthy WebGL context, a
 // moving course and a visible canvas can coexist with a blank backing.
 const save=async name=>{
   const bytes=await p.screenshot({path:out+'/'+name+'.png'});
   if(name.endsWith('-open'))return;
   const coverage=await p.evaluate(async encoded=>{
     const photo=new Image();
     photo.src='data:image/png;base64,'+encoded;
     await photo.decode();
     const sample=document.createElement('canvas');
     sample.width=96;sample.height=64;
     const ctx=sample.getContext('2d');
     // Exclude all edge controls, the sky and the heat panel.
     ctx.drawImage(photo,photo.width*.19,photo.height*.36,photo.width*.65,photo.height*.4,0,0,96,64);
     const rgba=ctx.getImageData(0,0,96,64).data;
     // The empty surface has one flat colour. Coarsely bin the pixels
     // so a one-level colour shift on WebKit cannot hide a missing map.
     const bins=new Uint16Array(4096);
     for(let i=0;i<rgba.length;i+=4){
       const colour=(rgba[i]>>4)*256+(rgba[i+1]>>4)*16+(rgba[i+2]>>4);
       bins[colour]++;
     }
     return 1-Math.max(...bins)/(96*64);
   },bytes.toString('base64'));
   assert.ok(coverage>.30,'Empty 3D surface in '+name+' (coverage '+coverage.toFixed(3)+')');
 };
 const path=()=>p.locator('#course polyline').first().getAttribute('points');
 const settle=async()=>{
   let a=await path();
   for(let j=0;j<18;j++){
     await p.waitForTimeout(230);
     const b=await path();
     if(a&&b===a)return;
     a=b;
   }
   throw Error('The course never stopped moving');
 };
 const click=id=>phone?p.locator('#'+id).tap():p.locator('#'+id).click();
 await p.goto(root+'/c3');
 await p.locator('#link[data-link=live]').waitFor();
 await p.locator('#stage[data-layer="3d"]').waitFor();
 await p.evaluate(()=>document.fonts.ready);await settle();
 assert.equal(await p.locator('#collapse').getAttribute('aria-expanded'),'true');
 await p.locator('#quickQR canvas').waitFor();
 await save('invitation-open');
 await click('share');await click('shareLink');
 assert.equal(await p.evaluate(()=>window.pilotInvitation.url),await p.locator('#invite .launch').getAttribute('href'));
 await click('close');await click('room');
 await p.locator('#openRoom button[type=submit]').click();
 assert.ok(await p.locator('#roomError').isVisible());
 await p.locator('#roomCode').fill('abc123');
 assert.ok(await p.locator('#roomError').isHidden());
 await click('close');
 await click('collapse');await settle();
 console.log('3D renderer',await p.locator('#stage').getAttribute('data-renderer'));
 const layouts=phone?[['portrait',390,744],['turn',844,390],['back',390,744]]:[['desktop',1703,1107],['tall',1024,1060],['notebook',1072,640],['SE',320,568],['iPhone',390,744],['landscape',844,390],['short',568,320],['mini',360,640],['tablet',768,1024]];
 for(const [name,width,height] of layouts){
   await p.setViewportSize({width,height});
   await click('home');await settle();
   const info=await p.evaluate(()=>{
     const get=q=>document.querySelector(q);
     const rect=q=>get(q).getBoundingClientRect();
     const header=rect('header'),panel=rect('#panel');
     const collisions=[];
     const tabs=rect('.games'),room=rect('#room'),share=rect('#share');
     for(const box of [room,share]){
       if(Math.abs(box.top-tabs.top)>.6||Math.abs(box.bottom-tabs.bottom)>.6)collisions.push('header alignment');
     }
     if(Math.abs(share.right-rect('nav.panel').right)>.6)collisions.push('toolbar alignment');
     if(Math.abs(rect('#raceTab').top-rect('#bayTab').top)>.6)collisions.push('tab alignment');
     const tops=[...document.querySelectorAll('header a,header button,#collapse,nav button')].filter(n=>n.offsetWidth);
     for(const n of tops){
       const box=n.getBoundingClientRect();
       const at=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
       if(box.left<-.1||box.top<0||box.right>innerWidth+.5||box.bottom>innerHeight||!n.contains(at))collisions.push(n.id);
     }
     const gates=[...document.querySelectorAll('#course circle')].map(n=>{
       const r=n.getBoundingClientRect(), hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
       return [Math.round(r.x),Math.round(r.y),hit?.id||hit?.tagName||'outside'];
     });
     return {width:innerWidth,height:innerHeight,stage:rect('#stage').height,bar:getComputedStyle(get('header')).backgroundColor,
       background:getComputedStyle(get('#panel')).backgroundColor,collapsed:get('#collapse').getAttribute('aria-expanded'),
       panel:[panel.width,panel.height],collisions,gates,top:header.height};
   });
   report.push(info);console.log(name,info.panel,info.collisions,info.gates.filter(v=>v[2]!=='bay'));
   await save(name);
   if(name==='SE'){
     const drag=async(x,y,endX,endY)=>{
       await p.mouse.move(x,y);await p.mouse.down();
       await p.mouse.move(endX,endY,{steps:8});await p.mouse.up();await settle();
     };
     await drag(140,85,140,480);
     const upper=await path();
     await drag(140,400,140,376);
     assert.notEqual(await path(),upper,'portrait orbit stuck at maximum tilt');
     await click('home');await settle();
     for(let n=0;n<3;n++)await p.keyboard.press('-');
     await settle();await drag(166,307,64,142);
     const discs=await p.locator('#course circle').evaluateAll(els=>els.map(el=>{
       const r=el.getBoundingClientRect();
       return {x:r.x+r.width/2,y:r.y+r.height/2,r:r.width/2+1};
     }));
     for(const [i,a] of discs.entries()){
       assert.ok(a.r>1);
       for(const b of discs.slice(i+1))assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>a.r+b.r,'overlapping gates at shallow zoom');
     }
     await save('shallow');await click('home');await settle();
   }
   if(phone){
     const before=await path();
     const surface=p.locator('#bay');
     await surface.dispatchEvent('wheel',{deltaY:-97,bubbles:true});
     await p.waitForFunction(prev=>document.querySelector('#course polyline').getAttribute('points')!==prev,before);
     await click('home');await settle();
     await click('flat');await settle();await save(name+'-flat');
     await click('flat');await settle();
   }
   if(name==='desktop'){
     const before=await path();
     await p.evaluate(()=>{window.orbitViews=window.orbitViews.slice(-1)});
     assert.equal(await p.evaluate(()=>document.elementFromPoint(innerWidth*.55,32)?.id),'bay');
     await p.mouse.move(940,32);await p.mouse.down();await p.mouse.move(790,92,{steps:6});await p.mouse.up();
     await p.waitForFunction(prev=>document.querySelector('#course polyline').getAttribute('points')!==prev,before);
     if(await p.locator('#stage').getAttribute('data-renderer')==='worker'){
       await settle();
       const views=await p.evaluate(()=>window.orbitViews);
       const distances=views.map(v=>v.range);
       assert.ok(distances.length>1);
       assert.ok(Math.max(...distances)-Math.min(...distances)<.01,'orbit changed race zoom');
       const angle=views.at(-1).yaw-views[0].yaw;
       assert.ok(Math.abs(Math.atan2(Math.sin(angle),Math.cos(angle))-.9)<.001,'left pull reversed');
       assert.ok(Math.abs(views.at(-1).elevation-views[0].elevation-.3)<.001,'down pull should show more roof');
     }
     await click('home');await settle();
     await p.mouse.move(1160,570);await p.mouse.down();await p.mouse.move(1157,491,{steps:10});await p.mouse.up();
     await p.mouse.wheel(0,120);await p.mouse.wheel(0,120);await settle();
     await save('north');
     await click('night');await p.waitForTimeout(1450);await save('north-dusk');await click('night');
     await click('flat');await settle();await save('top');await click('flat');
     await click('broadcast');await p.locator('#standings').waitFor();await save('projector');
     await p.keyboard.press('Escape');await p.locator('#panel').waitFor();
   }
   await click('collapse');await p.locator('#quickQR canvas').waitFor();await settle();
   const scan=await p.locator('#quickQR canvas').evaluate(el=>{
     const qr=el.getBoundingClientRect(),panel=document.getElementById('panel').getBoundingClientRect();
     return qr.width>=90&&qr.top>=panel.top&&qr.bottom<=panel.bottom&&el===document.elementFromPoint(qr.x+qr.width/2,qr.y+qr.height/2);
   });
   assert.ok(scan,'QR obstructed at '+name);
   await save(name+'-open');
   assert.equal(await p.locator('#collapse').getAttribute('aria-expanded'),'true');
   await p.locator('#collapse').focus();
   await p.keyboard.press('Enter');await p.locator('#panelBody').waitFor({state:'hidden'});
   await click('share');await p.locator('#qr canvas').waitFor();
   await p.keyboard.press('Escape');await p.locator('#modal').waitFor({state:'hidden'});
 }
 await writeFile(out+'/layout.json',JSON.stringify(report,null,2));
 for(const it of report){
    assert.equal(it.stage,it.height);
    assert.equal(it.collapsed,'false');
    assert.equal(it.bar,'rgba(0, 0, 0, 0)');
    assert.equal(it.background,'rgba(0, 0, 0, 0)');
    assert.deepEqual(it.collisions,[]);
    assert.equal(it.gates.length,raceGates.length+1);
    assert.deepEqual(it.gates.filter(gate=>gate[2]!=='bay'),[]);
    for(const [i,[x,y]] of it.gates.entries())for(const [a,b] of it.gates.slice(i+1)){
      assert.ok(Math.hypot(x-a,y-b)>=(it.width<670||it.height<415?21:26),'overlapping markers at '+it.width+'×'+it.height);
    }
 }
 assert.deepEqual(issues,[]);
 console.log('PASS',report.length,'layouts, rendered terrain, transparent controls, full-height course, invitation, keyboard access, '+(phone?'rotation':'orbit, projector, dusk'));
}finally{
 if(issues.length)console.error(issues);
 await browser.close();
}
