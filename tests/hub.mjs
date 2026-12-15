// Drives the real Durable Object class with in-memory sockets and storage.
// The Cloudflare runtime module and the two generated build files are the
// only substitutions. Run on its own with: node --test tests/hub.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const stubs={
  'cloudflare:workers':'export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}',
  'field.json':'export default {x0:0,y0:0,cell:1,w:1,h:1,bands:[[],[],[]]}',
  'build.json':'export default {hashes:"\'sha256-test\'",release:"test"}'
};
const hooks=registerHooks({
  resolve(name,context,next){
    const key=name==='cloudflare:workers'?name:name.startsWith('./generated/')?name.slice(12):'';
    return stubs[key]?{shortCircuit:true,url:'skyport-test:'+key}:next(name,context);
  },
  load(url,context,next){
    return url.startsWith('skyport-test:')?{shortCircuit:true,format:'module',source:stubs[url.slice(13)]}:next(url,context);
  }
});
const {RaceHub,default:worker}=await import('../cloud/worker.mjs');
const {raceProtocol}=await import('../public/js/race.js');
const {PROTOCOL}=await import('../web/baylight/game.js');
const {clientKey}=await import('../cloud/guard.mjs');
hooks.deregister();

class Socket{
  constructor(){this.sent=[];this.closed=null;this.note=null}
  send(raw){this.sent.push(JSON.parse(raw))}
  close(code){this.closed??=code}
  serializeAttachment(value){this.note=value==null?null:structuredClone(value)}
  deserializeAttachment(){return this.note}
  last(type){return this.sent.findLast(m=>m.type===type)}
}
// One room, with the clock under test control.
async function room(t){
  t.mock.timers.enable({apis:['Date','setTimeout','setInterval'],now:1750000000000});
  const pair=globalThis.WebSocketPair,reply=globalThis.Response;
  globalThis.WebSocketPair=class{constructor(){this[0]=new Socket;this[1]=new Socket}};
  globalThis.Response=class{constructor(body,init){Object.assign(this,init,{body})}};
  t.after(()=>{globalThis.WebSocketPair=pair;globalThis.Response=reply});
  const storage={writes:0,alarms:0,value:undefined,
    async get(){return this.value},async getAlarm(){return null},setAlarm(){this.alarms++},
    put(key,value){this.writes++;this.value=structuredClone(value)},async deleteAll(){this.value=undefined}};
  const sockets=[];
  const ctx={storage,blockConcurrencyWhile:fn=>fn(),getWebSockets:()=>[],acceptWebSocket:ws=>sockets.push(ws)};
  const hub=new RaceHub(ctx,{});
  await new Promise(setImmediate);
  const connect=(join)=>{
    const response=hub.fetch();
    if(response.status!==101)return {refused:response.status};
    const ws=sockets.at(-1);
    if(join)hub.webSocketMessage(ws,JSON.stringify({type:'join',v:join.mode==='baylight'?PROTOCOL:raceProtocol,...join}));
    return ws;
  };
  const tell=(ws,msg)=>hub.webSocketMessage(ws,JSON.stringify(msg));
  return {hub,storage,connect,tell,tick:ms=>t.mock.timers.tick(ms)};
}

test('lobby chatter from a seated pilot cannot multiply storage writes or broadcasts',async t=>{
  const {storage,connect,tell,tick}=await room(t);
  const host=connect({role:'watch',create:true});
  const a=connect({role:'pilot',name:'Kestrel'}),b=connect({role:'pilot',name:'Heron'});
  assert.equal(a.last('welcome').id.length,12);
  const before=storage.writes,seen=host.sent.length;
  // Eight seconds of the fastest traffic the per-socket packet limit admits.
  let sent=0;
  for(let ms=0;ms<8000;ms+=25){tell(a,{type:'ready',ready:sent++%2===0});tick(25)}
  tick(5000);
  const writes=storage.writes-before,packets=host.sent.length-seen;
  t.diagnostic(sent+' ready toggles -> '+writes+' storage writes, '+packets+' broadcasts to each viewer');
  assert.equal(a.closed,null,'a noisy pilot keeps the seat');
  assert.ok(writes<=8,'storage writes stay bounded, saw '+writes);
  assert.ok(packets<=40,'broadcasts stay bounded, saw '+packets);
  // The room still converges on the last accepted choice and saves it.
  const live=host.last('state').players.find(p=>p.name==='Kestrel').ready;
  assert.equal(storage.value.game.pilots.find(p=>p.name==='Kestrel').ready,live);
  // A normal pilot is unaffected by a neighbour's noise.
  tell(b,{type:'ready',ready:true});
  assert.equal(host.last('state').players.find(p=>p.name==='Heron').ready,true);
});

