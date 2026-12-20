// A solo circuit, independent of relay scoring and the shared team clock.
// Each ring is vertical and faces the previous gate. Small altitude changes
// give pilots a racing line while leaving a level route through every ring.
const start = { x:-245, y:125, z:80 };
const route = [
  ['Merlion bend',   -520,125,-284],
  ['Esplanade',      -344,135,-580],
  ['Helix Bridge',    117,112,-431],
  ['Flyer turn',      375,131,-475],
  ['Flower Dome',     730,132,-165],
  ['Supertree Grove', 505,117, 268],
  ['South curve',     117,135, 405],
  ['Bay finish', start.x,start.y,start.z]
].map(([name,x,y,z])=>({ name,x,y,z,radius:52,points:100 }));
for (const [i,gate] of route.entries()) {
  const prev=route[i-1]||start;
  gate.yaw=Math.atan2(prev.x-gate.x,prev.z-gate.z);
  Object.freeze(gate);
}
Object.freeze(route);

// Match the on-screen ring, rather than awarding points for flying nearby
// or hovering in front of it. A second pass from either side can recover a
// miss. A pilot already in the plane may also slide back through the disk.
export function crossing(a,b,gate) {
  const sx=Math.sin(gate.yaw), sz=Math.cos(gate.yaw);
  const before=(a.x-gate.x)*sx+(a.z-gate.z)*sz;
  const after=(b.x-gate.x)*sx+(b.z-gate.z)*sz;
  const crosses=before*after<=0 && before!==after;
  if(!crosses && Math.abs(after)>1e-6) return null;
  const fraction=crosses?before/(before-after):1;
  const x=a.x+(b.x-a.x)*fraction-gate.x;
  const y=a.y+(b.y-a.y)*fraction-gate.y;
  const z=a.z+(b.z-a.z)*fraction-gate.z;
  return Math.hypot(x*sz-z*sx,y)<=gate.radius ? fraction : -1;
}

// Both race types start at the exact end of the countdown, including
// the remainder of a frame that straddles the start signal.
export function racingTime(timer,dt){
  const waiting=Math.min(timer.countdown,dt);
  timer.countdown-=waiting;
  if(timer.countdown<1e-10)timer.countdown=0;
  return dt-waiting<1e-10?0:dt-waiting;
}

const alignmentLimit=Math.cos(20*Math.PI/180);
export function needsAlignment(flight){
  return !!flight.goal&&!flight.align&&Math.cos(flight.bearing(flight.goal)-flight.yaw)<alignmentLimit;
}

const HZ=8, MAX_SECONDS=600, MAX_CHARS=200000;
const mix=(a,b,t)=>a+(b-a)*t;
const angle=(a,b,t)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;
function sample(a,b,yaw,fraction) {
  return [
    Math.round(mix(a.x,b.x,fraction)*10),
    Math.round(mix(a.y,b.y,fraction)*10),
    Math.round(mix(a.z,b.z,fraction)*10),
    Math.round(angle(a.yaw,yaw,fraction)*10000)
  ];
}

// The two circuits use separate storage keys, gate counts and time targets.
// Accept only bounded, ordered data from the same preset. A very slow lap
// keeps its time and gate splits, with no partial ghost on the next run.
function readBest(raw,preset,gates) {
  if(typeof raw!=='string'||raw.length>MAX_CHARS) return null;
  let r;
  try { r=JSON.parse(raw); } catch { return null; }
  if(r?.version!==1 || r.preset!==preset || !Array.isArray(r.splits) ||
      r.splits.length!==gates || !r.splits.every((t,i)=>
        Number.isFinite(t) && t>(i?r.splits[i-1]:0))) return null;
  const duration=r.splits.at(-1);
  const expected=duration>MAX_SECONDS?0:Math.ceil(duration*HZ)+1;
  if(!Array.isArray(r.samples)||r.samples.length!==expected) return null;
  for(const p of r.samples) {
    if(!Array.isArray(p)||p.length!==4||!p.every(Number.isInteger)||
        Math.abs(p[0])>15200||p[1]<100||p[1]>3800||Math.abs(p[2])>13500||Math.abs(p[3])>32000) return null;
  }
  return r;
}

