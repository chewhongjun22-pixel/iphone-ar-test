// node scripts/soak-report.mjs rehearsal.jsonl [--final]
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';

const path = process.argv[2];
assert(path,'Specify the JSONL output from scripts/endurance.mjs');
const rows = readFileSync(path,'utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line));
const first = rows[0], last = rows.at(-1);
assert.equal(first.minute,0,'Expect one fresh run per file');
const intervals=[];
for(const [index,r] of rows.entries()){
  assert.notEqual(r.status,'failed',r.reason);
  assert.ok(['running','passed'].includes(r.status) && r.frames>0 && r.frames%14===0);
  assert.ok(Number.isFinite(r.heapMB) && Number.isFinite(r.worstTickDelayMs));
  if(!index)continue;
  const prev=rows[index-1];
  assert.equal(prev.status,'running','Multiple recordings in one file');
  assert.ok(r.elapsedMin>prev.elapsedMin && r.frames>prev.frames && r.rounds>=prev.rounds,
    'Wall time, snapshots or round count regressed');
  intervals.push((r.frames-prev.frames)/14/((r.elapsedMin-prev.elapsedMin)*60));
}
if(process.argv.includes('--final')){
  assert.equal(last.status,'passed','Run still in progress');
  assert.ok(last.elapsedMin>=360,'Six hours have not elapsed');
}
assert.ok(intervals.length,'Wait for a full interval to finish');
const quantile=(xs,q)=>[...xs].sort((a,b)=>a-b)[Math.ceil(q*xs.length)-1];
const heap=rows.slice(1).map(r=>r.heapMB);
const delay=rows.slice(1).map(r=>r.worstTickDelayMs);
const hz=(last.frames-first.frames)/14/((last.elapsedMin-first.elapsedMin)*60);
const hours=[];
for (let h=0;h*60<last.minute;h++) {
  const slice=rows.filter(r=>r.minute>h*60 && r.minute<=(h+1)*60);
  if(!slice.length)continue;
  const end=slice.at(-1);
  hours.push({hour:h+1,throughMinute:end.minute,roundsCompleted:end.rounds,
    totalDelivered:end.frames,medianHeapMB:quantile(slice.map(r=>r.heapMB),.5),
    worstDelayMs:Math.max(...slice.map(r=>r.worstTickDelayMs))});
}
console.log(JSON.stringify({
  test:'Local in-memory relay with twelve simulated pilots and two observers',
  scope:'Checks pilot count, a single chaser, matching observer scores and repeated round resets. No network or rendering.',
  startUtc:first.utc,lastUtc:last.utc,status:last.status,elapsedMin:last.elapsedMin,rounds:last.rounds,
  deliveredStates:last.frames,simulationTicks:last.frames/14,meanHz:+hz.toFixed(2),
  slowestIntervalHz:+Math.min(...intervals).toFixed(2),peakSampledHeapMB:Math.max(...heap),
  medianSampledHeapMB:quantile(heap,.5),worstTickDelayMs:Math.max(...delay),
  recordedIntervals:intervals.length,hours
},null,2));
