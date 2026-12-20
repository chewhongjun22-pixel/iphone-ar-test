// Fixed-step rules for the Worker, offline practice and C3 replay. The
// board determines the rules. Older clients cannot replay placed effects.
import {docks,tools,validPad,showStats,showLane,lights,stageName,showWaves,gustAt,practiceGusts,roles,isShow,inZone,emptyZone} from './festival.js';
export const PROTOCOL=3;
export const STEP=100, WAVE=240, LAST=3*WAVE, CAP=1000, HEALTH=5, POWER=4;
export const names=['Pearl','Bloom','Crown'];
export const sides=['Attack','Defence'];
export const waves=['First light','Rising tide','Final rush'];
export const bots=['Gale','Beacon'];

// Keep wire IDs stable. The hand order is separate from the replay format.
export const hands=[[0,1,2,6,8],[3,4,5,7,9]];
export const cards=[
  {team:0,name:'Dart',cost:2,hp:3,time:40,points:1,hint:'Fast',info:'Fast little quadcopter. Scores one light.'},
  {team:0,name:'Swarm',cost:4,hp:1,time:54,points:1,count:4,hint:'4 drones',info:'Four mini drones. Each carries one light. They travel in a pack along one path.'},
  {team:0,name:'Atlas',cost:5,hp:9,time:73,points:3,hint:'Mech',info:'A big walking mech with nine layers and three lights. Pair it with a Skiff for a burst of speed.'},
  {team:1,name:'Pulse',cost:3,key:'pulse',period:[12,7],life:80,hint:'Single',info:'Tags one unit at a time for 8 seconds. Build again to upgrade.'},
  {team:1,name:'Prism',cost:4,key:'prism',period:[28,18],life:110,hint:'Group',info:'Tags every unit in reach at once. Lasts 11 seconds. Build again to upgrade.'},
  {team:1,name:'Shield',cost:2,key:'shield',life:55,wait:110,hint:'Save 3',info:'Saves the next three lights for 5.5 seconds. Recharges in 11 seconds.'},
  {team:0,name:'Skiff',cost:3,hp:3,time:55,points:2,life:20,hint:'Boost',info:'A hover racer worth two lights. Doubles the speed of everyone on its path for 2 seconds.'},
  {team:1,name:'Frost',cost:2,key:'frost',life:22,wait:85,hint:'Freeze',info:'Freezes a path for 2.2 seconds while its towers keep working. Recharges in 8.5 seconds.'},
  {team:0,name:'Crew',cost:0,power:true,hp:2,time:46,points:1,count:3,hint:'Ready',info:'Send three sprinting robots together, worth one light each.'},
  {team:1,name:'Nova',cost:0,power:true,hint:'Ready',info:'Strip three layers from every unit currently moving or frozen on one path.'}
];
export const pads=[.24,.54,.8];
export const padNames=['Entry','Middle','Finish'];
export const towerPad=(b,c,pad)=>pad??b[c.key]?.pad??1;
export const reach=pad=>pad===1?.42:.34;
export const wave=t=>Math.min(2,Math.floor(t/WAVE));
export const laneName=(g,i)=>isShow(g)&&i===0?stageName:names[i];
export const teamName=(g,i)=>isShow(g)?roles[i]:sides[i];
export const maxLights=g=>isShow(g)?lights:HEALTH;
export function state(map='reach',seed){
  const festival=map==='marina';
  const lane=festival?showLane():null;
  if(festival&&seed!==undefined)lane.gusts=practiceGusts(seed);
  return {tick:0,charge:[700,700],power:[0,0],
    ...(festival?showStats():{}),
    lanes:festival?[lane]:names.map(()=>({hp:HEALTH,pulse:null,prism:null,shield:null,shieldAt:0,frost:null,frostAt:0,boost:0})),
    drones:[],stats:{},score:{sent:0,stopped:0,saved:0,landed:0,claimed:0},next:{},
    events:[],effects:[],serial:0,winner:null,reason:''};
}
const record=(g,id)=>g.stats[id]??={plays:0,points:0,flips:0,stops:0};
export const progress=(d,t)=>Math.max(0,Math.min(1,(t-d.start)/(d.end-d.start)));
export function pace(lane,t,d){
  if(lane.frost?.until>t&&(!lane.stations||d&&inZone(7,lane.frost.pad,progress(d,t))))return 0;
  return lane.boost>t||lane.stations&&gustAt(t,lane.gusts)?2:1;
}
// Interpolate only the open tick. The shared clock owns every outcome.
export const fraction=(g,d,t)=>progress(d,g.tick+(t-g.tick)*pace(g.lanes[d.lane],g.tick,d));
function note(g,lane,team,actor,text,key){
  g.events.unshift({id:++g.serial,t:g.tick,lane,team,actor,text,key});
  g.events.length=Math.min(g.events.length,12);
}
function effect(g,lane,kind,pos,amount=1,unit,pad){
  const cue={id:++g.serial,t:g.tick,lane,kind,pos,amount};
  if(unit)cue.unit=unit.id;
  if(pad!==undefined)cue.pad=pad;
  g.effects.push(cue);
}
function finish(g,team,reason){
  g.winner=team;g.reason=reason;
  note(g,-1,team,'',reason,'end');
}
export function denied(g,id,team,card,lane,pad){
  if(g.winner!==null)return 'This round has ended.';
  if(!Number.isInteger(lane)||lane<0||lane>=g.lanes.length||!Number.isInteger(card)||!cards[card])return 'Choose a path and a card.';
  const b=g.lanes[lane],c=cards[card];
  if(c.team!==team)return 'Choose a card for your team.';
  if(isShow(g)&&team===1){
    if(!validPad(pad))return 'Choose a dock.';
    const old=b.stations[pad];
    if(c.period&&old&&old.card!==card)return cards[old.card].name+' already here.';
    if(c.period&&old?.level===2&&old.until-g.tick>25)return 'Already at level 2.';
    if(card===9&&!g.drones.some(d=>d.start<=g.tick&&inZone(card,pad,progress(d,g.tick))))return emptyZone;
  }else if(pad!==undefined&&(!c.period||!Number.isInteger(pad)||pad<0||pad>=pads.length))return 'Choose a tower pad.';
  if(!b.hp)return 'Beacon flipped. Choose another path.';
  if(team===0&&g.tick>=LAST)return 'Final flight in progress.';
  if(g.next[id]>g.tick)return 'Recharging…';
  if(c.power&&(g.power?.[team]??0)<POWER)return 'Play '+(POWER-(g.power?.[team]??0))+' more to unlock '+c.name+'.';
  if(card===9&&!g.drones.some(d=>d.lane===lane&&d.start<=g.tick))return 'Use Nova on a path with units.';
  if(c.wait&&b[c.key+'At']>g.tick)return c.name+' is recharging.';
  if(c.period&&b[c.key]?.level===2&&b[c.key].until-g.tick>25)return 'Tower at level 2.';
  if(g.charge[team]<c.cost*100)return 'Waiting for team charge.';
  return '';
}
export function play(g,id,team,card,lane,pad){
  const error=denied(g,id,team,card,lane,pad);
  if(error)return error;
  const c=cards[card],b=g.lanes[lane],t=g.tick;
  g.charge[team]-=100*c.cost;
  g.power??=[0,0];
  g.power[team]=c.power?0:Math.min(POWER,g.power[team]+1);
  g.next[id]=t+10;
  record(g,id).plays++;
  let text;
  if(team===0){
    const count=c.count||1;
    for(let k=0;k<count;k++){
      const start=t+k*4;
      g.drones.push({id:++g.serial,lane,card,owner:id,hp:c.hp,start,end:start+c.time,rank:k});
    }
    g.score.sent+=count;
    if(card===6)b.boost=t+c.life;
    text=card===6?'Skiff speed boost':card===8?'Called the Crew':'Sent '+c.name;
    effect(g,lane,card===6?'boost':card===8?'crew':'launch',0);
  }else if(c.period){
    const old=b.stations?b.stations[pad]:b[c.key],level=old?2:1;
    const slot=towerPad(b,c,pad);
    const tower={until:t+(b.stations?tools[card].life:c.life),owner:id,level,pad:slot,next:Math.min(old?.next??Infinity,t+10)};
    if(b.stations)b.stations[slot]={...tower,card};
    else b[c.key]=tower;
    text=(!old?'Built ':old.level===1?'Upgraded ':'Renewed ')+c.name;
    effect(g,lane,c.key+'Up',b.stations?docks[slot].at:pads[slot]);
  }else if(c.wait){
    b[c.key]={until:t+(b.stations?tools[card].life:c.life),owner:id,...(card===5?{left:3}:{}),...(b.stations?{pad}:{})};
    b[c.key+'At']=t+c.wait;
    text=card===5?'Raised a shield':b.stations?'Placed Frost':'Froze the path';
    effect(g,lane,c.key,b.stations?docks[pad].at:card===5?.99:.5);
  }else{
    let count=0;
    for(const d of g.drones)if(d.lane===lane&&d.start<=t&&(!b.stations||inZone(card,pad,progress(d,t)))&&catchUnit(g,d,id,3,pad))count++;
    g.drones=g.drones.filter(d=>d.hp>0);
    text=count?'Nova caught '+count:'Nova burst';
    effect(g,lane,'nova',b.stations?docks[pad].at:.5,count);
  }
  note(g,lane,team,id,text,'play');
  g.events[0].card=card;
  if(b.stations&&team===1){g.events[0].pad=pad;g.byPad[pad].plays++}
  else if(c.period)g.events[0].pad=b[c.key].pad;
  return '';
}
function catchUnit(g,d,id,damage=1,pad){
  d.hp=Math.max(0,d.hp-damage);
  if(d.hp>0)return false;
  const value=d.payload??cards[d.card].points;
  const r=record(g,id);r.points+=value;r.stops++;
  g.score.saved+=value;g.score.stopped++;
  if(isShow(g)){g.byPad[pad].saved+=value;g.byPad[pad].stops++}
  effect(g,d.lane,'caught',progress(d,g.tick),value);
  return true;
}
function arrive(g,d){
  const b=g.lanes[d.lane],type=cards[d.card];
  let hit=d.payload??type.points;
  if(b.shield&&!b.stations){
    const absorb=Math.min(hit,b.shield.left),id=b.shield.owner;
    b.shield.left-=absorb;
    hit-=absorb;record(g,id).points+=absorb;g.score.saved+=absorb;
    if(!hit){record(g,id).stops++;g.score.stopped++}
    effect(g,d.lane,'blocked',.96,absorb);
    note(g,d.lane,1,id,'Shield saved '+absorb,'save');
    if(!b.shield.left)b.shield=null;
  }
  if(!hit)return;
  hit=Math.min(b.hp,hit);
  b.hp-=hit;g.score.landed+=hit;
  const r=record(g,d.owner);
  r.points+=hit;
  effect(g,d.lane,'hit',1,hit);
  if(!b.hp){
    r.flips++;g.score.claimed++;
    b.pulse=b.prism=b.shield=b.frost=null;b.boost=0;
    note(g,d.lane,0,d.owner,b.stations?'Stage went dark':'Flipped the beacon','flip');
    effect(g,d.lane,'flip',1);
    if(b.stations)finish(g,0,'The stage went dark');
    else if(g.score.claimed===2)finish(g,0,'Two beacons flipped');
  }else note(g,d.lane,0,d.owner,type.name+' took '+hit,'hit');
}
function resolveDocks(g,b,t){
  if(b.frost?.until<=t)b.frost=null;
  if(b.shield?.until<=t)b.shield=null;
  for(const [pad,tower] of b.stations.entries()){
    if(!tower)continue;
    if(tower.until<=t){b.stations[pad]=null;continue}
    if(tower.next>t)continue;
    const {card,owner,level}=tower;
    let touched=0,saved=0;
    for(const d of g.drones){
      if(!d.hp||d.start>t||!inZone(card,pad,progress(d,t)))continue;
      if(catchUnit(g,d,owner,1,pad))saved++;
      if(!touched++)effect(g,0,cards[card].key,progress(d,t),1,d,pad);
      if(card===3)break;
    }
    if(touched)tower.next=t+tools[card].period[level-1];
    if(saved){
      note(g,0,1,owner,cards[card].name+' caught '+saved,'catch');
      g.events[0].pad=pad;
    }
  }
}

