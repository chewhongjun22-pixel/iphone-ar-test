import {at as point,clamp,distance,lerp,readImage,loadTexture} from './reach.js';
import {marinaHeading} from '../skyport/orbit.js';

// One floating stage and one continuous festival run. Coordinates are
// fractions of the game board, shared by the table, dial and ride camera.
export const radius=920;
export const basin=[-343,-114];
export const heightUnit=1.5/radius;
export const gardens=[[.048,-.147]];
export const ribbons=[[[-.325,.183],[-.235,.095],[-.184,-.025],[-.075,-.039],
  [.017,.067],[.13,.119],[.226,.047],[.179,-.076],gardens[0]]];
export const viewpoints=[[.062,.174]];

// The game clock advances by distance, but the control points of the
// curve are unevenly spaced. Invert cumulative length once on load. The
// table, placement preview, ride and C3 then use the same cheap lookup.
const samples=512;
const parameters=ribbons.map((path,lane)=>{
  const lengths=[0],table=new Float32Array(samples+1);
  let prev=path[0];
  for(let i=1;i<=samples;i++){
    const p=point(lane,i/samples,ribbons);
    lengths.push(lengths[i-1]+distance(prev,p));
    prev=p;
  }
  for(let i=1,j=1;i<=samples;i++){
    const s=lengths[samples]*i/samples;
    while(j<samples&&lengths[j]<s)j++;
    table[i]=(j-1+(s-lengths[j-1])/(lengths[j]-lengths[j-1]))/samples;
  }
  return table;
});
export function at(lane,f){
  const u=clamp(f,0,1)*samples,i=Math.min(samples-1,Math.floor(u)),table=parameters[lane];
  return point(lane,lerp(table[i],table[i+1],u-i),ribbons);
}

// The dial is stored rotated and uses clockwise bearings. Open on the
// same side of the bay as the phone map and native tour.
export const orientation=1.91;
export const festival={vista:['Marina Bay Sands'],sites:gardens,at,viewpoints,eye:.0085,headingOffset:orientation,
  pitches:[.146],orbit:{heading:-marinaHeading-orientation,pitch:-.79,zoom:1.035},marina:true};
export async function loadMarina(){
  const [map,relief]=await Promise.all(['marina-map.webp','marina-relief.png'].map(loadTexture));
  const pixels=readImage(relief),n=relief.width;
  const index=v=>clamp(Math.floor((1+v)*n*.5),0,n-1);
  const level=(x,z)=>pixels[4*(index(x)+index(z)*n)];
  function height(x,z){
    return Math.max(.00038,(level(x,z)-1)*heightUnit);
  }
  function openWater(x,z){
    if(x<-.442||x>.51||z<-.208||z>.251)return false;
    // Keep the viewpoint off the quays and out of the glowing sculptures.
    const d=.008;
    return !level(x,z)&&!level(x+d,z)&&!level(x-d,z)&&!level(x,z+d)&&!level(x,z-d)&&
      gardens.every(([a,b])=>Math.hypot(x-a,z-b)>.021);
  }
  return {...festival,map,height,openWater,heightUnit,levels:pixels};
}

// BAY3. Curtain-wall probes, vertices in eighths of a metre, four bytes
// per surface finish, then delta-coded indices for four views and water.
// The file is local and gzip-compressed even when served from the SW cache.
export function unpackTable(bytes){
  if(bytes.byteLength<36)throw Error('Missing table header');
  const [tag,count,length,board,close,eye,width,height,mirror]=new Uint32Array(bytes,0,9);
  const offset=36+4*width*height;
  if(tag!==0x33594142||width!==514||!height||height>256||!count||
    !mirror||mirror>board||board>close||close>eye||eye>=length||[length,mirror,board,close,eye].some(v=>v%3)||
    bytes.byteLength!==offset+10*count+2*(count%2)+4*length)throw Error('Invalid table');
  const glass=new Uint8Array(bytes,36,offset-36);
  const delta=new Int16Array(bytes,offset,3*count),position=new Int16Array(count*3);
  let x=0,y=0,z=0;
  for(let i=0;i<count;i++){
    position[3*i]=x+=delta[i];
    position[3*i+1]=y+=delta[count+i];
    position[3*i+2]=z+=delta[2*count+i];
  }
  const paint=new Uint8Array(bytes,offset+6*count,4*count);
  const index=new Uint32Array(bytes,bytes.byteLength-4*length);
  for(let i=0,previous=0;i<length;i++){
    // The differences are unsigned with wraparound. Reject corrupt ranges
    // before an invalid draw can leave the play surface blank.
    previous=index[i]=(previous+index[i])>>>0;
    if(previous>=count)throw Error('Invalid table index');
  }
  return {position,paint,index,mirror,board,close,eye,glass,width,height};
}
async function readTable(signal){
  const response=await fetch(new URL('./marina-table.bin',import.meta.url),{signal});
  if(!response.ok)throw Error('Table unavailable');
  return unpackTable(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
export async function tableData(signal){
  const [model,ground,crowns,{miniature}]=await Promise.all([
    readTable(signal),loadTexture('marina-ground.webp'),loadTexture('marina-crowns.webp'),import('./miniature.js')
  ]);
  return {model,ground,crowns,createScene:miniature};
}
