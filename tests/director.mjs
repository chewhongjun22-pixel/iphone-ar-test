import {strict as assert} from 'node:assert';
import test from 'node:test';
import {Director,smoothShot} from '../public/js/director.js';

const pilots=['Nora','Cobalt','Ravi'].map((name,i)=>({name,id:String(i),mission:'tag',it:i===1,x:-300+i*80,y:60,z:-220}));
test('the projector alternates skyline, pilots, and a clean recovery on signoff',()=>{
  const d=new Director();
  const shots=Array.from({length:6},(_,i)=>d.update(i*12,pilots));
  assert.deepEqual(shots.map(s=>s.title),['Marina Bay Sands','Nora','Downtown Core','Cobalt','Singapore Flyer','Ravi']);
  assert.equal(shots[3].subtitle,'Chaser · 60 m');
  assert.equal(d.update(61,pilots.slice(0,2)).title,'Gardens by the Bay');
  for(const shot of shots){
    assert.ok(shot.target.every(Number.isFinite));
    if(shot.id)assert.ok(shot.target[1]+Math.cos(shot.phi)*shot.distance>340);
  }
});
test('projector respects reduced motion and shortest circular pan',()=>{
  const d=new Director();
  const idle=d.update(0,[],true);
  assert.deepEqual(d.update(10,[],true),idle);
  const left={...idle,theta:-3.13},right={...idle,theta:3.13};
  assert.equal(smoothShot(left,right,.1,true),right);
  const pan=smoothShot(left,right,.1);
  assert.ok(Math.abs(pan.theta-left.theta)<.02);
  assert.ok(pan.theta<left.theta);
});