// Resolve crossings on the same tick as movement. A gust can step past the
// exact pad fraction, and a shield placed behind a piece cannot affect it.
function crossShield(g,b,d,before,t){
  const gate=b.shield;
  if(!gate||gate.until<=t)return;
  const {pad,owner}=gate,f=docks[pad].at;
  if(before>=f||progress(d,t)<f)return;
  const payload=d.payload??cards[d.card].points;
  const save=Math.min(gate.left,payload);
  gate.left-=save;d.payload=payload-save;
  const r=record(g,owner);
  r.points+=save;g.score.saved+=save;g.byPad[pad].saved+=save;
  if(!d.payload){d.hp=0;r.stops++;g.score.stopped++;g.byPad[pad].stops++}
  effect(g,0,'blocked',f,save);
  note(g,0,1,owner,'Shield saved '+save,'save');
  g.events[0].pad=pad;
  if(!gate.left)b.shield=null;
}
export function step(g){
  if(g.winner!==null)return;
  const t=++g.tick;
  const show=isShow(g),gain=(show?[9,11,14]:[7,9,12])[wave(t)];
  for(let i=0;i<2;i++)g.charge[i]=Math.min(CAP,g.charge[i]+gain);
  if(t===WAVE||t===WAVE*2||t===LAST){
    note(g,-1,-1,'',t===LAST?'Last units on the move':(show?showWaves:waves)[wave(t)]+' · faster charge','wave');
  }
  if(show&&gustAt(t,g.lanes[0].gusts)&&!gustAt(t-1,g.lanes[0].gusts))note(g,0,-1,'','Squall · double speed','gust');
  g.effects=g.effects.filter(e=>e.t+12>t);
  // Shift the travel interval by whole ticks. A pause or a speed burst
  // never rewinds a unit and never changes the launch time of queued units.
  for(const d of g.drones){
    if(d.start>=t)continue;
    const lane=g.lanes[d.lane];
    const before=show&&lane.shield?progress(d,t-1):0;
    const shift=1-pace(lane,t-1,d);
    d.start+=shift;d.end+=shift;
    if(show&&lane.shield)crossShield(g,lane,d,before,t);
  }
  g.drones.sort((a,b)=>a.end-b.end||a.id-b.id);
  for(let lane=0;lane<g.lanes.length;lane++){
    const b=g.lanes[lane];
    if(!b.hp)continue;
    if(b.stations){resolveDocks(g,b,t);continue}
    for(const card of [5,7,3,4]){
      const c=cards[card],key=c.key,tower=b[key];
      if(!tower)continue;
      if(tower.until<=t){b[key]=null;continue}
      if(!c.period||tower.next>t)continue;
      const pad=tower.pad??1;
      let touched=0,saved=0;
      for(const d of g.drones){
        if(d.lane!==lane||!d.hp||d.start>t)continue;
        const f=progress(d,t);
        if(Math.abs(f-pads[pad])>reach(pad))continue;
        if(catchUnit(g,d,tower.owner))saved++;
        if(!touched)effect(g,lane,key,f,1,d);
        touched++;
        if(key==='pulse')break;
      }
      // The two shorter outer zones cycle faster than the broad middle.
      if(touched)tower.next=t+Math.round(c.period[tower.level-1]*(pad===1?1:.74));
      if(saved)note(g,lane,1,tower.owner,c.name+' caught '+saved,'catch');
    }
  }
  for(const d of g.drones){
    if(d.hp&&d.end<=t&&g.lanes[d.lane].hp)arrive(g,d);
    if(g.winner!==null)break;
  }
  g.drones=g.drones.filter(d=>d.hp&&d.end>t&&g.lanes[d.lane].hp);
  if(t>=LAST&&!g.drones.length&&g.winner===null)finish(g,1,show?'The finale stayed lit':(3-g.score.claimed)+' beacons held');
}

