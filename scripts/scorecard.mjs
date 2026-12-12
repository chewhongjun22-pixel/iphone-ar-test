// node scripts/scorecard.mjs tests/evidence [output.html] [--final]
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { strict as assert } from 'node:assert';

const folder = resolve(process.argv[2] || 'tests/evidence');
const outfile = process.argv[3] || 'Skyport-Results.html';
const final = process.argv.includes('--final');
const filename = n => join(folder, 'skyport-' + n);
const formatter = new Intl.DateTimeFormat('en-SG',{
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'Asia/Singapore'
});
const time = value=>formatter.format(new Date(value));
const report = fileURLToPath(new URL('./soak-report.mjs',import.meta.url));
const data = ['endurance','revised'].map((name,index)=>{
  const path = filename(name+'.jsonl');
  const meta = JSON.parse(execFileSync(process.execPath,[report,path],{encoding:'utf8'}));
  const rows = readFileSync(path,'utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line));
  if(final){
    assert.equal(meta.status,'passed');
    assert.ok(meta.elapsedMin >= (index ? 320 : 360));
    assert.equal(meta.recordedIntervals,index ? 320 : 360);
  }
  const track=rows.slice(1).map((r,i)=>({
    minute:r.minute,sgt:time(r.utc),heap:r.heapMB,delay:r.worstTickDelayMs,round:r.rounds,
    rate:+((r.frames-rows[i].frames)/14/60/(r.elapsedMin-rows[i].elapsedMin)).toFixed(3)
  }));
  const delta=new Date(meta.lastUtc)-new Date(meta.startUtc);
  assert.ok(Math.abs(delta-60000*meta.elapsedMin)<1200,'Check recording dates');
  return {title:index?'Revised timer':'Original timer',meta,track};
});
const heap=JSON.parse(readFileSync(filename('retention.json'),'utf8'));
assert.equal(heap.status,'passed');
assert.equal(heap.virtualSeconds,21600);
const day=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Singapore'}).format(new Date(data[0].meta.startUtc));
const number=n=>n.toLocaleString('en-SG');
const rows=data.map(({title,meta:r},i)=>`<tr><th><i class="swatch s${i}"></i>${title}</th>
<td>${time(r.startUtc)} – ${time(r.lastUtc)}</td><td>${Math.floor(r.elapsedMin)} min</td>
<td><b>${r.meanHz.toFixed(2)} Hz</b></td><td>${r.rounds}</td><td>${number(r.deliveredStates)}</td><td>${r.worstTickDelayMs} ms</td></tr>`).join('');
const total=data.reduce((v,r)=>v+r.meta.deliveredStates,0);
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Skyport · Relay rehearsal</title>
<style>
:root{color-scheme:dark;--ink:#f4f7fb;--hint:#a7b6c9;--blue:#87d7ff;--sun:#ff9569;--line:#283341}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:#0a1019;font:15px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1180px;padding:40px 5vw 66px;margin:auto}
header,.tools,.readout,.legend{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
header{border-bottom:1px solid var(--line);padding:0 0 22px}
small,.meta,label{font-size:12px;letter-spacing:.065em;font-weight:650;color:var(--hint)}
.brand{display:flex;gap:10px;align-items:center;font-size:20px;font-weight:700}
.brand svg{width:27px;height:27px;fill:var(--sun)}
small{margin-left:10px}h1{font-size:clamp(32px,5vw,58px);letter-spacing:-.048em;margin:34px 0 8px;line-height:1.1}
h2{font-size:22px;letter-spacing:-.025em;margin:0}p{color:#bdcada;max-width:83ch;margin:9px 0 20px}
strong{color:var(--ink)}section{border-top:1px solid var(--line);margin-top:32px;padding-top:24px}
.box{overflow:auto}table{border-collapse:collapse;width:100%;font-size:14px;white-space:nowrap}
td,th{text-align:right;padding:13px 11px;border-bottom:1px solid var(--line)}th:first-child{text-align:left;padding-left:2px}
thead th{font-weight:500;color:var(--hint);font-size:12px}
.swatch{background:var(--sun);width:10px;height:10px;display:inline-block;border-radius:100%;margin-right:8px}.s1{background:var(--blue)}
.graph{margin-top:16px;border:1px solid var(--line);border-radius:16px;background:#0e1826;padding:20px}
svg{width:100%;display:block}#timeline{touch-action:pan-y;cursor:crosshair}
input{accent-color:var(--blue);width:100%;margin:12px 0}select{background:#142232;color:var(--ink);border:1px solid #364a60;padding:9px 13px;font:inherit;border-radius:7px}
.legend{justify-content:flex-start;gap:22px;font-size:13px}
.readout{font-size:14px}#minute{color:var(--hint)}#a{color:var(--sun)}#b{color:var(--blue)}
.note{font-size:13px;color:var(--hint);margin:16px 0 0}.finished{color:#84e6b9}
@media(max-width:650px){main{padding:20px 14px}.graph{padding:12px}.readout{display:grid}.brand small{display:none}}
</style></head><body>
<main><header><div class="brand"><svg viewBox="0 0 32 32"><path d="M2 24 16 2l14 22-14-9zM5 29l11-10 11 10-11-4z"/></svg>Skyport <small>BRAINHACK 27</small></div>
<div class="meta">${day} · Singapore time</div></header>
<h1>Marina Bay relay rehearsal</h1>
<p><strong class="finished">${final?'Both runs passed.':'Testing in progress.'}</strong> Each run used 12 simulated pilots, one commander and one observer. Every update checked the pilot count, the single chaser and the score on both consoles.</p>
<div class="box"><table><thead><tr><th>Relay</th><th>Window in SGT</th><th>Duration</th><th>Mean rate</th><th>Full rounds</th><th>Deliveries</th><th>Worst delay</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="note">${number(total)} total state deliveries across both runs. Each world update generated 14 deliveries. A round counts once its ten-minute game clock completes. The original timer used a fixed interval. The revised timer schedules from a fixed start time and skips missed updates after a stall.</p>
<section><div class="tools"><h2>Minute by minute</h2>
<select id="metric" aria-label="Measure"><option value="rate">Updates per second</option><option value="delay">Worst timer delay (ms)</option><option value="heap">Sampled JS heap (MiB)</option><option value="round">Rounds completed</option></select></div>
<div class="graph"><div class="legend"><span><i class="swatch"></i>Original</span><span><i class="swatch s1"></i>Revised</span></div>
<svg id="timeline" role="img" aria-label="Timing data, aligned by minute since each run began"></svg>
<input id="seek" type="range" aria-label="Minute since start" min="1" max="${data[0].track.length}" value="${Math.min(...data.map(x=>x.track.length))}">
<div class="readout"><span id="minute"></span><strong id="a"></strong><strong id="b"></strong></div></div>
<p class="note">Runs overlap and started at different times on the same Windows host. Compare elapsed minutes with the slider. Each rate is a one-minute average. Timer delay is the largest excess over a 100 ms update interval within the minute. Heap is a single sample at each minute.</p></section>
<section><h2>Does memory return after a class?</h2><p>A separate accelerated run played ${heap.rounds} rounds, ${heap.totalOrders} assignments and ${heap.totalTags} tags. It requested garbage collection after every round. The six hourly median heap measurements were <strong>${heap.hourMedianMiB.map(n=>n.toFixed(2)).join(', ')} MiB</strong>. At shutdown, ${heap.remainingRooms} rooms and ${heap.remainingSessions} sessions remained.</p></section>
<section><h2>What still needs the venue</h2><p>These measurements cover simulated flight sessions and the in-memory relay. Rehearse on the actual Wi-Fi with at least two iPhones and the projector. Verify rendering, camera placement, controller response, reconnection and the time from stick movement to visible motion on C3.</p></section>
</main><script>
const tracks=${JSON.stringify(data.map(r=>r.track))};
const $=id=>document.getElementById(id),svg=$('timeline'),slider=$('seek');
let width,left=40,right=10;
const units={rate:' Hz',heap:' MiB',delay:' ms',round:' rounds'};
const x=n=>left+(n-1)/(Math.max(2,tracks[0].length)-1)*(width-left-right);
function draw(){
 const key=$('metric').value;
 width=Math.max(300,Math.round(svg.getBoundingClientRect().width));
 svg.setAttribute('viewBox','0 0 '+width+' 225');
 const all=tracks.flat().map(r=>r[key]);
 const min=key==='rate'?Math.max(0,Math.floor(Math.min(...all))):0;
 const max=key==='rate'?Math.max(10,Math.ceil(Math.max(...all)*10)/10):Math.ceil(Math.max(...all)/4)*4||4;
 const y=n=>190-(n-min)/(max-min)*168;
 let body='';
 for(let i=0;i<=4;i++){
  const value=min+i*(max-min)/4,h=y(value);
  body+='<path d="M'+left+' '+h+'H'+(width-right)+'" stroke="#253548"/><text x="0" y="'+(h+4)+'" fill="#a7b6c9" font-size="11">'+Number(value.toFixed(2))+'</text>';
 }
 const step=width>610?30:60;
 for(let k=step;k<tracks[0].length;k+=step)
   body+='<text x="'+x(k)+'" y="212" text-anchor="middle" fill="#a7b6c9" font-size="11">'+k+'m</text>';
 tracks.forEach((track,j)=>{
  const points=track.map(r=>x(r.minute)+','+y(r[key])).join(' ');
  body+='<polyline points="'+points+'" stroke="'+(j?'#87d7ff':'#ff9569')+'" stroke-width="1.5" fill="none"/>';
 });
 svg.innerHTML=body+'<line id="bar" y1="10" y2="195" stroke="#ffffff" opacity=".7"/>';
 update();
}
function update(){
 const n=Number(slider.value),key=$('metric').value;
 $('minute').textContent='Minute '+n;
 for(const a of ['x1','x2'])$('bar').setAttribute(a,x(n));
 tracks.forEach((r,i)=>{
   const pt=r[n-1];
   $(i?'b':'a').textContent=(i?'Revised  ':'Original  ')+(pt?pt[key].toFixed(key==='rate'?2:key==='heap'?1:0)+units[key]+' · '+pt.sgt:'Run ended');
 });
}
function track(event){
 const rect=svg.getBoundingClientRect();
 slider.value=Math.round(1+((event.clientX-rect.left)*width/rect.width-left)/(width-left-right)*(tracks[0].length-1));
 update();
}
svg.onpointerdown=track;svg.onpointermove=e=>{if(e.buttons||e.pointerType==='mouse')track(e)};
slider.oninput=update;$('metric').onchange=draw;addEventListener('resize',draw);draw();
</script></body></html>`;
new Function(html.split('<script>')[1].split('</script>')[0]);
writeFileSync(outfile,html);
console.log(outfile,data.map(r=>r.meta.status),total);
