import {clamp,distance} from './reach.js';

// Keep a drawing bounded even when a pointer produces hundreds of samples.
// Keep bends first. A tap is a one-point ring.
export function encode(points){
  const out=[...points];
  while(out.length>24){
    let best=Infinity,index=1;
    for(let i=1;i<out.length-1;i++){
      const a=out[i-1],b=out[i],c=out[i+1];
      const area=Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]));
      if(area<best){best=area;index=i}
    }
    out.splice(index,1);
  }
  return out.flatMap(p=>p.map(v=>Math.round(v*999)));
}
export function decode(line){
  const points=[];
  for(let i=0;i<line.length;i+=2)points.push([line[i]/1000,line[i+1]/1000]);
  return points;
}

export function gestures(canvas,pad,rig,actions){
  const pointers=new Map(),keys=new Set();
  const controller=new AbortController(),{signal}=controller;
  const stick={active:false,x:0,y:0};
  let mode='idle',origin,stroke=[],dragging=false;
  const local=e=>{
    const rect=canvas.getBoundingClientRect();
    return [e.clientX-rect.left,e.clientY-rect.top];
  };
  const gap=()=>distance(...pointers.values());
  function sample(p){
    const pos=rig.hit(...p);
    if(!pos||stroke.length&&distance(stroke.at(-1),pos)<.009)return;
    if(stroke.length>=96)stroke=decode(encode(stroke));
    stroke.push(pos);actions.preview(stroke);
  }
  canvas.onpointerdown=e=>{
    if(e.button||rig.transition)return;
    canvas.setPointerCapture(e.pointerId);
    const p=local(e);
    pointers.set(e.pointerId,p);actions.touch();
    if(pointers.size>1){
      mode='pinch';stroke=[];actions.preview(stroke);dragging=true;return;
    }
    origin=p;dragging=false;
    mode=actions.drawing()?'ink':'pan';
    if(mode==='ink')sample(p);
  };
  canvas.onpointermove=e=>{
    const prev=pointers.get(e.pointerId);if(!prev)return;
    const p=local(e),old=pointers.size===2?gap():0;
    pointers.set(e.pointerId,p);
    if(mode==='pinch'){
      if(old>0&&pointers.size===2){rig.zoom(gap()/old);actions.changed()}
      return;
    }
    if(mode==='ink'){sample(p);return}
    if(!dragging&&distance(p,origin)<4)return;
    dragging=true;rig.look(p[0]-prev[0],p[1]-prev[1]);actions.changed();
  };
  function finish(e){
    if(!pointers.delete(e.pointerId)||pointers.size)return;
    if(e.type==='pointerup'){
      if(mode==='ink'){
        sample(local(e));
        if(stroke.length)actions.submit(encode(stroke));
      }else if(!dragging&&mode==='pan')actions.tap(...local(e));
    }
    mode='idle';stroke=[];actions.preview([]);
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=finish;
  canvas.addEventListener('wheel',e=>{
    if(rig.ground)return;
    e.preventDefault();actions.touch();
    rig.zoom(Math.exp(-clamp(e.deltaY,-200,200)*.0018));actions.changed();
  },{passive:false,signal});
  canvas.oncontextmenu=e=>e.preventDefault();
  let padId=-1;
  function steer(e){
    if(e.pointerId!==padId)return;
    const r=pad.getBoundingClientRect();
    stick.x=clamp((e.clientX-r.left-r.width*.5)/(.32*r.width),-1,1);
    stick.y=clamp((r.top+r.height*.5-e.clientY)/(.32*r.height),-1,1);
    actions.changed();
  }
  function clear(){
    keys.clear();stick.x=stick.y=0;stick.active=false;padId=-1;actions.changed();
  }
  pad.onpointerdown=e=>{
    if(padId!==-1)return;
    actions.touch();pad.setPointerCapture(padId=e.pointerId);stick.active=true;steer(e);
  };
  pad.onpointermove=steer;
  pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{if(e.pointerId===padId)clear()};
  addEventListener('keydown',e=>{
    if(!rig.ground||!e.key.startsWith('Arrow')||e.target.tagName==='INPUT'||document.querySelector('dialog[open]'))return;
    e.preventDefault();keys.add(e.key);actions.touch();actions.changed();
  },{signal});
  addEventListener('keyup',e=>keys.delete(e.key),{signal});
  addEventListener('blur',clear,{signal});
  document.addEventListener('visibilitychange',clear,{signal});
  function dispose(){
    controller.abort();
    for(const node of [canvas,pad]){
      node.onpointerdown=node.onpointermove=node.onpointerup=node.onpointercancel=node.onlostpointercapture=null;
    }
    canvas.oncontextmenu=null;
    pointers.clear();clear();
  }
  return {stick,clear,dispose,step(dt){
    if(!rig.ground)return false;
    const x=stick.x+Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft'));
    const y=stick.y+Number(keys.has('ArrowUp'))-Number(keys.has('ArrowDown'));
    if(!x&&!y)return false;
    rig.move(x,y,dt);return true;
  }};
}
