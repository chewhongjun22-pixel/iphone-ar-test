// Music generation and Web Audio lifecycle. No audio device is opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createScore,scoreRenderer} from '../public/js/score.js';
import {chapterTime,duration} from '../public/js/cinema.js';

function block(engine,size){
  const pair=[new Float32Array(size),new Float32Array(size)];
  engine.render(...pair);
  return pair;
}
test('music is stereo, deterministic across queue boundaries and exactly one tour long',()=>{
  const rate=24000,time=chapterTime(5)-.89;
  const engine=scoreRenderer(rate,time);
  assert.equal(engine.total,Math.round(duration*rate));
  assert.equal(scoreRenderer(44100).total,Math.round(duration*44100));
  const ref=block(engine,rate*2);
  engine.seek(time);
  let peak=0,difference=0,energy=0;
  for(let offset=0;offset<ref[0].length;offset+=3000){
    const stereo=block(engine,3000);
    for(let i=0;i<3000;i++){
      for(const ch of [0,1]){
        const v=stereo[ch][i];
        assert.ok(Math.abs(v-ref[ch][offset+i])<1e-6);
        peak=Math.max(peak,Math.abs(v));
        energy+=v*v;
      }
      difference+=Math.abs(stereo[0][i]-stereo[1][i]);
    }
  }
  assert.ok(difference/rate>.01);
  assert.ok(peak<.9&&Math.sqrt(energy/(rate*4))>.04);
  const fresh=block(scoreRenderer(rate),rate);
  engine.seek(duration-.5);
  const wrap=block(engine,rate*1.5);
  for(const ch of [0,1]){
    assert.ok(Math.abs(wrap[ch][rate/2-1])===0);
    assert.ok(Math.abs(wrap[ch][rate/2])===0);
    assert.deepEqual(wrap[ch].subarray(rate/2),fresh[ch]);
  }
});

function replace(t,name,value){
  const old=Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{configurable:true,value});
  t.after(()=>{if(old)Object.defineProperty(globalThis,name,old);else delete globalThis[name]});
}
test('silent fallback handles unavailable or blocked audio and terminal disposal',t=>{
  replace(t,'webkitAudioContext',undefined);
  replace(t,'AudioContext',undefined);
  const score=createScore();
  assert.equal(score.play(15),false);
  score.pause();score.dispose();
  assert.equal(score.play(),false);
  replace(t,'AudioContext',class {constructor(){throw Error('No audio device')}});
  assert.equal(createScore().play(),false);
});

test('opt-in Web Audio schedules bounded stereo blocks, seeks, catches up and stops',t=>{
  const scheduled=[],timers=new Set(),pending=[];
  let now=0,opened=0,closed=0;
  replace(t,'setInterval',cb=>{timers.add(cb);return cb});
  replace(t,'clearInterval',cb=>timers.delete(cb));
  replace(t,'setTimeout',cb=>pending.push(cb));
  replace(t,'AudioContext',class {
    constructor(){opened++}
    get currentTime(){return now}
    resume(){this.state='running'}
    suspend(){this.state='suspended'}
    close(){closed++}
    createGain(){
      return {connect(){},disconnect(){},gain:{
        setValueAtTime(){},linearRampToValueAtTime(){},cancelScheduledValues(){}
      }};
    }
    createBuffer(channels,n,rate){
      assert.equal(channels,2);
      assert.equal(rate,24000);
      assert.ok(n<=rate*.25);
      const pair=[new Float32Array(n),new Float32Array(n)];
      return {getChannelData:i=>pair[i],duration:n/rate};
    }
    createBufferSource(){
      return {connect(){},disconnect(){},stop(){this.stopped=true},
        start(when){this.when=when;scheduled.push(this)}};
    }
  });
  const score=createScore();
  assert.equal(opened,0);
  assert.equal(score.play(0),true);
  assert.equal(opened,1);
  assert.equal(timers.size,1);
  for(let i=0;i<20;i++)for(const cb of timers)cb();
  assert.ok(scheduled.length>1&&scheduled.length<14);
  for(let i=1;i<scheduled.length;i++){
    const prev=scheduled[i-1];
    assert.ok(Math.abs(scheduled[i].when-prev.when-prev.buffer.duration)<1e-8);
  }
  const initial=scheduled.slice();
  score.play(chapterTime(8));
  assert.equal(opened,1);
  assert.ok(initial.every(s=>s.stopped));
  assert.equal(timers.size,1);
  now+=4;
  for(const cb of timers)cb();
  assert.ok(scheduled.at(-1).when>now);
  score.pause();
  assert.equal(timers.size,0);
  assert.ok(scheduled.every(s=>s.stopped));
  for(const cb of pending)cb();
  score.dispose();score.dispose();
  assert.equal(closed,1);
});
