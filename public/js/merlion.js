// Merlion Park. The sculpted forms share one local frame, facing +X over the
// bay. Keep all stonework in one indexed batch for the web and iOS mesh bake.
import * as THREE from 'three';
import { Faces } from './signature.js';

const {PI,sin,cos,pow,abs} = Math;
const TAU=2*PI, S=1.6;
const p=(x,y,z)=>new THREE.Vector3(x*S,y*S,z*S);
const marble=0xfffbf2, limestone=0xe6e8e7, pearl=0xd7dfe0, recess=0x9baeb5;
const mix=(a,b,t)=>a+(b-a)*t;

function pedestal(stone) {
  for(const [color,y,r,h,r2] of [
    [0x938579,.1,6.35,.8,6.35],[0xc2b4a4,.9,6.35,.02,5.73],
    [0xd9d4c9,.92,5.73,.45,5.73],[0xebe1d1,1.37,5.73,.02,5.18],
    [0x376488,1.39,5.18,1.28,4.94],[0x579eb3,2.67,4.94,.15,4.46],
    [marble,2.82,4.46,.22,4.42],[0x7fb6c9,3.04,4.42,.04,.01],
  ])stone.ring(color,p(0,y,0),r*S,h*S,32,r2*S);
  const band=(i,r,y)=>p(r*cos(i*TAU/16),y,r*sin(i*TAU/16));
  for(let i=0;i<16;i++) {
    const wave=(u,k)=>band(i+u,5.23-.16*k-.085*sin(PI*u),1.45+.74*k+.42*sin(PI*u));
    stone.strip(i%2?0x619ab0:0x578bac,4,wave);
    stone.strip(marble,4,(u,k)=>wave(u,1+.18*k));
    const top=band(i+.71,3.91,3.57+.37*sin(i));
    const a=band(i,4.46,2.9),b=band(i+1,4.46,2.9),d=band(i+.18,2.45,3.05);
    stone.tri(marble,a,top,b);
    stone.tri(0x5d9daa,d,top,a);
    stone.tri(0x9fd6d9,b,top,d);
  }
}

function tail(stone) {
  // The belly narrows below the breast, with the tail sweeping backward
  // into the water. Overlapping scales have a raised, scalloped lower rim.
  const rows=7,n=12;
  const surface=(u,y,h=0)=>{
    const a=u*TAU/n,t=y/rows,belly=.5+.5*cos(PI*(1.72*t+.21));
    const rx=1.25+.56*belly+.73*t+h;
    const rz=1.41+.68*belly+.85*t+h;
    const center=-2.16+2.92*t-1.02*sin(PI*t);
    return p(center+rx*cos(a),2.99+y*.955,rz*sin(a));
  };
  for(let j=0;j<rows;j++)for(let i=0;i<n;i++) {
    stone.quad(0xadbcc2,surface(i,j),surface(i+1,j),surface(i+1,j+1),surface(i,j+1));
    const u=i+(j%2)*.5;
    const scale=(k,d,h)=>surface(u+k,j+.39-.4*pow(Math.max(0,sin(k*PI)),.65)+d,h);
    const center=surface(u+.5,j+1.43,.18);
    for(let s=0;s<4;s++) {
      const a=s*.25,b=a+.25;
      const left=scale(a,0,.18+.14*sin(a*PI)),right=scale(b,0,.18+.14*sin(b*PI));
      stone.tri(s===1||s===2?marble:limestone,left,center,right);
      stone.quad(0x96aab3,left,right,scale(b,.026,.01),scale(a,.026,.01));
    }
    stone.tri(limestone,scale(0,0,.18),surface(u,j+1.12,.12),center);
    stone.tri(limestone,scale(1,0,.18),surface(u+1,j+1.12,.12),center);
  }
  for(const sign of [-1,1]) {
    const fin=(u,k)=>p(-2.5-u*2.46,3.1+u*(k?2.41:.86)+.53*sin(PI*u),
      sign*(.38+u*(k?1.54:.36)));
    stone.strip(marble,6,fin);
    stone.strip(0x8cb2c2,6,(u,k)=>fin(u,.27+k*.1));
    stone.strip(0x9eafb7,6,(u,k)=>fin(u,k?.08:0));
  }
}

