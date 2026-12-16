// Attack & Defend. A shared, fully visible board game on invented towns.
// All distances are in tiles. All timestamps are integer exercise milliseconds.
import {N,adjacent,valid,xOf,zOf,clamp,address,seed,road} from './city.js';

export const teams=[
  {name:'Attackers',call:'Lion',verb:'Attack',colour:'#ff9759',icon:'assault'},
  {name:'Defenders',call:'Orchid',verb:'Defend',colour:'#64d5ff',icon:'shield'}
];
export const pieces=[
  {name:'Section',call:'Rimba',icon:'section',step:590,hint:'Counts twice when unopposed.'},
  {name:'Tank',call:'Tapir',icon:'tank',step:860,hint:'Counts as two on any flag.'},
  {name:'Drone',call:'Kite',icon:'drone',step:320,hint:'Flies straight across the board.'}
];
export const letters=['A','B','C'];
export const full=6000,rallyLength=5000,cooldown=18000;
export const limits=[60,90,120];
export const goalSeconds=duration=>({60:20,90:34,120:48})[duration];
export const team=id=>id<3?0:1;
export const kind=id=>id%3;
export const dest=u=>u.route.at(-1);
export const airborne=u=>kind(u.id)===2;
const metric=(a,b)=>Math.hypot(xOf(a)-xOf(b),zOf(a)-zOf(b));
const check=(ok,message)=>{if(!ok)throw Error(message)};

function flood(cells,start,to=-1,seen=new Set()){
  const parent=new Int16Array(N).fill(-1);
  if(!road(cells[start]))return {queue:[],parent};
  const queue=[start];
  seen.add(start);parent[start]=start;
  for(let n=0;n<queue.length;n++){
    const here=queue[n];if(here===to)break;
    for(const next of adjacent(here)){
      if(!road(cells[next])||seen.has(next))continue;
      seen.add(next);parent[next]=here;queue.push(next);
    }
  }
  return {queue,parent};
}
export function streetPath(cells,start,to){
  if(!valid(start)||!valid(to))return [];
  const {parent}=flood(cells,start,to);
  if(parent[to]<0)return [];
  const route=[to];
  while(route.at(-1)!==start)route.push(parent[route.at(-1)]);
  return route.reverse();
}
export function streets(cells){
  let largest=[];
  const seen=new Set();
  for(let i=0;i<N;i++)if(road(cells[i])&&!seen.has(i)){
    const {queue}=flood(cells,i,-1,seen);
    if(queue.length>largest.length)largest=queue;
  }
  return largest;
}
// Fit two ends and three well-spaced markers to the actual street graph.
// A narrow or bent home-made road can still host a game.
export function autoCourse(cells){
  const roads=streets(cells);
  if(roads.length<5)return [];
  const xs=roads.map(xOf),zs=roads.map(zOf);
  const w=Math.max(...xs)-Math.min(...xs),h=Math.max(...zs)-Math.min(...zs);
  const mx=(Math.max(...xs)+Math.min(...xs))/2,mz=(Math.max(...zs)+Math.min(...zs))/2;
  const chosen=[];
  function choose(a,b){
    const x=mx+(w>=h?a:b)*w*.5,z=mz+(w>=h?b:-a)*h*.5;
    const cost=i=>Math.hypot(xOf(i)-x,zOf(i)-z)+
      chosen.reduce((n,j)=>n+Math.max(0,3.3-metric(i,j))*1.65,0);
    const i=roads.filter(i=>!chosen.includes(i)).sort((i,j)=>cost(i)-cost(j)||i-j)[0];
    chosen.push(i);return i;
  }
  const start=choose(-1,0),finish=choose(1,0),centre=choose(0,0);
  return [start,choose(0,-.84),centre,choose(0,.84),finish];
}
export function courseIssue(city,course){
  if(city.theme!=='town')return 'Open a training town to play Attack & Defend.';
  if(!Array.isArray(course)||course.length!==5||new Set(course).size!==5||!course.every(valid))
    return 'Lay at least five connected road tiles for two starts and three flags.';
  const seen=new Set();flood(city.cells,course[0],-1,seen);
  const missing=course.find(i=>!seen.has(i));
  return missing==null?'':'Reconnect '+address(missing)+' by road or reposition the markers.';
}
// Roles are lead seats. Spare pieces belong to the first human on that
// side. No other client may move them. A vacant side is played by the game.
export function seating(ids,preferred=[],watch=false){
  const seats=Array(6).fill(null);
  const players=ids.filter(id=>id!=='director'||!watch);
  seats.forEach((_,i)=>{
    const id=preferred[i];
    if(id&&players.includes(id)&&!seats.includes(id))seats[i]=id;
  });
  for(const id of players){
    if(seats.includes(id))continue;
    const a=seats.slice(0,3).filter(Boolean).length,d=seats.slice(3).filter(Boolean).length;
    seats[seats.indexOf(null,a<=d?0:3)]=id;
  }
  return seats;
}
export function driver(seats,id){
  const first=team(id)*3;
  return seats[id]||seats[first]||seats[first+1]||seats[first+2]||null;
}
export function roster(g,ids,preferred=g.seats,watch=g.watch){
  const next=seating(ids,preferred,watch);
  if(g.watch===watch&&g.seats.every((s,i)=>s===next[i]))return false;
  g.seats=next;g.watch=watch;
  return true;
}
export function match(city,action,now,ids,round){
  const course=city.course||autoCourse(city.cells);
  const issue=courseIssue(city,course);check(!issue,issue);
  check(limits.includes(action.duration),'Choose a round length.');
  const watch=action.watch===true,seats=seating(ids,Array.isArray(action.seats)?action.seats:[],watch);
  const units=Array.from({length:6},(_,id)=>({
    id,route:[course[team(id)*4]],start:0,arrive:0,rally:-cooldown,orders:0,boosts:0,flips:0
  }));
  const posts=course.slice(1,4).map(i=>({i,owner:1,value:0,rate:0,votes:[0,0],changes:0}));
  return {phase:'live',mode:'flags',duration:action.duration*1000,goal:goalSeconds(action.duration)*1000,ms:0,since:now,round,
    calls:[],course,units,posts,watch,seats,bank:0,at:0,log:[],winner:null,
    nextPlay:1800,turn:0};
}

