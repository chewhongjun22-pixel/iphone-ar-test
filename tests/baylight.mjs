import test from 'node:test';
import assert from 'node:assert/strict';
import {state,step,play,replay,highlights,dispatch,cpu,HEALTH,LAST,WAVE,STEP} from '../web/baylight/game.js';
import {BaylightRoom} from '../cloud/baylight.mjs';
import {GRACE} from '../cloud/room.mjs';

const then=1234500;
const moves=(g,n)=>{for(let i=0;i<n;i++)step(g)};
const add=(room,i,t=then,side=i%2)=>room.join({name:'Crew '+i,role:'pilot',team:side},t,'private-'+i);
function group(n=5){
  const room=new BaylightRoom(),host=room.join({role:'watch',create:true},then,'control-token');
  const players=Array.from({length:n},(_,i)=>add(room,i));
  const watch=room.join({role:'watch'},then,'guest-token');
  return {room,host,players,watch};
}
function ready(room,players,at=then){
  for(const p of players)room.command(p,{type:'ready',ready:true},at);
}
const act=(card,lane,seq=1)=>({type:'play',card,lane,heat:1,seq});

test('Baylight rejects wrong-side cards, invalid lanes and team charge overdrafts',()=>{
  const g=state(),original=structuredClone(g);
  for(const kind of [-1,3,77,1.1,'1',null,{},NaN]){
    assert.ok(play(g,'u',0,kind,0));assert.ok(play(g,'u',0,0,kind));
  }
  assert.ok(play(g,'u',1,2,1));assert.deepEqual(g,original);
  assert.equal(play(g,'u',0,2,0),'');
  assert.match(play(g,'u',0,0,1),/Recharging/);
  assert.match(play(g,'v',0,2,1),/charge/);
  assert.equal(play(g,'v',0,0,0),'');
  assert.deepEqual(g.charge,[0,700]);
  moves(g,20);
  assert.deepEqual(g.charge,[140,840]);
});
test('The three towers can stop a dart, a whole swarm or a heavy delivery',()=>{
  for(const [drone,tower,count] of [[0,3,1],[1,4,4],[2,5,1]]){
    const g=state();
    play(g,'a',0,drone,2);
    if(tower===5)moves(g,30);
    play(g,'b',1,tower,2);
    moves(g,80);
    assert.equal(g.lanes[2].hp,HEALTH);assert.equal(g.score.stopped,count);
    assert.equal(g.stats.b.stops,count);assert.equal(g.score.saved,drone===2?3:count);
  }
});
test('Towers expire and can be upgraded once. Shields must recharge before reuse',()=>{
  const g=state();g.charge[1]=1000;
  assert.equal(play(g,'p',1,3,1),'');
  moves(g,10);assert.equal(play(g,'p',1,3,1),'');
  assert.equal(g.lanes[1].pulse.level,2);
  moves(g,10);assert.match(play(g,'p',1,3,1),/level 2/);
  play(g,'p',1,5,0);moves(g,70);
  assert.equal(g.lanes[0].shield,null);assert.equal(g.lanes[1].pulse,null);
  assert.match(play(g,'p',1,5,0),/recharging/);
  moves(g,40);assert.equal(play(g,'p',1,5,0),'');
});
test('A final launch plays out and a game cannot change after the outcome',()=>{
  const g=state();
  moves(g,LAST-1);assert.equal(play(g,'p',0,2,1),'');step(g);
  assert.equal(g.winner,null);assert.match(play(g,'p',0,0,0),/flight/);
  moves(g,90);assert.equal(g.winner,1);assert.equal(g.lanes[1].hp,2);
  const ended=structuredClone(g);step(g);assert.ok(play(g,'p',0,2,2));assert.deepEqual(g,ended);
});
test('Two flipped beacons win. Replays are identical even with many same-tick choices',()=>{
  const g=state(),orders=[];
  for(const lane of [0,1]){
    const order=(id,card)=>assert.equal(dispatch(g,orders,id,0,card,lane),'');
    order('A',1);order('B',0);moves(g,100);
  }
  assert.equal(g.winner,0);assert.equal(g.score.claimed,2);assert.equal(g.lanes[2].hp,HEALTH);
  assert.deepEqual(replay(orders,g.tick),g);
});
test('Seeded rivals obey charge and both teams can win on the current rules',()=>{
  let attacks=0;
  for(let seed=1;seed<=100;seed++){
    const g=state(),orders=[];
    while(g.winner===null){
      step(g);cpu(g,orders,0,seed);cpu(g,orders,1,seed);
      assert.ok(g.tick<LAST+80&&g.charge.every(c=>c>=0&&c<=1000));
    }
    attacks+=g.winner===0;
    assert.ok(orders.length<100);
    assert.deepEqual(replay(orders,g.tick),g);
  }
  assert.ok(attacks>=30&&attacks<=70,'bot matches should remain competitive');
});
test('Five seats, both roles, spectators and host permission checks',()=>{
  const {room,host,players,watch}=group();
  assert.equal(host.host,true);assert.equal(watch.host,false);
  assert.match(add(room,5).error,/five/);
  assert.match(room.command(host,{type:'demo'},then),/empty/);
  assert.match(room.command(watch,{type:'start'},then),/host/);
  for(const p of players)room.command(p,{type:'team',team:0},then);
  ready(room,players);assert.equal(room.canStart,false);
  room.command(players[3],{type:'team',team:1},then);
  assert.equal(room.pilots[3].ready,false);
  ready(room,players);assert.equal(room.canStart,true);
  room.command(host,{type:'start'},then);
  assert.match(add(room,5).error,/play/);
  room.command(players[2],{type:'ready',ready:false},then+2999);
  assert.equal(room.phase,'lobby');assert.ok(room.pilots.every(p=>!p.ready));
  ready(room,players,then+4000);
  room.command(players[0],{type:'start'},then+4100);room.advance(then+7100);
  for(const msg of [{type:'result',winner:0},{...act(0,0),heat:2},act(4,0),act(0,9)])room.command(players[0],msg,then+7100);
  room.command(watch,act(0,0),then+7100);
  assert.equal(room.orders.length,0);
  room.command(players[0],act(0,0,2),then+7110);
  room.command(players[0],act(0,1,2),then+8120);
  assert.equal(room.orders.length,1);
  assert.doesNotMatch(JSON.stringify(room.snapshot(then+8120)),/private-|token|resume|lastFocus|seq/);
});
test('Dropped pilots regain their team and the CPU returns control. Storage restarts keep results and replay',()=>{
  const {room,host,players}=group(2);ready(room,players);room.command(host,{type:'start'},then);
  const t=then+3000;
  room.command(players[0],act(1,0),t+10);
  room.disconnect(players[1].id,t+100);
  assert.deepEqual(room.auto,[false,true]);
  const loaded=new BaylightRoom(JSON.parse(JSON.stringify(room.save())));
  loaded.advance(t+2300);
  const back=loaded.join({role:'pilot',resume:'private-1',team:0},t+2400,'other');
  assert.equal(back.id,players[1].id);
  assert.deepEqual(loaded.auto,[false,false]);assert.equal(loaded.pilots[1].team,1);
  loaded.advance(t+90000);
  const game=loaded.snapshot(t+90000);assert.equal(game.phase,'results');
  assert.deepEqual(replay(game.orders,game.game.tick),game.game);
  assert.equal(loaded.command(host,{type:'rematch',swap:true},t+91000),undefined);
  assert.equal(loaded.heat,2);assert.deepEqual(loaded.pilots.map(p=>p.team),[1,0]);
  assert.equal(loaded.orders.length,0);assert.equal(loaded.game.score.sent,0);
});
test('C3 demo yields immediately to a real seat. A single player can also play CPU',()=>{
  const {room,host}=group(0);
  room.command(host,{type:'demo'},then);room.advance(then+6500);
  assert.ok(room.demo&&room.orders.length>0);
  const now=then+7100;
  const first=add(room,0,now,1);
  assert.equal(room.demo,false);assert.equal(room.phase,'lobby');
  ready(room,[first],now);room.command(first,{type:'start'},now);
  assert.deepEqual(room.auto,[true,false]);
  room.advance(now+3000+WAVE*STEP);
  assert.ok(room.game.score.sent>0);
  room.disconnect(first.id,now+30000);
  room.advance(now+120000);
  const newPlayer=add(room,2,now+120010);
  assert.ok(newPlayer.id&&room.canStart===false);assert.equal(room.heat,2);
  assert.match(room.join({role:'pilot',resume:'private-0'},now+120010+GRACE,'no').error,/expired/);
});