// Contour rows are sampled at the snout, cheek, temple and back of the skull.
// The hollow under the brow and the cutback at the jaw hinge are built into
// the profile. Every row continues across the centre to the opposite side.
function head(stone) {
  const rows=[
    [8.37,1.75,1.27,.62,-.65,2.11,-2.49],
    [9.32,2.61,2.31,1.63,-.27,2.46,-2.71],
    [10.22,3.07,2.64,1.93,-.12,2.68,-2.95],
    [11.12,3.24,2.94,2.31,.08,2.86,-2.91],
    [11.9,3.52,3.19,2.61,.27,2.93,-2.66],
    [12.29,3.77,3.21,2.53,.23,2.89,-2.47],
    [12.7,3.66,3.02,2.44,.32,2.81,-2.26],
    [13.21,3.6,3.21,2.69,.46,2.77,-2.1],
    [13.73,3.51,3.16,2.42,.52,2.53,-1.99],
    [14.24,3.13,2.65,1.93,.63,1.92,-1.64],
    [14.64,2.2,1.86,1.41,.53,1.14,-.84],
  ];
  for(const sign of [-1,1]) {
    const half=([y,front,cheek,temple,center,w,back])=>[
      [front,0],[front-.1,.17*w],[cheek,.42*w],[temple,.72*w],
      [center+.86,.96*w],[center,w],[back+.64,.73*w],[back,0]
    ].map(([x,z])=>p(x,y,z*sign));
    let lower=half(rows[0]);
    for(let i=1;i<rows.length;i++){
      const upper=half(rows[i]);
      for(let k=1;k<upper.length;k++) {
        stone.quad(k>4?pearl:i<3?limestone:marble,lower[k-1],lower[k],upper[k],upper[k-1]);
      }
      lower=upper;
    }
    for(let k=1;k<lower.length;k++)stone.tri(limestone,lower[k-1],lower[k],p(.74,14.95,0));
  }
}

