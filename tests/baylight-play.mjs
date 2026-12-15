import test from 'node:test';
import assert from 'node:assert/strict';
import {cards,hands,POWER,LAST,state,step,play,dispatch,replay,denied,progress,fraction,highlights} from '../web/baylight/game.js';
import {BaylightRoom} from '../cloud/baylight.mjs';
import {dropTarget} from '../web/baylight/gestures.js';
import {cameraRig,nextRide} from '../web/baylight/camera.js';
import {festival} from '../web/baylight/marina.js';
import {sites,at,distance} from '../web/baylight/reach.js';
const advance=(g,n)=>{for(let i=0;i<n;i++)step(g)};
const free=()=>{const g=state();g.charge.fill(1000);return g};

test('the ten cards have stable teams, independent of hand order',()=>{
  assert.equal(new Set(hands.flat()).size,cards.length);
  for(const [team,hand] of hands.entries()){
    assert.equal(hand.length,5);
    for(const id of hand){
      assert.equal(cards[id].team,team);
      assert.ok(denied(state(),'p',1-team,id,1));
    }
    const g=state();
    for(const id of [null,{},'8',-1,10,NaN,[],3.5])assert.ok(play(g,'p',team,id,1));
    assert.deepEqual(g,state());
  }
});

test('Skiff accelerates active teammates only. Frost holds them without rewinding or cancelling queued launches',()=>{
  const g=state(),orders=[];
  const send=(id,card,lane)=>assert.equal(dispatch(g,orders,id,cards[card].team,card,lane),'');
  send('a',1,1);send('b',6,1);
  const [first,second]=g.drones;
  assert.equal(fraction(g,first,.5),1/54);
  advance(g,2);assert.equal(progress(first,2),4/54);
  assert.equal(second.start,4);
  send('c',7,1);
  const frozen=fraction(g,first,2);
  assert.equal(fraction(g,first,2.9),frozen);
  advance(g,22);assert.ok(!g.lanes[1].frost);
  assert.equal(progress(first,24),frozen);
  assert.equal(progress(second,24),0);
  assert.equal(fraction(g,first,24.5),4.5/54);
  assert.match(play(g,'c',1,7,1),/recharging/);
  send('c',7,0);
  advance(g,7);
  assert.deepEqual(g,replay(orders,g.tick));
});

test('Frost buys time for a tower and never freezes the other paths',()=>{
  const g=free();
  play(g,'a',0,0,0);play(g,'b',0,0,1);
  advance(g,23);
  play(g,'f',1,7,0);play(g,'p',1,3,0,2);advance(g,21);
  assert.equal(g.lanes[1].hp,4);assert.equal(g.lanes[0].hp,5);
  assert.equal(g.drones.length,1);
  advance(g,11);
  assert.equal(g.score.stopped,1);assert.equal(g.drones.length,0);
  assert.equal(g.lanes[0].hp,5);
});

test('entry, centre and finish pads see different windows and survive upgrades and replay',()=>{
  for(const pad of [0,1,2]){
    const g=state(),orders=[];
    assert.equal(dispatch(g,orders,'a',0,2,1),'');
    assert.equal(dispatch(g,orders,'d',1,3,1,pad),'');
    advance(g,11);
    assert.equal(g.drones[0].hp,pad===2?9:8);
    assert.equal(dispatch(g,orders,'d',1,3,1),'');
    assert.equal(g.lanes[1].pulse.pad,pad);
    advance(g,38);
    assert.equal(g.lanes[1].pulse.level,2);
    assert.deepEqual(g,replay(orders,g.tick));
    assert.deepEqual(orders[1],[0,'d',3,1,pad]);
  }
});

test('a shared bonus is earned exactly once and does not debit either bank',()=>{
  const g=state(),orders=[];
  for(let i=0;i<POWER;i++){
    assert.match(dispatch(g,orders,'next',0,8,0),/unlock/);
    assert.equal(dispatch(g,orders,'pilot'+i,0,0,i%3),'');
    advance(g,11);
  }
  const charge=[...g.charge];
  assert.equal(dispatch(g,orders,'left',0,8,1),'');
  assert.deepEqual(charge,g.charge);
  assert.equal(g.drones.filter(d=>d.card===8).length,3);
  assert.deepEqual(g.power,[0,0]);
  assert.match(dispatch(g,orders,'right',0,8,2),/unlock/);
  assert.deepEqual(g,replay(orders,g.tick));
});

