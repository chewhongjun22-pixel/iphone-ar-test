import * as T from 'three';
import {createWorld} from './world.js';
import {orbitYaw,orbitRise,orbitEase,wheelZoom} from './orbit.js';
import {Drone,droneView} from './drone.js';
import {sites} from '../shared/round.js';
import {Director,smoothShot} from './director.js';

export const colors={explore:'#6bc9ff',delivery:'#ffc272',tag:'#bda1ff',it:'#ff8064'};
export const tint=p=>colors[p.it?'it':p.mission];
const V=T.Vector3,clamp=T.MathUtils.clamp;
// Frame the architecture separately from each flying-height route waypoint.
// Model anchor, aim height, azimuth, polar angle, radius, optional x/z offsets.
const views=[
  ['mbs',127,1.88,1.30,590],
  ['flyer',89,-2.48,1.29,398],
  ['supertrees',71,1.10,1.325,423],
  ['artScience',33,-2.00,1.30,275],
  ['esplanade',38,.42,1.24,391,-31,13],
  ['merlion',14,1.09,1.38,158],
  ['helix',34,2.08,1.14,412],
  ['raffles',151,1.64,1.27,730],
  [null,103,-1.91,1.25,564]
];
// Ease the camera back for portrait layouts, keeping the skyline high.
function framing(canvas){
  const aspect=canvas.clientWidth/(canvas.clientHeight||1)||1;
  return {
    distance:clamp(1110/Math.pow(aspect,.46),1020,1790),
    z:-92+clamp((1-aspect)*160,0,95),
    fit:clamp(Math.pow(.87/aspect,.76),1,1.78)
  };
}
// Keep labels outside the actual controls without per-frame layout queries.
function overlayBounds(canvas){
  const blocked=[];
  if(typeof ResizeObserver==='undefined')return blocked;
  const panels=[...document.querySelectorAll('[data-map-overlay]')];
  const observer=new ResizeObserver(()=>{
    const origin=canvas.getBoundingClientRect();
    blocked.length=0;
    for(const panel of panels){
      const b=panel.getBoundingClientRect();
      if(b.width&&b.height)blocked.push({id:panel.id,left:b.left-origin.left,right:b.right-origin.left,
        top:b.top-origin.top,bottom:b.bottom-origin.top});
    }
  });
  observer.observe(canvas);
  for(const panel of panels)observer.observe(panel);
  return blocked;
}

