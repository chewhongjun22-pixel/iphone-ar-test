import { Euler, Quaternion, Vector3, MathUtils } from '../vendor/three.module.js';

const {clamp}=MathUtils;

// Keep the flight, collision grid, heading and network snapshot in city metres.
// All tabletop gestures move the spectator camera, never the aircraft.
export class Tabletop {
  constructor(canvas) {
    this.active=false;
    this.pointers=new Map();
    this.orbit=new Euler();
    this.motion=new Quaternion();
    this.pivot=new Vector3();
    this.home();
    const points=this.pointers;
    canvas.onpointerdown=e=>{
      if(!this.active || points.size>=2) return;
      canvas.setPointerCapture(e.pointerId);
      points.set(e.pointerId,[e.clientX,e.clientY]);
    };
    canvas.onpointermove=e=>{
      const old=points.get(e.pointerId);
      if(!old || !this.active)return;
      const dx=e.clientX-old[0],dy=e.clientY-old[1];
      if(points.size===1) {
        this.azimuth-=dx*.006;
        this.elevation=clamp(this.elevation+dy*.005,.31,1.39);
      } else {
        const [x,y]=[...points.values()].find(p=>p!==old);
        const before=Math.hypot(x-old[0],y-old[1]);
        if(before>12)this.zoomBy(Math.hypot(x-e.clientX,y-e.clientY)/before);
      }
      points.set(e.pointerId,[e.clientX,e.clientY]);
    };
    canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>points.delete(e.pointerId);
    canvas.onwheel=e=>{
      if(!this.active)return;
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY*.0015));
    };
  }
  home(bay=false){
    this.elevation=bay?.68:.88;
    this.azimuth=bay?-1.88:-.39;
    this.zoom=bay?2.35:1;
    this.follow=false;
    this.pointers.clear();
  }
  zoomBy(factor){this.zoom=clamp(this.zoom*factor,.7,4.5)}
  pose(camera,bounds,p,width,height,attitude) {
    const a=this.azimuth,b=this.elevation;
    const sin=Math.sin(a), cos=Math.cos(a);
    const aspect=width/height;
    camera.fov=aspect<1?58:44;
    const slope=Math.tan(camera.fov*Math.PI/360);
    const compact=aspect<1;
    // Fit all four corners of the bay, even in a narrow portrait pane.
    let range=0;
    for(const sx of [-1,1])for(const sz of [-1,1]){
      const x=sx*(bounds.width*.5+36),z=sz*(bounds.depth*.5+36);
      const along=x*sin+z*cos;
      const dx=Math.abs(x*cos-z*sin);
      const dy=Math.abs(along*Math.sin(b));
      range=Math.max(range,along*Math.cos(b)+Math.max(dx/(slope*aspect*.90),dy/(slope*.78)));
    }
    if(this.follow){
      range=Math.max(1080,820/aspect);
      this.pivot.copy(p);
    } else {
      // Bring the basin into the centre when inspecting it. Zooming out
      // restores the exact full-map framing, including the four corners.
      const detail=clamp((this.zoom-1)/1.35,0,1);
      this.pivot.set(bounds.cx-164*detail,38*detail,bounds.cz-120*detail);
    }
    range=clamp(range/this.zoom,620,17300);
    camera.position.set(sin*Math.cos(b),Math.sin(b),cos*Math.cos(b)).multiplyScalar(range).add(this.pivot);
    camera.lookAt(this.pivot);
    const {pitch,yaw,roll}=attitude;
    this.motion.setFromEuler(this.orbit.set(pitch,yaw,roll,'YXZ'));
    camera.quaternion.multiply(this.motion);
    camera.setViewOffset(width,height,0,compact?-.035*height:0,width,height);
    camera.updateMatrixWorld();
    return range;
  }
}

const point=new Vector3();
const nose=new Vector3();
const goal=new Vector3();
function project(v,camera,width,height) {
  v.project(camera);
  v.x=(1+v.x)*width*.5;
  v.y=(1-v.y)*height*.5;
  return v.z>=-1 && v.z<=1 && v.x>=0 && v.x<=width && v.y>=0 && v.y<=height;
}
export function plotFlight(camera,game,w,h,marker,destination,line) {
  const p=game.p;
  const here=project(point.copy(p),camera,w,h);
  const there=!!game.goal && project(goal.copy(game.goal),camera,w,h);
  marker.style.display=here?'':'none';
  destination.style.display=there?'':'none';
  if(here) {
    nose.set(p.x-12*Math.sin(game.yaw),p.y,p.z-12*Math.cos(game.yaw));
    project(nose,camera,w,h);
    const angle=Math.atan2(nose.x-point.x,point.y-nose.y)*180/Math.PI;
    marker.setAttribute('transform','translate('+point.x+' '+point.y+') rotate('+angle+')');
  }
  if(there)destination.setAttribute('transform','translate('+goal.x+' '+goal.y+')');
  const show=here && there && Math.hypot(point.x-goal.x,point.y-goal.y)>24;
  line.setAttribute('d',show?'M'+point.x+' '+point.y+'L'+goal.x+' '+goal.y:'');
  return here;
}
