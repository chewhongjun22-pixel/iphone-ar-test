import { Euler, Quaternion, Vector3, MathUtils } from '../vendor/three.module.js';
import { OrbitDrag,wheelZoom } from './orbit.js';

const {clamp}=MathUtils;
const fieldOfView=aspect=>aspect<1?58:44;
const slopeFor=aspect=>Math.tan(fieldOfView(aspect)*Math.PI/360);
const bayDistance=aspect=>Math.max(1190,450/(slopeFor(aspect)*aspect));

// Keep the flight, collision grid, heading and network snapshot in city metres.
// All tabletop gestures move the spectator camera, never the aircraft.
export class Tabletop {
  constructor(canvas) {
    this.active=false;
    this.pointers=new Map();
    this.drag=new OrbitDrag((yaw,rise)=>{
      this.azimuth+=yaw;
      this.elevation=clamp(this.elevation+rise,.31,1.39);
    });
    this.orbit=new Euler();
    this.motion=new Quaternion();
    this.pivot=new Vector3();
    this.focus=new Vector3();
    this.centre=new Vector3();
    this.ride=null;
    this.onTap=null;
    this.onManipulate=null;
    this.home();
    const points=this.pointers;
    let tap;
    canvas.onpointerdown=e=>{
      if(!this.active || points.size>=2) return;
      this.drag.clear();
      this.alignment=null;
      canvas.setPointerCapture(e.pointerId);
      tap=this.onTap&&!this.ride&&!points.size?[e.clientX,e.clientY]:null;
      points.set(e.pointerId,[e.clientX,e.clientY]);
    };
    canvas.onpointermove=e=>{
      const old=points.get(e.pointerId);
      if(!old || !this.active)return;
      let dx=e.clientX-old[0],dy=e.clientY-old[1];
      if(tap){
        // Consume the tap allowance once instead of applying it as a
        // sudden first jump when a slow drag clears the threshold.
        const d=Math.hypot(dx,dy),threshold=e.pointerType==='mouse'?4:9;
        if(d<=threshold)return;
        dx*=1-threshold/d;dy*=1-threshold/d;
        tap=null;
      }
      if(points.size===1) {
        this.onManipulate?.();
        if(this.ride)this.ride.drag(dx,dy);
        else this.rotate(dx,dy);
      } else {
        const [x,y]=[...points.values()].find(p=>p!==old);
        const before=Math.hypot(x-old[0],y-old[1]);
        if(before>12)this.zoomBy(Math.hypot(x-e.clientX,y-e.clientY)/before);
      }
      points.set(e.pointerId,[e.clientX,e.clientY]);
    };
    canvas.onpointerup=e=>{
      if(!points.delete(e.pointerId))return;
      const down=tap;
      tap=null;
      if(down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])<10)this.onTap?.(...down);
    };
    canvas.onpointercancel=canvas.onlostpointercapture=e=>{
      if(points.delete(e.pointerId)){tap=null;this.drag.clear()}
    };
    canvas.onwheel=e=>{
      if(!this.active)return;
      e.preventDefault();
      this.zoomBy(wheelZoom(e));
    };
  }
  rotate(dx,dy){
    this.drag.add(dx,dy,this.elevation,.31,1.39);
  }
  cancelDrag(){
    this.pointers.clear();
    this.drag.clear();
  }
  home(bay=false,p,heading=-1.88){
    this.cancelDrag();
    this.bay=bay;
    this.elevation=bay?.81:.88;
    this.azimuth=bay?heading:-.39;
    this.zoom=bay?4:1;
    this.detailAt=2.35;
    this.follow=false;
    this.panel=null;
    this.site=null;
    this.alignment=null;
    this.tracking=false;
    if(bay&&p)this.aim(p,heading,true);
    else this.focus.set(-164,38,-120);
  }
  // Explicit "Line up" moves the view too. A drag always takes over.
  // No continuous camera yaw when turning the aircraft or chasing a target.
  aim(p,heading,instant,goal,aspect) {
    this.drag.clear();
    let lead=this.follow?0:120,zoom=this.zoom;
    if(goal&&!this.follow){
      // Leave room below for the sticks and above for the objective. Solve
      // the perspective projection for the distance to both ends of the leg.
      const flat=Math.hypot(goal.x-p.x,goal.z-p.z);
      lead=flat*.25;
      const rise=Math.max(0,goal.y-p.y),s=Math.sin(this.elevation),c=Math.cos(this.elevation);
      const focal=.5/slopeFor(aspect);
      const player=lead*(s*focal/.12+c);
      const target=(flat-lead)*(s*focal/.23-c)+rise*(c*focal/.23+s);
      zoom=clamp(4*bayDistance(aspect)/Math.max(player,target,1),1.35,4);
      this.detailAt=Math.min(2.35,zoom);
    }
    const x=p.x-lead*Math.sin(heading),z=p.z-lead*Math.cos(heading);
    const arc=Math.atan2(Math.sin(heading-this.azimuth),Math.cos(heading-this.azimuth));
    if(instant){
      this.azimuth=heading;
      this.zoom=zoom;
      this.focus.set(x,p.y,z);
      this.alignment=null;
    }else{
      this.alignment={start:this.azimuth,arc,x,y:p.y,z,from:this.focus.clone(),fromZoom:this.zoom,zoom,t:0};
    }
  }
  zoomBy(factor){
    this.drag.clear();
    this.onManipulate?.();
    if(this.ride){this.ride.zoomBy(factor);return}
    this.alignment=null;
    this.zoom=this.site?clamp(this.zoom*factor,.18,2.25):
      clamp(this.zoom*factor,.7,this.bay&&!this.follow?8:4.5);
  }
  pose(camera,bounds,p,width,height,attitude,dt=0,panel=this.panel,hover=null) {
    this.drag.step(dt);
    const turn=this.alignment;
    if(turn){
      turn.t=Math.min(1,turn.t+dt/(.22+Math.abs(turn.arc)*.13));
      const amount=turn.t*turn.t*(3-2*turn.t);
      this.azimuth=turn.start+turn.arc*amount;
      this.zoom=MathUtils.lerp(turn.fromZoom,turn.zoom,amount);
      this.focus.lerpVectors(turn.from,turn,amount);
      if(turn.t===1)this.alignment=null;
    }
    const a=this.azimuth+(hover?.yaw??0),b=this.elevation+(hover?.pitch??0);
    const sin=Math.sin(a), cos=Math.cos(a);
    const aspect=width/height;
    camera.fov=fieldOfView(aspect);
    const slope=slopeFor(aspect);
    const compact=aspect<1;
    let range=0,shiftY=0;
    if(panel&&!this.follow&&!this.site){
      // Frame the disk swept out by the corners. Fitting a new rectangle
      // at every heading made a pure turn dolly in, slide and pull back.
      const r=.5*Math.hypot(bounds.width,bounds.depth)+18;
      const focal=height*.5/slope,depth=r*Math.cos(b),rise=r*Math.sin(b);
      // Reserve the full lower margin above the controls, including the
      // base and shadow. At steep angles the top can hide the lower edge.
      const base=117,lower=rise+base*Math.cos(b),near=depth-base*Math.sin(b);
      const farHeight=focal*rise/panel.height,nearHeight=focal*lower/panel.height;
      // Solve for the distance where the projected near and far heights
      // sum to the available panel height, once for each visible edge.
      const half=(farHeight+nearHeight+near-depth)/2;
      const fitBase=half+Math.sqrt(half*half+depth*(near+nearHeight)-near*farHeight);
      range=Math.max(Math.hypot(2*focal*r/panel.width,depth),fitBase,
        farHeight+Math.hypot(farHeight,depth));
      shiftY=focal*.5*(Math.max(rise/(range-depth),lower/(range-near))-rise/(range+depth));
    }else if(!this.site&&!this.follow){
      for(const sx of [-1,1])for(const sz of [-1,1]){
        const x=sx*(bounds.width*.5+36),z=sz*(bounds.depth*.5+36);
        const along=x*sin+z*cos;
        const dx=Math.abs(x*cos-z*sin);
        const dy=Math.abs(along*Math.sin(b));
        range=Math.max(range,along*Math.cos(b)+Math.max(dx/(slope*aspect*.90),dy/(slope*.78)));
      }
    }
    if(this.site){
      // Pinching changes the orbit radius only. Keep the same centre even
      // on a narrow phone and when rotating through landscape.
      this.tracking=false;
      this.pivot.copy(this.focus);
      range=Math.max(this.site.width/aspect,this.site.height)/(2*slope);
    }else if(this.follow){
      range=this.bay?Math.max(830,570/aspect):Math.max(1080,820/aspect);
      if(this.bay&&this.tracking&&dt>0&&this.pivot.distanceToSquared(p)<180*180)
        this.pivot.lerp(p,1-Math.exp(-4.8*dt));
      else this.pivot.copy(p);
      this.tracking=true;
    } else {
      this.tracking=false;
      // Close views use a constant orbit radius. Re-fitting the four
      // corners on every drag made the city zoom in and out as it turned.
      const detail=clamp((this.zoom-1)/(this.detailAt-1),0,1);
      this.centre.set(bounds.cx,0,bounds.cz);
      this.pivot.lerpVectors(this.centre,this.focus,detail);
      if(this.bay)range=MathUtils.lerp(range,4*bayDistance(aspect),detail);
    }
    range=clamp(range/this.zoom,this.site?12:620,panel?21500:17300);
    if(this.bay&&panel&&!this.follow)camera.near=this.site?clamp(range*.06,1,24):24;
    camera.position.set(sin*Math.cos(b),Math.sin(b),cos*Math.cos(b)).multiplyScalar(range).add(this.pivot);
    camera.lookAt(this.pivot);
    const {pitch,yaw,roll}=attitude;
    this.motion.setFromEuler(this.orbit.set(pitch,yaw,roll,'YXZ'));
    camera.quaternion.multiply(this.motion);
    const bias=this.site?0:1-clamp((this.zoom-1)/1.35,0,1);
    const ox=panel&&!this.follow?(width*.5-panel.x)*bias:0;
    const oy=panel&&!this.follow?(height*.5-panel.y+shiftY)*bias:compact?-.035*height:0;
    camera.setViewOffset(width,height,ox,oy,width,height);
    camera.updateMatrixWorld();
    return range;
  }
}

