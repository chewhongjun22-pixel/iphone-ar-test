// Simulation mirrors Flight.swift. The map, waypoints and relay coordinates
// use metres east, up, south. Positive yaw turns the nose toward the west.
import { Sprint } from './sprint.js';
import { RivalRace,RoomRace } from './race.js';

const standard = { dead:.05, linear:.64, speed:68, climb:32, yaw:2.1, yawGain:11, accel:7, brake:8 };
const gentle = { dead:.10, linear:.55, speed:42, climb:21, yaw:1.24, yawGain:9, accel:4.8, brake:10 };
const axis = (v, preset) => {
  const t = Math.min(1, Math.max(0, (Math.abs(v) - preset.dead) / (1-preset.dead)));
  return Math.sign(v) * t * (preset.linear + t * (1-preset.linear));
};
const wrap = a => Math.atan2(Math.sin(a),Math.cos(a));
// Radial shaping for the movement stick keeps diagonals on the pilot's
// chosen heading. A light touch near centre is useful for lining up a scan.
const shape=(v,soft)=>{
  const dead=soft?.12:.085;
  const t=Math.min(1,Math.max(0,(Math.abs(v)-dead)/(1-dead)));
  return Math.sign(v)*t*((soft?.35:.44)+(soft?.65:.56)*t);
};
function approach(error,rate,limit,dt){
  const change=error*(1-Math.exp(-rate*dt));
  return Math.max(-limit*dt,Math.min(limit*dt,change));
}

// Browser pilot controller. The desired velocity is in the horizontal
// world plane, including for a tilted, screen-relative tabletop. Thrust is
// bounded as a vector, so reversing a stick cannot reverse velocity in one
// frame. Vertical control is independent of braking on the other stick.
function thrust(f,stick,lift,dt,c,s){
  const {v,response:r}=f,soft=r===gentle;
  const table=stick.travel&&!f.timed&&f.mission!=='rival';
  const speed=table?(soft?36:48):r.speed;
  const climb=table?(soft?15:21):r.climb;
  let x,z;
  if(stick.travel){x=stick.travel.x;z=stick.travel.z}
  else{
    x=c*stick.strafe-s*stick.forward;
    z=-s*stick.strafe-c*stick.forward;
  }
  const pressure=Math.hypot(x,z);
  const k=pressure?shape(pressure,soft)*speed/pressure:0;
  const dx=x*k-v.x,dz=z*k-v.z;
  const error=Math.hypot(dx,dz);
  const braking=dx*v.x+dz*v.z<0;
  // Letting go engages hover hold. Brake more firmly than in a banked
  // turn, with a short easing tail so a small correction settles cleanly.
  const hold=table?4:soft?5.5:4.9;
  const limit=speed*(!k?hold:braking?3.25:soft?1.35:1.75);
  const response=!k?(soft?15:13):braking?9:soft?4.8:6.1;
  const gain=error?approach(error,response,limit,dt)/error:0;
  const ax=dx*gain,az=dz*gain;
  v.x+=ax;v.z+=az;
  if(!k&&Math.hypot(v.x,v.z)<.025)v.x=v.z=0;
  // A pilot taking over a descending guided flight can immediately arrest
  // that descent. Once level, ramp into the requested climb normally.
  const arrest=v.y*lift<0;
  v.y+=approach(climb*lift-v.y,lift?8:10,climb*(arrest?5.2:lift?3:4),dt);
  if(!lift&&Math.abs(v.y)<.015)v.y=0;

  // Lean into acceleration, hold a small cruising tilt against drag, and
  // pitch back while slowing. The rendered aircraft and motors share it.
  const rate=Math.max(.0001,dt*speed);
  const tx=.108*v.x/speed+.171*ax/rate,tz=.108*v.z/speed+.171*az/rate;
  const scale=Math.min(1,.41/Math.max(.0001,Math.hypot(tx,tz)));
  const settle=1-Math.exp(-11*dt);
  f.roll+=((tx*c-tz*s)*scale-f.roll)*settle;
  f.pitch+=(-(tx*s+tz*c)*scale-f.pitch)*settle;
}
export const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);

