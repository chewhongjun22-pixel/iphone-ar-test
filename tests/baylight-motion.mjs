import test from 'node:test';
import assert from 'node:assert/strict';
import {gestures,lookMotion} from '../web/baylight/gestures.js';
import {cameraRig,viewInterval} from '../web/baylight/camera.js';
import {festival} from '../web/baylight/marina.js';
import {toRad,wrap} from '../web/baylight/reach.js';
import {OrbitDrag} from '../web/skyport/orbit.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} did not reach ${b}`);

test('the BTO orbit follows the same arc at low and high refresh rates, without a release spin',()=>{
  for(const hz of [15,24,30,60,90,120,144]){
    let yaw=0,elevation=.8;
    const drag=new OrbitDrag((turn,rise)=>{yaw+=turn;elevation+=rise});
    drag.add(100,60,elevation,.34,1.52);
    for(let i=1;i<=hz;i++){
      assert.ok(drag.step(1/hz));
      const k=1-Math.exp(-6.3*i/hz);
      near(yaw,-.6*k);near(elevation,.8+.3*k);
    }
    drag.step(.25);
    near(yaw,-.6);near(elevation,1.1);
    assert.equal(drag.step(1),false);
    // A single wide sweep must keep the same sign beyond half a turn.
    drag.add(680,1000,elevation,.34,1.52);
    drag.step(2);near(yaw,-4.68);near(elevation,1.52);
    drag.add(0,-4,elevation,.34,1.52);
    drag.step(1/60);assert.ok(elevation<1.52);
    drag.clear();assert.equal(drag.step(1),false);
  }
});

test('a drag starts gently after idle and catches up on a slow display',()=>{
  let yaw=0;
  const drag=new OrbitDrag(turn=>{yaw+=turn});
  for(const now of [100,60000]){
    const start=yaw;
    drag.add(100,0,.8,.34,1.52);
    drag.tick(now);
    near(yaw-start,-.6*(1-Math.exp(-6.3/60)));
    drag.tick(now+100);
    near(yaw-start,-.6*(1-Math.exp(-6.3*(.1+1/60))));
    drag.clear();
    assert.equal(drag.tick(now+3000),false);
  }
});

test('opening a round keeps orbit, zoom enables direct panning, and first person pulls the scene',()=>{
  for(const [w,h] of [[320,248],[390,724],[1440,900]]){
    const rig=cameraRig({...festival,height:()=>0});
    rig.resize(w,h);rig.frameGame(true);rig.update(0,0);
    assert.equal(rig.close,false);
    const yaw=rig.heading,elevation=rig.elevation;
    const shore=[-.3*Math.sin(yaw),.3*Math.cos(yaw)];
    const [x]=rig.project(...shore);
    rig.look(100,60);rig.update(0,0);
    assert.ok(rig.project(...shore)[0]>x);
    near(wrap(rig.heading-yaw),.6);near(rig.elevation-elevation,.3);
    rig.look(0,500);rig.look(0,-10);
    near(rig.elevation,1.47);
    rig.reset(0);rig.update(0,0);
    const centre=[w/2,h/2],point=rig.hit(...centre);
    rig.grab(centre,centre,1.15);
    assert.ok(rig.close);
    const [u,v]=rig.project(...point);
    rig.grab([u,v],[u+32,v-20]);
    const [a,b]=rig.project(...point);
    near(a-u,32);near(b-v,-20);
    rig.toggle(true,0,true);rig.update(0,0);
    const start=rig.walk,beacon=festival.sites[0],old=rig.project(...beacon);
    rig.look(48,-40);rig.update(0,0);
    const moved=rig.project(...beacon);
    near(wrap(rig.walk.heading-start.heading),-.192);near(rig.walk.pitch-start.pitch,-.16);
    assert.ok(moved[0]>old[0]&&moved[1]<old[1]);
    near(rig.walk.x,start.x);near(rig.walk.z,start.z);
  }
});

test('sparse look samples move the view on every display frame and finish at the exact aim',()=>{
  for(const hz of [30,60,90,120,144]){
    let x=0,y=0,at=0,previous=0;
    const motion=lookMotion((u,v)=>{x+=u;y+=v});
    for(let i=0;i<=hz*1.2;i++){
      const now=1000*i/hz;
      while(at<=now&&at<1000){
        motion.add(8,-2,at);
        at+=40;
      }
      motion.step(now);
      if(now>160&&now<960)near(x-previous,200/hz);
      previous=x;
    }
    near(x,200);near(y,-50);
    assert.equal(motion.active,false);
    assert.equal(motion.step(8000),false);
  }
});

