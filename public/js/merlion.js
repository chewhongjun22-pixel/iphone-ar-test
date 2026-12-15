// Merlion Park. Coordinates are metres above the mosaic waves, with
// local +X facing the bay. The sculpture is a single, bakeable stone mesh.
import * as THREE from 'three';
import { Faces } from './signature.js';

const {PI,sin,cos,pow,abs}=Math;
const TAU=2*PI, base=2.31, mouth=6.47;
const v=(x,y,z)=>new THREE.Vector3(x,y,z);
const p=(x,y,z)=>v(x,y+base,z);
const marble=0xfffbf2, limestone=0xe9e8e2, pearl=0xd4d8d7, recess=0x9b9e9a;
const mix=(a,b,t)=>a+(b-a)*t;
const unit=t=>Math.max(0,Math.min(1,t));
const round=(x,e)=>Math.sign(x)*pow(abs(x),e);

// Smooth ellipses for the smaller carvings. The three supplied axes can
// be tilted independently (ears, eyelids and nostrils).
function relief(stone,c,o,axis,up,side,rows=5,n=9){
  stone.sheet(c,rows,n,(a,b)=>{
    const u=(a-.5)*PI,h=b*TAU;
    return o.clone().addScaledVector(up,sin(u))
      .addScaledVector(axis,cos(u)*cos(h)).addScaledVector(side,cos(u)*sin(h));
  });
}

function pedestal(stone){
  // Stairs open out towards the water. The dark tile band follows the
  // double crest of the waves, independent of the circular concrete footing.
  for(const [c,y,r,dy,outer] of [
    [0xa9a8a0,.06,6.03,.67,6.03],[0xd3ccc1,.73,6.03,0,5.61],
    [0xaaa79d,.73,5.61,.21,5.61],[0xd7d2c6,.94,5.61,0,5.18],
    [0xaaa79d,.94,5.18,.24,5.18],[0xd7d2c6,1.18,5.18,0,4.79],
    [0x9a958c,1.18,4.79,.2,4.79],[0xd3cdc1,1.38,4.79,0,3.73],
    [0x958e7e,1.38,3.73,.15,3.73],[0xdfd7bd,1.53,3.73,.01,.03]
  ])stone.ring(c,v(0,y,0),r,dy,24,outer);
  const wave=(u,t)=>{
    const a=TAU*u,w=round(cos(a),.81);
    const x=w*(3.38-.64*t);
    return v(x,1.59+.84*t-.225*cos(w*4.16+.53)*(.52+.48*t),
      (2.16-.34*t)*round(sin(a),.79));
  };
  const blues=[0x184a79,0x215a87,0x337dad,0x7eafc7,0x154c8c,0x436f99,0x9cbcca,0x316c9b];
  blues.forEach((c,i)=>stone.strip(c,30,(u,k)=>wave(u,(i+k)/blues.length)));
  stone.strip(0x6d9cb1,30,(u,k)=>k?wave(u,1):v(0,2.21,0));
}

