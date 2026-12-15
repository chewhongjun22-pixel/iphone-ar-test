// Reuse Skyport's Marina Bay buildings, roof models and waterfront. Keep
// their native units so the glass, sunshine and water shaders still agree.
import * as T from '../vendor/three.module.js';
import {cityLayers} from '../skyport/city.js';
import {buildLandmarks} from '../skyport/landmarks.js';
import {daylight} from '../skyport/sunlight.js';
import {createSky} from '../skyport/atmosphere.js';
import {createWaterfront} from '../skyport/waterfront.js';
import {mergeGeometries} from '../vendor/BufferGeometryUtils.js';
import {tau} from './reach.js';
import {radius} from './marina.js';
import {tableMeshes} from './disk.js';
import {preparePrograms} from './landscape.js';

// The circular crop is centred on the festival, with the Sands across the
// water. The game and its network protocol use only unit disk coordinates.
export {radius};
export const orientation=1.91;
export const center=new T.Vector3(-343,0,-114);
export const turn=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),-orientation);

// The offline asset generator drains the same steps synchronously.
export function district(data){
  const layers=buildDistrict(data);
  let result=layers.next();
  while(!result.done)result=layers.next();
  return result.value;
}
export async function prepareDistrict(data,pause){
  const layers=buildDistrict(data);
  let start=performance.now();
  for(let next=layers.next();;next=layers.next()){
    if(next.done)return next.value;
    if(performance.now()-start>=10){
      await pause();
      start=performance.now();
    }
  }
}
function* buildDistrict(data){
  const city=yield* cityLayers(data);
  yield;
  const landmarks=buildLandmarks(data,city.field);
  yield;
  city.addGrove(landmarks.group.userData.grovePlan);
  city.setSolid(true);city.setStyle('day');city.setPlinth(8);
  landmarks.setNight(false);landmarks.update(17,0);
  yield;
  daylight(city,landmarks)(false);
  // The shared glass shader already accounts for grazing sky reflections.
  // A second tint here would make the hotel almost black at water level.
  const scene=new T.Scene();
  const fill=new T.HemisphereLight(0xbfe4ff,0xa6b5c8,1.91);
  const sun=new T.DirectionalLight(0xffedd2,2.43);
  const rim=new T.DirectionalLight(0xcce7ff,.68);
  sun.position.set(-1000,650,-620);
  rim.position.set(900,460,250);
  scene.add(city.group,landmarks.group,fill,sun,rim);
  scene.fog=new T.Fog(0xb0d6ec,9000,12000);
  city.update(17,1024,scene.fog,null,9);
  return {scene,city,landmarks};
}


