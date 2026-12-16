// Crossing is an asymmetric city board game. A single character travels
// between plots. Both players share the same clock and visible board tiles.
import {address,valid,xOf,zOf,clamp,seed,adjacent,road,defenceKinds} from './city.js';
import {autoCourse,courseIssue,streetPath} from './flags.js';

export const readyTime=3000,stepTime=900,placeGap=1400,refill=6000,capacity=2;
export const paces={easy:{name:'Relaxed',extra:9},normal:{name:'Standard',extra:0},fast:{name:'Quick',extra:-5}};
export const effects={
  gate:{name:'Gate',icon:'gate',colour:'#6cbcff',life:6500,tip:'Closes a tile for 6.5s.'},
  ice:{name:'Freeze',icon:'ice',colour:'#caa5ff',life:12000,tip:'Pauses the runner for 3.5s.'},
  slow:{name:'Slow',icon:'slow',colour:'#ffc461',life:12000,tip:'Halves speed for three steps.'}
};
export const markers=['Start','A','B','C','Exit'];
export const courseFor=city=>city.crossing||autoCourse(city.cells);
export const builtTime=2;
export const liveGate=g=>g.pads.find(p=>p.kind==='gate'&&!p.built);
export const done=g=>g.marks.length===2;
export const atExit=g=>g.course[4]===g.route[0];
export const target=g=>g.route.at(-1);
export const inMotion=(g,t)=>g.route.length>1&&t>=g.depart&&!g.wait;
export const roleOf=(g,id)=>id?g.seats.indexOf(id):-1;
export const charges=(g,t)=>Math.min(capacity,Math.floor((t-g.spent)/refill));
export const readyIn=(g,t)=>Math.max(0,g.placed+placeGap-t,g.spent+refill-t);
const untilNext=g=>g.route.length>1&&!g.wait?g.depart+g.step:Infinity;
const need=(ok,message)=>{if(!ok)throw Error(message)};
const pad=(g,i)=>g.pads.find(p=>p.i===i);
function note(g,t,kind,text){
  g.events.push({at:t,kind,text});
  if(g.events.length>18)g.events.shift();
}
export function crossingIssue(city,course){
  if(city.theme!=='town')return 'Choose a training town to play Crossing.';
  if(!Array.isArray(course)||course.length!==5||new Set(course).size!==5||!course.every(valid))
    return 'Connect at least seven road tiles for a start, three checkpoints and an exit.';
  const issue=courseIssue(city,course);if(issue)return issue;
  const streets=openStreets(city.cells,course[0]);
  if(streets.length<7)return 'Add two spare street tiles for the defender.';
  for(const p of city.defences||[]){
    if(course.includes(p.i)||!streets.includes(p.i))
      return 'Move '+effects[p.kind].name+' at '+address(p.i)+' onto a connected street away from the markers.';
  }
  return '';
}
export function openStreets(cells,start){
  if(!road(cells[start]))return [];
  const seen=new Set([start]);
  for(const i of seen)for(const j of adjacent(i))if(road(cells[j]))seen.add(j);
  return [...seen];
}
// Each layout owns one reusable piece of each colour. Moving it never
// repaints the road underneath. A round takes its own independent copy.
export function editDefence(city,kind,i){
  need(city.theme==='town'&&valid(i),'Select a training town plot.');
  const list=city.defences||[],old=list.find(p=>p.i===i);
  const next={...city};
  if(kind==='remove'){
    need(old,'Tap a placed defence to remove it.');
    next.defences=list.filter(p=>p.i!==i);
    if(!next.defences.length)delete next.defences;
  }else{
    need(defenceKinds.includes(kind),'Choose a defence tile.');
    need(road(city.cells[i]),'Choose an open road or bridge.');
    const course=courseFor(city);
    need(!course.includes(i),'Keep the start, checkpoints and exit clear.');
    need(!course.length||openStreets(city.cells,course[0]).includes(i),'Connect this road to the course first.');
    need(!old||old.kind===kind,'Move or remove the existing defence first.');
    if(old)return city;
    next.defences=[...list.filter(p=>p.kind!==kind),{kind,i}];
  }
  return next;
}
// Find the fastest possible clean run over a pair of checkpoints.
// Keep the time allowance proportional to the host's town, even after edits.
export function routeBudget(cells,course,pace,prepared=0){
  const distance=(a,b)=>streetPath(cells,a,b).length-1;
  const posts=course.slice(1,4);
  let steps=Infinity;
  for(const i of posts)for(const j of posts){
    if(i!==j)steps=Math.min(steps,distance(course[0],i)+distance(i,j)+distance(j,course[4]));
  }
  const allowance=Math.max(12,steps-6)+paces[pace].extra;
  return {steps,seconds:Math.max(15,Math.ceil(steps*stepTime/1000)+allowance)+prepared*builtTime};
}
export function seatsFor(ids,pref=[]){
  const seats=[null,null];
  for(let n=0;n<2;n++){
    const id=pref[n];
    if(id&&ids.includes(id)&&!seats.includes(id))seats[n]=id;
  }
  return seats;
}
function validateSeats(ids,seats){
  need(Array.isArray(seats)&&seats.length===2&&seatsFor(ids,seats).every((id,i)=>id===seats[i]),
    'Choose two different live players or use the computer.');
}
export function newCrossing(city,a,now,ids,round){
  const course=courseFor(city),issue=crossingIssue(city,course);
  need(!issue,issue);
  need(typeof a.pace==='string'&&Object.hasOwn(paces,a.pace),'Choose a timer.');
  validateSeats(ids,a.seats);
  const built=city.defences||[];
  const budget=routeBudget(city.cells,course,a.pace,built.length);
  const duration=readyTime+budget.seconds*1000;
  const start=course[0];
  const g={mode:'crossing',phase:'live',round,ms:0,since:now,pace:a.pace,calls:[],
    duration,course,streets:openStreets(city.cells,start),
    seats:a.seats.slice(),started:false,winner:null,events:[],route:[start],previous:-1,
    facing:streetPath(city.cells,start,course[4])[1],
    depart:readyTime,step:stepTime,wait:null,slow:0,passes:2,armed:false,
    marks:[],pads:built.map(({kind,i})=>({kind,i,built:true,at:0,until:duration+1})),
    spent:-capacity*refill,placed:-placeGap,
    moves:0,used:built.length,hits:0,skips:0,turn:0,think:[750,1600]};
  if(built.length)note(g,0,'place',built.length+' prepared · +'+built.length*builtTime+'s');
  return g;
}
export function finishRun(g,t,winner=null){
  g.phase='ended';g.ms=t;g.winner=winner;
  note(g,t,'finish',winner===0?'Runner reached the exit':winner===1?'Time ran out':'Round stopped');
}
function skip(g,t,kind){
  g.passes--;g.armed=false;g.skips++;
  note(g,t,'pass','Pass · '+effects[kind].name+' skipped');
}
function block(g,t,kind,i,until){
  g.wait={kind,i,until};g.hits++;
  note(g,t,kind,effects[kind].name+' · '+address(i));
}
function depart(g,t){
  g.depart=Math.max(t,readyTime);
  g.step=stepTime*(g.slow?2:1);
  if(!g.started||g.route.length===1||g.wait)return;
  const next=pad(g,g.route[1]);
  if(next?.kind==='gate'&&next.until>t){
    // A prepared gate starts its one countdown on first arrival, including
    // when the runner subsequently turns away. Live gates count from placement.
    if(next.built&&next.at===0){next.at=t;next.until=t+effects.gate.life}
    if(g.armed){skip(g,t,'gate');g.pads=g.pads.filter(p=>p!==next)}
    else block(g,t,'gate',next.i,next.until);
  }
}
function approach(g,cells,i,t){
  need(valid(i)&&road(cells[i]),'Choose a street, bridge or checkpoint.');
  if(target(g)===i)return false;
  const mid=inMotion(g,t)&&t>g.depart;
  const start=g.route[mid?1:0],route=streetPath(cells,start,i);
  need(route.length,'Use a connected street.');
  if(mid)g.route=[g.route[0],...route];
  else{
    g.route=route;
    if(g.wait?.kind==='gate'){
      if(g.wait.i===g.route[1])return true;
      g.wait=null;
    }
    if(!g.wait)depart(g,t);
  }
  return true;
}
function arrive(g,t){
  g.previous=g.route.shift();g.moves++;
  const i=g.route[0],mark=g.course.indexOf(i);
  if(g.slow)g.slow--;
  if(mark>0&&mark<4&&!done(g)&&!g.marks.includes(mark)){
    g.marks.push(mark);
    note(g,t,'mark',markers[mark]+' collected'+(done(g)?' · Exit open':''));
  }
  if(atExit(g)&&done(g)){finishRun(g,t,0);return}
  const active=pad(g,i);
  if(active&&active.kind!=='gate'){
    g.pads=g.pads.filter(p=>p!==active);
    if(g.armed)skip(g,t,active.kind);
    else if(active.kind==='ice')block(g,t,'ice',i,t+3500);
    else{
      g.hits++;g.slow=3;
      note(g,t,'slow','Slow · '+address(i));
    }
  }
  depart(g,t);
}
function pass(g,t){
  need(g.passes>0,'Both passes have been used.');
  if(g.wait){
    const {i,kind}=g.wait;
    skip(g,t,kind);g.pads=g.pads.filter(p=>p.i!==i);g.wait=null;
    depart(g,t);
  }else if(g.slow){
    skip(g,t,'slow');
    // Preserve the current fractional position while speed changes.
    if(inMotion(g,t))g.depart=t-Math.round((t-g.depart)/2);
    g.slow=0;g.step=stepTime;
  }else g.armed=!g.armed;
}
export function spotIssue(g,i,kind,t){
  if(typeof kind!=='string'||!Object.hasOwn(effects,kind))return 'Select a tile first.';
  if(!valid(i)||!g.streets.includes(i))return 'Tap a marked street.';
  if(g.course.includes(i))return 'The start, exit and checkpoints are protected.';
  const {here,next}=runnerAt(g,t);
  if(i===here||i===next)return 'That step is already taken.';
  if(pad(g,i))return 'That street already has a tile.';
  if(kind==='gate'&&liveGate(g))return 'One live gate at a time. Choose Freeze or Slow.';
  if(readyIn(g,t)>0)return 'Ready in '+Math.ceil(readyIn(g,t)/1000)+'s.';
  return '';
}
function place(g,i,kind,t){
  const issue=spotIssue(g,i,kind,t);need(!issue,issue);
  g.pads.push({kind,i,at:t,until:t+effects[kind].life});
  g.spent=Math.max(t-capacity*refill,g.spent)+refill;
  g.placed=t;g.used++;
  note(g,t,'place',effects[kind].name+' placed · '+address(i));
}
export function runAction(g,city,a,actor,t,ids){
  need(g?.mode==='crossing'&&g.round===a.round,'Wait for the current crossing.');
  if(a.type==='runSeats'){
    need(actor.host&&g.phase==='paused','Pause to change roles.');
    validateSeats(ids,a.seats);
    g.seats=a.seats.slice();g.think=[t+850,t+1600];return true;
  }
  need(g.phase==='live','Wait for the director to resume.');
  const role=roleOf(g,actor.id);
  if(a.type==='tile'){
    need(role===1,'Only the defender can place tiles.');
    place(g,a.i,a.kind,t);return true;
  }
  need(role===0,'Only the runner can move or use a pass.');
  if(a.type==='pass'){pass(g,t);return true}
  need(a.type==='runTo','Choose a street.');
  return approach(g,city.cells,a.i,t);
}

