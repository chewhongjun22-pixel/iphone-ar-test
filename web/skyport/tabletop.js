import { Euler, Quaternion, Vector3, MathUtils, NormalBlending } from '../vendor/three.module.js';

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
const inverse=new Quaternion();

// A kilometre-wide tabletop would reduce the rotors to just a few pixels.
// Draw only the airframe closer along the same camera ray. Its projected
// centre, bank and yaw are unchanged, even in a tilted or off-axis view. The
// parent, flight physics and targets stay in city metres.
const practiceScale=.52;
export function framePilot(camera,mesh,w,h,practice=false) {
  const {frame,beacons,tablePilot,halo}=mesh.userData;
  const depth=-point.copy(mesh.position).applyMatrix4(camera.matrixWorldInverse).z;
  tablePilot.value=true;
  if(beacons)beacons.visible=false;
  frame.position.set(0,0,0);
  if(depth<=camera.near)return 0;
  const radius=clamp(Math.min(w,h)*.11,37,54)*(practice?practiceScale:1);
  const front=Math.min(depth,camera.near*(practice?8:4));
  const focal=h*.5*camera.projectionMatrix.elements[5];
  point.copy(camera.position).sub(mesh.position).applyQuaternion(inverse.copy(mesh.quaternion).invert());
  frame.position.copy(point).multiplyScalar(1-front/depth);
  frame.scale.setScalar(radius*front/(frame.userData.radius*focal));
  // Reuse the aircraft's tracking glow as a soft shadow just behind it.
  // Compress it at shallow viewing angles to keep the skyline clear.
  const span=2.75*radius/focal;
  const tilt=clamp(Math.abs(camera.matrixWorld.elements[9])+.16,.44,1);
  halo.position.copy(point).multiplyScalar(1-front*1.4/depth);
  halo.scale.set(span,span*tilt,1);
  halo.material.blending=NormalBlending;
  halo.material.color.setHex(0x051226);
  halo.material.opacity=.78;
  halo.visible=true;
  return radius;
}

function project(v,camera,width,height) {
  v.project(camera);
  v.x=(1+v.x)*width*.5;
  v.y=(1-v.y)*height*.5;
  return v.z>=-1 && v.z<=1 && v.x>=0 && v.x<=width && v.y>=0 && v.y<=height;
}
export function plotFlight(camera,game,w,h,marker,destination,line,radius=0) {
  const p=game.p;
  const here=project(point.copy(p),camera,w,h);
  const there=!!game.goal && project(goal.copy(game.goal),camera,w,h);
  marker.style.display=here?'':'none';
  if(here) {
    nose.set(p.x-12*Math.sin(game.yaw),p.y,p.z-12*Math.cos(game.yaw));
    project(nose,camera,w,h);
    const angle=Math.atan2(nose.x-point.x,point.y-nose.y)*180/Math.PI;
    const heading=radius?' translate(0 '+(-radius)+')':'';
    marker.setAttribute('transform','translate('+point.x+' '+point.y+') rotate('+angle+')'+heading);
  }
  // At full-map zoom a waypoint can project inside the rotors. Show a
  // smaller bearing dot at their edge until the drone is within reach.
  // In Air tag the second aircraft is itself the destination.
  const practice=radius&&game.bot&&game.goal===game.bot;
  const gap=here&&there?Math.hypot(point.x-goal.x,point.y-goal.y):Infinity;
  const near=radius&&gap<radius+22;
  const range=game.range??(game.goal?Math.hypot(p.x-game.goal.x,p.y-game.goal.y,p.z-game.goal.z):Infinity);
  const bearing=near&&gap>2&&range>(game.goal.radius||45);
  destination.style.display=there&&!practice&&(!near||bearing)?'':'none';
  if(bearing&&!practice){
    const k=(radius+20)/gap;
    const x=point.x+(goal.x-point.x)*k,y=point.y+(goal.y-point.y)*k;
    destination.setAttribute('transform','translate('+x+' '+y+') scale(.65)');
  } else if(there&&!practice)destination.setAttribute('transform','translate('+goal.x+' '+goal.y+')');
  const start=radius?radius+9:14,end=practice?radius*practiceScale:11;
  if(here&&there&&gap>start+end+3){
    const dx=(goal.x-point.x)/gap,dy=(goal.y-point.y)/gap;
    line.setAttribute('d','M'+(point.x+dx*start)+' '+(point.y+dy*start)+'L'+(goal.x-dx*end)+' '+(goal.y-dy*end));
  } else line.setAttribute('d','');
  return here;
}
