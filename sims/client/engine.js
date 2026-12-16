// Shared rules for private rehearsal and live rooms. All times are elapsed
// exercise milliseconds. A paused clock never consumes a response deadline.
import {address,network,paint,readCity,seed,valid,venue,xOf,zOf,tiles,label} from './city.js';

export const crews={
  q:{name:'Engineers',job:'Clear debris',base:'HQ',colour:'#ffb550',icon:'wrench'},
  m:{name:'Medics',job:'Medical aid',base:'Hospital',colour:'#ff7a76',icon:'medic'},
  d:{name:'Logistics',job:'Deliver supplies',base:'Depot',colour:'#70c5ff',icon:'box'}
};
export const modes={
  joint:{name:'Joint relief',detail:'Coordinate crews through three waves of calls.',window:36000,count:3},
  surge:{name:'Rapid response',detail:'Shorter deadlines and more calls at once.',window:23000,count:5},
  custom:{name:'Director-led',detail:'You place every call and set the pace.',window:45000,count:0}
};
export const durations=[90,180,300];
export const required='Build homes, a tower or a port. Connect it by road to an HQ, hospital or depot.';
export const score=g=>g.calls.reduce((v,c)=>v+(c.points||0),0);
export const pending=c=>c.status==='open'||c.status==='sent';
export const served=g=>g.calls.filter(c=>c.status==='done').length;
export const clock=ms=>{const n=Math.ceil(Math.max(0,ms)/1000);return Math.floor(n/60)+':'+String(n%60).padStart(2,'0')};
export function elapsed(g,now) {
  return Math.min(g.duration,g.ms+(g.phase==='live'?Math.max(0,now-g.since):0));
}
export function flightTime(origin,dest) {
  return Math.round(2300+230*Math.hypot(xOf(origin)-xOf(dest),zOf(origin)-zOf(dest)));
}
export function driveTime(route) {
  return Math.round(2200+(route.length-1)*640);
}
export function options(g,net,call,t) {
  const occupied=new Set(g.calls.filter(c=>c.trip && !c.trip.air && c.trip.back>t).map(c=>c.trip.from));
  const ways=(net.routes.get(call.i)||[]).filter(o=>o.crew===call.crew);
  const route=ways.find(o=>!occupied.has(o.from));
  const roadTime=route?driveTime(route.route):Infinity;
  const airFrom=ways[0]?.from;
  const airTime=airFrom!=null?flightTime(airFrom,call.i):Infinity;
  const remaining=call.due-t;
  const airBusy=g.calls.some(c=>c.trip?.air && c.trip.back>t);
  return {
    route,roadTime,airFrom,airTime,
    roadError:!route?'Crew busy':roadTime>remaining?'Too late by road':'',
    airError:!g.air?'No flights left':airBusy?'Returning':airTime>remaining?'Too late to fly':''
  };
}
function check(condition,message) {if(!condition)throw Error(message)}
function addCall(g,net,i,crew,t,manual=false) {
  check(valid(i) && typeof crew==='string' && Object.hasOwn(crews,crew) && net.routes.get(i)?.some(r=>r.crew===crew),'Choose a connected home, tower or port.');
  check(!g.calls.some(c=>c.i===i && pending(c)),'This site already has a call.');
  check(g.calls.filter(pending).length<8,'Resolve a call before adding more.');
  check(g.calls.length<40,'This exercise has reached 40 calls.');
  check(g.duration-t>=6000,'There is too little time left for another call.');
  g.calls.push({id:g.calls.length+1,crew,i,start:t,due:Math.min(g.duration,t+modes[g.mode].window),status:'open',manual});
}
function waves(mode,duration) {
  const count=modes[mode].count;
  const step=duration/3,out=[];
  for(let i=0;i<3;i++) for (let j=0;j<count;j++)
    out.push(Math.round(step*i+Math.min(6200,(step-19000)/Math.max(count-1,1))*j));
  return out;
}
function start(net,action,now) {
  check(net.routes.size>0,required);
  check(typeof action.mode==='string' && Object.hasOwn(modes,action.mode) && durations.includes(action.duration),'Choose an exercise and duration.');
  const duration=action.duration*1000;
  return {phase:'live',mode:action.mode,duration,ms:0,since:now,air:2,streak:0,
    schedule:waves(action.mode,duration),next:0,calls:[]};
}
function end(g,t,reason) {
  g.phase='ended';g.ms=t;g.reason=reason;
  for(const c of g.calls)if(pending(c))c.status='missed';
}
// Resolve in chronological order so a sleeping tab and a continuously
// running host produce the same results when they reach the same instant.
function advance(g,net,t) {
  let changed=false;
  while (g.phase==='live') {
    const next=g.schedule[g.next]??Infinity;
    const limit=Math.min(next,g.duration);
    let at=limit,call;
    for(const c of g.calls) if(pending(c)) {
      const due=c.trip?.arrive??c.due;
      if(due<=at){call=c;at=due}
    }
    if(at>t)break;
    changed=true;
    if(call) {
      if(call.trip) {
        call.status='done';
        g.streak++;
        const bonus=Math.min(50,Math.floor((call.due-at)/500));
        call.points=100+Math.max(0,bonus)+Math.min(40,(g.streak-1)*5)-(call.trip.air?25:0);
      } else {call.status='missed';g.streak=0}
    }else if(at===g.duration)end(g,t,'Time up');
    else {
      const keys=[...net.available];
      const crew=keys[g.next%keys.length],r=seed(276098+g.next*397);
      const choices=net.targets.filter(i=>net.routes.get(i)?.some(a=>a.crew===crew)
        && !g.calls.some(c=>c.i===i && pending(c)));
      g.next++;
      if(choices.length && g.calls.filter(pending).length<8 && g.calls.length<40)
        addCall(g,net,choices[Math.floor(r()*choices.length)],crew,at);
    }
    if (g.phase==='live' && g.mode!=='custom' && g.next===g.schedule.length && !g.calls.some(pending))
      end(g,at,'Waves complete');
  }
  return changed;
}
export function readiness(city,net=network(city.cells)) {
  if(!net.routes.size)return required;
  const missing=Object.keys(crews).filter(k=>!net.available.has(k)).map(k=>tiles[k]);
  if(missing.length)return 'Connect a '+missing.join(' or ')+' to unlock more crews.';
  const left=net.targets.length-net.routes.size;
  return left?left+' sites need road access. Calls use connected sites only.':'All three crews have road access.';
}

