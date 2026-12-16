import {
  BoxGeometry,CatmullRomCurve3,Euler,Group,MathUtils,Mesh,MeshStandardMaterial,Quaternion,
  PlaneGeometry,ShaderMaterial,Vector3
} from '../vendor/three.module.js';
import {lookGain} from './orbit.js';

// A closed sightseeing circuit. The five destinations are shared with the
// playable mission. The intermediate points round the waterfront turns and
// clear the observation wheel, conservatories, SkyPark and CBD rooftops.
export class ExploreRoute {
  constructor(stops) {
    this.stops=stops;
    const lifts=[0,0,53,27,14];
    const sites=stops.map(({x,y,z},i)=>new Vector3(x,y+lifts[i],z));
    const knots=[
      [-510,317,465],[-335,193,246],[-245,135,80],[-142,134,-72],sites[0],
      [-160,126,-302],[-375,120,-275],sites[1],[-509,151,-486],[-306,177,-615],
      [35,186,-557],sites[2],[526,167,-408],[674,143,-164],[580,141,80],
      sites[3],[346,184,341],[209,256,229],sites[4],[42,239,-87],[-325,251,-101],
      [-734,346,-127],[-1032,349,59],[-1082,346,406],[-796,340,589]
    ].map(p=>p.isVector3?p:new Vector3(...p));
    const curve=new CatmullRomCurve3(knots,true);
    // Sample once. Time is based on distance, with a slow glide past each
    // landmark. No path integration or per-frame curve allocation is needed.
    const steps=32,count=knots.length*steps;
    const samples=this.samples=[];
    for(let i=0;i<=count;i++){
      const p=curve.getPoint(i/count);
      const prev=samples[i-1];
      samples.push({p,metres:prev?prev.metres+p.distanceTo(prev.p):0,time:0});
    }
    this.visits=sites.map(site=>samples[knots.indexOf(site)*steps]);
    for(let i=1;i<=count;i++){
      const a=samples[i-1],b=samples[i],mid=(a.metres+b.metres)*.5;
      let gap=Infinity;
      for(const stop of this.visits)gap=Math.min(gap,Math.abs(stop.metres-mid));
      const speed=24+74*MathUtils.smoothstep(gap,0,120);
      b.time=a.time+(b.metres-a.metres)/speed;
    }
    this.duration=samples[count].time;
    this.p=new Vector3();
    this.v=new Vector3();
    this.a=new Vector3();
    this.b=new Vector3();
    this.time=0;
    this.wrapped=false;
    this.advance(0);
  }
  at(time,out) {
    const t=MathUtils.euclideanModulo(time,this.duration);
    let lo=0,hi=this.samples.length-1;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(this.samples[mid].time>t)hi=mid;
      else lo=mid;
    }
    const a=this.samples[lo],b=this.samples[hi];
    return out.lerpVectors(a.p,b.p,(t-a.time)/(b.time-a.time));
  }
  // All four aircraft share the same flight path and clock. Sampling
  // another position never moves the lead pilot or advances a checkpoint.
  poseAt(t,out){
    const {a,b}=this,{p,v}=out;
    this.at(t,p);
    this.at(t-.09,a);this.at(t+.09,b);
    v.subVectors(b,a).multiplyScalar(1/.18);
    out.yaw=Math.atan2(-v.x,-v.z);
    out.speed=v.length();
    out.pitch=.13*out.speed/102;
    this.at(t-.55,a).sub(p);this.at(t+.55,b).sub(p);
    // Signed curvature of the horizontal track controls the bank.
    const bend=Math.atan2(a.z*b.x-a.x*b.z,-a.x*b.x-a.z*b.z);
    out.roll=MathUtils.clamp(bend*.58,-.35,.35);
  }
  advance(dt){
    if(this.time+dt>=this.duration)this.wrapped=true;
    const t=this.time=(this.time+dt)%this.duration;
    this.poseAt(t,this);
    const i=this.visits.findIndex(s=>s.time+.85>=t);
    this.index=i<0?0:i;
    this.goal=this.stops[this.index];
    const end=this.visits[this.index].time+(i<0?this.duration:0);
    let start=this.index?this.visits[this.index-1].time:this.visits.at(-1).time+(i<0?0:-this.duration);
    // The first flight starts partway along the return leg from the CBD.
    if(!this.wrapped&&start<0)start=0;
    this.progress=MathUtils.clamp((t-start)/(end-start),0,1);
    this.remaining=Math.max(0,end-t);
  }
  // The guide never accrues a score. A pilot starts with the upcoming
  // landmark and can still earn all five scans, including those flown past.
  handoff(flight,paused,rate=1) {
    const route=this.stops;
    flight.route=route.slice(this.index).concat(route.slice(0,this.index));
    flight.checkpoint=flight.route[0];
    const scale=paused?0:Math.min(rate,48/this.speed);
    for(const axis of ['x','y','z']){
      flight.p[axis]=this.p[axis];
      flight.v[axis]=this.v[axis]*scale;
    }
    flight.yaw=this.yaw;
    flight.pitch=paused?0:this.pitch;
    flight.roll=paused?0:this.roll;
  }
}

