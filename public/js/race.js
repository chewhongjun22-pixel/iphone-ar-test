// A short side-by-side race through the bay. The existing clock trial,
// personal bests and event-room scores are independent of this game.
import {crossing,racingTime} from './sprint.js';

const start={x:-610,y:112,z:-114};
const route=[];
let length=0;
for(const [name,x,y,z] of [
  ['Bay straight',-337,109,-182],
  ['ArtScience',-88,120,-330],
  ['Helix Bridge',142,105,-465],
  ['Flyer bend',385,118,-357],
  ['Flower Dome',468,96,-63],
  ['Supertree Grove',398,115,246],
  ['Gardens finish',88,112,377]
]){
  const prev=route.at(-1)||start;
  const yaw=Math.atan2(prev.x-x,prev.z-z);
  const leg=Math.hypot(prev.x-x,prev.z-z);
  length+=leg;
  route.push(Object.freeze({name,x,y,z,yaw,leg,end:length,radius:46,points:100}));
}
Object.freeze(route);
export {route as raceGates, start as raceStart};
// Alternate left and right from the centre. All five lanes fit gate one.
export const raceLanes=Object.freeze([0,18,-18,36,-36]);
export const raceColors=Object.freeze(['#ff803e','#20c7ee','#a68aff','#43d394','#f3c046']);

function place(flight,lane){
  const yaw=flight.yaw=route[0].yaw;
  flight.route=route;
  flight.checkpoint=route[0];
  flight.p.x=start.x+lane*Math.cos(yaw);
  flight.p.y=start.y;
  flight.p.z=start.z-lane*Math.sin(yaw);
}

// Progress is limited by the last gate actually cleared. Cutting straight
// to the finish can never advance a pilot past a missed ring.
function progress(flight){
  const gate=flight.checkpoint;
  if(!gate)return length;
  const {x,y,z}=flight.p;
  const remaining=(x-gate.x)*Math.sin(gate.yaw)+(z-gate.z)*Math.cos(gate.yaw);
  // A pilot who missed the disk still needs to get back to it. The
  // absolute distance also handles a recovery from the far side.
  const side=(x-gate.x)*Math.cos(gate.yaw)-(z-gate.z)*Math.sin(gate.yaw);
  const outside=Math.max(0,Math.hypot(side,y-gate.y)-gate.radius);
  return gate.end-Math.min(gate.leg,Math.max(.01,Math.hypot(remaining,outside)));
}

function pass(flight){
  flight.points+=flight.checkpoint.points;
  flight.checkpoint=route[++flight.stage];
}

function stopAt(pos,old,fraction){
  for(const axis of ['x','y','z'])pos[axis]=old[axis]+fraction*(pos[axis]-old[axis]);
}

// Room flights have no simulated rival. Only the room runs advance(), using
// the same velocity limits, wall clearance, gate disks and clock as solo.
export class RoomRace {
  constructor(player,seat){
    this.room=true;
    place(player,raceLanes[seat]);
    this.previous={...player.p};
    this.countdown=0;
    this.missed=false;
    this.playerProgress=0;
  }
  racingTime(dt){return dt}
  advance(player,dt){
    const fraction=crossing(this.previous,player.p,player.checkpoint);
    if(fraction===-1)this.missed=true;
    if(fraction!==null&&fraction>=0){
      pass(player);
      this.missed=false;
      if(!player.checkpoint){
        stopAt(player.p,this.previous,fraction);
        dt*=fraction;
        player.v.x=player.v.y=player.v.z=0;
      }
    }
    player.elapsed+=dt;
    this.playerProgress=progress(player)/length;
    Object.assign(this.previous,player.p);
  }
  guidance(player){
    const info=RivalRace.prototype.guidance.call(this,player);
    if(this.countdown)info.hint='Hold forward to launch.';
    return info;
  }
}

