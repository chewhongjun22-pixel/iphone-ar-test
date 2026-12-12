// Four local virtual students. This module never opens a network connection.
// Rehearsal assignments and points use the shared room rules. The two tag
// players first separate, then cruise in opposite directions over open water.
const near = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
function move(p,goal,dt,cruise) {
  const dx=goal.x-p.x, dz=goal.z-p.z, d=Math.hypot(dx,dz);
  // Cross the towers above their rooflines before descending to the marker.
  const transit=cruise && d>2;
  const h=transit?325:goal.y;
  const k=transit&&p.y<324?0:Math.min(1,dt*45/(d||1));
  p.x+=dx*k; p.z+=dz*k;
  p.y+=Math.max(-dt*30,Math.min(dt*30,h-p.y));
  if(d>0.01) {
    const a=Math.atan2(-dx,-dz)-p.yaw;
    p.yaw+=Math.max(-2.3*dt,Math.min(2.3*dt,Math.atan2(Math.sin(a),Math.cos(a))));
  }
}
export class Rehearsal {
  constructor(round,routes) {
    this.round=round;
    this.routes=routes;
    this.time=0;
    this.next=4;
    this.apart=false;
    this.events=[];
    this.pilots=['Orchid','Kite','Comet','Nova'].map((name,i)=>({
      name,id:'d'+i,mission:['explore','tag','delivery','tag'][i],
      x:[-245,-280,-315,-280][i], y:[125,133,142,133][i], z:[80,0,115,-306][i],
      score:0,stage:0,it:i===1,yaw:0
    }));
    this.hover=new Map();
    this.transit=new Set();
  }
  step(dt=0.1) {
    const {pilots,round}=this;
    this.time+=dt;
    for(const p of pilots) {
      const o=round.orders.find(o=>o.unitId===p.id);
      if(o) {
        if(!o.ack) round.handle(p.id,{type:'ack',orderId:o.id},pilots);
        move(p,o,dt,true);
        this.hover.delete(p.id);
        this.transit.add(p.id);
        continue;
      }
      if(p.mission==='tag') {
        const a=this.time*0.13;
        const goal={x:-280+Math.sin(a)*150,y:133+14*Math.cos(2*a),z:-153+(p===pilots[1]?1:-1)*Math.cos(a)*153};
        // After an instructor detour, return to the water at cruise height.
        if(this.transit.has(p.id)) {
          if(Math.hypot(p.x+280,p.z+153)>165)move(p,{x:-280,y:325,z:-153},dt,true);
          else this.transit.delete(p.id);
        } else move(p,goal,dt,false);
      } else {
        const course=this.routes[p.mission];
        if(p.stage>=course.length) p.stage=p.score=0;
        const goal=course[p.stage];
        move(p,goal,dt,true);
        const held=near(p,goal)<1?(this.hover.get(p.id)||0)+dt:0;
        this.hover.set(p.id,held);
        if(held>=goal.hold) {
          p.stage++;
          p.score+=goal.points;
          this.hover.delete(p.id);
        }
      }
    }
    const pair=[pilots[1],pilots[3]];
    if(near(...pair)>45) this.apart=true;
    else if(this.apart && this.time>=this.next) {
      const chaser=pair.find(p=>p.it),runner=pair.find(p=>!p.it);
      chaser.score+=100; chaser.it=false; runner.it=true;
      this.apart=false; this.next=this.time+4;
      this.events.unshift({id:'demo'+this.time,text:chaser.name+' tagged '+runner.name+' · +100'});
      this.events.length=Math.min(this.events.length,6);
    }
    for(const p of pair) p.cooldown=Math.max(0,Math.ceil(this.next-this.time));
    round.step(dt,pilots);
    return {players:pilots,events:this.events,...round.snapshot()};
  }
}
