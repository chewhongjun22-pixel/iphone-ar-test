// The street surface, lamps and moving traffic all share the clipped road
// geometry. Distances are actual arc lengths in metres, including on bends.
import * as T from 'three';
import {detail} from './landscape.js';

export function junctions(roads) {
  const nodes = new Map();
  for (const {p, w, b} of roads) {
    if (b) continue;
    for (let i = 0; i < p.length; i += 2) {
      const key = p[i] + ',' + p[i+1];
      const node = nodes.get(key) || {legs:0, radius:0};
      node.legs += i === 0 || i === p.length-2 ? 1 : 2;
      node.radius = Math.max(node.radius, w * .5 + 1);
      nodes.set(key, node);
    }
  }
  return p => {
    const node = nodes.get(p.x + ',' + p.y);
    return node?.legs >= 3 ? node.radius : 0;
  };
}

export const avenue = {
  vertexShader: /*glsl*/`
    attribute vec3 road;
    attribute vec4 layoutInfo;
    varying vec3 vRoad;
    varying vec4 vLayout;
    varying vec3 vPos;
    varying float vDepth;
    void main(){
      vRoad=road;
      vLayout=layoutInfo;
      vPos=position;
      vec4 mv=modelViewMatrix*vec4(position,1.);
      vDepth=-mv.z;
      gl_Position=projectionMatrix*mv;
    }`,
  fragment: detail + /*glsl*/`
    varying vec3 vRoad;
    varying vec4 vLayout;
    void main(){
      vec2 p=vPos.xz, uv=(p-uBounds.xy)/(uBounds.zw-uBounds.xy);
      vec4 lighting=texture2D(uDistrict,uv);
      vec3 roughnessMap=texture2D(uAggregate,p/39.79).rgb;
      float mineral=texture2D(uAggregate,p/197.6).r;
      float bridge=step(2.,vPos.y);
      float radius=vLayout.x*.5;
      float along=vRoad.x;
      float across=vRoad.y*radius;
      float side=abs(across), edge=radius-side;
      float phase=vRoad.z;
      float len=vLayout.y;
      float aaX=fwidth(along),aaY=fwidth(across);
      float lanes=1.+step(6.,radius)+step(10.,radius);
      float lane=(radius-.55)/lanes;
      float tyre=abs(repeatDistance(side-.5*lane,lane));
      float aggregate=.67+.34*mineral+dot(roughnessMap,vec3(.18,.14,.20));
      float worn=band(tyre-.8,.28,aaY);
      // A pale concrete deck on Esplanade Drive, with a continuous
      // divider down its two carriageways. Other crossings use asphalt.
      float esplanade=bridge*step(abs(p.x+600.5+.192*(p.y+438.)),21.)*step(abs(p.y+438.),148.);
      vec3 deck=mix(vec3(.177,.184,.191),vec3(.523,.485,.408),esplanade);
      vec3 colour=mix(vec3(.027,.036,.054),mix(vec3(.102,.118,.132),deck,bridge),uDay);
      colour*=aggregate*(1.-.185*worn);
      float trim=1.-smoothstep(.20,.45,edge);
      colour=mix(colour,mix(vec3(.058,.069,.074),vec3(.41,.38,.35),uDay)*aggregate,trim);

      // Clear the intersection box and add stop bars and paired pedestrian
      // stripes only where three or more OSM legs meet.
      float entry=along-vLayout.z,exitDist=len-along-vLayout.w;
      float atStart=1.-step(exitDist,entry);
      float gap=min(entry,exitDist);
      float junction=step(.5,mix(vLayout.w,vLayout.z,atStart))*step(36.,len);
      float approach=mix(1.,smoothstep(3.,5.6,gap),junction);
      float white=band(side,.083,aaY);
      float dash=band(repeatDistance(along,9.),1.66,aaX);
      white*=mix(dash,1.,step(6.,radius));
      white+=step(1.5,lanes)*band(side-lane,.082,aaY)*dash;
      white+=step(2.5,lanes)*band(side-lane*2.,.082,aaY)*dash;
      white*=approach;
      float stopLine=band(gap-5.6,.19,aaX)*step(0.,across*(1.-2.*atStart));
      float crossing=band(gap-2.,1.42,aaX)*band(repeatDistance(across,1.28),.32,aaY);
      white+=junction*(stopLine+crossing)*smoothstep(.55,.96,edge);
      // A directional approach arrow before each stop, in the left lane.
      float advance=mix(entry,exitDist,step(0.,across))-14.;
      float arrowLane=side-.5*lane;
      float shaft=band(arrowLane,.134,aaY)*band(advance-.73,1.57,aaX);
      float tip=band(advance+1.19,.82,aaX)*band(abs(arrowLane)-.54*(advance+2.),.149,aaY+.54*aaX);
      float facing=step(.5,mix(vLayout.z,vLayout.w,step(0.,across)));
      white+=facing*step(47.,len)*max(shaft,tip);
      float paint=clamp(aggregate-.10,.5,1.)*smoothstep(2.8,4.,radius);
      float amber=band(edge-.57,.089,aaY)*approach;
      colour=mix(colour,mix(vec3(.22,.104,.021),vec3(.95,.6,.136),uDay),amber*paint);
      colour=mix(colour,mix(vec3(.165,.176,.19),vec3(.87,.86,.74),uDay),min(1.,white)*paint);
      float eclipse=mix(lighting.r,max(lighting.r*.55,occlusion(vPos)),uDay);
      colour*=mix(vec3(1.),vec3(.36,.52,.77),eclipse)*(1.-.55*lighting.b*(1.-bridge));
      float reflectance=pow(max(0.,dot(normalize(cameraPosition-vPos),normalize(vec3(1.,.2,.62)))),12.);
      colour+=reflectance*(.6+worn)*vec3(.094,.052,.019)*(1.-lighting.r);
      float lit=lighting.g*(.64+.36*aggregate);
      colour+=(1.-uDay)*vec3(.329,.153,.047)*lit*(.79+.46*white);
      colour+=(1.-uDay)*vec3(.066,.026,.009)*(.63+bridge*.37);

      // Light cones and contact shade stay underneath their own vehicle.
      // Positive station direction uses the left lane (positive across).
      float dir=mix(-1.,1.,step(0.,across));
      float cycles=max(1.,floor(len/112.+.5));
      float spacing=max(1.,len/cycles);
      float start=dir>0.?phase:fract(phase*4.7+.13);
      float speed=(8.6+phase*4.6+dir*.7)*(1.+bridge*.2);
      float s=repeatDistance(along-start*spacing-dir*uTime*speed,spacing)*dir;
      float lanePos=side-.5*lane;
      float enabled=step(4.,radius)*step(74.,len)*smoothstep(2.,9.,min(along,len-along));
      float ao=band(s,2.62,aaX+.36)*band(lanePos,1.03,aaY+.32);
      colour*=1.-.73*ao*enabled;
      float beam=smoothstep(.4,2.3,s)*(1.-smoothstep(2.4,15.,s));
      beam*=band(lanePos,1.05+.108*max(s,0.),aaY+.75);
      float rear=band(s+2.4,1.85,aaX+1.35)*band(lanePos,1.01,aaY+.57);
      colour+=(vec3(.47,.58,.73)*beam+vec3(.68,.043,.009)*rear)*enabled*(1.-uDay);
      float wet=texture2D(uShore,uv).a*(1.-bridge);
      float alpha=mix(holoAlpha(.78+lighting.g*.18,p),1.,uDay);
      if(wet>.56)discard;
      gl_FragColor=vec4(withFog(colour),alpha);
      #include <colorspace_fragment>
    }`
};

