// End-to-end exercise against Wrangler or a deployed Skyport site. Only
// operates in newly generated, isolated rooms. No special server test route.
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {raceGates,raceProtocol} from '../public/js/race.js';
import {newCode} from '../web/js/session.js';

export async function until(test,description,limit=8000){
  const until=Date.now()+limit;
  while(Date.now()<until){
    const result=test();
    if(result)return result;
    await delay(30);
  }
  throw Error('Timed out waiting for '+description);
}
export async function open(origin,code,options){
  const url=new URL('/c3/live/'+code,origin);
  url.protocol=url.protocol==='https:'?'wss:':'ws:';
  const socket=new WebSocket(url.href);
  const client={
    send(m){if(socket.readyState===1)socket.send(JSON.stringify(m))},
    close(leave=true){if(leave)client.send({type:'leave'});socket.close();clearInterval(pulse)},
    count:0,state:null,errors:[],maxPilots:0,intervals:[],last:0
  };
  const pulse=setInterval(()=>client.send({type:'ping',at:Date.now()}),3000);
  socket.onopen=()=>client.send({type:'join',role:'pilot',v:raceProtocol,...options});
  socket.onmessage=e=>{
    const msg=JSON.parse(e.data);
    if(msg.type==='welcome'){
      client.id=msg.id;client.resume=msg.resume;client.host=msg.host;
    }
    if(msg.type==='state'){
      if(msg.phase==='racing'){
        if(client.last)client.intervals.push(performance.now()-client.last);
        client.last=performance.now();
      }
      client.count++;client.state=msg;client.maxPilots=Math.max(client.maxPilots,msg.players.length);
      client.me=msg.players.find(p=>p.id===client.id);
    }
    if(msg.type==='error')client.errors.push(msg.message);
  };
  socket.onerror=()=>client.errors.push('Socket error');
  socket.onclose=()=>{clearInterval(pulse);client.closed=true};
  try{await until(()=>client.state||client.errors.length||client.closed,'room handshake')}
  catch(e){client.close(false);throw e}
  return client;
}

// Same normalized axes as the tabletop sticks. No position writes.
export function steer(p,seq,heat=1,power=1){
  const g=raceGates[p.gate];
  if(!g||p.dnf||!p.online)return;
  const x=g.x-14*Math.sin(g.yaw)-p.x,z=g.z-14*Math.cos(g.yaw)-p.z;
  const divisor=Math.max(.001,Math.hypot(x,z)/power);
  return {type:'input',heat,seq,yaw:0,lift:Math.max(-1,Math.min(1,(g.y-p.y)/22)),forward:1,strafe:0,
    travel:{x:x/divisor,z:z/divisor}};
}
export async function raceCheck(origin,options={}){
  const code=newCode(),clients=[];
  const invite=async(msg,room=code)=>{
    const client=await open(origin,room,msg);clients.push(client);
    return client;
  };
  try{
    const host=await invite({role:'watch',create:true});
    assert.equal(host.host,true,host.errors.join(', '));
    const observer=await invite({role:'watch'});
    assert.equal(observer.host,false);assert.equal(observer.resume,undefined);
    const other=await invite({role:'watch',create:true},newCode());
    assert.equal(other.state.players.length,0);
    await options.onRoom?.(code);
    const pilots=[];
    for(const name of ['Aster','Bluejay','Cosmo','Dawn','Echo']){
      const p=await invite({name});
      assert.deepEqual(p.errors,[]);
      pilots.push(p);
    }
    const sixth=await invite({name:'Sixth'});
    assert.match(sixth.errors[0],/five/);
    assert.equal(sixth.state,null);
    observer.send({type:'start'});
    await until(()=>observer.errors.length,'spectator permission check');
    assert.match(observer.errors[0],/host/);
    const lost=pilots[3];
    lost.close(false);
    await until(()=>host.state.players.find(p=>p.id===lost.id&&!p.online),'lost seat');
    pilots[3]=await invite({resume:lost.resume});
    assert.equal(pilots[3].id,lost.id);
    assert.equal(pilots[3].me.seat,3);
    assert.equal(new Set(pilots.map(p=>p.id)).size,5);
    for(const pilot of pilots)pilot.send({type:'ready',ready:true});
    await until(()=>host.state.canStart,'ready pilots');
    console.log('Five ready, sixth rejected, seat restored, spectator blocked.');
    await options.onReady?.(code);
    host.send({type:'start'});
    await until(()=>host.state.phase==='countdown','countdown');
    const locked=await invite({name:'Late'});
    assert.match(locked.errors[0],/locked/);
    const gates=new Set();
    let n=0,active=false;
    let viewing;
    const deadline=Date.now()+100000;
    while(observer.state.phase!=='results'&&Date.now()<deadline){
      for(const [i,p] of pilots.entries()){
        const control=steer(p.me,n,1,1-i*.034);
        if(control)p.send(control);
      }
      if(observer.state.phase==='racing'){
        for(const p of observer.state.players)gates.add(p.gate);
        if(!active&&observer.state.players[0].gate>=1){
          active=true;viewing=options.onRacing?.(code);
          viewing?.catch(()=>{});
        }
      }
      n++;
      await delay(75);
    }
    await viewing;
    await until(()=>[host,observer,...pilots].every(p=>p.state.phase==='results'),'matching results');
    const {players}=observer.state;
    assert.equal(other.maxPilots,0);
    assert.equal(host.maxPilots,5);
    assert.equal(gates.size,raceGates.length+1);
    assert.deepEqual(players.map(p=>p.id),pilots.map(p=>p.id));
    for(const [i,p] of players.entries()){
      assert.equal(p.gate,raceGates.length);
      assert.equal(p.splits.length,raceGates.length);
      assert.equal(p.rank,i+1);
      assert.equal(p.finish,p.splits.at(-1));
      assert.ok(p.finish>20000&&p.finish<80000);
      assert.ok(p.splits.every((v,j)=>v>(p.splits[j-1]??0)));
    }
    for(const client of [host,...pilots]){
      assert.deepEqual(client.state.players,players);
      assert.deepEqual(client.errors,[]);
      assert.doesNotMatch(JSON.stringify(client.state),/resume|token/);
    }
    const ms=observer.intervals.sort((a,b)=>a-b);
    const at=q=>Math.round(ms[Math.floor(q*ms.length)]);
    console.log(JSON.stringify({origin,pilots:players.map(p=>[p.name,p.rank,p.finish]),
      received:ms.length+1,intervalMs:{median:at(.5),p95:at(.95),max:at(.999999)}}));
    await options.onResults?.(players);
    host.send({type:'rematch'});
    await until(()=>pilots.every(p=>p.state.heat===2&&p.state.phase==='lobby'),'rematch');
    assert.ok(pilots.every(p=>p.me.gate===0&&!p.me.ready&&p.me.finish==null));
    console.log('Five '+raceGates.length+'-gate finishes agreed on every connection. Rematch reset all pilots.');
    return players;
  }finally{
    for(const c of clients)c.close();
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  await raceCheck(process.argv[2]||'http://127.0.0.1:8796');
}