// Record only accepted choices. Playback reconstructs the full match from
// any observer's results, including a spectator arriving on the last wave.
export function replay(orders,until,visit,map,schedule){
  return runOrders(orders,until,visit,map,schedule);
}
function runOrders(orders,until,visit,map,schedule,change){
  const g=state(map);
  if(isShow(g)&&schedule)g.lanes[0].gusts=schedule;
  let i=0;
  for(;;){
    while(i<orders.length&&orders[i][0]===g.tick){
      const [,id,card,lane,pad]=orders[i];
      const error=play(g,id,cards[card].team,card,lane,change?.index===i?change.pad:pad);
      // A different tower may block a later placement, or Nova may lose
      // every target. Never drop that order silently from a comparison.
      if(change&&error)return {conflict:i,tick:g.tick,error};
      i++;
    }
    if(visit)for(let j=g.events.length-1;j>=0;j--){
      const event=g.events[j];
      if(event.t===g.tick)visit(event);
    }
    if(g.tick>=until||g.winner!==null)return g;
    step(g);
  }
}
// Compare one decision against the same recorded inputs up to the point
// each round ends. Only the local results dialog asks for this work.
export function compareDocks(orders,index,schedule){
  const order=orders[index];
  if(!Number.isInteger(index)||!order||cards[order[2]]?.team!==1||!validPad(order[4]))return [];
  return docks.map((_,pad)=>{
    const g=runOrders(orders,Infinity,null,'marina',schedule,{index,pad});
    const chosen=pad===order[4];
    return g.error?{pad,chosen,conflict:g.conflict,tick:g.tick,error:g.error}:
      {pad,chosen,winner:g.winner,tick:g.tick,hp:g.lanes[0].hp};
  });
}
// Search the recent moves first. Only offer a placement when all later
// orders remain legal, and yield to touch input between small batches.
export async function suggestDock(orders,schedule,cancelled=()=>false){
  let start=performance.now();
  for(let index=orders.length-1;index>=0;index--){
    if(cancelled())return null;
    if(cards[orders[index][2]]?.team!==1)continue;
    const options=compareDocks(orders,index,schedule);
    if(options.some(row=>row.chosen&&row.winner===1))return null;
    const better=options.filter(row=>!row.chosen&&row.winner===1).sort((a,b)=>b.hp-a.hp)[0];
    if(better)return {index,...better};
    if(performance.now()-start>6){
      await new Promise(resolve=>setTimeout(resolve,0));
      start=performance.now();
    }
  }
  return null;
}
// Hold the Storm's actual launches fixed. Keepers never alter the other
// team's charge, cooldown or bonus, so these inputs remain legal unchanged.
export function withoutKeepers(orders,schedule){
  return replay(orders.filter(([, ,card])=>cards[card].team===0),LAST+100,null,'marina',schedule);
}
// Derive the highlights locally without sending a second match history.
export function highlights(orders,until,map,schedule){
  const moments=[];
  replay(orders,until,e=>{
    if(['flip','save','catch','hit'].includes(e.key)||e.card===9)moments.push(e);
  },map,schedule);
  const chosen=[];
  const pick=e=>{if(e&&!chosen.some(u=>Math.abs(u.t-e.t)<12&&u.lane===e.lane))chosen.push(e)};
  for(const e of moments.filter(e=>e.key==='flip'))pick(e);
  pick(moments.findLast(e=>e.key==='play'));
  pick(moments.findLast(e=>e.key==='save'||e.key==='catch'));
  pick(moments.find(e=>e.key==='catch'&&/[234]/.test(e.text)));
  pick(moments.find(e=>e.key==='hit'));
  pick(moments.at(-1));
  return chosen.sort((a,b)=>b.t-a.t).slice(0,5);
}
export function dispatch(g,orders,id,team,card,lane,pad){
  const err=play(g,id,team,card,lane,pad);
  if(!err)orders.push(pad===undefined?[g.tick,id,card,lane]:[g.tick,id,card,lane,pad]);
  return err;
}

