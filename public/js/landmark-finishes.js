// The hotel has thousands of windows. One 512² atlas, plus two tiled 256²
// surfaces, are shared across the resort. No image downloads or canvas reads.
import * as THREE from 'three';
import { sunSky, weatherMap } from './atmosphere.js';

const sat = a => Math.min(1, Math.max(0, a));
const ramp = (a,b,x) => { const v=sat((x-a)/(b-a)); return v*v*(3-2*v); };
const frac = n => n-Math.floor(n);
const hash = n => frac(Math.sin(n*45.133+13.84)*31295.623);
const { sin, cos, abs, PI, floor } = Math;
const TAU = PI*2;
function map(name, size, pixel) {
  const pixels = new Uint8Array(size*size*4);
  for (let y=0,n=0; y<size; y++) for (let x=0; x<size; x++) {
    const color=pixel((x+.5)/size,(y+.5)/size,x,y);
    pixels[n++]=255*sat(color[0]); pixels[n++]=255*sat(color[1]);
    pixels[n++]=255*sat(color[2]); pixels[n++]=255;
  }
  const t=new THREE.DataTexture(pixels,size,size);
  t.name=name;
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.minFilter=THREE.LinearMipmapLinearFilter;
  t.magFilter=THREE.LinearFilter;
  t.anisotropy=4;
  t.generateMipmaps=true;
  t.needsUpdate=true;
  return t;
}

// Sixteen different suites. Red stores the interior light field, green is
// reflected glass, blue stores glazing occlusion at the aluminium frames.
function suite(s,t) {
  const id=floor(s*4)+4*floor(t*4);
  const u=frac(s*4),v=frac(t*4),x=id%2?1-u:u;
  const drapeL=.075+hash(id)*.19, drapeR=.92-hash(id+62)*.32;
  const reverseShade=id%5===0;
  const reveal=.975-(reverseShade?.23:.08)-hash(id+83)*.22;
  const curtain=x<drapeL || x>drapeR || v>reveal;
  const w=sin(26*TAU*x+.27*cos(4*v)+id)*.1;
  const glow=1/(1+20*((x-.27)**2+(v-.62)**2));
  let radiance=.21+.2*v+.48*glow;
  if (v<.17+.03*x) radiance*=.31;
  if (x>.48 && x<.89 && v>.36 && v<.66) radiance*=.74+.19*sin(5*x+v*11);
  if (v<.28 && x>.36) radiance*=.22;      // recessed sofa
  if (v<.23 && x>.44 && x<.88) radiance+=.19;
  if (x>.13 && x<.42 && v<.33) radiance*=.18;
  if (abs(x-.27)<.009 && v<.52) radiance*=.21;
  if (abs(x-.27)<.082-(v-.5)*.17 && v>.5 && v<.66) radiance=1;
  if (curtain) radiance=v>reveal?.38+.09*cos(v*159):.54+w+.13*glow;
  const bevel=.5+.5*sin((x-.28*v)*6.2);
  const glass=.68+.22*bevel+(curtain?.045+w*.28:0);
  const edge=Math.min(u,1-u,v,1-v,abs(u-.48)*1.45,abs(v-.83)*1.45);
  const frame=ramp(.012,.025,edge);
  return [radiance*frame,glass*frame,.17+.83*frame];
}
function teak(u,v,x,y) {
  const row=floor(u*16);
  const across=frac(u*16), length=frac(v*2+hash(row+54));
  const base=.62+.18*hash(row*144+floor(v*2+hash(row+54)))+.12*hash(83*y+x);
  const grain=sin(TAU*(u*98+.11*sin(v*TAU+row)+.08*sin(v*2*TAU)))*.065;
  const gap=Math.min(across,1-across,length*7,(1-length)*7);
  const k=(base+grain)*(.28+.72*ramp(0,.085,gap));
  return [k,k*.92,k*.84];
}
function pool(u,v) {
  const a=TAU*u,b=TAU*v;
  const ray=sin(6*a+2.1*cos(4*b))+cos(5*b+1.3*sin(8*a))
    +.59*sin(8*b-5*a+1.7*sin(4*a+2*b))+.45*cos(7*a+7*b);
  const light=1-ramp(0,.42,abs(ray));
  const x=frac(u*24),y=frac(v*24);
  const grout=Math.min(x,y)<.083?.85:1;
  return [(.3+.67*light)*grout,(.7+.24*light+.035*ray)*grout,(.86+.14*light)*grout];
}