export class TimedLap {
  constructor({gentle,ghost},course,targets) {
    this.route=course;
    this.preset=gentle?'gentle':'standard';
    this.targets=targets;
    this.personal=readBest(ghost,this.preset,course.length);
    this.best=this.personal?.splits.at(-1)??null;
    this.countdown=3;
    this.time=0;
    this.splits=[];
    this.samples=[];
    this.medal=this.delta=null;
    this.missed=false;
  }
  start(p,yaw) {
    this.last={...p,yaw};
    this.samples.push(sample(this.last,p,yaw,0));
  }
  racingTime(dt) {
    return racingTime(this,dt);
  }
  split(time) {
    if(this.personal)this.delta=time-this.personal.splits[this.splits.length];
    this.splits.push(time);
    this.missed=false;
    if(this.splits.length===this.route.length)
      this.medal=Object.keys(this.targets).find(m=>time<=this.targets[m])||'Finisher';
  }
  capture(flight,dt) {
    const {p}=flight;
    const end=this.time+dt;
    if(end>MAX_SECONDS) this.samples.length=0;
    else {
      // Flight integrates in steps shorter than 1/HZ. Interpolate at fixed
      // sample times so replay speed does not depend on the display rate.
      const next=this.samples.length/HZ;
      if(dt>0&&next<=end) this.samples.push(sample(this.last,p,flight.yaw,(next-this.time)/dt));
      if(this.medal && end>(this.samples.length-1)/HZ)
        this.samples.push(sample(this.last,p,flight.yaw,1));
    }
    this.time=flight.elapsed=end;
    Object.assign(this.last,p,{yaw:flight.yaw});
  }
  ghost(time=this.time) {
    const samples=this.personal?.samples;
    if(!samples?.length || !Number.isFinite(time) || time<0 || time>this.best) return null;
    const i=Math.min(Math.floor(time*HZ),samples.length-2);
    const a=samples[i], b=samples[i+1];
    const t=(time-i/HZ)/(Math.min(this.best,(i+1)/HZ)-i/HZ);
    return { x:mix(a[0],b[0],t)/10, y:mix(a[1],b[1],t)/10, z:mix(a[2],b[2],t)/10,
      yaw:angle(a[3]/10000,b[3]/10000,t) };
  }
  record() {
    if(!this.medal || (this.best!==null && this.time>=this.best)) return null;
    return JSON.stringify({version:1,preset:this.preset,splits:this.splits,samples:this.samples});
  }
}

export class Sprint extends TimedLap {
  constructor(options={}) {
    super(options,route,options.gentle ? {Gold:89,Silver:105,Bronze:138} : {Gold:55,Silver:65,Bronze:85});
  }
  advance(flight,dt) {
    const {p,yaw,checkpoint:gate}=flight;
    const portion=crossing(this.last,p,gate);
    if(portion===-1) this.missed=true;
    if(portion!==null && portion>=0) {
      this.split(this.time+portion*dt);
      flight.points+=gate.points;
      flight.checkpoint=route[++flight.stage];
      if(flight.complete) {
        // Stop the clock and the airframe together at the finish plane.
        for(const key of ['x','y','z']) p[key]=mix(this.last[key],p[key],portion);
        flight.yaw=angle(this.last.yaw,yaw,portion);
        dt*=portion;
      }
    }
    this.capture(flight,dt);
  }
  guidance(flight) {
    const {stage,goal,elapsed,blockedUntil}=flight;
    const mode='Bay Sprint · '+Math.min(stage+1,route.length)+' / '+route.length;
    const title=goal?.name||'Circuit complete';
    let hint='Fly through the ring at speed.';
    if(this.countdown) hint='Hold forward. Start in '+Math.ceil(this.countdown)+'…';
    else if(flight.complete) hint=this.medal+' · '+elapsed.toFixed(2)+' s';
    else if(elapsed<blockedUntil) hint='Path blocked · climb or turn';
    else if(this.missed) hint='Missed it? Face the gate and fly back through.';
    else if(stage===0) hint='Fly through the ring. No need to brake.';
    else if(needsAlignment(flight)) hint='Tap Line up to face the next ring.';
    return {mode,title,hint,progress:stage/route.length};
  }
}
