// Run an actual WebSocket round in an isolated room. All objectives and
// delays use real time. Every player should receive an identical outcome.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {starter} from './client/city.js';
import {autoCourse,streetPath} from './client/flags.js';
import {Room,newCode} from './client/room.js';

const root=process.argv[2]||'http://127.0.0.1:8857',city=starter(Number(process.argv[3]||4));
globalThis.location=new URL('/sims/',root);
globalThis.sessionStorage={getItem(){return null},setItem(){},removeItem(){}};
const code=newCode(),clients=new Set();
let host,guest;
const all=fn=>[...clients].every(p=>p.frame&&fn(p.frame));
async function until(msg,check,max=13000){
  const end=Date.now()+max;
  while(Date.now()<end){
    for(const c of clients)if(c.failure)throw Error(c.failure);
    if(check())return;
    await wait(50);
  }
  const g=host?.frame?.game;
  throw Error(msg+' '+JSON.stringify([g?.phase,g?.marks,g?.wait,g?.events,[...clients].map(c=>c.errors)]));
}
async function enter(options){
  const c={errors:[],act(a){this.socket.act(a)}};
  clients.add(c);
  c.socket=new Room(code,options,{frame:f=>c.frame=f,error:e=>c.errors.push(e),status(){},fail:e=>c.failure=e});
  await until('Waiting for room',()=>!!c.frame);
  c.id=c.socket.id;return c;
}
async function denied(player,action,pattern){
  player.act(action);
  await until('Expected rejected command',()=>player.errors.length);
  assert.match(player.errors.shift(),pattern);
}
function drop(client){clients.delete(client);client.socket.stop();return client.socket.token}
const agree=()=>all(f=>JSON.stringify(f.game)===JSON.stringify(host.frame.game));
try{
  host=await enter({create:true,city});
  guest=await enter({name:'Kai'});
  const extra=await enter({name:'Jun'});
  const c=autoCourse(city.cells),seats=[host.id,guest.id];
  const run=()=>({type:'start',mode:'crossing',pace:'easy',rev:host.frame.rev,seats});
  host.act({type:'crossingCourse',course:c,rev:host.frame.rev});
  await until('Course',()=>all(f=>f.city.crossing?.join()===c.join()));
  host.act(run());
  await until('Start',()=>all(f=>f.game?.phase==='live'));
  const {round}=host.frame.game;
  const move=i=>({type:'runTo',i,round});
  const path=streetPath(city.cells,c[0],c[2]);
  const pad={type:'tile',round,kind:'gate',i:path[2]};
  host.act(move(c[2]));guest.act(pad);
  await until('Both roles',()=>all(f=>f.game.route.at(-1)===c[2]&&f.game.pads[0]?.kind==='gate'));
  await denied(extra,move(c[4]),/runner/);
  await denied(extra,pad,/defender/);
  await denied(guest,move(c[4]),/runner/);
  await denied(host,pad,/defender/);
  await until('Gate closing',()=>all(f=>f.game.wait?.kind==='gate'));
  host.act({type:'pass',round});
  await until('Pass',()=>all(f=>f.game.skips===1&&!f.game.wait));
  guest.act({...pad,kind:'ice',i:path[4]});
  await until('Freeze',()=>all(f=>f.game.wait?.kind==='ice'));
  const saved=drop(guest);
  await until('Auto-pause',()=>all(f=>f.game.phase==='paused'));
  const stopped=host.frame.game.ms;
  await denied(host,{type:'resume'},/rejoin/);
  guest=await enter({resume:saved});
  assert.equal(guest.id,seats[1]);assert.equal(guest.frame.game.ms,stopped);
  host.act({type:'resume'});
  await until('Resume',()=>all(f=>f.game.phase==='live'));
  host.act({type:'pass',round});
  await until('Checkpoint B',()=>all(f=>f.game.marks.includes(2)&&f.game.skips===2));
  for(const name of ['Lin','Rae','Dan'])await enter({name});
  await until('Four observers',()=>all(f=>f.people.length===6));
  console.log(city.name,'· two active roles, four observers, permission checks, Gate, Freeze, passes and reconnect passed.');
  host.act(move(c[1]));
  await until('Heading to A',()=>all(f=>f.game.route.at(-1)===c[1]));
  const hToken=drop(host);
  await until('Director left',()=>all(f=>f.game.phase==='paused'));
  host=await enter({resume:hToken});
  host.act({type:'resume'});
  await until('Two checkpoints',()=>all(f=>f.game.marks.length===2),18000);
  host.act(move(c[4]));
  await until('Finish',()=>all(f=>f.game.phase==='ended'),19000);
  assert.ok(agree());const g=host.frame.game;
  assert.equal(g.winner,0);assert.deepEqual(g.marks,[2,1]);assert.equal(g.route[0],c[4]);
  console.log('Six clients agree · runner reached exit in',g.ms-3000,'ms.');
  host.act({...run(),seats:seats.slice().reverse()});
  await until('Switch roles',()=>all(f=>f.game.seats[1]===host.id));
  await denied(guest,move(c[1]),/current crossing/);
  const replay=host.frame.game.round;
  guest.act({...move(c[1]),round:replay});
  await until('Former defender is running',()=>all(f=>f.game.route.at(-1)===c[1]));
  host.act({type:'pause'});
  await until('Pause',()=>all(f=>f.game.phase==='paused'));
  host.act({type:'runSeats',round:replay,seats:[extra.id,guest.id]});
  await until('Change roles',()=>all(f=>f.game.seats[0]===extra.id));
  host.act({type:'end'});
  await until('Ended',()=>all(f=>f.game.phase==='ended'&&f.game.winner===null));
  host.act({type:'edit'});await until('Back to town',()=>all(f=>!f.game));
  for(const c of clients){assert.deepEqual(c.errors,[]);assert.ok(!JSON.stringify(c.frame).includes(c.socket.token))}
  console.log('PASS · director recovery, rematch, stale command rejection, role changes and return to editor.');
}finally{
  for(const c of clients)c.socket.stop(true);
  await wait(250);
}
