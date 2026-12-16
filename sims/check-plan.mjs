// A fresh, private test room. The six participants only use public room
// commands. No test clock or privileged endpoints are required.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {starter,block,tasks} from './client/city.js';
import {served,score} from './client/engine.js';
import {newCode,Room} from './client/room.js';

const root=process.argv[2]||'http://127.0.0.1:8857',code=newCode();
const layout=Number(process.argv[3]||6);
assert.ok([4,6,7].includes(layout));
const original=starter(layout);
globalThis.location=new URL('/sims/',root);
// Each virtual player owns a different browser profile.
Object.defineProperty(globalThis,'sessionStorage',{value:{getItem(){return null},setItem(){},removeItem(){}}});
const members=[];
async function until(why,fn,timeout=12000){
  const then=Date.now();
  while(Date.now()-then<timeout){
    for(const p of members)if(p.fatal)throw Error(p.fatal);
    if(fn())return;
    await sleep(55);
  }
  const latest=members[0]?.frame;
  throw Error('Timed out at '+why+' · '+JSON.stringify([latest?.rev,latest?.game?.phase,latest?.game?.calls.map(c=>c.status),members.map(m=>m.errors)]));
}
async function seat(opts){
  const p={errors:[],act(a){p.room.act(a)}};
  members.push(p);
  p.room=new Room(code,opts,{status(){},error:e=>p.errors.push(e),fail:e=>{p.fatal=e},frame:f=>{p.frame=f}});
  await until('welcome',()=>p.frame);
  return p;
}
const all=fn=>members.every(p=>fn(p.frame));
const received=(p,s)=>p.errors.some(e=>e.includes(s));
let host;
try{
  host=await seat({create:true,city:original});
  const players=[];
  for(const name of ['Sage','Birch','River','Rose','Pine'])players.push(await seat({name}));
  await until('roster',()=>all(f=>f.people.length===6));
  const deputy=players[0],id=deputy.room.id;
  const reviewed=f=>f.people.filter(p=>p.reviewed).length;
  deputy.act({type:'review',rev:deputy.frame.rev,crew:''});
  await until('first briefing',()=>all(f=>reviewed(f)===1));
  deputy.act({type:'paint',kind:'r',indices:[0]});
  await until('no permission',()=>received(deputy,'director'));
  host.act({type:'permit',id,planner:true});
  await until('grant',()=>all(f=>f.people.find(p=>p.id===id)?.planner));
  deputy.act({type:'paint',kind:'r',indices:[0]});
  await until('paint',()=>all(f=>f.city.cells[0]==='r'));
  assert.ok(all(f=>reviewed(f)===0),'An edit invalidates old briefing receipts');
  deputy.act({type:'review',rev:deputy.frame.rev-1,crew:''});
  await until('stale briefing rejected',()=>received(deputy,'updated briefing'));
  deputy.act({type:'street',i:0,closed:true,span:0,rev:deputy.frame.rev});
  await until('street closure',()=>all(f=>f.city.cells[0]==='w'));
  host.act({type:'undo'});
  await until('reopen',()=>all(f=>f.city.cells[0]==='r'));
  const i=original.plan.find(s=>original.cells[s.i]==='u').i;
  deputy.act({type:'customise',rev:deputy.frame.rev,i,turn:2,floors:12});
  await until('rotate',()=>all(f=>block(f.city,i).turn===2&&block(f.city,i).floors===12));
  const serials=structuredClone(original.plan);serials[0].window=45;
  deputy.act({type:'plan',rev:deputy.frame.rev,plan:serials});
  await until('shared timings',()=>all(f=>f.city.plan[0].window===45));
  host.act({type:'plan',rev:host.frame.rev-1,plan:[]});
  await until('conflict',()=>received(host,'shared plan'));
  deputy.errors=[];
  deputy.act({type:'start',mode:'plan'});
  await until('director only',()=>received(deputy,'director'));
  host.act({type:'permit',id,planner:false});
  await until('revoke',()=>all(f=>!f.people.find(p=>p.id===id)?.planner));
  deputy.errors=[];deputy.act({type:'paint',kind:'x',indices:[i]});
  await until('permission revoked',()=>received(deputy,'director'));
  deputy.act({type:'review',rev:deputy.frame.rev,crew:''});
  await until('updated briefing',()=>all(f=>reviewed(f)===1));
  const roles=serials.slice(0,5).map(s=>tasks[s.task].crew);
  players.forEach((p,k)=>host.act({type:'assign',id:p.room.id,crew:roles[k]}));
  await until('roles',()=>all(f=>players.every((p,k)=>f.people.find(m=>m.id===p.room.id)?.crew===roles[k])));
  assert.ok(all(f=>reviewed(f)===0),'New team assignment requires another briefing');
  players.forEach((p,k)=>p.act({type:'review',rev:p.frame.rev,crew:roles[k]}));
  await until('briefed',()=>all(f=>reviewed(f)===5));
  console.log(original.name,'· five seats, planning, detour, height, conflict, assignment and briefing passed');
  host.act({type:'start',mode:'plan'});
  await until('run',()=>all(f=>f.game?.phase==='live'));
  host.act({type:'pause'});
  await until('pause',()=>all(f=>f.game?.phase==='paused'));
  players[0].act({type:'dispatch',id:1});
  await until('paused dispatch rejected',()=>received(players[0],'resume'));
  const previous=players[4];
  previous.room.stop();members.splice(members.indexOf(previous),1);
  await until('away',()=>all(f=>f.people.length===5));
  players[4]=await seat({resume:previous.room.token});
  assert.equal(players[4].room.id,previous.room.id);
  await until('reconnected',()=>all(f=>f.people.length===6));
  assert.equal(players[4].frame.people.find(p=>p.id===previous.room.id).crew,roles[4]);
  host.act({type:'resume'});
  await until('unpause',()=>all(f=>f.game.phase==='live'));
  players[2].act({type:'dispatch',id:1});
  await until('wrong role',()=>received(players[2],'different crew'));
  for(const m of members)m.errors=[];
  const sent=new Set(),reported=new Set();
  await until('all serials',()=>{
    const g=host.frame.game;
    if(g.phase==='ended')return true;
    for(const c of g.calls){
      const p=players[c.id===6?2:c.id-1];
      if(c.status==='open'&&!sent.has(c.id)){
        p.act({type:'dispatch',id:c.id});sent.add(c.id);
      }
      if(c.status==='arrived'&&!reported.has(c.id)){
        p.act({type:'report',id:c.id});reported.add(c.id);
      }
    }
    return false;
  },102000);
  await until('results',()=>all(f=>f.game.phase==='ended'));
  const g=host.frame.game;
  for(const p of members) {
    assert.deepEqual(p.frame.game,g);assert.deepEqual(p.frame.city,host.frame.city);
    assert.deepEqual(p.errors,[]);
  }
  assert.equal(served(g),original.plan.length);
  if(layout===7){
    assert.ok(g.calls.some(c=>c.trip.route.some(i=>original.cells[i]==='b')));
    assert.deepEqual(host.frame.city.defences,original.defences);
  }
  assert.equal(new Set(g.calls.map(c=>c.report.user)).size,5);
  assert.ok(score(g)>=served(g)*100);
  console.log('All six views agree',served(g),'reported by five players,',score(g),'points,',g.ms,'ms');
  host.act({type:'edit'});await until('editing',()=>all(f=>!f.game));
  assert.deepEqual(host.frame.city.plan,serials);
  console.log('PASS · debrief and return to the same plan');
}finally{
  for(const p of members)p.room.stop(true);
  await sleep(200);
}
