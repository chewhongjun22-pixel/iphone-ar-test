import * as THREE from 'three';
import { createSky } from './atmosphere.js';
import { createFilm } from './film.js';
import { createStraits } from './straits.js';
import { buildCity, cityLayers } from './city.js';
import { buildLandmarks, landmarkLayers } from './landmarks.js';
import { buildInSteps, pauseBuild, startBake, waitForLinks } from './construction.js';
import { createWaterfront } from './waterfront.js';
import { daylight } from './sunlight.js';

// Water, paths and lawns are separated by decimetres. At kilometre-scale
// distances a one-metre near plane loses that separation in the depth buffer.
// Only move it out when the eye is safely above the tallest roof. The map
// tour manages its own near plane so close-up orbit shots remain possible.
export function flightNear(altitude) {
  return Math.min(24,Math.max(1,(altitude-315)*.04));
}

// URL controls work in the C3 view and pilot simulator, including offline.
// ?stats shows the last second of frame intervals and all render passes.
// ?quality=low caps DPR at 1 and skips planar reflections. ?quality=high
// starts with reflections. &adaptive=0 locks the preset for comparisons.
// Browsers do not report an iPhone thermal state. Respond to sustained
// frame pressure regardless of whether it comes from heat, power or load.
export function renderBudget({mirrors=false, adaptive=true, mobile=false}={}) {
  const scales=mirrors ? [1,1,.89,.79,.70] : [1,.89,.79,.70];
  let level=0,slow=0,fast=0;
  const budget={
    get scale(){return scales[level]},
    get mirror(){return mirrors&&level===0},
    get economy(){return level>0},
    record(ms){
      if(!adaptive)return;
      // Each sample represents about a second. Two poor windows reduce
      // load. Recovery requires eight consecutive comfortable windows.
      // Allow a stable 30 Hz phone display, but shed load before the
      // controls spend multiple seconds below 29 frames per second.
      slow=ms>(mobile?34.5:32)?slow+1:0;
      fast=ms<21?fast+1:0;
      if(slow>=2 || ms>74) {
        level=Math.min(level+1,scales.length-1);slow=0;
      } else if(fast>=8){
        level=Math.max(level-1,0);fast=0;
      }
    }
  };
  return budget;
}

export function graphicsProfile(name,{mobile=false,saveData=false,cores=6,memory=8,adaptive=true}={}) {
  const locked=name==='high',limited=name==='low'||(!locked&&(saveData||memory<=4||cores<=2));
  // Changing the full-frame colour grade and the water pass while flying
  // looks like an exposure flash. On handhelds reserve both for Ultra.
  const mirrors=locked||(!limited&&!mobile);
  const budget=renderBudget({mirrors,mobile,adaptive:adaptive&&!locked});
  return {
    name,limited,budget,
    ratio(w,h,density=1,split=false){
      // Supersample low-DPI desktop screens. Total backing-buffer area
      // remains bounded, even with a Retina panel or both views visible.
      const pixels=locked?4750000:limited?1250000:mobile?1920000:3050000;
      const native=locked?Math.max(1.6,Math.min(2,density)):
        limited?1:mobile?Math.min(2,density):Math.min(1.8,Math.max(1.23,density));
      const limit=Math.sqrt(pixels*(split?.55:1)/Math.max(1,w*h));
      return Math.max(.48,Math.min(native,limit)*budget.scale);
    }
  };
}

