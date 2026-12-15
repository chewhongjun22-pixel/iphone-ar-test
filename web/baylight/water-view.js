// Water level shares the tabletop vertex buffers, landmarks, sun direction
// and camera rig. Only this view needs a sky and a skyline reflection.
import * as T from '../vendor/three.module.js';
import {createSky} from '../skyport/atmosphere.js';
import {makeWindField} from '../skyport/water.js';
import {radius,festival,basin,orientation} from './marina.js';

function backdrop(scene){
  const sky=createSky(),mat=sky.material;
  sky.scale.setScalar(1/radius);
  // The sky sphere encloses the district. Test the opaque skyline and
  // ground first so covered pixels can skip the cloud shader entirely.
  sky.renderOrder=1;
  mat.depthTest=true;
  sky.rotation.y=festival.headingOffset;
  mat.uniforms.seconds.value=13;
  mat.uniforms.night.value=.31;
  mat.uniforms.veil={value:1};
  mat.fragmentShader='uniform float veil;\n'+mat.fragmentShader.replaceAll(
    '#include <colorspace_fragment>','#include <colorspace_fragment>\n gl_FragColor*=veil;');
  const sun=new T.DirectionalLight(0xfff0d9,2.1);
  sun.position.set(-.25,.66,1.15);
  scene.add(sky,sun,new T.HemisphereLight(0xdbf4ff,0x9cacc0,1.82));
  return rig=>{
    sky.visible=rig.blend>.38;
    sky.position.copy(rig.camera.position);
    mat.uniforms.veil.value=T.MathUtils.smoothstep(rig.blend,.38,.68);
  };
}

function waterMaterial(chart,mirror){
  const cs=Math.cos(orientation).toFixed(7),sn=Math.sin(orientation).toFixed(7);
  return new T.ShaderMaterial({
    side:T.DoubleSide,transparent:true,depthWrite:false,
    uniforms:{chart:{value:chart},reflection:{value:mirror},ripples:{value:makeWindField()},
      projector:{value:new T.Matrix4()},strength:{value:0}},
    vertexShader:`
      varying vec3 point;
      void main(){
        point=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      }`,
    fragmentShader:`
      uniform sampler2D chart,reflection,ripples;
      uniform mat4 projector;
      uniform float strength;
      varying vec3 point;
      void main(){
        vec2 p=point.xz*${radius.toFixed(1)};
        vec3 eye=normalize(cameraPosition-point);
        float dist=length(p-cameraPosition.xz*${radius.toFixed(1)});
        // The wave field is anchored in metres. Use its mip levels to
        // average out short waves at oblique angles instead of scintillating.
        // Express the same two prevailing wave directions in city axes
        // as in flight. Only two frequency bands are needed at game scale.
        mat2 city=mat2(${cs},${sn},-${sn},${cs});
        mat2 wind=mat2(.527,.850,-.850,.527),current=mat2(.929,.37,-.37,.929);
        vec2 world=city*p+vec2(${basin[0]}.0,${basin[1]}.0);
        vec3 swell=texture2D(ripples,wind*world/153.).rgb-.5;
        vec3 chop=texture2D(ripples,current*world/42.+.009*swell.rg).rgb-.5;
        vec2 slope=((swell.rg*vec2(.46,.86))*wind+(chop.rg*vec2(.37,.64))*current)*city;
        float crest=swell.b+.41*chop.b;
        float grazing=1.-clamp(eye.y,0.,1.);
        float rim=pow(grazing,4.);
        vec4 ray=projector*vec4(point,1.);
        vec2 st=.5+.5*ray.xy/max(.00001,ray.w);
        vec2 uv=clamp(st+slope*vec2(.017,.056)*(.67+.44*eye.y),.001,.999);
        vec4 skyline=texture2D(reflection,uv)*.66;
        skyline+=texture2D(reflection,uv+vec2(.0,.003))*.17;
        skyline+=texture2D(reflection,uv-vec2(.0,.003))*.17;
        vec3 sky=mix(vec3(.37,.63,.834),vec3(.84,.905,.94),grazing*grazing);
        vec3 mirror=skyline.rgb+sky*(1.-skyline.a);
        vec3 base=texture2D(chart,vec2(.5)+point.xz*vec2(.5,-.5)).rgb;
        // The baked chart is linear here, the compact shader outputs
        // display RGB. Carry the flight water's muted green into the ride.
        vec3 body=mix(vec3(.254,.343,.332),sqrt(max(base,vec3(0.))),.52);
        vec3 colour=mix(body,mirror*vec3(.84,.87,.787),.18+.51*rim);
        // Scattered daylight softens deep tower reflections at the horizon.
        float silt=.055+.255*rim+.16*smoothstep(40.,640.,dist);
        colour=mix(colour,vec3(.662,.712,.624),silt);
        vec3 normal=normalize(vec3(slope.x*.136,1.,slope.y*.17));
        vec3 halfRay=normalize(eye+normalize(vec3(-.25,.66,1.15)));
        float flash=pow(max(0.,dot(normal,halfRay)),380.);
        colour*=1.+.16*crest+.11*slope.y;
        colour+=vec3(1.,.92,.77)*flash;
        colour=mix(colour,vec3(.68,.805,.858),.65*smoothstep(430.,1420.,dist));
        gl_FragColor=vec4(colour,strength);
      }`
  });
}

