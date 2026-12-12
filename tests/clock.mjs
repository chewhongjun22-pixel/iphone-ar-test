import {startClock} from '../server/clock.mjs';
import {strict as assert} from 'node:assert';
import test from 'node:test';

function timers() {
  let time = 0, job;
  return {
    clock: () => time,
    schedule: (run,delay) => {
      assert.equal(job,undefined);
      job={run,delay}; return job;
    },
    cancel: token => {if(token===job)job=undefined;},
    advance(late) {
      const {run,delay}=job;
      time+=delay+late; job=undefined; run();
    },
    get delay(){return job?.delay;}
  };
}
test('ordinary 15 ms timer rounding stays bounded for a 10 minute game',()=>{
  const t=timers(); let n=0;
  const stop=startClock(()=>n++,t);
  for(let i=0;i<6000;i++)t.advance((i*7)%16);
  assert.equal(n,6000);
  assert.ok(Math.abs(t.clock()-600000)<16);
  stop();assert.equal(t.delay,undefined);
});
test('skip missed deadlines on a stall and stop even from inside a callback',()=>{
  const t=timers();let n=0;
  const stop=startClock(()=>{if(++n===2)stop()},t);
  t.advance(6200);assert.equal(t.delay,100);
  t.advance(0);assert.equal(n,2);assert.equal(t.delay,undefined);
});
