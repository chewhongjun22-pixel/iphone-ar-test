import test from 'node:test';
import assert from 'node:assert/strict';
import {state,step,dispatch,replay,cpu,withoutKeepers,highlights,LAST,PROTOCOL,fraction,progress,compareDocks} from '../web/baylight/game.js';
import {isShow,docks,lights} from '../web/baylight/festival.js';
import {BaylightRoom} from '../cloud/baylight.mjs';

const advance=(g,t)=>{while(g.tick<t&&g.winner===null)step(g)};
const storm=()=>state('marina');
const play=(g,card,pad,id='p')=>dispatch(g,[],id,[3,4,5,7,9].includes(card)?1:0,card,0,pad);

test('one stage, four explicit docks and no hidden or cross-team actions',()=>{
  const g=storm(),orders=[];
  assert.equal(PROTOCOL,3);assert.equal(g.lanes.length,1);
  assert.equal(g.lanes[0].hp,lights);assert.equal(docks.length,4);
  const before=structuredClone(g);
  for(const [team,card,lane,pad] of [[0,0,1],[0,0,2],[0,0,0,0],[1,0,0],[1,3,0,4],[1,4,0,-1],
    [1,3,0,.3],[1,4,0,'1'],[1,3,0,null],[1,3,0],[1,4,0],[1,5,0],[1,7,0],[1,9,0],[1,9,0,1]]){
    assert.ok(dispatch(g,orders,'p',team,card,lane,pad));
  }
  assert.deepEqual(g,before);assert.deepEqual(orders,[]);
  assert.equal(play(g,3,1,'a'),'');
  const locked=structuredClone(g);
  assert.match(play(g,4,1,'b'),/already/);assert.deepEqual(g,locked);
  assert.equal(play(g,3,2,'b'),'');
  assert.deepEqual(g.lanes[0].stations.map(s=>s?.owner),[undefined,'a','b',undefined]);
  advance(g,25);assert.equal(play(g,3,1,'a'),'');
  assert.equal(g.lanes[0].stations[1].level,2);
  assert.equal(g.lanes[0].stations[2].level,1);
  advance(g,101);assert.equal(g.lanes[0].stations[2],null);
  assert.equal(g.lanes[0].stations[1].level,2);
  assert.equal(state().lanes.length,3);
});

test('one placement alone can change the winner with identical cards, costs, players and timing',()=>{
  const games=docks.map((_,pad)=>{
    const orders=[],g=storm();
    for(const [t,card] of [[0,2],[40,5],[120,2],[240,2],[360,2]]){
      advance(g,t);
      assert.equal(dispatch(g,orders,card===5?'keeper':'wind',card===5?1:0,card,0,card===5?pad:undefined),'');
    }
    advance(g,LAST+100);
    assert.deepEqual(replay(orders,g.tick,null,'marina'),g);
    assert.equal(withoutKeepers(orders).winner,0);
    const copy=structuredClone(orders),results=compareDocks(orders,1);
    assert.deepEqual(results.map(r=>r.hp),[0,0,3,3]);
    assert.equal(results.find(r=>r.chosen).tick,g.tick);
    assert.deepEqual(orders,copy);
    assert.ok(highlights(orders,g.tick,'marina').length);
    return g;
  });
  assert.deepEqual(games.map(g=>g.winner),[0,0,1,1]);
  assert.equal(games[3].byPad[3].saved,3);assert.equal(games[3].lanes[0].hp,3);
  assert.deepEqual(games[0].charge,games[1].charge);
});

test('comparing docks reports an invalid later placement instead of quietly dropping that move',()=>{
  const orders=[[0,'a',3,0,0],[12,'b',4,0,2]];
  const rows=compareDocks(orders,0);
  assert.equal(rows[2].conflict,1);
  assert.match(rows[2].error,/already/);
  assert.equal(rows[2].winner,undefined);
  assert.equal(rows[0].winner,1);
  assert.equal(rows[0].chosen,true);
  assert.equal(compareDocks(orders,1)[0].conflict,1);
  assert.deepEqual(compareDocks([[0,'a',2,0]],0),[]);
});

test('local Frost stops only the pieces inside the area and Nova cannot reach another dock',()=>{
  const g=storm();
  play(g,0,undefined,'a');advance(g,20);play(g,0,undefined,'b');
  assert.equal(play(g,7,1,'c'),'');
  const [first,second]=g.drones;
  assert.equal(fraction(g,first,20.9),.5);
  assert.ok(fraction(g,second,20.9)>0);
  advance(g,25);assert.equal(progress(first,g.tick),.5);
  assert.equal(progress(second,g.tick),.125);
  g.power[1]=4;
  assert.match(play(g,9,3,'d'),/range/);
  assert.equal(play(g,9,0,'d'),'');
  assert.deepEqual(g.drones.map(d=>d.owner),['a']);
  assert.equal(g.byPad[0].saved,1);
});

