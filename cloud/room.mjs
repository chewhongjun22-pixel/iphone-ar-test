import {Flight} from '../public/js/flight.js';
import {raceLanes,raceGates,raceProtocol,makeGates} from '../public/js/race.js';

// Older installed pilots know seven rings. Keep their rooms and saved
// heats on that course. A single room can only run one course version.
const original=makeGates([
  ['Bay straight',-337,109,-182],['ArtScience',-88,120,-330],
  ['Helix Bridge',142,105,-465],['Flyer bend',385,118,-357],
  ['Flower Dome',468,96,-63],['Supertree Grove',398,115,246],['Gardens finish',88,112,377]
]);

export const CAPACITY=raceLanes.length;
export const GRACE=20000;
export const ROOM_TTL=30*60*1000;
const LIMIT=240000, AFTER_FIRST=45000;
const HZ=30, neutral=Object.freeze({yaw:0,lift:0,forward:0,strafe:0});
const q=x=>Math.round(x*1000)/1000;
const axis=v=>Number.isFinite(v)&&Math.abs(v)<=1;
export function callsign(name){
  if(typeof name!=='string')return '';
  // Keep labels bounded, single-line and free of invisible direction controls.
  return [...name.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} ._\-]/gu,'').replace(/\s+/g,' ').trim()].slice(0,16).join('').trim();
}
function input(msg){
  const {yaw,forward,strafe,lift,travel}=msg;
  if(![yaw,lift,forward,strafe].every(axis))return;
  if(travel!=null&&(!axis(travel.x)||!axis(travel.z)))return;
  return {yaw,forward,strafe,lift,...(travel?{travel:{x:travel.x,z:travel.z}}:{})};
}
function grid({field,gates},p){
  const flight=new Flight('race',{},field,{seat:p.seat,gentle:p.gentle,gates});
  Object.assign(p,{flight,ready:false,finish:null,dnf:false,retiredAt:undefined,splits:[],control:neutral,lastInput:0,seq:-1});
}
function serialize(p){
  const {flight:f,control,...state}=p;
  const {p:pos,v,yaw,turn,roll,pitch,elapsed,stage,align,blockedUntil,verticalUntil,verticalHint}=f;
  return {...state,pos,v,yaw,turn,roll,pitch,elapsed,stage,align,blockedUntil,verticalUntil,verticalHint,
    missed:f.race.missed,progress:f.race.playerProgress};
}
function restore({field,gates},s){
  const {pos,v,yaw,turn,roll,pitch,elapsed,stage,align,blockedUntil,verticalUntil,verticalHint,missed,progress,...p}=s;
  const f=new Flight('race',{},field,{seat:p.seat,gentle:p.gentle,gates});
  Object.assign(f.p,pos);Object.assign(f.v,v);
  Object.assign(f,{yaw,turn,roll,pitch,elapsed,stage,align,blockedUntil,verticalUntil,verticalHint,
    checkpoint:gates[stage],points:stage*100});
  Object.assign(f.race,{missed,playerProgress:progress,previous:{...pos}});
  return {...p,control:neutral,flight:f};
}