export class RivalRace {
  constructor(player,rival,gentle=false){
    this.rival=rival;
    this.gentle=gentle;
    place(player,0);
    place(rival,21);
    this.previous={...player.p};
    this.other={...rival.p};
    this.stick={travel:{x:0,z:0},lift:0,yaw:0};
    this.countdown=3;
    this.gap=this.playerProgress=this.rivalProgress=0;
    this.winner=null;
    this.missed=false;
  }
  racingTime(dt){return racingTime(this,dt)}
  steer(dt){
    const {rival:b,stick}=this;
    const gate=b.checkpoint;
    // Aim through the plane, slightly to the right of centre. Ease into
    // bends and turn the nose with the same input limits as the pilot.
    const s=Math.sin(gate.yaw),c=Math.cos(gate.yaw);
    const dx=gate.x+18*c-9*s-b.p.x,dz=gate.z-18*s-9*c-b.p.z;
    const range=Math.max(.001,Math.hypot(dx,dz));
    const delta=Math.atan2(-dx,-dz)-b.yaw;
    const headingError=Math.atan2(Math.sin(delta),Math.cos(delta));
    // Kite eases off when comfortably ahead. It still has to fly the
    // course and can never exceed the same full-stick speed as the player.
    const advantage=Math.max(0,Math.min(1,(-this.gap-8)/100));
    const bend=Math.min(1,Math.abs(headingError));
    const corner=b.stage<3?.075:.22;
    const cruise=b.stage<3?1:this.gentle?.93:.965;
    const pace=cruise-.22*advantage-corner*bend-(b.stage===route.length-1?.045:0);
    stick.travel.x=dx/range*pace;
    stick.travel.z=dz/range*pace;
    stick.yaw=Math.max(-1,Math.min(1,-headingError*3.5));
    stick.lift=Math.max(-.65,Math.min(.65,(gate.y-b.p.y)*.08));
    b.integrate(dt,stick);
  }
  advance(player,dt){
    const {rival,previous,other}=this;
    this.steer(dt);
    const mine=crossing(previous,player.p,player.checkpoint);
    const theirs=crossing(other,rival.p,rival.checkpoint);
    if(mine===-1)this.missed=true;
    const cleared=mine!==null&&mine>=0;
    const passed=theirs!==null&&theirs>=0;
    const last=route.length-1;
    const a=cleared&&player.stage===last?mine:Infinity;
    const b=passed&&rival.stage===last?theirs:Infinity;
    const fraction=Math.min(1,a,b);
    if(cleared&&mine<=fraction){pass(player);this.missed=false}
    if(passed&&theirs<=fraction)pass(rival);
    if(a<=1||b<=1){
      // A photo finish uses the same instant for both positions, regardless
      // of frame rate or which vehicle happened to be integrated first.
      this.winner=a===b?'draw':a<b?'player':'rival';
      stopAt(player.p,previous,fraction);
      stopAt(rival.p,other,fraction);
    }
    player.elapsed+=dt*fraction;
    rival.elapsed=player.elapsed;
    const you=progress(player),kite=progress(rival);
    this.playerProgress=you/length;
    this.rivalProgress=kite/length;
    this.gap=you-kite;
    Object.assign(previous,player.p);Object.assign(other,rival.p);
  }
  guidance(player){
    const {stage,goal}=player;
    const mode='Race · '+Math.min(route.length,stage+1)+' / '+route.length;
    let hint='Steer through the orange rings.';
    if(this.countdown)hint='Hold forward. Beat Kite through seven gates.';
    else if(this.missed)hint='Missed gate. Turn back through the ring.';
    else if(player.elapsed<player.blockedUntil)hint='Path blocked. Climb or turn.';
    else if(player.elapsed<player.verticalUntil)hint=player.verticalHint;
    else if(goal&&Math.cos(player.bearing(goal)-player.yaw)<.7)hint='Tap Line up to face the gate.';
    return {mode,title:goal?'Gate '+(stage+1)+' · '+goal.name:'Finish',hint,progress:this.playerProgress};
  }
}
