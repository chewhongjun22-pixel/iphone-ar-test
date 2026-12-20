// One circuit for the phone, native app, race room and C3. The clock trial,
// personal bests and event-room scores are independent of this game.
import {crossing,TimedLap,needsAlignment} from './sprint.js';

export const raceProtocol=2;
const start=Object.freeze({x:-610,y:112,z:-114});
export function makeGates(points){
  const gates=[];
  let end=0;
  for(const [name,x,y,z] of points){
    const prev=gates.at(-1)||start;
    const yaw=Math.atan2(prev.x-x,prev.z-z);
    const leg=Math.hypot(prev.x-x,prev.z-z);
    end+=leg;
    gates.push(Object.freeze({name,x,y,z,yaw,leg,end,radius:46,points:100}));
  }
  return Object.freeze(gates);
}
const route=makeGates([
  ['Bay straight',-337,109,-182],
  ['ArtScience',-88,120,-330],
  ['Helix Bridge',142,105,-465],
  ['Flyer bend',385,118,-357],
  ['Flower Dome',660,103,-224],
  ['Cloud Forest',848,122,38],
  ['Gardens bend',740,108,349],
  ['Meadow',462,116,532],
  ['South turn',164,131,712],
  ['Marina South',-142,109,638],
  ['Promontory',-279,98,353],
  ['Bay finish',-425,112,102]
]);
const length=route.at(-1).end;
export {route as raceGates, start as raceStart};
// Alternate left and right from the centre. All five lanes fit gate one.
export const raceLanes=Object.freeze([0,18,-18,36,-36]);
export const raceColors=Object.freeze(['#ff803e','#20c7ee','#a68aff','#43d394','#f3c046']);

function place(flight,lane,gates=route){
  const yaw=flight.yaw=gates[0].yaw;
  flight.route=gates;
  flight.checkpoint=gates[0];
  flight.p.x=start.x+lane*Math.cos(yaw);
  flight.p.y=start.y;
  flight.p.z=start.z-lane*Math.sin(yaw);
}

// Progress is limited by the last gate actually cleared. Cutting straight
// to the finish can never advance a pilot past a missed ring.
function progress(flight){
  const gate=flight.checkpoint;
  if(!gate)return flight.route.at(-1).end;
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
  flight.checkpoint=flight.route[++flight.stage];
}

function stopAt(pos,old,fraction){
  for(const axis of ['x','y','z'])pos[axis]=old[axis]+fraction*(pos[axis]-old[axis]);
}

function raceGuidance(player,race){
  const {stage,goal,route}=player;
  const mode='Race · '+Math.min(route.length,stage+1)+' / '+route.length;
  let hint='Steer through the orange rings.';
  if(race.countdown)hint=race.room?'Hold forward to launch.':'Hold forward. Beat Kite and Echo through all '+route.length+' gates.';
  else if(race.missed)hint='Missed gate. Turn back through the ring.';
  else if(player.elapsed<player.blockedUntil)hint='Path blocked. Climb or turn.';
  else if(player.elapsed<player.verticalUntil)hint=player.verticalHint;
  else if(needsAlignment(player))hint='Tap Line up to face the gate.';
  return {mode,title:goal?'Gate '+(stage+1)+'/'+route.length+' · '+goal.name:'Finish',hint,progress:race.playerProgress};
}

// Room flights have no simulated rival. Only the room runs advance(), using
// the same velocity limits, wall clearance, gate disks and clock as solo.
export class RoomRace {
  constructor(player,seat,gates=route){
    this.room=true;
    place(player,raceLanes[seat],gates);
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
    this.playerProgress=progress(player)/player.route.at(-1).end;
    Object.assign(this.previous,player.p);
  }
  guidance(player){return raceGuidance(player,this)}
}

// Solo pilots keep their own stick, airframe and gate history. The same
// profiles are baked into Circuit.json for the iPhone simulation. Kite
// takes the inside line. Echo carries more speed through the outer lane.
export const raceBots=Object.freeze([
  Object.freeze({name:'Kite',seat:1,lane:21,offset:17,cruise:.975,gentle:.96,corner:.2}),
  Object.freeze({name:'Echo',seat:2,lane:-21,offset:-14,cruise:.997,gentle:.98,corner:.09})
]);