// One instance per private room. No clocks or sockets in here so the very
// same game can be driven by a deterministic test or a Durable Object.
export class RaceRoom{
  constructor(field,saved,version=raceProtocol){
    this.field=field;
    this.version=saved?saved.version??1:version;
    this.host=null;
    this.pilots=[];
    this.phase='lobby';
    this.heat=1;
    this.startAt=0;
    this.endAt=0;
    this.tick=0;
    this.events=[];
    this.revision=0;
    if(saved){
      const {pilots,...props}=saved;
      Object.assign(this,props);
      this.pilots=pilots.map(s=>restore(this,s));
    }
  }
  save(){
    const {field,pilots,...props}=this;
    return {...props,pilots:pilots.map(serialize)};
  }
  get gates(){return this.version===1?original:raceGates}
  get active(){return this.phase==='countdown'||this.phase==='racing'}
  get captain(){return this.pilots.find(p=>p.online)?.id??null}
  get canStart(){return this.phase==='lobby'&&this.pilots.length>=2&&this.pilots.every(p=>p.online&&p.ready)}
  log(at,text){
    this.events.unshift({at,text,id:++this.revision});
    this.events.length=Math.min(this.events.length,12);
  }
  // The private token never enters a broadcast. A resume replaces the socket,
  // not the seat, finish time or lane. IDs are unique even when lanes are reused.
  join(msg,now,token){
    if(msg.v!=null&&msg.v!==this.version)return {error:this.version===1?
      'This room uses the earlier seven-gate course. Create a new room for the longer race.':
      'The room uses a longer circuit. Reload the page or update the iPhone app to join.'};
    this.advance(now);
    if(msg.create!==undefined&&typeof msg.create!=='boolean')return {error:'Invalid room request.'};
    if(msg.role==='watch'){
      if(msg.create&&this.host)return {error:'Room already exists. Try a new code.'};
      if(msg.create)this.host=token;
      return {id:'watch',host:!!this.host&&(msg.resume===this.host||msg.create===true)};
    }
    if(msg.role!=='pilot')return {error:'Choose a pilot or spectator.'};
    const back=this.pilots.find(p=>p.token===msg.resume&&(p.online||p.until>now));
    if(back){
      back.online=true;back.until=0;back.seq=-1;back.control=neutral;
      this.log(now,back.name+' reconnected');
      return {id:back.id};
    }
    if(msg.resume)return {error:'Your seat expired. Join again for the next race.'};
    // A pilot-created room may have no host left to press Rematch.
    // Preserve the results until the next valid join, including the
    // reconnect window for anyone still entitled to their previous seat.
    const reopen=this.phase==='results'&&!this.pilots.some(p=>p.online||p.until>now);
    if(!reopen&&this.phase!=='lobby')return {error:'This heat is locked. Watch C3 or join the next heat.'};
    if(!reopen&&this.pilots.length>=CAPACITY)return {error:'All five seats are taken. Watch the race on C3.'};
    const name=callsign(msg.name);
    if(!name||!/[\p{L}\p{N}]/u.test(name))return {error:'Enter a pilot name with a letter or number.'};
    if(reopen)this.openGrid(now);
    if(this.pilots.some(p=>p.name.toLowerCase()===name.toLowerCase()))return {error:'Name in use. Pick another callsign.'};
    const seat=raceLanes.findIndex((_,i)=>!this.pilots.some(p=>p.seat===i));
    const p={id:crypto.randomUUID().slice(0,12),token,seat,name,online:true,until:0,gentle:msg.gentle===true};
    grid(this,p);
    this.pilots.push(p);
    this.log(now,name+' joined');
    return {id:p.id};
  }
  disconnect(id,now,leave=false){
    const p=this.pilots.find(p=>p.id===id);
    if(!p||!p.online)return;
    this.advance(now);
    p.online=false;p.control=neutral;p.ready=false;p.flight.align=false;
    p.until=leave?now:now+GRACE;
    this.log(now,p.name+(leave?' left':' lost connection'));
    if(this.phase==='countdown')this.cancelLaunch(now);
    if(leave)this.advance(now);
  }
  cancelLaunch(now){
    // A pilot may lose tracking with a healthy connection. Preserve all
    // seats but discard preloaded controls and require fresh ready checks.
    this.phase='lobby';
    for(const pilot of this.pilots)grid(this,pilot);
    this.startAt=this.endAt=0;
    this.log(now,'Countdown cancelled · waiting for pilots');
  }
  openGrid(now){
    this.pilots=this.pilots.filter(p=>p.online);
    for(const pilot of this.pilots)grid(this,pilot);
    this.heat++;this.tick=this.startAt=this.endAt=0;this.phase='lobby';this.events=[];
    this.log(now,'Heat '+this.heat+' open');
  }
  command(actor,msg,now){
    this.advance(now);
    const p=this.pilots.find(p=>p.online&&p.id===actor.id);
    const controls=actor.host||p&&p.id===this.captain;
    switch(msg.type){
      case 'ready':
        if(!p||typeof msg.ready!=='boolean')return;
        if(this.phase==='countdown'&&!msg.ready)return this.cancelLaunch(now);
        if(this.phase!=='lobby')return;
        if(p.ready!==msg.ready){p.ready=msg.ready;this.log(now,p.name+(p.ready?' ready':' standing by'))}
        return;
      case 'start':
        if(!controls)return 'Only the host or lead pilot can start the race.';
        if(!this.canStart)return 'Wait for at least two pilots and all ready checks.';
        this.phase='countdown';this.tick=0;this.startAt=now+3000;this.endAt=this.startAt+LIMIT;
        this.log(now,'Heat '+this.heat+' · Starting in 3');
        return;
      case 'rematch':
        if(!controls||this.phase!=='results')return 'Wait for the host to open the next heat.';
        this.openGrid(now);
        return;
      case 'input':{
        if(!p||!this.active||p.finish!=null||p.dnf||msg.heat!==this.heat||
           !Number.isSafeInteger(msg.seq)||msg.seq<=p.seq)return;
        const next=input(msg);
        if(!next)return;
        p.seq=msg.seq;p.lastInput=now;p.control=next;
        if(msg.align===true)p.flight.face();
        return;
      }
    }
  }
  advance(now){
    for(const p of [...this.pilots]){
      if(!p.online&&p.until&&p.until<=now){
        p.until=0;
        if(this.phase==='lobby'){
          this.pilots.splice(this.pilots.indexOf(p),1);
          this.revision++;
        }else if(p.finish==null&&!p.dnf){
          p.dnf=true;p.retiredAt=Math.min(now,this.endAt)-this.startAt;
          this.log(now,p.name+' retired');
        }else this.revision++;
      }
    }
    if(!this.active)return;
    const remaining=this.pilots.filter(p=>!p.dnf);
    if(now<this.startAt)return;
    if(this.phase==='countdown'){
      this.phase='racing';
      this.log(this.startAt,'Heat '+this.heat+' started');
    }
    const target=Math.floor((Math.min(now,this.endAt)-this.startAt)*HZ/1000);
    // Do not replay stale throttle after suspension or a runtime restart.
    if(target-this.tick>HZ){
      this.tick=target-1;
      for(const p of remaining)if(p.finish==null){
        p.flight.elapsed=this.tick/HZ;p.control=neutral;p.flight.align=false;
      }
    }
    for(;this.tick<target;this.tick++){
      const stamp=this.startAt+this.tick*1000/HZ;
      for(const p of remaining){
        if(p.finish!=null)continue;
        const f=p.flight,before=f.stage;
        f.step(1/HZ,p.online&&stamp-p.lastInput<400?p.control:neutral);
        if(f.stage!==before){
          const ms=Math.round(f.elapsed*1000);
          p.splits.push(ms);
          if(f.complete){
            p.finish=ms;
            this.endAt=Math.min(this.endAt,this.startAt+ms+AFTER_FIRST);
            this.log(this.startAt+ms,p.name+' finished in '+(ms/1000).toFixed(2)+' s');
          }else this.log(this.startAt+ms,p.name+' · Gate '+f.stage+' / '+this.gates.length);
        }
      }
    }
    if(now>=this.endAt||remaining.every(p=>p.finish!=null)){
      for(const p of remaining)if(p.finish==null)p.dnf=true;
      this.phase='results';this.endAt=Math.min(now,this.endAt);
      const first=this.pilots.filter(p=>p.finish!=null).sort((a,b)=>a.finish-b.finish);
      if(first.length===this.pilots.length)this.endAt=this.startAt+first.at(-1).finish;
      const winners=first.filter(p=>p.finish===first[0].finish);
      this.log(now,winners.length===1?winners[0].name+' won':winners.length?'Photo finish · tie':'Heat closed');
    }
  }
  snapshot(now){
    const players=this.pilots.map(p=>{
      const f=p.flight;
      return {id:p.id,seat:p.seat,name:p.name,online:p.online,ready:p.ready,until:p.until,
        x:q(f.p.x),y:q(f.p.y),z:q(f.p.z),yaw:q(f.yaw),pitch:q(f.pitch),roll:q(f.roll),
        vx:q(f.v.x),vy:q(f.v.y),vz:q(f.v.z),speed:q(f.speed),turn:q(f.turn),align:!!f.align,
        progress:Math.round(f.race.playerProgress*10000)/10000,gate:f.stage,missed:f.race.missed,
        blocked:f.elapsed<f.blockedUntil,finish:p.finish,dnf:p.dnf,retiredAt:p.retiredAt,splits:p.splits};
    }).sort((a,b)=>Number(a.dnf)-Number(b.dnf)||
      (a.finish??Infinity)-(b.finish??Infinity)||b.gate-a.gate||b.progress-a.progress||a.seat-b.seat);
    players.forEach((p,i)=>{
      p.rank=p.dnf?null:i&&p.finish!=null&&players[i-1].finish===p.finish?players[i-1].rank:i+1;
    });
    return {type:'state',now,heat:this.heat,phase:this.phase,startAt:this.startAt,endAt:this.endAt,
      captain:this.captain,canStart:this.canStart,players,events:this.events,revision:this.revision};
  }
}