// Use the normal and the camera direction to change what the windows reflect
// as the pilot flies by. The original material and vertex colours are also
// suitable for the native bake, which never executes the shader additions.
export function glaze(material, dusk, hotel=false) {
  if (hotel) material.map=map('Sands · curtain and suite atlas',512,suite);
  material.customProgramCacheKey=()=>hotel?'bay-suites-v3':'bay-glazing-v3';
  material.onBeforeCompile=shader=>{
    shader.uniforms.uBayDusk=dusk;
    shader.uniforms.weather={value:weatherMap()};
    shader.fragmentShader=sunSky+'\nuniform float uBayDusk;\n'+shader.fragmentShader;
    if (hotel) shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','');
    const interior=hotel?`
      vec3 suiteTex=texture2D(map,vMapUv).rgb;
      float occupied=step(.55,diffuseColor.r);
      float farRoom=smoothstep(330.0,1100.0,length(vViewPosition));
      vec3 tint=mix(diffuseColor.rgb,vec3(.028,.085,.16),occupied);
      tint=mix(tint,.42*tint+.58*vec3(.037,.072,.115),uBayDusk);
      vec3 daylight=tint*(.21+.41*suiteTex.g)*(1.-.37*uBayDusk)+bayReflection*(.85+.30*suiteTex.g);
      float lampField=mix(suiteTex.r,.38,farRoom);
      vec3 glow=mix(diffuseColor.rgb,vec3(.94,.55,.29),.37)*(.065+1.08*lampField);
      vec3 room=glow+bayReflection*.38;
      outgoingLight=mix(daylight,room,occupied*(.035+.94*uBayDusk))*suiteTex.b+totalSpecular;
    `:`
      outgoingLight=outgoingLight*mix(.49,.76,uBayDusk)+bayReflection;
    `;
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 bayEye=normalize(vViewPosition);
      vec3 bayRay=inverseTransformDirection(reflect(-bayEye,normal),viewMatrix);
      float bayEdge=pow(1.0-clamp(dot(normal,bayEye),0.0,1.0),3.0);
      float baySun=max(0.0,dot(bayRay,normalize(vec3(-1.0,mix(.65,.09,uBayDusk),-.62))));
      float skyBand=smoothstep(-.01,.42,bayRay.y);
      vec3 zenith=mix(vec3(.18,.46,.76),vec3(.036,.092,.21),uBayDusk);
      vec3 horizon=mix(vec3(.55,.77,.91),vec3(.29,.27,.40),uBayDusk);
      vec3 baySky=mix(horizon,zenith,skyBand);
      baySky=mix(reflectedSky(bayRay)*vec3(.57,.89,.99),baySky,uBayDusk);
      baySky+=vec3(1.0,.49,.22)*pow(baySun,12.0)*(.29+.65*uBayDusk);
      baySky+=vec3(1.0,.75,.47)*pow(baySun,175.0);
      float wallAngle=floor((bayRay.x+.35*bayRay.z)*34.0);
      vec3 world=cameraPosition-vViewPosition*mat3(viewMatrix);
      float panes=fract(sin(wallAngle*47.2)*327.51);
      float height=.058+.155*panes-.0013*world.y;
      float visibility=smoothstep(height-.019,height+.017,bayRay.y);
      vec3 low=mix(vec3(.018,.105,.147)*(.52+.69*panes),vec3(.011,.03,.073),uBayDusk);
      vec3 bayReflection=mix(low,baySky,visibility)*(.46+.42*bayEdge);
      ${interior}
      #include <opaque_fragment>`);
  };
  return material;
}

export function terraceFinishes(common,dusk,updaters) {
  const wood=new THREE.MeshStandardMaterial({...common, roughness:.68,
    map:map('SkyPark · staggered teak',256,teak)});
  const water=new THREE.MeshBasicMaterial({...common,
    map:map('SkyPark · pool tiles and caustics',256,pool)});
  const shade=new THREE.MeshBasicMaterial({...common,color:0x190e20,
    transparent:true,opacity:.31,depthWrite:false});
  shade.forceSinglePass=true;
  shade.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 vPatch;\n'+shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\nvPatch=uv;');
    shader.fragmentShader='varying vec2 vPatch;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',
      'diffuseColor.a*=1.-smoothstep(.13,.5,length(vPatch-.5));\n#include <opaque_fragment>');
  };
  const time={value:0};
  updaters.push(t=>{time.value=t;});
  water.onBeforeCompile=shader=>{
    shader.uniforms.uDusk=dusk;
    shader.uniforms.uTime=time;
    shader.vertexShader='varying vec3 vSurface;\n'+shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nvSurface=mvPosition.xyz;');
    shader.fragmentShader='varying vec3 vSurface;\nuniform float uDusk,uTime;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 flow=vec2(uTime*.029,-uTime*.037);
      vec3 tile=texture2D(map,vMapUv).rgb;
      float wave=texture2D(map,vMapUv.yx*.82+flow).r;
      float ripple=texture2D(map,vMapUv*1.27-flow).r;
      vec3 eye=normalize(vSurface);
      vec3 upward=normalize(mat3(viewMatrix)*vec3(0.,1.,0.));
      float shallow=1.-abs(dot(eye,upward));
      vec3 sky=mix(vec3(.56,.78,1.),vec3(1.,.54,.41),uDusk);
      vec3 caustics=vec3(.12,.52,.64)*(ripple+wave-.91)*.52;
      vec3 lit=tile*diffuseColor.rgb+caustics;
      float reflection=pow(shallow,3.)*(.54+.23*wave);
      diffuseColor.rgb=mix(lit,sky,reflection)+.31*smoothstep(1.67,1.97,wave+ripple);
    `);
  };
  return {wood,water,shade};
}
