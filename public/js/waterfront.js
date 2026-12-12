import * as THREE from 'three';

// East and south in metres, as in the flight map. Each route is a continuous
// loop inside one water polygon. Resampling by arc length gives even speed,
// while the wake can follow the actual path through a turn.
const routes = [
  { name:'Marina Bay', speed:5.3, boats:[0.08,0.43,0.78], points:[
    [-492,-270],[-441,-433],[-294,-455],[-154,-345],[-153,-212],
    [-261,-73],[-305,104],[-406,285],[-487,213],[-548,35]
  ] },
  { name:'Marina Channel', speed:6.4, boats:[0.03,0.54], points:[
    [389,-414],[605,-422],[733,-737],[791,-646],[862,-361],
    [1127,-101],[1219,82],[1112,48],[812,-116],[565,-234],[377,-313]
  ] },
  { name:'Boat Quay', speed:3.3, boats:[0.29], points:[
    [-1058,-408],[-1080,-350],[-1043,-282],[-940,-224],[-865,-233],
    [-923,-275],[-991,-350]
  ] }
];

export function waterfrontRoutes() {
  return routes.map(route=>{
    const curve = new THREE.CatmullRomCurve3(route.points.map(([x,z])=>new THREE.Vector3(x,0,z)),true);
    curve.arcLengthDivisions = 640;
    const length = curve.getLength();
    const count = Math.ceil(length/1.5);
    const samples = curve.getSpacedPoints(count);
    function at(distance,out) {
      const pos = distance/length;
      const i = (pos-Math.floor(pos))*count;
      const a = Math.min(count-1,Math.floor(i));
      return out.lerpVectors(samples[a],samples[a+1],i-a);
    }
    return { name:route.name, speed:route.speed, boats:route.boats, length, at };
  });
}

