// Kestrel Reach is a fictional disk. All clients, the mini-map, drawings and
// the terrain share these coordinates. No camera, GPS or room-specific origin.
export const sites=[[-.505,.052],[.01,-.245],[.492,.046]];
export const paths=[
  [[-.742,.45],[-.612,.362],[-.557,.251],[-.596,.158],sites[0]],
  [[-.25,.716],[-.15,.509],[-.157,.312],[-.07,.147],[-.095,-.012],[.012,-.124],sites[1]],
  [[.384,.645],[.503,.487],[.45,.36],[.555,.218],sites[2]]
];
export const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
export const lerp=(a,b,t)=>a+(b-a)*t;
export const tau=2*Math.PI;
export const toRad=Math.PI/180;
export const wrap=t=>Math.atan2(Math.sin(t),Math.cos(t));
export const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

// Catmull-Rom through the landmarks, so the player and replay use the same
// position at every tick, even when sampled at different frame rates.
export function at(lane,fraction,routeSet=paths){
  const p=routeSet[lane],last=p.length-1,f=clamp(fraction,0,1)*last;
  const i=Math.min(Math.floor(f),last-1),t=f-i;
  const a=p[Math.max(0,i-1)],b=p[i],c=p[i+1],d=p[Math.min(last,i+2)];
  return b.map((v,j)=>v+t*.5*((c[j]-a[j])+t*((2*a[j]-5*v+4*c[j]-d[j])+t*(3*(v-c[j])-a[j]+d[j]))));
}
export function random(seed){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}
export function readImage(img,w=img.width){
  const c=document.createElement('canvas');c.width=c.height=w;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(img,0,0,w,w);
  return ctx.getImageData(0,0,w,w).data;
}
const firstImages=new Map();
function image(src,priority='auto'){
  const img=new Image();
  img.decoding='async';img.fetchPriority=priority;
  img.src=new URL(src,import.meta.url);
  return img;
}
export function primeTerrain(id){
  for(const src of id==='marina'?['marina-map.webp','marina-relief.png']:['reach-nav.webp','relief.png']){
    firstImages.set(src,image(src,'low'));
  }
}
export async function loadTexture(src){
  const img=firstImages.get(src)||image(src);
  firstImages.delete(src);
  await img.decode();
  return img;
}
export async function reachDetail(){
  const [map,floor,canopy,tufts]=await Promise.all(['reach.webp','floor.webp','canopy.webp','tufts.webp'].map(loadTexture));
  return {map,floor,canopy,tufts};
}
// The playable navigator and detailed model use the same full height field.
// A missing cosmetic layer must never prevent an opening move.
export async function loadReach(navigatorOnly=false){
  const [textures,relief]=await Promise.all([
    navigatorOnly?loadTexture('reach-nav.webp').catch(()=>loadTexture('reach.webp')).then(map=>({map})):reachDetail(),
    loadTexture('relief.png')
  ]);
  const bytes=readImage(relief),n=relief.width;
  const h=new Float32Array(n*n),forest=new Uint8Array(n*n);
  for(let j=0;j<n*n;j++){
    h[j]=(bytes[4*j]*256+bytes[4*j+1])/65535;
    forest[j]=bytes[4*j+2];
  }
  const index=(x,z)=>clamp(Math.round((x+1)*(n-1)*.5),0,n-1)+n*clamp(Math.round((z+1)*(n-1)*.5),0,n-1);
  const cover=(x,z)=>forest[index(x,z)]/255;
  function height(x,z){
    const u=clamp((x+1)*(n-1)*.5,0,n-1.001),v=clamp((z+1)*(n-1)*.5,0,n-1.001);
    const i=Math.floor(u),k=Math.floor(v),j=i+n*k;
    return lerp(lerp(h[j],h[j+1],u-i),lerp(h[j+n],h[j+n+1],u-i),v-k);
  }
  return {...textures,height,cover,sites,at,frame:1.13};
}

// Pick a low overlook with an unobstructed view of a beacon. Terrain is
// sampled along the line to avoid dropping the viewer into the back of a hill.
export function overlooks(height){
  return sites.map(([x,z])=>{
    let best=-Infinity,spot;
    for(const yaw of [0,.35,-.38,.63,-.61,1,-1]){
      for(const radius of [.123,.097,.073,.15]){
        const a=x+Math.sin(yaw)*radius,b=z+Math.cos(yaw)*radius;
        const h=height(a,b),top=height(x,z);
        let wall=0;
        for(let i=1;i<30;i++){
          const t=i/30;
          wall=Math.max(wall,height(lerp(a,x,t),lerp(b,z,t))-lerp(h+.003,top+.016,t));
        }
        const score=-wall*9-Math.abs(h-top)*.39-Math.abs(radius-.114)*.24-Math.abs(yaw)*.002;
        if(score>best){best=score;spot=[a,b]}
      }
    }
    return spot;
  });
}
