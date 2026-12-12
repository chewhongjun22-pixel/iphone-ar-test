// Exercise C3's frame callback with the bundled Three.js camera and drone.
// Stand in for the DOM, WebGL renderer and animation scheduler only.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {PerspectiveCamera,Scene,Vector3} from '../public/vendor/three.module.js';
import {sites} from '../public/shared/round.js';
import {Replay} from '../public/js/replay.js';

test('C3 renders the first desktop frame and aligns labels after panel, size and projector changes',async t=>{
  const vendor=name=>new URL('../public/vendor/'+name,import.meta.url).href;
  const urls=new Map([
    ['three',vendor('three.module.js')],
    ['three/addons/utils/BufferGeometryUtils.js',vendor('BufferGeometryUtils.js')],
    ['./world.js','data:text/javascript,export const createWorld=canvas=>canvas.world']
  ]);
  const hooks=registerHooks({resolve(name,context,next){
    return urls.has(name)?{shortCircuit:true,url:urls.get(name)}:next(name,context);
  }});
  t.after(()=>hooks.deregister());
  const ctx=new Proxy({}, {get:(o,k)=>o[k]??(()=>ctx)});
  const panel={hidden:false},north={style:{}},labels=[],queue=[],captions=[];
  const globals={
    document:{
      createElement:()=>({getContext:()=>ctx,style:{},classList:{toggle(){}},append(){},remove(){}}),
      getElementById:id=>({panel,north})[id]
    },
    requestAnimationFrame:cb=>queue.push(cb),
    matchMedia:()=>({matches:true})
  };
  for(const [key,value] of Object.entries(globals)){
    const old=globalThis[key];
    t.after(()=>{if(old===undefined)delete globalThis[key];else globalThis[key]=old});
    globalThis[key]=value;
  }
  const {chart}=await import('../public/js/chart.js');
  const camera=new PerspectiveCamera(43,1,1,13500),scene=new Scene();
  let frames=0;
  const canvas={clientWidth:1384,clientHeight:798,world:{camera,scene,render:()=>frames++}};
  const map=await chart(canvas,{append:tag=>labels.push(tag)},{caption:shot=>captions.push(shot.title)});
  function frame(){
    const expected=frames+1;
    assert.equal(queue.length,1);
    queue.shift()(expected*16);
    assert.equal(frames,expected);
    assert.equal(camera.aspect,canvas.clientWidth/canvas.clientHeight);
    assert.ok(camera.projectionMatrix.elements.every(Number.isFinite));
  }
  function checkLabel(){
    const i=labels.findIndex(tag=>!tag.hidden);
    assert.ok(i>=0&&i<sites.length);
    const [,x,y,z]=sites[i],point=new Vector3(x,y+8,z).project(camera);
    assert.ok(Math.abs(parseFloat(labels[i].style.left)-(1+point.x)*canvas.clientWidth/2)<.001);
    assert.ok(Math.abs(parseFloat(labels[i].style.top)-((1-point.y)*canvas.clientHeight/2-13))<.001);
  }
  frame();
  assert.equal(camera.view.enabled,true);
  assert.equal(camera.view.fullHeight,798);
  assert.equal(camera.view.offsetX,-132);
  checkLabel();
  panel.hidden=true;
  frame();
  assert.equal(camera.view.enabled,false);
  checkLabel();
  panel.hidden=false;
  canvas.clientWidth=512;
  frame();
  assert.equal(camera.view.enabled,false);
  checkLabel();
  canvas.clientWidth=1190;
  map.sync([{id:'1',name:'Kite',mission:'explore',x:-245,y:125,z:80,yaw:0}],[]);
  frame();
  assert.equal(camera.view.offsetX,-119);
  map.project(true);
  frame();
  assert.equal(camera.view.enabled,false);
  assert.deepEqual(captions,['Marina Bay Sands']);
  map.project(false);
  map.sync([],[]);
  frame();
  assert.equal(camera.view.enabled,true);
});

test('C3 replay keeps recorded tracks over a disconnect and cuts to the next known pose',()=>{
  const replay=new Replay();
  const record=(ms,x,score,remaining)=>replay.record({
    round:{phase:'active',remaining},
    players:[{id:'p',name:'Kite',mission:'tag',x,y:125,z:80,yaw:0,score}]
  },ms);
  record(0,0,0,599);
  record(200,2,100,599);
  replay.interrupt();
  record(900,12,200,598);
  assert.equal(replay.frames.length,3);
  assert.equal(replay.sample(.3)[0].x,2);
  assert.equal(replay.sample(.4)[0].x,12);
  assert.equal(replay.highlights.length,1,'no inferred catch during the gap');
  replay.interrupt();
  record(1600,0,0,600);
  assert.equal(replay.frames.length,1);
  assert.equal(replay.frames[0].time,0);
  assert.equal(replay.highlights.length,0);
});
