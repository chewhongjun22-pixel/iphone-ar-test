// Real room smoke test. Creates and then closes one independent six-seat room.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {starter,at} from './client/city.js';
import {autoCourse,driver,dest} from './client/flags.js';
import {Room,newCode} from './client/room.js';

const code=newCode(),root=process.argv[2]||'http://127.0.0.1:8857';
globalThis.location=new URL('/sims/',root);
globalThis.sessionStorage={getItem(){return null},setItem(){},removeItem(){}};
const participants=[];
let host;
const all=fn=>participants.every(p=>p.frame&&fn(p.frame));
async function until(name,fn,limit=10000){
  const deadline=Date.now()+limit;
  while(Date.now()<deadline){
    const bad=participants.find(p=>p.fatal);
    if(bad)throw Error(name+' · '+bad.fatal);
    if(fn())return;
    await wait(45);
  }
  throw Error('Timeout · '+name+' · '+JSON.stringify(participants.map(p=>[p.frame?.rev,p.frame?.game?.phase,p.errors])));
}
async function seat(options){
  const p={errors:[],act(a){p.room.act(a)}};
  p.room=new Room(code,options,{status(){},error:m=>p.errors.push(m),fail:m=>p.fatal=m,frame:f=>{p.frame=f}});
  participants.push(p);await until('welcome',()=>!!p.frame);
  p.id=p.room.id;return p;
}
function disconnect(p){
  p.room.stop();participants.splice(participants.indexOf(p),1);
}
async function rejected(p,action,phrase){
  p.act(action);await until('permission check',()=>p.errors.length);
  assert.match(p.errors.shift(),phrase);
}
const consensus=()=>all(f=>JSON.stringify(f.game)===JSON.stringify(host.frame.game));
const duration=60;
const layout=Number(process.argv[3]||4);
const city=starter(layout),course=autoCourse(city.cells);
try{
  host=await seat({create:true,city});
  const players=[];
  for(const name of ['Blue','Teal','Rose','Dawn'])players.push(await seat({name}));
  await until('lobby',()=>all(f=>f.people.length===5));
  const courseCopy=course.slice();
  courseCopy[1]=layout===4?at(8,4):at(10,3);
  host.act({type:'course',rev:host.frame.rev,course:courseCopy});
  await until('layout shared',()=>all(f=>f.city.course?.[1]===courseCopy[1]));
  const seats=[host.id,players[0].id,players[1].id,players[2].id,players[3].id,null];
  host.act({type:'start',mode:'flags',rev:host.frame.rev,duration,seats});
  await until('started',()=>all(f=>f.game?.phase==='live'));
  const {round}=host.frame.game;
  const action=(unit,i)=>({type:'move',round,unit,i});
  assert.equal(driver(host.frame.game.seats,5),players[2].id);
  players.push(await seat({name:'Flint'}));
  await until('late player',()=>all(f=>f.game.seats[5]===players[4].id));
  seats[5]=players[4].id;
  await rejected(host,action(4,course[3]),/unit you/);
  await rejected(players[0],action(2,course[3]),/unit you/);
  await rejected(players[1],{type:'pause'},/director/);
  await rejected(players[3],{type:'rally',round,unit:4},/flag/);
  host.act({type:'pause'});await until('paused',()=>all(f=>f.game.phase==='paused'));
  await rejected(players[4],action(5,course[3]),/resume/);
  const paused=host.frame.game.ms;
  const previous=players[0];disconnect(previous);
  await until('vacated',()=>all(f=>f.people.length===5&&!f.game.seats[1]));
  players[0]=await seat({resume:previous.room.token});
  await until('rejoin',()=>all(f=>f.game.seats[1]===players[0].id));
  assert.equal(players[0].id,previous.id);
  const swaps=[seats[2],seats[1],seats[0],...seats.slice(3)];
  host.act({type:'roles',round,seats:swaps});
  await until('swapped',()=>all(f=>f.game.seats[2]===host.id));
  await rejected(players[4],{type:'roles',round,seats},/director/);
  host.act({type:'roles',round,seats});
  await until('restored',()=>all(f=>f.game.seats[0]===host.id));
  assert.ok(all(f=>f.game.ms===paused));
  assert.ok(consensus());
  console.log(city.name,'· Late join, permissions, host pause, reassignment, player reconnect passed.');
  host.act({type:'resume'});await until('resumed',()=>all(f=>f.game.phase==='live'));
  const units=[host,...players];
  const posts=host.frame.game.posts.map(p=>p.i);
  const marks=[posts[0],posts[1],posts[2],posts[2],posts[2],posts[2]];
  for(const [id,p] of units.entries())p.act(action(id,marks[id]));
  await until('six moves',()=>all(f=>f.game.units.every(u=>u.orders===1&&dest(u)===marks[u.id])));
  await wait(420);
  players[1].act(action(2,posts[0]));
  await until('redirect',()=>all(f=>f.game.units[2].orders===2));
  // When the director reloads, play waits for an explicit resume.
  const old=host;disconnect(host);
  await until('director disconnected',()=>all(f=>f.game.phase==='paused'));
  host=await seat({resume:old.room.token});
  await until('director restored',()=>all(f=>f.people.length===6&&f.game.seats[0]===host.id));
  host.act({type:'resume'});await until('restarted',()=>all(f=>f.game.phase==='live'));
  await until('arrived',()=>all(f=>f.game.posts[0].votes[0]>0));
  players[1].act({type:'rally',unit:2,round});
  await until('rally',()=>all(f=>f.game.units[2].boosts===1));
  console.log('Six simultaneous orders, mid-trip change, director recovery and Rally passed.');
  await until('win',()=>all(f=>f.game.phase==='ended'),70000);
  assert.ok(consensus());
  const g=host.frame.game;
  assert.equal(g.winner,0);assert.equal(g.bank,g.goal);
  assert.deepEqual(g.seats,seats);
  assert.ok(g.units.every(u=>u.orders>0));
  for(const p of participants){assert.deepEqual(p.errors,[]);assert.ok(!JSON.stringify(p.frame).includes(p.room.token))}
  console.log('All six views agree ·',g.bank/1000,'s held,',g.ms,'ms played,',g.log.length,'flag changes.');
  host.act({type:'start',mode:'flags',seats:[...seats.slice(3),...seats.slice(0,3)],duration,rev:host.frame.rev});
  await until('rematch',()=>all(f=>f.game.phase==='live'&&f.game.seats[3]===host.id));
  await rejected(players[4],action(2,posts[1]),/round/);
  host.act({type:'end'});await until('stopped',()=>all(f=>f.game.phase==='ended'&&f.game.winner===null));
  host.act({type:'edit'});await until('back in town',()=>all(f=>!f.game));
  assert.deepEqual(host.frame.city.course,courseCopy);
  console.log('PASS · swapped teams, rejected prior-round command, edited custom town again.');
}finally{
  for(const p of participants)p.room.stop(true);
  await wait(200);
}