// Client-side interpolation and the authoritative rules use the same path.
// Retasking a piece in motion preserves the fractional part of its current
// street. A flying piece can change direction from its exact position.
export function position(u,t){
  const to=dest(u);
  if(airborne(u)&&u.origin){
    const [x,z]=u.origin,dx=xOf(to)-x,dz=zOf(to)-z;
    const f=clamp((t-u.start)/(u.arrive-u.start),0,1);
    return {x:x+dx*f,z:z+dz*f,angle:Math.atan2(dx,dz)};
  }
  if(u.route.length===1)return {x:xOf(to),z:zOf(to),angle:team(u.id)?-Math.PI/2:Math.PI/2};
  const progress=clamp((t-u.start)/pieces[kind(u.id)].step,0,u.route.length-1);
  const n=Math.min(u.route.length-2,Math.floor(progress)),f=progress-n;
  const a=u.route[n],b=u.route[n+1],dx=xOf(b)-xOf(a),dz=zOf(b)-zOf(a);
  let x=xOf(a)+dx*f,z=zOf(a)+dz*f,angle=Math.atan2(dx,dz);
  const m=f<.5?n:n+1,r=.16;
  if(m>0&&m<u.route.length-1&&Math.abs(progress-m)<r){
    const p=u.route[m],v=(progress-m+r)/(2*r),w=1-v;
    const ix=xOf(p)-xOf(u.route[m-1]),iz=zOf(p)-zOf(u.route[m-1]);
    const ox=xOf(u.route[m+1])-xOf(p),oz=zOf(u.route[m+1])-zOf(p);
    x=xOf(p)+r*(v*v*ox-w*w*ix);z=zOf(p)+r*(v*v*oz-w*w*iz);
    angle=Math.atan2(ix*w+ox*v,iz*w+oz*v);
  }
  return {x,z,angle};
}
function move(cells,u,i,t){
  check(valid(i),'Pick a plot inside the town.');
  if(dest(u)===i)return false;
  const step=pieces[kind(u.id)].step;
  if(airborne(u)){
    const {x,z}=position(u,t);
    u.origin=[x,z];u.start=t;u.route=[i];
    u.arrive=t+Math.max(1,Math.ceil(step*Math.hypot(xOf(i)-x,zOf(i)-z)));
  }else{
    check(road(cells[i]),'Choose an open road, bridge or a lettered flag.');
    const n=Math.floor((t-u.start)/step);
    const partial=t<u.arrive&&(t-u.start)%step!==0;
    const from=t>=u.arrive?dest(u):u.route[n+(partial?1:0)];
    const path=streetPath(cells,from,i);
    check(path.length,'This street is disconnected. Choose another road.');
    u.route=partial?[u.route[n],...path]:path;
    u.start=partial?u.start+n*step:t;
    u.arrive=u.start+(u.route.length-1)*step;
  }
  u.orders++;
  return true;
}
const onPost=(u,p,t)=>dest(u)===p.i&&t>=u.arrive;
export const boosted=(u,t)=>t>=u.rally&&t<u.rally+rallyLength;
const ready=(u,t)=>t>=u.rally+cooldown;
function rally(g,u,t){
  check(ready(u,t),'Rally is recharging.');
  check(g.posts.some(p=>onPost(u,p,t)),'Reach a flag before using Rally.');
  u.rally=t;u.boosts++;
}
function weigh(g){
  for(const post of g.posts){
    const here=g.units.filter(u=>onPost(u,post,g.at));
    const both=here.some(u=>team(u.id)===0)&&here.some(u=>team(u.id)===1);
    post.votes=[0,0];
    for(const u of here){
      const extra=kind(u.id)===1||kind(u.id)===0&&!both;
      post.votes[team(u.id)]+=1+Number(extra)+(boosted(u,g.at)?2:0);
    }
    post.rate=post.votes[0]-post.votes[1];
  }
}
export const captured=g=>g.posts.filter(p=>p.owner===0).length;
export const progress=(post,g,t)=>clamp(post.value+post.rate*Math.max(0,t-g.at),0,full);
export const banked=(g,t)=>Math.min(g.goal,g.bank+(captured(g)>=2?Math.max(0,t-g.at):0));
export function command(g,city,a,actor,t){
  check(g?.mode==='flags'&&g.phase==='live'&&g.round===a.round,'Wait for the current round to start or resume.');
  const u=Number.isInteger(a.unit)&&g.units[a.unit];
  check(u&&actor.id&&driver(g.seats,u.id)===actor.id,'Choose a unit you control.');
  // Advancing to the order time makes all prior ownership changes final.
  // Invalid orders must leave the published state untouched.
  const next={...u};
  if(a.type==='move'){
    if(!move(city.cells,next,a.i,t))return false;
  }else rally(g,next,t);
  integrate(g,t);Object.assign(u,next);weigh(g);
  return true;
}
function integrate(g,t){
  g.bank=banked(g,t);
  for(const p of g.posts)p.value=progress(p,g,t);
  g.at=t;
}
function flip(g){
  for(const [index,p] of g.posts.entries()){
    const side=p.value===full?0:p.value===0?1:p.owner;
    if(side===p.owner)continue;
    p.owner=side;p.changes++;
    const ids=g.units.filter(u=>team(u.id)===side&&u.arrive<g.at&&dest(u)===p.i).map(u=>u.id);
    for(const id of ids)g.units[id].flips++;
    g.log.push({at:g.at,index,side,ids});
    if(g.log.length>18)g.log.shift();
  }
}
export function finish(g,t,reason,winner=null){
  integrate(g,t);g.phase='ended';g.ms=t;g.reason=reason;g.winner=winner;
}

