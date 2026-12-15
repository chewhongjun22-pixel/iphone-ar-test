import {callsign,GRACE,CAPACITY} from './room.mjs';
import {STEP,state,step,cpu,dispatch} from '../web/baylight/game.js';
import {defaultMap,isMap} from '../web/baylight/maps.js';

const team=n=>n===0||n===1;
// Map space is a unit disk expressed in thousandths of a radius. Never accept
// player-supplied identities, raw screen coordinates, markup or labels.
function point(x,z){
  return Number.isInteger(x)&&Number.isInteger(z)&&x*x+z*z<=1000**2;
}
function validLine(line){
  if(!Array.isArray(line)||line.length>48||line.length%2)return false;
  for(let i=0;i<line.length;i+=2)if(!point(line[i],line[i+1]))return false;
  return true;
}
function validView(v){
  if(v===null)return true;
  if(!Array.isArray(v)||!point(v[0],v[1])||!Number.isInteger(v[2])||Math.abs(v[2])>180||
     !Number.isInteger(v[3])||Math.abs(v[3])>75)return false;
  if(v.length===4)return true;
  if(!Number.isSafeInteger(v[4])||v[4]<=0)return false;
  return v.length===5||v.length===7&&Number.isInteger(v[5])&&Math.abs(v[5])<=150&&
    Number.isInteger(v[6])&&v[6]>=-6&&v[6]<=34;
}
const fresh=()=>({ready:false,seq:-1,focus:-1,lastFocus:0,view:null,lastView:0,mark:null});
const reset=map=>({phase:'lobby',hostMark:null,startAt:0,endAt:0,demo:false,orders:[],game:state(map),auto:[false,false],seed:1});