// Closed sculpted cross sections around the long axis of each jaw. The upper
// lip is broad and almost level. The lower jaw scoops upward at the front.
function muzzle(stone) {
  const section=(row,i)=>{
    const [x,base,top,width]=row;
    const a=i*TAU/12;
    const rounded=v=>Math.sign(v)*pow(abs(v),.62);
    return p(x,mix(base,top,(rounded(cos(a))+1)*.5),rounded(sin(a))*width);
  };
  function form(rows,color=marble) {
    for(let i=0;i<12;i++) {
      for(let j=1;j<rows.length;j++) {
        const a=rows[j-1],b=rows[j];
        stone.quad(color===marble && i>=4 && i<8?limestone:color,section(a,i),section(a,i+1),
          section(b,i+1),section(b,i));
      }
      const tip=rows[rows.length-1];
      stone.tri(color,section(tip,i),section(tip,i+1),p(tip[0]+.065,.5*(tip[1]+tip[2]),0));
    }
  }
  // Shadow inside the roar, upper palate and two projecting lips.
  form([[2.42,9.72,12.02,1.36],[3.24,9.85,11.93,1.37],
    [3.68,10.22,11.53,.95]],0x3f5360);
  form([[2.26,9.03,10.77,1.51],[3.31,9.29,10.39,1.58],
    [4.24,9.55,10.32,1.36],[4.82,9.88,10.42,1.21],[4.97,10.16,10.39,.92]]);
  form([[2.72,11.12,12.64,1.67],[3.45,11.23,12.48,1.72],
    [4.37,11.46,12.26,1.53],[5.19,11.43,12.07,1.31],[5.43,11.58,11.96,.97]]);
  form([[3.25,11.85,13.61,.59],[4.14,11.95,12.74,.66],
    [5.12,11.91,12.43,1.01],[5.54,12.02,12.41,.78]],limestone);
  for(const sign of [-1,1]){
    const pt=(x,y,z)=>p(x,y,z*sign);
    // A carved nose with a fine crease wrapping each inset nostril.
    stone.quad(0x617582,pt(5.61,12.26,.26),pt(5.58,12.31,.71),
      pt(5.57,12.13,.64),pt(5.61,12.09,.36));
    stone.tri(recess,pt(5.56,12.03,.13),pt(5.61,12.17,.64),pt(5.24,11.91,.91));
    stone.tri(pearl,pt(5.56,12.05,.02),pt(5.56,12.02,.76),pt(5.43,11.68,.04));
    // Angular cheek fold and upper/lower canine points.
    stone.quad(pearl,pt(2.26,11.52,2.45),pt(2.85,11.66,1.87),
      pt(4.34,11.56,1.53),pt(3.08,11.32,1.74));
    stone.rod(marble,pt(4.68,11.6,1.03),pt(4.55,10.94,1.01),.32,.04,5);
    stone.rod(limestone,pt(4.04,10.12,1.08),pt(4.21,10.54,1.02),.24,.035,5);
    // A deep slant under a stepped brow. The eye is a stone almond in the
    // recess. Raised lid edges extend sideways into the temple carving.
    const inner=pt(3.87,12.67,.65),outer=pt(3.13,12.98,1.83);
    const lid=pt(3.67,12.99,1.19),lower=pt(3.54,12.57,1.24);
    const peak=pt(3.93,13.13,.91),crest=pt(3.44,13.51,1.65);
    const wing=pt(2.48,13.49,2.47);
    stone.tri(marble,inner,lid,peak);
    stone.quad(marble,peak,lid,outer,crest);
    stone.tri(limestone,outer,crest,wing);
    stone.quad(limestone,peak,crest,pt(2.92,13.98,1.25),pt(3.5,13.77,.39));
    stone.tri(pearl,crest,wing,pt(2.93,13.96,1.23));
    stone.tri(recess,inner,outer,lower);
    stone.tri(pearl,inner,lower,pt(3.7,12.19,1.12));
    stone.quad(limestone,lower,outer,pt(2.43,12.68,2.35),pt(3.07,12.12,1.96));
    stone.tri(0x566b76,inner,lid,outer);
    stone.quad(0x425561,pt(3.79,12.76,1.03),pt(3.71,12.91,1.19),
      pt(3.53,12.81,1.44),pt(3.68,12.66,1.18));
  }
}