export function waterView(renderer,scene,city,{eye,index,mirror},chart){
  const sky=backdrop(scene);
  const target=new T.WebGLRenderTarget(384,384);
  const material=waterMaterial(chart,target.texture);
  const geo=new T.BufferGeometry();
  geo.boundingSphere=city.geometry.boundingSphere;
  geo.setAttribute('position',city.geometry.attributes.position);
  geo.setIndex(new T.BufferAttribute(index.subarray(eye),1));
  const water=new T.Mesh(geo,material);
  water.scale.copy(city.scale);
  water.renderOrder=-1;
  scene.add(water);
  const reflected=new T.PerspectiveCamera(),skyline=new T.Scene();
  const proxy=city.clone();
  skyline.add(proxy);
  // Store the projection with the image it belongs to. Small camera moves
  // can reuse a capture. A cut between C3 feeds updates it immediately.
  const last=new T.Vector3(),rotation=new T.Quaternion();
  let previous=-Infinity,aspect,fov;
  function capture(lens){
    const now=performance.now(),turn=1-Math.abs(rotation.dot(lens.quaternion));
    const shift=last.distanceToSquared(lens.position);
    if(aspect===lens.aspect&&fov===lens.fov&&turn<.002&&shift<.002&&
      (now-previous<66||shift<.000001&&turn<.000002))return;
    previous=now;last.copy(lens.position);rotation.copy(lens.quaternion);
    aspect=lens.aspect;fov=lens.fov;
    reflected.copy(lens);
    reflected.position.y=2*.35/radius-lens.position.y;
    reflected.quaternion.x*=-1;reflected.quaternion.z*=-1;
    reflected.updateMatrixWorld(true);
    reflected.projectionMatrix.elements[0]*=.90;
    reflected.projectionMatrix.elements[5]*=.83;
    material.uniforms.projector.value.multiplyMatrices(reflected.projectionMatrix,reflected.matrixWorldInverse);
    const old=renderer.getRenderTarget(),range=city.geometry.drawRange.count;
    try{
      // The skyline shares buffers and shaders, but omits fine fittings,
      // riders, lanterns, sky and every layer below the water.
      proxy.geometry.setDrawRange(0,mirror);
      renderer.setRenderTarget(target);
      renderer.render(skyline,reflected);
    }finally{
      renderer.setRenderTarget(old);
      city.geometry.setDrawRange(0,range);
    }
  }
  return {update(rig){
    sky(rig);
    water.visible=rig.blend>.46;
    if(!water.visible)return;
    material.uniforms.strength.value=T.MathUtils.smoothstep(rig.blend,.46,.79);
    capture(rig.camera);
  },dispose(){target.dispose()}};
}