// Camera state stays outside the pilot pose sent to C3. Collapse the boom
// immediately at walls, then use a damped return as the airframe clears them.
export class ChaseRig {
  constructor() {
    this.space={};
    this.reset();
  }
  reset() {
    this.fraction=1;
    this.obstructed=false;
    this.leadX=this.leadY=this.leadZ=this.fovKick=0;
  }
  sample(game,dt,angle,arm,rise,reduced) {
    const {p,v,field}=game;
    const s=Math.sin(angle),c=Math.cos(angle);
    let free=1;
    // The city height grid is spaced every four metres. Include the end of
    // the boom and a narrow shoulder on both sides of the near plane.
    const steps=Math.ceil(arm/2);
    sweep: for(let i=1;i<=steps;i++) {
      const f=i/steps;
      const x=p.x+s*arm*f,y=p.y+rise*f,z=p.z+c*arm*f;
      for(let side=-1.5;side<=1.5;side+=1.5) {
        const cell=field.around(x+side*c,z-side*s,y,this.space);
        if(y<=cell.floor+2||y>=cell.ceiling-2) {
          free=Math.max(0,(i-2)/steps);break sweep;
        }
      }
    }
    this.fraction=Math.min(free,this.fraction+(free-this.fraction)*(1-Math.exp(-4*dt)));
    // A wall along the edge of a grid cell can alternately clear and block
    // the boom. Leave cockpit view only once there is space for the drone.
    this.obstructed=this.fraction*arm<(this.obstructed?16:11);
    const k=1-Math.exp(-5*dt);
    this.fovKick=reduced?0:this.fovKick+(Math.min(4.5,game.speed*.066)-this.fovKick)*k;
    this.leadX=reduced?0:this.leadX+(v.x*.135-this.leadX)*k;
    this.leadY=reduced?0:this.leadY+(v.y*.16-this.leadY)*k;
    this.leadZ=reduced?0:this.leadZ+(v.z*.135-this.leadZ)*k;
    return this.fraction;
  }
}

export class Flight {
  constructor(mission, routes, field, options={}) {
    this.mission = mission;
    this.touch=!!options.touch;
    this.route = routes[mission] || [];
    // The standalone game's horizontal scan ring has an independent height
    // allowance. Event, delivery and relay ranges remain three-dimensional.
    this.scanZone=mission==='explore' && !!options.scanZone;
    this.field = field;
    this.p = { x:-245, y:125, z:80 };
    this.v = { x:0, y:0, z:0 };
    this.yaw = this.turn = this.pitch = this.roll = this.elapsed = 0;
    this.dwell = this.stage = this.points = this.blockedUntil = this.verticalUntil = 0;
    this.practiceScore = this.practiceTime = this.nextCatch = 0;
    this.separated = true;
    this.peers = [];
    this.me = this.order = this.bot = null;
    this.response = options.gentle || mission==='lesson' ? gentle : standard;
    this.pilotControls=!!options.pilotControls||mission==='race'||mission==='rival';
    this.ratings = [];
    this.resetApproach();
    this.space = {};
    if (mission==='sprint') {
      this.sprint = new Sprint(options);
      this.route = this.sprint.route;
    }
    if(mission==='race')this.race=options.seat!=null?new RoomRace(this,options.seat,options.gates):
      new RivalRace(this,()=>new Flight('rival',{},field,options),options);
    this.timed=this.race||this.sprint;
    this.checkpoint = this.route[0];
    if (mission==='lesson') {
      this.route=[
        {name:'Lift buoy',x:-245,y:150,z:-12,radius:22},
        {name:'Turn buoy',x:-140,y:150,z:-60,radius:32},
        {name:'Hover buoy',x:-140,y:150,z:-60,radius:43}
      ];
      this.checkpoint=this.route[0];
    }
    if (this.checkpoint) this.yaw = this.bearing(this.checkpoint);
    this.sprint?.start(this.p,this.yaw);
    if (mission === 'tag') this.tag(0);
  }

  get score() { return this.bot ? this.practiceScore : this.points; }
  get speed() { return Math.hypot(this.v.x,this.v.y,this.v.z); }
  get cargo() { return this.mission==='delivery' && this.stage%2===1; }
  get complete() { return !!this.race?.winner || (this.mission!=='tag' && this.stage===this.route.length); }
  get goal() { return this.order || this.checkpoint; }
  get scanning() { return this.scanZone && !this.order && !!this.checkpoint; }
  get range() {
    const g=this.goal;
    if(!g)return Infinity;
    return this.scanning?Math.hypot(this.p.x-g.x,this.p.z-g.z):distance(this.p,g);
  }
  get scanLift() {
    if(!this.scanning)return 0;
    const dy=this.goal.y-this.p.y;
    return Math.abs(dy)<=this.goal.radius?0:dy-Math.sign(dy)*this.goal.radius;
  }
  get chasing() { return this.mission==='tag' && !!(this.bot || this.me?.it); }
  get cooldown() {
    if(this.bot) return Math.max(0,Math.ceil(this.nextCatch-this.practiceTime));
    return Math.max(this.me?.cooldown||0,this.checkpoint?.cooldown||0);
  }
  get rating() {
    return this.ratings.length?Math.round(this.ratings.reduce((a,b)=>a+b,0)/this.ratings.length):0;
  }
  get limit() { return this.mission==='explore' ? 25 : 12; }
  bearing(to) { return Math.atan2(this.p.x-to.x,this.p.z-to.z); }
  face() { if(this.mission!=='lesson') this.align = true; }

