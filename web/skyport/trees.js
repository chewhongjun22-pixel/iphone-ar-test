// One static mesh for the visible street canopy and the gardens. This layer
// uses the same polygon data in the WebGL scene and the SceneKit bake.
import * as T from 'three';
import { onPadang, onHelixApproach } from './civic.js';
import { trees as surveyed } from './civic-plan.js';
import { canopy } from './canopy.js';
const range=flat=>{
 let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
 for(let i=0;i<flat.length;i+=2){
   minX=Math.min(minX,flat[i]);maxX=Math.max(maxX,flat[i]);
   minZ=Math.min(minZ,-flat[i+1]);maxZ=Math.max(maxZ,-flat[i+1]);
 }
 return {minX,maxX,minZ,maxZ,flat};
};
function inside(x,z,{minX,maxX,minZ,maxZ,flat}){
 if(x<minX||x>maxX||z<minZ||z>maxZ)return false;
 let on=false;
 for(let i=0,j=flat.length-2;i<flat.length;j=i,i+=2){
   const a=flat[i],b=-flat[i+1],c=flat[j],d=-flat[j+1];
   if((b>z)!==(d>z)&&x<(c-a)*(z-b)/(d-b)+a)on=!on;
 }
 return on;
}

// Keep a 2 m raster of carriageway clearance. Sampling both sides of a
// street against the whole network also avoids planting across junctions.
function streetClearance(data) {
  const [x0,y0,x1,y1]=data.meta.bounds;
  const w=Math.ceil((x1-x0)/2), h=Math.ceil((y1-y0)/2);
  const map=new Float32Array(w*h).fill(20);
  for(const {p,w:width} of data.roads) {
    for(let i=2;i<p.length;i+=2) {
      const x=p[i-2],z=-p[i-1],dx=p[i]-x,dz=-p[i+1]-z;
      const d2=dx*dx+dz*dz;
      if(!d2)continue;
      const half=width/2,pad=half+8;
      const xmin=Math.max(0,Math.floor((x+Math.min(0,dx)-pad-x0)/2));
      const xmax=Math.min(w-1,Math.floor((x+Math.max(0,dx)+pad-x0)/2));
      const ymin=Math.max(0,Math.floor((z+Math.min(0,dz)-pad+y1)/2));
      const ymax=Math.min(h-1,Math.floor((z+Math.max(0,dz)+pad+y1)/2));
      for(let j=ymin;j<=ymax;j++)for(let k=xmin;k<=xmax;k++){
        const u=x0+2*k+1-x,v=2*j+1-y1-z;
        const t=Math.max(0,Math.min(1,(u*dx+v*dz)/d2));
        map[k+w*j]=Math.min(map[k+w*j],Math.sqrt((u-t*dx)**2+(v-t*dz)**2)-half);
      }
    }
  }
  return (x,z)=>map[Math.floor((x-x0)/2)+w*Math.floor((z+y1)/2)];
}

function pathClear(x,z,outer) {
  // Centre lines shared with gardens in landscape.js.
  const a=.89*x-.456*z,b=.456*x+.89*z;
  const distance=(u,v,s)=>{
    const d=u+(26*Math.sin(v*.018)+6*Math.sin(v*.042))*(outer?.27:1);
    return Math.abs(d-s*Math.round(d/s));
  };
  const ring=Math.hypot((x-490)*.83,(z-215)*1.16);
  return Math.abs(ring-94)>5 && distance(a,b,outer?198:128)>3.7 && distance(b,a,outer?238:157)>3.2;
}