function tail(stone){
  const n=16,rows=14;
  const shape=(a,t,out=0)=>{
    const lift=unit((t-.36)*1.6);
    const r=1.056+.18*cos(t*PI*1.7)+.34*lift;
    return p(-.94+.56*lift+(r+.07+out)*cos(a),t*5.34-.18,
      (1.23+.23*lift+.08*cos(t*TAU)+out)*sin(a));
  };
  stone.sheet(0x91918b,7,16,(t,a)=>shape(a*TAU,t));
  // A high ridge on each scallop catches the light. Stagger the rows
  // around the taper, omitting the front panel occupied by the curled fin.
  for(let j=0;j<rows;j++)for(let i=0;i<n;i++){
    const centre=(i+.5*(j%2))*TAU/n;
    if(cos(centre)>.73)continue;
    const edge=k=>shape(centre+(k-.5)*TAU/n,(j+.53-.33*sin(k*PI))/rows,.082+.09*sin(k*PI));
    const crest=shape(centre,(j+1.57)/rows,.107);
    let left=edge(0);
    for(let k=1;k<=6;k++){
      const right=edge(k/6);
      stone.tri([pearl,limestone,marble,limestone,marble,pearl][k-1],left,crest,right);
      left=right;
    }
    const under=shape(centre,(j+.26)/rows,.01);
    stone.tri(recess,edge(0),edge(.5),under);
    stone.tri(recess,under,edge(.5),edge(1));
  }
  // A real through-hole in the tail. Loft both fluted sides from the
  // bore to the fin edge, then wrap the two outlines around the belly.
  const outline=[
    [1.49,1.53,.57],[1.44,2.27,.56],[1.58,3.13,.5],[1.75,3.91,.4],
    [2.07,4.49,.19],[1.96,4.65,.17],[1.81,4.69,.42],[1.73,4.52,.65],
    [1.25,4.07,.84],[.86,4.27,1.04],[-.13,4.29,1.25],[-.43,3.69,1.23],
    [-.6,3.08,1.1],[-.68,2.46,1.14],[-.69,1.83,1.18],[-.63,1.38,1.14],
    [-.75,.87,1.21],[-.68,.23,1.24],[-.27,-.13,1.17],[.46,0,1.01],
    [.89,.23,.91],[1.28,.51,.72],[1.44,1,.63]
  ];
  const bore=(i,s)=>{
    const [x,y]=outline[i],a=Math.atan2(y-1.45,x-.64);
    return p(.64+.352*cos(a),1.45+.403*sin(a),s*.69);
  };
  const rim=(i,s)=>{const [x,y,z]=outline[i];return p(x,y,s*z)};
  for(let i=0;i<outline.length;i++){
    const j=(i+1)%outline.length;
    if(i<8||i>16){
      // The belly turns round the front from one fluted side to the other.
      const edge=(j,k)=>rim(j,k).add(v(.146*(1-k*k),.024*(1-k*k),0));
      stone.sheet(limestone,1,7,(t,k)=>edge(t?j:i,k*2-1));
    }else stone.quad(limestone,rim(i,-1),rim(j,-1),rim(j,1),rim(i,1));
    stone.quad(0xb2afa1,bore(i,-1),bore(i,1),bore(j,1),bore(j,-1));
    for(const side of [-1,1]){
      const petal=(u,t)=>{
        const start=bore(i,side).lerp(bore(j,side),u);
        const end=rim(i,side).lerp(rim(j,side),u);
        const b=start.lerp(end,t);
        b.z+=side*(.21+.082*sin(u*PI))*sin(PI*t);
        b.x+=.265*sin(t*PI)*cos(.23*i);
        return b;
      };
      stone.sheet(i%3?limestone:marble,3,2,(t,u)=>petal(u,t));
    }
  }
  // The scale pattern continues round the upturned tip, above the waves.
  for(let j=0;j<8;j++)for(let i=0;i<5;i++){
    const k=(i-2+.33*(j%2))*.397;
    const scale=(u,t)=>{
      const z=k+.214*u, y=.39+j*.272+.29*t-.164*(1-u*u)*(1-t);
      const width=y<1?.83-.2*y:.58;
      return p(1.58-.43*pow(Math.max(0,1.28-y),2)-.063*(y-1.72)-
        .139*z*z+.078*(1-u*u)*(1-t),y,z*width);
    };
    const top=scale(0,1);
    for(let n=-2;n<2;n++)
      stone.tri(n%2?limestone:marble,scale(n*.5,0),scale(n*.5+.5,0),top);
  }
}

