// Shared rules for private rehearsal and live rooms. All times are elapsed
// exercise milliseconds. A paused clock never consumes a response deadline.
import {address,network,paint,readCity,seed,valid,venue,xOf,zOf,tiles,label,tasks,cleanPlan,customise,streetEdit,titleOf,levels} from './city.js';
import {advanceMatch,command,courseIssue,finish,match,roster} from './flags.js';
import {newCrossing,advanceRun,finishRun,runAction,crossingIssue,editDefence} from './crossing.js';

export const crews={
  q:{name:'Engineers',job:'Clear debris',base:'HQ',colour:'#ffb550',icon:'wrench'},
  m:{name:'Medics',job:'Medical aid',base:'Hospital',colour:'#ff7a76',icon:'medic'},
  d:{name:'Logistics',job:'Deliver supplies',base:'Depot',colour:'#70c5ff',icon:'box'}
};
export const modes={
  plan:{name:'Town exercise',detail:'Run the stations and timings on your exercise plan.',window:30000,count:0},
  joint:{name:'Joint relief',detail:'Coordinate crews through three waves of calls.',window:36000,count:3},
  surge:{name:'Rapid response',detail:'Shorter deadlines and more calls at once.',window:23000,count:5},
  custom:{name:'Director-led',detail:'You place every call and set the pace.',window:45000,count:0}
};
export const durations=[90,180,300];
export const required='Build homes, a tower or a port. Connect it by road to an HQ, hospital or depot.';
export const score=g=>g.calls.reduce((v,c)=>v+(c.points||0),0);
export const pending=c=>c.status==='open'||c.status==='sent'||c.status==='arrived';
export const job=c=>c.task?tasks[c.task].name:crews[c.crew].job;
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
// Compressed game time for the section to reach its assigned floor.
// The vehicle stays outside while the team goes up and checks in.
export const accessTime=s=>Math.max(0,(s.level||1)-1)*1300;
// The plan stays editable if a street or building is removed. Validate at
// start against the *actual* map, including competing requests for a crew.
// Reserve only the fastest feasible round trip. A delay during play still
// matters, since a vehicle waits for the player's report before returning.
export function programme(city,net=network(city.cells)) {
  const rows=[],free=new Map();
  let at=0,duration=0;
  for(const [index,s] of (city.plan||[]).entries()){
    const {i,task}=s,{crew}=tasks[task],n=index+1;
    at+=s.gap*1000;
    const due=at+s.window*1000;
    duration=Math.max(duration,due);
    const paths=(net.routes.get(i)||[]).filter(p=>p.crew===crew);
    const choices=paths.map(p=>{
      const depart=Math.max(at,free.get(p.from)||0),time=driveTime(p.route);
      return {...p,depart,time,arrive:depart+time+accessTime(s)};
    }).sort((a,b)=>a.arrive-b.arrive);
    const best=choices[0];
    const problem=!venue(city.cells[i])?'Replace the missing site or move this serial.':
      s.level>levels(city,i)?'Level '+s.level+' is unavailable. Change the floor or restore the block.':
      rows.some(r=>r.i===i&&r.due>at)?'This site is already booked. Move it or start later.':
      !best?'Connect by road to '+titleOf(city,crew)+'.':
      best.arrive>=due?'Allow more time or move the crew base closer.':'';
    if(!problem)free.set(best.from,best.arrive+Math.max(1400,Math.ceil(best.time*.62)));
    rows.push({...s,n,crew,at,due,problem,best});
  }
  const bad=rows.find(s=>s.problem);
  const issue=!rows.length?'Add a serial to your exercise plan.':
    bad?'Serial '+bad.n+' · '+address(bad.i)+' — '+bad.problem:'';
  return {rows,issue,duration};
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
    roadError:!route?'Crew busy':(call.task?roadTime+accessTime(call)>=remaining:roadTime>remaining)?'Too late by road':'',
    airError:!g.air?'No flights left':airBusy?'Returning':airTime>remaining?'Too late to fly':''
  };
}
function check(condition,message) {if(!condition)throw Error(message)}
function addCall(g,net,i,crew,t,manual=false,serial=null) {
  check(valid(i) && typeof crew==='string' && Object.hasOwn(crews,crew) && net.routes.get(i)?.some(r=>r.crew===crew),'Choose a connected exercise site.');
  check(!g.calls.some(c=>c.i===i && pending(c)),'This site already has a call.');
  if(manual&&g.program)check(!g.program.slice(g.next).some(s=>s.i===i),'Reserved for a later serial.');
  if(!serial) {
    check(g.calls.filter(pending).length<8,'Resolve a call before adding more.');
    check(g.calls.length+(g.program?g.program.length-g.next:0)<40,'This exercise has reached 40 calls.');
    check(g.duration-t>=6000,'There is too little time left for another call.');
  }
  const c={id:g.calls.length+1,crew,i,start:t,due:Math.min(g.duration,t+modes[g.mode].window),status:'open',manual};
  if(serial)Object.assign(c,{task:serial.task,serial:serial.n,due:serial.due,level:serial.level});
  g.calls.push(c);
}
function waves(mode,duration) {
  const count=modes[mode].count;
  const step=duration/3,out=[];
  for(let i=0;i<3;i++) for (let j=0;j<count;j++)
    out.push(Math.round(step*i+Math.min(6200,(step-19000)/Math.max(count-1,1))*j));
  return out;
}
function start(city,net,action,now) {
  if(action.mode==='plan') {
    const {rows,issue,duration}=programme(city,net);
    check(!issue,issue);
    return {phase:'live',mode:'plan',duration,ms:0,since:now,air:0,streak:0,
      schedule:rows.map(r=>r.at),next:0,calls:[],
      program:rows.map(({n,at,due,crew,task,i,level})=>({n,at,due,crew,task,i,level}))};
  }
  check(net.routes.size>0,required);
  check(typeof action.mode==='string' && Object.hasOwn(modes,action.mode) && durations.includes(action.duration),'Choose an exercise and duration.');
  const duration=action.duration*1000;
  return {phase:'live',mode:action.mode,duration,ms:0,since:now,air:2,streak:0,
    schedule:waves(action.mode,duration),next:0,calls:[]};
}
function end(g,t,reason) {
  g.phase='ended';g.ms=t;g.reason=reason;
  for(const c of g.calls)if(pending(c))miss(c,t);
}
function releaseCrew(call,t) {
  const tr=call.trip;
  tr.leave=t;tr.back=t+Math.max(1400,Math.ceil((tr.arrive-tr.depart)*.62));
}
function miss(c,t) {
  if(c.task){
    c.reason=c.status==='arrived'?'No report':c.trip?'Still travelling':'Not sent';
    if(c.trip)releaseCrew(c,t);
  }
  c.status='missed';
}
function complete(g,call,at) {
  call.status='done';
  g.streak++;
  const bonus=Math.min(50,Math.floor((call.due-at)/500));
  call.points=100+Math.max(0,bonus)+Math.min(40,(g.streak-1)*5)-(call.trip.air?25:0);
}
function finishIfDone(g,t) {
  if(g.phase==='live'&&g.mode!=='custom'&&g.next===g.schedule.length&&!g.calls.some(pending))
    end(g,t,g.program?'Programme complete':'Waves complete');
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
      const due=c.status==='sent'?c.trip.arrive+accessTime(c):c.due;
      if(due<=at){call=c;at=due}
    }
    if(at>t)break;
    changed=true;
    if(call) {
      if(call.status==='sent'){
        if(call.task)call.status='arrived';
        else complete(g,call,at);
      }else {miss(call,at);g.streak=0}
    }else if(at===g.duration)end(g,t,'Time up');
    else if(g.program) {
      const serial=g.program[g.next++];
      addCall(g,net,serial.i,serial.crew,at,false,serial);
    }
    else {
      const keys=[...net.available];
      const crew=keys[g.next%keys.length],r=seed(276098+g.next*397);
      const choices=net.targets.filter(i=>net.routes.get(i)?.some(a=>a.crew===crew)
        && !g.calls.some(c=>c.i===i && pending(c)));
      g.next++;
      if(choices.length && g.calls.filter(pending).length<8 && g.calls.length<40)
        addCall(g,net,choices[Math.floor(r()*choices.length)],crew,at);
    }
    finishIfDone(g,at);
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
    const g=this.game,t=elapsed(g,now);
    const changed=g.mode==='crossing'?advanceRun(g,this.city,t):
      g.mode==='flags'?advanceMatch(g,this.city,t):advance(g,this.net,t);
    if(changed){this.rev++;return true}
    return false;
  }
  rejoin(ids,slot,id){
    const g=this.game;
    if(g?.mode!=='flags'||g.phase==='ended')return;
    const seats=g.seats.slice();
    if(id&&Number.isInteger(slot)&&slot>=0&&slot<6&&!seats[slot])seats[slot]=id;
    if(roster(g,ids,seats))this.rev++;
  }
  act(a,actor,now,ids=[actor.id]) {
    check(a && typeof a.type==='string','Choose an action.');
    check(actor.host || ['dispatch','report','move','rally','runTo','tile','pass'].includes(a.type) ||
      (actor.planner&&['paint','customise','street','plan','course','crossingCourse','defence'].includes(a.type)),'Only the director can do that.');
    if(this.game?.mode==='flags'||this.game?.mode==='crossing')this.tick(now);
    const g=this.game,t=g?elapsed(g,now):0;
    if(g?.mode==='flags')check(!['dispatch','report','inject'].includes(a.type),'This is an Attack & Defend round.');
    if(g?.mode==='crossing')check(!['dispatch','report','inject'].includes(a.type),'This is a Crossing round.');
    if(['runTo','tile','pass','runSeats'].includes(a.type)){
      if(!runAction(g,this.city,a,actor,t,ids))return false;
    }else if(a.type==='move'||a.type==='rally'){
      if(!command(g,this.city,a,actor,t))return false;
    }else if(a.type==='roles'){
      check(g?.mode==='flags'&&g.phase==='paused'&&a.round===g.round&&Array.isArray(a.seats),'Pause the round before assigning roles.');
      if(!roster(g,ids,a.seats,a.watch===true))return false;
    }else if(a.type==='report'){
      check(g?.phase==='live','The director must start or resume first.');
      const call=g.calls.find(c=>c.id===a.id);
      check(call?.status==='arrived'&&t<call.due,'Wait for a crew to arrive at an active station.');
      check(actor.host||!actor.crew||actor.crew===call.crew,'This report needs a different crew.');
      call.report={at:t,user:actor.id,name:label(actor.name,16)||'Director'};
      releaseCrew(call,t);complete(g,call,t);finishIfDone(g,t);
    }else if(a.type==='dispatch'){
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
      if(call.task)releaseCrew(call,call.due);
    } else if(a.type==='start'){
      check(!g || g.phase==='ended','An exercise is already running.');
      if(a.mode==='crossing'){
        check(a.rev===this.rev,'The town changed. Review the course first.');
        this.game=newCrossing(this.city,a,now,ids,this.rev+1);
      }else if(a.mode==='flags'){
        check(a.rev===this.rev,'The layout changed. Check the flags before starting.');
        this.game=match(this.city,a,now,ids,this.rev+1);
      }else{
        this.game=start(this.city,this.net,a,now);
        advance(this.game,this.net,0);
      }
    } else if(a.type==='edit'){
      check(g?.phase==='ended','Finish the exercise first.');
      this.game=null;
    } else if(a.type==='pause'){
      check(g?.phase==='live','Exercise is not running.');
      g.phase='paused';g.ms=t;
    } else if(a.type==='resume'){
      check(g?.phase==='paused','Exercise is not paused.');
      if(g.mode==='crossing')check(g.seats.every(id=>!id||ids.includes(id)),'Wait for the player to rejoin or change the roles.');
      g.phase='live';g.since=now;
    } else if(a.type==='end'){
      check(g && g.phase!=='ended','Exercise is already over.');
      if(g.mode==='crossing')finishRun(g,t);
      else if(g.mode==='flags')finish(g,t,'Stopped by director');
      else end(g,t,'Ended by director');
    } else if(a.type==='inject'){
      check(g && g.phase!=='ended','Start an exercise first.');
      addCall(g,this.net,a.i,a.crew,t,true);
    } else {
      check(!g,'Finish the exercise before building.');
      let next;
      switch(a.type){
        case 'paint': next=paint(this.city,a.kind,a.indices); break;
        case 'defence':{
          check(a.rev===this.rev,'The layout changed. Check the streets and try again.');
          next=editDefence(this.city,a.kind,a.i);break;
        }
        case 'crossingCourse':{
          check(this.city.theme==='town'&&a.rev===this.rev,'The town changed. Check the course first.');
          next={...this.city};
          if(a.course===null)delete next.crossing;
          else{
            const issue=crossingIssue(this.city,a.course);check(!issue,issue);
            next.crossing=a.course.slice();
          }
          break;
        }
        case 'course':{
          check(this.city.theme==='town'&&a.rev===this.rev,'The town changed. Review the flag layout first.');
          if(a.course===null){next={...this.city};delete next.course}
          else{
            const issue=courseIssue(this.city,a.course);check(!issue,issue);
            next={...this.city,course:a.course.slice()};
          }
          break;
        }
        case 'customise':case 'street':case 'plan':{
          check(this.city.theme==='town','Open a training town first.');
          check(a.rev===this.rev,'The shared plan changed. Check the new layout and try again.');
          if(a.type==='street')next=streetEdit(this.city,a.i,a.closed,a.span);
          else next=a.type==='plan'?{...this.city,plan:cleanPlan(a.plan)}:customise(this.city,a.i,a.turn,a.floors);
          break;
        }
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
      if(JSON.stringify(next)===JSON.stringify(this.city))return false;
      if(!['undo','redo'].includes(a.type)) {
        this.undo.push(this.city);
        if(this.undo.length>48)this.undo.shift();
        this.redo.length=0;
      }
      // Moving a prepared piece leaves the underlying road graph intact.
      if(next.cells!==this.city.cells)this.net=network(next.cells);
      this.city=next;
    }
    this.rev++;
    return true;
  }
}
export const siteLabel=c=>address(c.i)+(c.level>1?' L'+c.level:'');
export const describe = c=>job(c)+' · '+siteLabel(c);
export const targetOk=(cells,net,i,crew)=>valid(i)&&venue(cells[i])&&!!net.routes.get(i)?.some(v=>v.crew===crew);
