import * as T from './three.module.js';
import {OrbitDrag,wheelZoom,lookGain} from './orbit.js';
import {W,H,CX,CZ,xOf,zOf,seed,road,sea,cell,line,valid,clamp,adjacent} from './city.js';
import {crews,elapsed} from './engine.js';
import {G,DECK,Kit,mini,release,terrain,water,ship,vehicle,skyDome} from './model.js';

const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const plane=new T.Plane(new T.Vector3(0,1,0),-G);
const ray=new T.Raycaster(),pt=new T.Vector3();
const LIGHT=0xfef4de;
function lighting(scene) {
  const amb=new T.HemisphereLight(0xedf7ff,0xffefcf,1.88);
  const key=new T.DirectionalLight(LIGHT,2.06);
  key.position.set(-8,14,6);
  scene.add(key,amb);
  return key;
}
function screenPoint(i,h){return pt.set(xOf(i),h,zOf(i))}
export function thumbnails(buttons) {
  const cached=new Map();
  return (renderer)=>{
    if(!renderer)return;
    const tmp=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,12);
    lighting(tmp);
    renderer.setSize(144,126,false);
    for(const button of buttons){
      const kind=button.dataset.kind;if(!kind||kind==='x')continue;
      if(!cached.has(kind)) {
        const item=mini(kind),bounds=new T.Box3().setFromObject(item,true);
        const centre=bounds.getCenter(new T.Vector3());
        const half=Math.max(.72,bounds.max.y*.54+.19);
        camera.left=-half*1.15;camera.right=-camera.left;camera.top=half;camera.bottom=-half;
        camera.position.set(2.25,2.35,3.46).add(centre);
        camera.lookAt(centre);camera.updateProjectionMatrix();tmp.add(item);
        renderer.render(tmp,camera);cached.set(kind,renderer.domElement.toDataURL());
        release(item);
      }
      const img=document.createElement('img');img.alt='';img.src=cached.get(kind);
      button.querySelector('.model')?.replaceChildren(img);
    }
  };
}
function routeMesh(route,tint) {
  const k=new Kit();
  for(let n=1;n<route.length;n++){
    const a=route[n-1],b=route[n];
    const x=(xOf(a)+xOf(b))*.5,z=(zOf(a)+zOf(b))*.5;
    k.place(x,DECK+.029,z).box(0,0,0,xOf(a)===xOf(b)?.098:1,.025,zOf(a)===zOf(b)?.098:1,tint);
  }
  return k.group(false);
}
function motion(path,t,obj,air=false) {
  const j=clamp(t,0,.999999)*(path.length-1);
  const n=Math.floor(j),a=path[n],b=path[n+1],f=j-n;
  const dx=xOf(b)-xOf(a),dz=zOf(b)-zOf(a);
  obj.position.set(xOf(a)+f*dx,DECK+.041+(air?.26+Math.sin(Math.PI*t)*2.25:0),zOf(a)+f*dz);
  obj.rotation.y=Math.atan2(dx,dz);
}
function traffic(cells) {
  const cars=[],r=seed(4431),colors=[0xf9c64e,0xf55737,0xeef7f4,0x489bd2,0xbdecdf];
  const roads=[...cells].flatMap((c,i)=>road(c)?[i]:[]);
  if(roads.length<2)return cars;
  for(let i=0;i<Math.min(16,roads.length/4);i++) {
    const start=roads[Math.floor(r()*roads.length)],path=[start];
    for(let n=0;n<18;n++) {
      const choices=adjacent(path.at(-1)).filter(k=>road(cells[k])&&k!==path.at(-2));
      if(!choices.length)break;
      path.push(choices[Math.floor(r()*choices.length)]);
      if(path.at(-1)===start)break;
    }
    if(path.length<2)continue;
    if(path.at(-1)!==start)path.push(...path.slice(0,-1).reverse());
    const car=vehicle(colors[i%colors.length],false,true);
    cars.push({path,car,offset:r(),speed:(.58+r()*.56)/(path.length-1)});
  }
  return cars;
}

