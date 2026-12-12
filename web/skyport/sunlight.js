import * as T from 'three';

// A static sun needs one depth field for the entire flight. Project the real
// triangles along the light direction onto the bay, retaining the height of
// the nearest occluder. No shadow camera, second scene pass or depth extension.
// The gap below the SkyPark and the holes between the museum petals survive.
const origin=-1536, span=3328, ceiling=320;
export function bakeSun(meshes,size=1536){
  const bytes=new Uint8Array(size*size), scale=size/span;
  for(const mesh of meshes){
    const {attributes:{position},index}=mesh.geometry;
    const xyz=position.array,idx=index?.array;
    const projected=new Float32Array(xyz.length);
    for(let i=0;i<xyz.length;i+=3){
      const y=xyz[i+1]/.65;
      projected[i]=(xyz[i]+y-origin)*scale-.5;
      projected[i+1]=(xyz[i+2]+.62*y-origin)*scale-.5;
      projected[i+2]=xyz[i+1]*(255/ceiling);
    }
    const end=idx?idx.length:position.count;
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
  const texture=new T.DataTexture(bytes,size,size,T.RedFormat);
  texture.name='Bay · solar elevation';
  texture.magFilter=texture.minFilter=T.LinearFilter;
  texture.needsUpdate=true;
  return texture;
}

export const sunMask=/* glsl */ `
  uniform sampler2D uSunHeight;
  float occlusion(vec3 p){
    vec2 uv=(p.xz+p.y*vec2(1.,.62)/.65-vec2(${origin}.))/${span}.;
    float altitude=texture2D(uSunHeight,uv).r*${ceiling}.;
    float bounds=min(min(uv.x,uv.y),1.-max(uv.x,uv.y));
    return smoothstep(3.6,9.2,altitude-p.y)*smoothstep(.0,.022,bounds);
  }
`;

// Only the static, world-space meshes participate. An animated Ferris wheel,
// the user's drone and moving river traffic must never leave frozen shadows.
export function daylight(city,landmarks) {
  const casters=[city.layers.buildings];
  const dusk={value:0};
  const architecture=['solid','glass','rooms','wood'].map(name=>
    landmarks.group.getObjectByName('Bay architecture • '+name));
  for(const name of ['boardwalk','glass'])architecture.push(city.group.getObjectByName('Pavilion · '+name));
  for(const mesh of architecture){
    if(!mesh)continue;
    casters.push(mesh);
    const material=mesh.material;
    const original=material.onBeforeCompile;
    const cacheKey=material.customProgramCacheKey();
    material.customProgramCacheKey=()=>cacheKey+'-sun';
    material.onBeforeCompile=(program,renderer)=>{
      original.call(material,program,renderer);
      program.uniforms.uSunHeight=city.sunHeight;
      program.uniforms.uShadeDusk=dusk;
      program.fragmentShader=sunMask+'\nuniform float uShadeDusk;\n'+
        program.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 positionInBay=cameraPosition-vViewPosition*mat3(viewMatrix);
        float shade=occlusion(positionInBay)*(1.-uShadeDusk);
        outgoingLight*=mix(vec3(1.),vec3(.40,.54,.71),shade);
        #include <opaque_fragment>`);
    };
  }
  return night=>{
    dusk.value=+night;
    if(!night)city.sunHeight.value??=bakeSun(casters);
  };
}