// Computer seats use the same movement, recharge and effect rules. Their
// decisions are scheduled on the room clock, independent of frame cadence.
function bot(g,cells,t,side){
  const random=seed(7819*g.round+871*(g.turn++)+13283);
  g.think[side]=t+Math.round(side?1850+random()*1200:770+random()*700);
  if(side===0){
    if(g.passes&&(g.wait?.until>t+1750||g.slow===3)&&random()>.23){
      pass(g,t);return true;
    }
    if(g.route.length>1)return false;
    const options=done(g)?[g.course[4]]:g.course.slice(1,4).filter((_,i)=>!g.marks.includes(i+1));
    const choices=options.map(i=>{
      const route=streetPath(cells,g.route[0],i);
      const cost=route.length+random()*2.5+g.pads.filter(p=>route.includes(p.i)).length*2;
      return {i,cost};
    });
    choices.sort((a,b)=>a.cost-b.cost);
    return approach(g,cells,choices[0].i,t);
  }
  if(readyIn(g,t)>0)return false;
  const kind=!liveGate(g)&&random()<.37?'gate':random()<.5?'ice':'slow';
  const candidates=g.route.slice(2,kind==='gate'?5:7).filter(i=>!spotIssue(g,i,kind,t));
  if(!candidates.length&&g.started)return false;
  const options=candidates.length?candidates:g.streets.filter(i=>!spotIssue(g,i,kind,t));
  if(!options.length)return false;
  place(g,options[Math.floor(random()*options.length)],kind,t);return true;
}
export function advanceRun(g,city,t){
  let changed=false;
  while(g.phase==='live'){
    const next=untilNext(g);
    let event=Math.min(g.duration,g.started?Infinity:readyTime,next,g.wait?.until??Infinity);
    for(const p of g.pads)event=Math.min(event,p.until);
    for(const s of [0,1])if(!g.seats[s])event=Math.min(event,g.think[s]);
    if(event>t)break;
    // Tiles that disappear exactly at arrival no longer affect that step.
    if(g.pads.some(p=>p.until<=event)){
      g.pads=g.pads.filter(p=>p.until>event);changed=true;
    }
    if(!g.started&&event===readyTime){
      g.started=true;depart(g,event);changed=true;
    }
    if(g.wait&&event===g.wait.until){
      g.wait=null;depart(g,event);changed=true;
    }
    if(event===next){
      const count=g.events.length,slow=g.slow;
      arrive(g,event);
      if(g.phase==='ended')return true;
      // Ordinary travel is derived on the clients. Only publish at a
      // meaningful event, avoiding network writes on each road square.
      if(g.route.length===1||g.slow!==slow||g.wait||g.events.length!==count||
          g.events.at(-1)?.at===event)changed=true;
    }
    if(event===g.duration){finishRun(g,event,1);return true}
    for(const s of [0,1])if(!g.seats[s]&&event===g.think[s]){
      if(bot(g,city.cells,event,s))changed=true;
    }
  }
  return changed;
}
// Evaluate any number of uninterrupted steps between snapshots. Cap the
// visible position at a pending stop while waiting for the server's frame.
export function runnerAt(g,t){
  const route=g.route;
  let k=0,f=0,going=false;
  if(inMotion(g,t)){
    const delta=(t-g.depart)/g.step;
    k=Math.min(route.length-1,Math.floor(delta));
    for(const p of g.pads){
      const idx=route.indexOf(p.i);
      if(idx<1||g.armed)continue;
      const limit=p.kind==='gate'?idx-1:idx;
      if(p.until>g.depart+limit*g.step&&k>=limit)k=limit;
    }
    f=clamp(delta-k,0,1);
    const gate=pad(g,route[k+1]);
    if(!g.armed&&gate?.kind==='gate'&&gate.until>g.depart+k*g.step)f=0;
    going=k+1<route.length&&delta<k+1&&!(gate?.kind==='gate'&&!g.armed&&gate.until>g.depart+k*g.step);
    if(!going)f=0;
  }
  const here=route[k],next=going?route[k+1]:here,prev=k?route[k-1]:g.previous;
  const a=going?here:prev<0?here:prev,b=going?next:prev<0?g.facing:here;
  return {here,next,k,going,x:xOf(here)+(xOf(next)-xOf(here))*f,
    z:zOf(here)+(zOf(next)-zOf(here))*f,angle:Math.atan2(xOf(b)-xOf(a),zOf(b)-zOf(a))};
}