export class Scene {
  constructor(canvas,hooks) {
    this.canvas=canvas;this.hooks=hooks;this.world=new T.Scene();
    this.camera=new T.OrthographicCamera(-12,12,9,-9,.1,140);
    this.eye=new T.PerspectiveCamera(63,1,.025,100);
    this.eye.rotation.order='YXZ';
    this.walk=false;this.keys=new Set();this.stick=[0,0];this.tool='';
    this.orbit=new OrbitDrag((yaw,rise)=>{this.az+=yaw;this.el+=rise;this.dirty=true});
    this.down=new Map();this.rotating=false;
    this.moves=[];this.ships=[];this.trips=new Map();this.focus=-1;this.hover=-1;
    // Like Baylight, keep WebKit's GL surface off the page. Resizing a visible
    // context can leave a transparent layer behind the controls after a drill.
    const webkit=/AppleWebKit/.test(navigator.userAgent)&&!window.chrome;
    const surface=webkit?document.createElement('canvas'):canvas;
    const gl=surface.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'high-performance'})
      ||surface.getContext('webgl2',{alpha:true,antialias:false});
    if(gl) {
      if(webkit)this.front=canvas.getContext('2d',{alpha:false});
      this.renderer=new T.WebGLRenderer({canvas:surface,context:gl,alpha:true,antialias:true});
      this.renderer.outputColorSpace=T.SRGBColorSpace;
      thumbnails(document.querySelectorAll('[data-kind]'))(this.renderer);
      const key=lighting(this.world);
      key.castShadow=true;
      const sc=key.shadow.camera;
      Object.assign(sc,{left:-15,right:15,top:15,bottom:-15,near:.4,far:43});sc.updateProjectionMatrix();
      const shadowSize=innerWidth<700?1536:2048;
      key.shadow.mapSize.set(shadowSize,shadowSize);
      key.shadow.bias=-.00037;key.shadow.normalBias=.026;key.shadow.radius=2;
      Object.assign(this.renderer.shadowMap,{enabled:true,type:T.PCFShadowMap,autoUpdate:false,needsUpdate:true});
      this.ocean=water();this.sky=skyDome();this.world.add(this.ocean,this.sky);
      for(const s of [-1,1]){
        const boat=ship(s===1);this.ships.push(boat);this.world.add(boat);
      }
      const mesh=new T.PlaneGeometry(1,1).rotateX(-Math.PI/2);
      this.brush=new T.InstancedMesh(mesh,new T.MeshBasicMaterial({transparent:true,opacity:.56,depthWrite:false,depthTest:false}),W*H);
      this.brush.frustumCulled=false;this.brush.renderOrder=6;this.brush.count=0;
      this.world.add(this.brush);
      const lines=[];
      for(let x=-W/2;x<=W/2;x++)lines.push(x,0,-H/2,x,0,H/2);
      for(let z=-H/2;z<=H/2;z++)lines.push(-W/2,0,z,W/2,0,z);
      const grid=new T.BufferGeometry();
      grid.setAttribute('position',new T.Float32BufferAttribute(lines,3));
      this.grid=new T.LineSegments(grid,new T.LineBasicMaterial({color:0xdffffe,transparent:true,opacity:.41,depthWrite:false}));
      this.grid.visible=false;this.grid.position.y=DECK+.015;this.world.add(this.grid);
      surface.addEventListener('webglcontextlost',e=>{e.preventDefault();this.lost=true;hooks.lost(true)});
      surface.addEventListener('webglcontextrestored',()=>{this.lost=false;this.renderer.shadowMap.needsUpdate=true;this.dirty=true;hooks.lost(false)});
    }else{
      this.flat=canvas.getContext('2d');hooks.flat();
    }
    this.frame=this.frame.bind(this);
    this.resize();this.home();this.input();
    this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(canvas);
    requestAnimationFrame(this.frame);
  }
  resize(){
    this.w=Math.max(1,this.canvas.clientWidth);this.h=Math.max(1,this.canvas.clientHeight);
    const ratio=Math.min(devicePixelRatio,2,Math.sqrt(2360000/this.w/this.h));
    if(this.renderer)this.renderer.setSize(Math.floor(this.w*ratio),Math.floor(this.h*ratio),false);
    if(!this.renderer||this.front){this.canvas.width=Math.floor(this.w*ratio);this.canvas.height=Math.floor(this.h*ratio)}
    this.ratio=ratio;this.dirty=true;
  }
  home(){
    this.az=.51;this.el=.806;this.scale=1;this.x=0;this.z=-.2;
    this.orbit.clear();this.dirty=true;
    if(this.walk)this.street(false);
  }
  setCity(city) {
    if(this.cells===city.cells)return;
    this.cells=city.cells;
    if(this.renderer){
      release(this.land);this.land=terrain(this.cells);this.world.add(this.land);
      for(const {car} of this.moves)release(car);
      this.moves=traffic(this.cells);
      for(const {car} of this.moves)this.world.add(car);
      this.renderer.shadowMap.needsUpdate=true;
    }
    this.dirty=true;
  }
  setTool(tool){
    this.tool=tool;this.painting=null;this.hover=-1;this.orbit.clear();this.highlight([]);
    if(this.grid)this.grid.visible=!!this.tool&&tool!=='event'&&!this.walk;
    this.canvas.classList.toggle('editing',!!this.tool);
  }
  highlight(indices,ok=true) {
    this.preview=indices;this.dirty=true;
    if(!this.brush)return;
    this.brush.count=indices.length;
    this.brush.material.color.setHex(ok?this.tool==='x'||this.tool==='~'?0xff955b:0x5affd2:0xff7261);
    for(let j=0;j<indices.length;j++){
      const i=indices[j];
      this.brush.setMatrixAt(j,new T.Matrix4().makeTranslation(xOf(i),DECK+.071,zOf(i)));
    }
    this.brush.instanceMatrix.needsUpdate=true;
  }

  setGame(game,now) {
    this.game=game;this.now=now;this.dirty=true;
    const moving=game&&game.phase!=='ended'?game.calls.filter(c=>c.trip&&c.trip.back>elapsed(game,now())):[];
    for(const [id,obj] of this.trips)if(!moving.some(c=>c.id===id&&c.trip.depart===obj.trip.depart)) {
      release(obj.car);release(obj.road);this.trips.delete(id);
    }
    for(const call of moving)if(!this.trips.has(call.id)) {
      const trip=call.trip,col=parseInt(crews[call.crew].colour.slice(1),16);
      const car=vehicle(col,trip.air),road=trip.air?null:routeMesh(trip.route,col);
      this.trips.set(call.id,{car,road,trip});
      this.world.add(car);if(road)this.world.add(road);
    }
  }
  centre(i) {
    if(!valid(i))return;
    if(this.walk)this.street(false);
    this.orbit.clear();this.x=xOf(i);this.z=zOf(i);this.scale=Math.max(this.scale,1.65);this.dirty=true;
  }
  street(on,i) {
    if(!this.renderer)return;
    this.walk=on;this.orbit.clear();this.keys.clear();this.stick=[0,0];
    this.sky.visible=on;
    if(on) {
      const x=valid(i)?xOf(i):this.x,z=valid(i)?zOf(i):this.z;
      const choices=[...this.cells].flatMap((c,k)=>road(c)?[k]:[]);
      const distance=k=>(xOf(k)-x)**2+(zOf(k)-z)**2;
      const start=choices.sort((a,b)=>distance(a)-distance(b))[0]??cell(Math.round(x),Math.round(z));
      const a=adjacent(start).filter(k=>road(this.cells[k]));
      const length=k=>{
        const dx=xOf(k)-xOf(start),dz=zOf(k)-zOf(start);
        let n=1;while(road(this.cells[cell(xOf(k)+dx*n,zOf(k)+dz*n)]))n++;
        return n;
      };
      const look=a.sort((u,v)=>length(v)-length(u))[0];
      this.wx=xOf(start);this.wz=zOf(start);
      this.heading=valid(look)?Math.atan2(xOf(look)-this.wx,this.wz-zOf(look)):0;this.tilt=.06;
      this.world.background=new T.Color(0xace1f4);this.world.fog=new T.Fog(0xbee5ee,5.6,26);
    }else{
      this.world.background=null;this.world.fog=null;
    }
    this.grid.visible=!on&&!!this.tool;
    this.dirty=true;this.hooks.mode(on);
  }
  pose() {
    if(this.walk) {
      const cam=this.eye;
      this.sky.position.set(this.wx,0,this.wz);
      cam.aspect=this.w/this.h;cam.updateProjectionMatrix();
      cam.position.set(this.wx,DECK+.252,this.wz);cam.rotation.set(this.tilt,-this.heading,0,'YXZ');
      cam.updateMatrixWorld();this.cam=cam;return;
    }
    const small=this.w<610,short=this.h<450;
    const inset=this.hooks.inset();
    const available=Math.max(this.h*.65,this.h-inset);
    const span=Math.max(22.8,15.6*this.w/available);
    this.unit=Math.min(this.w/(small?23.9:span),available/(short?15.7:15.3))*this.scale;
    const cam=this.camera,w=this.w/(2*this.unit),h=this.h/(2*this.unit);
    const lift=inset*.41/this.unit;
    cam.left=-w;cam.right=w;cam.top=h-lift;cam.bottom=-h-lift;
    cam.updateProjectionMatrix();
    const az=this.az,el=this.el;
    cam.position.set(this.x+Math.sin(az)*Math.cos(el)*42,Math.sin(el)*42,this.z+Math.cos(az)*Math.cos(el)*42);
    cam.lookAt(this.x,0,this.z);cam.updateMatrixWorld();this.cam=cam;
  }
  project(i,h=G) {return this.screen(screenPoint(i,h))}
  screen(point) {
    if(!this.cam)return [-500,-500];
    const v=pt.copy(point).project(this.cam);
    if(v.z>1||v.z< -1)return [-500,-500];
    return [(v.x+1)*this.w*.5,(1-v.y)*this.h*.5];
  }
  point(x,y) {
    ray.setFromCamera({x:x*2/this.w-1,y:1-y*2/this.h},this.camera);
    const v=ray.ray.intersectPlane(plane,pt);
    return v?[v.x,v.z]:[99,99];
  }
  grab(from,to,ratio=1,turn=0){
    if(this.walk)return;
    this.orbit.clear();this.pose();
    const a=this.point(...from);
    this.scale=clamp(this.scale*ratio,.65,5);
    this.az-=turn;this.pose();
    const b=this.point(...to);
    this.x=clamp(this.x+a[0]-b[0],-CX,CX);this.z=clamp(this.z+a[1]-b[1],-CZ,CZ);
    this.dirty=true;
  }
  zoom(ratio) {this.scale=clamp(this.scale*ratio,.65,5);this.dirty=true}

  input() {
    const cv=this.canvas,down=this.down;
    const point=e=>{const rect=cv.getBoundingClientRect();return [e.clientX-rect.left,e.clientY-rect.top]};
    const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    const pair=()=>{
      const [a,b]=down.values();
      return {mid:[(a[0]+b[0])/2,(a[1]+b[1])/2],dist:distance(a,b),angle:Math.atan2(a[1]-b[1],a[0]-b[0])};
    };
    const mouse=e=>cell(...this.point(...point(e)));
    let origin,drag,mode,dead;
    const show=(i)=>{
      if(i===this.hover || this.walk || !this.tool)return;
      this.hover=i;
      this.highlight(valid(i)?[i]:[],valid(i)&&this.hooks.ok(i));
    };
    cv.onpointerdown=e=>{
      if(down.size===2||e.button===1)return;
      cv.setPointerCapture(e.pointerId);down.set(e.pointerId,point(e));
      this.orbit.clear();this.hover=-1;this.highlight([]);
      if(down.size>1){mode='pair';this.painting=null;drag=true;return}
      dead=e.pointerType==='touch'?8:4;origin=point(e);drag=false;
      const i=mouse(e);
      const brush=['r','~','.','f','x'].includes(this.tool);
      mode=this.walk?'look':e.button===2||e.shiftKey?'pan':valid(i)&&brush?'paint':'orbit';
      if(mode==='paint'){this.painting=[i];this.highlight([i])}
      else if(mode==='orbit')show(i);
      cv.classList.add('pressed');
    };
    cv.onpointermove=e=>{
      if(!down.has(e.pointerId)) {
        if(!down.size&&e.pointerType==='mouse'&&this.tool)show(mouse(e));return;
      }
      let from=down.get(e.pointerId);
      const p=point(e),prev=down.size===2?pair():null;down.set(e.pointerId,p);
      if(mode==='pair'){
        if(!prev||this.walk)return;
        const next=pair();
        if(prev.dist>15&&next.dist>15)this.grab(prev.mid,next.mid,next.dist/prev.dist,next.angle-prev.angle);
        return;
      }
      if(!drag){
        const d=distance(p,origin);if(d<dead)return;
        from=origin.map((x,i)=>x+(p[i]-x)*dead/d);drag=true;
      }
      if(mode==='paint'&&this.painting) {
        const i=mouse(e);
        if(valid(i)&&i!==this.painting.at(-1)){
          const cells=new Set([...this.painting,...line(this.painting.at(-1),i)]);
          this.painting=[...cells];this.highlight(this.painting);
        }
      }else if(mode==='pan')this.grab(from,p);
      else if(mode==='look'){
        this.heading-=(p[0]-from[0])*lookGain;
        this.tilt=clamp(this.tilt+(p[1]-from[1])*lookGain,-1.23,1.34);this.dirty=true;
      }else if(mode==='orbit'){
        if(this.preview.length)this.highlight([]);
        this.orbit.add(p[0]-from[0],p[1]-from[1],this.el,.30,1.52);
      }
    };
    const finish=e=>{
      if(!down.delete(e.pointerId))return;
      if(down.size)return;
      const paint=this.painting;
      this.painting=null;this.hover=-1;this.highlight([]);cv.classList.remove('pressed');
      if(e.type!=='pointerup'||this.walk||!this.cells)return;
      if(paint&&mode==='paint')this.hooks.act(paint);
      else if(!drag&&mode==='orbit'&&distance(point(e),origin)<=dead){
        const i=mouse(e);
        if(valid(i))this.hooks.act([i]);else this.hooks.outside();
      }
    };
    cv.onpointerup=cv.onpointercancel=cv.onlostpointercapture=finish;
    cv.onpointerleave=()=>{if(!down.size){this.hover=-1;this.highlight([])}};
    cv.oncontextmenu=e=>e.preventDefault();
    cv.addEventListener('wheel',e=>{
      e.preventDefault();if(!this.walk)this.grab(point(e),point(e),wheelZoom(e));
    },{passive:false});
    addEventListener('keydown',e=>{
      if(e.target.matches('input,textarea,select')||document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey)return;
      if(['ArrowUp','ArrowDown','ArrowRight','ArrowLeft','KeyW','KeyA','KeyS','KeyD'].includes(e.code)){
        e.preventDefault();this.keys.add(e.code);
      }
      if(!this.walk&&e.key==='=')this.zoom(1.24);
      if(!this.walk&&e.key==='-')this.zoom(1/1.24);
    });
    addEventListener('keyup',e=>this.keys.delete(e.code));
    addEventListener('blur',()=>{this.keys.clear();this.stick=[0,0];this.down.clear();this.orbit.clear();this.painting=null;this.highlight([])});
    document.addEventListener('visibilitychange',()=>{this.dirty=true;this.last=null});
  }

  steer(dt) {
    const key=k=>this.keys.has(k)?1:0;
    const u=key('ArrowRight')+key('KeyD')-key('ArrowLeft')-key('KeyA')+this.stick[0];
    const v=key('ArrowUp')+key('KeyW')-key('ArrowDown')-key('KeyS')+this.stick[1];
    if(!u&&!v)return;
    if(!this.walk) {
      this.az-=u*dt*1.5;this.el=clamp(this.el+v*dt*1.2,.3,1.52);
    } else {
      const d=dt*1.85/Math.max(1,Math.hypot(u,v)),s=Math.sin(this.heading),c=Math.cos(this.heading);
      const dx=(u*c+v*s)*d,dz=(u*s-v*c)*d;
      const free=(x,z)=>{const i=cell(x,z);
        return valid(i)&&(!'thmdqkl'.includes(this.cells[i])||Math.max(Math.abs(x-xOf(i)),Math.abs(z-zOf(i)))>.44);
      };
      if(free(this.wx+dx,this.wz))this.wx+=dx;
      if(free(this.wx,this.wz+dz))this.wz+=dz;
    }
    this.dirty=true;
  }
  animate(sec) {
    for(const {car,path,offset,speed} of this.moves){
      motion(path,(sec*speed+offset)%1,car);car.translateX(.114);car.position.y-=.039;
    }
    if(this.ocean)this.ocean.material.uniforms.time.value=sec;
    this.ships.forEach((boat,i)=>{
      boat.position.set(i?8.54*Math.cos(sec*.014+1.02):-10.56+Math.cos(sec*.023)*.64,0,
        i?7.46+Math.sin(sec*.11)*.28:6.85*Math.cos(sec*.037+.34));
      boat.rotation.y=i?-1.60+Math.cos(sec*.11)*.19:Math.sin(sec*.037+.34)>0?Math.PI:0;
      const here=cell(boat.position.x,boat.position.z);
      boat.visible=!valid(here)||this.cells[here]==='~'&&adjacent(here).every(i=>sea(this.cells[i]));
    });
    if(this.game) {
      const t=elapsed(this.game,this.now());
      for(const [id,{car,road,trip}] of this.trips){
        if(t>trip.back){release(car);release(road);this.trips.delete(id);continue}
        const ret=t>=trip.arrive;
        const f=ret?1-(t-trip.arrive)/(trip.back-trip.arrive):(t-trip.depart)/(trip.arrive-trip.depart);
        motion(trip.route,clamp(f,0,1),car,trip.air);
        if(ret)car.rotation.y+=Math.PI;
        if(car.userData.rotor)car.userData.rotor.rotation.y=sec*18;
        if(road)road.visible=!ret;
        if(!this.walk&&!ret)this.hooks.travel(id,this.screen(car.position));
      }
    }
  }
  frame(now){
    requestAnimationFrame(this.frame);
    if(!this.cells||document.hidden||this.lost)return;
    const dt=Math.min(.06,(now-(this.last||now))/1000);this.last=now;
    this.orbit.tick(now);this.steer(dt);
    const active=this.trips.size&&this.game?.phase==='live';
    if(!this.dirty && !active && (reduce.matches||now-this.drawn<49))return;
    if(this.dirty) {
      this.pose();this.hooks.position();this.dirty=false;
    }
    this.drawn=now;
    this.animate(reduce.matches?0:now*.001);
    if(this.renderer){
      this.renderer.render(this.world,this.cam);
      this.front?.drawImage(this.renderer.domElement,0,0);
    }
    else this.drawPlan();
  }
  // Keep the editor and dispatch board usable if WebGL is disabled.
  drawPlan() {
    const c=this.flat;
    const colors={r:'#5e7582',b:'#e3c497',h:'#ea9558',p:'#93c858',f:'#3c9258',m:'#ff8078',d:'#609ace',q:'#dbb068',k:'#9a7a6b',l:'#deded4',t:'#486e89','.':'#a3cc6a'};
    c.setTransform(this.ratio,0,0,this.ratio,0,0);
    c.fillStyle='#237591';c.fillRect(0,0,this.w,this.h);
    const o=this.project(CZ*W+CX),a=this.project(CZ*W+CX+1),b=this.project((CZ+1)*W+CX);
    c.save();c.transform(a[0]-o[0],a[1]-o[1],b[0]-o[0],b[1]-o[1],...o);
    for(let i=0;i<W*H;i++){
      const kind=this.cells[i],x=xOf(i),z=zOf(i);
      if(kind==='~')continue;
      c.fillStyle=colors[kind];c.fillRect(x-.495,z-.495,.99,.99);
      if('mkqdhlt'.includes(kind)){
        c.fillStyle='white';c.font='bold .45px sans-serif';c.textAlign='center';
        c.fillText(({m:'+',k:'P',q:'HQ',d:'D',h:'⌂',l:'L',t:'▥'})[kind],x,z+.16);
      }
    }
    c.fillStyle='#72ffc8aa';for(const i of this.preview||[])c.fillRect(xOf(i)-.5,zOf(i)-.5,1,1);
    c.lineWidth=.09;c.strokeStyle='#fbdda8';
    for(const {trip,car} of this.trips.values()){
      c.beginPath();for(const i of trip.route)c.lineTo(xOf(i),zOf(i));c.stroke();
      c.fillStyle='#fff';c.fillRect(car.position.x-.18,car.position.z-.18,.36,.36);
    }
    c.restore();
  }
}
