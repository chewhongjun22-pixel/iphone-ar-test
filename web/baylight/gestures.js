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

// Choose a visible path in screen pixels, including after rotation and
// pinch zoom. A label is always unambiguous. A small amount of hysteresis
// near the boundary avoids alternating lanes under a stationary thumb.
export function dropTarget(x,y,centers,routes,radius,previous,build=false){
  let best=radius,lane,pad;
  for(let i=0;i<centers.length;i++){
    const p=centers[i];
    if(!p)continue;
    if(Math.abs(x-p.x)<=p.width/2&&Math.abs(y-p.y)<=p.height/2)return {lane:i};
    const d=Math.min(Math.hypot(x-p.x,y-p.y),p.visible?Math.hypot(x-p.ax,y-p.ay):Infinity);
    if(d<best){best=d;lane=i}
  }
  if(best<=12)return {lane};
  for(let i=0;i<routes.length;i++){
    const path=routes[i];
    for(let j=0;j<path.length;j++){
      const [px,py]=path[j];
      const d=Math.hypot(x-px,y-py)-(previous?.lane===i?4:0);
      if(d>=best)continue;
      best=d;lane=i;
      if(!build)continue;
      const f=j/(path.length-1);
      const hold=previous?.lane===i?previous.pad:undefined;
      pad=f<.39+(hold===0?.045:hold===1?-.045:0)?0:
        f>.67+(hold===2?-.045:hold===1?.045:0)?2:1;
    }
  }
  if(lane!==undefined)return {lane,pad};
}

// Distribute each drag sample over two sample intervals. Overlapping linear
// ramps add up to constant speed during a steady drag, even on a 144 Hz
// display receiving 25 Hz pointer events. Each delta is consumed exactly
// once, including the last few pixels after the pointer lifts.
export function lookMotion(look){
  const pending=[];
  let previous;
  function add(x,y,at){
    const gap=at-previous;
    previous=at;
    const span=gap>0&&gap<100?clamp(gap,12,40):16;
    pending.push({x,y,at,span,used:0});
  }
  function step(now){
    if(!pending.length)return false;
    let dx=0,dy=0;
    for(let i=pending.length-1;i>=0;i--){
      const p=pending[i],t=clamp((now-p.at)/p.span,0,2);
      // A synchronous resize can run a little ahead of the next RAF time.
      const consumed=Math.max(p.used,t<1?t*t*.5:1-(2-t)**2*.5);
      dx+=p.x*(consumed-p.used);dy+=p.y*(consumed-p.used);
      p.used=consumed;
      if(t===2)pending.splice(i,1);
    }
    if(dx||dy)look(dx,dy);
    return true;
  }
  function clear(){pending.length=0;previous=undefined}
  return {add,step,clear,get active(){return !!pending.length}};
}