// Empty teams take turns at the same board as humans. The game sees only
// the three flags, votes and markers available to every player. The opening
// order varies by round, and the seed survives a room restart.
function play(g,cells){
  const turn=g.turn++,rand=seed(g.round*19697+turn*30851+941);
  g.nextPlay+=1600+Math.floor(rand()*1150);
  let changed=false;
  for(const side of [0,1]){
    if(driver(g.seats,side*3))continue;
    const own=g.units.slice(side*3,side*3+3);
    const rivals=1-side;
    const canBoost=own.find(u=>ready(u,g.at)&&g.posts.some(p=>onPost(u,p,g.at)&&
      p.votes[rivals]&&p.votes[side]<=p.votes[rivals]&&p.votes[side]+2>p.votes[rivals]));
    if(canBoost&&rand()<.78){rally(g,canBoost,g.at);changed=true;continue}
    let best=null;
    for(const u of own){
      if(u.arrive>g.at||boosted(u,g.at))continue;
      const current=g.posts.find(p=>p.i===dest(u));
      const mine=p=>p.votes[side]-p.votes[rivals];
      if(current&&current.owner!==side&&mine(current)>0)continue;
      const others=own.filter(a=>a!==u);
      for(const p of g.posts){
        if(p===current)continue;
        const friends=others.filter(v=>dest(v)===p.i).length;
        const offset=mine(p),safe=p.owner===side;
        let value=(!safe?4:offset<0?3:0)+(!current?3:0);
        if(offset<0&&offset>=-2)value+=1.3;
        if(friends&&offset>=1)value-=5;
        if(friends&&!offset)value-=1.1;
        if(current&&current.owner===side&&!others.some(v=>dest(v)===current.i)&&
          g.units.some(v=>team(v.id)===rivals&&dest(v)===current.i))value-=2.1;
        if(current&&current.owner===side&&current.votes[rivals]&&mine(current)>=0)value-=4;
        if(current&&current.owner!==side&&mine(current)===0)value-=1.6;
        if(friends>1)value-=4;
        value+=rand()*2-metric(dest(u),p.i)*.085;
        if(value>(best?.value??1.8))best={value,u,i:p.i};
      }
    }
    if(best)changed=move(cells,best.u,best.i,g.at)||changed;
  }
  return changed;
}
// Simulate exact events, not browser frames. Nobody has to send positions
// to the server and the same clock survives pause, reconnect and tab sleep.
export function advanceMatch(g,city,t){
  let changed=false;
  while(g.phase==='live'){
    let event=Math.min(g.duration,g.nextPlay);
    if(captured(g)>=2)event=Math.min(event,g.at+g.goal-g.bank);
    for(const u of g.units){
      if(u.arrive>g.at)event=Math.min(event,u.arrive);
      const expire=u.rally+rallyLength;
      if(expire>g.at)event=Math.min(event,expire);
    }
    for(const p of g.posts){
      if(p.rate>0&&p.value<full)event=Math.min(event,g.at+Math.ceil((full-p.value)/p.rate));
      if(p.rate<0&&p.value>0)event=Math.min(event,g.at+Math.ceil(p.value/-p.rate));
    }
    if(event>t)break;
    const moving=g.units.some(u=>u.arrive===event||u.rally+rallyLength===event);
    const change=g.posts.some(p=>progress(p,g,event)!==p.value);
    integrate(g,event);flip(g);weigh(g);
    if(g.bank>=g.goal){finish(g,event,'Held two flags for '+g.goal/1000+' seconds',0);return true}
    if(event===g.duration){finish(g,event,'Time expired',1);return true}
    if(event===g.nextPlay&&play(g,city.cells)){weigh(g);changed=true}
    if(moving||change)changed=true;
  }
  return changed;
}