function chooseSites(data,field,rand) {
  const water=[...data.water,...data.sea].map(range);
  const [x0,y0,x1,y1]=data.meta.bounds;
  const clearance=streetClearance(data);
  const sites=[],occupied=new Map();
  const key=(x,z)=>Math.floor(x/12)*8192+Math.floor(z/12);
  const underwater=(x,z)=>water.some(w=>inside(x,z,w));
  function offer(x,z,kind) {
    if(x<x0+12 || x>x1-12 || z<12-y1 || z>-y0-12)return;
    if(onPadang(x,z)||!pathClear(x,z,kind==='outer')||underwater(x,z))return;
    if(Math.hypot((x-502)*1.17,z-215)<169 || Math.hypot(x+29,z+233)<72 ||
       Math.hypot(x-403,z+598)<41 || Math.hypot(x+562,z+316)<22)return;
    const along=-.4472*(x-135)+.8944*(z-146);
    const across=.8944*(x-135)+.4472*(z-146);
    if(kind!=='court'&&Math.hypot(across,Math.max(0,Math.abs(along)-15))<18)return;
    const palm=kind==='court'||rand()<(kind==='quay'?.39:kind==='street'?.035:.052);
    const h=palm?7.1+rand()*2:5.6+rand()*3.35;
    const radius=palm?3.65:h*(kind==='street'?.42+rand()*.14:.48+rand()*.21);
    if(clearance(x,z)<radius+1.45 || field.maxAround(x,z,8)>0)return;
    for(let j=0;j<8;j++) {
      const a=j*Math.PI/4,r=radius+1.2;
      if(underwater(x+r*Math.cos(a),z+r*Math.sin(a)))return;
    }
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++) {
      const nearby=occupied.get(key(x+i*12,z+j*12));
      if(nearby)for(const tree of nearby){
        if((tree.x-x)**2+(tree.z-z)**2 < (1.2+tree.radius+radius)**2)return;
      }
    }
    const tree={x,z,radius,h,kind,palm};
    sites.push(tree);
    const k=key(x,z);
    if(!occupied.has(k))occupied.set(k,[]);
    occupied.get(k).push(tree);
  }
  function plantList(candidates,kind,cap) {
    // A seeded shuffle distributes the finite triangle budget over all districts.
    for(let i=candidates.length-1;i>=0&&sites.length<cap;i--){
      const j=Math.floor(rand()*(i+1));
      offer(...candidates[j],kind);
      candidates[j]=candidates[i];
    }
  }
  for(const u of [-4.3,4.3])for(const v of [-15,15]){
    offer(135+.8944*u-.4472*v,146+.4472*u+.8944*v,'court');
  }
  const shore=[];
  for(const flat of data.water) {
    if(flat.length<150)continue;
    const basin=range(flat);
    for(let i=0,j=flat.length-2;i<flat.length;j=i,i+=2) {
      const x=flat[j],z=-flat[j+1],dx=flat[i]-x,dz=-flat[i+1]-z;
      const len=Math.hypot(dx,dz),count=Math.round(len/23);
      if(!count)continue;
      const side=inside(x+dx/2-dz/len,z+dz/2+dx/len,basin)?-1:1;
      for(let n=0;n<count;n++){
        const f=(n+.5)/count;
        const d=side*(11+rand()*2.5)/len;
        shore.push([x+dx*f-dz*d,z+dz*f+dx*d]);
      }
    }
  }
  plantList(shore,'quay',510);
  const street=[];
  for(const {p,w,b} of data.roads) {
    if(b)continue;
    for(let i=2;i<p.length;i+=2){
      const x=p[i-2],z=-p[i-1],dx=p[i]-x,dz=-p[i+1]-z;
      const len=Math.hypot(dx,dz);
      for(let along=9;along<len-7;along+=21+rand()*6) {
        const off=(w*.5+7)*(rand()<.5?-1:1);
        street.push([x+(dx*along-dz*off)/len,z+(dz*along+dx*off)/len]);
      }
    }
  }
  // Reserve part of the true 3D tree budget for the mapped positions.
  // These solid crowns also survive the native export without WebGL.
  plantList(surveyed.map(p=>p.slice()),'street',672);
  plantList(street,'street',1190);
  const groves=[];
  for(const polygon of data.parks.map(range)) {
    for(let z=polygon.minZ;z<polygon.maxZ;z+=14)for(let x=polygon.minX;x<polygon.maxX;x+=14) {
      const a=x+rand()*14,b=z+rand()*14;
      if(inside(a,b,polygon))groves.push([a,b]);
    }
  }
  plantList(groves,'garden',1980);
  const meadow=[];
  // Small groves break up long views across the open land behind the bay.
  for(let z=540;z<y1;z+=64)for(let x=-340;x<x1;x+=74) {
    const a=x+rand()*62,b=z+rand()*52;
    if(field.maxAround(a,b,35)>0||clearance(a,b)<14||underwater(a,b))continue;
    meadow.push([a,b]);
    for(let n=0;n<4;n++) {
      const angle=rand()*Math.PI*2,r=11+12*rand();
      meadow.push([a+Math.cos(angle)*r,b+Math.sin(angle)*r]);
    }
  }
  // Choose stands as units so they read as small clusters on the skyline.
  const groups=[];
  for(let i=0;i<meadow.length;i+=5)groups.push(meadow.slice(i,i+5));
  for(let i=groups.length-1;i>=0&&sites.length<2300;i--){
    const index=Math.floor(rand()*(i+1));
    for(const p of groups[index])offer(...p,'outer');
    groups[index]=groups[i];
  }
  return {sites,clearance,underwater};
}

