// Shared C3 rules for the live relay and the local rehearsal. Route points
// are virtual metres. Authority and socket limits belong to the transport.
export const sites=[
  ['SkyPark',139,240,-2],['Singapore Flyer',322,136,-533],['Supertree Grove',497,110,208],
  ['ArtScience',-29,105,-233],['Esplanade',-426,110,-638],['Merlion Park',-562,80,-316],
  ['Helix Bridge',85,85,-406],['Raffles Place',-938,325,-81],['Bay launch',-245,125,80]
];
const find=(items,id)=>items.find(p=>p.id===id);
const point=(raw)=>raw?.length===3&&Array.from(raw).every(Number.isFinite)&&Math.abs(raw[0])<=1558&&raw[1]>=10&&raw[1]<=380&&Math.abs(raw[2])<=1382;
export class Round {
  constructor(){
    this.id=0; this.log=[];this.orders=[];this.reports=[];this.phase='lobby';this.time=600;
    this.scores=new Map();this.cooldowns=new Map();this.result='';this.score=0;
  }
  note(text,receipt){
    this.log.unshift({id:String(++this.id),text,...receipt});
    if(this.log.length>12)this.log.pop();
  }
  handle(id,m,players){
    const me=find(players,id);
    if(m.type==='report'&&me){
      if(this.reports.find(p=>p.unitId===id))return 'Help request already open';
      this.reports.unshift({id:String(++this.id),unitId:id,text:me.name+' requested help',x:me.x,y:me.y,z:me.z});
      this.reports.length=Math.min(this.reports.length,20);this.note(this.reports[0].text);return;
    }
    if(m.type==='ack'&&me){
      const o=this.orders.find(o=>o.id===m.orderId&&o.unitId===id&&!o.ack);
      if(!o)return 'Assignment expired';
      o.ack=true;this.note(me.name+' accepted '+o.text);return;
    }
    if(m.type!=='cmd')return 'Unknown request';
    const p=find(players,m.unitId);
    switch(m.op){
      case 'start':
        if(this.phase!=='lobby')return 'Reset before starting';
        this.phase='active';this.note('Team challenge started');return;
      case 'pause':
        if(this.phase!=='active')return 'No active round';
        this.phase='paused';this.note('Team scoring paused');return;
      case 'resume':
        if(this.phase!=='paused')return 'Round is not paused';
        this.phase='active';this.note('Team scoring resumed');return;
      case 'end':
        if(this.phase!=='active'&&this.phase!=='paused')return 'No round to end';
        this.finish();return;
      case 'reset':
        if(this.phase!=='debrief')return 'Finish the round before resetting';
        this.phase='lobby';this.scores.clear();this.score=0;this.result='';this.time=600;this.orders=[];this.cooldowns.clear();this.note('Ready for next class');return;
      case 'ackReport':
        if(!find(this.reports,m.reportId))return 'Request already resolved';
        this.reports=this.reports.filter(r=>r.id!==m.reportId);this.note('C3 acknowledged help request');return;
      case 'order':
        if(!p)return 'Select a connected pilot';
        if(this.phase==='debrief'||this.phase==='paused')return 'Resume or reset before assigning';
        if(!point(m.p))return 'Choose a location within the city';
        const [x,y,z]=m.p;
        if(Math.hypot(x-p.x,y-p.y,z-p.z)<50)return 'Choose a point at least 50 m away';
        this.orders=this.orders.filter(o=>o.unitId!==p.id);
        this.orders.push({id:String(++this.id),unitId:p.id,text:String(m.text||'Rally point').slice(0,34),x,y,z,ack:false});
        this.note(p.name+' assigned to '+this.orders.at(-1).text);return;
      case 'clearOrder':
        if(!p)return 'Pilot has left';
        {
          const previous=this.orders.find(o=>o.unitId===p.id);
          if(!previous)return 'Assignment already closed';
          this.orders=this.orders.filter(o=>o!==previous);
          this.note(p.name+' released to mission',{kind:'clear',unitId:p.id,orderId:previous.id});
          return;
        }
      default:return 'Unknown console action';
    }
  }
  finish(){
    this.phase='debrief';this.orders=[];
    this.result=this.score>=600?'Bay challenge cleared':'Challenge ended';
    this.note(this.result+' · '+this.score+' pts');
  }
  step(dt,players){
    const present=new Set(players.map(p=>p.id));
    this.orders=this.orders.filter(o=>present.has(o.unitId));
    this.reports=this.reports.filter(o=>present.has(o.unitId));
    for(const p of players){
      // Only server-confirmed arrival and air tag contribute to the team.
      // Personal exploration and delivery medals are kept on the device.
      if(this.phase==='active'&&!this.scores.has(p.id)&&this.scores.size<128)
        this.scores.set(p.id,{id:p.id,name:p.name,points:0,orders:0,catches:0,prev:p.score});
      const s=this.scores.get(p.id);
      if(s){
        if(this.phase==='active'&&p.mission==='tag'&&p.score>s.prev){
          const delta=p.score-s.prev;s.points+=delta;s.catches+=delta/100;this.score+=delta;
        }
        s.prev=p.score;
      }
      if(this.phase==='paused'||this.phase==='debrief')continue;
      const o=this.orders.find(o=>o.unitId===p.id);
      if(o&&Math.hypot(o.x-p.x,o.y-p.y,o.z-p.z)<=45){
        this.orders=this.orders.filter(x=>x!==o);
        const award=this.phase==='active'&&s;
        if(award){s.orders++;s.points+=25;this.score+=25;}
        this.note(p.name+' reached '+o.text+(award?' · +25':''),{
          kind:'arrival',unitId:p.id,orderId:o.id,place:o.text,points:award?25:0
        });
      }
    }
    if(this.phase==='active'){
      this.time=Math.max(0,this.time-dt);if(this.time<1e-6)this.finish();
    }
  }
  snapshot(){
    return {round:{phase:this.phase,remaining:Math.ceil(this.time),score:this.score,result:this.result,table:this.phase==='debrief'?[...this.scores.values()].sort((a,b)=>b.points-a.points):[]},
      orders:this.orders,reports:this.reports,log:this.log};
  }
}