// Each wave has a high ridge, two broad facets and a short undercut that
// beds the edge into the head. Curving the tip around the back keeps the
// characteristic comb silhouette in profile and from above the promenade.
function mane(stone) {
  const waves=[
    [[2.62,13.48,2.16],[1.44,14.76,2.83],[-1.85,15.32,2.35],[-3.12,13.34,1.14],.61,.43],
    [[2.52,13.22,2.22],[.78,13.61,3.09],[-2.51,14.16,2.6],[-3.81,11.91,1.05],.66,.49],
    [[2.42,12.65,2.32],[.54,12.27,3.43],[-2.76,13.15,3.06],[-4.19,10.5,1.18],.79,.59],
    [[2.45,11.96,2.37],[.79,10.94,3.68],[-3.04,11.66,3.27],[-4.25,8.74,1.02],.81,.63],
    [[2.42,11.23,2.21],[1.21,10.3,3.51],[-2.57,9.99,3.21],[-3.84,7.52,1.12],.8,.65],
    [[2.23,10.63,2.03],[1.46,9.68,3.13],[-1.62,8.85,2.79],[-2.83,6.89,1.28],.68,.47],
    [[2.32,10.15,1.86],[2.07,9.33,2.61],[-.25,8.41,2.8],[-1.42,6.95,1.99],.52,.4],
  ];
  for(const sign of [-1,1]) {
    for(let j=0;j<waves.length;j++) {
      const [a,b,c,d,width,depth]=waves[j];
      const curve=new THREE.CubicBezierCurve3(...[a,b,c,d].map(([x,y,z])=>p(x,y,z*sign)));
      for(const side of [-1,1]){
        const facet=(t,k)=>{
          const q=curve.getPoint(t),axis=curve.getTangent(t);
          const taper=.16+.84*pow(Math.max(0,sin(PI*t)),.69);
          const w=side*width*S*taper;
          const off=k===0?0:k===1?w*.48:w;
          q.x+=axis.y*off;
          q.y-=axis.x*off;
          q.z+=sign*S*taper*(k===0?depth:k===1?depth*.78:k===2?0:-1.5);
          return q;
        };
        stone.strip(side===1?marble:limestone,6,facet);
        stone.strip(side===1?marble:pearl,6,(t,k)=>facet(t,k+1));
        stone.strip(side===1?limestone:recess,6,(t,k)=>facet(t,k+2));
      }
    }
    // Back-swept crest, with the inner locks rising above the outer ones.
    for(let i=0;i<3;i++) {
      const z=sign*(.37+i*.69);
      const path=new THREE.CubicBezierCurve3(p(3.12-.14*i,14.14-.16*i,z*.84),
        p(1.36,16.88-.21*i,z),p(-2.72,16.14-.32*i,z*1.33),p(-3.57,12.19-.27*i,z*.81));
      for(const side of [-1,1]){
        const ridge=(t,k)=>{
          const q=path.getPoint(t),a=path.getTangent(t);
          const s=(.32+.68*sin(PI*t))*S;
          const h=k===0?.35*s:k===1?0:-1.53*s;
          q.x+=a.y*h;
          q.y-=a.x*h;
          if(k>0)q.z+=side*.59*s;
          return q;
        };
        stone.strip(side===1?marble:limestone,6,ridge);
        stone.strip(pearl,6,(t,k)=>ridge(t,1+k));
      }
    }
    // Folded, recessed ears align with the uppermost carved lock.
    const ear=(x,y,z)=>p(x,y,z*sign);
    const a=ear(2.44,13.34,2.24),b=ear(1.81,14.49,2.77),
      c=ear(.79,14.36,3.05),d=ear(1.07,13.38,2.95),e=ear(1.77,13.86,2.75);
    stone.tri(marble,a,b,e);
    stone.tri(pearl,b,c,e);
    stone.tri(recess,c,d,e);
    stone.tri(limestone,d,a,e);
    stone.quad(limestone,b,c,ear(.84,14.01,2.01),ear(1.8,14.2,1.92));
  }
  // A continuous backing closes the gaps between the swept ends.
  for(let i=0;i<waves.length-1;i++) {
    const a=waves[i][3], b=waves[i+1][3];
    for(const s of [-1,1]){
      const ridge=(v,t)=>p(v[0]+.68*t,v[1]+.46*t,s*v[2]*(1-t));
      stone.quad(pearl,ridge(a,0),ridge(b,0),ridge(b,1),ridge(a,1));
      // The rear keystone curls under the ends of both rows of locks.
      const q=(v,t,h)=>p(v[0]+.08-.34*sin(t*PI)-.14*h,v[1]+.35*t+.36*h,s*v[2]*(1-t));
      stone.strip(i%2?marble:limestone,4,(t,k)=>k?q(b,t,1):q(a,t,0));
      stone.strip(recess,4,(t,k)=>q(b,t,k));
    }
  }
}