function frameMonitor(enabled,budget,renderer) {
  let last=null,elapsed=0,draws=0,triangles=0;
  const samples=[];
  const badge=enabled?document.createElement('div'):null;
  if(badge) {
    badge.setAttribute('aria-hidden','true');
    badge.style.cssText='position:fixed;pointer-events:none;user-select:none;z-index:9999;bottom:max(5px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);padding:4px 8px;border-radius:5px;background:#061223de;color:#cde7ed;font:11px/1.4 ui-monospace,monospace;font-variant-numeric:tabular-nums;text-align:center;width:max-content;max-width:94vw';
    badge.textContent='Sampling frames…';
    document.body.appendChild(badge);
    renderer.info.autoReset=false;
  }
  function reset(){elapsed=draws=triangles=0;samples.length=0}
  function begin(idle){
    const now=performance.now();
    const ms=last===null?0:now-last;
    last=now;
    if(badge)renderer.info.reset(); // aggregate mirror and main render
    if(idle||ms<=0||ms>1500||document.hidden){reset();return false}
    samples.push(ms);
    elapsed+=ms;
    return true;
  }
  function end(reflectionEnabled,ratio){
    if(badge) {
      draws+=renderer.info.render.calls;
      triangles+=renderer.info.render.triangles;
    }
    if(elapsed<1000 || samples.length<3)return;
    const n=samples.length,mean=elapsed/n;
    if(badge){
      const p95=samples.sort((a,b)=>a-b)[Math.ceil(n*.95)-1];
      badge.textContent=[
        Math.round(1000/mean)+' fps', mean.toFixed(1)+' ms', 'p95 '+p95.toFixed(1)+' ms',
        Math.round(draws/n)+' draws', Math.round(triangles/n/1000)+'k tris',
        ratio.toFixed(2)+'× DPR',reflectionEnabled?'mirror on':'mirror off'
      ].join(' · ');
    }
    budget.record(mean);
    reset();
  }
  return {begin,end,dispose(){badge?.remove();renderer.info.autoReset=true}};
}

