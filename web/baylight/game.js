// The same fixed-step rules power the Worker, offline practice and C3 replay.
// All positions are fractions of three fictional light paths.
export const STEP=100, WAVE=240, LAST=3*WAVE, CAP=1000, HEALTH=5;
export const names=['Pearl','Bloom','Crown'];
export const sides=['Attack','Defence'];
export const waves=['First light','Rising tide','Final rush'];
export const bots=['Kite','Echo'];
export const cards=[
  {name:'Dart',cost:2,hp:3,time:40,points:1,hint:'Fast · 1 point',info:'A fast light drone. Takes three pulses to stop.'},
  {name:'Swarm',cost:4,hp:1,time:54,points:1,hint:'4 drones',info:'Four small drones in a row. Each arrival takes one light.'},
  {name:'Atlas',cost:5,hp:9,time:73,points:3,hint:'Heavy · 3 points',info:'Slow and bright. Carries three points in a nine-layer shell.'},
  {name:'Pulse',cost:3,key:'pulse',period:[12,7],life:80,hint:'Single · 8s',info:'Build a tower that tags one drone at a time. Tap again for a faster level 2 tower.'},
  {name:'Prism',cost:4,key:'prism',period:[28,18],life:110,hint:'Group · 11s',info:'A prism sends a wave through the whole lane. Upgrade it once for faster waves.'},
  {name:'Shield',cost:2,key:'shield',life:55,hint:'Block 3 points',info:'A temporary umbrella catches three light points. Lasts 5.5 seconds and recharges in 11 seconds.'}
];
export const wave=t=>Math.min(2,Math.floor(t/WAVE));
export function state(){
  return {tick:0,charge:[700,700],lanes:names.map(()=>({hp:HEALTH,pulse:null,prism:null,shield:null,shieldAt:0})),
    drones:[],stats:{},score:{sent:0,stopped:0,saved:0,landed:0,claimed:0},next:{},
    events:[],effects:[],serial:0,winner:null,reason:''};
}
const record=(g,id)=>g.stats[id]??={plays:0,points:0,flips:0,stops:0};
export const progress=(d,t)=>Math.max(0,Math.min(1,(t-d.start)/(d.end-d.start)));
function note(g,lane,team,actor,text,key){
  g.events.unshift({id:++g.serial,t:g.tick,lane,team,actor,text,key});
  g.events.length=Math.min(g.events.length,12);
}
function effect(g,lane,kind,pos,amount=1){
  g.effects.push({id:++g.serial,t:g.tick,lane,kind,pos,amount});
}
function finish(g,team,reason){
  g.winner=team;g.reason=reason;
  note(g,-1,team,'',reason,'end');
}
export function denied(g,id,team,card,lane){
  if(g.winner!==null)return 'This round has ended.';
  if(!Number.isInteger(lane)||lane<0||lane>2||!Number.isInteger(card)||!cards[card])return 'Choose a lane and a card.';
  if(Math.floor(card/3)!==team)return 'Choose a card for your team.';
  const b=g.lanes[lane],c=cards[card];
  if(!b.hp)return 'Beacon flipped. Choose another lane.';
  if(team===0&&g.tick>=LAST)return 'All drones are in flight.';
  if(g.next[id]>g.tick)return 'Recharging…';
  if(card===5&&b.shieldAt>g.tick)return 'Shield is recharging.';
  if(c.period&&b[c.key]?.level===2&&b[c.key].until-g.tick>25)return 'Tower at level 2.';
  if(g.charge[team]<c.cost*100)return 'Waiting for team charge.';
  return '';
}
export function play(g,id,team,card,lane){
  const error=denied(g,id,team,card,lane);
  if(error)return error;
  const c=cards[card],b=g.lanes[lane],t=g.tick;
  g.charge[team]-=100*c.cost;
  g.next[id]=t+10;
  record(g,id).plays++;
  let text;
  if(team===0){
    const count=card===1?4:1;
    for(let k=0;k<count;k++){
      const start=t+k*4;
      g.drones.push({id:++g.serial,lane,card,owner:id,hp:c.hp,start,end:start+c.time});
    }
    g.score.sent+=count;
    text='Sent '+c.name;
    effect(g,lane,'launch',0);
  }else if(c.period){
    const old=b[c.key];
    const level=old?2:1;
    b[c.key]={until:t+c.life,owner:id,level,next:Math.min(old?.next??Infinity,t+10)};
    text=(!old?'Built ':old.level===1?'Upgraded ':'Renewed ')+c.name;
    effect(g,lane,c.key+'Up',.54);
  }else{
    b.shield={until:t+c.life,owner:id,left:3};
    b.shieldAt=t+110;
    text='Raised a shield';
    effect(g,lane,'shield',.99);
  }
  note(g,lane,team,id,text,'play');
  return '';
}
function catchDrone(g,d,id){
  d.hp--;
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
    b.pulse=b.prism=b.shield=null;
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
    note(g,-1,-1,'',t===LAST?'Last drones in flight':waves[wave(t)]+' · faster charge','wave');
  }
  g.effects=g.effects.filter(e=>e.t+12>t);
  g.drones.sort((a,b)=>a.end-b.end||a.id-b.id);
  for(let lane=0;lane<3;lane++){
    const b=g.lanes[lane];
    if(!b.hp)continue;
    for(const key of ['shield','pulse','prism']){
      const tower=b[key];
      if(!tower)continue;
      if(tower.until<=t){b[key]=null;continue}
      if(key==='shield'||tower.next>t)continue;
      let touched=0,saved=0;
      for(const d of g.drones){
        if(d.lane!==lane||!d.hp||progress(d,t)<.12)continue;
        if(catchDrone(g,d,tower.owner))saved++;
        if(!touched)effect(g,lane,key,progress(d,t));
        touched++;
        if(key==='pulse')break;
      }
      if(touched)tower.next=t+cards[key==='pulse'?3:4].period[tower.level-1];
      if(saved)note(g,lane,1,tower.owner,(key==='pulse'?'Pulse':'Prism')+' caught '+saved,'catch');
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
      const [,id,card,lane]=orders[i++];
      play(g,id,Math.floor(card/3),card,lane);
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
    if(['flip','save','catch','hit'].includes(e.key))moments.push(e);
  });
  const chosen=[];
  const pick=e=>{if(e&&!chosen.some(u=>Math.abs(u.t-e.t)<12&&u.lane===e.lane))chosen.push(e)};
  for(const e of moments.filter(e=>e.key==='flip'))pick(e);
  pick(moments.findLast(e=>e.key==='save'||e.key==='catch'));
  pick(moments.find(e=>e.key==='catch'&&/[234]/.test(e.text)));
  pick(moments.find(e=>e.key==='hit'));
  pick(moments.at(-1));
  return chosen.sort((a,b)=>b.t-a.t).slice(0,5);
}
export function dispatch(g,orders,id,team,card,lane){
  const err=play(g,id,team,card,lane);
  if(!err)orders.push([g.tick,id,card,lane]);
  return err;
}

