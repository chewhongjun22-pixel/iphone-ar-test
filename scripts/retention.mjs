// Run using node --expose-gc scripts/retention.mjs. Six hours of virtual time
// compressed into a deterministic test. Compare retained JS heap after each
// round with the ordinary, unforced, wall-clock log in endurance.mjs.
import { Arena } from '../server/arena.mjs';
import { ShowPilot } from './airshow.mjs';
import { strict as assert } from 'node:assert';

if (!globalThis.gc) throw new Error('Run with the Node --expose-gc flag');
let now=0, deliveries=0;
const arena=new Arena({key:'fixture',clock:()=>now});
function connect(join) {
  const peer={
    write(data){
      const bytes=data[1]===126?4:data[1]===127?10:2;
      this.last=JSON.parse(data.subarray(bytes));
      assert.notEqual(this.last.type,'error',this.last.message);
      if(this.last.type==='state')deliveries++;
    },
    send(m){this.onActivity();this.onMessage(m)},
    ping(){this.onActivity()},
    close(){this.onLeave()},
    fail(msg){throw new Error(msg)}
  };
  arena.connect(peer);peer.send(join);
  return peer;
}
const room='CHECK',observer={type:'join',room,role:'observer'};
const desk=connect({...observer,key:'fixture'}),screen=connect(observer);
const pilots=Array.from({length:12},(_,i)=>{
  const bot=new ShowPilot(i),peer=connect(bot.join(room));
  bot.read(peer.last);
  return {bot,peer};
});
const send=(op,extra={})=>desk.send({type:'cmd',op,...extra});
const heap=[];
let totalTags=0,totalOrders=0;
for(let round=1;round<=36;round++) {
  send('start');
  for(let tick=1;tick<=6000;tick++){
    now+=100;
    if(tick===500)pilots[2].peer.send({type:'report'});
    if(tick===510)send('ackReport',{reportId:desk.last.reports[0].id});
    if(tick===1200||tick===3000) {
      const pilot=pilots[tick===1200?0:3];
      const dest=pilot.bot.pos.x>0?[-602,330,-132]:[360,330,-270];
      send('order',{unitId:pilot.bot.id,p:dest,text:'Skyline view'});
    }
    for(const {peer,bot} of pilots)peer.send(bot.step(.1));
    arena.tick();
    const state=desk.last;
    assert.equal(state.players.length,12);
    assert.equal(state.players.filter(p=>p.it).length,1);
    assert.equal(state.round.score,screen.last.round.score);
    for(const {peer,bot} of pilots){
      const ack=bot.read(peer.last);
      if(ack)peer.send(ack);
    }
  }
  const result=desk.last.round;
  assert.equal(result.phase,'debrief');
  const arrivals=result.table.reduce((sum,item)=>sum+item.orders,0);
  const tags=result.table.reduce((sum,item)=>sum+item.catches,0);
  assert.equal(arrivals,2);
  assert.equal(result.score,25*arrivals+100*tags);
  totalOrders+=arrivals;totalTags+=tags;
  send('reset');
  const active=arena.rooms.get(room).round;
  assert.equal(active.scores.size+active.cooldowns.size+active.orders.length+active.reports.length,0);
  assert.ok(active.log.length<=12);
  assert.equal(arena.sessions.size,14);
  assert.equal(arena.tickets.size,0);
  globalThis.gc();
  heap.push(Number((process.memoryUsage().heapUsed/1048576).toFixed(2)));
}
arena.close();
assert.equal(arena.sessions.size+arena.tickets.size+arena.rooms.size,0);
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
const byHour=Array.from({length:6},(_,i)=>median(heap.slice(i*6,i*6+6)));
console.log(JSON.stringify({status:'passed',mode:'accelerated simulation with forced garbage collection after every round',
  virtualSeconds:now/1000,rounds:36,totalOrders,totalTags,deliveredStates:deliveries,
  heapMiB:heap,hourMedianMiB:byHour,remainingRooms:arena.rooms.size,remainingSessions:arena.sessions.size},null,2));