// A passenger can look around independently of the drone's steering.
// Sight along a chord through the next bend to keep the horizon level and
// avoid snapping the view between the short segments of the sampled curve.
export class ExploreRide {
  constructor(slot){
    this.slot=slot;
    this.behind=new Vector3();
    this.ahead=new Vector3();
    this.turn=new Quaternion();
    this.motion=new Euler(0,0,0,'YXZ');
    this.center();
  }
  center(){
    this.yaw=this.pitch=0;
    this.fov=62;
  }
  drag(dx,dy){
    // Preserve the same screen travel as the lens zooms in.
    const scale=lookGain*Math.tan(this.fov*Math.PI/360)/Math.tan(62*Math.PI/360);
    this.yaw+=dx*scale;
    this.pitch=MathUtils.clamp(this.pitch+dy*scale,-1.13,1.45);
  }
  zoomBy(factor){
    this.fov=MathUtils.clamp(this.fov/factor,14,85);
  }
  pose(camera,route,time,eye,aspect,attitude){
    const a=route.at(time-.65,this.behind),b=route.at(time+1.35,this.ahead);
    const heading=Math.atan2(a.x-b.x,a.z-b.z);
    camera.position.copy(eye);
    camera.position.y+=5;
    camera.rotation.set(this.pitch-.23,heading+this.yaw,0,'YXZ');
    this.motion.set(attitude.pitch,attitude.yaw,attitude.roll);
    camera.quaternion.multiply(this.turn.setFromEuler(this.motion));
    camera.aspect=aspect;
    camera.fov=this.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
}

// A thin inset foot, a pale rim and a soft shadow below the city give the
// map a visible edge at phone scale. They share the same camera as the city.
export function floatingBase(world){
  const {scene,city}=world;
  const {width,depth,cx,cz}=city.bounds;
  const base=new Group();
  base.name='Floating bay';
  base.visible=false;
  const block=(w,d,h,y,color)=>{
    // Only the four side walls are needed. A lid would show through the
    // translucent streets and water when the pilot switches to dusk.
    const walls=new BoxGeometry(w,h,d);
    walls.setIndex(Array.from(walls.index.array).filter(i=>walls.attributes.normal.getY(i)===0));
    walls.clearGroups();
    const mesh=new Mesh(walls,new MeshStandardMaterial({color,roughness:.65}));
    mesh.position.set(cx,y,cz);
    base.add(mesh);
  };
  block(width+6,depth+6,17,-69,0xd0ebf1);
  block(width-32,depth-32,42,-96,0x21425d);
  const shade=new Mesh(new PlaneGeometry(width*1.38,depth*1.38),new ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`varying vec2 v;
      void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v;
      void main(){
        vec2 d=max(abs(v-.5)-.222,0.);
        float shade=1.-smoothstep(.022,.263,length(d));
        gl_FragColor=vec4(.025,.107,.17,.36*shade*shade);
        #include <colorspace_fragment>
      }`
  }));
  shade.rotation.x=-Math.PI/2;
  shade.position.set(cx+42,-350,cz+38);
  base.add(shade);
  scene.add(base);
  const outline=city.group.getObjectByName('frame');
  return (enabled,night)=>{
    // The existing dusk hologram fades out at the city boundary.
    const solid=enabled&&!night;
    if(base.visible!==solid){
      base.visible=solid;
      city.setPlinth(solid?65:18);
    }
    if(outline&&enabled)outline.visible=false;
  };
}