// The festival CPU sees only pieces already on the route. Keep its orders
// in the same log, subject to the same clocks, charge and dock checks.
function festivalCPU(g,orders,team,random,level){
  const id='cpu'+team,b=g.lanes[0],t=g.tick;
  const moving=g.drones.filter(d=>d.start<=t);
  const ready=g.power[team]===POWER,charge=g.charge[team]/100;
  const choose=(card,pad)=>!dispatch(g,orders,id,team,card,0,pad);
  if(!team){
    if(t>=LAST)return;
    if(ready)return choose(8);
    const canBoost=b.boost<=t&&!gustAt(t,b.gusts)&&moving.length&&charge>=3;
    if(canBoost&&random(3)<(level?.boost??.64))return choose(6);
    if(charge<2||charge<5&&t<LAST-25&&random(7)>(charge<3?.09:charge<4?.24:.38))return;
    const prism=b.stations.some(v=>v?.card===4);
    const sendAtlas=level?random(1)<level.heavy+(prism?.12:0):prism||random(1)<.45;
    if(charge>=5&&sendAtlas)return choose(2);
    if(charge>=4&&random(0)<.76)return choose(1);
    return choose(charge>=3&&random(6)<.55?6:0);
  }
  if(!moving.length)return;
  const wind=gustAt(t,b.gusts),rush=b.boost>t||wind;
  const heavy=moving.some(d=>d.card===2);
  const wait=level?level.hesitate*(wind?.3:heavy?.7:moving.length>1?1.2:1):.24;
  if(random(9)<wait)return;
  const lead=Math.max(...moving.map(d=>progress(d,t)));
  if(ready){
    const groups=docks.map((_,pad)=>moving.filter(d=>inZone(9,pad,progress(d,t))).length);
    const n=Math.max(...groups);
    if(n&&(n>=2||lead>.58||moving[0].card===2)&&choose(9,groups.indexOf(n)))return;
  }
  const ahead=docks.findIndex(p=>p.at>lead+.015);
  const installed=b.stations.findIndex((v,pad)=>v&&inZone(7,pad,lead));
  // Against a burst, put the barrier in front of the group while there
  // is still time to intercept it. Reserve area fire for actual groups.
  if(level&&ahead>=0&&(rush||heavy)&&b.shieldAt<=t&&random(5)<level.react&&choose(5,Math.max(2,ahead)))return;
  if(ahead>=2&&b.shieldAt<=t&&choose(5,ahead))return;
  if(installed>=0&&b.frostAt<=t&&random(4)<.62&&choose(7,installed))return;
  if(charge<3)return;
  const card=moving.length>1&&charge>=4&&(!level||!heavy&&random(8)<level.prism)?4:3;
  const options=docks.map((d,i)=>({i,d:d.at-lead,score:random(i+11)*.24-Math.abs(d.at-lead-.21)}))
    .filter(({i,d})=>d>-.07&&!denied(g,id,1,card,0,i)).sort((a,b)=>b.score-a.score);
  if(options.length)choose(card,options[0].i);
}

