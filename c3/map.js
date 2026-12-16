import {Vector3,PerspectiveCamera} from 'three';
import {raceGates,raceStart,raceColors} from '/ar/skyport/race.js';
import {OrbitDrag,wheelZoom} from '/ar/skyport/orbit.js';

const $=id=>document.getElementById(id);
const stage=$('stage'),plan=$('plan'),course=$('course');
let canvas=$('bay');
const size=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const set=(el,obj)=>{for(const [k,v] of Object.entries(obj))el.setAttribute(k,v);return el};
function svg(type,attrs,parent=course){
  const el=set(document.createElementNS('http://www.w3.org/2000/svg',type),attrs);
  parent.append(el);
  return el;
}
const points=[raceStart,...raceGates];
const middle=axis=>{
  const values=points.map(p=>p[axis]);
  return (Math.min(...values)+Math.max(...values))/2;
};
const origin=new Vector3(middle('x'),112,middle('z')),target=origin.clone(),tmp=new Vector3();
const viewport={w:1,h:1,x:0,y:0,fit:1550,blocked:[]};
const camera=new PerspectiveCamera(48,1,1,13500);
let world,data,overhead=false,night=false,dirty=true,drawPlan=true,warming=true;
let worker,busy=false,ready=false,epoch=0;
// Look past the Padang and the Esplanade towards the Sands, with room
// for the outer gates and enough elevation to separate the return leg.
const approach={yaw:3.68,pitch:.605,zoom:.935};
let {yaw,pitch,zoom}=approach;
const orbit=new OrbitDrag(rotation);
let range=1680,focus='',selected='',onSelect,packet,holdRange=false;
const units=new Map();
const line=svg('polyline',{fill:'none',stroke:'#10293d','stroke-width':4.5,opacity:'.7','stroke-linejoin':'round'});
const route=svg('polyline',{fill:'none',stroke:'#fff','stroke-width':2.2,'stroke-dasharray':'7 5','stroke-linejoin':'round'});
const rings=points.map((p,i)=>{
  const g=svg('g',{});
  const dot=svg('circle',{r:12,fill:'#0d3148',stroke:'#fff','stroke-width':2},g);
  const label=svg('text',{fill:'white','text-anchor':'middle',y:4.4,'font-size':12,'font-weight':700},g);
  label.textContent=i||'S';
  svg('title',{},g).textContent=p.name||'Start';
  return {g,dot,label};
});
function project(p,lens=camera){
  const {w,h}=viewport;
  const v=tmp.set(p.x,drawPlan&&!warming?0:p.y,p.z).project(lens);
  return {x:(1+v.x)*w/2,y:(1-v.y)*h/2,visible:v.z>0&&v.z<1&&Math.abs(v.x)<1&&Math.abs(v.y)<1};
}
function layout(){
  const box=stage.getBoundingClientRect();
  const w=box.width,h=box.height;
  const blocked=[];
  const bar=document.querySelector('header');
  let left=12,right=w-12,top=12,bottom=h-20;
  if(bar.offsetHeight){
    top=bar.getBoundingClientRect().bottom-box.top;
    // A transparent header is open to the map. Only avoid the visible
    // labels and buttons when placing a pilot's name.
    for(const node of bar.children){
      if(!node.offsetWidth)continue;
      const r=node.getBoundingClientRect();
      blocked.push({x:r.left-box.left,y:r.top-box.top,r:r.right-box.left,b:r.bottom-box.top});
    }
  }
  for(const el of document.querySelectorAll('.panel')){
    if(!el.offsetWidth)continue;
    const r=el.getBoundingClientRect();
    const b={x:r.left-box.left,y:r.top-box.top,r:r.right-box.left,b:r.bottom-box.top};
    blocked.push(b);
    if(el.id==='panel'){
      if(b.y>h*.5||b.r-b.x>w*.66)bottom=b.y;
      else if(!$('panelBody').hidden)left=b.r;
    }else if(el.id==='standings')top=b.b;
    else if(el.tagName==='FOOTER'){
      // A short landscape screen puts the timeline beside the course.
      if(b.x>w*.32)right=Math.min(right,b.x);
      else bottom=Math.min(bottom,b.y);
    }
    else if(el.tagName==='NAV')right=b.x;
    else if(el.id==='inspect'&&w<741&&b.y<h/2)top=b.b;
  }
  const wide=Math.max(160,right-left),high=Math.max(128,bottom-top);
  const x=(left+right)/2,y=(bottom+top)/2;
  if(w!==viewport.w||h!==viewport.h||wide!==viewport.wide||high!==viewport.high)holdRange=false;
  Object.assign(viewport,{w,h,x,y,blocked,wide,high});
  dirty=true;
}
// On a narrow portrait screen look further down to open up the return leg.
// Clamp the actual viewing angle so reversing a drag responds immediately.
const portraitTilt=()=>size((viewport.h/viewport.w-1)*.32,0,.31);
const viewingAngle=()=>size(pitch+portraitTilt(),.22,1.47);
function orient(distance){
  const flat=drawPlan&&!warming;
  const a=flat?0:yaw,b=flat||overhead?Math.PI/2-.0001:viewingAngle();
  camera.position.set(Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)).multiplyScalar(distance).add(target);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}
