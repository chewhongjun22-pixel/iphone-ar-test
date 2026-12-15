import {at as point,clamp,readImage} from './reach.js';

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
  const [map,relief]=await Promise.all(['marina-map.webp','marina-relief.png'].map(src=>{
    const img=new Image();
    img.src=new URL(src,import.meta.url);
    return img.decode().then(()=>img);
  }));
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
