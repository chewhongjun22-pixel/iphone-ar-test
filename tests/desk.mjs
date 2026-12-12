// node --experimental-vm-modules --test tests/desk.mjs
// No browser, filesystem output, server or network is needed for these tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { buildDesk, DeskRelay } from '../scripts/desk.mjs';
import { Round, sites } from '../public/shared/round.js';
import { Flight } from '../public/js/flight.js';
import { Replay } from '../public/js/replay.js';

const routes=JSON.parse(readFileSync(new URL('../public/data/missions.json',import.meta.url),'utf8'));
function desk() {
  const messages={c3:[],pilot:[]};
  const relay=new DeskRelay(Round,(side,channel,data)=>messages[side].push({channel,...structuredClone(data)}));
  const send=(side,packet,channel=1)=>relay.receive(side,channel,packet);
  const pilot=(packet,channel)=>send('pilot',packet,channel);
  const c3=(op,args={})=>send('c3',{type:'cmd',op,...args});
  const join=(mission='explore',channel=1)=>pilot({type:'join',role:'pilot',mission},channel);
  const last=side=>messages[side].at(-1);
  send('c3',{type:'join',role:'observer'});
  return {relay,messages,pilot,c3,join,last,send};
}

test('Desk links flight, C3 assignment, acceptance, arrival, points and replay',()=>{
  const {relay,messages,pilot,c3,join,last}=desk();
  assert.equal(messages.c3[0].commander,true);
  assert.equal(last('c3').round.phase,'lobby');
  assert.equal(last('c3').players.length,0);
  join();
  const unitId=messages.pilot[0].id;
  const start=last('c3');
  assert.equal(start.round.phase,'active');
  assert.equal(start.players[0].id,unitId);
  assert.equal(start.players[0].name,'Kite 27');
  const replay=new Replay();
  replay.record(start,0);
  const [text,...p]=sites.find(([name])=>name==='ArtScience');
  c3('order',{unitId,text,p});
  const order=last('pilot').orders[0];
  assert.equal(order.ack,false);
  assert.equal(order.text,'ArtScience');
  pilot({type:'ack',orderId:order.id});
  assert.equal(last('c3').orders[0].ack,true);
  assert.deepEqual(last('pilot').orders,last('c3').orders);

  // Reproduce the desk guide using actual flight dynamics and stick inputs.
  const f=new Flight('explore',routes,{around:()=>({floor:0,ceiling:Infinity})});
  f.order=order;
  f.face();
  let seq=0;
  while(seq<90 && last('c3').orders.length) {
    for(let i=0;i<6;i++) f.step(1/60,{lift:0,forward:1,yaw:0,strafe:0});
    pilot({type:'pose',seq:seq++,...f.p,yaw:f.yaw,stage:f.stage,score:f.points});
    relay.tick(.1);
    replay.record(last('c3'),seq*100);
  }
  assert.ok(seq>20 && seq<90);
  const arrival=last('c3');
  assert.equal(arrival.orders.length,0);
  assert.equal(arrival.log[0].kind,'arrival');
  assert.equal(arrival.round.score,25);
  assert.equal(arrival.players[0].score,0,'team points must be separate from mission points');
  assert.equal(last('pilot').round.score,25);
  assert.equal(arrival.players[0].x,f.p.x);
  assert.deepEqual(replay.highlights.map(h=>h.kind),['arrival']);
  relay.tick(.1);
  assert.equal(last('c3').round.score,25);
  c3('end');
  assert.equal(last('pilot').round.table[0].orders,1);
  c3('reset');
  assert.equal(last('c3').round.score,0);
  assert.equal(last('c3').round.phase,'lobby');
});

test('Desk separates crew permissions, cleans up departures and ignores stale poses',()=>{
  const {relay,pilot,c3,join,last,send}=desk();
  send('pilot',{type:'join',role:'observer'});
  assert.equal(relay.player,null);
  join('tag');
  const unitId=relay.player.id;
  const packet={type:'pose',seq:2,x:12,y:220,z:0,yaw:0,score:100,stage:0};
  pilot(packet);
  pilot({...packet,x:80,seq:1});
  pilot({...packet,x:1e9,seq:3});
  relay.tick(.1);
  assert.equal(last('c3').players[0].x,12);
  assert.equal(last('c3').players[0].score,0,'practice tags are private');
  assert.equal(last('c3').round.score,0);
  pilot({type:'cmd',op:'end'});
  assert.equal(last('pilot').type,'error');
  assert.equal(relay.round.phase,'active');
  pilot({type:'report',kind:'sos'});
  const report=last('c3').reports[0];
  c3('ackReport',{reportId:report.id});
  assert.equal(last('pilot').reports.length,0);
  c3('order',{unitId,text:'SkyPark',p:[139,240,-2]});
  c3('clearOrder',{unitId});
  assert.equal(last('pilot').log[0].kind,'clear');
  c3('order',{unitId,text:'Merlion',p:[-562,80,-316]});
  pilot({type:'close'});
  assert.equal(last('c3').orders.length,0);
  assert.equal(last('c3').players.length,0);
  const remaining=relay.round.time;
  relay.tick(.2);
  assert.equal(relay.round.time,remaining);
  join('delivery',2);
  pilot({...packet,seq:4},1);
  pilot({type:'close'},1);
  assert.notEqual(relay.player.id,unitId);
  assert.equal(relay.player.x,-245);
  assert.equal(last('pilot').channel,2);
});

test('Standalone desk bundles both frames, data and notices and drops network and persistence',async()=>{
  const html=await buildDesk();
  assert.ok(html===readFileSync(new URL('../preview/Skyport-Desk.html',import.meta.url),'utf8'),
    'The linked desk is out of date. Run npm run build.');
  assert.match(html,/connect-src 'none'/);
  assert.equal((html.match(/<iframe /g)||[]).length,2);
  assert.equal((html.match(/sandbox="allow-scripts allow-forms"/g)||[]).length,2);
  assert.doesNotMatch(html,/\b(?:src|href)="(?:https?:|\/)/i);
  const boot=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  new vm.Script(boot);
  const pkg=JSON.parse(boot.match(/runDesk\((\{"imports":.*\})\)\.catch\(/)[1]);
  assert(pkg.data['/data/marina.json'].buildings.length>2000);
  assert.deepEqual(pkg.data['/data/missions.json'],routes);
  assert.equal(pkg.c3.entry,'skyport/js/console.js');
  assert.equal(pkg.pilot.entry,'skyport/js/fly.js');
  const decoded=name=>Buffer.from(pkg.imports[name].split(',')[1],'base64').toString('utf8');
  for(const name of Object.keys(pkg.imports)) {
    assert(pkg.imports[name].startsWith('data:text/javascript;base64,'));
    if(name.startsWith('skyport/vendor/')) continue;
    assert.doesNotMatch(decoded(name),/\b(WebSocket|localStorage|sessionStorage|indexedDB|XMLHttpRequest)\b|\bfetch\(/);
  }
  assert.match(decoded(pkg.pilot.entry),/new globalThis\.DeskPort/);
  assert.match(decoded(pkg.c3.entry),/new globalThis\.DeskPort/);
  assert.match(decoded(pkg.c3.entry),/function quick\(\)/);
  assert.match(decoded(pkg.c3.entry),/Send assignment/);
  const embedded=await import(pkg.imports['skyport/shared/round.js']);
  assert.deepEqual(embedded.sites,sites);
  assert.deepEqual(new embedded.Round().snapshot(),new Round().snapshot());
});
