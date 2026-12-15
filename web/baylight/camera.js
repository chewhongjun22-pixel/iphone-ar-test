import {PerspectiveCamera,Vector3} from '../vendor/three.module.js';
import {sites as islandSites,overlooks,clamp,lerp,wrap,toRad} from './reach.js';

const reduce=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')||{matches:false};
const vec=new Vector3();

// One camera for both renderers. Orbit and walk have independent orientation
// and zoom. Switching views never changes the game, selection or room clock.
export function cameraRig(land){
  const camera=new PerspectiveCamera(32,1,.001,14);
  const sites=land.sites||islandSites,eye=land.eye??.0032;
  const points=land.viewpoints||overlooks(land.height);
  const home=land.orbit||{heading:.085,pitch:-.845,zoom:1};
  const orbit={...home};
  const walk={x:0,z:0,heading:0,pitch:0};
  let ground=false,blend=0,from=0,start=-1,site=-1,w=1,h=1;
  let moving=false,eyeHeight=0,focused,playing=false,manualZoom=false;
  function frameGame(on){playing=on}
  function tableZoom(){
    // The three routes share a small basin. Frame them tightly during
    // phone play, unless the player already chose their own zoom.
    if(!land.marina||manualZoom||!playing)return orbit.zoom;
    return orbit.zoom*clamp(640/Math.min(w,h*.9),1,2.05);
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
  function follow([x,z,heading,pitch],dt){
    const t=reduce.matches?1:1-Math.exp(-dt*15);
    const snap=Math.hypot(walk.x-x/1000,walk.z-z/1000)>.05;
    walk.x=lerp(walk.x,x/1000,snap?1:t);walk.z=lerp(walk.z,z/1000,snap?1:t);
    walk.heading=wrap(walk.heading+wrap(heading*toRad-walk.heading)*(snap?1:t));
    walk.pitch=lerp(walk.pitch,pitch*toRad,t);
    if(snap)eyeHeight=land.height(walk.x,walk.z);
    return Math.abs(walk.x-x/1000)+Math.abs(walk.z-z/1000)+Math.abs(wrap(heading*toRad-walk.heading))+Math.abs(walk.pitch-pitch*toRad)>.00008;
  }
  function toggle(on,i,instant=false){
    if(on&&(site<0||site!==i))visit(i);
    if(instant){ground=on;blend=+on;start=-1;return}
    if(on===ground)return;
    ground=on;
    from=blend;start=performance.now();
  }
  function reset(i){
    if(ground)visit(i);
    else{Object.assign(orbit,home);manualZoom=false}
  }
  function look(dx,dy){
    if(ground){
      walk.heading=wrap(walk.heading+dx*1.17/Math.min(h,w));
      walk.pitch=clamp(walk.pitch-dy*1.14/Math.min(h,w),-1.23,1.15);
    }else{
      orbit.heading=wrap(orbit.heading+dx*3.6/w);
      orbit.pitch=clamp(orbit.pitch+dy*2.45/h,-1.52,-.34);
    }
  }
  function zoom(factor){
    if(ground)return;
    orbit.zoom=clamp(tableZoom()*factor,.67,2.55);manualZoom=true;
  }
  function move(x,y,dt){
    moving=ground&&!!(x||y);
    if(!moving)return;
    const s=Math.sin(walk.heading),c=Math.cos(walk.heading);
    const speed=dt*.058/Math.max(1,Math.hypot(x,y));
    const a=walk.x+(x*c+y*s)*speed,b=walk.z+(x*s-y*c)*speed;
    // Leave a margin at the cut edge and stop at the waterline.
    if(land.openWater){
      if(land.openWater(a,b)){walk.x=a;walk.z=b}
      else if(land.openWater(a,walk.z))walk.x=a;
      else if(land.openWater(walk.x,b))walk.z=b;
    }else if(a*a+b*b<.932&&land.height(a,b)>.0001){walk.x=a;walk.z=b}
  }
  function update(now,dt){
    if(start>=0){
      const t=reduce.matches?1:clamp((now-start)/1080,0,1);
      blend=lerp(from,+ground,t*t*(3-2*t));
      if(t===1)start=-1;
    }
    const aspect=w/h,vertical=Math.min(aspect*.916,Math.max(.825,1.018-65/h));
    const d=1/Math.sin(Math.atan(Math.tan(16*toRad)*vertical));
    const heading=orbit.heading,pitch=clamp(orbit.pitch+clamp((427-h)*.00145,0,.21),-1.52,-.34);
    const cos=Math.cos(pitch),sin=Math.sin(pitch);
    const wx=walk.x,wz=walk.z;
    const groundY=land.height(wx,wz);
    eyeHeight=Math.max(groundY-.0006,lerp(eyeHeight,groundY,1-Math.exp(-30*dt)));
    // Ease the last part of the descent to human height. Move the look
    // direction toward the horizon only after clearing the near ridge.
    const t=blend,drop=(1-t)**(land.marina?1.28:2);
    const px=lerp(-Math.sin(heading)*cos*d,wx,t),pz=lerp(Math.cos(heading)*cos*d,wz,t);
    const py=Math.max(land.marina?eye:land.height(px,pz)+eye,lerp(eyeHeight+eye,-sin*d-.065,drop));
    const horizon=lerp(pitch,walk.pitch,t*t);
    const yaw=heading+wrap(walk.heading-heading)*t;
    camera.position.set(px,py,pz);
    camera.rotation.set(horizon,-yaw,0,'YXZ');
    const fov=land.marina?clamp(62/Math.sqrt(aspect),46,75):clamp(77/Math.sqrt(aspect),57,84);
    camera.fov=lerp(32/tableZoom(),fov,t);
    camera.aspect=aspect;
    camera.near=lerp(.0003,.05,drop);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    focused={x:wx,z:wz,heading:walk.heading,pitch:walk.pitch};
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
    get ground(){return ground},get transition(){return start>=0},
    get blend(){return blend},get walk(){return focused},get moving(){return moving},
    get heading(){return ground?walk.heading:orbit.heading}};
}
