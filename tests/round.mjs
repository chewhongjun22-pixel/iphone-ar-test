import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Round} from '../public/shared/round.js';
test('permission-independent round rules, acknowledgement and one-time points',()=>{
 const r=new Round(), p={id:'a',name:'Jay',x:0,y:100,z:0,score:0,mission:'tag'}, players=[p];
 const cmd=(op,fields)=>r.handle('c',{type:'cmd',op,...fields},players);
 cmd('start');r.step(.1,players);
 assert.ok(cmd('order',{p:[NaN,120,130],unitId:'a'}));
 cmd('order',{p:[0,100,300],unitId:'a'});const orderId=r.orders[0].id;
 assert.ok(r.handle('b',{type:'ack',orderId},players));
 r.handle('a',{type:'ack',orderId},players);assert.equal(r.orders[0].ack,true);
 r.handle('a',{type:'report',kind:'sos'},players);cmd('ackReport',{reportId:r.reports[0].id});assert.equal(r.reports.length,0);
 cmd('pause');p.z=300;r.step(10,players);assert.equal(r.score,0);
 cmd('resume');r.step(.1,players);r.step(.1,players);assert.equal(r.score,25);
 p.score=100;r.step(.1,players);assert.equal(r.score,125);
 r.step(600,players);assert.equal(r.snapshot().round.table[0].points,125);
 cmd('reset');assert.equal(r.score,0);assert.equal(r.phase,'lobby');
});
