// All times on the strip are milliseconds from the room's start. Wall clocks
// on different phones are never compared. A viewer only seeks their own copy.
export const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
export function stamp(ms,digits=0){
  const unit=10**(3-digits),round=digits?Math.round:Math.floor;
  const value=round(Math.max(ms,0)/unit)*unit;
  const time=Math.floor(value/60000)+':'+String(Math.floor(value/1000)%60).padStart(2,'0');
  return digits?time+'.'+String(value%1000).padStart(3,'0').slice(0,digits):time;
}

// The selected window follows the head until the user inspects an earlier
// moment. Freeze its domain throughout a drag, even across new arrivals.
export function timeWindow(end,span,cursor=null){
  if(!span)return {from:0,to:Math.max(1000,end)};
  const to=cursor==null?end:Math.min(end,cursor+span/2);
  return {from:Math.max(0,to-span),to:Math.max(span,to)};
}

export function interval(from,to,width){
  const step=[1000,2000,5000,10000,15000,30000,60000,120000].find(s=>s*width/(to-from)>=64)||120000;
  const ticks=[];
  for(let ms=Math.ceil(from/step)*step;ms<to;ms+=step)ticks.push(ms);
  return ticks;
}

export function buckets(times,from,to,width){
  const duration=to-from;
  const size=[250,500,1000,2000,5000,10000,15000].find(s=>s*width/duration>=8)||30000;
  const counts=Array(Math.ceil(duration/size)).fill(0);
  for(const t of times)if(t>=from&&t<=to)counts[Math.min(counts.length-1,Math.floor((t-from)/size))]++;
  return {counts,size,max:Math.max(0,...counts)};
}

// Coalesce only marks that would touch. The list keeps every event, even
// when several actions came in at exactly the same time.
export function clusters(events,from,to,width){
  const groups=[];
  for(const event of events){
    if(event.at<from||event.at>to)continue;
    const x=(event.at-from)*width/(to-from),last=groups.at(-1);
    if(last&&x-last.x<15)last.items.push(event);
    else groups.push({x,items:[event]});
  }
  return groups;
}

// Lower bound, not the previous snapshot. A split lies between two frames
// and the viewer expects to see the gate cleared when selecting that split.
export function frameIndex(times,ms){
  let lo=0,hi=times.length-1;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(times[mid]<ms)lo=mid+1;
    else hi=mid;
  }
  return hi;
}

export const raceKey=[
  ['dot','Gate crossed'],['diamond','Finish'],['square','Did not finish']
];
const neutral='#a4b5c2';
const firstFrame=ms=>ms==null?null:ms<500?0:ms;
export function raceHistory(state,frames,gates,colors){
  const final=state.phase==='results',live=state.phase==='racing';
  const end=live||final?Math.max(0,(final?state.endAt:state.now)-state.startAt):0;
  const sorted=[...state.players].sort((a,b)=>a.seat-b.seat);
  const lanes=[],events=[];
  for(const p of sorted){
    const row=lanes.length,color=colors[p.seat];
    const until=p.finish??p.retiredAt??end;
    lanes.push({name:p.name,color,until});
    p.splits.forEach((at,i)=>{
      const done=p.finish!=null&&i===gates.length-1;
      const text=done?'Finish · '+stamp(at,2):'Gate '+(i+1)+' · '+gates[i].name;
      const short=done?stamp(at,2):'G'+(i+1);
      events.push({id:p.id+'-'+i,row,at,color,shape:done?'diamond':'dot',pilot:p.id,
        short,title:p.name+' · '+(done?'Finish':text),label:done?text:short+' · '+gates[i].name});
    });
    if(p.dnf&&(final||p.retiredAt!=null))events.push({id:p.id+'-dnf',row,at:until,shape:'square',color:neutral,
      pilot:p.id,short:'DNF',label:'DNF',title:p.name+' · Did not finish'});
  }
  events.sort((a,b)=>a.at-b.at||a.row-b.row);
  const samples=frames.map(s=>clamp(s.now-s.startAt,0,end));
  return {end,live,final,events,lanes,key:raceKey,activity:'Tracks',unit:'frames',
    subject:sorted.length+(sorted.length===1?' pilot':' pilots'),
    samples,first:firstFrame(samples[0]),
    empty:lanes.length?'Gate times appear when pilots start flying.':'Waiting for pilots'};
}

const orange='#ffa560',blue='#5cddeb',gold='#ffcf6c',white='#ebf3fb';
export const bayKey=[
  ['dot','Play'],['diamond','Hit or save'],['square','Stage or beacon changed'],['flag','Round event']
];

// The live feed is a rolling tail. Keep one game per observed tick, and
// replace the provisional log with the deterministic replay at results.
// This also recovers events from before a late spectator joined.
export class BayHistory {
  constructor({step,replay,describe}){
    this.step=step;
    this.replay=replay;
    this.describe=describe;
    this.clear();
  }
  clear(){
    this.key=null;this.frames=[];this.times=[];this.seen=new Map();this.complete=false;
  }
  record(s){
    const key=[s.map,s.heat,s.startAt].join('/');
    if(this.key!==key){this.clear();this.key=key}
    const g=s.game,ms=g.tick*this.step,final=s.phase==='results';
    if(final&&s.orders&&!this.complete){
      this.seen.clear();
      this.replay(s.orders,g.tick,e=>this.seen.set(e.id,e),s.map,g.lanes[0].gusts);
      this.complete=true;
      this.frames=[];this.times=[];
    }
    if(!this.complete&&s.phase==='playing'){
      if(this.times.at(-1)===ms)this.frames[this.frames.length-1]=g;
      else {this.frames.push(g);this.times.push(ms)}
      for(const e of g.events)this.seen.set(e.id,e);
    }
    const show=s.map==='marina';
    const lanes=[
      {name:show?'Storm':'Attack',color:orange},{name:show?'Keepers':'Defence',color:blue},
      {name:show?'Stage':'Beacons',color:gold},{name:'Round',color:white}
    ];
    const events=[...this.seen.values()].sort((a,b)=>a.id-b.id).map(e=>{
      const action=e.key==='play',round=e.key==='wave'||e.key==='gust'||e.key==='end';
      const row=action?e.team:round?3:2;
      const color=e.team===0?orange:e.team===1?blue:e.key==='gust'?gold:white;
      const shape=action?'dot':round?'flag':e.key==='flip'?'square':'diamond';
      const title=this.describe(s,e),label=e.text.split(' · ')[0];
      return {id:e.id,at:e.t*this.step,row,title,label,short:label,lane:e.lane,shape,color};
    });
    return {end:ms,live:s.phase==='playing',final,lanes,events,key:bayKey,
      first:this.complete?0:firstFrame(this.times[0]),
      activity:'Activity',unit:'events',samples:events.map(e=>e.at),
      subject:show?'Last Light':'Kestrel Reach',empty:'Plays appear when the round starts.'};
  }
  at(ms){
    return this.frames[frameIndex(this.times,ms)];
  }
}