const xy=(x,y)=>x.toFixed(1)+' '+y.toFixed(1);
// The route, wake and next stop are projected from the same flight path.
// The aircraft itself still uses the city's depth buffer.
export class ExplorePath {
  constructor(root){
    this.line=root.querySelector('#circuitLine');
    this.stops=root.querySelector('#circuitStops');
    this.tail=root.querySelector('#flown');
    this.ahead=root.querySelector('#upcoming');
    this.pin=root.querySelector('#stopPin');
    this.point=new Vector3();
  }
  draw(route,camera,w,h,radius,overview) {
    const p=this.point;
    p.copy(route.p).project(camera);
    const cx=(1+p.x)*w*.5,cy=(1-p.y)*h*.5;
    let line='',stops='';
    if(overview){
      // Leave a gap around the drone, even when two legs cross on screen.
      let pen='M';
      for(let i=0;i<route.samples.length;i+=8){
        p.copy(route.samples[i].p).project(camera);
        const x=(1+p.x)*w*.5,y=(1-p.y)*h*.5;
        if(Math.abs(p.z)>1||Math.hypot(x-cx,y-cy)<radius){pen='M';continue}
        line+=pen+xy(x,y);
        pen='L';
      }
      for(const site of route.visits){
        p.copy(site.p).project(camera);
        const x=(1+p.x)*w*.5,y=(1-p.y)*h*.5;
        if(Math.abs(p.z)<=1&&Math.hypot(x-cx,y-cy)>radius+2)
          stops+='M'+xy(x-2.4,y)+'a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0Z';
      }
    }
    if(this.line.getAttribute('d')!==line)this.line.setAttribute('d',line);
    if(this.stops.getAttribute('d')!==stops)this.stops.setAttribute('d',stops);
    // Taper the wake in screen pixels. Stop at the first bend back toward
    // the aircraft so a switchback never paints an extra mark over it.
    let left='',right='',u=cx,v=cy;
    for(let i=1;i<=28;i++){
      route.at(route.time-i*.15,p).project(camera);
      if(Math.abs(p.z)>1)break;
      const x=(1+p.x)*w*.5,y=(1-p.y)*h*.5;
      const d=Math.hypot(x-cx,y-cy);
      if(d<radius*.62){if(left)break;continue}
      const dx=x-u,dy=y-v,len=Math.hypot(dx,dy);
      if(len<.25)continue;
      const k=(1-i/28)*2.3/len;
      left+=(left?'L':'M')+xy(x-dy*k,y+dx*k);
      right='L'+xy(x+dy*k,y-dx*k)+right;
      u=x;v=y;
    }
    this.tail.setAttribute('d',left?left+right+'Z':'');
    let ahead='',gap=0;
    for(let i=1;i<=28;i++){
      route.at(route.time+route.remaining*i/28,p).project(camera);
      if(Math.abs(p.z)>1)break;
      const x=(1+p.x)*w*.5,y=(1-p.y)*h*.5;
      gap=Math.hypot(x-cx,y-cy);
      if(gap>radius*.9)ahead+=(ahead?'L':'M')+xy(x,y);
      if(i===28)this.pin.setAttribute('transform','translate('+xy(x,y)+')');
    }
    this.ahead.setAttribute('d',ahead);
    this.pin.style.opacity=String(Math.abs(p.z)>1?0:MathUtils.smoothstep(gap,radius,radius+10));
  }
}