// Native exports use the baked crown colours. In WebGL, small-scale leaf
// clusters, sunlit tips, transmitted light and uplighting share one shader.
function canopyMaterial(terrain,globals) {
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.9,side:T.DoubleSide});
  const dusk={value:0}, simple={value:0};
  mat.customProgramCacheKey=()=> 'skyport-canopy-2';
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,globals,terrain.uniforms,{uDusk:dusk,uSimple:simple});
    shader.vertexShader=/*glsl*/`
      attribute vec2 foliage;
      uniform float uTime;
      varying vec3 vColor,vNormal,vPos;
      varying float vDepth;
      varying vec2 vBotany;
      void main(){
        vec3 p=position;
        p.x+=foliage.y*.054*sin(uTime*1.14+p.x*.33+p.z*.3);
        vec4 mv=modelViewMatrix*vec4(p,1.);
        vDepth=-mv.z;
        vColor=color;
        vBotany=foliage;
        vPos=position;
        vNormal=normal;
        gl_Position=projectionMatrix*mv;
      }`;
    shader.fragmentShader=/*glsl*/`
      uniform float uDusk,uSimple,uFogNear,uFogFar;
      uniform vec4 uBounds;
      uniform vec3 uFogColor;
      uniform sampler2D uAggregate,uDistrict;
      varying vec3 vColor,vNormal,vPos;
      varying float vDepth;
      varying vec2 vBotany;
      void main(){
        vec3 normalDir=normalize(vNormal);
        vec3 sun=normalize(vec3(-1.,.65,-.62));
        vec2 uv=(vPos.xz-uBounds.xy)/(uBounds.zw-uBounds.xy);
        vec2 light=texture2D(uDistrict,uv).rg;
        vec2 q=vPos.xz+vPos.y*vec2(.63,-.82);
        float branches=.754;
        float bark=.93;
        if(uSimple<.5){
          vec4 detail=texture2D(uAggregate,q/23.);
          float large=texture2D(uAggregate,(vPos.zy+vPos.x*vec2(.21,.41))/49.).r;
          branches=dot(detail,vec4(.53,.23,.06,.18))+.51*large;
          bark=.76+.45*detail.r;
        }
        float leaf=step(.5,vBotany.x);
        float palm=step(1.5,vBotany.x);
        float sunward=dot(normalDir,sun);
        float direct=mix(max(0.,sunward),abs(sunward),palm);
        float sky=clamp(normalDir.y*.53+.57,.2,1.);
        float fringe=1.-abs(dot(normalDir,normalize(cameraPosition-vPos)));
        if(leaf>.5 && branches<.316+.371*fringe*fringe)discard;
        float variation=mix(bark,clamp(branches*2.36-.75,.35,1.68),leaf);
        vec3 base=vColor*variation;
        if(vPos.x<-425. && vPos.z<680. && vPos.z>-468.){
          base*=vec3(.52,.48,.49);
        }
        vec3 sunlit=base*vec3(1.22,1.07,.72)*(direct+.16*sky)*(1.-.74*light.r);
        vec3 skyShade=base*vec3(.43,.62,.74)*(.5+.68*sky);
        vec3 colour=mix(sunlit+skyShade,sunlit*vec3(.31,.235,.16)+skyShade*vec3(.146,.253,.479),uDusk);
        colour+=base*vec3(1.92,.91,.28)*uDusk*light.g*(1.4-.56*sky);
        colour+=leaf*fringe*fringe*max(0.,branches-.48)*vec3(.071,.104,.02)*(1.-.57*uDusk);
        gl_FragColor=vec4(mix(colour,uFogColor,smoothstep(uFogNear,uFogFar,vDepth)),1.);
        #include <colorspace_fragment>
      }`;
  };
  return {mat,simple,setNight:night=>{dusk.value=+night;mat.color.set(night?0x87a8bd:0xffffff)}};
}

