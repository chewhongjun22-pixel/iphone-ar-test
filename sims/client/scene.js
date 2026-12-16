import * as T from './three.module.js';
import {OrbitDrag,wheelZoom,lookGain} from './orbit.js';
import {W,H,CX,CZ,xOf,zOf,seed,road,sea,cell,line,valid,clamp,adjacent,paved,closedRoad,bridge,bridgeStroke} from './city.js';
import {crews,elapsed} from './engine.js';
import {G,DECK,Kit,mini,release,terrain,water,ship,vehicle,skyDome} from './model.js';
import {townModel,townMini,surroundings,roofHeight,townSky,orientation} from './town.js';
import {bridgeView,onDeck} from './quay.js';
import {CrossingPieces,FieldPieces,miniature,effectArt,effectMini} from './pieces.js';
import {runnerAt} from './crossing.js';
import {boosted} from './flags.js';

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
// Frame an exterior from the side of the street. A camera at the middle
// of the adjoining cell can be directly under an elevated walkway.
function frontage(city,i){
  const x=xOf(i),z=zOf(i),yaw=orientation(city,i);
  const options=[];
  for(const near of adjacent(i)){
    if(!paved(city.cells[near]))continue;
    const dx=xOf(near)-x,dz=zOf(near)-z;
    const front=dx*Math.sin(yaw)+dz*Math.cos(yaw);
    for(const s of [-1,1]){
      const sign=s*dz,side=-s*dx;
      const along=cell(x+dx+sign,z+dz+side);
      const offset=paved(city.cells[along])?.67:.365;
      options.push({x:x+dx*1.13+sign*offset,z:z+dz*1.13+side*offset,score:front+offset*2});
    }
  }
  return options.sort((a,b)=>b.score-a.score)[0];
}
const cached=new Map();
export function buildThumbnails(renderer){
  const buttons=document.querySelectorAll('#tools [data-kind],#tools [data-effect]:not([data-effect=remove])');
  thumbnails(buttons)(renderer);
}
export function thumbnails(buttons) {
  return (renderer)=>{
    if(!renderer)return;
    const tmp=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,12);
    lighting(tmp);
    let drawn=false;
    for(const button of buttons){
      const unit=button.dataset.model,pad=button.dataset.effect;
      const kind=button.dataset.kind;if(unit==null&&!pad&&(!kind||kind==='x'))continue;
      const town=button.hasAttribute('data-town'),key=pad?'effect'+pad:unit!=null?'piece'+unit:(town?'town':'island')+kind;
      if(!cached.has(key)) {
        if(!drawn){renderer.setSize(144,126,false);drawn=true}
        const item=pad?effectMini(pad):unit!=null?miniature(+unit):town?townMini(kind):mini(kind);
        if(unit!=null)item.scale.setScalar([.416,.221,.243][unit%3]);
        const bounds=new T.Box3().setFromObject(item,true);
        const centre=bounds.getCenter(new T.Vector3());
        const half=Math.max(.72,bounds.max.y*.54+.19);
        camera.left=-half*1.15;camera.right=-camera.left;camera.top=half;camera.bottom=-half;
        camera.position.set(2.25,2.35,3.46).add(centre);
        camera.lookAt(centre);camera.updateProjectionMatrix();tmp.add(item);
        renderer.render(tmp,camera);cached.set(key,renderer.domElement.toDataURL());
        release(item);
      }
      const img=document.createElement('img');img.alt='';img.src=cached.get(key);
      button.querySelector('.model')?.replaceChildren(img);
    }
    return drawn;
  };
}
// The graph includes the centres of the base and destination. Vehicles in
// the exercise town stop at the kerb on the two short access legs instead.
const setback=.72;
function routeMesh(route,tint,town=false) {
  const k=new Kit();
  for(let n=1;n<route.length;n++){
    const a=route[n-1],b=route[n];
    const dx=xOf(b)-xOf(a),dz=zOf(b)-zOf(a);
    const begin=town&&n===1?setback:0,end=town&&n===route.length-1?1-setback:1;
    const x=xOf(a)+dx*(begin+end)*.5,z=zOf(a)+dz*(begin+end)*.5;
    const size=town?.056:.098;
    k.place(x,DECK+(town?.01:.029),z).box(0,0,0,dx?end-begin:size,town?.006:.025,dz?end-begin:size,tint);
  }
  return k.group(false);
}
function motion(path,t,obj,air=false,town=false) {
  const trim=town&&!air?setback:0;
  const j=trim+clamp(t,0,.999999)*(path.length-1-2*trim);
  const n=Math.floor(j),a=path[n],b=path[n+1],f=j-n;
  const dx=xOf(b)-xOf(a),dz=zOf(b)-zOf(a);
  obj.position.set(xOf(a)+f*dx,DECK+(trim?.003:.041)+(air?.26+Math.sin(Math.PI*t)*2.25:0),zOf(a)+f*dz);
  let heading=Math.atan2(dx,dz);
  if(trim){
    // Round bends at junctions, keeping the body aligned to the tangent.
    const m=f<.5?n:n+1,r=.16;
    if(m>0&&m+1<path.length&&Math.abs(j-m)<r){
      const p=path[m],u=(j-m+r)/(2*r),v=1-u;
      const inX=xOf(p)-xOf(path[m-1]),inZ=zOf(p)-zOf(path[m-1]);
      const outX=xOf(path[m+1])-xOf(p),outZ=zOf(path[m+1])-zOf(p);
      obj.position.x=xOf(p)+r*(u*u*outX-v*v*inX);
      obj.position.z=zOf(p)+r*(u*u*outZ-v*v*inZ);
      heading=Math.atan2(inX*v+outX*u,inZ*v+outZ*u);
    }
  }
  obj.rotation.y=heading;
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
    this.aerial=new T.PerspectiveCamera(36,1,.048,125);
    this.eye=new T.PerspectiveCamera(63,1,.025,100);
    this.eye.rotation.order='YXZ';
    this.walk=false;this.followId=-1;this.keys=new Set();this.stick=[0,0];this.tool='';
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
      buildThumbnails(this.renderer);
      const key=this.key=lighting(this.world);
      this.fill=this.world.children.find(c=>c.isHemisphereLight);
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
    const lastWidth=this.w,lastHeight=this.h;
    this.w=Math.max(1,this.canvas.clientWidth);this.h=Math.max(1,this.canvas.clientHeight);
    const ratio=Math.min(devicePixelRatio,2,Math.sqrt(2360000/this.w/this.h));
    if(this.renderer)this.renderer.setSize(Math.floor(this.w*ratio),Math.floor(this.h*ratio),false);
    if(!this.renderer||this.front){this.canvas.width=Math.floor(this.w*ratio);this.canvas.height=Math.floor(this.h*ratio)}
    this.ratio=ratio;this.dirty=true;
    const portrait=(w,h)=>w<660&&h>w*1.14;
    if(this.town&&!this.game&&!this.walk&&!this.overhead&&lastWidth&&
      portrait(lastWidth,lastHeight)!==portrait(this.w,this.h))this.home();
    if(this.game?.course&&!this.walk&&!this.overhead&&
       (Math.abs(lastWidth-this.w)>60||this.game.mode==='crossing'&&Math.abs(lastHeight-this.h)>75))this.home();
  }
  home(){
    const upright=this.town&&this.w<660&&this.h>this.w*1.14;
    this.az=upright?-1.48:this.town?-.28:.51;this.el=upright?.93:this.town?.744:.806;
    this.scale=this.town?1.24:1;this.x=upright?-1.55:0;this.z=upright?0:this.town?1.25:-.2;
    if(this.game?.course){
      const xs=this.game.course.map(xOf),zs=this.game.course.map(zOf);
      const x=(Math.min(...xs)+Math.max(...xs))*.5,z=(Math.min(...zs)+Math.max(...zs))*.5;
      const width=Math.max(...xs)-Math.min(...xs),depth=Math.max(...zs)-Math.min(...zs);
      const rotate=!!upright!==(depth>width);
      this.x=x-(rotate?.63:0);this.z=z+(rotate?0:.72);
      this.az=rotate?-1.51:-.16;this.el=upright?1.12:1.016;
      this.scale=upright?1.12:1.3;
      // Keep the two starts and all flags in view on unusually long or
      // narrow custom towns. Don't apply this limit to a manual zoom.
      const spanX=rotate?depth:width,spanZ=rotate?width:depth;
      const unit=upright?Math.min(this.w/16.7,this.h/19.4):
        Math.min(this.w/(this.w<610?23.9:Math.max(22.8,15.6*this.w/this.h)),this.h/(this.h<450?15.7:15.3));
      const reserve=this.game.mode==='crossing'&&upright?144:this.h<410?83:112;
      const fit=Math.min((this.w-(this.w>630?124:76))/Math.max(3.5,spanX+.15*spanZ),
        (this.h-reserve)/Math.max(3.5,.92*spanZ+.13*spanX));
      this.scale=clamp(Math.min(this.scale*Math.max(1,Math.min(1.7,11/Math.max(spanX,spanZ))),fit/unit),.65,2.2);
    }
    if(this.overhead){this.az=0;this.x=0;this.z=0;this.scale=1}
    this.orbit.clear();this.dirty=true;
    if(this.walk)this.street(false);
  }
  gridView(){
    this.overhead=true;this.home();
    this.setTool(this.tool);
  }
  setCity(city) {
    const town=city.theme==='town';
    const pieces=JSON.stringify(city.defences||[]);
    if(this.prepared!==pieces){
      this.prepared=pieces;this.dirty=true;
      release(this.defences);this.defences=null;
      if(this.renderer&&city.defences?.length){
        this.defences=effectArt({pads:city.defences},true);
        this.defences.visible=!this.game;
        this.world.add(this.defences);
      }
    }
    const same=this.cells===city.cells&&this.city?.mods===city.mods&&town===this.town&&
      (!town||this.city?.name===city.name);
    this.city=city;
    if(same)return;
    const swapped=town!==this.town;
    this.cells=city.cells;this.town=town;
    this.cityRoads=Array.from(city.cells,(k,i)=>road(k)?i:-1).filter(valid);
    if(swapped){
      this.overhead=false;
      if(town&&this.flat)this.gridView();else this.home();
      this.setTool(this.tool);
    }
    if(this.renderer){
      if(swapped){
        if(town&&!this.woods){
          this.woods=surroundings();this.fairSky=townSky();this.world.add(this.woods,this.fairSky);
        }
        if(this.woods)this.woods.visible=town;
        this.ocean.visible=!town;
        this.key.position.set(...(town?[12,14,4]:[-8,14,6]));
        this.key.color.setHex(town?0xfff7eb:LIGHT);this.key.intensity=town?2.61:2.06;
        this.fill.color.setHex(town?0xdce5f6:0xedf7ff);
        this.fill.groundColor.setHex(town?0xcfcac3:0xffefcf);this.fill.intensity=town?1.26:1.88;
        this.key.shadow.normalBias=town?.009:.026;
        this.grid.position.y=DECK+(town?.021:.015);
      }
      release(this.land);this.land=town?townModel(city):terrain(this.cells);this.world.add(this.land);
      for(const {car} of this.moves)release(car);
      this.moves=town?[]:traffic(this.cells);
      for(const {car} of this.moves)this.world.add(car);
      this.renderer.shadowMap.needsUpdate=true;
    }
    this.dirty=true;
  }
  route(path,tint){
    release(this.previewRoad);this.previewRoad=null;
    if(path&&this.renderer){
      this.previewRoad=routeMesh(path,parseInt(tint.slice(1),16),this.town);this.world.add(this.previewRoad);
    }
    this.dirty=true;
  }
  setTool(tool){
    this.tool=tool;this.painting=null;this.hover=-1;this.orbit.clear();this.highlight([]);
    if(this.grid){
      this.grid.visible=!!(this.tool||this.overhead)&&tool!=='event'&&!this.walk;
      this.grid.material.depthTest=!this.overhead;
      this.grid.material.opacity=this.overhead?.26:.41;
      this.grid.renderOrder=4;
    }
    this.canvas.classList.toggle('editing',!!this.tool);
  }
  highlight(indices,ok=true) {
    if(this.tool==='b'&&indices.length)indices=bridgeStroke(this.cells,indices);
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
    const match=!!game?.course,was=!!this.game?.course,changed=game?.mode!==this.game?.mode;
    if(this.followId>=0&&changed)this.street(false);
    const fresh=match&&(changed||game.round!==this.game.round);
    if(changed&&this.pieces){this.pieces.dispose();this.pieces=null}
    this.game=game;this.now=now;this.dirty=true;
    if(this.defences)this.defences.visible=!game;
    if(match&&this.renderer){
      this.pieces??=game.mode==='crossing'?new CrossingPieces(this.world):new FieldPieces(this.world);
      this.pieces.sync(game);
    }
    if(fresh||was&&!game)this.home();
    const moving=game&&game.phase!=='ended'?game.calls.filter(c=>c.trip&&c.trip.back>elapsed(game,now())):[];
    for(const [id,obj] of this.trips)if(!moving.some(c=>c.id===id&&c.trip.depart===obj.trip.depart)) {
      release(obj.car);release(obj.road);this.trips.delete(id);
    }
    for(const c of moving)if(this.trips.has(c.id))this.trips.get(c.id).trip=c.trip;
    for(const call of moving)if(!this.trips.has(call.id)) {
      const trip=call.trip,col=parseInt(crews[call.crew].colour.slice(1),16);
      const car=vehicle(col,trip.air),road=trip.air?null:routeMesh(trip.route,col,this.town);
      if(this.town&&!trip.air)car.scale.setScalar(.53);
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
    this.followId=-1;
    this.walk=on;this.orbit.clear();this.keys.clear();this.stick=[0,0];
    this.sky.visible=on&&!this.town;
    if(on) {
      const x=valid(i)?xOf(i):this.x,z=valid(i)?zOf(i):this.z;
      const choices=[...this.cells].flatMap((c,k)=>paved(c)?[k]:[]);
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
      if(this.town) {
        this.tilt=.14;
        if(bridge(this.cells[start])&&(!valid(i)||i===start)){
          const view=bridgeView(this.cells,start);
          if(view){
            this.wx=view.x;this.wz=view.z;
            this.heading=Math.atan2(xOf(start)-view.x,view.z-zOf(start));this.tilt=.055;
          }
        }else if(valid(i)&&i!==start) {
          const view=frontage(this.city,i);
          if(view){this.wx=view.x;this.wz=view.z}
          this.heading=Math.atan2(x-this.wx,this.wz-z);
          const away=Math.hypot(x-this.wx,z-this.wz);
          this.tilt=Math.max(.025,Math.atan2(roofHeight(this.city,i)-DECK,Math.max(.5,away-.24))*.5);
        }
      }
      this.world.background=new T.Color(0xace1f4);
      this.world.fog=this.town?new T.FogExp2(0xc8d0d5,.042):new T.Fog(0xbee5ee,5.6,26);
    }else{
      this.world.background=null;this.world.fog=null;
    }
    this.grid.visible=!on&&!!(this.tool||this.overhead);
    this.dirty=true;this.hooks.mode(on);
  }
  follow(id){
    if(!this.pieces||!this.pieces.models[id])return;
    if(!this.walk)this.street(true);
    this.followId=id;this.heading=0;this.tilt=id%3===2?.59:.277;
    // Steering runs before the first camera frame. Bind a fast first
    // joystick input to this runner, even immediately after swapping sides.
    if(this.game.mode==='crossing')this.followYaw=runnerAt(this.game,elapsed(this.game,this.now())).angle;
    this.orbit.clear();this.dirty=true;this.hooks.mode(true);
  }
  followPose(){
    const item=this.pieces.models[this.followId],cam=this.eye,id=this.followId;
    const {x,y,z}=item.model.position;
    const running=this.game.mode==='crossing';
    const air=id%3===2,arm=running?.39:air?1.36:id%3===1?.59:.46;
    const yaw=item.angle+this.heading-(running?0:.26);
    this.followYaw=yaw;
    const dx=-Math.sin(yaw),dz=-Math.cos(yaw);
    let length=arm;
    if(!air){
      // Bring the lens in when a corner is behind it.
      for(let r=.115;r<=arm;r+=.028){
        const px=x+dx*r,pz=z+dz*r,i=cell(px,pz);
        if(valid(i)&&'auscjvomqd'.includes(this.cells[i])&&
           Math.abs(xOf(i)-px)<.485&&Math.abs(zOf(i)-pz)<.485){length=Math.max(.12,r-.04);break}
      }
    }
    const aim=y+(running?.102:air?-.13:id%3===1?.074:.055);
    const tilt=clamp(this.tilt,air?.08:.02,air?1.31:1.22);
    const r=length*Math.cos(tilt);
    cam.position.set(x+dx*r,aim+length*Math.sin(tilt),z+dz*r);
    cam.aspect=this.w/this.h;cam.fov=cam.aspect<.84?76:59;
    cam.updateProjectionMatrix();cam.lookAt(x,aim,z);cam.updateMatrixWorld();
    this.cam=cam;this.fairSky.position.copy(cam.position);
  }
  pose() {
    if(this.fairSky)this.fairSky.visible=this.town&&(this.walk||!this.overhead);
    if(this.walk) {
      if(this.followId>=0){this.followPose();return}
      const cam=this.eye;
      this.sky.position.set(this.wx,0,this.wz);
      if(this.town)this.fairSky.position.set(this.wx,0,this.wz);
      cam.aspect=this.w/this.h;cam.fov=this.town?(cam.aspect<.76?78:68):63;cam.updateProjectionMatrix();
      cam.position.set(this.wx,DECK+(this.town?.076:.252),this.wz);cam.rotation.set(this.tilt,-this.heading,0,'YXZ');
      cam.updateMatrixWorld();this.cam=cam;return;
    }
    const small=this.w<610,short=this.h<450;
    const inset=this.hooks.inset();
    const available=Math.max(this.h*.65,this.h-inset);
    const span=Math.max(22.8,15.6*this.w/available);
    const portrait=this.w<660&&this.h>this.w*1.14;
    this.unit=this.overhead?Math.min(this.w/(W+2.6),available/(H+2))*this.scale:
      Math.min(this.w/(small?23.9:span),available/(short?15.7:15.3))*this.scale;
    if(this.town&&!this.overhead&&this.renderer){
      if(portrait)this.unit=Math.min(this.w/16.7,available/19.4)*this.scale;
      const cam=this.aerial;cam.fov=portrait?46:36;
      const r=this.h/(2*this.unit*Math.tan(Math.PI*cam.fov/360));
      const az=this.az,el=Math.max(this.el,Math.asin(Math.min(.83,2.15/r)));
      // Leave room above the far edge for pins on very short screens.
      const lift=short?.04:portrait&&this.h<550?.18:.41;
      cam.setViewOffset(this.w,this.h,0,inset*lift,this.w,this.h);cam.updateProjectionMatrix();
      cam.position.set(this.x+Math.sin(az)*Math.cos(el)*r,Math.sin(el)*r,this.z+Math.cos(az)*Math.cos(el)*r);
      cam.lookAt(this.x,0,this.z);cam.updateMatrixWorld();this.cam=cam;
      this.fairSky.position.copy(cam.position);return;
    }
    const cam=this.camera,w=this.w/(2*this.unit),h=this.h/(2*this.unit);
    const lift=inset*.41/this.unit;
    cam.left=-w;cam.right=w;cam.top=h-lift;cam.bottom=-h-lift;
    cam.updateProjectionMatrix();
    const az=this.az,el=this.overhead?Math.PI*.5-.0001:this.el;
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
    ray.setFromCamera({x:x*2/this.w-1,y:1-y*2/this.h},this.walk?this.camera:(this.cam||this.camera));
    const v=ray.ray.intersectPlane(plane,pt);
    return v?[v.x,v.z]:[99,99];
  }
  pick(x,y){
    const base=this.point(x,y);
    if(this.game?.mode==='crossing'||this.tool.startsWith('defence:')){
      // Board taps use the same street plane as the glowing targets.
      const i=cell(...base);
      const streets=this.game?.streets||this.cityRoads;
      if(streets.includes(i))return i;
      let best=19,near=i;
      for(const j of streets){
        const [a,b]=this.project(j,DECK+.016),d=Math.hypot(a-x,b-y);
        if(d<best){best=d;near=j}
      }
      return near;
    }
    if(!this.town||this.flat||this.tool&&this.tool!=='event'&&this.tool!=='x')return cell(...base);
    // A tall block can project across several other lots. Intersect only
    // simple lot bounds, never the thousands of instanced window parts.
    let hit=cell(...base),best=Infinity;
    const box=new T.Box3(),p=new T.Vector3();
    for(let i=0;i<this.cells.length;i++){
      if(!'auscjvqdom'.includes(this.cells[i]))continue;
      const u=xOf(i),v=zOf(i);
      box.min.set(u-.37,G,v-.35);box.max.set(u+.37,roofHeight(this.city,i)-.041,v+.35);
      if(ray.ray.intersectBox(box,p)){
        const d=p.distanceToSquared(ray.ray.origin);if(d<best){best=d;hit=i}
      }
    }
    return hit;
  }
  grab(from,to,ratio=1,turn=0){
    if(this.walk)return;
    this.orbit.clear();this.pose();
    const a=this.point(...from);
    this.scale=clamp(this.scale*ratio,.65,5);
    if(!this.overhead)this.az-=turn;
    this.pose();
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
    const mouse=e=>this.pick(...point(e));
    let origin,drag,mode,dead;
    const show=(i)=>{
      if(i===this.hover || this.walk || !this.tool)return;
      this.hover=i;
      this.highlight(valid(i)?[i]:[],valid(i)&&this.hooks.ok(i));
    };
    cv.onpointerdown=e=>{
      if(down.size===2||e.button===1)return;
      // A tap can arrive between closing the plan and the next animation
      // frame. Pick against the new bounds, especially on mobile WebKit.
      if(this.w!==cv.clientWidth||this.h!==cv.clientHeight)this.resize();
      if(this.dirty&&!this.walk)this.pose();
      cv.setPointerCapture(e.pointerId);down.set(e.pointerId,point(e));
      this.orbit.clear();this.hover=-1;this.highlight([]);
      if(down.size>1){mode='pair';this.painting=null;drag=true;return}
      dead=e.pointerType==='touch'?8:4;origin=point(e);drag=false;
      const i=mouse(e);
      const brush=['r','b','~','.','f','x'].includes(this.tool);
      mode=this.walk?'look':e.button===2||e.shiftKey?'pan':valid(i)&&brush?'paint':this.overhead?'slide':'orbit';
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
      }else if(mode==='pan'||mode==='slide')this.grab(from,p);
      else if(mode==='look'){
        if(this.followId>=0){
          this.heading-=(p[0]-from[0])*.008;
          this.tilt=clamp(this.tilt+(p[1]-from[1])*.006,.025,1.22);
        }else{
          this.heading-=(p[0]-from[0])*lookGain;
          this.tilt=clamp(this.tilt+(p[1]-from[1])*lookGain,-1.23,1.34);
        }
        this.dirty=true;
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
      else if(!drag&&(mode==='orbit'||mode==='slide')&&distance(point(e),origin)<=dead){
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
      if(e.defaultPrevented||e.target.matches('input,textarea,select')||document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey)return;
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
    if(this.followId>=0){
      this.hooks.drive?.(u,v,this.followYaw??0);return;
    }
    if(!u&&!v)return;
    if(this.overhead&&!this.walk){
      this.x=clamp(this.x+u*dt*7/this.scale,-CX,CX);
      this.z=clamp(this.z-v*dt*7/this.scale,-CZ,CZ);
    }else if(!this.walk) {
      this.az-=u*dt*1.5;this.el=clamp(this.el+v*dt*1.2,.3,1.52);
    } else {
      const d=dt*(this.town?.39:1.85)/Math.max(1,Math.hypot(u,v)),s=Math.sin(this.heading),c=Math.cos(this.heading);
      const dx=(u*c+v*s)*d,dz=(u*s-v*c)*d;
      const free=(x,z)=>{const i=cell(x,z);
        if(this.town&&bridge(this.cells[i]))return onDeck(this.cells,i,x,z);
        return valid(i)&&(!this.town||this.cells[i]!=='~')&&
          (!'thmdqklausjcvo'.includes(this.cells[i])||Math.max(Math.abs(x-xOf(i)),Math.abs(z-zOf(i)))>.45);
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
      if(this.town){boat.visible=false;return}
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
        const leave=trip.leave??trip.arrive,ret=t>=leave;
        const f=ret?1-(t-leave)/(trip.back-leave):(t-trip.depart)/(trip.arrive-trip.depart);
        motion(trip.route,clamp(f,0,1),car,trip.air,this.town);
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
    const match=!!this.game?.course,t=match?elapsed(this.game,this.now()):0;
    const crossing=this.game?.mode==='crossing';
    let active=match&&this.game.phase==='live'&&(crossing?runnerAt(this.game,t).going:
      this.game.units.some(u=>u.arrive>t||boosted(u,t)));
    const idleFlight=match&&!crossing&&this.game.phase==='live'&&!reduce.matches&&this.pieces;
    if(idleFlight&&!active&&now-this.drawn>=(this.followId>=0?34:83))this.dirty=true;
    if(this.trips.size&&this.game?.phase==='live'){
      const time=elapsed(this.game,this.now());
      for(const {trip} of this.trips.values()){
        // A team getting upstairs or waiting for a report needs the UI
        // clock but no moving 3D vehicle. Draw one last frame at the kerb.
        if(trip.air||time<trip.arrive||time>=(trip.leave??trip.arrive)){
          active=true;break;
        }
      }
    }
    if(!active&&this.moving)this.dirty=true;
    this.moving=active;
    if(!this.dirty && !active && (this.town||reduce.matches||now-this.drawn<49))return;
    if(this.pieces)this.pieces.animate(this.game,t,this.followId,reduce.matches,this.unit||55,dt);
    const cameraMoved=this.dirty||this.followId>=0;
    if(cameraMoved) {
      this.pose();this.hooks.position();this.dirty=false;
    }
    this.drawn=now;
    this.animate(reduce.matches?0:now*.001);
    if(match)this.hooks.units?.(t,cameraMoved);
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
    if(this.town)Object.assign(colors,{a:'#949894',u:'#646d71',s:'#aaa497',c:'#867a68',j:'#515d66',y:'#7c8873',v:'#7d8283',o:'#627173',f:'#445238','.':'#858d62',r:'#535556'});
    c.fillStyle=this.town?'#364733':'#237591';c.fillRect(0,0,this.w,this.h);
    const o=this.project(CZ*W+CX),a=this.project(CZ*W+CX+1),b=this.project((CZ+1)*W+CX);
    c.save();c.transform(a[0]-o[0],a[1]-o[1],b[0]-o[0],b[1]-o[1],...o);
    for(let i=0;i<W*H;i++){
      const kind=this.cells[i],x=xOf(i),z=zOf(i);
      if(kind==='~'&&!this.town)continue;
      c.fillStyle=sea(kind)&&this.town?'#307790':colors[kind];c.fillRect(x-.495,z-.495,.99,.99);
      if(bridge(kind)&&this.town){
        c.fillStyle='#eec58c';c.fillRect(x-.32,z-.32,.64,.64);
        for(const j of adjacent(i))if(paved(this.cells[j]))
          c.fillRect(x-.32+(xOf(j)-x)*.18,z-.32+(zOf(j)-z)*.18,.64,.64);
      }
      if(closedRoad(kind)){
        c.fillStyle='#ae4719';c.fillRect(x-.49,z-.49,.98,.98);
        c.fillStyle='white';c.font='bold .64px sans-serif';c.textAlign='center';c.fillText('×',x,z+.2);
      }else if('mkqdhltausjcyvo'.includes(kind)){
        c.fillStyle='white';c.font='bold .45px sans-serif';c.textAlign='center';
        c.fillText(({m:'+',k:'P',q:'HQ',d:'D',h:'⌂',l:'L',t:'▥',a:'B',u:'H',s:'S',j:'T',c:'C',y:'M',v:'V',o:'O'})[kind],x,z+.16);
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