  // Test the airframe footprint on both sides of elevated decks.
  clearance(x,z) {
    let floor=10, ceiling=380;
    for(let dx=-4;dx<=4;dx+=4) for(let dz=-4;dz<=4;dz+=4) {
      const c = this.field.around(x+dx,z+dz,this.p.y,this.space);
      floor = Math.max(floor,c.floor+6);
      ceiling = Math.min(ceiling,c.ceiling-6);
    }
    this.space.floor=floor;
    this.space.ceiling=ceiling;
    return this.space;
  }
  integrate(dt,stick) {
    const r=this.response;
    const pilot=this.pilotControls||!!stick.travel;
    const yaw=pilot?shape(stick.yaw,r===gentle):axis(stick.yaw,r);
    const lift=pilot?shape(stick.lift,r===gentle):axis(stick.lift,r);
    const blend=1-Math.exp(-r.yawGain*dt);
    let angle;
    if (yaw || !this.goal) this.align=false;
    if (this.align) {
      const delta = wrap(this.bearing(this.goal)-this.yaw);
      this.turn = Math.min(r.yaw,Math.max(-r.yaw,delta*9));
      angle=this.turn*dt;
      // A small angular error can miss a roof by 15 m across the bay.
      // Settle onto the actual bearing without an abrupt final turn.
      if(Math.abs(delta)<(pilot?Math.min(.001,r.yaw*dt):.015)){
        angle=pilot?delta:0;
        this.turn=0;
        this.align=false;
      }
    } else if(pilot){
      const target=-r.yaw*yaw;
      const rate=!yaw||target*this.turn<0?24:r.yawGain;
      const change=(target-this.turn)*(1-Math.exp(-rate*dt));
      // Integrate angular velocity across the step, including on release.
      angle=target*dt-change/rate;
      this.turn+=change;
      if(!yaw&&Math.abs(this.turn)<.0005)this.turn=0;
    }else{
      this.turn+=(-r.yaw*yaw-this.turn)*blend;
      angle=this.turn*dt;
    }
    this.yaw=wrap(this.yaw+angle);
    const c=Math.cos(this.yaw),s=Math.sin(this.yaw);
    const {p,v}=this;
    const oldX=v.x,oldZ=v.z,oldY=v.y;
    if(pilot)thrust(this,stick,lift,dt,c,s);
    else{
      // Retain event flight calibration for shared iPhone/C3 rooms.
      const forward=axis(stick.forward,r),strafe=axis(stick.strafe,r);
      const ratio=r.speed/Math.max(1,Math.hypot(forward,strafe));
      const gain=1-Math.exp(-(forward||strafe||lift?r.accel:r.brake)*dt);
      v.x+=((strafe*c-forward*s)*ratio-v.x)*gain;
      v.y+=(r.climb*lift-v.y)*gain;
      v.z+=((-strafe*s-forward*c)*ratio-v.z)*gain;
      this.roll+=(.38*strafe-.09*this.turn*forward-this.roll)*blend;
      this.pitch+=(.29*forward-this.pitch)*blend;
    }
    // Slide along walls and let the player climb clear of obstacles.
    for(const dir of ['x','z']) {
      const velocity=pilot?((dir==='x'?oldX:oldZ)+v[dir])*.5:v[dir];
      if (!velocity) continue;
      const next=p[dir]+velocity*dt;
      const cell=this.clearance(dir==='x'?next:p.x,dir==='z'?next:p.z);
      if (Math.abs(next)<=(dir==='x'?1520:1350) && p.y>=cell.floor && p.y<=cell.ceiling) p[dir]=next;
      else {
        if (Math.abs(v[dir])>2) this.blockedUntil=this.elapsed+.75;
        v[dir]=0;
      }
    }
    const cell=this.clearance(p.x,p.z), y=p.y+(pilot?(oldY+v.y)*.5:v.y)*dt;
    p.y=Math.min(cell.ceiling,Math.max(cell.floor,y));
    if(y!==p.y) {
      if(lift*v.y>0){
        this.verticalUntil=this.elapsed+.65;
        this.verticalHint=lift<0
          ? (cell.floor>10?'Move clear of the roof to descend':'Minimum altitude reached')
          : (cell.ceiling<380?'Move out from below the deck':'Maximum altitude reached');
      }
      v.y=0;
    }
  }
  step(dt,stick) {
    if (this.complete) return;
    dt=Math.min(.1,Math.max(0,dt));
    if(this.timed) {
      dt=this.timed.racingTime(dt);
      if(!dt) return;
    }
    const subdivisions=Math.max(1,Math.ceil(dt*90));
    if(this.timed) {
      for(let i=0;i<subdivisions&&!this.complete;i++) {
        this.integrate(dt/subdivisions,stick);
        this.timed.advance(this,dt/subdivisions);
      }
      return;
    }
    this.elapsed+=dt;
    if(this.mission==='lesson') {
      for(let i=0;i<subdivisions&&!this.complete;i++) this.lesson(dt/subdivisions,stick);
      return;
    }
    for(let i=0;i<subdivisions;i++) this.integrate(dt/subdivisions,stick);
    if(this.mission==='tag') this.tag(dt);
    else {
      const target=this.checkpoint;
      const range=this.range;
      const hovering=!this.order && range<=target.radius && !this.scanLift && this.speed<=this.limit;
      if(this.mission==='delivery') this.approach(dt,range,hovering);
      if(hovering) this.dwell+=dt;
      else this.dwell=0;
      if(this.dwell+1e-9>=target.hold) {
        if(this.mission==='delivery') {
          // Skill ratings are feedback only. The shared mission points stay
          // identical to iOS, and no student loses a delivery for flying fast.
          const landing=Math.max(0,1-this.entrySpeed/68);
          const hover=Math.max(0,1-this.motion/(this.dwell*this.limit));
          this.ratings.push(Math.round(Math.max(0,40*landing+60*hover-this.breaks*8)));
          this.resetApproach();
        }
        this.points+=target.points;
        this.checkpoint=this.route[++this.stage];
        this.dwell=0;
      }
    }
  }
  resetApproach() {
    this.entrySpeed=null;
    this.motion=0;
    this.breaks=0;
  }
  approach(dt,range,hovering) {
    if(this.order) { this.resetApproach();return; }
    const r=this.checkpoint.radius;
    if(range>1.5*r) this.entrySpeed=null;
    if(range<=r && this.entrySpeed===null) this.entrySpeed=this.speed;
    if(hovering) this.motion+=dt*this.speed;
    else {
      if(this.dwell>.1) this.breaks++;
      this.motion=0;
    }
  }
  // Isolate the axis being learnt. An axis already held on entry to the
  // next exercise must return to neutral before it can advance that step.
  lesson(dt,stick) {
    const controls={lift:0,yaw:0,forward:0,strafe:0};
    const key=['lift','yaw','forward'][this.stage];
    if(Math.abs(stick[key])<=.1) this.waitNeutral=false;
    if(!this.waitNeutral) controls[key]=Math.max(0,stick[key]);
    this.integrate(dt,controls);
    const buoy=this.checkpoint;
    let passed=false;
    if(this.stage===0 && this.p.y>=buoy.y) {
      this.p.y=buoy.y;this.v.y=0;
      passed=true;
    } else if(this.stage===1 && this.yaw<=this.bearing(buoy)) {
      this.yaw=this.bearing(buoy);this.turn=0;
      passed=true;
    } else if(this.stage===2) {
      // Keep the first approach inside the bay. Releasing the stick and
      // holding still is required even if the pilot reaches the soft stop.
      if(this.p.z<=buoy.z) {
        this.p.z=buoy.z;this.p.x=buoy.x;
        this.v.x=this.v.z=0;
      }
      const braking=distance(this.p,buoy)<=buoy.radius && this.speed<2;
      const neutral=Object.values(stick).every(v=>Math.abs(v)<=.1);
      this.dwell=braking&&neutral?this.dwell+dt:0;
      passed=this.dwell>=.65;
    }
    if(passed) {
      this.checkpoint=this.route[++this.stage];
      this.waitNeutral=true;
    }
  }
  lessonGuidance() {
    const stage=this.stage, mode='First flight · '+Math.min(3,stage+1)+' / 3';
    let title,hint,progress;
    if(stage===0) {
      title='Climb to 150 m';
      hint=this.touch?'Push the left stick up.':'Push the left stick up or hold ↑.';
      progress=(this.p.y-125)/25;
    } else if(stage===1) {
      title='Turn right to the buoy';
      hint=this.touch?'Move the left stick right.':'Move the left stick right or hold →.';
      progress=this.yaw/this.bearing(this.goal);
    } else if(stage===2) {
      const close=distance(this.p,this.goal)<=this.goal.radius;
      title=close?'Brake and hover':'Fly toward the buoy';
      hint=close?'Release both sticks and hold still.':this.touch?'Push the right stick up.':'Push the right stick up or hold W.';
      progress=close?this.dwell/.65:1-distance(this.p,this.goal)/175;
    } else return {title:'Flight ready',mode,hint:'Launching your mission…',progress:1};
    if(this.waitNeutral) hint='Centre the stick, then try again.';
    return {title,mode,hint,progress:Math.min(1,Math.max(0,progress))};
  }
  tag(dt) {
    const peers=this.peers.filter(q=>q.mission==='tag');
    if(!this.me || peers.length===0) {
      this.practiceTime+=dt;
      const t=this.practiceTime;
      this.bot={x:-245+184*Math.sin(t*.16),y:125+28*Math.sin(t*.29),z:-110-140*Math.cos(t*.16),
        yaw:Math.atan2(-184*Math.cos(t*.16),-140*Math.sin(t*.16)),id:'practice',name:'Practice drone'};
      const d=distance(this.p,this.bot);
      if(d>45) this.separated=true;
      if(!this.order && this.separated && d<=45 && t>=this.nextCatch) {
        this.practiceScore+=100;
        this.nextCatch=t+4;
        this.separated=false;
      }
      this.checkpoint=this.bot;
    } else {
      this.bot=null;
      this.points=this.me.score;
      this.checkpoint=this.me.it ? peers.reduce((best,q)=>distance(this.p,best)<distance(this.p,q)?best:q) : peers.find(q=>q.it);
    }
  }
  guidance() {
    if(this.mission==='lesson') return this.lessonGuidance();
    if(this.timed) return this.timed.guidance(this);
    const goal=this.goal, d=this.range;
    let title='', mode='', hint='', progress=0;
    if(this.order) {
      mode='C3 assignment';
      title=this.order.text;
      hint=d>45?'Reach the marker within 45 m':'At the marker · hold position';
    } else if(this.mission==='tag') {
      mode=this.bot?'Air tag · Practice':'Air tag · Live';
      if(this.bot) {
        title='Tag the practice drone';
        if(this.practiceTime<this.nextCatch) hint='Tagged! Cooldown '+Math.ceil(this.nextCatch-this.practiceTime)+' s';
        else if(!this.separated) hint='Move 45 m away to rearm';
        else hint='Get within 45 m to score';
      } else {
        title=goal?(this.me.it?'Tag ':'Evade ')+goal.name:'Waiting for a chaser';
        hint=d<=45?'Separate by 45 m before tagging':this.me.it?'Get within 45 m to tag':'Stay more than 45 m away';
      }
      progress=Math.min(1,45/Math.max(d,1));
    } else if(goal) {
      const scan=this.mission==='explore';
      mode=(scan?'Explore':'Delivery')+' · '+(this.stage+1)+' / '+this.route.length;
      title=(scan?'Scan ':this.cargo?'Deliver to ':'Collect at ')+goal.name;
      progress=this.dwell/goal.hold;
      if(this.scanning){
        const lift=this.scanLift;
        if(lift) hint=(lift>0?'Climb ':'Descend ')+Math.ceil(Math.abs(lift))+' m to scan';
        else if(d>2*goal.radius) hint='Fly into the ring and release the sticks';
        else if(d>goal.radius) hint='Move '+Math.ceil(d-goal.radius)+' m closer';
        else if(this.speed>this.limit) hint='Release the sticks to scan';
        else hint='Scanning… Hold still';
      }
      else if(!scan && d<2*goal.radius && d>goal.radius && this.speed>this.limit) hint='Ease off for a smoother approach';
      else if(!scan && d>goal.radius && Math.hypot(this.p.x-goal.x,this.p.z-goal.z)<goal.radius){
        const dy=goal.y-this.p.y;
        const allowance=Math.sqrt(Math.max(0,goal.radius**2-(this.p.x-goal.x)**2-(this.p.z-goal.z)**2));
        hint=(dy>0?'Climb ':'Descend ')+Math.ceil(Math.abs(dy)-allowance)+' m to reach the pad';
      }
      else if(d>goal.radius) hint='Fly within '+goal.radius+' m and hover';
      else if(this.speed>this.limit) hint='Release the sticks to hover';
      else hint=scan?'Scanning landmark…':this.cargo?'Unloading parcel…':'Loading parcel…';
    }
    if(this.elapsed<this.blockedUntil && !this.dwell) hint='Path blocked · climb or turn';
    else if(this.elapsed<this.verticalUntil && !this.dwell) hint=this.verticalHint;
    return {mode,title,hint,progress};
  }
}