// The hull, deck, raised cabin, roof and railings share a single draw per
// fleet. Curved bows are lofted between cross-sections along the +Z axis.
function launchGeometry() {
  const pos=[], colors=[], normals=[], indices=[], widths=[], tint=new THREE.Color();
  const unit = new THREE.BoxGeometry();
  const box = (x,y,z,w,h,l,color)=>{
    const p=unit.attributes.position, n=unit.attributes.normal;
    const start=pos.length/3;
    tint.set(color);
    for(let i=0;i<p.count;i++){
      pos.push(x+p.getX(i)*w,y+p.getY(i)*h,z+p.getZ(i)*l);
      normals.push(n.getX(i),n.getY(i),n.getZ(i));
      colors.push(tint.r,tint.g,tint.b);
      // Measure the visible face, ignoring the thickness behind it. The
      // broad red roof should remain clear when its white rim is subpixel.
      widths.push(n.getX(i)?Math.min(h,l):n.getY(i)?Math.min(w,l):Math.min(w,h));
    }
    for(const v of unit.index.array)indices.push(start+v);
  };
  const face=(a,b,c,d,color)=>{
    const start=pos.length/3;
    const n = new THREE.Triangle(...[a,b,c].map(v=>new THREE.Vector3(...v))).getNormal(new THREE.Vector3());
    tint.set(color);
    for(const p of [a,b,c,d]) {
      pos.push(...p);normals.push(n.x,n.y,n.z);colors.push(tint.r,tint.g,tint.b);
      widths.push(4);
    }
    indices.push(start,start+1,start+2,start,start+2,start+3);
  };
  const outline=[[-8.4,2.4],[-6.4,2.9],[4.7,2.9],[7.6,2.0],[9.2,0.07]];
  for (let i=1; i<outline.length; i++) {
    const [z,a]=outline[i-1], [w,b]=outline[i];
    face([-a,1.27,z],[-b,1.27,w],[b,1.27,w],[a,1.27,z],0xc19263);
    for (const s of [-1,1]) {
      let strip=[[s*a*0.80,-0.1,z],[s*a,1.27,z],[s*b,1.27,w],[s*b*0.80,-0.1,w]];
      if(s<0)strip.reverse();
      face(...strip,0x287076);
    }
  }
  face([-1.92,-0.1,-8.4],[-2.4,1.27,-8.4],[2.4,1.27,-8.4],[1.92,-0.1,-8.4],0x235764);
  box(0,1.57,-0.65,4.86,0.61,11.5,0xf3e2bf);
  box(0,2.55,-0.65,4.65,1.42,11.0,0x294250);
  box(0,3.37,-0.65,5.33,0.28,11.9,0xffeed3);
  box(0,3.6,-0.65,4.55,0.20,11.1,0xb6563c);
  box(0,3.87,1.9,1.85,0.38,2.36,0xf8e4ca);
  box(0,4.61,2.46,0.13,1.53,0.13,0xf6f0d8);
  // Roof vents, centreline radar bar and weathered teak aft deck.
  box(0,5.11,2.46,1.47,.18,.25,0xd5e9e2);
  for(let i=0;i<7;i++)box(0,4.08,1+i*.26,1.44,.07,.09,0x45505b);
  for(let i=0;i<6;i++)box(0,1.29,-8.21+i*.31,4.39,.05,.042,0x705640);
  box(0,1.76,-7.42,3.55,.26,.58,0xf6e4c2);
  box(0,2.02,-7.64,3.55,.56,.13,0x3d6364);
  for (const s of [-1,1]) {
    box(s*2.77,1.41,-0.4,0.17,0.26,12.2,0xffe5bd);
    box(s*2.64,2.06,-.4,.082,.098,12.05,0xe6ded2);
    box(s*2.57,.74,-.67,.25,.15,11.46,0xe3bc80);
    box(s*2.4,3.65,4.38,.22,.24,.52,s>0?0xc33e2f:0x319884);
    for(let j=0;j<4;j++){
      box(s*2.64,1.7,-5.97+j*3.77,.08,.73,.08,0xe6ded2);
      box(s*2.86,1.1,-5.53+j*3.4,.28,.86,.38,0x23353e);
    }
    for(let j=0;j<3;j++) {
      box(s*1.05,3.76,-5.17+j*1.73,1.82,.14,1.50,0xd0aa89);
      box(s*1.05,3.85,-5.17+j*1.73,1.64,.05,1.36,0x374f68);
    }
    for (let i=0;i<=6;i++) box(s*2.39,2.54,-6.15+i*1.83,0.17,1.43,0.13,0xf2e3c8);
  }
  const asGeometry=()=>{
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    g.setIndex(indices);
    pos.length=normals.length=colors.length=indices.length=0;
    return g;
  };
  const shell=asGeometry();
  shell.setAttribute('beam',new THREE.Float32BufferAttribute(widths,1));
  for(const s of [-1,1]) {
    for(let i=0;i<6;i++) box(s*2.35,2.55,-5.23+i*1.83,0.10,1.05,1.50,i%3===0?0xc89761:0xffda9c);
  }
  box(0,2.57,4.91,4.13,1.00,0.12,0xffddad);
  box(0,5.45,2.46,0.38,0.38,0.38,0xfff6e3);
  unit.dispose();
  return {shell,windows:asGeometry()};
}

// Soften the contact with the model base without a real-time shadow map.
// Each edge fades outwards, leaving tall landmarks and flight markers clear.
function contactShadows(buildings) {
  const pos=[], colors=[], indices=[];
  for (const {p,h,m} of buildings) {
    if (h<32 || m>2) continue;
    const distance=Math.min(12,3+0.05*h);
    for(let i=0;i<p.length;i+=2) {
      const j=(i+2)%p.length, ax=p[i],az=-p[i+1],bx=p[j],bz=-p[j+1];
      const dx=bx-ax,dz=bz-az,l=Math.hypot(dx,dz);
      if(l<3)continue;
      const u=-dz*distance/l,v=dx*distance/l,b=pos.length/3;
      pos.push(ax,0.20,az,bx,0.20,bz,bx+u,0.20,bz+v,ax+u,0.20,az+v);
      colors.push(1,1,1,1, 1,1,1,1, 1,1,1,0, 1,1,1,0);
      indices.push(b,b+2,b+1,b,b+3,b+2);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,4));
  geo.setIndex(indices);
  const mesh=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({
    color:0x142436,vertexColors:true,transparent:true,opacity:.29,depthWrite:false
  }));
  mesh.name='Foundation shade';
  mesh.renderOrder=-2;
  return mesh;
}

