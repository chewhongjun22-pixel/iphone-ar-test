// Arrays for the static Marina Bay survey. All three can be rasterized
// without a DOM, renderer or scene graph while the buildings are assembled.
export const lightsSize=512,harbourSize=1024;

export function surfacePixels(data) {
  const size = lightsSize, bytes = new Uint8Array(size*size*4);
  const [x0,y0,x1,y1] = data.meta.bounds;
  const sx=size/(x1-x0), sz=size/(y1-y0);
  function trace(p, channel, radius, gain, close) {
    for (let i=0; i<p.length - (close ? 0 : 2); i+=2) {
      const j = (i+2)%p.length;
      const x = (p[i]-x0)*sx, z = (y1-p[i+1])*sz;
      const dx=(p[j]-p[i])*sx, dz=(p[i+1]-p[j+1])*sz;
      const count = Math.max(1,Math.ceil(Math.hypot(dx,dz)));
      for(let k=0; k<count; k++) {
        const u = Math.round(x+dx*k/count), v = Math.round(z+dz*k/count);
        for(let b=Math.max(0,v-radius); b<=Math.min(size-1,v+radius); b++) {
          for(let a=Math.max(0,u-radius); a<=Math.min(size-1,u+radius); a++) {
            const d = ((a-u)**2 + (b-v)**2)/(radius*radius);
            const off=(b*size+a)*4+channel;
            bytes[off]=Math.max(bytes[off], gain*Math.max(0,1-d));
          }
        }
      }
    }
  }
  for (const r of data.roads) trace(r.p,0,r.w>12 ? 5 : 3,127,false);
  for (const p of data.water) if (p.length>=150) trace(p,0,4,172,true);
  for (const b of data.buildings) trace(b.p,1,b.h>80 ? 6 : 3,198,true);
  return bytes;
}

// One map for the water shader, quays, and the land mask. Red measures
// shoreline proximity, green stores soft shadows and alpha identifies wet spots.
// The origin matches uBounds in city.js (west, north in east/south metres).
export function harbourPixels(data) {
  const size=harbourSize, pixels=new Uint8Array(size*size*4);
  const [west,south,east,north]=data.meta.bounds;
  const dx=(east-west)/size, dz=(north-south)/size;
  const u=x=>(x-west)/dx-.5, v=y=>(north-y)/dz-.5;
  const clamp=i=>Math.max(0,Math.min(size-1,i));
  const cross=[];
  function fill(p) {
    let lo=size-1,hi=0;
    for(let i=1;i<p.length;i+=2) {
      const t=v(p[i]); lo=Math.min(lo,t); hi=Math.max(hi,t);
    }
    for(let row=clamp(Math.ceil(lo));row<=clamp(Math.floor(hi));row++) {
      cross.length=0;
      for(let i=0,j=p.length-2;i<p.length;j=i,i+=2) {
        const a=v(p[j+1]),b=v(p[i+1]);
        if((a>row)!==(b>row))cross.push(u(p[j]+(p[i]-p[j])*(row-a)/(b-a)));
      }
      cross.sort((a,b)=>a-b);
      for(let i=0;i+1<cross.length;i+=2) {
        const end=clamp(Math.floor(cross[i+1]));
        for(let col=clamp(Math.ceil(cross[i]));col<=end;col++){
          pixels[4*(row*size+col)+3]=255;
        }
      }
    }
  }
  for(const p of [...data.sea,...data.water]){
    fill(p);
    for(let i=0;i<p.length;i+=2) {
      const j=(i+2)%p.length, ax=p[i],ay=p[i+1],bx=p[j],by=p[j+1];
      // Ignore the outer edges left by clipping the map to the survey area.
      if((ax===bx&&(ax===west||ax===east)) || (ay===by&&(ay===north||ay===south)))continue;
      const x=bx-ax,y=by-ay,len=x*x+y*y||1;
      const left=clamp(Math.floor(u(Math.min(ax,bx)-40))),right=clamp(Math.ceil(u(Math.max(ax,bx)+40)));
      const top=clamp(Math.floor(v(Math.max(ay,by)+40))),bottom=clamp(Math.ceil(v(Math.min(ay,by)-40)));
      for(let row=top;row<=bottom;row++)for(let col=left;col<=right;col++){
        const a=west+(col+.5)*dx-ax,b=north-(row+.5)*dz-ay;
        const q=Math.max(0,Math.min(1,(a*x+b*y)/len));
        const dist=Math.sqrt((a-q*x)**2+(b-q*y)**2);
        const at=4*(row*size+col);
        pixels[at]=Math.max(pixels[at],Math.round(255*(1-dist/40)));
      }
    }
  }
  return pixels;
}

// Keep a 2 m raster of carriageway clearance. Sampling both sides of a
// street against the whole network also avoids planting across junctions.
export function streetField(data) {
  const [x0,y0,x1,y1]=data.meta.bounds;
  const w=Math.ceil((x1-x0)/2), h=Math.ceil((y1-y0)/2);
  const map=new Float32Array(w*h).fill(20);
  for(const {p,w:width} of data.roads) {
    for(let i=2;i<p.length;i+=2) {
      const x=p[i-2],z=-p[i-1],dx=p[i]-x,dz=-p[i+1]-z;
      const d2=dx*dx+dz*dz;
      if(!d2)continue;
      const half=width/2,pad=half+8;
      const xmin=Math.max(0,Math.floor((x+Math.min(0,dx)-pad-x0)/2));
      const xmax=Math.min(w-1,Math.floor((x+Math.max(0,dx)+pad-x0)/2));
      const ymin=Math.max(0,Math.floor((z+Math.min(0,dz)-pad+y1)/2));
      const ymax=Math.min(h-1,Math.floor((z+Math.max(0,dz)+pad+y1)/2));
      for(let j=ymin;j<=ymax;j++)for(let k=xmin;k<=xmax;k++){
        const u=x0+2*k+1-x,v=2*j+1-y1-z;
        const t=Math.max(0,Math.min(1,(u*dx+v*dz)/d2));
        map[k+w*j]=Math.min(map[k+w*j],Math.sqrt((u-t*dx)**2+(v-t*dz)**2)-half);
      }
    }
  }
  return map;
}
