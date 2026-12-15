// Fixed-step rules for the Worker, offline practice and C3 replay. The
// match uses three abstract light paths, independent of the displayed map.
// Six-card clients cannot render the new unit IDs or replay their orders.
export const PROTOCOL=2;
export const STEP=100, WAVE=240, LAST=3*WAVE, CAP=1000, HEALTH=5, POWER=4;
export const names=['Pearl','Bloom','Crown'];
export const sides=['Attack','Defence'];
export const waves=['First light','Rising tide','Final rush'];
export const bots=['Kite','Echo'];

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
export function state(){
  return {tick:0,charge:[700,700],power:[0,0],
    lanes:names.map(()=>({hp:HEALTH,pulse:null,prism:null,shield:null,shieldAt:0,frost:null,frostAt:0,boost:0})),
    drones:[],stats:{},score:{sent:0,stopped:0,saved:0,landed:0,claimed:0},next:{},
    events:[],effects:[],serial:0,winner:null,reason:''};
}
const record=(g,id)=>g.stats[id]??={plays:0,points:0,flips:0,stops:0};
export const progress=(d,t)=>Math.max(0,Math.min(1,(t-d.start)/(d.end-d.start)));
export const pace=(lane,t)=>lane.frost?.until>t?0:lane.boost>t?2:1;
// Interpolate only the open tick. The shared clock owns every outcome.
export const fraction=(g,d,t)=>progress(d,g.tick+(t-g.tick)*pace(g.lanes[d.lane],g.tick));
function note(g,lane,team,actor,text,key){
  g.events.unshift({id:++g.serial,t:g.tick,lane,team,actor,text,key});
  g.events.length=Math.min(g.events.length,12);
}
function effect(g,lane,kind,pos,amount=1,unit){
  const cue={id:++g.serial,t:g.tick,lane,kind,pos,amount};
  if(unit)cue.unit=unit.id;
  g.effects.push(cue);
}
function finish(g,team,reason){
  g.winner=team;g.reason=reason;
  note(g,-1,team,'',reason,'end');
}
export function denied(g,id,team,card,lane,pad){
  if(g.winner!==null)return 'This round has ended.';
  if(!Number.isInteger(lane)||lane<0||lane>2||!Number.isInteger(card)||!cards[card])return 'Choose a path and a card.';
  const b=g.lanes[lane],c=cards[card];
  if(c.team!==team)return 'Choose a card for your team.';
  if(pad!==undefined&&(!c.period||!Number.isInteger(pad)||pad<0||pad>=pads.length))return 'Choose a tower pad.';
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
    const old=b[c.key],level=old?2:1;
    const slot=towerPad(b,c,pad);
    b[c.key]={until:t+c.life,owner:id,level,pad:slot,next:Math.min(old?.next??Infinity,t+10)};
    text=(!old?'Built ':old.level===1?'Upgraded ':'Renewed ')+c.name;
    effect(g,lane,c.key+'Up',pads[slot]);
  }else if(c.wait){
    b[c.key]={until:t+c.life,owner:id,...(card===5?{left:3}:{})};
    b[c.key+'At']=t+c.wait;
    text=card===5?'Raised a shield':'Froze the path';
    effect(g,lane,c.key,card===5?.99:.5);
  }else{
    let count=0;
    for(const d of g.drones)if(d.lane===lane&&d.start<=t&&catchUnit(g,d,id,3))count++;
    g.drones=g.drones.filter(d=>d.hp>0);
    text=count?'Nova caught '+count:'Nova burst';
    effect(g,lane,'nova',.5,count);
  }
  note(g,lane,team,id,text,'play');
  g.events[0].card=card;
  if(c.period)g.events[0].pad=b[c.key].pad;
  return '';
}
function catchUnit(g,d,id,damage=1){
  d.hp=Math.max(0,d.hp-damage);
  if(d.hp>0)return false;
  const value=cards[d.card].points;
  const r=record(g,id);r.points+=value;r.stops++;
  g.score.saved+=value;g.score.stopped++;
  effect(g,d.lane,'caught',progress(d,g.tick),value);
  return true;
}
function arrive(g,d){
  const b=g.lanes[d.lane],type=cards[d.card];
  let hit=type.points;
  if(b.shield){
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
    note(g,d.lane,0,d.owner,'Flipped the beacon','flip');
    effect(g,d.lane,'flip',1);
    if(g.score.claimed===2)finish(g,0,'Two beacons flipped');
  }else note(g,d.lane,0,d.owner,type.name+' took '+hit,'hit');
}
export function step(g){
  if(g.winner!==null)return;
  const t=++g.tick;
  const gain=[7,9,12][wave(t)];
  for(let i=0;i<2;i++)g.charge[i]=Math.min(CAP,g.charge[i]+gain);
  if(t===WAVE||t===WAVE*2||t===LAST){
    note(g,-1,-1,'',t===LAST?'Last units on the move':waves[wave(t)]+' · faster charge','wave');
  }
  g.effects=g.effects.filter(e=>e.t+12>t);
  // Shift the travel interval by whole ticks. A pause or a speed burst
  // never rewinds a unit and never changes the launch time of queued units.
  for(const d of g.drones){
    if(d.start>=t)continue;
    const shift=1-pace(g.lanes[d.lane],t-1);
    d.start+=shift;d.end+=shift;
  }
  g.drones.sort((a,b)=>a.end-b.end||a.id-b.id);
  for(let lane=0;lane<3;lane++){
    const b=g.lanes[lane];
    if(!b.hp)continue;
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
  if(t>=LAST&&!g.drones.length&&g.winner===null)finish(g,1,(3-g.score.claimed)+' beacons held');
}

// Record only accepted choices. Playback reconstructs the full match from
// any observer's results, including a spectator arriving on the last wave.
export function replay(orders,until,visit){
  const g=state();
  let i=0;
  for(;;){
    while(i<orders.length&&orders[i][0]===g.tick){
      const [,id,card,lane,pad]=orders[i++];
      play(g,id,cards[card].team,card,lane,pad);
    }
    if(visit)for(let j=g.events.length-1;j>=0;j--){
      const event=g.events[j];
      if(event.t===g.tick)visit(event);
    }
    if(g.tick>=until||g.winner!==null)return g;
    step(g);
  }
}
// Derive a short director's cut on the viewer. No extra match history
// needs to be stored or sent over a live connection.
export function highlights(orders,until){
  const moments=[];
  replay(orders,until,e=>{
    if(['flip','save','catch','hit'].includes(e.key)||e.card===9)moments.push(e);
  });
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

// Rivals spend the same charge and bonus as a team of human players.
// Save up for larger units, answer an exposed group or combine two plays.
export function cpu(g,orders,team,seed=1){
  if(g.winner!==null||g.tick<6||g.tick%8!==team*4)return;
  const id='cpu'+team;
  if(g.next[id]>g.tick)return;
  const random=n=>{
    let h=(seed*65537+g.tick*257+n*37)|0;
    h=Math.imul(h^h>>>16,0x7feb352d);
    h=Math.imul(h^h>>>15,0x846ca68b);
    return ((h^h>>>16)>>>0)/4294967296;
  };
  const ready=g.power?.[team]===POWER;
  const paths=g.lanes.map((b,i)=>({b,i,list:g.drones.filter(d=>d.lane===i&&d.start<=g.tick)})).filter(x=>x.b.hp);
  const cost=g.charge[team]/100;
  if(team===0){
    if(g.tick>=LAST)return;
    const rush=paths.find(x=>x.list.some(d=>d.card===2&&progress(d,g.tick)<.67)&&!x.b.frost&&x.b.boost<=g.tick);
    if(rush&&cost>=3&&random(5)<.7){dispatch(g,orders,id,0,6,rush.i);return}
    if(!ready&&(cost<2||cost<5&&random(0)>(cost<3?.12:cost<4?.16:.32)&&LAST-g.tick>20))return;
    for(const u of paths){
      const {b,i,list}=u;
      u.rank=(HEALTH-b.hp)*.24-(b.pulse?.level||0)-(b.prism?.level||0)-
        (b.shield?.left||0)*.3-(b.frost?1:0)-list.length*.21+random(i+3)*2.7;
    }
    const {b,i}=paths.sort((x,y)=>y.rank-x.rank)[0];
    const card=ready?8:cost>=5&&(b.prism||random(7)<.58)?2:cost>=4&&(b.pulse||random(8)<.72)?1:cost>=3&&random(6)<.78?6:0;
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
    if(pick.rank>=0&&random(9)>.37)dispatch(g,orders,id,1,pick.card,pick.i,pick.pad);
  }
}
