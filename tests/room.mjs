import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RaceRoom,GRACE} from '../cloud/room.mjs';
import {raceGates,raceLanes,raceProtocol} from '../public/js/race.js';
import {decodeField,encodeField} from '../cloud/terrain.mjs';
import {Session,inviteURL,boardURL} from '../web/js/session.js';
const flat={around(x,z,y,out){out.floor=0;out.ceiling=Infinity;return out}};
const begin=1000000;
test('a delayed browser timer confirms a heartbeat before disconnecting a healthy room',t=>{
  let now=0,pulse;
  class Socket{
    constructor(url){this.url=url;this.readyState=1;this.sent=[]}
    send(raw){this.sent.push(JSON.parse(raw))}
    close(){this.readyState=3}
    receive(msg){this.onmessage({data:JSON.stringify(msg)})}
  }
  const context={WebSocket:Socket,location:new URL('https://pilot.invalid/c3/'),
    performance:{now:()=>now},setInterval:fn=>{pulse=fn}};
  for(const [key,value] of Object.entries(context)){
    const before=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if(before)Object.defineProperty(globalThis,key,before);else delete globalThis[key]});
  }
  const code='GATE27',client=new Session({code,role:'watch',v:raceProtocol,create:true,onState:()=>{}});
  const ws=client.ws;
  try{
    ws.onopen();
    assert.equal(ws.sent[0].v,raceProtocol);
    assert.equal(ws.url.href,'wss://pilot.invalid/c3/live/GATE27');
    ws.receive({type:'welcome',host:true,id:'watch',resume:'host-private'});
    assert.equal(inviteURL(code),'https://pilot.invalid/ar/?mission=race&room=GATE27');
    assert.equal(boardURL(code),'https://pilot.invalid/c3/?room=GATE27');
    now=12000;pulse();
    assert.equal(client.connected,true);assert.equal(ws.sent.at(-1).type,'ping');
    ws.receive({type:'pong',echo:Date.now(),now:Date.now()});
    now+=3000;pulse();
    assert.equal(client.connected,true);
    for(let i=0;i<3;i++){now+=3000;pulse()}
    assert.equal(ws.readyState,3);assert.equal(client.status,'retry');
  }finally{client.stop(false)}
});
const join=(room,i)=>room.join({name:'Pilot '+i,role:'pilot'},begin,'secret-'+i);
test('a saved seven-gate room keeps its course while new clients race twelve gates',()=>{
  const old=new RaceRoom(flat,undefined,1);
  const players=[join(old,0),join(old,1)];
  start(old,players);
  const save=JSON.parse(JSON.stringify(old.save()));
  delete save.version; // Rooms created before versioned courses.
  const previous=new RaceRoom(flat,save);
  assert.equal(previous.gates.length,7);
  assert.equal(previous.pilots[0].flight.route.at(-1).name,'Gardens finish');
  assert.equal(previous.pilots[0].flight.checkpoint,previous.gates[0]);
  assert.match(previous.join({role:'watch',v:raceProtocol},begin,'token').error,/earlier/);
  const current=new RaceRoom(flat);
  assert.equal(current.gates.length,12);
  assert.match(current.join({role:'pilot',name:'Old app',v:1},begin,'token').error,/update/);
  assert.equal(current.pilots.length,0);
  assert.equal(new RaceRoom(flat,current.save()).version,raceProtocol);
});
function lobby(count=5){
  const room=new RaceRoom(flat);
  const host=room.join({role:'watch',create:true},begin,'secret-host');
  const actors=Array.from({length:count},(_,i)=>join(room,i));
  return {room,host,actors};
}
function start(room,actors){
  for(const actor of actors)room.command(actor,{type:'ready',ready:true},begin);
  assert.equal(room.canStart,true);
  assert.equal(room.command(actors[0],{type:'start'},begin),undefined);
}
test('five unique seats, spectator isolation, host capability and no private data on the wire',()=>{
  const {room,actors,host}=lobby();
  assert.ok(host.host);
  const viewer=room.join({role:'watch'},begin,'secret');
  assert.equal(viewer.host,false);
  assert.match(join(room,6).error,/five/);
  assert.match(room.command(host,{type:'start'},begin),/ready/);
  assert.match(room.command(viewer,{type:'start'},begin),/host/);
  assert.equal(new Set(actors.map(p=>p.id)).size,5);
  const wire=room.snapshot(begin);
  assert.equal(wire.players.length,5);
  assert.doesNotMatch(JSON.stringify(wire),/secret|token|resume/);
  for(const [i,p] of wire.players.entries())assert.ok(Math.abs(Math.hypot(p.x+610,p.z+114)-Math.abs(raceLanes[i]))<.002);
  start(room,actors);
  assert.match(join(room,8).error,/locked/);
  assert.equal(room.phase,'countdown');
});
test('only normalized, fresh input moves a racer after the countdown, holding stale controls brakes',()=>{
  const {room,actors}=lobby(2);
  start(room,actors);
  const now=begin+3000;
  const input={type:'input',heat:1,seq:1,yaw:0,lift:0,forward:1,strafe:0};
  const p=room.pilots[0].flight;
  const x=p.p.x;
  for(const extra of [{heat:2},{yaw:Infinity},{forward:1.1},{travel:{x:0,z:NaN}},{seq:-1},{type:'pose',x:-425,y:112,z:102,gate:raceGates.length,points:raceGates.length*100}]){
    room.command(actors[0],{...input,...extra},now-100);
  }
  room.advance(now+100);
  assert.equal(p.p.x,x);assert.equal(p.points,0);assert.equal(p.stage,0);
  room.command(actors[0],input,now+100);
  room.command(actors[0],{...input,forward:-1},now+105);
  room.advance(now+400);assert.ok(p.p.x>x);
  room.advance(now+1100);room.advance(now+1800);
  assert.equal(p.speed,0);
  assert.equal(room.pilots[1].flight.speed,0);
});
test('a resumed seat survives a runtime restart, stale pilots retire and cannot block a rematch',()=>{
  const {room,host,actors}=lobby(3);
  assert.match(room.join({role:'pilot',name:' PILOT  1 '},begin,'other').error,/Name in use/);
  start(room,actors);
  const now=begin+4000;
  room.disconnect(actors[0].id,now);
  const reload=new RaceRoom(flat,JSON.parse(JSON.stringify(room.save())));
  const resume=reload.join({role:'pilot',resume:'secret-0'},now+1000,'unused');
  assert.equal(resume.id,actors[0].id);
  assert.equal(reload.captain,resume.id);
  assert.equal(reload.pilots.length,3);
  reload.disconnect(actors[1].id,now+2000);
  reload.advance(now+2001+GRACE);
  assert.equal(reload.pilots[1].dnf,true);
  const retiredAt=now+2001+GRACE-reload.startAt;
  const retired=()=>reload.snapshot(now+245000).players.find(p=>p.id===actors[1].id);
  assert.equal(retired().retiredAt,retiredAt);
  assert.match(reload.join({role:'pilot',resume:'secret-1'},now+2100+GRACE,'other').error,/expired/);
  reload.advance(now+245000);
  assert.equal(reload.phase,'results');
  assert.equal(retired().retiredAt,retiredAt);
  assert.match(reload.command(actors[2],{type:'rematch'},now+246000),/host/);
  reload.command(host,{type:'rematch'},now+246000);
  assert.equal(reload.pilots.length,2);
  assert.equal(reload.phase,'lobby');assert.equal(reload.heat,2);
  assert.ok(reload.pilots.every(p=>!p.ready&&!p.dnf&&p.flight.stage===0));
});
test('disconnect on the grid cancels launch and a resumed seat must explicitly ready again',()=>{
  const {room,actors}=lobby();
  const at=begin+2000;
  start(room,actors);
  room.disconnect(actors[3].id,at);
  room.advance(at+2300);
  assert.equal(room.phase,'lobby');
  assert.equal(room.startAt,0);assert.equal(room.canStart,false);
  assert.equal(room.pilots.length,5);
  assert.ok(room.pilots.every(p=>!p.ready&&p.flight.stage===0));
  const back=room.join({role:'pilot',resume:'secret-3'},at+3000,'unused');
  assert.equal(back.id,actors[3].id);
  for(const actor of actors)room.command(actor,{type:'ready',ready:true},at+3300);
  assert.equal(room.canStart,true);
  assert.equal(room.command(actors[0],{type:'start'},at+4000),undefined);
  room.advance(at+7001);
  assert.equal(room.phase,'racing');
  room.disconnect(actors[2].id,at+7100,true);
  assert.match(room.join({role:'pilot',resume:'secret-2'},at+7150,'other').error,/expired/);
});
test('tracking loss cancels only a pending launch, preserves lanes and clears throttle',()=>{
  const {room,actors,host}=lobby();
  const seats=room.pilots.map(p=>[p.id,p.seat]);
  start(room,actors);
  const standby={type:'ready',ready:false};
  room.command(host,standby,begin+100);
  room.command(actors[2],{type:'ready',ready:true},begin+200);
  assert.equal(room.phase,'countdown');
  room.command(actors[1],{type:'input',heat:1,seq:1,yaw:0,lift:0,forward:1,strafe:0},begin+2800);
  assert.equal(room.pilots[1].control.forward,1);
  room.command(actors[4],standby,begin+2999);
  room.advance(begin+3500);
  assert.equal(room.phase,'lobby');assert.equal(room.heat,1);
  assert.deepEqual(room.pilots.map(p=>[p.id,p.seat]),seats);
  assert.ok(room.pilots.every(p=>p.online&&!p.ready&&p.control.forward===0&&p.seq===-1));
  for(const p of actors)room.command(p,{type:'ready',ready:true},begin+4000);
  room.command(host,{type:'start'},begin+4500);
  room.command(actors[2],standby,begin+7501);
  assert.equal(room.phase,'racing');
});
test('spectators cannot use truthy create values to assign a host to a pilot-created room',()=>{
  const room=new RaceRoom(flat);
  join(room,0);
  assert.match(room.join({role:'watch',create:'yes'},begin,'secret').error,/Invalid/);
  assert.equal(room.host,null);
  assert.equal(room.join({role:'watch',resume:'secret'},begin,'other').host,false);
});
test('a room with no host can reopen after all pilots leave, without losing resumable seats',()=>{
  const room=new RaceRoom(flat);
  const pilots=[join(room,0),join(room,1)];
  start(room,pilots);
  const now=begin+241000;
  room.disconnect(pilots[0].id,now,true);
  room.disconnect(pilots[1].id,now);
  room.advance(now+3000);
  assert.equal(room.phase,'results');
  assert.match(room.join({role:'pilot',name:'Pilot 2'},now+3200,'next').error,/locked/);
  assert.match(room.join({role:'pilot',name:'?'},now+GRACE+1,'bad').error,/name/);
  assert.equal(room.phase,'results');
  const next=room.join({role:'pilot',name:'Pilot 0'},now+GRACE+2,'next');
  assert.equal(room.phase,'lobby');assert.equal(room.heat,2);
  assert.equal(room.captain,next.id);assert.equal(room.pilots.length,1);
  assert.equal(room.pilots[0].seat,0);
});
test('leaving the lobby frees a seat, dropping during countdown cancels a one-player race',()=>{
  const {room,actors}=lobby(2);
  room.disconnect(actors[1].id,begin,true);
  assert.equal(room.pilots.length,1);
  actors[1]=join(room,5);
  start(room,actors);
  room.disconnect(actors[1].id,begin+50,true);
  assert.equal(room.phase,'lobby');
  assert.equal(room.canStart,false);
  assert.equal(room.pilots.length,1);
});
test('all five fly the real gate sequence using controls only and finish on a shared clock',()=>{
  const {room,actors}=lobby();
  start(room,actors);
  const at=begin+3000;
  for(let n=0;n<1200&&room.phase!=='results';n++){
    const time=at+n*80;
    room.advance(time);
    for(const [i,p] of room.pilots.entries()){
      const f=p.flight,g=f.goal;
      if(!g)continue;
      const x=g.x-10*Math.sin(g.yaw)-f.p.x,z=g.z-10*Math.cos(g.yaw)-f.p.z;
      const d=Math.hypot(x,z)/(1-i*.03);
      room.command(actors[i],{type:'input',heat:1,seq:n,yaw:0,lift:Math.max(-1,Math.min(1,(g.y-f.p.y)/22)),
        forward:1,strafe:0,travel:{x:x/d,z:z/d}},time);
    }
  }
  const state=room.snapshot(at+96000);
  assert.equal(state.phase,'results');
  assert.equal(state.endAt-state.startAt,state.players.at(-1).finish);
  assert.deepEqual(state.players.map(p=>p.id),actors.map(a=>a.id));
  for(const [i,p] of state.players.entries()){
    assert.equal(p.rank,i+1);assert.equal(p.gate,raceGates.length);
    assert.ok(p.finish>52000&&p.finish<75000);
    assert.equal(p.splits.length,raceGates.length);
    assert.equal(p.finish,p.splits.at(-1));
    assert.equal(p.progress,1);
  }
});
test('the compact collision grid preserves passable space below elevated roofs',()=>{
  const field=decodeField(encodeField({x0:0,y0:0,cell:4,w:2,h:1,data:[0,2],hiBottom:[0,40],hiTop:[0,60]}));
  assert.deepEqual(field.around(5,-1,10),{floor:2,ceiling:40});
  assert.deepEqual(field.around(5,-1,70),{floor:60,ceiling:Infinity});
});
