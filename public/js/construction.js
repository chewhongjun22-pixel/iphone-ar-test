import {dimensions} from './finish-pixels.js';
import {sunSize} from './sun-pixels.js';
import {harbourSize,lightsSize} from './site-fields.js';

// Native asset export and collision checks consume the same generators in
// one go. The interactive build returns control between expensive layers.
export function assemble(layers){
  let next=layers.next();
  while(!next.done)next=layers.next();
  return next.value;
}

export function pauseBuild(){
  // A microtask keeps input queued. Avoid a full frame wait per layer on
  // browsers with a throttled or low refresh rate.
  // Queue a fresh task. A chain of priority-boosted scheduler.yield()
  // continuations can starve the worker's module fetches and messages.
  return globalThis.scheduler?.postTask?.(()=>{}) ?? new Promise(resolve=>setTimeout(resolve,0));
}

export async function buildInSteps(layers,pause=pauseBuild){
  let start=performance.now();
  for(let next=layers.next();;next=layers.next()){
    if(next.done)return next.value;
    if(performance.now()-start>=10){
      await pause();
      start=performance.now();
    }
  }
}

// A single link may still be busy after every other material has finished.
// A premature draw blocks input until the slow program is complete. Give
// that last program more time only if this driver has shown real progress.
export async function waitForLinks(gl,ext,programs,frame,deadline){
  let remaining=programs.length;
  while(remaining&&!gl.isContextLost()){
    const program=programs[remaining-1]?.program;
    if(!program||gl.getProgramParameter(program,ext.COMPLETION_STATUS_KHR)){
      remaining--;
      continue;
    }
    const grace=remaining===1&&programs.length>1?3000:0;
    if(await frame()>=deadline+grace)break;
  }
}

// Keep export, data-URL previews and browsers without module workers on the
// synchronous path. Missing or late textures are regenerated as needed.
export function startBake(){
  if(typeof Worker!=='function'||!/^https?:/.test(import.meta.url))return;
  let worker;
  try{
    worker=new Worker(new URL('./city-bake.js',import.meta.url),{type:'module'});
  }catch{return}
  let done,timeout,streetCells;
  const close=depth=>{
    clearTimeout(timeout);
    worker?.terminate();
    worker=null;
    done?.(depth);
  };
  const job={
    textures:undefined,
    fields:undefined,
    survey({meta,roads,buildings,sea,water}){
      const [x0,y0,x1,y1]=meta.bounds;
      streetCells=Math.ceil((x1-x0)/2)*Math.ceil((y1-y0)/2);
      try{worker?.postMessage({survey:{meta,roads,buildings,sea,water}})}catch{close()}
    },
    cancel:()=>close(),
    sun(meshes){
      if(!worker)return;
      return new Promise(resolve=>{
        done=resolve;
        // Keep the live position/index buffers attached for the GPU, picking
        // and context restoration. Only the two numeric attributes are copied.
        timeout=setTimeout(()=>close(),3000);
        try{worker.postMessage({meshes})}catch{close()}
      });
    },
  };
  worker.onerror=event=>{event.preventDefault();close()};
  worker.onmessageerror=()=>close();
  worker.onmessage=({data})=>{
    const {textures,fields,depth}=data??{};
    if(textures&&Object.entries(dimensions).every(([k,n])=>
      textures[k] instanceof Uint8Array&&textures[k].length===4*n*n)){
      job.textures=textures;
    }else if(fields&&fields.shore instanceof Uint8Array&&fields.shore.length===4*harbourSize**2
      &&fields.lights instanceof Uint8Array&&fields.lights.length===4*lightsSize**2
      &&fields.clearance instanceof Float32Array&&fields.clearance.length===streetCells){
      job.fields=fields;
    }else close(depth instanceof Uint8Array&&depth.length===sunSize*sunSize?depth:undefined);
  };
  return job;
}
