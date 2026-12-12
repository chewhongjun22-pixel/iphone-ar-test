// The northern Crystal Pavilion, its link to the boardwalk, and the terraces
// along the Shoppes. Local coordinates are model metres (+y up, -z north).
import * as T from 'three';
import { Faces } from './signature.js';
import { glaze } from './landmark-finishes.js';

const V=(x,y,z)=>new T.Vector3(x,y,z);
const mix=(p,q,k)=>p.clone().lerp(q,k);
const pearl=0xfff1d6,steel=0xc2d4d6,brass=0xe2aa65,timber=0x9c6645;

function pavilion(opaque,glass,building) {
  // Keep the surveyed plinth, including its two projecting slipways. The
  // storey above leans out towards the water under a folded, glazed roof.
  const base=[];
  for(let i=0;i<building.p.length;i+=2)base.push(V(building.p[i],1.69,-building.p[i+1]));
  const centre=V(-104,1.69,-128);
  for(let i=0;i<base.length;i++) {
    const a=base[i],b=base[(i+1)%base.length];
    opaque.tri(0xceb599,a,b,centre);
    opaque.quad(0x415665,a,b,b.clone().setY(-.4),a.clone().setY(-.4));
    opaque.rod(pearl,a,b,.33);
  }
  // A different pitch at each crease keeps the reflection continuous
  // across one sheet of glass, then breaks it sharply along the next seam.
  const folds=[
    [-111,-150, -112,9.2,-153],[-122,-127, -125,17.2,-128],
    [-115,-112, -117,11.3,-111],[-104,-102, -104,14.9,-98],
    [-94,-116, -93,8.1,-115],[-85,-134, -82,11,-135],
    [-89,-142, -88,14,-144],[-106,-142, -105,16.6,-143],
  ];
  const nodes=folds.map(([x,z,u,h,v])=>[V(x,1.8,z),V(u,h,v)]);
  const apex=V(-106,18.1,-126);
  for(let i=0;i<nodes.length;i++){
    const [a,b]=nodes[i],[c,d]=nodes[(i+1)%nodes.length];
    const count=Math.max(3,Math.ceil(a.distanceTo(c)/3.4));
    const sail=(t,u)=>mix(mix(a,c,t),mix(b,d,t),u);
    for(let j=0;j<count;j++) {
      const lo=j/count,hi=(j+1)/count;
      const tint=[0x247079,0x2c91a5,0x1d6384,0x489bb2][(i+j)%4];
      glass.quad(tint,sail(lo,0),sail(hi,0),sail(hi,1),sail(lo,1));
      opaque.rod(j?steel:pearl,sail(lo,0),sail(lo,1),j?.077:.22);
      const left=sail(lo,1),right=sail(hi,1);
      glass.tri(i%2?0x3e89a4:0x89b8cd,left,right,apex);
      opaque.rod(j?steel:pearl,left,apex,j?.084:.26);
      opaque.rod(brass,sail(lo,.35),sail(hi,.35),.15);
      opaque.rod(steel,sail(lo,.7),sail(hi,.7),.085);
      opaque.rod(steel,sail(lo,lo),sail(hi,hi),.14);
    }
    opaque.rod(pearl,b,d,.32);
    for(const t of [.32,.62])opaque.rod(steel,mix(b,apex,t),mix(d,apex,t),.1);
  }
  // Timber bridge, continuous coping, recessed piles and two handrails.
  const at=(t,side,y=0)=>V(-87+28*t,1.86-.48*t+y,-136+side*2.43);
  for(let i=0;i<42;i++) {
    const a=i/42,b=(i+1)/42;
    opaque.quad(i%3?0xca9769:timber,at(a,-1),at(a,1),at(b,1),at(b,-1));
  }
  for(const side of [-1,1]){
    opaque.rod(0x745746,at(0,side,-.24),at(1,side,-.24),.45,.45,4);
    opaque.rod(pearl,at(0,side,1.23),at(1,side,1.23),.11);
    for(let i=0;i<=14;i++)opaque.rod(steel,at(i/14,side),at(i/14,side,1.23),.08);
    for(let t=.16;t<1;t+=.3)opaque.rod(0x424954,at(t,side*.78,-2.46),at(t,side*.78),.49);
  }
}

function terraces(solid) {
  // Facing the water, with a clear centre aisle around the bridge landing.
  for(const [x,z,n,bearing] of [[-44,-166,4,.23],[-50,-123,3,-.19],[-72,-76,4,-.37],[-87,-45,3,-.42]]){
    const {sin,cos,PI}=Math;
    const at=(u,v,y)=>V(x+u*cos(bearing)+v*sin(bearing),y,z+v*cos(bearing)-u*sin(bearing));
    const len=n*6.8;
    solid.quad(timber,at(-4,0,.32),at(4,0,.32),at(4,len,.32),at(-4,len,.32));
    for(const side of [-4,4]){
      solid.quad(0x634833,at(side,0,0),at(side,len,0),at(side,len,.52),at(side,0,.52));
      solid.rod(0x597938,at(side,0,.92),at(side,len,.92),.54,.54,5);
    }
    for(let i=0;i<n;i++){
      const v=3.4+i*6.8;
      solid.rod(steel,at(0,v,.32),at(0,v,3.86),.1);
      solid.ring(pearl,at(0,v,1.05),1.18,.12,8,.01);
      for(let j=0;j<8;j++){
        const edge=a=>at(3.24*cos(a*PI/4),v+3.24*sin(a*PI/4),2.72);
        const c=i%3===1?0xe47e47:i%3===2?0x278681:0xf3d394;
        solid.tri(j%2?pearl:c,at(0,v,3.88),edge(j),edge(j+1));
      }
      for(const side of [-2,2]){
        solid.rod(0x744030,at(side,v,.3),at(side,v,.89),.48,.6,5);
        solid.ring(0xffddae,at(side,v,.89),.6,.04,6,.01);
      }
    }
  }
}

export function addPromenade(group,building) {
  const solid=new Faces(),panes=new Faces(),dusk={value:0};
  pavilion(solid,panes,building);
  terraces(solid);
  const common={vertexColors:true,side:T.DoubleSide};
  const wall=new T.MeshStandardMaterial({...common,roughness:.59});
  const glass=glaze(new T.MeshStandardMaterial({...common,roughness:.2,metalness:.19}),dusk);
  group.add(solid.mesh(wall,'Pavilion · boardwalk'),panes.mesh(glass,'Pavilion · glass'));
  return night=>{
    dusk.value=+night;
    glass.emissive.setHex(night?0x102331:0);
    wall.emissive.setHex(night?0x1b110a:0);
  };
}