export class RivalRace extends TimedLap {
  constructor(player,makeFlight,options={}){
    const {gentle=false,seed=0}=options;
    super(options,route,gentle?{Gold:90,Silver:102,Bronze:120}:{Gold:56,Silver:63,Bronze:75});
    this.gentle=gentle;
    place(player,0);
    this.start(player.p,player.yaw);
    this.previous=this.last;
    this.rivals=raceBots.map(profile=>{
      const flight=makeFlight();
      place(flight,profile.lane);
      // Keep the grid fixed. Vary the line and braking slightly between
      // heats, never in response to the display's frame rate.
      const line=route.map((_,i)=>profile.offset+2.5*Math.sin(seed+profile.seat*7+i*2.4));
      const corner=profile.corner*(1+.1*Math.cos(seed*1.3+profile.seat));
      return {...profile,corner,line,flight,previous:{...flight.p},progress:0,gap:0,
        stick:{travel:{x:0,z:0},lift:0,yaw:0}};
    });
    this.gap=this.playerProgress=0;
    this.rank=1;
    this.winner=null;
    this.recoveryGate=null;
    this.heat=null;
  }
  // Keep the race result final. A pilot who lost can still fly the rest
  // of the circuit on the same clock to earn a medal and save a ghost.
  continueLap(){
    if(!this.winner||this.medal||!this.splits.length||this.heat)return false;
    this.heat={winner:this.winner,time:this.time};
    this.winner=null;
    return true;
  }
  tip(){
    const gate=i=>'Gate '+(i+1)+' · '+route[i].name;
    if(this.recoveryGate!==null)return gate(this.recoveryGate)+' — line up before the ring to avoid a return trip.';
    if(!this.splits.length)return 'Hold forward through the first ring. Tap Line up when the next gate is off to one side.';
    const leg=(times,i)=>times[i]-(times[i-1]||0);
    let cost=-Infinity,slowest=0;
    this.splits.forEach((_,i)=>{
      const target=this.personal?leg(this.personal.splits,i):route[i].leg/(this.gentle?42:68);
      const lost=leg(this.splits,i)-target;
      if(lost>cost){cost=lost;slowest=i}
    });
    if(this.personal&&cost>.01)return gate(slowest)+' took '+cost.toFixed(2)+' s longer than on your best lap. '+
      (slowest?'Turn as you clear the previous ring.':'Hold full forward at the start.');
    if(this.personal)return 'You kept pace with your best lap through all '+this.splits.length+' gates cleared.';
    // A clean launch itself costs about a third of a second relative to
    // a flying start. Avoid diagnosing that as a late takeoff.
    if(this.medal&&cost<.5)return 'Clean lap. Race the green ghost of your best time on the next run.';
    return gate(slowest)+' — '+(slowest?'start the turn as you clear gate '+slowest+'.':'hold full forward through the start.');
  }
  steer(pilot,dt){
    const {flight:b,stick}=pilot,offset=pilot.line[b.stage];
    const gate=b.checkpoint;
    const s=Math.sin(gate.yaw),c=Math.cos(gate.yaw);
    const dx=gate.x+offset*c-9*s-b.p.x,dz=gate.z-offset*s-9*c-b.p.z;
    const range=Math.max(.001,Math.hypot(dx,dz));
    const delta=Math.atan2(-dx,-dz)-b.yaw;
    const headingError=Math.atan2(Math.sin(delta),Math.cos(delta));
    // Only adjust the rivals' throttle. A chasing pilot can brake later
    // but never exceed full stick, skip a gate or move the player's drone.
    const ahead=Math.max(0,Math.min(1,(-pilot.gap-6)/85));
    const chase=Math.max(0,Math.min(1,(pilot.gap-12)/36));
    const bend=Math.min(1,Math.abs(headingError));
    const corner=b.stage<3?.075:pilot.corner;
    const cruise=b.stage<3?1:this.gentle?pilot.gentle:pilot.cruise;
    const target=cruise-corner*bend-(b.stage===route.length-1?.045:0);
    const pace=target+(1-target)*chase-.27*ahead;
    stick.travel.x=dx/range*pace;
    stick.travel.z=dz/range*pace;
    stick.yaw=Math.max(-1,Math.min(1,-headingError*3.5));
    stick.lift=Math.max(-.65,Math.min(.65,(gate.y-b.p.y)*.08));
    b.integrate(dt,stick);
  }
  advance(player,dt){
    const {previous,rivals}=this;
    const mine=crossing(previous,player.p,player.checkpoint);
    if(mine===-1){this.missed=true;this.recoveryGate=player.stage}
    const last=route.length-1;
    let finish=mine!=null&&mine>=0&&player.stage===last?mine:Infinity;
    let leader=null,tied=false;
    // Collect all three intersections before committing any gate. A rival
    // crossing later in this step cannot score after the winning instant.
    if(!this.heat)for(const pilot of rivals){
      this.steer(pilot,dt);
      const {flight}=pilot;
      const t=pilot.crossed=crossing(pilot.previous,flight.p,flight.checkpoint);
      if(t==null||t<0||flight.stage!==last)continue;
      if(t<finish){finish=t;leader=pilot;tied=false}
      else if(t===finish)tied=true;
    }
    const fraction=Math.min(1,finish);
    if(mine!=null&&mine>=0&&mine<=fraction){this.split(this.time+dt*mine);pass(player)}
    if(finish<=1){
      this.winner=this.heat?.winner??(tied?'draw':leader?'rival':'player');
      if(!this.heat)this.winnerName=leader?.name;
      stopAt(player.p,previous,fraction);
    }
    this.capture(player,dt*fraction);
    const you=progress(player);
    this.playerProgress=you/length;
    if(this.heat)return;
    this.rank=1;
    this.gap=Infinity;
    for(const pilot of rivals){
      const {flight,previous,crossed}=pilot;
      if(crossed!=null&&crossed>=0&&crossed<=fraction)pass(flight);
      if(finish<=1)stopAt(flight.p,previous,fraction);
      flight.elapsed=player.elapsed;
      const distance=progress(flight);
      pilot.progress=distance/length;
      pilot.gap=you-distance;
      this.gap=Math.min(this.gap,pilot.gap);
      if(distance>you)this.rank++;
      Object.assign(previous,flight.p);
    }
  }
  guidance(player){return raceGuidance(player,this)}
}