// Small faceted body with a tapered sill, a painted roof, dark glazing,
// light clusters and tyres. The entire fleet is submitted as one draw.
function sedan() {
  const verts=[],parts=[],index=[];
  function section(y,width,back,front) {
    return [[back,y,-width],[back,y,width],[front,y,width],[front,y,-width]];
  }
  function panel(a,b,c,d,part) {
    const i=verts.length/3;
    verts.push(...a,...b,...c,...d);
    parts.push(part,part,part,part);
    index.push(i,i+1,i+2,i,i+2,i+3);
  }
  function sweep(a,b,part) {
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      panel(a[i],a[j],b[j],b[i],part);
    }
  }
  const skirt=section(.18,.84,-2.11,2.12);
  const belt=section(.82,.918,-2.18,2.17);
  const cabin=section(.84,.836,-1.79,1.31);
  const roof=section(1.43,.719,-1.11,.61);
  sweep(skirt,belt,0); sweep(belt,cabin,0); sweep(cabin,roof,1);
  panel(...roof,0);
  for(const dir of [-1,1])for(const side of [-1,1]){
    const x=dir*2.19, a=.42*side,b=.86*side;
    panel([x,.51,a],[x,.51,b],[x,.74,b],[x,.74,a],dir>0?2:3);
    const z=.926*side,u=dir*1.45;
    panel([u-.32,.06,z],[u+.32,.06,z],[u+.29,.57,z],[u-.29,.57,z],4);
  }
  return geometry(verts,parts,index);
}

