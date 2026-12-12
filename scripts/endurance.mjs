// Real-time local soak for the in-memory game engine. No network, file reads
// only from this project. Keep a small rolling log of measurements per minute.
import { Arena } from '../server/arena.mjs';
import { startClock } from '../server/clock.mjs';
import { ShowPilot } from './airshow.mjs';
import { appendFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const minutes=Number(process.argv[2]??360),log=process.argv[3];
if(!Number.isFinite(minutes)||minutes<=0||minutes>360)throw Error('Specify 0–360 minutes');
const report=(stats)=>{
 const row=JSON.stringify({utc:new Date().toISOString(),...stats});
 if(log)appendFileSync(log,row+'\n');else console.log(row);
};
const start=performance.now(), arena=new Arena({key:'test-only'});
let frames=0,latency=0,rounds=0,last=start,minute=-1;
function connection(join){
 const c={write(packet){
    const n=packet[1]===126?4:packet[1]===127?10:2;
    const m=JSON.parse(packet.subarray(n));assert.notEqual(m.type,'error',m.message);
    if(m.type==='state')frames++;
    this.last=m;
   },
   send(m){this.onActivity();this.onMessage(m)},
   ping(){this.onActivity()},close(){this.onLeave()},fail(m){throw Error(m)}};
 arena.connect(c);c.send(join);return c;
}
const desk=connection({type:'join',role:'observer',room:'SOAK',key:'test-only'});
const observer=connection({type:'join',role:'observer',room:'SOAK'});
const bots=Array.from({length:12},(_,i)=>{
 const bot=new ShowPilot(i),peer=connection(bot.join('SOAK'));bot.read(peer.last);return{peer,bot};
});
desk.send({type:'cmd',op:'start'});
function intervalClock(callback){
 const id=setInterval(callback,100);
 return ()=>clearInterval(id);
}
const runClock=process.argv.includes('--interval')?intervalClock:startClock;
const stop=runClock(()=>{
 try{
    const time=performance.now(),dt=Math.min(.5,(time-last)*.001);
    latency=Math.max(latency,time-last-100);last=time;
    for(const {peer,bot} of bots)peer.send(bot.step(dt));
    arena.tick();
    assert.equal(desk.last.players.length,12);assert.equal(observer.last.round.score,desk.last.round.score);
    assert.equal(desk.last.players.filter(p=>p.it).length,1);
    for(const {peer,bot} of bots)bot.read(peer.last);
    if(desk.last.round.phase==='debrief'){
      rounds++;desk.send({type:'cmd',op:'reset'});desk.send({type:'cmd',op:'start'});
    }
    const elapsed=(time-start)/60000, done=elapsed>=minutes;
    if(done||minute!==Math.floor(elapsed)){
       minute=Math.floor(elapsed);
       report({minute,rounds,frames,elapsedMin:+elapsed.toFixed(3),heapMB:+(process.memoryUsage().heapUsed/1048576).toFixed(1),worstTickDelayMs:Math.round(latency),status:done?'passed':'running'});
       latency=0;
    }
    if(done){stop();arena.close()}
 }catch(e){report({status:'failed',reason:e.message,frames,rounds});stop();arena.close();process.exitCode=1}
});