export class Board {
  constructor(city,saved) {
    this.city=readCity(city);
    this.net=network(this.city.cells);
    this.game=saved?.game||null;
    this.rev=saved?.rev||0;
    this.undo=[];this.redo=[];
  }
  snapshot() {
    return {city:this.city,game:this.game,rev:this.rev,canUndo:!!this.undo.length,canRedo:!!this.redo.length};
  }
  tick(now) {
    if(this.game?.phase!=='live')return false;
    if (advance(this.game,this.net,elapsed(this.game,now))) {this.rev++;return true}
    return false;
  }
  act(a,actor,now) {
    check(a && typeof a.type==='string','Choose an action.');
    check(actor.host || a.type==='dispatch','Only the director can do that.');
    const g=this.game,t=g?elapsed(g,now):0;
    if(a.type==='dispatch'){
      check(g?.phase==='live','The director must start or resume first.');
      const call=g.calls.find(c=>c.id===a.id);
      check(call?.status==='open','This call is already taken or closed.');
      check(actor.host || !actor.crew || actor.crew===call.crew,'This call needs a different crew.');
      const air=a.air===true, opt=options(g,this.net,call,t);
      const issue=air?opt.airError:opt.roadError;
      check(!issue,issue);
      const from=air?opt.airFrom:opt.route.from;
      const arrive=t+(air?opt.airTime:opt.roadTime);
      if(air)g.air--;
      call.status='sent';
      call.trip={from,air,depart:t,arrive,back:arrive+Math.max(1400,(arrive-t)*.62),
        user:actor.id,name:label(actor.name,16)||'Director',route:air?[from,call.i]:opt.route.route};
    } else if(a.type==='start'){
      check(!g || g.phase==='ended','An exercise is already running.');
      this.game=start(this.net,a,now);
      advance(this.game,this.net,0);
    } else if(a.type==='edit'){
      check(g?.phase==='ended','Finish the exercise first.');
      this.game=null;
    } else if(a.type==='pause'){
      check(g?.phase==='live','Exercise is not running.');
      g.phase='paused';g.ms=t;
    } else if(a.type==='resume'){
      check(g?.phase==='paused','Exercise is not paused.');
      g.phase='live';g.since=now;
    } else if(a.type==='end'){
      check(g && g.phase!=='ended','Exercise is already over.');
      end(g,t,'Ended by director');
    } else if(a.type==='inject'){
      check(g && g.phase!=='ended','Start an exercise first.');
      addCall(g,this.net,a.i,a.crew,t,true);
    } else {
      check(!g,'Finish the exercise before building.');
      let next;
      switch(a.type){
        case 'paint': next=paint(this.city,a.kind,a.indices); break;
        case 'rename':next=readCity({...this.city,name:a.name});break;
        case 'load':next=readCity(a.city);break;
        case 'undo':case 'redo':{
          const undo=a.type==='undo', stack=undo?this.undo:this.redo;
          check(stack.length,'No edits left.');
          (undo?this.redo:this.undo).push(this.city);
          next=stack.pop();break;
        }
        default:throw Error('Unknown action.');
      }
      if(next.cells===this.city.cells && next.name===this.city.name)return false;
      if(!['undo','redo'].includes(a.type)) {
        this.undo.push(this.city);
        if(this.undo.length>48)this.undo.shift();
        this.redo.length=0;
      }
      this.city=next;
      this.net=network(next.cells);
    }
    this.rev++;
    return true;
  }
}
export const describe = c=>crews[c.crew].job+' · '+address(c.i);
export const targetOk=(cells,net,i,crew)=>valid(i)&&venue(cells[i])&&!!net.routes.get(i)?.some(v=>v.crew===crew);