const point=new Vector3();
const nose=new Vector3();
const goal=new Vector3();
const eye=new Vector3();

// Invert the local projection of the horizontal flight plane. This includes
// perspective away from the centre of the board and the phone's roll. The
// left stick changes altitude and yaw independently of the right thumb.
export function tableTravel(camera,p,right,up,out={}) {
  const amount=Math.min(1,Math.hypot(right,up));
  if(!amount){out.x=out.z=0;return out}
  const m=camera.matrixWorldInverse;
  const e=m.elements;
  eye.copy(p).applyMatrix4(m);
  const depth=Math.max(camera.near,-eye.z);
  const dx=eye.x/depth,dy=eye.y/depth;
  const ax=e[0]+dx*e[2],az=e[8]+dx*e[10];
  const bx=e[1]+dy*e[2],bz=e[9]+dy*e[10];
  let x=az*up-bz*right,z=bx*right-ax*up;
  // Stay well conditioned when the phone is looking along the horizon.
  if(eye.z>=-camera.near || az*bx-ax*bz<.05){
    x=e[0]*right+e[8]*up;
    z=e[8]*right-e[0]*up;
  }
  const k=amount/Math.max(.00001,Math.hypot(x,z));
  out.x=x*k;out.z=z*k;
  return out;
}

// Screen direction for a horizontal move to the target. The guide shows
// which way to push the stick. Its height arrow handles the vertical leg.
export function tableBearing(camera,p,target){
  const m=camera.matrixWorldInverse,e=m.elements;
  eye.copy(p).applyMatrix4(m);
  const dx=target.x-p.x,dz=target.z-p.z;
  if(Math.abs(dx)+Math.abs(dz)<.01)return 0;
  const t=(dx*e[2]+dz*e[10])/Math.max(camera.near,-eye.z);
  return Math.atan2(dx*e[0]+dz*e[8]+eye.x*t,dx*e[1]+dz*e[9]+eye.y*t);
}

