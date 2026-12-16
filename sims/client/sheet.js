// An offline, printable briefing. Draw only the editable town and planned
// tasks. Invitation details, player identities and resume keys stay out.
import {W,H,at,paved,sea,closedRoad,facility,levels,tasks,titleOf,seed,walkway} from './city.js';
import {clock,crews,siteLabel} from './engine.js';
import {orientation} from './town.js';

const ink='#122b2e',mute='#506763',rule='#c1cec9',paper='#f5f6f0';
const colors={q:'#985600',m:'#ac3642',d:'#14628e'};
export function exerciseSheet(city,plan,game=null){
  const canvas=document.createElement('canvas'),g=canvas.getContext('2d',{alpha:false});
  canvas.width=2400;canvas.height=1698;g.scale(1.5,1.5);
  function box(x,y,w,h,fill){g.fillStyle=fill;g.fillRect(x,y,w,h)}
  function line(x,y,u,v,color,w=1){
    g.strokeStyle=color;g.lineWidth=w;g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.stroke();
  }
  function dot(x,y,r,fill){g.fillStyle=fill;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()}
  function text(str,x,y,size,color=ink,bold=false,align='left',mono=false,max=1600){
    g.font=(bold?'600 ':'')+size+'px '+(mono?'Mono, monospace':'Geist, Arial, sans-serif');
    g.textAlign=align;g.textBaseline='middle';g.fillStyle=color;g.fillText(str,x,y,max);
  }
  box(0,0,1600,1132,paper);box(0,0,1600,142,ink);
  for(const [j,h] of [31,53,39].entries()){
    const x=56+17*j,y=98-h;
    g.fillStyle=['#68c6aa','#98e9c5','#4a967f'][j];
    g.beginPath();g.moveTo(x,y);g.lineTo(x+13,y-7);g.lineTo(x+13,92);g.lineTo(x,99);g.fill();
  }
  text('SKYPORT SIMS   /   '+(game?'AFTER-ACTION REVIEW':'EXERCISE BRIEFING'),140,44,16,'#a1e7d3',false,'left',true);
  text(city.name,138,91,42,'white',true,'left',false,790);
  const completed=game?.calls.filter(c=>c.report).length;
  const stats=game?[[completed+'/'+plan.rows.length,'REPORTED'],[clock(game.ms),'ELAPSED']]:
    [[plan.rows.length,'SERIALS'],[clock(plan.duration),'DURATION']];
  stats.forEach(([v,k],j)=>{
    const x=1195+j*202;
    line(x-37,37,x-37,106,'#38514f');text(k,x,46,14,'#b1d8d1',false,'left',true);
    text(String(v),x,91,36,'white',true);
  });
  const ox=88,oy=223,size=42,w=W*size,h=H*size;
  text('Town layout',53,182,25,ink,true);
  text('N ↑',ox+w,182,21,ink,true,'right');
  box(ox,oy,w,h,'#dce4d1');
  for(let x=0;x<W;x++){
    const X=ox+(x+.5)*size;
    for(const y of [oy-13,oy+h+16])text(String.fromCharCode(65+x),X,y,14,mute,false,'center',true);
  }
  for(let z=0;z<H;z++){
    const Y=oy+(z+.5)*size;
    for(const x of [ox-18,ox+w+18])text(String(1+z),x,Y,14,mute,false,'center',true);
  }
  for(let i=0;i<city.cells.length;i++){
    const col=i%W,row=Math.floor(i/W),x=ox+col*size+size/2,y=oy+row*size+size/2,k=city.cells[i];
    g.save();g.translate(x,y);
    if(sea(k))box(-21,-21,42,42,'#88c6d8');
    if(k==='f'){
      box(-21,-21,42,42,'#acc39e');
      const r=seed(23322+i*713);
      for(let n=0;n<12;n++)dot(r()*31-15.5,r()*31-15.5,3+r()*5,n%2?'#819a76':'#698b65');
    }else if(paved(k)){
      box(-12,-12,24,24,'#717c7d');
      for(const [u,v] of [[1,0],[-1,0],[0,1],[0,-1]])if(paved(city.cells[at(col+u,row+v)])){
        line(0,0,u*21,v*21,'#717c7d',24);
        line(u*10,v*10,u*18,v*18,'#f8f5dc',1.6);
      }
      const cross=walkway(city,i);
      if(cross!==-1)for(const d of [-3,3]){
        if(cross)line(-21,d,21,d,ink,2);
        else line(d,-21,d,21,ink,2);
      }
      if(closedRoad(k)){
        dot(0,0,13,'#b23b28');line(-7,-7,7,7,'white',3);line(-7,7,7,-7,'white',3);
      }
    }else if(k!=='.'&&k!=='~'){
      const angle=orientation(city,i),n=levels(city,i);
      const tone=k==='y'?'#cec597':facility(k)?colors[k]:n>=7?'#475b60':n>=3?'#87999b':'#a0acae';
      box(-20,-20,40,40,'#e7e6da');
      g.save();g.rotate(-angle);
      box(-16,-14,32,28,tone);box(-6,14,12,3,ink);
      if(k==='j')for(const j of [-4,5])box(-15,j,30,2,'#fff');
      if(k==='y')for(let n=-2;n<=2;n++)box(-11,n*5,22,1.2,'#fff');
      g.restore();
      if(facility(k))text(({q:'EX',d:'MP',m:'+'})[k],0,0,k==='m'?23:14,'white',true,'center',true);
      else if(n>1)text(n+'F',0,0,12,n>=7?'white':ink,true,'center',true);
    }
    g.restore();
  }
  for(let x=0;x<=W;x++)line(ox+x*size,oy,ox+x*size,oy+h,'#15363122');
  for(let z=0;z<=H;z++)line(ox,oy+z*size,ox+w,oy+z*size,'#15363122');
  const locations=new Map();
  for(const s of plan.rows)locations.set(s.i,[...(locations.get(s.i)||[]),s]);
  for(const [i,rows] of locations){
    const x=ox+(i%W+.5)*size,y=oy+(Math.floor(i/W)+.5)*size;
    const color=rows.some(r=>r.problem)?'#97361e':colors[rows[0].crew];
    dot(x,y,20,'white');dot(x,y,17,color);
    text(rows.length>1?rows[0].n+'+':String(rows[0].n),x,y,18,'white',true,'center');
  }
  const left=1034,right=1544;
  line(1007,176,1007,1023,rule);
  text(game?'Station results':'Running order',left,182,25,ink,true);
  text(game?'OUTCOME':'DUE',right,184,14,mute,false,'right',true);
  const rowHeight=Math.min(106,Math.floor(749/Math.max(1,plan.rows.length)));
  if(!plan.rows.length)text('No training serials scheduled.',left,260,19,mute);
  for(const r of plan.rows){
    const y=219+(r.n-1)*rowHeight;
    const c=game?.calls.find(c=>c.serial===r.n);
    const entry=game?(c?.report?clock(c.report.at):c?'Missed':'Skipped'):clock(r.due);
    line(left,y,right,y,rule);
    dot(left+15,y+27,15,colors[r.crew]);text(String(r.n),left+15,y+27,15,'white',true,'center');
    text(tasks[r.task].name,left+43,y+25,21,ink,true);
    text(entry,right,y+26,17,game&&!c?.report?colors.m:ink,false,'right',true);
    text(clock(r.at)+'    '+siteLabel(r)+'    '+titleOf(city,city.cells[r.i])+'    '+crews[r.crew].name,left+43,y+53,16,r.problem?colors.m:mute,false,'left',false,465);
    if(rowHeight>92)text(r.problem?'Check site and timing':game?(c?.report?'Reported · '+Math.floor((r.due-c.report.at)/1000)+'s spare':c?.reason||'Not started'):tasks[r.task].report,left+43,y+79,15,r.problem?colors.m:mute,true);
  }
  if(plan.issue&&!game)text('DRAFT   /   '+plan.issue,left,1001,15,colors.m,true,'left',false,505);
  else text(game?'Report times shown from start':'All times from exercise start',left,1001,16,mute);
  for(const [key,x,label] of [['q',62,'EX   Exercise control'],['m',286,'+   Aid post'],['d',439,'MP   Motor pool']]){
    box(x,988,15,15,colors[key]);text(label,x+24,996,16,ink,true);
  }
  text('F  Storeys     1+  Shared site     ×  Closed',641,996,15,ink,true);
  line(54,1043,1544,1043,rule);
  text('FICTIONAL TRAINING TOWN    /    GAME TIME',55,1086,15,mute,false,'left',true);
  text(game?'Review missed tasks and change the plan before the next run.':'Dispatch the team, wait for arrival, then confirm each task before it is due.',1544,1086,16,ink,false,'right');
  return canvas;
}
