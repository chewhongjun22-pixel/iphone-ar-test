// A static sun needs one depth field for the entire flight. Project the real
// triangles along the light direction onto the bay, retaining the height of
// the nearest occluder. No shadow camera, second scene pass or depth extension.
// The gap below the SkyPark and the holes between the museum petals survive.
export const sunSize=1536;
export const origin=-1536, span=3328, ceiling=320;
export function sunPixels(meshes,size=sunSize,view={}){
  const {west=origin,north=origin,width=span,x=1/.65,z=.62/.65,maxY=ceiling}=view;
  const bytes=new Uint8Array(size*size), scale=size/width;
  for(const [xyz,idx] of meshes){
    const projected=new Float32Array(xyz.length);
    for(let i=0;i<xyz.length;i+=3){
      const y=xyz[i+1];
      projected[i]=(xyz[i]+y*x-west)*scale-.5;
      projected[i+1]=(xyz[i+2]+z*y-north)*scale-.5;
      projected[i+2]=y*(255/maxY);
    }
    const end=idx?idx.length:xyz.length/3;
    for(let i=0;i<end;i+=3){
      const a=idx?idx[i]*3:i*3, b=idx?idx[i+1]*3:a+3, c=idx?idx[i+2]*3:a+6;
      const x=projected[a],z=projected[a+1],h=projected[a+2];
      const u=projected[b]-x,v=projected[b+1]-z,w=projected[c]-x,q=projected[c+1]-z;
      const area=u*q-v*w;
      if(Math.abs(area)<.17)continue;
      const lo=Math.max(0,Math.ceil(x+Math.min(0,u,w)));
      const hi=Math.min(size-1,Math.floor(x+Math.max(0,u,w)));
      if(lo>hi)continue;
      const top=Math.max(0,Math.ceil(z+Math.min(0,v,q)));
      const bottom=Math.min(size-1,Math.floor(z+Math.max(0,v,q)));
      const dh=projected[b+2]-h,dk=projected[c+2]-h;
      for(let j=top;j<=bottom;j++){
        const f=j-z;
        for(let k=lo;k<=hi;k++){
          const r=((k-x)*q-f*w)/area,s=(f*u-(k-x)*v)/area;
          if(r<0||s<0||r+s>1)continue;
          const ix=j*size+k;
          bytes[ix]=Math.min(255,Math.max(bytes[ix],Math.round(h+dh*r+dk*s)));
        }
      }
    }
  }
  return bytes;
}