// One code, one match. The room owns time, teams, shared energy and every
// accepted move. The two spectator roles never occupy a playable seat.
export class BaylightRoom {
  constructor(saved){
    Object.assign(this,{mode:'baylight',map:defaultMap,host:null,pilots:[],revision:0,heat:1,round:saved?.heat??1,...reset(saved?.map)},saved);
    // Retain seat tokens in an older three-lane Marina room. Orders for
    // that board must never be applied to a one-stage match.
    if(this.map==='marina'&&this.game.lanes.length!==1){this.heat++;this.reset()}
  }
  save(){return structuredClone({...this})}
  get active(){return this.phase==='countdown'||this.phase==='playing'}
  get captain(){return this.pilots.find(p=>p.online)?.id??null}
  get canStart(){
    return this.phase==='lobby'&&this.pilots.length>0&&this.pilots.every(p=>p.online&&p.ready)&&
      (this.pilots.length===1||this.pilots.some(p=>p.team!==this.pilots[0].team));
  }
  reset(next=false,swap=false){
    if(next){
      this.heat++;this.round++;
      this.pilots=this.pilots.filter(p=>p.online);
    }
    Object.assign(this,reset(this.map));
    for(const p of this.pilots){
      Object.assign(p,fresh());
      if(swap)p.team=1-p.team;
    }
    this.revision++;
  }
  join(m,now,token){
    this.advance(now);
    if(m.create!==undefined&&typeof m.create!=='boolean')return {error:'Invalid room request.'};
    if(m.create&&m.map!==undefined&&!isMap(m.map))return {error:'Unknown map.'};
    if(m.role==='watch'){
      if(m.create&&this.host)return {error:'Room code already in use.'};
      if(m.create){this.host=token;this.map=m.map??defaultMap;this.game=state(this.map)}
      return {id:'watch',host:!!this.host&&(this.host===m.resume||m.create===true)};
    }
    if(m.role!=='pilot')return {error:'Choose a team or spectate.'};
    const back=this.pilots.find(p=>p.token===m.resume&&(p.online||p.until>now));
    if(back){
      back.online=true;back.seq=-1;back.until=0;back.view=null;back.lastView=0;
      if(this.active)this.auto[back.team]=false;
      this.revision++;
      return {id:back.id};
    }
    if(m.resume)return {error:'Seat expired. Rejoin for the next round.'};
    const name=callsign(m.name);
    if(!/[\p{L}\p{N}]/u.test(name))return {error:'Add a letter or number to your name.'};
    if(!team(m.team))return {error:'Choose a team.'};
    const reopen=this.phase==='results'&&!this.pilots.some(p=>p.online||p.until>now);
    if(!this.demo&&!reopen&&this.phase!=='lobby')return {error:'Round in play. Watch on C3 or join the next round.'};
    if(reopen||this.demo)this.reset(reopen&&!this.demo);
    if(this.pilots.length>=CAPACITY)return {error:'All five seats are taken. Watch on C3.'};
    if(this.pilots.some(p=>p.name.toLowerCase()===name.toLowerCase()))return {error:'Name in use. Choose another.'};
    if(m.create&&!this.host&&!this.pilots.length){this.map=m.map??defaultMap;this.game=state(this.map)}
    const p={id:crypto.randomUUID().slice(0,12),token,name,team:m.team,online:true,until:0,...fresh()};
    this.pilots.push(p);this.revision++;
    return {id:p.id};
  }
  disconnect(id,now,leave=false){
    this.advance(now);
    const p=this.pilots.find(p=>p.id===id&&p.online);
    if(!p)return;
    p.online=false;p.ready=false;p.focus=-1;p.view=null;p.mark=null;p.until=leave?0:now+GRACE;
    if(this.phase==='countdown')this.reset();
    if(this.phase==='lobby'&&leave)this.pilots.splice(this.pilots.indexOf(p),1);
    if(this.phase==='playing'&&!this.pilots.some(u=>u.team===p.team&&u.online)){
      this.auto[p.team]=true;
    }
    this.revision++;
  }
  begin(now,demo=false){
    this.phase='countdown';this.startAt=now+3000;this.demo=demo;
    this.auto=[0,1].map(t=>!this.pilots.some(p=>p.team===t&&p.online));
    this.seed=now%65536;
    this.revision++;
  }
  command(actor,m,now){
    this.advance(now);
    const p=this.pilots.find(u=>u.id===actor.id&&u.online);
    const host=actor.host||p&&p.id===this.captain;
    // Old clients may omit the round on lobby controls. A tagged command
    // from a previous map must never ready a seat or start the new match.
    if(m.heat!==undefined&&m.heat!==this.heat&&m.type!=='map')return;
    switch(m.type){
      case 'map':
        if(!(actor.host||!this.host&&p?.id===this.captain))return 'Only the room host can change maps.';
        if(this.phase!=='lobby'||m.heat!==this.heat)return 'Change maps between rounds.';
        if(!isMap(m.map))return 'Unknown map.';
        if(this.map===m.map)return;
        this.map=m.map;
        // Invalidate in-flight annotations and old camera packets. An
        // interrupted player's seat remains reserved through this change.
        this.heat++;
        this.reset();
        return;
      case 'team':
        if(!p||this.phase!=='lobby'||!team(m.team)||m.team===p.team)return;
        p.team=m.team;p.ready=false;this.revision++;return;
      case 'ready':
        if(!p||typeof m.ready!=='boolean')return;
        if(this.phase==='countdown'&&!m.ready)return this.reset();
        if(this.phase!=='lobby'||p.ready===m.ready)return;
        p.ready=m.ready;this.revision++;return;
      case 'demo':
        if(!actor.host||this.phase!=='lobby'||this.pilots.length)return 'Demo requires an empty host room.';
        this.begin(now,true);return;
      case 'end-demo':
        if(actor.host&&this.demo)this.reset();
        return;
      case 'start':
        if(!host)return 'Only the host or first player can start.';
        if(!this.canStart)return 'Wait for ready checks and a player on each side.';
        this.begin(now);return;
      case 'rematch':
        if(!host||this.phase!=='results')return 'Wait for the host to open a rematch.';
        this.reset(!this.demo,m.swap===true);return;
      case 'mark':{
        if((!p&&!actor.host)||m.heat!==this.heat||this.phase==='results'||!validLine(m.line))return;
        const old=p?p.mark:this.hostMark;
        if(!old&&!m.line.length||old&&m.line.length&&now-old.at<260)return;
        const mark=m.line.length?{line:m.line,at:now}:null;
        if(p)p.mark=mark;else this.hostMark=mark;
        this.revision++;return;
      }
      case 'view':
        if(!p||m.heat!==this.heat||this.phase==='results'||!validView(m.view))return;
        // A ride carries a game piece ID. The observer derives its pose
        // from the synchronized match, never from client-provided altitude.
        if(m.view?.length>=5&&!this.game.drones.some(d=>d.id===m.view[4]&&d.start<=this.game.tick))return;
        if(m.view===null&&!p.view||m.view&&now-(p.lastView||0)<140)return;
        p.view=m.view;p.lastView=now;
        // Live viewpoints are disposable. The worker can fan them out in a
        // quiet lobby without persisting each step to Durable Object storage.
        this.viewChanged=true;return;
      case 'focus':
        if(!p||this.phase!=='playing'||m.heat!==this.heat||!Number.isInteger(m.lane)||m.lane<0||
          m.lane>=this.game.lanes.length||m.lane===p.focus||now-p.lastFocus<180)return;
        p.focus=m.lane;p.lastFocus=now;return;
      case 'play':{
        if(!p||this.phase!=='playing'||m.heat!==this.heat||!Number.isSafeInteger(m.seq)||m.seq<=p.seq)return;
        p.seq=m.seq;
        const error=dispatch(this.game,this.orders,p.id,p.team,m.card,m.lane,m.pad);
        if(error)return error;
        p.focus=m.lane;this.revision++;return;
      }
    }
  }
  advance(now){
    for(const p of [...this.pilots]){
      if(!p.online&&p.until&&now>=p.until){
        p.until=0;
        if(this.phase==='lobby')this.pilots.splice(this.pilots.indexOf(p),1);
        this.revision++;
      }
    }
    if(!this.active||now<this.startAt)return;
    if(this.phase==='countdown'){this.phase='playing';this.revision++}
    const g=this.game,goal=Math.floor((now-this.startAt)/STEP);
    // Resolve units already moving after the final launch, even if frozen.
    while(g.tick<goal&&g.winner===null){
      step(g);
      for(const t of [0,1])if(this.auto[t])cpu(g,this.orders,t,this.seed);
    }
    if(g.winner!==null){
      this.phase='results';this.endAt=this.startAt+g.tick*STEP;this.revision++;
    }
  }
  snapshot(now){
    const players=this.pilots.map(({id,name,online,until,ready,team,focus,view})=>({
      id,name,online,until,ready,team,focus,...(view?{view}:{})
    }));
    const marks=[];
    if(this.hostMark)marks.push({id:'watch',line:this.hostMark.line});
    for(const p of this.pilots)if(p.online&&p.mark)marks.push({id:p.id,line:p.mark.line});
    return {type:'state',mode:this.mode,map:this.map,hosted:!!this.host,phase:this.phase,heat:this.heat,round:this.round,revision:this.revision,
      startAt:this.startAt,endAt:this.endAt,now,captain:this.captain,canStart:this.canStart,
      players,marks,auto:this.auto,demo:this.demo,game:this.game,
      orders:this.phase==='results'?this.orders:undefined};
  }
}