export function gestures(canvas,pad,rig,actions){
  const pointers=new Map(),keys=new Set();
  const controller=new AbortController(),{signal}=controller;
  const stick={active:false,x:0,y:0};
  const turn=lookMotion(rig.look);
  let mode='idle',origin,stroke=[],dragging=false;
  const local=e=>{
    const rect=canvas.getBoundingClientRect();
    return [e.clientX-rect.left,e.clientY-rect.top];
  };
  const flags=[...canvas.parentElement.querySelectorAll('.beacon')];
  let threshold=0,pressed=-1,unit;
  function sample(p){
    const pos=rig.hit(...p);
    if(!pos||stroke.length&&distance(stroke.at(-1),pos)<.009)return;
    if(stroke.length>=96)stroke=decode(encode(stroke));
    stroke.push(pos);actions.preview(stroke);
  }
  function begin(e){
    if((e.button!==0&&e.button!==2)||rig.transition||document.body.classList.contains('deploying'))return;
    const p=local(e);
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,p);actions.touch();
    if(pointers.size>1){
      mode='pinch';stroke=[];actions.preview(stroke);dragging=true;return;
    }
    origin=p;dragging=false;
    threshold=e.pointerType==='touch'?9:4;
    pressed=flags.indexOf(e.currentTarget);
    // The selected piece can move a thumb's width before the tap ends.
    // Remember it on contact, but never activate a drag or an old piece.
    unit=pressed<0&&!rig.ground&&!actions.drawing()?actions.unitAt(...p):null;
    mode=actions.drawing()?'ink':rig.close&&!e.shiftKey&&!e.button?'slide':'pan';
    if(mode==='ink')sample(p);
  }
  canvas.onpointerdown=begin;
  for(const flag of flags)flag.addEventListener('pointerdown',begin,{signal});
  function pair(){
    const [[x,y],[u,v]]=pointers.values();
    return {mid:[(x+u)/2,(y+v)/2],dist:Math.hypot(x-u,y-v),angle:Math.atan2(y-v,x-u)};
  }
  function move(e){
    const prev=pointers.get(e.pointerId);if(!prev)return;
    const p=local(e),old=pointers.size===2?pair():null;
    pointers.set(e.pointerId,p);
    if(mode==='pinch'){
      if(old&&old.dist>14&&!rig.ground){
        const next=pair();
        if(next.dist>14){
          rig.grab(old.mid,next.mid,next.dist/old.dist,next.angle-old.angle);
          actions.changed();
        }
      }
      return;
    }
    if(mode==='ink'){sample(p);return}
    let from=prev;
    if(!dragging){
      const d=distance(p,origin);
      if(d<threshold)return;
      from=origin.map((a,j)=>a+(p[j]-a)*threshold/d);
      dragging=true;
    }
    // A single drag steers the camera. Bring the point ahead back to the
    // drag origin on a close table, and reverse both orbit and look deltas.
    // Two-finger gestures and drawing still track the contact points.
    if(mode==='slide')rig.grab(p,from);
    else if(rig.ground)turn.add(from[0]-p[0],from[1]-p[1],performance.now());
    else rig.look(from[0]-p[0],from[1]-p[1]);
    actions.changed();
  };
  function finish(e){
    if(!pointers.delete(e.pointerId))return;
    if(e.type!=='pointerup')turn.clear();
    if(pointers.size){
      if(pointers.size===1)mode=rig.close?'slide':'pan';
      return;
    }
    if(e.type==='pointerup'){
      if(mode==='ink'){
        sample(local(e));
        if(stroke.length)actions.submit(encode(stroke));
      }else if(!dragging&&distance(local(e),origin)<threshold){
        if(pressed>=0)actions.choose(pressed);
        else actions.tap(...local(e),unit);
      }
    }
    mode='idle';stroke=[];actions.preview([]);
  }
  // WebKit can deliver a tap's pointerup to a label inside the button
  // even after reporting capture on the canvas. Observe the common path.
  addEventListener('pointermove',move,{signal,capture:true});
  for(const type of ['pointerup','pointercancel'])addEventListener(type,finish,{signal,capture:true});
  canvas.onlostpointercapture=finish;
  canvas.addEventListener('wheel',e=>{
    if(rig.ground||rig.transition||pointers.size||document.body.classList.contains('deploying'))return;
    e.preventDefault();actions.touch();
    const p=local(e),delta=clamp(e.deltaY*(e.deltaMode?20:1),-175,175);
    rig.grab(p,p,Math.exp(-delta*.0017));actions.changed();
  },{passive:false,signal});
  canvas.oncontextmenu=e=>e.preventDefault();
  let padId=-1,steeredAt=0,vx=0,vy=0;
  function startSteering(){
    if(!keys.size&&!stick.x&&!stick.y){steeredAt=performance.now();vx=vy=0}
  }
  function steer(e){
    if(e.pointerId!==padId)return;
    const r=pad.getBoundingClientRect();
    const x=(e.clientX-r.left-r.width*.5)/(.37*r.width),y=(r.top+r.height*.5-e.clientY)/(.37*r.height);
    const d=Math.hypot(x,y);
    const scale=clamp((d-.12)/.88,0,1)**1.45/Math.max(.0001,d);
    startSteering();stick.x=x*scale;stick.y=y*scale;
    actions.changed();
  }
  function clear(){
    turn.clear();
    if(pointers.size){
      pointers.clear();mode='idle';stroke=[];actions.preview([]);
    }
    keys.clear();stick.x=stick.y=0;stick.active=false;padId=-1;actions.changed();
  }
  pad.onpointerdown=e=>{
    if(padId!==-1)return;
    actions.touch();pad.setPointerCapture(padId=e.pointerId);stick.active=true;steer(e);
  };
  pad.onpointermove=steer;
  pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{
    if(e.pointerId!==padId)return;
    stick.x=stick.y=0;stick.active=false;padId=-1;actions.changed();
  };
  addEventListener('keydown',e=>{
    if(!rig.ground||!e.key.startsWith('Arrow')||e.target.tagName==='INPUT'||document.querySelector('dialog[open]'))return;
    e.preventDefault();
    if(keys.has(e.key))return;
    startSteering();keys.add(e.key);actions.touch();actions.changed();
  },{signal});
  addEventListener('keyup',e=>{
    if(!keys.delete(e.key))return;
    // Opposite arrows can cancel to a stop in an otherwise idle room.
    // Releasing just one of them must wake the remaining direction.
    if(!vx&&!vy)steeredAt=performance.now();
    actions.changed();
  },{signal});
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
  function step(now){
    if(!rig.ground)return false;
    const looking=turn.step(now);
    if(rig.mount)return looking;
    const x=stick.x+Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft'));
    const y=stick.y+Number(keys.has('ArrowUp'))-Number(keys.has('ArrowDown'));
    if(!x&&!y){vx=vy=0;return looking}
    // Integrate the velocity ramp over the frame. Direction changes ease
    // in, but releasing the controls or losing focus stops immediately.
    const dt=clamp((now-steeredAt)/1000,0,.1);
    if(!dt)return true;
    steeredAt=now;
    const magnitude=Math.max(1,Math.hypot(x,y));
    const tx=x/magnitude,ty=y/magnitude;
    const tau=.042,k=1-Math.exp(-dt/tau);
    const dx=(tx-vx)*k,dy=(ty-vy)*k;
    rig.move(tx-dx*tau/dt,ty-dy*tau/dt,dt);
    vx+=dx;vy+=dy;
    return true;
  }
  return {stick,clear,dispose,step,
    get busy(){return !!pointers.size||stick.active},
    get steering(){return turn.active||stick.active||keys.size>0}
  };
}