// Keep the aircraft at its actual depth, so roofs can occlude it. Ease
// toward a readable minimum on a wide view of the three-kilometre board.
// The two airframes use the same perspective and nearly the same size.
const practiceScale=.86;
export function framePilot(camera,mesh,w,h,practice=false,minimum=0) {
  const {frame,beacons,tablePilot}=mesh.userData;
  const depth=-point.copy(mesh.position).applyMatrix4(camera.matrixWorldInverse).z;
  tablePilot.value=true;
  if(beacons)beacons.visible=false;
  if(depth<=camera.near)return 0;
  const focal=h*.5*camera.projectionMatrix.elements[5];
  const native=frame.userData.radius*focal/depth;
  const unit=clamp(Math.min(w,h)/420,.92,1.42);
  const radius=Math.max(minimum,Math.min(27*unit,Math.sqrt(native*native+48*unit*native+88*unit*unit))*(practice?practiceScale:1));
  frame.scale.setScalar(radius/native);
  return radius;
}

function project(v,camera,width,height) {
  v.project(camera);
  v.x=(1+v.x)*width*.5;
  v.y=(1-v.y)*height*.5;
  return v.z>=-1 && v.z<=1 && v.x>=0 && v.x<=width && v.y>=0 && v.y<=height;
}
const clearance={};
// Use the same solid volumes as flight, including the space below a deck.
// This only selects the locator. WebGL resolves actual per-pixel visibility.
export function behindRoof(camera,p,field) {
  const dx=camera.position.x-p.x,dz=camera.position.z-p.z,dy=camera.position.y-p.y;
  const steps=Math.ceil(Math.hypot(dx,dz)/4);
  for(let i=1;i<steps;i++){
    const u=i/steps,y=p.y+dy*u;
    if(y>400)break;
    const c=field.around(p.x+dx*u,p.z+dz*u,y,clearance);
    if(y<c.floor||y>c.ceiling)return true;
  }
  return false;
}
export function plotFlight(camera,game,w,h,marker,destination,line,radius=0,chase,otherRadius=0,covered) {
  const p=game.p;
  const here=project(point.copy(p),camera,w,h);
  const there=!!game.goal && project(goal.copy(game.goal),camera,w,h);
  marker.style.display=here?'':'none';
  if(here) {
    nose.set(p.x-12*Math.sin(game.yaw),p.y,p.z-12*Math.cos(game.yaw));
    project(nose,camera,w,h);
    const angle=Math.atan2(nose.x-point.x,point.y-nose.y)*180/Math.PI;
    const hidden=radius&&game.field&&behindRoof(camera,p,game.field);
    if(radius)marker.setAttribute('data-hidden',hidden?'true':'false');
    const heading=!radius?'':hidden?'':' translate(0 '+(-radius*.79-2)+') scale(.68)';
    marker.setAttribute('transform','translate('+point.x+' '+point.y+') rotate('+angle+')'+heading);
  }
  // At full-map zoom a waypoint can project inside the rotors. Show a
  // smaller bearing dot at their edge until the drone is within reach.
  // In Air tag the second aircraft is itself the destination.
  const practice=radius&&game.bot&&game.goal===game.bot;
  const gap=here&&there?Math.hypot(point.x-goal.x,point.y-goal.y):Infinity;
  if(chase){
    const show=there&&practice&&gap>radius*.65;
    line.setAttribute('data-tag',practice?'true':'false');
    chase.style.display=show?'':'none';
    if(show){
      const size=Math.max(10,otherRadius+2);
      chase.setAttribute('transform','translate('+goal.x+' '+goal.y+') scale('+size/12+')');
    }
  }
  const near=radius&&gap<radius+22;
  const range=game.range??(game.goal?Math.hypot(p.x-game.goal.x,p.y-game.goal.y,p.z-game.goal.z):Infinity);
  const bearing=near&&gap>2&&range>(game.goal.radius||45);
  destination.style.display=there&&!practice&&(!near||bearing)?'':'none';
  if(bearing&&!practice){
    const k=(radius+20)/gap;
    const x=point.x+(goal.x-point.x)*k,y=point.y+(goal.y-point.y)*k;
    destination.setAttribute('transform','translate('+x+' '+y+') scale(.65)');
  } else if(there&&!practice)destination.setAttribute('transform','translate('+goal.x+' '+goal.y+')');
  const start=radius?radius+6:14,end=practice?(otherRadius||radius*practiceScale)+5:11;
  if(here&&there&&gap>start+end+3){
    const dx=(goal.x-point.x)/gap,dy=(goal.y-point.y)/gap;
    line.setAttribute('d','M'+(point.x+dx*start)+' '+(point.y+dy*start)+'L'+(goal.x-dx*end)+' '+(goal.y-dy*end));
  } else line.setAttribute('d','');
  return here&&(!covered||!covered(point.x,point.y,radius));
}