function head(stone){
  // Tangent continuous cheeks, kept behind the open part of the mouth.
  const face=(t,a)=>{
    const v=PI*(t-.5),r=cos(v);
    return p(-.14+1.56*r*cos(a),6.61+1.99*sin(v),1.37*r*sin(a));
  };
  stone.sheet(marble,10,18,(u,v)=>face(u,TAU*v));
  // Sloping white throat reaches over the start of the raised fin.
  stone.sheet(limestone,7,14,(s,t)=>{
    const a=(t-.5)*PI;
    return p(.15+1.38*cos(a)-.23*sin(PI*s),4.09+1.85*s+.57*abs(sin(a)),1.29*sin(a));
  });
  // Closed contours running from cheek to nose tip. Using a smooth sheet
  // per section keeps the brow and muzzle legible in the portrait tour.
  function form(rows,tint,n=16){
    const point=(u,v)=>{
      const [x,y,h,w]=rows[Math.round(u*(rows.length-1))];
      return p(x,y+h*round(cos(v*TAU),.81),w*round(sin(v*TAU),.86));
    };
    stone.sheet(tint,rows.length-1,n,point);
    const [x,y]=rows.at(-1);
    for(let j=0;j<n;j++)stone.tri(tint,point(1,j/n),point(1,(j+1)/n),p(x+.012,y,0));
  }
  form([[.85,6.48,.51,.97],[1.29,6.49,.51,.86],[1.57,6.51,.38,.56]],0x3c3530);
  form([[.44,5.56,.79,1.02],[1.15,5.86,.51,.9],[1.6,6.01,.34,.77],
    [1.81,6.09,.275,.61],[1.91,6.12,.145,.36]],limestone);
  form([[.59,7.14,.74,1.09],[1.25,7.2,.559,.93],[1.68,7.14,.50,.88],
    [2,7.03,.46,.78],[2.23,7.02,.38,.54],[2.34,7.08,.25,.29]],marble);
  form([[1.04,7.78,.29,.49],[1.45,7.52,.23,.39],[2.05,7.33,.2,.41],
    [2.31,7.21,.22,.33],[2.36,7.19,.12,.18]],limestone,12);
  for(const side of [-1,1]){
    const q=(x,y,z)=>p(x,y,z*side);
    const e=(x,y,z)=>v(x,y,z*side);
    relief(stone,0x8a8579,q(2.31,7.2,.21),e(.03,0,.071),e(-.044,.078,0),e(.034,.007,0),4,7);
    // Return the rolled lip into the cheek. Its open ends tuck under
    // the muzzle and the chin so the jet exits a recessed mouth.
    stone.sheet(limestone,11,8,(t,u)=>{
      const a=(t-.5)*PI, r=.174+.066*sin(t*PI);
      return q(1.72-(.83+r*cos(TAU*u))*cos(a),6.478+(.401+r*cos(TAU*u))*sin(a),
        .642+.256*cos(a)+r*sin(TAU*u));
    });
    // Recessed dark stone eyes sit inside the rolled marble lids.
    const eye=q(1.178,7.587,.641);
    relief(stone,0x817b70,eye,e(-.15,0,.188),e(0,.16,0),e(.089,0,.04),5);
    relief(stone,0x3a261b,q(1.281,7.57,.697),e(-.067,0,.098),e(0,.126,0),e(.068,0,.042),5);
    relief(stone,marble,q(1.105,7.775,.554),e(-.237,.015,.421),e(.056,.175,0),e(.264,0,.127));
    // Very short whisker cuts on the curved upper lip.
    for(let k=-1;k<=1;k++){
      const start=q(2.022,7.07,.747),finish=q(1.61,7.12+k*.153,.881);
      stone.rod(0x9e9b91,start,finish,.013,.027);
    }
    stone.rod(marble,q(1.91,6.76,.504),q(1.88,6.48,.504),.119,.016,6);
    stone.rod(marble,q(1.71,6.19,.47),q(1.68,6.423,.47),.103,.014,6);
    for(let i=0;i<3;i++){
      const z=.066+i*.129;
      stone.rod(limestone,q(1.93,6.67,z),q(1.93,6.555,z),.077,.061,4);
    }
  }
}

// The mane falls in fluted slabs with alternating high and low ends.
// The front lock sweeps under the jaw while the back hem flares outward.
function mane(stone){
  const locks=[[.34,3.71],[.899,3.88],[1.24,4.23],[1.57,4.46],
    [1.86,4.32],[2.14,3.46],[2.42,3.3],[2.79,3.88],[PI,3.71]];
  for(const side of [-1,1]){
    const q=(x,y,z)=>p(x,y,z*side);
    for(let i=1;i<locks.length;i++){
      const [a,y]=locks[i-1],[b,z]=locks[i];
      const point=(u,t,r=0)=>{
        const end=mix(y,z,u);
        const turn=t*PI*.5,h=mix(end,8.595,sin(turn));
        const crown=unit((h-6.97)/1.64);
        const mantle=1-.078*sin(PI*t)+.151*(1-t)**4;
        const draw=Math.sqrt(Math.max(0,1-crown*crown));
        const length=draw*mantle,depth=sin(PI*u)*.13+.145*(1-t)+r;
        // The front panels curl round the throat just beneath the jaw.
        const phi=mix(a,b,u)+.442*unit((h-5.05)/2.23)*(1-i/locks.length);
        return q(-.28+(1.64*length+depth*draw)*cos(phi)-.074*unit(cos(phi))*(1-t),
          h-.148*sin(PI*u)*(1-t)**5,(1.63*length+depth*draw)*sin(phi));
      };
      stone.sheet(i%3===1?marble:limestone,9,3,(t,u)=>point(u,t));
      stone.strip(0x97958e,9,(t,k)=>point(k?.063:0,t,.025));
      stone.strip(recess,4,(u,k)=>point(u,0,k?-.93:0));
      for(const u of [0,1])stone.strip(pearl,5,(t,k)=>point(u,.56*t,k?-.76:0));
    }
    const ear=(t,k)=>{
      const a=PI*t;
      return q(.644+.313*cos(a)*(1-.48*k)-.16*k,7.708+.596*sin(a)-.14*k,1.13+.11*sin(a)-.39*k);
    };
    stone.sheet(marble,8,2,ear);
    stone.strip(0x8e897d,8,(t,k)=>k?q(.63,7.82,1.08):ear(t,0));
    stone.strip(limestone,8,(t,k)=>k?q(.51,7.75,.63):ear(t,1));
  }
}