test('seats, hosts and phase changes are saved at once',async t=>{
  const {storage,connect,tell,tick}=await room(t);
  const host=connect({role:'watch',create:true});
  assert.equal(storage.value.game.host,host.last('welcome').resume);
  const a=connect({role:'pilot',name:'Kestrel'});
  assert.equal(storage.value.game.pilots[0].token,a.last('welcome').resume);
  tick(100);
  const b=connect({role:'pilot',name:'Heron'});
  assert.equal(storage.value.game.pilots.length,2);
  tell(a,{type:'ready',ready:true});tell(b,{type:'ready',ready:true});
  tell(host,{type:'start'});
  assert.equal(storage.value.game.phase,'countdown');
  assert.equal(storage.value.game.pilots.every(p=>p.ready),true,'the launch save includes deferred ready checks');
  assert.doesNotMatch(JSON.stringify(host.sent),new RegExp(a.last('welcome').resume));
});

test('a countdown can always be cancelled and deferred saves cannot overwrite it',async t=>{
  const {storage,connect,tell,tick}=await room(t);
  const host=connect({role:'watch',create:true});
  const pilot=connect({role:'pilot',name:'One'});
  const other=connect({role:'pilot',name:'Two'});
  for(let i=0;i<8;i++)tell(pilot,{type:'ready',ready:i%2===1});
  tell(other,{type:'ready',ready:true});
  tell(host,{type:'start'});
  assert.equal(storage.value.game.phase,'countdown');
  tell(pilot,{type:'ready',ready:false});
  assert.equal(storage.value.game.phase,'lobby');
  assert.equal(host.last('state').phase,'lobby');
  const saved=storage.writes;
  tick(4000);
  assert.equal(storage.writes,saved);
});

test('joining or leaving the gallery does not send a redundant frame to all pilots',async t=>{
  const {connect,tell,storage}=await room(t);
  const pilot=connect({create:true,role:'pilot',name:'One'});
  const packets=pilot.sent.length,writes=storage.writes;
  const viewer=connect({role:'watch'});
  assert.equal(viewer.last('state').players[0].id,pilot.last('welcome').id);
  tell(viewer,{type:'leave'});
  assert.equal(pilot.sent.length,packets);
  assert.equal(storage.writes,writes);
});

test('five Baylight drawings converge and live moves still reach storage immediately',async t=>{
  const {storage,connect,tell,tick,hub}=await room(t);
  const mode='baylight';
  const host=connect({role:'watch',mode,map:'marina',create:true});
  const players=Array.from({length:5},(_,i)=>connect({role:'pilot',mode,name:'Test'+i,team:i%2}));
  const writes=storage.writes,frames=host.sent.length;
  for(let i=0;i<28;i++){
    for(const ws of players)tell(ws,{type:'mark',heat:1,line:[0,0,30,i]});
    tick(300);
  }
  tick(2500);
  t.diagnostic('140 drawings -> '+(storage.writes-writes)+' storage writes, '+(host.sent.length-frames)+' broadcasts per viewer');
  assert.ok(storage.writes-writes<=5);
  assert.equal(host.sent.length-frames,28);
  assert.equal(host.last('state').marks.length,5);
  for(const p of storage.value.game.pilots)assert.deepEqual(p.mark.line,[0,0,30,27]);
  const lobbyWrites=storage.writes;
  for(const p of players)tell(p,{type:'view',heat:1,view:[10,-3,55,12]});
  tick(100);
  for(const p of host.last('state').players)assert.deepEqual(p.view,[10,-3,55,12]);
  assert.equal(storage.writes,lobbyWrites);
  for(const p of players)tell(p,{type:'ready',ready:true});
  tell(host,{type:'start'});
  tick(3000);
  assert.equal(storage.value.game.phase,'playing');
  const count=host.sent.length;
  for(const p of players)tell(p,{type:'mark',heat:1,line:[]});
  assert.equal(host.sent.length,count,'active overlays wait for the next periodic frame');
  tick(100);
  assert.equal(host.last('state').marks.length,0);
  tell(players[1],{type:'play',heat:1,seq:1,lane:0,pad:3,card:3});
  assert.equal(storage.value.game.orders.length,1);
  assert.equal(storage.value.game.pilots.every(p=>!p.mark),true);
  const resume=players[1].last('welcome');
  hub.webSocketClose(players[1],1000);
  assert.equal(storage.value.game.pilots[1].online,false);
  const back=connect({role:'pilot',mode,resume:resume.resume});
  assert.equal(back.last('welcome').id,resume.id);
  assert.equal(storage.value.game.pilots[1].online,true);
  assert.equal(back.last('state').game.lanes[0].stations[3].owner,resume.id);
});

