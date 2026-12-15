// Capture the actual initial camera, without a browser UI or visible labels.
import {chromium,devices} from 'playwright-core';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const origin=process.argv[2]||'http://127.0.0.1:8796';
const output=process.argv[3]||'web/assets';
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--mute-audio','--enable-unsafe-swiftshader']});
try{
 const p=await browser.newPage({...devices['iPhone 13'],viewport:{width:393,height:710},deviceScaleFactor:2,serviceWorkers:'block',reducedMotion:'reduce'});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/skyport/fly.js*',async r=>{
  const resp=await r.fetch();
  const source=await resp.text();assert.ok(source.includes('function tick(now){'));
  await r.fulfill({response:resp,body:source.replace('function tick(now){','function tick(now){if(window.frozen)return;')+'\nwindow.inspectCity=()=>({world,THREE});'});
 });
 await p.goto(origin+'/ar/');
 await p.waitForSelector('#launch:enabled',{timeout:44000});
 await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{window.frozen=true;resolve()}))));
 assert.equal(await p.locator('body.mapPreview').count(),1,'expected the floating map');
 const result=await p.evaluate(()=>{
   const {world,THREE}=window.inspectCity(),{renderer}=world,src=renderer.domElement;
   world.render(5);
   const v=renderer.getViewport(new THREE.Vector4());
   const w=v.z,h=v.w;
   const a=document.createElement('canvas');a.width=w;a.height=h;
   const ctx=a.getContext('2d');
   ctx.drawImage(src,0,src.height-h,w,h,0,0,w,h);
   let l=w,r=0,t=h,b=0;
   const pixels=ctx.getImageData(0,0,w,h).data;
   for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(pixels[4*(x+y*w)+3]>5){
     l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
   }
   const card=document.createElement('canvas');card.width=r-l+1;card.height=b-t+1;
   card.getContext('2d').drawImage(a,-l,-t);
   return {src:card.toDataURL('image/webp',.82),size:[card.width,card.height]};
 });
 const bytes=Buffer.from(result.src.split(',')[1],'base64');
 console.log(result.size,bytes.length);
 assert.deepEqual(errors,[]);
 assert.ok(result.size[0]>370&&result.size[1]>220&&bytes.length>16000);
 await writeFile(output+'/marina.webp',bytes);
}finally{await browser.close()}