function geometry(verts,parts,index) {
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  geo.setAttribute('part',new T.Float32BufferAttribute(parts,1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

function lamppost() {
  const verts=[],parts=[],idx=[];
  // Three-sided steel standards, arched head and down-facing lantern.
  function ring(y,z,r) {
    const i=verts.length/3;
    verts.push(-r,y,z-r,r,y,z-r,0,y,z+r);
    parts.push(5,5,5);
    if(i)for(let j=0;j<3;j++){
      const a=i+j,b=i+(j+1)%3;
      idx.push(a-3,b-3,b,b,a,a-3);
    }
  }
  ring(0,0,.13); ring(5.93,0,.07); ring(6.25,1.33,.077);
  const i=verts.length/3;
  verts.push(-.26,6.12,.94,.26,6.12,.94,.26,6.12,1.95,-.26,6.12,1.95,0,6.4,1.34);
  parts.push(6,6,6,6,6);
  idx.push(i,i+1,i+2,i+2,i+3,i);
  for(let j=0;j<4;j++)idx.push(i+j,i+4,i+(j+1)%4);
  return geometry(verts,parts,idx);
}

function surface(uniforms) {
  return new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,
    vertexShader:/*glsl*/`
      attribute float part;
      uniform float uDusk;
      uniform vec4 uBounds;
      uniform sampler2D uDistrict;
      varying vec3 vTint;
      varying float vDepth;
      void main(){
        vec4 local=instanceMatrix*vec4(position,1.);
        vec2 uv=(local.xz-uBounds.xy)/(uBounds.zw-uBounds.xy);
        vec2 light=texture2D(uDistrict,uv).rg;
        vec3 n=normalize(mat3(instanceMatrix)*normal);
        float direct=abs(dot(n,normalize(vec3(-1.,.65,-.62))));
        vec3 base=vec3(.146,.167,.191);
        #ifdef USE_INSTANCING_COLOR
          base=instanceColor;
        #endif
        if(part==1.)base=mix(vec3(.022,.05,.087),vec3(.28,.44,.56),direct*.52);
        if(part==4.)base=vec3(.012,.016,.019);
        vTint=base*(.51+.69*direct)*(1.-.62*light.r);
        vTint*=mix(vec3(1.),vec3(.15,.246,.395)+light.g*vec3(1.27,.68,.34),uDusk);
        if(part==2.)vTint=vec3(.76,.86,.97)*(1.+3.*uDusk);
        if(part==3.)vTint=vec3(.82,.029,.01)*(1.+3.*uDusk);
        if(part==6.)vTint=mix(vec3(.63,.67,.7),vec3(4.,2.28,.81),uDusk);
        vec4 view=modelViewMatrix*local;
        vDepth=-view.z;
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:/*glsl*/`
      varying vec3 vTint;
      varying float vDepth;
      uniform vec3 uFogColor;
      uniform float uFogNear,uFogFar;
      void main(){
        gl_FragColor=vec4(mix(vTint,uFogColor,smoothstep(uFogNear,uFogFar,vDepth)),1.);
        #include <colorspace_fragment>
      }`
  });
}

// Sample the ribbon in its own local coordinate system. Reuse a small cache
// of the last segment so the cost is proportional to visible vehicle count.
function place(pose,run,s,across,dir,size,positions,road) {
  let i=pose.station;
  if(s<road.getX(i))i=run.base;
  while(i+4<run.end&&s>road.getX(i+2))i+=2;
  pose.station=i;
  const t=(s-road.getX(i))/Math.max(.01,road.getX(i+2)-road.getX(i));
  const f=.5+.5*across, g=1-f;
  const x=positions.getX(i)*f+positions.getX(i+1)*g;
  const z=positions.getZ(i)*f+positions.getZ(i+1)*g;
  const dx=positions.getX(i+2)*f+positions.getX(i+3)*g-x;
  const dz=positions.getZ(i+2)*f+positions.getZ(i+3)*g-z;
  const a=dir*size/(Math.hypot(dx,dz)||1);
  const y=positions.getY(i),dy=positions.getY(i+2)-y;
  pose.matrix.set(dx*a,0,-dz*a,x+dx*t, dy*a,size,0,y+dy*t+.04, dz*a,0,dx*a,z+dz*t, 0,0,0,1);
}

export function traffic(group,geo,terrain,field,uniforms) {
  const {position,road}=geo.attributes, runs=geo.userData.runs;
  const cars=[],lamps=[];
  const pose={station:0,matrix:new T.Matrix4()};
  const {data,width,height}=uniforms.uShore.value.image;
  const bounds=uniforms.uBounds.value;
  function allowed(matrix,bridge) {
    const x=matrix.elements[12],z=matrix.elements[14];
    const top=field.at(x,z);
    // A vehicle may sit on its own graded deck. Taller obstacles still
    // suppress traffic, as on the approaches and at buildings.
    if(bridge)return top<=matrix.elements[13]+2.5;
    if(top>0)return false;
    const u=Math.floor(width*(x-bounds.x)/(bounds.z-bounds.x));
    const v=Math.floor(height*(z-bounds.y)/(bounds.w-bounds.y));
    return data[(u+v*width)*4+3]<144;
  }
  for(const run of runs) {
    const {length,width,phase,bridge,base}=run;
    if(length<26||width<8)continue;
    if(length>=74) {
      const count=Math.max(1,Math.round(length/112));
      const spacing=length/count;
      const lanes=width<12?1:width<20?2:3;
      for(const dir of [-1,1]) {
        const speed=dir*(8.6+phase*4.6+dir*.7)*(bridge?1.2:1);
        const across=dir*(width-1.1)/(width*2*lanes);
        const offset=dir>0?phase:(phase*4.7+.13)%1;
        for(let i=0;i<count;i++) {
          cars.push({run,speed,across,dir,start:(offset+i)*spacing,station:base,matrix:new T.Matrix4()});
        }
      }
    }
    if(width<11&&!bridge)continue;
    pose.station=base;
    const spacing=bridge?31:39;
    for(let i=0,s=16+phase*6;s<length-10;s+=spacing,i++) {
      const dir=i%2?1:-1;
      place(pose,run,s,dir*(1-.37/width),dir,1,position,road);
      if(!allowed(pose.matrix,bridge)) continue;
      lamps.push(pose.matrix.clone());
      const e=pose.matrix.elements;
      // Spread the light along the carriageway. The transverse component
      // cuts off before the opposing verge on a divided avenue.
      terrain.lamp(e[12]+e[8]*2,e[14]+e[10]*2,bridge?27:26,bridge?151:143,e[8]*1.65,e[10]*1.65);
    }
  }

  const dusk={value:0};
  const paint=[0xf1f0e6,0x263241,0xb23b31,0xbebfc4,0x8ea7ba,0xffffff,0xd5a82b,0x41424a,0x3977b7,0x146a6e];
  const material=surface({...uniforms,...terrain.uniforms,uDusk:dusk});
  const fleet=new T.InstancedMesh(sedan(),material,cars.length);
  fleet.instanceMatrix.setUsage(T.DynamicDrawUsage);
  fleet.name='City traffic';
  fleet.frustumCulled=false;
  const body=new T.Color();
  cars.forEach((c,i)=>fleet.setColorAt(i,body.set(paint[(i*7+Math.floor(c.run.phase*14))%paint.length])));
  const poles=new T.InstancedMesh(lamppost(),material,lamps.length);
  poles.name='Avenue lights';
  lamps.forEach((matrix,i)=>poles.setMatrixAt(i,matrix));
  group.add(fleet,poles);

  let lastFrame=-Infinity;
  function update(t) {
    if(Math.abs(t-lastFrame)<1/60-.0001)return;
    lastFrame=t;
    for(let i=0;i<cars.length;i++) {
      const car=cars[i], {run,start,speed,dir,across}=car;
      const raw=start+speed*t;
      const s=raw-run.length*Math.floor(raw/run.length);
      const size=Math.max(.001,Math.min(s/5,(run.length-s)/5,1));
      place(car,run,s,across,dir,size,position,road);
      if(!allowed(car.matrix,run.bridge))car.matrix.elements[13]=-8;
      fleet.setMatrixAt(i,car.matrix);
    }
    fleet.instanceMatrix.needsUpdate=true;
  }
  update(0);
  return {update, setNight:h=>{dusk.value=+h}};
}
