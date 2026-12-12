import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Rehearsal} from '../public/js/rehearsal.js';
import {Round,sites} from '../public/shared/round.js';
import {Replay} from '../public/js/replay.js';
const routes=JSON.parse(readFileSync(new URL('../public/data/missions.json',import.meta.url)));

test('offline demo records both roles, two courses, a C3 assignment and true highlights',()=>{
  const r=new Round(),demo=new Rehearsal(r,routes), replay=new Replay();
  const command=(op,parameters={})=>assert.equal(r.handle('desk',{type:'cmd',op,...parameters},demo.pilots),undefined);
  const maxima=[0,0,0,0];
  const [landmark,...point]=sites[7];
  const give=()=>command('order',{unitId:'d0',p:point,text:landmark});
  command('start');
  let lastTag=-4000, latest=0;
  for(let i=0;i<6000;i++){
    if(i===3||i===7) give();
    if(i===5) command('clearOrder',{unitId:'d0'});
    const snapshot=demo.step();
    replay.record(snapshot,i*100);
    if(i===7)assert.equal(snapshot.orders[0].ack,true);
    const pilots=snapshot.players;
    assert.equal(pilots.filter(p=>p.it).length,1);
    for(const [n,p] of pilots.entries()) maxima[n]=Math.max(maxima[n],p.stage);
    const current=pilots[1].score+pilots[3].score;
    if(current!==latest){
       assert.equal(current-latest,100);
       assert.ok(i-lastTag>=40);
       assert.ok(Math.hypot(pilots[1].x-pilots[3].x,pilots[1].y-pilots[3].y,pilots[1].z-pilots[3].z)<=45);
       lastTag=i;latest=current;
    }
  }
  assert.deepEqual(maxima,[5,0,4,0]);
  assert.ok(demo.pilots[1].score&&demo.pilots[3].score);
  assert.equal(r.phase,'debrief');
  assert.equal(r.result,'Bay challenge cleared');
  assert.equal(r.score,latest+25);
  assert.equal(replay.highlights.filter(h=>h.kind==='tag').length,latest/100);
  assert.deepEqual(replay.highlights.filter(h=>h.kind==='arrival').map(h=>h.id),['d0']);
  assert.ok(replay.frames.length<=3001);
  assert.equal(replay.sample(0).find(p=>p.id==='d1').score,0);
  command('reset');replay.record(demo.step(),601000);
  assert.equal(replay.frames.length+replay.highlights.length,0);
});

test('replay interpolates across north and does not invent a catch on return or pause',()=>{
  const replay=new Replay();
  const record=(time,yaw,x,score,phase='active')=>replay.record({round:{phase},players:[
    {id:'1',mission:'tag',name:'Nora',x,y:60,z:20,yaw,score}]},time);
  record(0,3.13,0,0);
  record(200,-3.13,10,0);
  assert.equal(replay.sample(0.1)[0].x,5);
  assert.ok(Math.abs(replay.sample(0.1)[0].yaw)>3.14);
  record(300,0,12,0,'paused');
  record(3500,0,150,100);
  assert.equal(replay.highlights.length,0);
  assert.equal(replay.sample(.3)[0].x,10);
  record(3700,0,153,200);
  assert.equal(replay.highlights.length,1);
  record(9000,0,400,300);
  assert.equal(replay.highlights.length,1);
});