// Refresh moving routes with each telemetry snapshot. Reuse both attributes
// so a flight doesn't allocate a fresh curve or set of dashes on every tick.
function plotRoute(line,a,order){
  const count=32;
  if(!line){
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.BufferAttribute(new Float32Array((count+2)*3),3));
    geometry.setAttribute('lineDistance',new T.BufferAttribute(new Float32Array(count+2),1));
    line=new T.Line(geometry,new T.LineDashedMaterial({
      dashSize:13,gapSize:7,depthTest:false,depthWrite:false,transparent:true,opacity:.92
    }));
    line.renderOrder=12;
  }
  const {position,lineDistance}=line.geometry.attributes;
  const {x,y,z}=order;
  const rise=clamp(Math.hypot(x-a.x,z-a.z)*.17,12,85);
  let total=0;
  for(let i=0;i<=count+1;i++){
    const t=Math.min(1,i/count);
    position.setXYZ(i,a.x+(x-a.x)*t,i>count?0:a.y+(y-a.y)*t+4*t*(1-t)*rise,a.z+(z-a.z)*t);
    if(i>0)total+=Math.hypot(position.getX(i)-position.getX(i-1),
      position.getY(i)-position.getY(i-1),position.getZ(i)-position.getZ(i-1));
    lineDistance.setX(i,total);
  }
  position.needsUpdate=lineDistance.needsUpdate=true;
  line.geometry.computeBoundingSphere();
  line.material.color.setHex(order.ack?0xa4e3eb:0xffb36f);
  return line;
}
export async function chart(canvas,pins,actions){
 const w=await createWorld(canvas), {scene,camera,field}=w;
 camera.fov=43;camera.updateProjectionMatrix();
 const centre=new V(),goal=new V(),v=new V(),cam=new T.Spherical();
 let theta,phi,distance,follow=null,selected=null,track=true,top=false,placing=false,manual=false;
 let overview=true,focus=-1,frameWidth,frameHeight,frameFit=1,lift=0;
 let move=null,viewShift=null,viewLift=null;
 let director=null,shot=null,roster=[];
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const blocked=overlayBounds(canvas);
 function home(){
   const frame=framing(canvas);
   theta=1.95;phi=1.345;distance=frame.distance;
   overview=true;focus=-1;top=false;follow=null;goal.set(-80,128,frame.z);
 }
 home();centre.copy(goal);cam.set(distance,phi,theta);
 // Manual orbits use the lightweight damping below. For a change of
 // landmark, ease both ends of the move and arc over the intervening roofs.
 function glide(){
   manual=false;
   if(reduced.matches){move=null;return}
   const travel=centre.distanceTo(goal);
   const turn=Math.atan2(Math.sin(theta-cam.theta),Math.cos(theta-cam.theta));
   move={from:centre.clone(),camera:cam.clone(),turn,time:0,
     duration:clamp(.5+travel/2200+Math.abs(turn)*.17,.52,1.42),
     rise:Math.min(150,travel*.16)};
 }
 const fleet=new Map(), labels=[];
 function label(name,pos,kind,click){
   const tag=document.createElement('button');tag.className='pin '+kind;tag.textContent=name;tag.hidden=true;
   tag.onclick=click;pins.append(tag);
   labels.push({tag,pos,width:20+name.length*7.1});
 }
 sites.forEach(([name,x,y,z],i)=>{
   label(name,new V(x,y+8,z),'place',()=>actions.place(i));
 });
 const plots=new Map(),destinations=new Set();
 function lookAtSite(i){
   const [anchor,y,angle,pitch,radius,dx=0,dz=0]=views[i],point=w.landmarks?.anchors?.[anchor];
   const [,x,,z]=sites[i];
   follow=null;overview=false;top=false;focus=i;
   goal.set((point?.x??x)+dx,y,(point?.z??z)+dz);
   frameFit=framing(canvas).fit;
   theta=angle;phi=pitch;distance=radius*frameFit;glide();
 }
 function followPilot(id){
   follow=id;
   if(!id)return;
   move=null;overview=false;focus=-1;distance=286;phi=1.10;top=false;
   if(fleet.has(id)){goal.copy(fleet.get(id).drone.pos);glide()}
 }
 function sync(players,orders){
   roster=players;
   for(const [id,m] of fleet)if(!players.some(p=>p.id===id)){
      m.drone.dispose();m.tag.remove();fleet.delete(id);
      if(follow===id)follow=null;
   }
   for(const p of players){
     let m=fleet.get(p.id);
     if(!m){
       const drone=new Drone(scene,{name:p.name,color:new T.Color(tint(p)).getHex()});
       drone.lockHeading=true;drone.pos.set(p.x,p.y,p.z);
       const tag=document.createElement('button');tag.className='pin';tag.hidden=true;
       const name=document.createElement('b');name.textContent=p.name;
       const icon=document.createElement('span');tag.append(icon,name);
       tag.onclick=()=>actions.select(p.id);tag.ondblclick=()=>followPilot(p.id);
       pins.append(tag);
       m={drone,tag,icon,width:38+Math.min(112,p.name.length*8.5),goal:drone.pos.clone(),yaw:p.yaw,accent:null};fleet.set(p.id,m);
     }
     if(tint(p)!==m.accent){
       m.accent=tint(p);m.tag.style.color=m.accent;m.drone.setColor(new T.Color(m.accent).getHex());
     }
     m.goal.set(p.x,p.y,p.z);m.yaw=p.yaw;
   }
   for(const [id,m] of plots)if(!orders.some(o=>o.id===id)){
     scene.remove(m);m.geometry.dispose();m.material.dispose();plots.delete(id);
   }
   destinations.clear();
   for(const o of orders){
     const a=fleet.get(o.unitId)?.drone.pos;if(!a)continue;
     const i=sites.findIndex(([,x,,z])=>x===o.x&&z===o.z);
     if(i>=0)destinations.add(i);
     const line=plotRoute(plots.get(o.id),a,o);
     if(!plots.has(o.id)){scene.add(line);plots.set(o.id,line)}
   }
 }
 const pointers=new Map();let down=null;
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);down=[e.clientX,e.clientY]};
 canvas.onpointermove=e=>{
   const old=pointers.get(e.pointerId);if(!old)return;
   const dx=e.clientX-old[0],dy=e.clientY-old[1];pointers.set(e.pointerId,[e.clientX,e.clientY]);
   if(dx||dy){overview=false;move=null}
   if(pointers.size===2){
     const [x,y]=[...pointers].find(([k])=>k!==e.pointerId)[1];
     zoom((Math.hypot(x-old[0],y-old[1])||1)/(Math.hypot(x-e.clientX,y-e.clientY)||1));down=null;
   }else if(e.shiftKey||e.buttons===2||top){
     follow=null;focus=-1;const r=distance/canvas.clientHeight*.78;
     goal.x=clamp(goal.x-r*(Math.cos(theta)*dx+Math.sin(theta)*dy),-1480,1480);
     goal.z=clamp(goal.z+r*(Math.sin(theta)*dx-Math.cos(theta)*dy),-1290,1290);
   }else{
     // Start from the current shot, even halfway through a preset move.
     if(!manual){theta=cam.theta;phi=cam.phi;manual=true}
     theta+=orbitYaw(dx);
     phi=clamp(phi-orbitRise(dy),.065,1.48);
   }
 };
 canvas.oncontextmenu=e=>e.preventDefault();
 const ray=new T.Raycaster(),plane=new T.Plane(new V(0,1,0),0);
 canvas.onpointerup=e=>{
   pointers.delete(e.pointerId);
   if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)return;
   if(!placing)return actions.select(null);
   const b=canvas.getBoundingClientRect();
   ray.setFromCamera({x:2*(e.clientX-b.left)/b.width-1,y:1-2*(e.clientY-b.top)/b.height},camera);
   const pt=ray.intersectObject(w.city.layers.buildings,false)[0]?.point||ray.ray.intersectPlane(plane,new V());
   if(pt&&Math.abs(pt.x)<1520&&Math.abs(pt.z)<1350)actions.point([Math.round(pt.x),Math.max(90,Math.ceil(field.maxAround(pt.x,pt.z,10)+40)),Math.round(pt.z)]);
 };
 canvas.onpointercancel=e=>{pointers.delete(e.pointerId);down=null};
 function zoom(f){move=null;overview=false;distance=clamp(distance*f,follow?82:140,3230)}
 canvas.onwheel=e=>{e.preventDefault();zoom(1/wheelZoom(e))};
 let last=0;
 function render(ms){
   const t=ms/1000,dt=clamp(t-last,.001,.09);last=t;
   if(globalThis.deskPaused){requestAnimationFrame(render);return}
   const h=canvas.clientHeight,width=canvas.clientWidth;
   if(h&&width&&(frameWidth!==width||frameHeight!==h)){
     frameWidth=width;frameHeight=h;
     if(overview&&!director)home();
     else if(focus>=0&&!director){
       const fit=framing(canvas).fit;
       distance=clamp(distance*fit/frameFit,140,3230);
       frameFit=fit;
     }
   }
   const k=1-Math.exp(-dt*6);
   let rise=0;
   if(director){
     const next=director.update(t,roster,reduced.matches);
     if(shot?.title!==next.title||shot?.subtitle!==next.subtitle)actions.caption(next);
     shot=smoothShot(shot,next,dt,reduced.matches);
     centre.set(...shot.target);cam.set(shot.distance,shot.phi,shot.theta);
   }else if(move&&!reduced.matches){
     if(follow&&fleet.has(follow))goal.copy(fleet.get(follow).drone.pos);
     move.time+=dt;
     const u=T.MathUtils.smoothstep(move.time,0,move.duration);
     centre.lerpVectors(move.from,goal,u);
     cam.radius=T.MathUtils.lerp(move.camera.radius,distance,u);
     cam.phi=T.MathUtils.lerp(move.camera.phi,phi,u);
     cam.theta=move.camera.theta+move.turn*u;
     rise=4*u*(1-u)*move.rise;
     if(u===1)move=null;
   }else{
     move=null;
     if(follow&&fleet.has(follow))goal.copy(fleet.get(follow).drone.pos);
     const ease=orbitEase(dt);
     centre.lerp(goal,ease);
     cam.radius+=(distance-cam.radius)*ease;cam.phi+=(phi-cam.phi)*ease;
     const delta=theta-cam.theta;
     cam.theta+=(manual?delta:Math.atan2(Math.sin(delta),Math.cos(delta)))*ease;
   }
   const eye=camera.position.setFromSpherical(cam).add(centre);
   eye.y+=rise;
   // Orbiting close to a tower should not put the lens inside a building.
   // Return gently to the intended height after the roof clears the camera.
   if(!director&&field){
     lift=Math.max(field.maxAround(eye.x,eye.z,10)+8-eye.y,reduced.matches?0:lift*Math.exp(-dt*5));
     eye.y+=lift;
   }else lift=0;
   camera.lookAt(centre);
   // Apply the roster offset before projecting labels or raycasting. The
   // canvas changes size when a desk pane or projector view is toggled.
   let shift=!director&&width>780&&!document.getElementById('panel').hidden?Math.min(132,width*.1):0;
   let up=0;
   // On short or narrow screens the pilot sheet can cover the centre.
   // Hold a followed drone beside the sheet, or above it on a phone.
   const sheet=follow&&!director&&blocked.find(b=>b.id==='details');
   if(sheet&&sheet.left<width*.5&&sheet.right>width*.5-60&&sheet.top<h*.5+55){
     if(width-sheet.right>=220)shift=(sheet.right-70)*.5;
     else up=clamp((h-sheet.top-100)*.5,0,h*.31);
   }
   const settle=(a,b)=>a===null||reduced.matches||director||Math.abs(a-b)<.1?b:T.MathUtils.damp(a,b,12,dt);
   viewShift=settle(viewShift,shift);viewLift=settle(viewLift,up);
   if((viewShift||viewLift)&&width&&h){
      const offset=-viewShift,view=camera.view;
      if(!view?.enabled||view.fullWidth!==width||view.fullHeight!==h||view.offsetX!==offset||view.offsetY!==viewLift)
        camera.setViewOffset(width,h,offset,viewLift,width,h);
   }else if(camera.view?.enabled)camera.clearViewOffset();
   if(width&&h&&camera.aspect!==width/h){
     camera.aspect=width/h;camera.updateProjectionMatrix();
   }
   camera.updateMatrixWorld();
   droneView.kx=camera.projectionMatrix.elements[0];droneView.ky=camera.projectionMatrix.elements[5];
   droneView.scale=clamp(cam.radius/630,.9,3.5);
   const boxes=blocked.slice();
   function project({tag,width:size},pos,high){
      if(director||!track){if(!tag.hidden)tag.hidden=true;return false}
      v.copy(pos);v.y+=high;v.project(camera);
      const x=(v.x+1)*width/2,y=(1-v.y)*h/2-13;
      const left=x-size/2,right=x+size/2,top=y-(high?30:25),bottom=y+15;
      if(v.z>1||v.z<0||left<8||right>width-8||top<10||bottom>h-16||
          boxes.some(b=>left<b.right+8&&right>b.left-8&&top<b.bottom+6&&bottom>b.top-6)){
        if(!tag.hidden)tag.hidden=true;
        return false;
      }
      boxes.push({left,right,top,bottom});
      tag.style.left=x+'px';tag.style.top=y+'px';
      if(tag.hidden)tag.hidden=false;
      return true;
   }
   function pilot(m,current){
      const d=m.drone;
      d.vel.subVectors(m.goal,d.pos).multiplyScalar(8);d.pos.lerp(m.goal,1-Math.exp(-dt*11));
      d.heading+=Math.atan2(Math.sin(m.yaw-d.heading),Math.cos(m.yaw-d.heading))*k;
      d.orient(dt,t);d.trail?.push(d.pos,dt);
      m.tag.classList.toggle('selected',current);
      if(project(m,d.pos,10))m.icon.style.transform='rotate('+(cam.theta-d.heading)+'rad)';
   }
   if(fleet.has(selected))pilot(fleet.get(selected),true);
   for(const [id,m] of fleet)if(id!==selected)pilot(m,false);
   // Flights and destinations get priority. A landmark close-up already
   // has a caption, so only show other places when planning a route.
   let slots=placing||top?labels.length:focus>=0?0:clamp(Math.round(width/215),2,5);
   for(const i of new Set([...destinations,0,3,7,1,2,5,4,6,8])){
     const l=labels[i],important=destinations.has(i);
     l.tag.classList.toggle('focused',important);
     if(important||(slots>0&&(i!==8||placing||top))){
       if(project(l,l.pos,0))slots--;
     }else if(!l.tag.hidden)l.tag.hidden=true;
   }
   document.getElementById('north').style.transform='rotate('+cam.theta+'rad)';
   w.render(t);requestAnimationFrame(render);
 }
 requestAnimationFrame(render);
 return {sync,zoom,
   home(){home();glide()},
   project(active){move=null;manual=false;director=active?new Director():null;shot=null;},
   select(id){selected=id;if(follow!==id)follow=null},
   get following(){return follow},
   get focusSite(){return focus},
   get lookingDown(){return top},
   follow:followPilot,place:lookAtSite,
   aim(on){placing=on},setNight:w.setNight,
   labels(){track=!track;return track},
   plan(){
     if(top)home();
     else{
       top=true;overview=false;follow=null;focus=-1;
       theta=0;phi=.02;distance=Math.min(3100,2120*framing(canvas).fit);
       goal.set(-185,50,-126);
     }
     glide();return top;
   }
 };
}