test('Nova needs live units, resolves immediately, and cannot score twice for the same unit',()=>{
  const g=state(),orders=[];
  for(let i=0;i<4;i++){
    assert.equal(dispatch(g,orders,'blue',1,i%2?7:5,i%3),'');
    advance(g,12);
  }
  assert.match(dispatch(g,orders,'blue',1,9,2),/path/);
  assert.equal(g.power[1],POWER);
  assert.equal(dispatch(g,orders,'red',0,1,2),'');
  assert.equal(dispatch(g,orders,'heavy',0,2,2),'');
  advance(g,13);
  assert.equal(dispatch(g,orders,'blue',1,9,2),'');
  assert.equal(g.score.stopped,4);assert.equal(g.score.saved,4);
  assert.equal(g.drones.length,1);assert.equal(g.drones[0].hp,6);
  assert.equal(g.power[1],0);
  assert.deepEqual(g,replay(orders,g.tick));
  assert.ok(highlights(orders,g.tick).some(e=>e.card===9));
});

test('the final wave waits for frozen units, then locks the outcome',()=>{
  const g=state(),orders=[];
  advance(g,LAST-1);
  dispatch(g,orders,'a',0,2,2);
  advance(g,50);dispatch(g,orders,'b',1,7,2);
  advance(g,41);assert.equal(g.winner,null);
  advance(g,4);assert.equal(g.winner,1);assert.equal(g.score.landed,3);
  assert.deepEqual(g,replay(orders,g.tick));
});

test('server rejects bad pads, wrong-team powers and imaginary rides without spending charge',()=>{
  const r=new BaylightRoom(),now=45000;
  const [a,d]=[0,1].map(team=>r.join({role:'pilot',name:'Player '+team,team},now,'key'+team));
  for(const p of [a,d])r.command(p,{type:'ready',ready:true},now);
  r.command(a,{type:'start'},now);
  const act=(p,card,pad,seq)=>r.command(p,{type:'play',seq,card,pad,lane:1,heat:1},now+3000);
  for(const [i,pad] of [-1,3,.1,null,'1',{},[1]].entries())assert.match(act(d,3,pad,i),/pad/);
  assert.match(act(a,6,0,0),/pad/);
  assert.match(act(a,9,undefined,1),/team/);
  assert.deepEqual(r.game,state());
  assert.equal(act(a,2,undefined,2),undefined);
  assert.equal(act(d,3,2,9),undefined);
  const view=id=>r.command(a,{type:'view',heat:1,view:[2,4,-34,-1,id]},now+3200);
  for(const value of [0,-1,1.1,'1',[],412])view(value);
  assert.equal(r.pilots[0].view,null);
  view(r.game.drones[0].id);
  assert.equal(r.pilots[0].view.length,5);
  const turn=(id,axes)=>r.command(a,{type:'view',heat:1,view:[2,4,-34,-1,id,...axes]},now+3500);
  const id=r.game.drones[0].id;
  for(const pair of [[0],[151,0],[0,-7],[0,35],['0',0],[0,null],[0,0,1]])turn(id,pair);
  turn(id+1,[50,8]);
  assert.equal(r.pilots[0].view.length,5);
  turn(id,[-85,13]);assert.deepEqual(r.pilots[0].view.slice(4),[id,-85,13]);
  const back=new BaylightRoom(r.save());back.advance(now+100000);
  assert.deepEqual(back.game,replay(back.orders,back.game.tick));
});

test('drop follows the route after rotation and respects a label over another path',()=>{
  const centers=[{x:50,y:70,ax:50,ay:100,width:64,height:44,visible:true}];
  const routes=[100,165,230].map(x=>Array.from({length:81},(_,i)=>[x,180-i*1.4]));
  const toward=(x,y,prior)=>dropTarget(x,y,centers,routes,42,prior,true);
  assert.deepEqual(toward(80,76),{lane:0});
  assert.deepEqual(toward(166,165),{lane:1,pad:0});
  assert.deepEqual(toward(162,121),{lane:1,pad:1});
  assert.deepEqual(toward(166,82),{lane:1,pad:2});
  assert.equal(toward(310,44),undefined);
  assert.equal(toward(133,144,{lane:0,pad:0}).lane,0);
  assert.equal(toward(143,144,{lane:0,pad:0}).lane,1);
  assert.deepEqual(dropTarget(50,70,centers,[],42),{lane:0});
});