test('A late viewer can recover the two captures and early defence even after the log rolls over',()=>{
  const g=state(),orders=[];
  const send=(id,card,lane)=>assert.equal(dispatch(g,orders,id,Math.floor(card/3),card,lane),'');
  send('a',1,0);send('d',4,0);
  moves(g,80);
  for(const lane of [1,2]){
    send('a',1,lane);send('b',0,lane);
    moves(g,100);
  }
  assert.equal(g.winner,0);
  assert.equal(g.events.some(e=>e.key==='catch'),false);
  const moments=highlights(orders,g.tick);
  assert.equal(moments[0].key,'flip');
  assert.deepEqual(moments.filter(e=>e.key==='flip').map(e=>e.lane),[2,1]);
  const stop=moments.find(e=>e.key==='catch');
  assert.ok(stop&&stop.actor==='d');
  for(const e of moments){
    const at=replay(orders,e.t);
    assert.ok(at.events.some(event=>event.id===e.id));
  }
});
test('A player-created match has a captain, room isolation, and no guest controller',()=>{
  const room=new BaylightRoom(),p=add(room,1);
  const guest=room.join({role:'watch'},then+10,'never-used');
  assert.equal(room.captain,p.id);
  assert.equal(guest.host,false);
  assert.match(room.command(guest,{type:'start'},then+11),/host/);
  ready(room,[p],then+12);
  room.command(p,{type:'start'},then+13);
  assert.deepEqual(room.auto,[true,false]);
  room.advance(then+3014);
  const other=new BaylightRoom();
  assert.equal(other.game.score.sent,0);
  room.command(p,act(3,1),then+3020);
  assert.equal(other.game.lanes[1].pulse,null);
  room.advance(then+200000);
  assert.equal(room.phase,'results');
  assert.equal(room.game.winner,0);
  assert.equal(other.phase,'lobby');
  assert.equal(other.game.tick,0);
});