function fountain(group,updaters) {
  const origin=3.49*S, range=18.2, height=10.9*S, rise=4.47, level=.49;
  const drop=height+rise-level;
  const arc=t=>new THREE.Vector3(origin+t*range,height+t*(rise-drop*t),0);
  const clock={value:0};
  const curve=new THREE.CatmullRomCurve3(Array.from({length:17},(_,i)=>arc(i/16)));
  const stream=new THREE.TubeGeometry(curve,22,.414,6);
  const water=new THREE.MeshBasicMaterial({color:0xcde9f4});
  water.onBeforeCompile=shader=>{
    shader.uniforms.uJetTime=clock;
    shader.vertexShader='varying vec2 vFlow;\n'+shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\nvFlow=uv;');
    shader.fragmentShader='varying vec2 vFlow;\nuniform float uJetTime;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
      float y=vFlow.x*91.-uJetTime*47.;
      float bands=sin(y+.4*sin(y*.57)+8.*vFlow.y)+.4*cos(vFlow.y*31.-y*.37);
      diffuseColor.rgb*=.8+.19*bands+.15*sin(vFlow.y*18.85+y*.19);
    `);
  };
  const plume=new THREE.Mesh(stream,water);
  plume.name='Merlion · fountain arc';
  group.add(plume);

  // Ripples are laid on the sea, with a white turbulent impact zone and
  // weak concentric crests that travel away from the stream and dissipate.
  const ripple=new THREE.MeshBasicMaterial({color:0xe9fbff,transparent:true,opacity:.32,depthWrite:false});
  ripple.onBeforeCompile=shader=>{
    shader.uniforms.uJetTime=clock;
    shader.vertexShader='varying vec2 vSplash;\n'+shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\nvSplash=2.*uv-1.;');
    shader.fragmentShader='varying vec2 vSplash;\nuniform float uJetTime;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      float r=length(vSplash);
      float az=atan(vSplash.x,vSplash.y+.00001);
      float n=sin(az*11.+uJetTime*4.)*.016+cos(az*23.-uJetTime*3.)*.009;
      float crest=.5+.5*sin(59.*(r+n)-6.5*uJetTime);
      float falloff=1.-smoothstep(.17,.98,r);
      float spray=1.-smoothstep(.13,.42,r+3.*n);
      diffuseColor.a=falloff*(.09+.59*pow(crest,5.))+.72*spray;
      #include <opaque_fragment>
    `);
  };
  const impact=new THREE.Mesh(new THREE.PlaneGeometry(12,10),ripple);
  impact.name='Merlion · pool of foam';
  impact.rotation.x=-PI/2;
  impact.position.copy(arc(1));
  group.add(impact);

  // Ballistic droplets inherit the fountain velocity near the stream.
  // A separate set of short parabolas starts at its actual landing point.
  const mist=new THREE.PointsMaterial({color:0xf4fcff,size:.85,transparent:true,
    opacity:.73,depthWrite:false});
  mist.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
      'diffuseColor.a *= 1.0-smoothstep(.07,.49,length(gl_PointCoord-vec2(.5)));\n#include <opaque_fragment>');
  };
  const count=278, positions=new Float32Array(count*3);
  const geometry=new THREE.BufferGeometry();
  const dots=new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position',dots);
  const spray=new THREE.Points(geometry,mist),scale=new THREE.Vector3();
  spray.name='Merlion · spray';
  spray.frustumCulled=false;
  spray.onBeforeRender=()=>{mist.size=.85*spray.getWorldScale(scale).x;};
  group.add(spray);
  updaters.push(t=>{
    clock.value=t;
    for(let i=0;i<count;i++) {
      const a=i*2.4;
      if(i<156) {
        const k=(i/156+t*.631)%1;
        const spread=.35+k*k*(.57+.32*cos(7*i));
        dots.setXYZ(i,origin+k*range+spread*sin(a)*k,
          height+k*(rise-k*drop)+(.29+.21*k)*sin(a),spread*cos(a));
      } else {
        const k=(i*.618+t*(.94+.23*sin(a*3)))%1;
        const r=.36+k*(1.84+.92*cos(i));
        const y=level+4*k*(1-k)*(1.17+.85*sin(a*2));
        dots.setXYZ(i,origin+range+cos(a)*r+.46*k,y,sin(a)*r);
      }
    }
    dots.needsUpdate=true;
  });
}

export function merlionSculpture(origin,nightHooks,updaters) {
  const group=new THREE.Group();
  group.name='Merlion Park';
  group.position.copy(origin);
  group.rotation.y=.15;
  const faces=new Faces();
  pedestal(faces);
  tail(faces);
  head(faces);
  muzzle(faces);
  mane(faces);
  const material=new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.7});
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance*=diffuseColor.rgb;');
  };
  nightHooks.push(n=>material.emissive.setHex(n?0x77665a:0));
  group.add(faces.mesh(material,'Merlion · carved limestone and mosaic'));
  fountain(group,updaters);
  return group;
}
