// Capture the same physical camera on each iteration. The eight Race markers
// in the source image constrain the lens offset, bearing and inclination.
// Start the normal local Worker after npm run build:cloud, with playwright-core available.
import {chromium} from 'playwright-core';
import {strict as assert} from 'node:assert';
import {mkdir,writeFile} from 'node:fs/promises';
const origin=process.argv[2]||'http://127.0.0.1:8796',out=process.argv[3]||'smoke-out/civic';
const options=new Set(process.argv.slice(4));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--enable-unsafe-swiftshader','--mute-audio','--disable-renderer-backgrounding']});
try {
 const errors=[],results={};
 const page=await browser.newPage({viewport:{width:1703,height:1107},serviceWorkers:'block'});
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text().slice(-800))}});
 await page.route('**/ar/shot?*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8><style>*{margin:0}canvas{width:100vw;height:100vh;display:block}</style><canvas></canvas>'}));
 await page.goto(origin+'/ar/shot?adaptive=0&quality='+(options.has('low')?'low':'auto'));
 await page.evaluate(async()=>{
   const {makeScene}=await import('/c3/scene.js');
   const {PerspectiveCamera}=await import('/ar/vendor/three.module.js');
   const data=await (await fetch('/ar/data/marina.json')).json();
   const canvas=document.querySelector('canvas');
   const request=canvas.getContext.bind(canvas);
   canvas.getContext=(kind,options)=>request(kind,{...options,preserveDrawingBuffer:true});
   const begin=performance.now();
   const scene=await makeScene(canvas,{data,night:false,mobile:false});
   const ctx=canvas.getContext('webgl2');
   const setup=performance.now()-begin;
   if(ctx.getError()!==ctx.NO_ERROR)throw Error('WebGL setup failed');
   let tris=0,calls=0,vertices=0;
   for(const fn of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
     const doDraw=ctx[fn].bind(ctx);
     ctx[fn]=(...args)=>{
       calls++;const count=args[fn.includes('Elements')?1:2]*(fn.includes('Instanced')?args.at(-1):1);
       vertices+=count;if(args[0]===ctx.TRIANGLES)tris+=count/3;
       doDraw(...args)
     };
   }
   window.shoot=({position,target,lens=1393,center=[851,553],night=false,range})=>{
     const w=innerWidth,h=innerHeight,fov=360/Math.PI*Math.atan(h*.5/lens);
     const camera=new PerspectiveCamera(fov,w/h,1,13500);
     camera.position.fromArray(position);camera.lookAt(...target);
     const view={w,h,x:center[0],y:center[1],fov,range:range??Math.hypot(...position.map((v,i)=>target[i]-v)),
       position,rotation:camera.quaternion.toArray(),units:[],epoch:0,t:3,night};
     const draw=()=>{tris=calls=vertices=0;scene.draw(view);ctx.readPixels(0,0,1,1,ctx.RGBA,ctx.UNSIGNED_BYTE,new Uint8Array(4))};
     draw();
     if(ctx.getError()!==ctx.NO_ERROR)throw Error('WebGL first frame failed');
     const start=performance.now();draw();
     const ms=Math.round(performance.now()-start);
     // Read an open patch of the bay at the fixed reference pose. No GL
     // error is generated for an oversized surface covering the whole map.
     const sample=new Uint8Array(16*16*4);
     ctx.readPixels(Math.round(canvas.width*.65),Math.round(canvas.height*.39),
       16,16,ctx.RGBA,ctx.UNSIGNED_BYTE,sample);
     const colour=[0,1,2].map(i=>{
       let sum=0;
       for(let k=i;k<sample.length;k+=4)sum+=sample[k];
       return Math.round(sum/256);
     });
     return {build:Math.round(setup),ms,width:canvas.width,height:canvas.height,calls,tris,vertices,colour,error:ctx.getError()};
   };
 });
 const reference={position:[-1200.91,594.37,-1895.69],target:[-60,108,-54],center:[1006.9,564.08]};
 const frames={reference};
 if(options.has('wide'))Object.assign(frames,{
   stamford:{position:[-655.61,160.25,-987.7],target:[22.96,98.71,.10],lens:861},
   park:{position:[-1260,319,-425],target:[-552,18,-831],lens:1230},
   square:{position:[162,272,-260],target:[-330,58,-1020],lens:1030},
   river:{position:[-383,117,-128],target:[-955,44,-689],lens:1085},
   dusk:{...reference,night:true},
   barrage:{position:[772,382,71],target:[1286,14,342],lens:1349},
   pier:{position:[-530,399,830],target:[38,57,1863],lens:1423},
   suntec:{position:[-615,323,-1728],target:[-53,65,-1171],lens:1525},
   quay:{position:[126,135,-296],target:[-43,5,-518],lens:1250},
   skyline:{position:[510,271,-670],target:[-596,97,-61],lens:931}
 });
 for(const [name,pose] of Object.entries(frames)){
   const report=await page.evaluate(pose=>window.shoot(pose),pose);
   assert.equal(report.error,0);
   results[name]=report;
   console.log(name,report.calls,'draws,',report.tris,'triangles');
   await page.screenshot({path:out+'/'+name+'.png'});
 }
 await writeFile(out+'/report.json',JSON.stringify(results,null,2));
 const {calls,tris,colour}=results.reference;
 assert.ok(calls<75&&tris<620000,'Approach view exceeds the scene budget');
 assert.ok(colour[1]>65&&colour[1]<225&&colour[2]>62,'Check water coverage '+colour);
 assert.deepEqual(errors,[]);
} finally {await browser.close()}