// Agents use the same visible lane state, cooldowns and shared charge as players.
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
  const usable=g.lanes.map((b,i)=>({b,i})).filter(x=>x.b.hp);
  if(team===0){
    if(g.tick>=LAST)return;
    const cost=g.charge[0]/100;
    if(cost<2||cost<4&&random(0)>.10&&LAST-g.tick>20)return;
    for(const u of usable){
      const {b,i}=u;
      u.rank=(HEALTH-b.hp)*.25-(b.pulse?.level||0)-(b.prism?.level||0)-
        (b.shield?.left||0)*.3-g.drones.filter(d=>d.lane===i).length*.25+random(i+3)*2.7;
    }
    const {b,i}=usable.sort((x,y)=>y.rank-x.rank)[0];
    const card=cost>=5&&(b.prism||random(7)<.5)?2:cost>=4&&(b.pulse||random(8)<.58)?1:0;
    dispatch(g,orders,id,0,card,i);
  }else{
    for(const u of usable){
      const {b,i}=u;
      const list=g.drones.filter(d=>d.lane===i&&d.start<=g.tick);
      const first=list[0];
      if(!first){u.rank=-1;continue}
      const left=first.end-g.tick;
      u.rank=list.reduce((s,d)=>s+cards[d.card].points,0)+(HEALTH-b.hp)*.3+12/Math.max(1,left);
      u.card=left<=15&&b.shieldAt<=g.tick?5:list.length>=2&&!b.prism?4:!b.pulse?3:
        first.card===2&&b.pulse.level<2?3:-1;
      if(b.shield&&b.shield.until>=first.end&&list.length<=1)u.card=-1;
      if(u.card<0||denied(g,id,1,u.card,i))u.rank=-1;
    }
    const pick=usable.sort((x,y)=>y.rank-x.rank)[0];
    if(pick.rank>=0&&random(9)>.72)dispatch(g,orders,id,1,pick.card,pick.i);
  }
}