// Cut the same round plinth through every city material, including the
// custom window and road shaders. Reconstruct the final vertex position
// after instancing and deformation so tall facades stay attached to land.
function circularTable(scene,textures){
  const inverse={value:new T.Matrix4()},limit={value:1};
  const patched=new Set();
  scene.traverse(o=>{
    if(!o.material)return;
    for(const m of [o.material].flat()){
      if(patched.has(m))continue;
      patched.add(m);
      const compile=m.onBeforeCompile,program=m.customProgramCacheKey();
      m.customProgramCacheKey=()=>program+'|baylight-table';
      m.onBeforeCompile=function(s,renderer){
        compile.call(this,s,renderer);
        // Terrain, cloud, shadow and glass maps are bound by the city's
        // shader hooks. They are absent from the original material fields.
        for(const {value} of Object.values(s.uniforms)){
          if(value?.isTexture&&!value.isRenderTargetTexture)textures.add(value);
        }
        if(s.uniforms.uGlass){
          // A table must never use the first-person reflection from a
          // different camera when the two views share a renderer.
          s.fragmentShader=s.fragmentShader.replace('if(aerial>=1.)','if(uTableLimit<100. || aerial>=1.)');
        }
        s.uniforms.uTableInverse=inverse;s.uniforms.uTableLimit=limit;
        const rename=src=>src.replace(/void\s+main\s*\(/,'void renderBay(');
        s.vertexShader='uniform mat4 uTableInverse; varying vec2 vDisk;\n'+rename(s.vertexShader)+`
          void main(){
            renderBay();
            vec4 p=uTableInverse*gl_Position;
            vDisk=p.xz/p.w;
          }`;
        s.fragmentShader='uniform float uTableLimit; varying vec2 vDisk;\n'+rename(s.fragmentShader)+`
          void main(){
            if(uTableLimit<100. && dot(vDisk,vDisk)>uTableLimit)discard;
            renderBay();
          }`;
      };
    }
  });
  return (camera,table,expand)=>{
    inverse.value.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
    limit.value=table?(1+3.8*expand)**2:1000;
  };
}

// A lantern festival over the basin. A low pontoon, bronze rails, pearl
// blades and a suspended luminous seed give each garden a clear silhouette.
function lotus(parent,land){
  return land.sites.map(([x,z],lane)=>{
    const group=new T.Group(),batches=new Map();
    group.position.set(x,.00041,z);group.scale.setScalar(.001);parent.add(group);
    const light=new T.MeshBasicMaterial({color:0x83faff});
    function add(shape,color){
      if(!batches.has(color))batches.set(color,[]);
      batches.get(color).push(shape.index?shape.toNonIndexed():shape);
    }
    const ring=(r,y,width,color)=>add(new T.TorusGeometry(r,width,6,56).rotateX(Math.PI*.5).translate(0,y,0),color);
    const deck=(r,base,height,color)=>add(new T.CylinderGeometry(r,r,height,56).translate(0,height/2+base,0),color);
    const white=0xfff2d9,brass=0xd49345,slate=0x162e3e;
    deck(17.7,-.28,1.46,slate);deck(17.32,1.18,.47,0xb9987d);
    ring(17.6,.81,.16,light);ring(17.48,1.15,.15,brass);
    ring(14.7,1.73,.14,white);deck(10.3,1.65,1.21,slate);ring(10.2,2.46,.21,light);
    const top=[23.7,30.7,25.7][lane],count=[7,10,8][lane];
    for(let i=0;i<count;i++){
      const angle=tau*i/count;
      for(let layer=0;layer<2;layer++){
        const len=layer?top*.40:top*.23;
        const petal=new T.SphereGeometry(1,10,12).scale(layer?2.1:2.7,len,.68)
          .rotateX(layer?.35:1.02).translate(0,layer?len+.92:len*.63+2.8,layer?6.64:9.32)
          .rotateY(angle+layer*Math.PI/count);
        add(petal,layer?white:0x87b6c4);
      }
      add(new T.CylinderGeometry(.09,.09,1.3,5).translate(0,2.3,16.31).rotateY(angle),brass);
    }
    ring(16.31,2.95,.085,brass);
    add(new T.CylinderGeometry(.7,1.7,top-3,12).translate(0,(top+3)/2,0),brass);
    for(const [r,y] of [[5.6,top-4.1],[3.5,top-5.1],[6.5,top+.55]])ring(r,y,.24,light);
    add(new T.SphereGeometry(3.68,20,12).scale(1,1.28,1).translate(0,top,0),light);
    for(const [color,shapes] of batches){
      const material=color===light?light:new T.MeshLambertMaterial({color});
      group.add(new T.Mesh(mergeGeometries(shapes),material));
    }
    return light;
  });
}

export function skyline(renderer,land,low,plinth){
  const {scene,city}=land.district||district(land.data);
  const harbour=createWaterfront(scene,city,land.data);
  harbour.setNight(false);harbour.update(14,true);city.setEconomy(low);
  const textures=new Set(),crop=circularTable(scene,textures);
  const trimmed=low?tableMeshes(city.group,center,radius):null;
  const board=new T.Group(),stand=new T.Group(),sky=createSky();
  board.position.copy(center);board.scale.setScalar(radius);board.quaternion.copy(turn);
  scene.add(board,sky);board.add(stand);
  plinth(stand,{height:()=>0});
  const lamps=lotus(board,land);
  const orbit=new T.PerspectiveCamera(),eye=new T.PerspectiveCamera(),dome=sky.material.uniforms;
  dome.night.value=.31;dome.seconds.value=13;
  const fog=scene.fog;
  const dawn=new T.Color(0xc2d2db),horizon=new T.Color(0xdfe8f1);
  // The backdrop is rendered first. Fade both alpha and premultiplied
  // colour over the table background during the glide to water level.
  dome.skyFade={value:1};
  sky.material.fragmentShader='uniform float skyFade;\n'+sky.material.fragmentShader
    .replaceAll('#include <colorspace_fragment>','#include <colorspace_fragment>\n gl_FragColor*=skyFade;');
  // The mirror listens only to the water-level camera. A table render
  // must never replace the cached sky and shoreline seen in the preview.
  const releaseMirror=city.installReflections(renderer,scene,eye);
  let stamp=0;
  return {scene,board,textures,dispose(){
    trimmed?.dispose();releaseMirror();
  },prepare(signal){
    return preparePrograms(renderer,scene,orbit,signal);
  },warmWater(signal){
    // Water-level reflections do not gate a playable overhead table.
    // Compile against the mirror target, then restore it before polling.
    const previous=renderer.getRenderTarget(),target=new T.WebGLRenderTarget(1,1);
    try{
      renderer.setRenderTarget(target);
      return preparePrograms(renderer,scene,eye,signal);
    }finally{
      renderer.setRenderTarget(previous);target.dispose();
    }
  },camera(rig,game,px){
    const {blend}=rig,table=blend<.74;
    const lens=rig.camera,camera=table?orbit:eye;
    camera.position.copy(lens.position).multiplyScalar(radius).applyQuaternion(turn).add(center);
    camera.quaternion.multiplyQuaternions(turn,lens.quaternion);
    camera.fov=lens.fov;camera.aspect=lens.aspect;
    camera.near=Math.max(.55,lens.near*radius);
    camera.far=Math.max(13000,camera.position.length()+3200);
    camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
    // Identical camera and map coordinates, even as the viewport changes
    // from the primary view to the live inset.
    const ease=(a,b)=>T.MathUtils.smoothstep(blend,a,b);
    const expand=ease(.46,.74),mist=ease(.4,.62),landed=ease(.8,.99);
    trimmed?.select(table&&expand===0);
    crop(lens,table,expand);
    sky.position.copy(camera.position);
    stand.visible=blend<.5;sky.visible=blend>.38;dome.skyFade.value=ease(.38,.68);
    // Keep the nearby hotel clear. The edge of the model recedes into
    // haze before the horizon comes into view, in either direction.
    const d=camera.position.distanceTo(center);
    fog.color.copy(horizon).lerp(dawn,landed);
    fog.near=T.MathUtils.lerp(9000,T.MathUtils.lerp(d+300,450,landed),mist);
    fog.far=T.MathUtils.lerp(12000,T.MathUtils.lerp(d+1660,2760,landed),mist);
    // Reproject the actual shoreline into the water. Keep the wave phase
    // fixed across table/inset renders, even when only one view moves.
    city.update(17+(++stamp)*.00001,px*.5*camera.projectionMatrix.elements[5],fog,camera,9);
    lamps.forEach((m,i)=>m.color.setHex(game.lanes[i].hp?0x88ffff:0xff894c));
    return camera;
  }};
}
