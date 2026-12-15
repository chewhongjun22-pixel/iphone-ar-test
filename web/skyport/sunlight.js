import * as T from 'three';
import {origin,span,ceiling,sunSize,sunPixels} from './sun-pixels.js';

function triangles(meshes){
  return meshes.map(({geometry:g})=>[g.attributes.position.array,g.index?.array]);
}

export function bakeSun(meshes,size=sunSize,view={}){
  return sunTexture(sunPixels(triangles(meshes),size,view),size);
}

function sunTexture(bytes,size){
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

// Filter the *coverage* at water level, never the height of a building.
// One texel is about three metres. Two separable passes bake the soft
// shadow into a spare channel of the shore map, with no new frame cost.
function shadeHarbour(city,sun) {
  const shore=city.layers.water.userData.harbour.uShore.value;
  const {width:w,height:h,data}=shore.image;
  const {x0,z0,width,depth}=city.bounds;
  const mask=new Uint8Array(w*h), {data:solar,width:n}=sun.image;
  const sx=width*n/(w*span),sz=depth*n/(h*span);
  const dx=(x0-origin)*n/span+sx*.5,dz=(z0-origin)*n/span+sz*.5;
  for(let row=0;row<h;row++){
    const y=Math.floor(row*sz+dz);
    if(y<0||y>=n)continue;
    for(let col=0;col<w;col++){
      const x=Math.floor(col*sx+dx);
      if(x<0||x>=n)continue;
      mask[row*w+col]=Math.max(0,Math.min(255,(solar[y*n+x]-2)*44));
    }
  }
  const blur=(i,k)=>(mask[i-2*k]+4*mask[i-k]+6*mask[i]+4*mask[i+k]+mask[i+2*k]+8)>>4;
  for(let y=0;y<h;y++){
    for(let i=y*w+2;i<(y+1)*w-2;i++)data[4*i+1]=blur(i,1);
  }
  for(let i=0;i<w*h;i++)mask[i]=data[i*4+1];
  for(let i=w*2;i<w*(h-2);i++)data[4*i+1]=blur(i,w);
  shore.needsUpdate=true;
}

// Only the static, world-space meshes participate. An animated Ferris wheel,
// the user's drone and moving river traffic must never leave frozen shadows.
export function daylight(city,landmarks,prepare) {
  const casters=[city.layers.buildings];
  const dusk={value:0};
  const architecture=['solid','glass','rooms','wood'].map(name=>
    landmarks.group.getObjectByName('Bay architecture • '+name));
  for(const name of ['boardwalk','glass'])architecture.push(city.group.getObjectByName('Pavilion · '+name));
  // The quay receives the tall towers' long shadows here. Its local
  // map handles the shorter occlusion of light bouncing off the bay.
  for(const name of ['stone','glazing']){
    const part=city.group.getObjectByName('Fullerton · '+name);
    if(part)architecture.push(part);
  }
  for(const mesh of architecture){
    if(!mesh)continue;
    casters.push(mesh);
    const material=mesh.material;
    const original=material.onBeforeCompile;
    const cacheKey=material.customProgramCacheKey();
    const attenuation=mesh.name.startsWith('Fullerton ·')?'.76,.809,.875':'.40,.54,.71';
    material.customProgramCacheKey=()=>cacheKey+'-sun';
    material.onBeforeCompile=(program,renderer)=>{
      original.call(material,program,renderer);
      program.uniforms.uSunHeight=city.sunHeight;
      program.uniforms.uShadeDusk=dusk;
      program.fragmentShader=sunMask+'\nuniform float uShadeDusk;\n'+
        program.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 positionInBay=cameraPosition-vViewPosition*mat3(viewMatrix);
        float shade=occlusion(positionInBay)*(1.-uShadeDusk);
        outgoingLight*=mix(vec3(1.),vec3(${attenuation}),shade);
        #include <opaque_fragment>`);
    };
  }
  const pending=prepare?.(triangles(casters));
  const apply=(night,depth)=>{
    dusk.value=+night;
    if(!night&&!city.sunHeight.value){
      city.sunHeight.value=depth ? sunTexture(depth,sunSize) : bakeSun(casters);
      shadeHarbour(city,city.sunHeight.value);
    }
  };
  apply.pending=pending;
  return apply;
}
