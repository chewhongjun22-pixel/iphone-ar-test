import test from 'node:test';
import assert from 'node:assert/strict';
import {assemble,buildInSteps,waitForLinks} from '../public/js/construction.js';
import {finishPixels,dimensions} from '../public/js/finish-pixels.js';
import {sunPixels} from '../public/js/sun-pixels.js';
import {surfacePixels,harbourPixels,streetField} from '../public/js/site-fields.js';

test('the background build transfers the same textures and sunlight as the offline builder',async t=>{
  const previous=globalThis.self;
  const replies=[];
  globalThis.self={postMessage(data,transfer){
    replies.push(structuredClone(data,{transfer}));
    assert.ok(transfer.every(buffer=>buffer.byteLength===0),'large raster outputs transfer ownership');
  }};
  t.after(()=>{if(previous===undefined)delete globalThis.self;else globalThis.self=previous});
  await import('../public/js/city-bake.js');
  const survey={meta:{bounds:[-100,-100,100,100]},sea:[],
    water:[[-82,0,-40,3,-25,-32,-65,-70]],roads:[{p:[-20,-10,7,12],w:6}],
    buildings:[{p:[12,25,18,30,38,21],h:16}]};
  self.onmessage({data:{survey}});
  const [{fields},{textures}]=replies;
  assert.deepEqual(fields.shore,harbourPixels(survey));
  assert.deepEqual(fields.lights,surfacePixels(survey));
  assert.deepEqual(fields.clearance,streetField(survey));
  for(const name of Object.keys(dimensions))assert.deepEqual(textures[name],finishPixels(name));
  const xyz=Float32Array.of(-40,80,20,100,90,50,120,70,-42);
  const meshes=[[xyz,Uint16Array.of(0,1,2)],[xyz,undefined]];
  self.onmessage({data:{meshes}});
  assert.deepEqual(replies[2].depth,sunPixels(meshes));
  assert.ok(replies[2].depth.some(v=>v>0));
  assert.equal(xyz.length,9,'render buffers remain usable after the bake');
});

test('the interactive builder preserves stage order, return values and cancellation',async t=>{
  let now=0;
  t.mock.method(performance,'now',()=>now+=11);
  function* layers(log){log.push(1);yield;log.push(2);yield;return 42}
  const sync=[],interactive=[];
  const value=await buildInSteps(layers(interactive),async()=>interactive.push('input'));
  assert.equal(value,assemble(layers(sync)));
  assert.deepEqual(sync,[1,2]);
  assert.deepEqual(interactive,[1,'input',2,'input']);
  const cancelled=[];
  await assert.rejects(buildInSteps(layers(cancelled),async()=>{throw Error('Map changed')}),/Map changed/);
  assert.deepEqual(cancelled,[1]);
});

test('parallel links give a slow facade time to finish without waiting forever on a stalled driver',async()=>{
  async function run(delays,lostAt=Infinity){
    const ext={COMPLETION_STATUS_KHR:37297},queries=[];
    let now=0;
    const gl={
      isContextLost:()=>now>=lostAt,
      getProgramParameter(id,flag){
        assert.equal(flag,ext.COMPLETION_STATUS_KHR);
        queries.push(id);
        return now>=delays[id];
      }
    };
    const programs=delays.map((_,i)=>({program:String(i)}));
    await waitForLinks(gl,ext,programs,async()=>now+=250,1000);
    assert.equal(programs.length,delays.length);
    return {now,queries};
  }
  const slow=await run([2250,250,0]);
  assert.equal(slow.now,2250);
  assert.deepEqual(slow.queries.slice(0,4),['2','1','1','0']);
  assert.equal((await run([Infinity,Infinity])).now,1000);
  assert.equal((await run([Infinity,0])).now,4000);
  assert.equal((await run([Infinity,0],250)).now,250);
  assert.equal((await run([0,0])).now,0);
});
