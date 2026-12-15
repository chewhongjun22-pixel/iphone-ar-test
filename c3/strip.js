import {buckets,clamp,clusters,interval,stamp} from './history.js';

const grey='#9caeb7',pale='#e2edf1',rule='#ffffff16',mint='#65e7bb';
function glyph(c,shape,x,y,color,large){
  const r=large?5:4;
  c.fillStyle=color;c.beginPath();
  if(shape==='dot')c.arc(x,y,r,0,2*Math.PI);
  else if(shape==='square')c.rect(x-r,y-r,2*r,2*r);
  else if(shape==='flag'){c.moveTo(x-r,y+4);c.lineTo(x,y-5);c.lineTo(x+r,y+4)}
  else {c.moveTo(x,y-5);c.lineTo(x+5,y);c.lineTo(x,y+5);c.lineTo(x-5,y)}
  c.fill();
}

// Return the exact hit regions of this painting, including the text next
// to each mark. The chart runs on the room clock, not the game's 3D loop.
export function paintStrip(canvas,data,window,position){
  const {from,to}=window,{lanes,events,samples,end,activity}=data;
  const w=canvas.clientWidth;
  if(!w)return;
  const compact=w<640||innerHeight<760;
  const row=innerHeight<370?16:compact?20:24,top=13,h=top+Math.max(1,lanes.length)*row+row+21;
  const scale=Math.min(devicePixelRatio,2);
  if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    canvas.style.height=h+'px';
  }
  const c=canvas.getContext('2d');
  c.setTransform(scale,0,0,scale,0,0);c.clearRect(0,0,w,h);
  const font=compact?11:12;
  const type=(weight=500,size=font)=>{c.font=weight+' '+size+'px DM,Geist,system-ui,sans-serif'};
  c.textBaseline='middle';type();
  const measure=s=>c.measureText(s).width;
  const width=Math.max(...[...lanes.map(l=>l.name),activity].map(measure))+26;
  const left=Math.round(clamp(width,compact?73:95,Math.min(146,w*.29))),right=w-(compact?21:34);
  const span=right-left,axis=h-21,convert=ms=>left+span*(ms-from)/(to-from);
  const text=(s,x,y,color=grey,side='left')=>{
    c.fillStyle=color;c.textAlign=side;c.fillText(s,x,y);
  };
  const line=(x1,y1,x2,y2,color=rule)=>{
    c.strokeStyle=color;c.beginPath();c.moveTo(Math.floor(x1)+.5,Math.floor(y1)+.5);
    c.lineTo(Math.floor(x2)+.5,Math.floor(y2)+.5);c.stroke();
  };
  const shorten=(s,max)=>{
    if(measure(s)<=max)return s;
    const chars=Array.from(s);
    while(chars.length&&measure(chars.join('')+'…')>max)chars.pop();
    return chars.join('')+'…';
  };
  const at=clamp(position??end,from,to),head=convert(at);
  const marks=[];
  const columns=interval(from,to,span);
  type(500,font-1);
  for(const ms of columns){
    const x=convert(ms);
    line(x,top,x,axis);
    if(right-x>43)text(stamp(ms),x,axis+12,grey,'center');
  }
  line(right,top,right,axis);
  text(stamp(to),right,axis+12,grey,'center');
  if(data.first>0&&data.first>from){
    c.fillStyle='#ffffff08';
    c.fillRect(left,top,convert(Math.min(data.first,to))-left,axis-top);
  }
  line(0,top,w,top);
  type(500);
  if(!events.length)text(shorten(data.empty,span-16),left+10,top+row/2);
  for(const [index,lane] of lanes.entries()){
    const y=top+row*(index+.5);
    line(0,y+row/2,w,y+row/2);
    glyph(c,'dot',5,y,lane.color);
    text(shorten(lane.name,left-23),16,y+1,pale);
    if(lane.until>from){
      const stop=Math.min(right,convert(lane.until));
      c.fillStyle=lane.color+'13';c.fillRect(left,y-3,stop-left,6);
      line(left,y,stop,y,lane.color+'4a');
    }
    const groups=clusters(events.filter(e=>e.row===index),from,to,span);
    let lastText=left;
    for(const [i,group] of groups.entries()){
      const x=group.x+left,items=group.items,e=items.at(-1);
      const next=groups[i+1],space=next?left+next.x-x-17:right-x-8;
      const count=items.length;
      // Keep the same gate numbers across pilots instead of a mix of
      // names and numbers. Zooming in adds place names where they fit.
      const compactGate=e.pilot&&e.shape==='dot'&&to-from>30000;
      const words=count>1?[count+' events','×'+count]:compactGate?[e.short]:[e.label,e.short];
      let label=words.find(str=>measure(str)<=space),before=false;
      if(!label&&!next){
        label=words.find(str=>measure(str)<=x-lastText-12);
        before=!!label;
      }
      const len=label?measure(label)+8:0;
      if(count>1){
        glyph(c,e.shape,x-3,y-2,grey);
        c.fillStyle='#11191f';c.fillRect(x-3,y-5,10,11);
      }
      glyph(c,e.shape,x,y,e.color,count>1);
      if(label)text(label,x+(before?-8:8),y+1,count>1?pale:'#d4e1e6',before?'right':'left');
      lastText=x+(before?0:len)+6;
      marks.push({x,y,items,lo:x-(before?len:6),hi:x+(before?6:len||6)});
    }
  }
  const {size,counts,max}=buckets(samples,from,to,span);
  text(activity,1,axis-row/2+1,grey);
  const dx=size*span/(to-from);
  for(const [i,n] of counts.entries()){
    if(!n)continue;
    const x=left+dx*i,bar=Math.max(2,Math.round((row-6)*n/max));
    c.fillStyle=x>head?'#ffffff24':'#c3d5dd59';
    c.fillRect(x,axis-bar,Math.min(right-x,Math.max(1,dx-2)),bar);
  }
  line(0,axis,w,axis,'#ffffff41');
  const live=position==null&&data.live&&data.connected;
  const color=live?mint:pale;
  line(head,top,head,axis+3,color+'bf');
  type(700,10);
  const tag=position!=null?stamp(position,1):live?'Now':data.final?'End':end?'Held':'Start';
  const len=measure(tag)+10;
  const center=clamp(head,len/2,w-len/2);
  c.fillStyle=color;c.beginPath();c.roundRect(center-len/2,0,len,15,4);c.fill();
  text(tag,center,8,'#0a181d','center');
  return {from,to,left,right,top,axis,row,marks,size,counts,h};
}

export function targetAt(plot,x,y){
  const {marks,from,to,left,right,axis,size,counts,row}=plot;
  const ms=clamp((x-left)/(right-left),0,1)*(to-from);
  const at=Math.round(from+ms);
  if(y>=axis-row&&y<axis){
    const i=Math.min(counts.length-1,Math.floor(ms/size));
    return {at,count:counts[i],start:from+i*size,stop:Math.min(to,from+(i+1)*size)};
  }
  const mark=marks.find(m=>x>=m.lo-1&&x<=m.hi+1&&Math.abs(y-m.y)<row/2);
  return mark?{at:mark.items[0].at,items:mark.items}:{at};
}
