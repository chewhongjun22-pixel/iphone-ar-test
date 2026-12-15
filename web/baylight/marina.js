import {at as point,clamp,readImage,loadTexture} from './reach.js';

// Three light gardens anchored in the water. These are stage coordinates
// on a unit disk, shared by the table, the navigator and the live game.
export const radius=920;
export const heightUnit=1.5/radius;
export const gardens=[[-.282,-.058],[.012,-.134],[.338,.013]];
export const ribbons=[
  [[-.338,.204],[-.265,.175],[-.218,.118],[-.297,.047],gardens[0]],
  [[-.119,.233],[-.061,.171],[.053,.109],[.021,.041],[-.038,-.043],gardens[1]],
  [[.203,.206],[.266,.148],[.233,.07],[.273,.009],gardens[2]]
];
export const viewpoints=[[-.126,.16],[.016,.192],[.039,-.069]];
export const at=(i,f)=>point(i,f,ribbons);

export const festival={vista:['Singapore Flyer','Marina Bay Sands','Downtown skyline'],sites:gardens,at,viewpoints,eye:.0085,headingOffset:1.91,
  pitches:[.107,.146,.151],orbit:{heading:.154,pitch:-.79,zoom:1.035},marina:true};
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
  const [model,ground,{miniature}]=await Promise.all([
    readTable(signal),loadTexture('marina-ground.webp'),import('./miniature.js')
  ]);
  return {model,ground,createScene:miniature};
}