test('Shared marks and viewpoints stay bounded, attributed and independent of the match',()=>{
  const {room,host,players,watch}=group();
  const initial=structuredClone(room.game),a=players[0],b=players[1];
  const cmd=(actor,type,options,ms=0)=>room.command(actor,{type,heat:room.heat,...options},then+ms);
  const shot=()=>room.snapshot(then+1000);
  const line=[-434,0,1,-32,270,-306],view=[215,-146,162,-11];
  for(const invalid of [null,'bad',{},[0],[1.3,0],[NaN,1],[0,Infinity],[0,'5'],[900,900],Array(50).fill(0)]){
    cmd(a,'mark',{line:invalid});
  }
  for(const invalid of [[],[1,2,3],[5,5,181,1],[11,11,0,77],[1001,0,1,2],[0,0,NaN,0],[0,0,'0',0]]){
    cmd(a,'view',{view:invalid});
  }
  for(const actor of [watch,{id:'stranger'}]){
    cmd(actor,'mark',{line});cmd(actor,'view',{view});
  }
  cmd(host,'view',{view});cmd(a,'mark',{line,heat:0});
  cmd(b,'view',{view,heat:0});
  assert.deepEqual(shot().marks,[]);
  assert.ok(shot().players.every(p=>!p.view));
  cmd(a,'mark',{line,id:b.id});cmd(host,'mark',{line:[0,0]});cmd(a,'view',{view});
  cmd(a,'mark',{line:[1,2]},40);cmd(a,'view',{view:[0,0,0,0]},40);
  assert.deepEqual(shot().marks,[{id:'watch',line:[0,0]},{id:a.id,line}]);
  assert.deepEqual(shot().players[0].view,view);
  assert.deepEqual(room.game,initial);
  assert.deepEqual(room.orders,[]);
  const back=new BaylightRoom(room.save());
  assert.deepEqual(back.snapshot(then+70).marks,shot().marks);
  assert.equal(new BaylightRoom().snapshot(then).marks.length,0);
  cmd(host,'mark',{line:[]},80);
  cmd(a,'view',{view:null},90);
  assert.equal(shot().marks.length,1);
  assert.ok(!shot().players[0].view);
  for(const player of players)cmd(player,'mark',{line},350);
  ready(room,players,then+400);cmd(host,'start',{},420);
  room.advance(then+3500);
  assert.equal(room.phase,'playing');
  assert.equal(shot().marks.length,5);
  cmd(a,'view',{view},3600);
  room.disconnect(a.id,then+3800);
  assert.equal(shot().marks.length,4);assert.ok(!shot().players[0].view);
  room.advance(then+120000);
  cmd(b,'mark',{line:[]},120010);assert.equal(shot().marks.length,4);
  assert.deepEqual(room.game,replay(room.orders,room.game.tick));
  cmd(host,'rematch',{},120020);
  assert.deepEqual(shot().marks,[]);assert.ok(shot().players.every(p=>!p.view));
});

test('A resumed seat starts with no stale viewpoint and empty updates do not advance the room',()=>{
  const {room,players:[seat]}=group();
  const revision=room.revision;
  const send=view=>room.command(seat,{type:'view',heat:room.heat,view},then);
  send(null);
  room.command(seat,{type:'mark',heat:room.heat,line:[]},then);
  assert.equal(room.revision,revision);
  assert.ok(!room.viewChanged);
  send([100,-50,90,12]);
  assert.ok(room.snapshot(then).players[0].view);
  const resume=room.pilots[0].token;
  assert.equal(room.join({role:'pilot',resume},then+1,'new').id,seat.id);
  assert.ok(!room.snapshot(then+1).players[0].view);
});