test('changing maps supersedes a queued lobby drawing, even after the last viewer leaves',async t=>{
  const {connect,tell,tick,storage}=await room(t);
  const host=connect({role:'watch',mode:'baylight',map:'marina',create:true});
  tell(host,{type:'mark',heat:1,line:[0,0,30,40]});
  tell(host,{type:'map',map:'reach',heat:1});
  assert.equal(storage.value.game.map,'reach');
  assert.equal(storage.value.game.heat,2);
  assert.equal(host.last('state').marks.length,0);
  tell(host,{type:'leave'});
  const writes=storage.writes;
  tick(4000);
  assert.equal(storage.writes,writes);
  assert.ok(storage.value.expires>Date.now());
});

test('a full spectator gallery cannot lock the host out of the room',async t=>{
  const {connect,tell,tick}=await room(t);
  const host=connect({role:'watch',create:true}),key=host.last('welcome').resume;
  const crowd=Array.from({length:17},()=>connect({role:'watch'}));
  assert.equal(crowd.every(ws=>ws.last('welcome')),true);
  const late=connect({role:'watch'});
  assert.match(late.last('error').message,/gallery is full/);
  // The host reloads C3 while the previous tab is still closing.
  const back=connect({role:'watch',resume:key});
  assert.equal(back.last('welcome').host,true);
  assert.equal(connect({role:'watch',resume:'guess'}).last('error').fatal,true);
  for(const name of ['One','Two','Three','Four','Five'])assert.ok(connect({role:'pilot',name}).last('welcome'));
  tell(back,{type:'ping',at:1});tick(10);
  assert.equal(back.last('pong').echo,1);
});

test('rate-limit keys group one IPv6 network and keep IPv4 addresses apart',()=>{
  assert.equal(clientKey('203.0.113.7'),'203.0.113.7');
  assert.notEqual(clientKey('203.0.113.7'),clientKey('203.0.113.8'));
  const home=clientKey('2001:db8:12:3400:aaaa:bbbb:cccc:dddd');
  assert.equal(home,'2001:db8:12:3400::/64');
  assert.equal(clientKey('2001:0DB8:0012:3400::1'),home);
  assert.equal(clientKey('2001:db8:12:3400:ffff:ffff:ffff:ffff'),home);
  assert.notEqual(clientKey('2001:db8:12:3401::1'),home);
  assert.equal(clientKey('2001:db8::1'),'2001:db8:0:0::/64');
  assert.equal(clientKey('::1'),'0:0:0:0::/64');
  assert.equal(clientKey('::ffff:203.0.113.7'),'203.0.113.7');
  for(const odd of [undefined,null,'',42])assert.equal(clientKey(odd),'local');
});

test('only Classic AR may reach the pinned Ionic files on the CDN',async()=>{
  const env={ASSETS:{fetch:async()=>new Response('ok',{headers:{'Content-Type':'text/html'}})}};
  const policy=async path=>(await worker.fetch(new Request('https://skyport.invalid'+path),env))
    .headers.get('Content-Security-Policy');
  const pinned='https://cdn.jsdelivr.net/npm/@ionic/core@8.4.1/';
  for(const path of ['/ar/classic.html','/ar/sw.js']){
    const csp=await policy(path);
    assert.ok(csp.includes(pinned),path);
    assert.doesNotMatch(csp,/cdn\.jsdelivr\.net(?!\/npm\/@ionic\/core@8\.4\.1\/)/,path);
  }
  for(const path of ['/ar/','/ar/index.html','/ar/baylight.html','/ar/skyport/fly.js','/c3/','/c3/baylight']){
    assert.doesNotMatch(await policy(path),/jsdelivr/,path);
  }
  assert.match(await policy('/ar/'),/script-src 'self' 'sha256-test';/);
});
