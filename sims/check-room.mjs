// node sims/check-room.mjs http://127.0.0.1:8857
// Use a new, isolated table. Exercise the same messages the game uses.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {starter,network} from './client/city.js';
import {newCode} from './client/room.js';
const base=process.argv[2]||'http://127.0.0.1:8857';
const code=newCode(),members=[],city=starter(1);
const until=async(fn,why,timeout=9000)=>{
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){if(fn())return;await wait(30)}
  throw Error('Timed out waiting for '+why);
};
async function join(fields) {
  const u=new URL('/sims/live/'+code,base);
  u.protocol=u.protocol==='https:'?'wss:':'ws:';
  const socket=new WebSocket(u);
  const p={socket,errors:[],frame:null,id:null,act(action){socket.send(JSON.stringify({type:'action',action}))}};
  members.push(p);
  socket.onopen=()=>socket.send(JSON.stringify({type:'join',v:1,...fields}));
  socket.onerror=()=>p.errors.push('Connection error');
  socket.onmessage=e=>{
    const m=JSON.parse(e.data);
    if(m.type==='welcome'){p.id=m.id;p.token=m.token;p.host=m.host}
    if(m.type==='error')p.errors.push(m.message);
    if(m.type==='frame') {
      if(JSON.stringify(m).includes('"token"'))p.errors.push('Private data in public frame');
      p.frame=m;
    }
  };
  await until(()=>p.frame||p.errors.length,'join');
  return p;
}
try {
  let host=await join({create:true,city});
  assert.equal(host.host,true,JSON.stringify(host.errors));
  const crew=await Promise.all(['Sky','Sea','Pool','Palm','Rain'].map(name=>join({name})));
  assert.ok(crew.every(v=>!v.host&&v.id));
  const all=()=>[host,...crew];
  await until(()=>all().every(v=>v.frame.people.length===6),'team');
  const extra=await join({name:'Extra'});
  assert.match(extra.errors[0],/five/);
  crew[1].act({type:'rename',name:'Player edit'});
  await until(()=>crew[1].errors.length,'director-only edit');
  assert.match(crew[1].errors.shift(),/director/);
  host.act({type:'rename',name:'Training Bay'});
  await until(()=>all().every(v=>v.frame.city.name==='Training Bay'),'edit sync');
  host.act({type:'paint',kind:'.',indices:[0,1]});
  await until(()=>all().every(v=>v.frame.city.cells.startsWith('..')),'construction');
  host.act({type:'undo'});
  await until(()=>all().every(v=>v.frame.city.cells===city.cells),'undo');
  host.act({type:'assign',id:crew[4].id,crew:'q'});
  await until(()=>all().every(v=>v.frame.people.find(p=>p.id===crew[4].id)?.crew==='q'),'assignment');
  console.log('Director + 5 players, edits synchronized, full room and permissions confirmed.');
  host.act({type:'start',mode:'custom',duration:90});
  host.act({type:'pause'});
  const net=network(city.cells);
  const sites=net.targets.filter(i=>net.routes.has(i));
  for(const [j,team] of ['m','d','q'].entries())host.act({type:'inject',crew:team,i:sites[j]});
  await until(()=>all().every(c=>c.frame.game?.calls.length===3),'injected calls');
  assert.ok(all().every(c=>c.frame.game.phase==='paused'));
  crew[0].act({type:'dispatch',id:1});
  await until(()=>crew[0].errors.length,'paused');
  assert.match(crew[0].errors.shift(),/resume/);
  host.act({type:'resume'});
  await until(()=>all().every(c=>c.frame.game.phase==='live'),'resume');
  crew[4].act({type:'dispatch',id:1});
  await until(()=>crew[4].errors.length,'crew limit');
  assert.match(crew[4].errors.shift(),/different crew/);
  crew[0].act({type:'dispatch',id:1,air:true});
  crew[1].act({type:'dispatch',id:1,air:true});
  crew[2].act({type:'dispatch',id:2});
  crew[3].act({type:'dispatch',id:3});
  await until(()=>crew[0].errors.length+crew[1].errors.length===1 && all().every(c=>c.frame.game.calls.every(t=>t.trip)),'simultaneous dispatch');
  assert.match(crew[0].errors.pop()||crew[1].errors.pop(),/taken/);
  assert.equal(host.frame.game.air,1);
  const prior=crew[4];
  prior.socket.close();
  await until(()=>host.frame.people.length===5,'player away');
  crew[4]=await join({resume:prior.token});
  assert.equal(crew[4].id,prior.id);
  assert.equal(crew[4].frame.people.find(p=>p.id===prior.id).crew,'q');
  host.socket.close();
  await until(()=>crew.every(c=>c.frame.game.phase==='paused'),'director return safety pause');
  const paused=crew[0].frame.game.ms;
  host=await join({resume:host.token});
  assert.equal(host.host,true);assert.equal(host.frame.game.ms,paused);
  host.act({type:'resume'});
  console.log('Calls, simultaneous claims, pause, player and director reconnect agreed.');
  await until(()=>all().every(c=>c.frame.game.calls.every(t=>t.status==='done')),'crews arriving',35000);
  host.act({type:'end'});
  await until(()=>all().every(c=>c.frame.game.phase==='ended'),'results');
  for(const p of all()){
    assert.deepEqual(p.frame.game,host.frame.game);
    assert.deepEqual(p.errors,[]);
  }
  host.act({type:'start',mode:'joint',duration:90});
  await until(()=>all().every(c=>c.frame.game.phase==='live'&&c.frame.game.calls.length===1),'next round');
  host.act({type:'end'});host.act({type:'edit'});
  await until(()=>all().every(c=>!c.frame.game),'back to edit');
  assert.ok(all().every(c=>c.frame.city.cells===city.cells));
  host.socket.send(JSON.stringify({type:'leave'}));
  await until(()=>crew.every(p=>p.errors.includes('The director closed this room.')),'leave');
  console.log('PASS',base,'three arrivals, synchronized debrief, new exercise, edit and room closure.');
}finally{
  for(const p of members)p.socket.close();
}