test('a pinch pivots under the fingers and a close-up pan follows the same surface point',()=>{
  const rig=cameraRig({...festival,height:()=>0});
  rig.resize(393,500);rig.update(0,.1);
  const p=rig.hit(170,220);
  rig.grab([170,220],[170,220],1.6,.19);
  assert.ok(distance(p,rig.hit(170,220))<.0005);
  rig.grab([170,220],[210,246]);
  assert.ok(distance(p,rig.hit(210,246))<.0005);
});

test('all five travelling units stay in shot on both maps, and leaving a ride restores the camera',()=>{
  for(const land of [festival,{sites,at}]){
    const rig=cameraRig({...land,height:()=>.00038});
    rig.resize(390,485);rig.update(0,.1);
    const home=rig.project(...land.sites[0]);
    for(const card of hands[0])for(let lane=0;lane<land.sites.length;lane++){
      rig.toggle(true,lane,true);
      for(let i=0;i<=40;i++){
        rig.ride({lane,card,id:11,rank:1},i/40);
        rig.update(0,1);
        const {pos,up}=rig.mount,[x,y,ok]=rig.project(...pos,up);
        assert.ok(ok&&Math.abs(x-195)<1&&y>225&&y<340);
        assert.equal(rig.walk.ride,11);
        assert.ok(Math.hypot(rig.walk.x,rig.walk.z)<1);
      }
    }
    rig.toggle(false,0,true);rig.update(0,.1);
    assert.deepEqual(rig.project(...land.sites[0]),home);
  }
});

test('the C3 auto camera holds a moving piece, skips queued and nearly finished pieces, then returns to the beacon',()=>{
  const a={id:7,lane:1,start:3,end:54},b={id:10,lane:2,start:5,end:64};
  const g={tick:0,drones:[a,b]};
  assert.equal(nextRide(g,1,0),undefined);
  g.tick=6;
  assert.equal(nextRide(g,2,0),b);
  assert.equal(nextRide(g,1,b.id),b);
  g.tick=41;
  assert.equal(nextRide(g,1,0),b);
  assert.equal(nextRide(g,2,a.id),a);
  g.drones=[a];
  assert.equal(nextRide(g,1,b.id),undefined);
});

test('a ride orbits its current piece, shares the angle and eases back without turning the table',()=>{
  const land={...festival,height:()=>.00038},unit={lane:0,id:3,card:2,rank:0};
  const [camera,remote]=[cameraRig(land),cameraRig(land)];
  for(const rig of [camera,remote]){
    rig.resize(390,450);rig.toggle(true,0,true);
    rig.ride(unit,.37);rig.update(0,.03);
  }
  const before=camera.walk;
  camera.look(100,-110);camera.ride(unit,.37);camera.update(0,.03);
  const pose=camera.walk;
  assert.ok(Math.abs(pose.heading-before.heading)>1&&pose.pitch<before.pitch);
  const view=[0,0,0,0,unit.id,Math.round(pose.turn*180/Math.PI),Math.round(pose.lift*180/Math.PI)];
  remote.ride(unit,.37,view,1);remote.update(0,.03);
  assert.ok(Math.abs(remote.walk.heading-pose.heading)<.01&&Math.abs(remote.walk.pitch-pose.pitch)<.01);
  camera.ride(unit,.37,null,1.5);camera.update(0,.03);
  assert.ok(Math.abs(camera.walk.heading-before.heading)<.004);
  camera.ride({...unit,id:12},.37);camera.update(0,.03);
  assert.equal(camera.walk.turn,0);
});

test('the floating stage stays in frame during the glide from a phone or desktop table',()=>{
  const land={...festival,height:()=>.00038};
  for(const [w,h] of [[390,437],[320,254],[760,305],[988,731]]){
    const rig=cameraRig(land);
    rig.resize(w,h);rig.frameGame(true);
    for(let lane=0;lane<land.sites.length;lane++){
      rig.toggle(false,lane,true);rig.update(0,.02);
      rig.toggle(true,lane);
      const start=performance.now();
      let previous;
      for(let i=0;i<=54;i++){
        rig.update(start+i*20,.02);
        const [x,y,ok]=rig.project(...land.sites[lane],.009);
        assert.ok(ok&&x>0&&x<w&&y>0&&y<h,'glide left the bay');
        const point=[x/w,y/h];
        if(previous)assert.ok(distance(previous,point)<.05,'abrupt camera movement');
        previous=point;
      }
      assert.equal(rig.transition,false);
    }
  }
});