export async function createWorld(canvas,{mobile=false,tabletop=false,night=true,prewarm=false,mapData,fixedSurface=false,onStage}={}) {
  const data=mapData??await (await fetch('./data/marina.json')).json();
  onStage?.(2,'Building the skyline');
  const yieldFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const renderer=new THREE.WebGLRenderer({canvas,alpha:tabletop,antialias:true,powerPreference:'high-performance'});
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(48,1,1,13500);
  const bake=prewarm?startBake():undefined;
  const sun=new THREE.DirectionalLight(), rim=new THREE.DirectionalLight(0xc8e2ff,0.75), ambient=new THREE.HemisphereLight(0xaed6ff,0x716f91,1.3);
  sun.position.set(-1000,650,-620);
  rim.position.set(900,460,250);
  scene.add(sun,ambient,rim);
  const gl=renderer.getContext();
  const ext=prewarm&&gl.getExtension?.('KHR_parallel_shader_compile');
  scene.fog=new THREE.Fog(night?0x786886:0xb0d6ec,670,3750);
  // The window program covers every facade in the city. Give it a head
  // start on parallel drivers while we triangulate the district. Only the
  // material and its light/fog layout matter for linking. Nothing is drawn.
  function warmWindows(walls){
    const shell=new THREE.Mesh(undefined,night?walls.dark:walls.day);
    renderer.compile(shell,camera,scene);
    gl.flush();
    shell.geometry.dispose();
  }
  let city,landmarks;
  try{
    city=prewarm?await buildInSteps(cityLayers(data,bake,ext?warmWindows:undefined)):buildCity(data);
    onStage?.(3,'Placing landmarks');
    if(prewarm)await yieldFrame();
    landmarks=prewarm?await buildInSteps(landmarkLayers(data,city.field,bake?.textures))
      :buildLandmarks(data,city.field);
  }catch(error){
    bake?.cancel();
    throw error;
  }
  if(night)bake?.cancel();
  const lightDistrict=daylight(city,landmarks,night?undefined:bake?.sun);
  if(prewarm)await pauseBuild();
  city.addGrove?.(landmarks.group.userData.grovePlan);
  scene.add(city.group,landmarks.group);
  city.setSolid(true);
  if(prewarm)await pauseBuild();
  onStage?.(4,'Drawing the waterfront');
  const waterfront=createWaterfront(scene,city,data);
  if(prewarm)await yieldFrame();
  const sky=createSky();scene.add(sky);
  const straits=createStraits(city.bounds,sky.material.uniforms.night,city.fog,city.group.getObjectByName('Bay canopy'));
  scene.add(straits);
  if(prewarm)await pauseBuild();
  let onTable=false;
  function setTable(active) {
    onTable=active;
    sky.visible=!active;
    straits.visible=!active;
    scene.background=active?null:scene.fog.color;
    scene.fog.near=active?14000:670;
    scene.fog.far=active?20000:3750;
    city.setSolid(!active);
    city.setPlinth(active?18:.42);
    const frame=city.group.getObjectByName('frame');
    if(frame)frame.visible=active;
    // Looking at a whole district from kilometres out, a one metre near
    // plane makes the quays, roads and water fight for the same depth.
    camera.near=active?24:1;
    camera.far=active?24000:13500;
    camera.updateProjectionMatrix();
  }
  function setNight(n,deferSun=false){
    if(!deferSun)lightDistrict(n);
    city.setStyle(n?'holo':'day');landmarks.setNight(n);
    waterfront.setNight(n);
    sun.position.set(-1000,n?292:650,-620);
    sun.color.set(n?0xffaf77:0xffeed6);sun.intensity=n?1.54:2.28;
    ambient.color.set(n?0xa2beff:0xbfe4ff);ambient.groundColor.set(n?0x986784:0x9aa5ba);
    ambient.intensity=n?1.06:1.83;
    rim.color.set(n?0x8ebdff:0xc8e2ff);rim.intensity=n?.72:.6;
    sky.material.uniforms.night.value=+n;
    scene.fog.color.setHex(n?0x786886:0xb0d6ec);
    setTable(onTable);
  }
  setNight(night,prewarm);
  async function prepareView(){
    // Only link visible meshes. Hidden pilots, gates and lights can wait.
    // This temporary list references the meshes without reparenting them.
    const visible=new THREE.Group();
    scene.traverseVisible(o=>{
      if(o.isMesh||o.isPoints||o.isLine||o.isSprite)visible.children.push(o);
    });
    // A fence can signal while a parallel shader link is still outstanding.
    // Use the completion hint where available to keep the first draw from
    // blocking input. Bound both paths for drivers that require a real draw.
    if(prewarm)await pauseBuild();
    renderer.compile(visible,camera,scene);
    const batch=ext?renderer.info.programs.slice():null;
    const fence=ext?null:gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    const deadline=performance.now()+1000;
    gl.flush();
    try{
      lightDistrict(night,await lightDistrict.pending);
      if(batch)await waitForLinks(gl,ext,batch,yieldFrame,deadline);
      while(fence&&gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED){
        if(await yieldFrame()>=deadline)break;
      }
    }finally{
      if(fence)gl.deleteSync(fence);
    }
  }
  const query=new URLSearchParams(location.search);
  const requested=query.get('quality');
  const handheld=mobile||matchMedia('(pointer:coarse)').matches;
  const options={mobile:handheld,saveData:!!navigator.connection?.saveData,
    memory:navigator.deviceMemory,cores:navigator.hardwareConcurrency,adaptive:query.get('adaptive')!=='0'};
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let profile,budget,monitor,mirror=null,film=null;
  let width,height,ratio,last=0,waterTime=0,renderHeight,effectiveRatio;
  const stableSurface=fixedSurface||(handheld&&tabletop);
  // Safari can stop presenting a live WebGL canvas after a backing store
  // resize, even with a healthy context. Allocate once. At reduced quality
  // render into the lower left of that same buffer and fit just that region
  // to the display. CSS layout (and therefore pointer coordinates) stays put.
  function fitSurface(w,h,nextRatio){
    if(!stableSurface){
      renderer.setDrawingBufferSize(w,h,nextRatio);
      renderHeight=canvas.height;
      return nextRatio;
    }
    if(width===undefined){
      // A bounded square leaves room for either orientation. Only the
      // active rectangle is shaded. Keep the low-memory preset bounded too.
      const cap=profile.name==='high'?1920:profile.limited?1024:handheld?1280:1728;
      const side=Math.min(cap,Math.ceil(Math.max(w,h)*nextRatio));
      renderer.setDrawingBufferSize(side,side,1);
      canvas.style.transformOrigin='bottom left';
    }
    // The film pass samples the whole surface. With a CSS-sized
    // canvas the camera aspect, not the buffer shape, sets the projection.
    const full=profile.name==='high'||budget.mirror;
    const rw=full?canvas.width:Math.min(canvas.width,Math.max(1,Math.round(w*nextRatio)));
    renderHeight=full?canvas.height:Math.min(canvas.height,Math.max(1,Math.round(h*nextRatio)));
    renderer.setViewport(0,0,rw,renderHeight);
    canvas.style.transform=full?'none':'scale('+canvas.width/rw+','+canvas.height/renderHeight+')';
    return Math.sqrt(rw*renderHeight/(w*h));
  }
  function setQuality(name){
    if(!['high','auto','low'].includes(name))name='auto';
    if(name===profile?.name)return;
    monitor?.dispose();
    profile=graphicsProfile(name,options);budget=profile.budget;
    // Auto and Ultra can have the same DPR but use different viewports.
    ratio=undefined;
    monitor=frameMonitor(query.has('stats'),budget,renderer);
  }
  function invalidateSurface(){
    // Release render targets before Three rebuilds the context. Disposing
    // stale handles afterwards can invalidate the first recovered frame.
    ratio=undefined;
    mirror?.dispose();mirror=null;
    film?.dispose();film=null;
  }
  setQuality(globalThis.skyportQuality||requested);
  function render(t,idle=false){
    // Context loss is immediate, but the browser delivers its event in a
    // later task. Three may still try to read a shader log in that gap.
    // Do not let that one failed draw kill the animation loop for good.
    const gl=renderer.getContext();
    if(gl.isContextLost())return;
    try{ draw(t,idle) }
    catch(error){ if(!gl.isContextLost())throw error }
  }
  function draw(t,idle){
    if(globalThis.skyportQuality&&profile.name!==globalThis.skyportQuality)setQuality(globalThis.skyportQuality);
    if(!onTable){
      const near=flightNear(camera.position.y);
      if(camera.near!==near){camera.near=near;camera.updateProjectionMatrix()}
    }
    const sampled=monitor.begin(idle);
    if(budget.mirror&&!onTable&&!mirror)mirror=city.installReflections(renderer,scene,camera);
    else if((onTable||!budget.mirror)&&mirror){mirror.dispose();mirror=null}
    const w=canvas.clientWidth||innerWidth,h=canvas.clientHeight||innerHeight;
    const nextRatio=profile.ratio(w,h,devicePixelRatio,globalThis.deskSplit);
    if(width!==w||height!==h||ratio!==nextRatio){
      effectiveRatio=fitSurface(w,h,nextRatio);
      width=w;height=h;ratio=nextRatio;
      camera.aspect=w/h;camera.updateProjectionMatrix();
    }
    sky.position.copy(camera.position);
    sky.material.uniforms.seconds.value=reduced.matches?0:t;
    const dt= Math.min(.1,Math.max(0,t-last)); last=t;
    landmarks.update(t,dt);
    city.setEconomy(profile.limited||budget.economy);
    waterfront.update(reduced.matches?0:t,profile.limited||budget.economy);
    // Keep the wave phase continuous across film cuts and app switching.
    if(!onTable&&!reduced.matches)waterTime+=dt;
    city.update(t,renderHeight*.5*camera.projectionMatrix.elements[5],scene.fog,camera,waterTime);
    mirror?.capture();
    renderer.render(scene,camera);
    if(!onTable&&budget.mirror&&!query.has('nofilm')&&renderer.copyFramebufferToTexture){
      film??=createFilm(renderer);
      film.apply(sky.material.uniforms.night.value,!!camera.userData.closeup);
    }else if(film) {film.dispose();film=null}
    if(sampled)monitor.end(!!mirror,effectiveRatio);
  }
  function release(){invalidateSurface();monitor.dispose();waterfront.dispose();city.sunHeight.value?.dispose()}
  return {renderer,scene,camera,city,landmarks,field:city.field,render,prepareView,setNight,setTable,setQuality,invalidateSurface,release,data};
}