export function* plantLayers(group,data,field,terrain,globals) {
  let seed=420;
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const position=[],colours=[],indices=[],foliage=[],silhouette=[];
  const {sites:candidates,clearance,underwater}=chooseSites(data,field,rand),sites=[];
  const shade=new T.Color();
  const evergreen=[0x326842,0x648753,0x41774a,0x507545,0x2a6748,0x758e48,0x417442,0x275b3d];
  const fan=[0x438958,0x508c49,0x79a243,0x2a734e];
  const tau=Math.PI*2;

  function vertex(x,y,z,gain,type=0,flex=0) {
    const idx=position.length/3;
    position.push(x,y,z);
    colours.push(shade.r*gain,shade.g*gain,shade.b*gain);
    foliage.push(type,flex);
    return idx;
  }
  function trunk(x,z,h,rot,palm) {
    shade.set(palm?0x997854:0x685241);
    const base=position.length/3;
    for(let i=0;i<3;i++){
      const a=rot+i*tau/3;
      const c=Math.cos(a),s=Math.sin(a);
      vertex(x+c*.31,.02,z+s*.31,.56);
      vertex(x+c*.19,h,z+s*.19,1);
    }
    for(let i=0;i<3;i++){
      const a=base+2*i,b=base+2*((i+1)%3);
      indices.push(a,a+1,b,b,a+1,b+1);
      silhouette.push(a,base+1,b);
    }
  }
  function palmTree({x,z,radius,h},rot) {
    const heart=h*.84;
    trunk(x,z,heart,rot,true);
    shade.set(fan[Math.floor(rand()*fan.length)]);
    for(let i=0;i<9;i++) {
      const a=rot+i*tau/9;
      const c=Math.cos(a),s=Math.sin(a);
      const d=radius*(i%2?.93:.71);
      const rise=i%2?.4:1.28,wide=.46+rand()*.14;
      const gain=.85+.36*rand();
      const origin=vertex(x,heart,z,.58,2,0);
      vertex(x+c*d*.48-s*wide,heart+rise*.56,z+s*d*.48+c*wide,gain*.7,2,.6);
      vertex(x+c*d*.53,heart+rise,z+s*d*.53,gain*1.42,2,.72);
      vertex(x+c*d*.48+s*wide,heart+rise*.39,z+s*d*.48-c*wide,gain*.81,2,.61);
      vertex(x+c*d,heart+rise-.9-rand()*.5,z+s*d,gain*.95,2,1);
      const n=origin;
      indices.push(n,n+2,n+1,n,n+3,n+2,n+1,n+2,n+4,n+4,n+2,n+3);
      if(i%3!==0)silhouette.push(n,n+1,n+4,n,n+4,n+3);
    }
  }
  function crown(x,y,z,w,depth,rot,gain) {
    // Interlocking clusters share the trunk's tint but turn independently.
    const n=vertex(x,y-depth*.93,z,.27*gain,1,.15);
    for(let i=0;i<6;i++) {
      const a=rot+tau*i/6;
      const radius=w*(.74+.26*rand());
      vertex(x+Math.cos(a)*radius,y+depth*(rand()-.54)*.46,z+Math.sin(a)*radius,
        gain*(.64+.37*rand()),1,.69);
    }
    const tip=vertex(x+.12*w,y+depth,z,1.46*gain,1,1);
    for(let i=0;i<6;i++) {
      const a=n+1+i,b=n+1+(i+1)%6;
      indices.push(n,a,b,a,tip,b);
    }
    return {n,tip};
  }
  function rainTree({x,z,radius,h},rot) {
    trunk(x,z,h*.65,rot,false);
    shade.set(evergreen[Math.floor(rand()*evergreen.length)]);
    const d=radius*.43,outline=[];
    for(let i=0;i<3;i++){
      const a=rot+tau*i/3;
      const {n}=crown(x+Math.cos(a)*d,h*(.54+.14*rand()),z+Math.sin(a)*d,
        radius*.59,h*(.226+rand()*.065),a,.74+rand()*.32);
      outline.push(n+1,n+2);
    }
    const {n,tip}=crown(x,h*.743,z,radius*.71,h*.257,rot+.45,1.14);
    for(let i=0;i<outline.length;i++){
      const a=outline[i],b=outline[(i+1)%outline.length];
      silhouette.push(n,a,b,a,tip,b);
    }
  }

  yield;
  for(const site of candidates){
    const {x,z,radius,h,palm}=site;
    // The planted islands inside the trellis walk have their own lower
    // canopy. Keep the seeded silhouettes outside the grove unchanged.
    const reserve=Math.hypot((x-490)*.83,(z-215)*1.16)<91;
    const vertices=position.length/3,faces=indices.length,low=silhouette.length;
    (palm?palmTree:rainTree)(site,rand()*tau);
    if(reserve||onHelixApproach(x,z)){
      position.length=colours.length=vertices*3;
      foliage.length=vertices*2;
      indices.length=faces;
      silhouette.length=low;
      continue;
    }
    sites.push(site);
    terrain.tree(x,z,radius,h);
  }

  yield;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(position,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colours,3));
  geo.setAttribute('foliage',new T.Float32BufferAttribute(foliage,2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // Both detail levels share all vertices and normals. On smaller devices
  // the outer points of each cluster form one six-sided crown, 15 triangles
  // per tree including its trunk. Reuse both index buffers across switches.
  const all=geo.index;
  const reduced=new T.Uint32BufferAttribute(silhouette,1);
  const {mat,setNight,simple}=canopyMaterial(terrain,globals);
  const trees=new T.Mesh(geo,mat);
  trees.name='Gardens and street trees';
  trees.userData.treeCount=sites.length;
  trees.userData.palms=sites.filter(t=>t.palm).length;
  trees.userData.quayside=sites.filter(t=>t.kind==='quay').length;
  trees.userData.street=sites.filter(t=>t.kind==='street').length;
  group.add(trees);
  function setEconomy(on) {
    if(simple.value===+on)return;
    simple.value=+on;
    geo.setIndex(on?reduced:all);
  }
  yield;
  const shadeCrowns=canopy(group,data,field,terrain,globals,clearance,pathClear,data.parks.map(range),inside,underwater);
  return {setNight(night){setNight(night);shadeCrowns(night)},setEconomy};
}