function fountain(group,updaters) {
  const origin=1.44, range=16.8, height=base+mouth, rise=1.65, level=.49;
  const drop=height+rise-level;
  const arc=t=>new THREE.Vector3(origin+t*range,height+t*(rise-drop*t),0);
  const clock={value:0};
  const curve=new THREE.CatmullRomCurve3(Array.from({length:17},(_,i)=>arc(i/16)));
  const stream=new THREE.TubeGeometry(curve,28,.108,7);
  const water=new THREE.MeshBasicMaterial({color:0xd9edf1,transparent:true,opacity:.87,depthWrite:false});
  water.onBeforeCompile=shader=>{
    shader.uniforms.uJetTime=clock;
    shader.vertexShader='varying vec2 vFlow;\n'+shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\nvFlow=uv;');
    shader.fragmentShader='varying vec2 vFlow;\nuniform float uJetTime;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
      float y=vFlow.x*91.-uJetTime*47.;
      float bands=sin(y+.4*sin(y*.57)+8.*vFlow.y)+.4*cos(vFlow.y*31.-y*.37);
      diffuseColor.rgb*=.85+.13*bands+.15*sin(vFlow.y*18.85+y*.19);
      diffuseColor.a*=.94-.48*vFlow.x+.14*bands;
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
  const impact=new THREE.Mesh(new THREE.PlaneGeometry(6.1,5.4),ripple);
  impact.name='Merlion · pool of foam';
  impact.rotation.x=-PI/2;
  impact.position.copy(arc(1));
  group.add(impact);

  // Ballistic droplets inherit the fountain velocity near the stream.
  // A separate set of short parabolas starts at its actual landing point.
  const mist=new THREE.PointsMaterial({color:0xf4fcff,size:.146,transparent:true,
    opacity:.73,depthWrite:false});
  mist.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
      'diffuseColor.a *= 1.0-smoothstep(.07,.49,length(gl_PointCoord-vec2(.5)));\n#include <opaque_fragment>');
  };
  const count=428, positions=new Float32Array(count*3);
  const geometry=new THREE.BufferGeometry();
  const dots=new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position',dots);
  const spray=new THREE.Points(geometry,mist),scale=new THREE.Vector3();
  spray.name='Merlion · spray';
  spray.frustumCulled=false;
  spray.onBeforeRender=()=>{mist.size=.146*spray.getWorldScale(scale).x;};
  group.add(spray);
  updaters.push(t=>{
    clock.value=t;
    for(let i=0;i<count;i++) {
      const a=i*2.4;
      if(i<283) {
        const k=(i/283+t*.656)%1;
        const spread=.099+k*k*(.32+.18*cos(7*i));
        dots.setXYZ(i,origin+k*range+spread*sin(a)*k,
          height+k*(rise-k*drop)+(.091+.26*k*k)*sin(a),spread*cos(a));
      } else {
        const k=(i*.618+t*(.94+.23*sin(a*3)))%1;
        const r=.13+k*(1.06+.51*cos(i));
        const y=level+4*k*(1-k)*(.62+.31*sin(a*2));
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
  mane(faces);
  const material=new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.7});
  material.onBeforeCompile=shader=>{
    // Mosaic joints follow the object even when the entire city rotates
    // in AR. Fade the fine pattern at distance to avoid shimmering.
    shader.vertexShader='varying vec3 vCarving;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvCarving=position;');
    shader.fragmentShader='varying vec3 vCarving;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec2 uvTile=vec2(vCarving.x+.73*vCarving.z,vCarving.y);
      bool tile=vCarving.y>1.436 && vCarving.y<2.73 && diffuseColor.b>diffuseColor.r*1.28;
      uvTile*=tile?8.0:23.0;
      vec2 d=fwidth(uvTile);
      vec2 grout=abs(fract(uvTile)-.5);
      float weight=1.-smoothstep(.23,.8,max(d.x,d.y));
      float joint=smoothstep(.405,.49,max(grout.x,grout.y))*weight;
      diffuseColor.rgb*=1.-joint*(tile?.35:.11);
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance*=diffuseColor.rgb;');
  };
  nightHooks.push(n=>material.emissive.setHex(n?0x77665a:0));
  group.add(faces.mesh(material,'Merlion · carved limestone and mosaic'));
  fountain(group,updaters);
  return group;
}