test('a coalesced drag, direction reversal or pause cannot lose or repeat a delta',()=>{
  let x=0,y=0;
  const motion=lookMotion((u,v)=>{x+=u;y+=v});
  motion.add(100,55,17);
  motion.step(15);
  near(x,0);
  motion.step(25);
  assert.ok(x>0&&x<100);
  const previous=x;
  motion.step(23);
  near(x,previous);
  motion.add(-25,-35,29);
  motion.add(-14,-63,29);
  motion.step(77);
  motion.add(-6,3,231);
  motion.step(400);
  near(x,55);near(y,-40);
  motion.add(400,300,410);
  motion.clear();
  assert.equal(motion.step(500),false);
  near(x,55);near(y,-40);
});

function viewer(){
  const rig=cameraRig({...festival,height:()=>.00038});
  rig.resize(1300,810);
  rig.toggle(true,0,true);
  return (value,now,cut=false)=>{
    const moving=rig.follow(value,cut,now);
    rig.update(now,.016);
    return {...rig.walk,moving};
  };
}

test('shared first person travels uniformly between phone packets, including a packet on a frame boundary',()=>{
  const sample=viewer(),step=viewInterval/12;
  sample([0,0,0,0],0,true);
  for(let i=0;i<=60;i++){
    const next=Math.floor(i/12)+1;
    const p=sample([next*12,-next*6,next*6,-next*3],i*step);
    near(p.x,i*.001);near(p.z,-i*.0005);
    near(p.heading,i*.5*toRad);near(p.pitch,-i*.25*toRad);
  }
  const end=sample([72,-36,36,-18],10000);
  near(end.x,.072);near(end.z,-.036);
  assert.equal(end.moving,false);
  assert.deepEqual(sample([72,-36,36,-18],20000),end);
});

test('C3 crosses the heading seam by the short arc, handles early packets and cuts immediately on source changes',()=>{
  const sample=viewer();
  sample([0,0,179,6],0,true);
  const a=[12,0,-179,6];
  sample(a,100);
  const mid=sample(a,100+viewInterval/2);
  near(Math.abs(mid.heading),Math.PI);
  const change=sample([20,0,-177,5],100+viewInterval/2);
  near(change.x,mid.x);near(wrap(change.heading-mid.heading),0);
  const cut=sample([19,1,88,9],212,true);
  near(cut.heading,88*toRad);near(cut.x,.019);assert.equal(cut.moving,false);
  const jump=sample([160,-15,6,4],244);
  near(jump.x,.16);assert.equal(jump.moving,false);
});

test('holding, reversing and releasing the controls integrates the same walk at different frame rates',t=>{
  const win=new EventTarget(),doc=Object.assign(new EventTarget(),{querySelector:()=>null});
  const before={document:globalThis.document,addEventListener:globalThis.addEventListener};
  globalThis.document=doc;
  globalThis.addEventListener=win.addEventListener.bind(win);
  t.after(()=>{
    for(const [key,old] of Object.entries(before)){
      if(old===undefined)delete globalThis[key];else globalThis[key]=old;
    }
  });
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const key=(type,key)=>win.dispatchEvent(Object.assign(new Event(type),{key}));
  for(const hz of [10,30,60,144]){
    let distance=0,touches=0,refresh=0;
    const rig={ground:true,move(x,y,dt){distance+=x*dt},look(){}};
    const canvas=Object.assign(new EventTarget(),{parentElement:{querySelectorAll:()=>[]}});
    const input=gestures(canvas,{},rig,{changed(){refresh++},touch(){touches++}});
    now=0;key('keydown','ArrowRight');
    for(let i=1;i<=hz;i++){
      key('keydown','ArrowRight');
      input.step(now=i*1000/hz);
    }
    near(distance,1-.042*(1-Math.exp(-1/.042)));
    assert.equal(touches,1,'auto-repeat must not reset steering');
    key('keydown','ArrowLeft');
    assert.equal(input.step(now+=20),false);
    const idle=refresh,stopped=distance;
    now+=900;key('keyup','ArrowRight');
    assert.ok(refresh>idle);
    input.step(now+=10);
    assert.ok(distance<stopped&&distance>stopped-.002,'catch-up jump after opposite inputs');
    win.dispatchEvent(new Event('blur'));
    const end=distance;
    assert.equal(input.step(now+=3000),false);
    near(distance,end);
    assert.equal(input.steering,false);
    input.dispose();
  }
});
