// Flower borders follow the actual trellis feet. A small distance map lets
// overlapping beds grow together, so a path never runs between close trunks.
// The map covers only the grove, 288 m across, not the entire city.
import * as T from 'three';

const size=512, span=288, west=346, north=76, scale=size/span;
const tau=2*Math.PI;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

export function beds(plan,group,uniforms) {
  if(!plan?.mappedTrees?.length)return null;
  const {mappedTrees,trees}=plan;
  const flowers=[0xe57d42,0xfbb74f,0xd14479,0xef7989,0xba6dad,0xd49bed];
  const shrubs=[0x4e8a43,0x2e6546,0x72a34c,0x467844,0x387756];
  const trunks=mappedTrees.map(t=>({...t,base:t.h*.207}));
  for(const t of trees){
    if(mappedTrees.every(u=>Math.hypot(t.x-u.x,t.z-u.z)>=7))trunks.push({...t,base:t.h*.14});
  }
  const shapes=trunks.map(({x,z,base},i)=>({
    x,z,radius:base+3.45,base,phase:i*1.749,lobes:5+i%3,tint:i%flowers.length
  }));
  // Lower islands of gingers, ferns and shade trees by the western walk.
  for(const [x,z,radius] of [[393,188,7],[394,238,5],[418,263,9],[442,250,6],
     [442,183,6],[459,210,6],[442,273,7],[402,161,5],[380,246,5],[397,264,6],
     [421,281,5],[386,197,6],[381,163,6],[421,174,5],[512,239,5],[528,209,6]]) {
    const i=shapes.length;
    shapes.push({x,z,radius,base:0,phase:i*3.17,lobes:4,tint:i%flowers.length});
  }
  const signed=new Float32Array(size*size).fill(16);
  const bytes=new Uint8Array(size*size*4);
  function raster(x,z,r,paint) {
    const a=(x-west)*scale-.5,b=(z-north)*scale-.5;
    const left=Math.max(0,Math.floor(a-r*scale)),right=Math.min(size-1,Math.ceil(a+r*scale));
    const top=Math.max(0,Math.floor(b-r*scale)),bottom=Math.min(size-1,Math.ceil(b+r*scale));
    for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
      paint(i+size*j,(i-a)/scale,(j-b)/scale);
    }
  }
  function radiusAt(shape,angle) {
    return shape.radius+.74*Math.sin(angle*shape.lobes+shape.phase)+.53*Math.cos(angle*3+shape.phase);
  }
  for(const s of shapes) {
    raster(s.x,s.z,s.radius+14,(i,x,z)=>{
      const angle=Math.atan2(z,x);
      const d=Math.sqrt(x*x+z*z)-radiusAt(s,angle);
      if(d>=signed[i])return;
      signed[i]=d;
      bytes[i*4+1]=255*(.5+.49*Math.sin(s.phase+angle*2.));
    });
  }
  const pos=[],tints=[],idx=[],accents=[];
  const shore=uniforms.uShore.value.image,bounds=uniforms.uBounds.value;
  function dry(x,z) {
    const i=Math.floor(shore.width*(x-bounds.x)/(bounds.z-bounds.x));
    const j=Math.floor(shore.height*(z-bounds.y)/(bounds.w-bounds.y));
    const k=4*(i+j*shore.width);
    return shore.data[k+3]<128 && shore.data[k]<211;
  }
  const palette=new T.Color();
  let seed=509;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const sample=(x,z)=>clamp(Math.floor((x-west)*scale),0,size-1)+size*clamp(Math.floor((z-north)*scale),0,size-1);
  function vertex(x,y,z,gain,lit=0) {
    pos.push(x,y,z);
    tints.push(palette.r*gain,palette.g*gain,palette.b*gain,lit);
    return pos.length/3-1;
  }
  function mound(x,y,z,r,h,rgb,bloom=false,faces=idx) {
    const count=bloom?4:6,rot=rand()*tau;
    palette.set(rgb);
    const tip=vertex(x,y+h,z,1.24,bloom?.52:0);
    for(let j=0;j<count;j++) {
      const a=rot+tau*j/count, d=r*(.76+.29*rand());
      const rise=y<.12?.02:.12+.13*rand();
      vertex(x+Math.cos(a)*d,y+h*rise,z+Math.sin(a)*d,.48+.39*rand(),bloom?.23:0);
    }
    for(let j=0;j<count;j++)faces.push(tip,tip+1+(j+1)%count,tip+1+j);
  }
  function pole(x,z,height,r,rgb,lit=0) {
    palette.set(rgb);
    const start=pos.length/3;
    for(let i=0;i<3;i++){
      const a=tau*i/3,dx=r*Math.cos(a),dz=r*Math.sin(a);
      vertex(x+dx,.13,z+dz,.6,lit);
      vertex(x+dx,height,z+dz,1,lit);
      const u=start+2*i,v=start+2*((i+1)%3);
      idx.push(u,v,u+1,u+1,v,v+1);
    }
  }
  function tree(x,z){
    const h=2.6+rand()*1.7;
    pole(x,z,h,.22,0x654332);
    for(let j=0;j<3;j++) {
      const a=j*tau/3+1.2;
      mound(x+Math.cos(a)*.92,h-.66,z+Math.sin(a)*.92,1.96,1.52+rand(),shrubs[j]);
    }
    mound(x,h+.2,z,2.01,1.54,shrubs[2]);
  }
  function lantern(x,z){
    if(!dry(x,z)||signed[sample(x,z)]<.15)return;
    pole(x,z,.86,.116,0x334040);
    mound(x,.71,z,.26,.3,0xffda92,true);
    raster(x,z,7.1,(i,dx,dz)=>{
      const d=Math.max(0,1-(dx*dx+dz*dz)/50);
      bytes[i*4+3]=Math.max(bytes[i*4+3],d*d*238);
    });
  }
  function flowering(x,z,tint){
    if(!dry(x,z))return;
    const r=1.28+rand()*.42;
    mound(x,.07,z,r,.91+.51*rand(),shrubs[Math.floor(rand()*shrubs.length)]);
    mound(x+.28,.56,z-.09,.86,.56+rand()*.41,flowers[tint],true);
    mound(x-.38,.51,z+.32,.66,.49+rand()*.29,flowers[tint],true,accents);
  }
  for(const s of shapes) {
    const n=Math.round(tau*s.radius/1.92);
    for(let i=0;i<n;i++) {
      const a=i*tau/n;
      const c=Math.cos(a),v=Math.sin(a),r=radiusAt(s,a);
      const x=s.x+(r-1.41)*c,z=s.z+(r-1.41)*v;
      if(signed[sample(x,z)]< -2.49)continue;
      if(trunks.some(t=>(x-t.x)**2+(z-t.z)**2<(t.base+.61)**2))continue;
      const tint=2*Math.floor(s.tint/2)+Math.floor(i/6)%2;
      flowering(x,z,tint);
      if(i%8===1)lantern(s.x+(r+.39)*c,s.z+(r+.39)*v);
    }
    if(!s.base) {
      tree(s.x,s.z);
      for(let i=0;i<6;i++) {
        const a=i*tau/6;
        mound(s.x+2.63*Math.sin(a),.09,s.z+2.63*Math.cos(a),2.1,1.6+rand()*.59,shrubs[i%5]);
      }
    }
  }
  for(let i=0;i<195;i++){
    const angle=i*tau/195;
    const radius=101+.7*Math.sin(angle*14.);
    const x=490+Math.cos(angle)*radius/.83,z=215+Math.sin(angle)*radius/1.16;
    // Reserve the access footpaths and the service pavilion at the southeast.
    if(x>485||signed[sample(x,z)]<1.8||z>286)continue;
    if(Math.abs((x-385)*.3+z-215)<4)continue;
    flowering(x,z,Math.floor(i/9)%flowers.length);
    if(i%6===0)lantern(490+Math.cos(angle)*97.6/.83,215+Math.sin(angle)*97.6/1.16);
  }
  for(let i=0;i<signed.length;i++)bytes[i*4]=clamp((signed[i]+8)*255/24,0,255);
  const map=new T.DataTexture(bytes,size,size);
  map.minFilter=T.LinearMipmapLinearFilter;
  map.magFilter=T.LinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  uniforms.uGrove.value=map;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('tint',new T.Float32BufferAttribute(tints,4));
  geo.setIndex(idx.concat(accents));
  const mat=new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,
    vertexShader:/*glsl*/`
      attribute vec4 tint;
      varying vec3 vPos;
      varying vec4 vTint;
      varying float vDepth;
      void main(){
        vPos=position;vTint=tint;
        vec4 mv=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mv;vDepth=-mv.z;
      }`,
    fragmentShader:/*glsl*/`
      varying vec3 vPos;
      varying vec4 vTint;
      varying float vDepth;
      uniform float uFogNear,uFogFar,uDusk;
      uniform vec3 uFogColor;
      uniform sampler2D uAggregate;
      void main(){
        vec3 speck=texture2D(uAggregate,(vPos.xz+vec2(.65,-.41)*vPos.y)/17.).rgb;
        float fleck=dot(speck,vec3(.77,.41,.17));
        vec3 light=mix(vec3(1.),vec3(.24,.34,.36)+vTint.w*vec3(1.04,.55,.74),uDusk);
        vec3 colour=vTint.rgb*light*clamp(.04+1.5*fleck,.36,1.53);
        gl_FragColor=vec4(mix(colour,uFogColor,smoothstep(uFogNear,uFogFar,vDepth)),1.);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.Mesh(geo,mat);
  mesh.name='Grove borders';
  mesh.userData.beds=shapes.length;
  mesh.userData.trunks=trunks.length;
  mesh.userData.baseIndices=idx.length;
  group.add(mesh);
  return mesh;
}
