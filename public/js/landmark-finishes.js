// The hotel has thousands of windows. One 512² atlas, plus two tiled 256²
// surfaces, are shared across the resort. No image downloads or canvas reads.
import * as THREE from 'three';
import { sunSky, weatherMap } from './atmosphere.js';

import {dimensions,finishPixels} from './finish-pixels.js';

function map(name,key,baked){
  const size=dimensions[key];
  const pixels=baked?.[key]??finishPixels(key);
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

export function livingWall(baked){
  return map('Supertree · vertical gardens','wall',baked);
}

export function paneGrid(baked){
  const texture=map('Gardens · glazing bars','glass',baked);
  texture.repeat.set(8,6);
  return texture;
}

// Use the normal and the camera direction to change what the windows reflect
// as the pilot flies by. The original material and vertex colours are also
// suitable for the native bake, which never executes the shader additions.
export function glaze(material, dusk, hotel=false,baked) {
  if (hotel) material.map=map('Sands · curtain and suite atlas','rooms',baked);
  const grid=!!material.map&&!hotel;
  material.customProgramCacheKey=()=>hotel?'bay-suites-v5':grid?'bay-roof-panes-v1':'bay-glazing-v5';
  material.onBeforeCompile=shader=>{
    shader.uniforms.uBayDusk=dusk;
    shader.uniforms.weather={value:weatherMap()};
    shader.fragmentShader=sunSky+'\nuniform float uBayDusk;\n'+shader.fragmentShader;
    if (hotel) shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','');
    let interior=hotel?`
      vec3 suiteTex=texture2D(map,vMapUv).rgb;
      float occupied=step(.55,diffuseColor.r);
      float farRoom=smoothstep(330.0,1100.0,length(vViewPosition));
      // Project the west-facing glass onto the low expo roof plane. The
      // highlight stays attached to the stepped vaults as the pilot moves.
      vec2 roof=world.xz+bayRay.xz*max(0.,world.y-33.)/max(.045,-bayRay.y)-vec2(139.,-2.);
      float across=dot(roof,vec2(.921,.389));
      float along=dot(roof,vec2(.389,-.921));
      float span=min(min(abs(along+270.)/113.,abs(along+53.)/78.),abs(along-90.)/61.);
      float width=max(2.5,fwidth(across));
      float vaulted=1.-smoothstep(36.-width,36.+width,abs(across+111.+max(0.,-along-120.)*.17));
      vaulted*=1.-smoothstep(.91,1.06,span);
      vaulted*=smoothstep(.065,.17,-bayRay.y)*smoothstep(32.,48.,world.y);
      float ribs=.5+.5*cos(.57*across)*(1.-smoothstep(2.,8.,width));
      bayReflection=mix(bayReflection,vec3(.42,.468,.462)*(.65+.35*ribs),.78*vaulted*(1.-uBayDusk));
      vec3 tint=mix(diffuseColor.rgb,vec3(.041,.101,.14),occupied);
      tint=mix(tint,.42*tint+.58*vec3(.037,.072,.115),uBayDusk);
      vec3 daylight=tint*(.29+.49*suiteTex.g)*(1.-.37*uBayDusk)+bayReflection*(.77+.33*suiteTex.g);
      // The broad faces of the hotel have cool, low-transmission glass.
      // Keep glancing reflections of the sky and the silver vaults, while
      // avoiding the white wall of sky that hid the three separate blades.
      float grazing=clamp(.79*bayEdge+.46*vaulted+.29*pow(baySun,12.),0.,1.);
      vec3 coating=mix(vec3(.072,.158,.234),vec3(.54,.68,.77),grazing);
      float strength=(.73+.27*farRoom)*(1.-uBayDusk);
      daylight*=mix(vec3(1.),coating,strength);
      float lampField=mix(suiteTex.r,.38,farRoom);
      vec3 glow=mix(diffuseColor.rgb,vec3(.94,.55,.29),.37)*(.065+1.08*lampField);
      vec3 room=glow+bayReflection*.38;
      float frame=mix(suiteTex.b,.84,.27*farRoom);
      outgoingLight=mix(daylight,room,occupied*(.023+.94*uBayDusk))*frame+totalSpecular;
    `:`
      // Frosted clerestories scatter daylight under the white roof lips.
      // Keeping their return close in value to the glazing avoids hot
      // subpixel stripes on every vault during a slow camera glide.
      vec3 frosted=vec3(.33,.397,.408)*mix(1.,.15,uBayDusk);
      outgoingLight=mix(outgoingLight*mix(.49,.76,uBayDusk)+bayReflection,
        frosted+.17*bayReflection,smoothstep(.5,.7,diffuseColor.r));
    `;
    if(grid)interior+=`
      // The ribs are geometry. Only the much smaller mullions and shade
      // patterns use the filtered grid, including on the reflected sky.
      vec3 panel=sampledDiffuseColor.rgb;
      float frame=smoothstep(.858,.965,panel.r);
      outgoingLight=outgoingLight*(.62+.44*panel.g);
      outgoingLight=mix(outgoingLight,vec3(.71,.78,.77)*(.96-.71*uBayDusk),frame*.79);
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
      baySky=mix(reflectedSky(bayRay)*vec3(.70,.91,.94),baySky,uBayDusk);
      baySky+=vec3(1.0,.49,.22)*pow(baySun,12.0)*(.29+.65*uBayDusk);
      baySky+=vec3(1.0,.75,.47)*pow(baySun,175.0);
      // Blend across a reflected building boundary. A hard floor() on
      // the view ray could change a whole bank of windows in one frame.
      float angle=(bayRay.x+.35*bayRay.z)*34.;
      float wallAngle=floor(angle);
      float edge=clamp(fwidth(angle),.075,.5);
      vec3 world=cameraPosition-vViewPosition*mat3(viewMatrix);
      vec2 buildings=fract(sin(vec2(wallAngle,wallAngle+1.)*47.2)*327.51);
      float panes=mix(buildings.x,buildings.y,smoothstep(1.-edge,1.,fract(angle)));
      float height=.058+.155*panes-.0013*world.y;
      float visibility=smoothstep(height-.019,height+.017,bayRay.y);
      vec3 low=mix(vec3(.044,.109,.137)*(.64+.57*panes),vec3(.011,.03,.073),uBayDusk);
      vec3 bayReflection=mix(low,baySky,visibility)*(.46+.42*bayEdge);
      ${interior}
      #include <opaque_fragment>`);
  };
  return material;
}

export function terraceFinishes(common,dusk,updaters,baked) {
  const wood=new THREE.MeshStandardMaterial({...common, roughness:.68,
    map:map('SkyPark · staggered teak','teak',baked)});
  const water=new THREE.MeshBasicMaterial({...common,
    map:map('SkyPark · pool tiles and caustics','pool',baked)});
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