// Sample the actual overhead lamps in the batched quay geometry. Both
// their glow and their broken light paths follow the existing boardwalk.
function lampPositions(city) {
  // Collyer Quay stores the modelled pier and hotel lamps directly. Reuse
  // the same instanced water pass as the rest of the promenade.
  const quay=city.group.getObjectByName('Fullerton · lights');
  const points=quay?.userData.shoreLights?.slice()??[];
  const lamps=city.group.getObjectByName('quayLights');
  if(!lamps)return points;
  const attr=lamps.geometry.attributes.position;
  const bounds=new THREE.Box3(),tmp=new THREE.Vector3();
  const stride=24;
  for(let i=0;i+stride<=attr.count;i+=stride) {
    bounds.makeEmpty();
    for(let j=i;j<i+stride;j++)bounds.expandByPoint(tmp.fromBufferAttribute(attr,j));
    if(bounds.min.y>4 && bounds.max.y<6)points.push(bounds.getCenter(new THREE.Vector3()));
  }
  return points;
}

const airGlow={
  transparent:true,depthWrite:false,blending:THREE.CustomBlending,
  blendSrc:THREE.SrcAlphaFactor,blendDst:THREE.OneFactor,
  blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor
};

function pierLights(points,water) {
  const glow=new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1,1),
    new THREE.ShaderMaterial({
      uniforms:{clock:{value:0},...water}, ...airGlow,
      vertexShader:`varying vec2 st,world;
        void main(){
          vec3 lamp=instanceMatrix[3].xyz;
          vec3 sight=cameraPosition-lamp;
          vec2 towards=sight.xz/max(.01,length(sight.xz));
          float reach=mix(72.,15.,clamp(sight.y/length(sight),0.,1.));
          st=vec2(uv.x*2.-1.,uv.y);
          world=lamp.xz+towards*(st.y*reach)+vec2(-towards.y,towards.x)*st.x*(4.+5.*st.y);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(world.x,lamp.y,world.y,1.);
        }`,
      fragmentShader:`varying vec2 st,world;
        uniform float clock;
        uniform sampler2D uRipples,uShore;
        uniform vec4 uBounds;
        void main(){
          float wet=texture2D(uShore,(world-uBounds.xy)/(uBounds.zw-uBounds.xy)).a;
          vec2 uv=vec2(world.x+.33*world.y,world.y-.33*world.x);
          vec2 ripple=texture2D(uRipples,(uv+vec2(.13,-.56)*clock)/39.).rg*2.-1.;
          float core=st.x+.32*ripple.r;
          float gleam=exp(-core*core*9.)*(.6+.46*ripple.g);
          float skirt=.19*exp(-st.x*st.x*3.);
          float amplitude=(skirt+gleam)*(1.-st.y)*(1.-st.y)*smoothstep(.36,.85,wet);
          gl_FragColor=vec4(1.,.59,.21,.79*amplitude);
        }`
    }),points.length);
  const m=new THREE.Matrix4();
  points.forEach(({x,z},i)=>glow.setMatrixAt(i,m.makeTranslation(x,.53,z)));
  glow.name='Pier reflections';glow.renderOrder=-2;
  // The shader moves these quads towards the viewer by up to 72 metres.
  glow.frustumCulled=false;
  return glow;
}

const navigation=[
  [0,5.53,2.46,1,.87,.62,1.35], [0,2.12,-7.43,1,.73,.35,.82],
  [2.4,3.65,4.38,1,.12,.05,.78], [-2.4,3.65,4.38,.06,1,.43,.78]
];

