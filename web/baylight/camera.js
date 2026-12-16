import {silhouette} from './pieces.js';
import {PerspectiveCamera,Vector3} from '../vendor/three.module.js';
import {orbitYaw,orbitRise,lookGain} from '../skyport/orbit.js';
import {sites as islandSites,overlooks,clamp,lerp,wrap,toRad} from './reach.js';

const reduce=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')||{matches:false};
const vec=new Vector3();
export const viewInterval=216;

// Keep a shot until its subject leaves. Avoid cutting to a straggler
// that's about to disappear. Prefer the selected path for the next shot.
export function nextRide(g,focus,previous){
  const active=g.drones.filter(d=>d.start<=g.tick);
  const keep=active.find(d=>d.id===previous);
  if(keep)return keep;
  const fresh=active.filter(d=>d.end-g.tick>=15);
  return fresh.find(d=>d.lane===focus)||fresh[0];
}

// One camera for both renderers. Orbit and walk have independent orientation
// and zoom. Switching views never changes the game, selection or room clock.
export function cameraRig(land){
  const camera=new PerspectiveCamera(32,1,.001,14);
  const sites=land.sites||islandSites,eye=land.eye??.0032;
  const points=land.viewpoints||overlooks(land.height);
  const home=land.orbit||{heading:.085,pitch:-.845,zoom:1};
  const orbit={...home,x:0,z:0};
  const walk={x:0,z:0,heading:0,pitch:0};
  let ground=false,blend=0,from=0,start=-1,site=-1,w=1,h=1;
  let mount,glideTurn,track;
  let moving=false,eyeHeight=0,focused,playing=false,manualZoom=false,revision=0;
  function frameGame(on){
    if(playing&&!on&&!manualZoom)orbit.x=orbit.z=0;
    playing=on;
  }
  function tableZoom(){
    // The festival route occupies a small basin. Frame it tightly during
    // phone play, unless the player already chose their own zoom.
    if(manualZoom||!playing)return orbit.zoom;
    if(!land.marina)return orbit.zoom*(land.frame||1);
    return orbit.zoom*clamp(1.94+Math.max(0,h/w-.92)*.94+Math.min(340,h-275)*.0006,1.92,2.4);
  }
  function resize(width,height){w=width;h=height}
  function visit(i){
    site=i;
    const [x,z]=points[i],[a,b]=sites[i];
    walk.x=x;walk.z=z;eyeHeight=land.height(x,z);
    walk.heading=Math.atan2(a-x,z-b);
    walk.pitch=land.pitches?.[i]??clamp(Math.atan2(land.height(a,b)+.008-eyeHeight,Math.hypot(x-a,z-b)),-.33,.34);
  }
  function place([x,z],i){
    const [a,b]=sites[i];
    site=i;
    walk.x=x;walk.z=z;
    walk.heading=Math.atan2(a-x,z-b);walk.pitch=land.marina?.13:.035;eyeHeight=land.height(x,z);
  }
  // A constant-speed walk should also look constant on C3. Blend from
  // the displayed pose over one publication interval. Never extrapolate
  // beyond the last known pose if a player stops, drops out or changes view.
  function sampleTrack(now){
    const {from,start,x,z,heading,pitch}=track,t=clamp((now-start)/viewInterval,0,1);
    walk.x=lerp(from.x,x,t);walk.z=lerp(from.z,z,t);
    walk.heading=wrap(from.heading+wrap(heading-from.heading)*t);
    walk.pitch=lerp(from.pitch,pitch,t);
    return t<1;
  }
  function follow([u,v,yaw,tilt],cut=false,now=performance.now()){
    const x=u/1000,z=v/1000,heading=yaw*toRad,pitch=tilt*toRad;
    if(cut||!track||track.x!==x||track.z!==z||track.heading!==heading||track.pitch!==pitch){
      const jump=cut||!track||reduce.matches||Math.hypot(walk.x-x,walk.z-z)>.05;
      if(!jump)sampleTrack(now);
      track={x,z,heading,pitch,from:{...walk},start:jump?now-viewInterval:now};
      if(jump)eyeHeight=land.height(x,z);
    }
    return sampleTrack(now);
  }
  // A short, optional ride on a game piece. Aim along a chord of the
  // curved path, so tight bends do not whip the horizon back and forth.
  // It never mutates the saved first-person position or the table angle.
  function ride(unit,f,shared,dt=0){
    if(!unit){mount=null;return}
    const {card,lane,id}=unit,pose=silhouette(land,unit,f);
    const [x,z]=pose.pos;
    // On the long S-shaped bay run the island chord spans two opposite
    // bends. Follow the local direction, with a little lead into a turn.
    const [a,b]=land.at(lane,Math.max(0,f-(land.marina?.085:.24)));
    const [u,v]=land.at(lane,Math.min(1,f+(land.marina?.095:.28)));
    const course=Math.atan2(u-a,b-v);
    const [endX,endZ]=land.sites[lane];
    const toward=Math.atan2(endX-a,b-endZ);
    // The orbit belongs to this piece only. Keep the boom length constant
    // while looking down. On release, ease behind it again. C3 interpolates
    // the player's relative angle against its own copy of the moving path.
    const previous=mount?.id===id?mount:null;
    const decay=!previous?0:shared?(reduce.matches?0:Math.exp(-13*dt)):Math.exp(-4*dt);
    const turn=(previous?.turn||0)*decay+(shared?.[5]||0)*toRad*(1-decay);
    const lift=(previous?.lift||0)*decay+(shared?.[6]||0)*toRad*(1-decay);
    const aim=land.marina?wrap(pose.yaw-course)*.2:wrap(toward-course)*.36;
    const heading=wrap(course+aim+turn);
    const span=card===2?.061:card===1||card===8?.041:.048;
    const pitch=Math.atan(pose.air?.43:.28);
    const arm=span/Math.cos(pitch);
    const dist=arm*Math.cos(pitch+lift);
    const px=x-dist*Math.sin(heading),pz=z+dist*Math.cos(heading);
    const height=land.height(x,z)+pose.up;
    const y=Math.max(height+arm*Math.sin(pitch+lift),land.height(px,pz)+.012);
    mount={...pose,x:px,z:pz,y,heading,turn,lift,pitch:Math.max(-1.1,Math.atan2(height-y,dist)+.148),id,card,lane,f};
  }
  function toggle(on,i,instant=false){
    if(on||instant)mount=null;
    if(on&&(site<0||site!==i))visit(i);
    if(instant){ground=on;blend=+on;start=-1;return}
    if(on===ground)return;
    ground=on;
    from=blend;start=performance.now();
  }
  function reset(i){
    if(ground)visit(i);
    else{Object.assign(orbit,home,{x:0,z:0});manualZoom=false}
  }
  const offset=()=>playing&&land.marina?-.135:clamp((427-h)*.00145,0,.21);
  const elevation=()=>clamp(-orbit.pitch-offset(),.34,1.52);
  function rotate(yaw,rise){
    if(ground){
      walk.heading=wrap(walk.heading+yaw);
      walk.pitch=clamp(walk.pitch+rise,-1.23,1.15);
      return;
    }
    // Baylight measures the forward heading, opposite to camera azimuth.
    orbit.heading=wrap(orbit.heading-yaw);
    orbit.pitch=-clamp(elevation()+rise,.34,1.52)-offset();
  }
  function look(dx,dy){
    if(ground&&mount){
      mount.turn=clamp(mount.turn+dx*4.5/w,-150*toRad,150*toRad);
      mount.lift=clamp(mount.lift+dy*1.5/h,-6*toRad,34*toRad);
    }else if(ground){
      rotate(-dx*lookGain,dy*lookGain);
    }else{
      rotate(orbitYaw(dx),orbitRise(dy));
    }
  }
  function zoom(factor){
    if(ground)return;
    orbit.zoom=clamp(tableZoom()*factor,.73,3.4);manualZoom=true;
  }
  // Keep the point between both fingers stationary while pinching or
  // twisting. A slide maps the surface point at 'from' onto 'to'.
  // Use a plane so passing over a roof never catches the camera.
  function plane([x,y]){
    const p=camera.position;
    vec.set(2*x/w-1,1-2*y/h,.5).unproject(camera).sub(p);
    if(vec.y>=-1e-6)return;
    const t=-p.y/vec.y;
    return [p.x+t*vec.x,p.z+t*vec.z];
  }
  function grab(from,to,factor=1,turn=0){
    if(ground||start>=0)return;
    const anchor=plane(from);
    if(factor!==1)zoom(factor);
    orbit.heading=wrap(orbit.heading-turn);
    update(0,0);
    const under=plane(to),limit=clamp(tableZoom()-.92,0,.79);
    if(anchor&&under){
      const x=orbit.x+anchor[0]-under[0],z=orbit.z+anchor[1]-under[1];
      const ease=Math.min(1,limit/Math.max(.00001,Math.hypot(x,z)));
      orbit.x=x*ease;orbit.z=z*ease;
    }
    update(0,0);
  }
  function move(x,y,dt){
    moving=ground&&!!(x||y);
    if(!moving)return;
    const s=Math.sin(walk.heading),c=Math.cos(walk.heading);
    // Catch up after a slow frame, but never jump across a narrow bank or
    // coast for the time spent in a background tab.
    const elapsed=clamp(dt,0,.2),steps=Math.max(1,Math.ceil(elapsed/.05));
    const speed=elapsed*.058/(steps*Math.max(1,Math.hypot(x,y)));
    for(let i=0;i<steps;i++){
      const a=walk.x+(x*c+y*s)*speed,b=walk.z+(x*s-y*c)*speed;
      if(land.openWater){
        if(land.openWater(a,b)){walk.x=a;walk.z=b}
        else if(land.openWater(a,walk.z))walk.x=a;
        else if(land.openWater(walk.x,b))walk.z=b;
      }else if(a*a+b*b<.932&&land.height(a,b)>.0001){walk.x=a;walk.z=b}
    }
  }
  function update(now,dt){
    if(start>=0){
      // A short return keeps the board within reach during a live round.
      // Reversing part way through a flight only travels the remaining arc.
      const duration=mount?(ground?760:540):land.marina?(ground?780:610):1080;
      const t=reduce.matches?1:clamp((now-start)/(duration*Math.max(.18,Math.abs(+ground-from))),0,1);
      blend=lerp(from,+ground,t*t*(3-2*t));
      if(t===1){start=-1;if(!ground)mount=null}
    }
    const aspect=w/h,vertical=Math.min(aspect*.916,Math.max(.825,1.018-65/h));
    const d=1/Math.sin(Math.atan(Math.tan(16*toRad)*vertical));
    const stage=playing&&land.marina,margin=stage?clamp((h-215)*.00076,0,.16):playing&&land.frame?-.084:0;
    const heading=orbit.heading,pitch=-elevation();
    const cos=Math.cos(pitch),sin=Math.sin(pitch);
    const subject=mount||walk,wx=subject.x,wz=subject.z;
    const groundY=land.height(walk.x,walk.z);
    eyeHeight=Math.max(groundY-.0006,lerp(eyeHeight,groundY,1-Math.exp(-30*dt)));
    // Approach along the new view's heading. Turning in place while
    // descending in the old direction used to point past the table rim.
    const t=blend,drop=(1-t)**(land.marina?1.28:2);
    // A moving rider can pass the direction opposite the orbit while the
    // camera descends. Unwrap against the previous frame for the duration
    // of the glide so the path cannot switch sides half way through it.
    const delta=wrap(subject.heading-heading);
    glideTurn=start<0?undefined:glideTurn===undefined?delta:glideTurn+wrap(delta-glideTurn);
    const yaw=heading+(glideTurn??delta)*t;
    const sweep=land.marina?yaw:heading;
    const reach=(cos*d-margin)*(land.marina?drop:1-t);
    const px=lerp(orbit.x,wx,t)-Math.sin(sweep)*reach,pz=lerp(orbit.z,wz,t)+Math.cos(sweep)*reach;
    const py=Math.max(land.marina?eye:land.height(px,pz)+eye,lerp(mount?.y??eyeHeight+eye,-sin*d-.065,drop));
    const horizon=lerp(pitch,subject.pitch,land.marina?t*t*t:t*t);
    camera.position.set(px,py,pz);
    camera.rotation.set(horizon,-yaw,0,'YXZ');
    const fov=land.marina?clamp(62/Math.sqrt(aspect),46,75):clamp(77/Math.sqrt(aspect),57,84);
    camera.fov=lerp(32/tableZoom(),fov,t);
    camera.aspect=aspect;
    camera.near=lerp(.0003,.05,drop);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);revision++;
    focused={x:wx,z:wz,heading:subject.heading,pitch:subject.pitch,ride:mount?.id,turn:mount?.turn,lift:mount?.lift};
  }
  function project(x,z,up=0){
    vec.set(x,land.height(x,z)+up,z).project(camera);
    return [(vec.x+1)*w*.5,(1-vec.y)*h*.5,vec.z>=-1&&vec.z<=1];
  }
  // Ray march against the same height map used by drawing and walking.
  function hit(x,y){
    const p=camera.position;
    vec.set(2*x/w-1,1-2*y/h,.5).unproject(camera).sub(p).normalize();
    if(vec.y>=0)return;
    const end=-p.y/vec.y;
    let lo=Math.max(0,(p.y-.43)/-vec.y);
    for(let d=lo;d<=end+.006;d+=.006){
      const a=p.x+d*vec.x,b=p.z+d*vec.z;
      if(p.y+d*vec.y>land.height(a,b)){lo=d;continue}
      for(let k=0;k<8;k++){
        const mid=(lo+d)/2;
        if(p.y+mid*vec.y>land.height(p.x+mid*vec.x,p.z+mid*vec.z))lo=mid;
        else d=mid;
      }
      const u=p.x+d*vec.x,v=p.z+d*vec.z;
      if(u*u+v*v<=1)return [u,v];
      return;
    }
  }
  return {camera,resize,frameGame,toggle,reset,look,zoom,move,visit,place,follow,update,project,hit,
    get revision(){return revision},get ground(){return ground},get transition(){return start>=0},
    get blend(){return blend},get walk(){return focused},get moving(){return moving},
    get heading(){return ground?(mount||walk).heading:orbit.heading},grab,ride,
    rotate,get elevation(){return elevation()},
    get mount(){return mount},get close(){return !ground&&manualZoom&&orbit.zoom>1.15}};
}