test('Map choice belongs to the room. A saved game without a map still opens Kestrel Reach',()=>{
  const game=new BaylightRoom();
  const saved=game.save();delete saved.map;delete saved.round;saved.heat=3;
  assert.equal(new BaylightRoom(saved).round,3);
  assert.equal(new BaylightRoom(saved).map,'reach');
  for(const bad of ['constructor','__proto__','',true,['marina'],null,9]){
    assert.match(game.join({role:'watch',create:true,map:bad},then,'guest').error,/map/);
  }
  const owner=game.join({role:'watch',create:true,map:'marina'},then,'host');
  assert.equal(owner.host,true);
  game.join({role:'pilot',team:0,name:'Sky',map:'reach'},then,'guest');
  assert.equal(game.snapshot(then).map,'marina');
  assert.equal(game.snapshot(then).hosted,true);
  const back=new BaylightRoom(JSON.parse(JSON.stringify(game.save())));
  assert.equal(back.snapshot(then).map,'marina');
  assert.equal(back.join({role:'watch',resume:'host'},then,'new').host,true);
});

test('Changing maps preserves all five seats, drops old views and marks, and invalidates in-flight lobby commands',()=>{
  const {room,players,watch,host}=group();
  const switchTo=(actor,map,heat=room.heat)=>room.command(actor,{type:'map',heat,map},then);
  ready(room,players);
  const first=players[0],heat=room.heat;
  room.command(first,{type:'view',view:[10,-30,40,0],heat},then);
  for(const actor of [first,host])room.command(actor,{type:'mark',heat,line:[33,27]},then);
  const before=room.snapshot(then);
  assert.equal(before.marks.length,2);
  assert.ok(before.players[0].view);
  for(const actor of [watch,...players])assert.match(switchTo(actor,'marina'),/host/);
  assert.match(switchTo(host,'bad'),/map/);
  switchTo(host,'reach');
  assert.deepEqual(room.snapshot(then),before);
  room.disconnect(players[4].id,then);
  assert.equal(switchTo(host,'marina'),undefined);
  assert.match(switchTo(host,'reach',heat),/round/);
  assert.equal(room.heat,heat+1);
  const resumed=room.join({role:'pilot',resume:'private-4'},then+1,'new');
  assert.equal(resumed.id,players[4].id);
  room.command(first,{type:'ready',ready:true,heat},then+1);
  room.command(first,{type:'view',view:[10,-30,40,0],heat},then+1);
  room.command(host,{type:'mark',heat,line:[33,27]},then+1);
  const next=room.snapshot(then+1);
  assert.equal(next.map,'marina');assert.equal(next.round,1);
  assert.deepEqual(next.marks,[]);
  assert.ok(next.players.every(p=>p.online&&!p.ready&&!p.view));
  const seats=s=>s.players.map(p=>[p.id,p.name,p.team]);
  assert.deepEqual(seats(next),seats(before));
  ready(room,players,then+2);
  room.command(host,{type:'start',heat},then+2);
  assert.equal(room.phase,'lobby');
  room.command(host,{type:'start',heat:room.heat},then+2);
  assert.equal(room.phase,'countdown');
  assert.match(room.command(host,{type:'map',heat:room.heat,map:'reach'},then+5200),/round/);
  assert.equal(room.phase,'playing');
  assert.equal(room.map,'marina');
  room.advance(then+90000);
  const done=room.snapshot(then+90000);
  assert.equal(done.phase,'results');
  assert.deepEqual(replay(done.orders,done.game.tick,null,done.map),done.game);
  room.command(host,{type:'rematch',heat:room.heat,swap:true},then+92000);
  assert.equal(room.phase,'lobby');assert.equal(room.map,'marina');assert.equal(room.round,2);
  assert.deepEqual(room.pilots.map(p=>p.team),before.players.map(p=>1-p.team));
});

test('In a phone-created room only the current captain chooses the map',()=>{
  const room=new BaylightRoom();
  const first=room.join({role:'pilot',team:0,name:'Blue',map:'marina',create:true},then,'phone');
  const second=add(room,1);
  assert.equal(room.snapshot(then).hosted,false);
  assert.equal(room.map,'marina');
  const change={type:'map',heat:1,map:'reach'};
  assert.match(room.command(second,change,then),/host/);
  room.disconnect(first.id,then,true);
  assert.equal(room.command(second,change,then+1),undefined);
  assert.equal(room.map,'reach');
});