function pointLights(points,count,water) {
  const lamps=count*navigation.length, size=lamps+points.length;
  const geo=new THREE.BufferGeometry();
  const pos=new THREE.BufferAttribute(new Float32Array(size*3),3);
  const tint=new THREE.BufferAttribute(new Float32Array(size*4),4);
  pos.setUsage(THREE.DynamicDrawUsage);
  for(let i=0;i<lamps;i++){
    const [,,,r,g,b,gain]=navigation[i%navigation.length];
    tint.setXYZW(i,r,g,b,gain);
  }
  points.forEach(({x,y,z},i)=>{
    pos.setXYZ(lamps+i,x,y+.28,z);
    tint.setXYZW(lamps+i,1,.64,.28,.66);
  });
  geo.setAttribute('position',pos);geo.setAttribute('lamp',tint);
  const lights=new THREE.Points(geo,new THREE.ShaderMaterial({
    ...airGlow,uniforms:{uPx:water.uPx},
    vertexShader:`attribute vec4 lamp;uniform float uPx;varying vec4 shade;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        float span=12.*uPx/max(1.,-p.z);
        shade=vec4(lamp.rgb,lamp.a*smoothstep(.7,6.,span));
        gl_PointSize=clamp(span,4.,42.);
      }`,
    fragmentShader:`varying vec4 shade;
      void main(){
        vec2 q=gl_PointCoord*2.-1.;
        float d=dot(q,q);
        float bloom=exp(-62.*d)+.32*exp(-9.*d)+.095*exp(-4.*d);
        gl_FragColor=vec4(shade.rgb,shade.a*bloom);
      }`
  }));
  lights.name='Navigation and promenade lights';
  lights.frustumCulled=false;lights.renderOrder=3;
  return lights;
}

const rungs=18;
function makeWakes(count,water) {
  const geo=new THREE.BufferGeometry(), uv=[], indices=[];
  for(let k=0;k<count;k++) {
    for(let i=0;i<=rungs;i++) {
      const base=uv.length/2;
      uv.push(-1,i/rungs,1,i/rungs);
      if(i!==rungs) indices.push(base,base+1,base+2,base+1,base+3,base+2);
    }
  }
  const position=new THREE.BufferAttribute(new Float32Array(uv.length/2*3),3);
  position.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position',position);
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);
  const material=new THREE.ShaderMaterial({
    uniforms:{clock:{value:0},night:{value:1},uRipples:water.uRipples},transparent:true,depthWrite:false,
    vertexShader:`varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform float clock,night;
      uniform sampler2D uRipples;
      varying vec2 st;
      float ribbon(float d,float width,float pixel) {
        float spread=sqrt(width*width+.35*pixel*pixel);
        return exp(-d*d/(spread*spread))*width/spread;
      }
      void main(){
        float d=abs(st.x),y=st.y;
        vec2 noise=texture2D(uRipples,vec2(st.x*.34,y*2.27-.18*clock)).rb*2.-1.;
        float pixel=max(fwidth(st.x),fwidth(y));
        float bow=.56+.21*y+.044*noise.x;
        float front=ribbon(d-bow,.076+.086*y,pixel);
        float echo=ribbon(d-bow+.185,.05+.04*y,pixel);
        float churn=ribbon(d,.42-.21*y,pixel)*smoothstep(.18,.29,y);
        float scatter=.80+.28*noise.y+.14*noise.x;
        float fade=smoothstep(.0,.12,y)*(1.-smoothstep(.27,1.,y));
        float a=(.65*front+.23*echo+.38*churn)*fade*scatter;
        vec3 col=mix(vec3(.85,.96,1.),vec3(.50,.77,.86),night);
        gl_FragColor=vec4(col,a);
      }`
  });
  const mesh=new THREE.Mesh(geo,material);
  mesh.name='Launch wakes';mesh.frustumCulled=false;mesh.renderOrder=-2;
  return mesh;
}