// Rivals spend the same charge and bonus as a team of human players.
// Save up for larger units, answer an exposed group or combine two plays.
// Timings are tenths of a second. On three-lane Reach the normal CPU
// gives a Swarm time to cross one lane before its next launch decision.
const levels={
  easy:  {first:60,launch:34,reach:62,guard:14,hesitate:.4,boost:.18,heavy:.20,react:.52,prism:.45},
  normal:{first:45,launch:20,reach:54,guard:11,hesitate:.34,boost:.5,heavy:.44,react:.90,prism:.58},
  hard:  {first:30,launch:11,reach:23,guard:5,hesitate:.20,boost:.78,heavy:.55,react:.99,prism:.94}
};
export function cpu(g,orders,team,seed=1,difficulty){
  if(g.winner!==null)return;
  // Only solo practice opts in. Room substitutes and projector demos
  // retain the same behaviour as the two-player event.
  const level=Object.hasOwn(levels,difficulty)?levels[difficulty]:null;
  const first=level?(team?level.guard:level.first):team?12:8;
  const cadence=level?(team?level.guard:isShow(g)?level.launch:level.reach):8;
  if(g.tick<first||(g.tick-first)%cadence)return;
  const id='cpu'+team;
  if(g.next[id]>g.tick)return;
  const random=n=>{
    let h=(seed*65537+g.tick*257+n*37)|0;
    h=Math.imul(h^h>>>16,0x7feb352d);
    h=Math.imul(h^h>>>15,0x846ca68b);
    return ((h^h>>>16)>>>0)/4294967296;
  };
  if(isShow(g))return festivalCPU(g,orders,team,random,level);
  const ready=g.power?.[team]===POWER;
  const paths=g.lanes.map((b,i)=>({b,i,list:g.drones.filter(d=>d.lane===i&&d.start<=g.tick)})).filter(x=>x.b.hp);
  const cost=g.charge[team]/100;
  if(team===0){
    if(g.tick>=LAST)return;
    const rush=paths.find(x=>x.list.some(d=>d.card===2&&progress(d,g.tick)<.67)&&!x.b.frost&&x.b.boost<=g.tick);
    if(rush&&cost>=3&&random(5)<(level?.boost??.7)){dispatch(g,orders,id,0,6,rush.i);return}
    if(!ready&&(cost<2||cost<5&&random(0)>(cost<3?.12:cost<4?.16:.32)&&LAST-g.tick>20))return;
    for(const u of paths){
      const {b,i,list}=u;
      u.rank=(HEALTH-b.hp)*.24-(b.pulse?.level||0)-(b.prism?.level||0)-
        (b.shield?.left||0)*.3-(b.frost?1:0)-list.length*.21+random(i+3)*2.7;
    }
    const {b,i}=paths.sort((x,y)=>y.rank-x.rank)[0];
    const card=ready?8:cost>=5&&(b.prism||random(7)<(level?.heavy??.58))?2:cost>=4&&(b.pulse||random(8)<.72)?1:cost>=3&&random(6)<.78?6:0;
    dispatch(g,orders,id,0,card,i);
  }else{
    for(const u of paths){
      const {b,list,i}=u;
      u.rank=-1;
      const first=list[0];
      if(!first)continue;
      const left=(first.end-g.tick)/Math.max(1,pace(b,g.tick));
      const total=list.reduce((s,d)=>s+cards[d.card].points,0);
      if(b.shield&&b.shield.until>=first.end&&total<=b.shield.left)continue;
      const active=b.pulse||b.prism,group=list.length>=2;
      const card=ready&&(group||left<=18||first.card===2)?9:
        left<=19&&b.shieldAt<=g.tick?5:
        active&&!b.frost&&b.frostAt<=g.tick&&left<35&&random(i+12)<.76?7:
        first.hp>2&&left<50&&b.shieldAt<=g.tick&&random(i+99)<.5?5:
        group&&!b.prism?4:!b.pulse?3:first.card===2&&b.pulse.level<2?3:-1;
      if(card<0||denied(g,id,1,card,i))continue;
      u.card=card;u.rank=total+(HEALTH-b.hp)*.3+12/Math.max(1,left);
      if(cards[card].period&&progress(first,g.tick)>.52)u.pad=2;
    }
    const pick=paths.sort((x,y)=>y.rank-x.rank)[0];
    if(pick.rank>=0&&random(9)>(level?.hesitate??.37))dispatch(g,orders,id,1,pick.card,pick.i,pick.pad);
  }
}