test('announced gusts accelerate travel, never stack with boost, and a shield catches crossings',()=>{
  const g=storm();advance(g,160);assert.equal(g.events[0].key,'gust');
  play(g,0,undefined,'a');play(g,6,undefined,'b');play(g,5,0,'c');
  assert.equal(fraction(g,g.drones[0],160.5),.025);
  advance(g,164);
  assert.equal(g.byPad[0].saved,3);assert.equal(g.drones.length,0);
  assert.equal(g.lanes[0].shield,null);
});

test('every dock, bonus, last arrival and both winners replay across a seeded set of matches',()=>{
  let holds=0;
  const cards=new Set(),slots=new Set();
  for(let seed=0;seed<120;seed++){
    const g=storm(),orders=[];
    while(g.winner===null&&g.tick<850){
      step(g);cpu(g,orders,0,seed);cpu(g,orders,1,seed);
    }
    assert.ok(g.winner!==null&&g.tick<=820);
    assert.deepEqual(replay(orders,g.tick,null,'marina'),g);
    assert.equal(g.score.saved,g.byPad.reduce((n,p)=>n+p.saved,0));
    assert.equal(g.score.landed+g.lanes[0].hp,lights);
    for(const [,,card,lane,pad]of orders){
      assert.equal(lane,0);cards.add(card);if(pad!==undefined)slots.add(pad);
    }
    holds+=g.winner;
  }
  assert.equal(slots.size,4);assert.equal(cards.size,10);
  assert.ok(holds>30&&holds<90,'both teams should win regularly');
});

test('room owner selects rules, stale lanes are refused and pad ownership survives rejoin, storage and rematch',()=>{
  const room=new BaylightRoom(),now=100000;
  const host=room.join({create:true,role:'watch',map:'marina'},now,'host');
  assert.ok(isShow(room.game));
  const players=Array.from({length:5},(_,i)=>room.join({role:'pilot',team:i%2,name:'Player '+i},now,'t'+i));
  assert.ok(room.join({role:'pilot',team:0,name:'Six'},now,'t6').error);
  for(const p of players)room.command(p,{type:'ready',ready:true},now);
  room.command(host,{type:'start'},now);
  const t=now+3000;
  room.command(players[1],{type:'focus',heat:1,lane:2},t);
  assert.equal(room.pilots[1].focus,-1);
  const put=(p,seq,lane,pad)=>room.command(p,{type:'play',heat:1,seq,lane,pad,card:3},t);
  assert.ok(put(players[1],1,1,2));
  assert.ok(put(players[1],2,0));
  assert.equal(room.orders.length,0);
  assert.equal(put(players[1],3,0,3),undefined);
  put(players[1],3,0,3);
  assert.equal(room.orders.length,1);
  room.disconnect(players[1].id,t+50);
  const back=new BaylightRoom(room.save());
  assert.equal(back.join({role:'pilot',resume:'t1'},t+130,'other').id,players[1].id);
  assert.equal(back.game.lanes[0].stations[3].owner,players[1].id);
  back.advance(t+81000);assert.equal(back.phase,'results');
  assert.deepEqual(replay(back.orders,back.game.tick,null,back.map),back.game);
  back.command(host,{type:'rematch',heat:1},t+82000);
  assert.deepEqual(back.game,storm());
  back.command(host,{type:'map',map:'reach',heat:2},t+83000);
  assert.deepEqual(back.game,state());
});

test('teammates contend for one charge bank and a rejected move never changes the replay',()=>{
  const room=new BaylightRoom(),host=room.join({role:'watch',create:true,map:'marina'},0,'owner');
  const seats=[0,0,1,1,1].map((team,n)=>room.join({role:'pilot',team,name:'Seat '+n},0,'seat'+n));
  for(const p of seats)room.command(p,{type:'ready',ready:true,heat:1},0);
  room.command(host,{type:'start',heat:1},0);
  const put=(i,seq,card,pad)=>room.command(seats[i],{type:'play',heat:1,seq,card,lane:0,pad},3000);
  assert.equal(put(2,1,3,1),undefined);
  assert.match(put(3,1,4,1),/already/);
  assert.equal(put(3,2,4,2),undefined);
  assert.match(put(4,1,5,3),/charge/);
  assert.equal(put(0,1,2),undefined);
  assert.match(put(1,1,6),/charge/);
  assert.equal(put(1,2,0),undefined);
  assert.deepEqual(room.game.charge,[0,0]);
  assert.deepEqual(room.game.power,[2,2]);
  assert.equal(room.orders.length,4);
  room.advance(10100);
  assert.deepEqual(replay(room.orders,room.game.tick,null,'marina'),room.game);
});

test('a pre-upgrade room keeps its seats and drops orders tied to the old board',()=>{
  const room=new BaylightRoom();
  const p=room.join({role:'pilot',create:true,map:'marina',team:1,name:'A'},0,'seat');
  const old=room.save();old.game=state();old.phase='playing';old.orders=[[0,p.id,3,2]];
  const restored=new BaylightRoom(old);
  assert.equal(restored.phase,'lobby');assert.equal(restored.heat,2);
  assert.equal(restored.pilots[0].id,p.id);assert.equal(restored.pilots[0].token,'seat');
  assert.deepEqual(restored.orders,[]);assert.deepEqual(restored.game,storm());
});