function fit(){
  layout();
  const {w,h,x,y,wide,high}=viewport;
  if(!w||!h)return;
  camera.fov=size(48*h/w*1.37,44,65);
  camera.setViewOffset(w,h,w/2-x,h/2-y,w,h);
  if(focus)return;
  // Fit the course inside the space left by the roster and timeline,
  // including perspective and the labels on the outside of the bends.
  target.copy(origin);
  // A turn changes the projected course width. Re-fitting on every move
  // would dolly in and out under the finger, even without a pinch.
  if(holdRange){
    range=size(viewport.fit/zoom,250,5500);
    return;
  }
  let lo=600,hi=5200;
  for(let step=0;step<10;step++){
    const d=(lo+hi)/2;
    orient(d);
    if(points.every(p=>{
      const v=project(p);
      return v.visible&&Math.abs(v.x-x)<wide*.5-Math.min(42,wide*.08)&&Math.abs(v.y-y)<high*.5-Math.min(36,high*.11);
    }))hi=d;else lo=d;
  }
  viewport.fit=hi;
  range=size(hi/zoom,250,5500);
}
function applyZoom(delta){
  orbit.clear();
  zoom=size(zoom*delta,.65,5);dirty=true;
}
function rotation(angle,rise){
  // The panels haven't moved. Keep the fitted distance and avoid reading
  // all their bounding boxes on every frame of a turn.
  if(!focus)holdRange=true;
  yaw+=angle;
  pitch=size(viewingAngle()+rise,.22,1.47)-portraitTilt();
}
function toggle(id,v){$(id).setAttribute('aria-pressed',v)}
function home(){
  orbit.clear();
  holdRange=false;
  ({yaw,pitch,zoom}=approach);
  onSelect(null,false);dirty=true;
}
let bindSurface;
function bind(){
  $('home').onclick=home;
  $('flat').onclick=()=>{orbit.clear();holdRange=false;overhead=!overhead;toggle('flat',overhead);dirty=true};
  $('night').onclick=()=>{
    night=!night;toggle('night',night);document.body.classList.toggle('dusk',night);dirty=true;
  };
  $('zoomIn').onclick=()=>applyZoom(1.24);
  $('zoomOut').onclick=()=>applyZoom(1/1.24);
  const projectMode=enabled=>{document.body.classList.toggle('projector',enabled);toggle('broadcast',enabled);dirty=true};
  $('broadcast').onclick=()=>projectMode(!document.body.classList.contains('projector'));
  window.addEventListener('keydown',e=>{
    if($('modal').open)return;
    if(e.key==='Escape')projectMode(false);
    if(e.key==='+'||e.key==='=')applyZoom(1.15);
    if(e.key==='-')applyZoom(1/1.15);
  });
  const pointers=new Map();
  const cancel=()=>{pointers.clear();orbit.clear()};
  window.addEventListener('blur',cancel);
  document.addEventListener('visibilitychange',cancel);
  const span=()=>{const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y)};
  const attach=el=>{
    el.addEventListener('wheel',e=>{e.preventDefault();applyZoom(wheelZoom(e))},{passive:false});
    el.onpointerdown=e=>{
      if(pointers.size>=2)return;
      orbit.clear();el.setPointerCapture(e.pointerId);pointers.set(e.pointerId,e);
    };
    el.onpointermove=e=>{
      const p=pointers.get(e.pointerId);
      if(!p)return;
      const last=pointers.size===2?span():0;
      pointers.set(e.pointerId,e);
      if(last)applyZoom(size(span()/last,.75,1.3));
      else if(pointers.size===1&&(!drawPlan||warming)){
        orbit.add(e.x-p.x,overhead?0:e.y-p.y,viewingAngle(),.22,1.47);
      }
    };
    el.onpointerup=e=>pointers.delete(e.pointerId);
    el.onpointercancel=el.onlostpointercapture=e=>{if(pointers.delete(e.pointerId))orbit.clear()};
  }
  attach(canvas);attach(plan);
  bindSurface=attach;
  const ro=new ResizeObserver(()=>{dirty=true});
  for(const el of [stage,document.querySelector('header'),...document.querySelectorAll('.panel')])ro.observe(el);
}
function drawOverhead(){
  const {w,h}=viewport,k=Math.min(devicePixelRatio,2);
  const ctx=plan.getContext('2d');
  if(plan.width!==Math.round(w*k)||plan.height!==Math.round(h*k)){
    plan.width=Math.round(w*k);plan.height=Math.round(h*k);
  }
  ctx.setTransform(k,0,0,k,0,0);
  ctx.fillStyle=night?'#142837':'#e2e9e5';ctx.fillRect(0,0,w,h);
  if(!data)return;
  // Use the same camera and gate coordinates as WebGL. This lets the
  // course and race markers stay put as the skyline replaces the plan.
  const center=project({x:0,y:0,z:0}),end=project({x:100,y:0,z:0});
  const scale=Math.max(.05,Math.hypot(end.x-center.x,end.y-center.y)/100);
  const vertex=(x,y,first)=>{
    const v=tmp.set(x,0,-y).project(camera);
    if(v.z>1||v.z<0)return false;
    const sx=(1+v.x)*w/2,sy=(1-v.y)*h/2;
    if(first)ctx.moveTo(sx,sy);else ctx.lineTo(sx,sy);
    return true;
  };
  function draw(rows,col,stroke=false){
    ctx.fillStyle=ctx.strokeStyle=col;
    for(const row of rows){
      const p=row.p||row;
      ctx.beginPath();
      let first=true;
      for(let i=0;i<p.length;i+=2)first=!vertex(p[i],p[i+1],first);
      if(stroke){ctx.lineWidth=Math.max(.4,row.w*scale);ctx.stroke()}else ctx.fill();
    }
  }
  draw(data.parks,night?'#103f43':'#a4d7bc');
  for(const area of [data.water,data.sea])draw(area,night?'#085373':'#79b8d1');
  draw(data.roads,night?'#354d61':'#fff',true);
  draw(data.buildings,night?'#446179':'#bbc6cb');
}
async function fallback(){
  warming=false;drawPlan=true;dirty=true;stage.dataset.layer='map';
  $('flat').disabled=true;toggle('flat',true);
  plan.hidden=false;canvas.hidden=true;
  $('status').textContent='Using the overhead map';
  try{
    data??=await (await fetch('/ar/data/marina.json')).json();dirty=true;
    setTimeout(()=>{$('status').hidden=true},2200);
  }catch{$('status').textContent='Course only · reload to restore the city'}
}
function add(p){
  const color=raceColors[p.seat];
  const tag=document.createElement('button');
  tag.className='tag';tag.style.setProperty('--pilot',color);
  const name=document.createElement('b');
  name.textContent=p.name;
  tag.append(document.createElement('i'),name);
  tag.onclick=()=>onSelect(p.id,false);
  $('markers').append(tag);
  const tether=svg('path',{stroke:color,'stroke-width':1.8,fill:'none'});
  const arrow=svg('path',{d:'M0 -10 8 8 0 5 -8 8Z',stroke:'#0c2336','stroke-width':1.8,fill:color});
  return {p,tag,tether,arrow,point:new Vector3(p.x,p.y,p.z),slot:-1};
}
function remove(u){
  u.tag.remove();u.tether.remove();u.arrow.remove();
}
// Allocate label slots in lane order, independent of changing rank.
// Keep the previous slot when possible so close passes don't flicker.
function labels(lens=camera,snapshot){
  const locate=u=>snapshot?.find(p=>p.id===u.p.id)??u.point;
  const blocked=viewport.blocked.slice();
  const {w,h}=viewport;
  const noRoom=(x,y,r,b)=>x<5||r>w-5||y<6||b>h-12||blocked.some(a=>x<a.r+5&&r>a.x-5&&y<a.b+5&&b>a.y-5);
  const priority=selected||packet?.players[0]?.id;
  const order=[...units.values()].sort((a,b)=>Number(b.p.id===priority)-Number(a.p.id===priority)||a.p.seat-b.p.seat);
  const compact=w<650||h<390;
  for(const u of order){
    const {x,y}=project(locate(u),lens);
    blocked.push({x:x-8,y:y-8,r:x+8,b:y+8});
  }
  for(const gate of raceGates){
    const {x,y}=project(gate,lens);
    blocked.push({x:x-11,y:y-11,r:x+11,b:y+11});
  }
  for(const u of order){
    const {tag,tether,arrow,p}=u,point=locate(u);
    const pos=project(point,lens),{x,y}=pos;
    const show=pos.visible&&(p.finish==null||p.id===priority);
    tag.hidden=!show;
    arrow.style.display=tether.style.display=show?'':'none';
    if(!show)continue;
    const heading=point.yaw??p.yaw;
    const nose=project({x:point.x-12*Math.sin(heading),y:point.y,z:point.z-12*Math.cos(heading)},lens);
    const rot=Math.atan2(nose.x-x,y-nose.y)*180/Math.PI;
    const scale=compact?.68:range>1200?.82:1;
    set(arrow,{transform:'translate('+x+' '+y+') rotate('+rot+') scale('+scale+')',opacity:p.online?1:.5});
    if(compact&&p.id!==priority&&order.length>2){tag.hidden=true;tether.style.display='none';continue}
    tag.classList.toggle('selected',p.id===selected);
    const tw=tag.offsetWidth,th=tag.offsetHeight;
    if(!tw)continue;
    let best=Infinity,bx,by,slot=-1;
    for(let i=0;i<24;i++){
      const dir=i%3-1,row=Math.floor(i/3);
      const left=size(x+dir*(tw+8)-tw/2,6,w-tw-6);
      const top=y+(row%2?1:-1)*(18+(row>>1)*(th+8))-(row%2?0:th);
      if(noRoom(left,top,left+tw,top+th))continue;
      const cost=Math.hypot(left+tw/2-x,top+th/2-y)+(i===u.slot?-32:0);
      if(cost<best){best=cost;bx=left;by=top;slot=i}
    }
    if(slot===-1){tag.hidden=true;tether.style.display='none';continue}
    u.slot=slot;
    tag.style.transform='translate('+Math.round(bx)+'px,'+Math.round(by)+'px)';
    blocked.push({x:bx,y:by,r:bx+tw,b:by+th});
    set(tether,{d:'M'+x+' '+y+'L'+(bx+tw/2)+' '+(by+th/2)});
  }
}
// A shallow orbit can put the return leg nearly on top of the start.
// Separate only the projected number discs. The line stays on the gates.
function spaceNumbers(positions,scale){
  const gap=26*scale+2,first=units.size?1:0;
  for(let step=0;step<8;step++){
    let crowded=false;
    for(let i=first;i<positions.length;i++){
      const a=positions[i];
      if(!a.visible)continue;
      for(let j=i+1;j<positions.length;j++){
        const b=positions[j];
        if(!b.visible)continue;
        const dx=b.x-a.x,dy=b.y-a.y,d2=dx*dx+dy*dy;
        if(d2>=gap*gap-.1)continue;
        const delta=d2?(gap/Math.sqrt(d2)-1)*.5:0;
        const x=d2?dx*delta:gap/2,y=dy*delta;
        a.x-=x;a.y-=y;b.x+=x;b.y+=y;
        crowded=true;
      }
    }
    if(!crowded)break;
  }
}
function drawCourse(lens=camera){
  const positions=points.map(p=>project(p,lens));
  const next=packet?.players.find(p=>p.id===selected)??packet?.players[0];
  // Do not draw a line through the camera when following at low altitude.
  const valid=positions.every(({x,y})=>Math.abs(x)<50000&&Math.abs(y)<50000);
  const path=valid?positions.map(v=>v.x+','+v.y).join(' '):'';
  for(const el of [line,route])set(el,{points:path});
  const scale=viewport.w<670||viewport.h<415?.79:1;
  spaceNumbers(positions,scale);
  for(const [i,pin] of rings.entries()){
    const v=positions[i],active=i===1+(next?.gate??0);
    pin.g.style.display=v.visible&&!(i===0&&units.size)?'':'none';
    set(pin.g,{transform:'translate('+v.x+' '+v.y+') scale('+scale+')'});
    set(pin.dot,{fill:active?'#ff9047':i<=next?.gate?'#0f715e':'#0d3148'});
    set(pin.label,{fill:active?'#132434':'white'});
  }
}
let last=-1000,stamp=0,first=true,reset=true,reviewing=false;
const submittedCamera=new PerspectiveCamera();
let submittedUnits;
function frame(now){
  requestAnimationFrame(frame);
  const turning=orbit.tick(now);
  if(!turning&&!dirty&&now-last<(packet?.phase==='racing'?28:55))return;
  const dt=Math.min(.12,(now-last)/1000);
  last=now;

  const moving=units.get(focus);
  if(dirty)fit();
  const k=1-Math.exp(-dt*13);
  for(const u of units.values()){
    const {p,point}=u;
    const t=!reviewing&&packet.phase==='racing'&&p.online&&!p.dnf&&p.finish==null?size((now-stamp)/1000,0,.12):0;
    const to=tmp.set(p.x+p.vx*t,p.y+p.vy*t,p.z+p.vz*t);
    if(reset||point.distanceToSquared(to)>900)point.copy(to);
    else point.lerp(to,k);
  }
  reset=false;
  if(moving){
    target.lerp(moving.point,1-Math.exp(-dt*6));
    range+=((drawPlan&&!warming?900:620)/zoom-range)*(1-Math.exp(-dt*5));
  }
  orient(size(range,170,5500));
  if(drawPlan&&(dirty||moving||turning))drawOverhead();
  if(ready&&!busy){
    const {w,h,x,y}=viewport;
    const view={w,h,x,y,fov:camera.fov,range,density:devicePixelRatio,night,epoch,t:now/1000,
      position:camera.position.toArray(),rotation:camera.quaternion.toArray(),
      units:[...units.values()].map(({p,point})=>({
        id:p.id,seat:p.seat,name:p.name,x:point.x,y:point.y,z:point.z,
        vx:p.vx,vy:p.vy,vz:p.vz,yaw:p.yaw,pitch:p.pitch,roll:p.roll
      }))};
    if(worker){
      // There is only one frame in flight. Present the course in the
      // camera that actually drew the city, even across a rapid recenter,
      // a panel resize or a switch between an orbit and a moving pilot.
      submittedCamera.copy(camera);
      submittedUnits=view.units;
      busy=true;worker.postMessage(view);
    }else if(world){
      try{world.draw(view);present()}catch(e){console.warn('3D map unavailable',e);ready=false;fallback()}
    }
  }
  if(first&&data&&warming){
    first=false;stage.dataset.layer='map';$('status').textContent='Loading 3D…';
  }
  if(!worker||drawPlan){drawCourse();labels()}
  dirty=false;
}
export function display(state,id,track,seek=false,review=false){
  packet=state;selected=id;stamp=performance.now();reviewing=review;
  const next=track&&state.players.some(p=>p.id===track)?track:'';
  if(next!==focus){orbit.clear();holdRange=false;focus=next;dirty=true;zoom=focus?1:approach.zoom}
  for(const [key,u] of units)if(!state.players.find(p=>p.id===key&&!p.dnf)){
    remove(u);units.delete(key);
  }
  for(const p of state.players)if(!p.dnf){
    if(!units.has(p.id))units.set(p.id,add(p));
    units.get(p.id).p=p;
  }
  if(seek){reset=true;epoch++}
}
function present(){
  if(!drawPlan||!ready)return;
  warming=false;drawPlan=false;stage.dataset.layer='3d';plan.hidden=true;
  $('status').hidden=true;
}
function lost(){
  ready=false;busy=false;
  if(!warming)fallback();
}
function restored(){
  if(!world&&!worker)return;
  world?.restore();ready=true;dirty=true;warming=true;
  canvas.hidden=false;$('flat').disabled=false;toggle('flat',overhead);
}
async function mainThread(config){
  stage.dataset.renderer='page';
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();lost()});
  canvas.addEventListener('webglcontextrestored',restored);
  try{
    const {makeScene}=await import('./scene.js');
    // WebKit may report successful drawing yet show only the SVG gates
    // after resizing a page canvas. Keep its backing store stable as on iOS.
    world=await makeScene(canvas,{...config,fixedSurface:true});
    ready=true;
  }catch(e){
    console.warn('Using the overhead map',e);
    fallback();
  }
}
function offscreen(config){
  if(!canvas.transferControlToOffscreen||!globalThis.Worker)return false;
  let transferred=false;
  const recover=error=>{
    if(!worker)return;
    console.warn('Switching to on-page WebGL',error);
    worker.terminate();worker=null;ready=busy=false;
    // A transferred canvas cannot be turned back into a page surface.
    if(transferred){
      const replacement=canvas.cloneNode(false);
      canvas.replaceWith(replacement);canvas=replacement;bindSurface(canvas);
    }
    plan.hidden=false;canvas.hidden=false;warming=drawPlan=dirty=true;
    mainThread(config);
  };
  try{
    const url=new URL('./render-worker.js',import.meta.url);
    const quality=new URLSearchParams(location.search).get('quality');
    if(['low','high'].includes(quality))url.searchParams.set('quality',quality);
    worker=new Worker(url,{type:'module',name:'Marina Bay renderer'});
    worker.onerror=e=>{e.preventDefault();recover(e.message)};
    worker.onmessage=({data:m})=>{
      if(m==='ready'){stage.dataset.renderer='worker';ready=true;dirty=true}
      else if(m==='frame'){
        busy=false;present();
        if(!drawPlan){drawCourse(submittedCamera);labels(submittedCamera,submittedUnits)}
      }
      else if(m==='lost')lost();
      else if(m==='restored')restored();
      else if(m.failed)recover(m.failed);
    };
    const surface=canvas.transferControlToOffscreen();
    transferred=true;
    worker.postMessage({start:true,canvas:surface,config},[surface]);
  }catch(e){
    if(!worker)return false;
    recover(e);
  }
  return true;
}
export async function initMap(select){
  onSelect=select;bind();requestAnimationFrame(frame);
  try{
    data=await (await fetch('/ar/data/marina.json')).json();
    dirty=true;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const config={data,night,density:devicePixelRatio,mobile:matchMedia('(pointer:coarse)').matches,
      reduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
    if(!offscreen(config))await mainThread(config);
  }catch(e){console.warn('Loading the overhead map',e);fallback()}
}