export function createWaterfront(scene,city,data) {
  const group=new THREE.Group(), launches=[];
  group.name='Bay and river traffic';
  for(const route of waterfrontRoutes()) {
    route.boats.forEach((phase,i)=>launches.push({
      route, phase:phase*route.length, scale: route.speed<4 ? .72 : 1.02+i*.12
    }));
  }
  const {shell,windows}=launchGeometry(),count=launches.length;
  const hulls=new THREE.InstancedMesh(shell,new THREE.MeshStandardMaterial({
    vertexColors:true,metalness:.18,roughness:.48
  }),count);
  const cabins=new THREE.InstancedMesh(windows,new THREE.MeshBasicMaterial({vertexColors:true}),count);
  for(const mesh of [hulls,cabins]){
    mesh.frustumCulled=false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  const water=city.layers.water.userData.harbour, points=lampPositions(city);
  const wakes=makeWakes(count,water), glow=pierLights(points,water), shade=contactShadows(data.buildings);
  // Railings, deck strips and vent blades can flash against the water.
  // Blend each narrow face into the local deck tone as it leaves focus.
  hulls.material.customProgramCacheKey=()=>'river-launch-v1';
  hulls.material.onBeforeCompile=shader=>{
    shader.uniforms.uLaunchNight=wakes.material.uniforms.night;
    shader.uniforms.uLaunchPx=water.uPx;
    shader.vertexShader='attribute float beam; varying float vBeam;\n'+
      shader.vertexShader.replace('#include <begin_vertex>',
        'vBeam=beam*length(instanceMatrix[0].xyz);\n#include <begin_vertex>');
    shader.fragmentShader='varying float vBeam; uniform float uLaunchNight,uLaunchPx;\n'+
      shader.fragmentShader.replace('#include <opaque_fragment>',`
        float samples=vBeam*uLaunchPx*gl_FragCoord.w;
        float weight=1.-smoothstep(.09,1.67,samples);
        vec3 deck=mix(vec3(.172,.149,.121),vec3(.046,.038,.031),uLaunchNight);
        outgoingLight=mix(outgoingLight,deck,.83*weight);
        #include <opaque_fragment>`);
  };
  const lights=pointLights(points,count,water), bulbs=lights.geometry.attributes.position;
  group.add(hulls,cabins,wakes,shade,glow,lights);
  scene.add(group);
  const tmp=new THREE.Object3D(), pos=new THREE.Vector3(), ahead=new THREE.Vector3();
  const trail=wakes.geometry.attributes.position;
  let last=-Infinity;
  function update(t,lightweight=false) {
    wakes.material.uniforms.clock.value=t;
    glow.material.uniforms.clock.value=t;
    const interval=lightweight ? 1/12 : 1/30;
    if(t>=last && t-last<interval-.001)return;
    last=t;
    let k=0, light=0;
    for(let i=0;i<count;i++){
      const {route,phase,scale}=launches[i];
      const d=phase+t*route.speed;
      route.at(d,pos);route.at(d+1,ahead);
      tmp.position.set(pos.x,.35+.055*Math.sin(t*1.7+i),pos.z);
      tmp.rotation.set(.008*Math.sin(t*.9+i),Math.atan2(ahead.x-pos.x,ahead.z-pos.z),.016*Math.cos(t*1.4+i),'YXZ');
      tmp.scale.setScalar(scale);tmp.updateMatrix();
      hulls.setMatrixAt(i,tmp.matrix);cabins.setMatrixAt(i,tmp.matrix);
      for(const [x,y,z] of navigation){
        pos.set(x,y,z).applyMatrix4(tmp.matrix);
        bulbs.setXYZ(light++,pos.x,pos.y,pos.z);
      }
      for(let j=0;j<=rungs;j++){
        const f=j/rungs, m=d+(4-f*52)*scale;
        route.at(m,pos);route.at(m+1,ahead);
        ahead.sub(pos).normalize().multiplyScalar((4.7+8*f)*scale);
        trail.setXYZ(k++,pos.x-ahead.z,.49,pos.z+ahead.x);
        trail.setXYZ(k++,pos.x+ahead.z,.49,pos.z-ahead.x);
      }
    }
    hulls.instanceMatrix.needsUpdate=cabins.instanceMatrix.needsUpdate=trail.needsUpdate=bulbs.needsUpdate=true;
  }
  function setNight(night) {
    cabins.visible=!!night;
    glow.visible=lights.visible=!!night;
    shade.visible=!night; // Night uses the city's baked ambient occlusion.
    wakes.material.uniforms.night.value=+night;
  }
  function dispose(){
    group.removeFromParent();
    for(const mesh of group.children){mesh.dispose?.();mesh.material.dispose();mesh.geometry.dispose();}
  }
  return {update,setNight,dispose};
}
