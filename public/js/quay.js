// The Fullerton waterfront. These are original models built over the
// compact survey, in metres. See SKYPORT.md for the photographic references.
// A handful of shared meshes serves every window, pier, sign and roof.
import * as T from 'three';
import { Faces } from './signature.js';
import { quayFinishes } from './quay-finishes.js';
import { roofHeight } from './skyline.js';

const {PI,cos,sin}=Math, tau=2*PI;
const stone=0xe1dbc8, limestone=0xf9f3e7, enamel=0xf3f4ec, steel=0x8c9b9e;
const shade=0x41484a, timber=0x966953, brass=0xcfad7d, glass=0x32768a, deep=0x16384b;
const red=0xad574b, light=0xffb977, cool=0xc2ebff;
const noise=i=>{const q=sin(i*731.61)*134.18;return q-Math.floor(q);};
const lerp=(a,b,t)=>a+(b-a)*t;
const frame=(x,z,angle=0,heightScale=1)=>{
  const c=cos(angle),s=sin(angle);
  return (u,v,h)=>new T.Vector3(x+c*u-s*v,h*heightScale,z+s*u+c*v);
};
const world=frame(0,0);
const quay=frame(-660.55,89.82,.0508);
const sections=[
  ['hotel',-682.2,110.2,25],
  ['pier',-699.5,16.1,8],['pier',-699.4,-8.7,5.6],['pier',-669,30.4,5.6],
  ['customs',-641.1,124.6,5.6],['customs',-642,166.2,20],['customs',-682.6,118.7,5.6],
  ['tower',-717.7,51.3,30],['tower',-708.2,46,28],
  ['post',-736.9,-196.5,30],['post',-725.7,-256.1,36],
  ['mall',-624.8,-207.3,12],['mall',-597,-230.9,12],['mall',-624.7,-212.7,12],
  ['mall',-653.6,-131.4,12],['mall',-637.4,-177,12],['mall',-605.3,-203.3,12],
  ['mall',-576.4,-261.5,12]
];
export function quaySection(b) {
  if(b.n==='Monti I-Pavilion')return 'monti';
  if(b.n || b.p[0]<-740 || b.p[0]>-565 || b.h>36)return;
  return sections.find(([,x,z,h])=>x===b.p[0] && z===-b.p[1] && h===b.h)?.[0];
}

// All facade details use a local frame so they can follow the angled shore.
// The axes are east, south and up, with heights measured from the water.
function tools(p) {
  const wall=(out,c,x,z,u,v,lo,hi)=>
    out.quad(c,p(x,z,lo),p(u,v,lo),p(u,v,hi),p(x,z,hi));
  const plane=(out,c,x,z,y,w,d)=>
    out.quad(c,p(x-w/2,z-d/2,y),p(x-w/2,z+d/2,y),p(x+w/2,z+d/2,y),p(x+w/2,z-d/2,y));
  const block=(out,c,x,z,y,w,d,h,base=false)=>{
    const l=x-w/2,r=x+w/2,a=z-d/2,b=z+d/2, t=y+h;
    wall(out,c,l,a,r,a,y,t);wall(out,c,r,a,r,b,y,t);
    wall(out,c,r,b,l,b,y,t);wall(out,c,l,b,l,a,y,t);
    plane(out,c,x,z,t,w,d);
    if(base)plane(out,c,x,z,y,w,d);
  };
  const col=(out,c,x,z,y,h,r,r2=r,n=8)=>out.rod(c,p(x,z,y),p(x,z,y+h),r,r2,n);
  const disc=(out,c,x,z,y,r,n=16)=>{
    const m=p(x,z,y);
    for(let i=0;i<n;i++)out.tri(c,m,p(x+r*sin(i*tau/n),z+r*cos(i*tau/n),y),
      p(x+r*sin((i+1)*tau/n),z+r*cos((i+1)*tau/n),y));
  };
  return {wall,plane,block,col,disc};
}

function umbrella(out,p,x,z,y,r) {
  const top=p(x,z,y+2.5);
  out.rod(0x634637,p(x,z,y),top,.058);
  const edge=i=>p(x+cos(i*tau/6)*r,z+sin(i*tau/6)*r,y+2.04);
  for(let i=0;i<6;i++)out.tri(i%2?stone:limestone,top,edge(i),edge(i+1));
}

function palm(out,p,x,z,y,h,r) {
  const head=p(x+.28,z,y+h);
  out.rod(0x75513b,p(x,z,y),head,.15,.085,5);
  for(let i=0;i<10;i++){
    const a=i*2.4+x, reach=r*(.78+.3*noise(i+x));
    const leaf=(f,t,k)=>p(x+.28+reach*f*cos(a+t),z+reach*f*sin(a+t),y+h+k);
    const mid=leaf(.52,0,.48),tip=leaf(1,0,-.58-.52*noise(x-i));
    for(const sign of [-1,1])out.quad(sign>0?0x567840:0x365d35,mid,head,leaf(.57,.23*sign,.25),tip);
  }
}

// Low planted islands around the pool and the waterfront restaurants.
// Several lobes share a canopy instead of repeating one topiary shape.
function planter(s,p,x,z,y,size=1){
  const {col}=tools(p);
  col(s,0x715743,x,z,y,.6*size,.43*size,.57*size,5);
  col(s,0x645540,x,z,y+.6*size,1.09*size,.096,.071,4);
  for(let i=0;i<3;i++){
    const a=tau*i/3+x,u=x+.46*size*cos(a),v=z+.57*size*sin(a);
    const top=p(u,v,y+(2.11+noise(x-i)*.92)*size);
    const point=j=>p(u+size*.78*cos(a+j*tau/5),v+size*.77*sin(a+j*tau/5),
      y+size*(1.51+.66*noise(z+j)));
    for(let j=0;j<5;j++){
      s.tri(noise(i+j+x)>.6?0x617439:0x41622d,point(j),point((j+1)%5),top);
      s.tri(0x284731,point(j),point((j+1)%5),p(x,z,y+1.06*size));
    }
  }
}

function bayHotel({solid:s,windows:g,lamps:l,shoreLights,sign}) {
  const p=quay,{wall,plane,block,col}=tools(p);
  // The hotel projects over the water on a narrow stone plinth. Its end
  // wall tilts out over six levels of deeply recessed balcony openings.
  block(s,0x3a3a36,0,0,.07,63.5,43.3,1.64);
  block(s,0xb2967d,0,0,1.71,63.8,43.62,.43);
  block(g,0x214458,-1,0,2.14,57.3,38.4,22.66);
  for(const z of [-19,-10,0,10,19]){
    col(l,light,31.46,z,2.15,.43,.18,.14,5);
    shoreLights.push(p(31.46,z,2.15));
  }
  const floor=3.65, sill=2.2;
  const edge=(y)=>30.1+.108*(y-sill);
  for(let level=0;level<6;level++){
    const lo=sill+level*floor,hi=lo+floor;
    const u=edge(lo),v=edge(hi);
    // Six-sided return on the north and south corners.
    block(s,0x99a5a4,(u+26.5)*.5,0,lo,u-26.5,42.2,.28);
    wall(g,0x3f697b,-31.65,-21,-31.65,21,lo,hi);
    wall(s,steel,-31.72,-21,-31.72,21,lo,lo+.16);
    for(let i=0;i<8;i++){
      const a=-20.6+5.15*i,b=a+5.15;
      const tint=noise(level*9+i)>.49?0x704132:0x904f32;
      s.quad(tint,p(u,a,lo),p(27.77,a,lo),p(27.77,a,hi),p(v,a,hi));
      s.quad(brass,p(u,a,lo),p(u,a+.22,lo),p(v,a+.22,hi),p(v,a,hi));
      wall(g,i%3?0x245464:0x477079,27.78,a,27.78,b,lo+.24,hi);
      wall(s,steel,27.96,a+2.45,27.96,a+2.55,lo+.24,hi);
      wall(g,0x315965,u+.1,a,u+.1,b,lo+.29,lo+1.22);
      wall(s,enamel,u+.15,a,u+.15,b,lo+1.22,lo+1.30);
      if(noise(level*31+i)>.52)wall(l,0xedb883,28.09,a+.73,28.09,a+2.36,hi-.59,hi-.37);
      wall(s,0x914f36,27.99,a+.26,27.99,a+.71,lo+.31,hi-.46);
      s.quad(0x4a483d,p(27.86,a,hi-.04),p(v,a,hi-.04),p(v,b,hi-.04),p(27.86,b,hi-.04));
      if((i+level)%3!==1){
        plane(s,0xc4b591,29.11,a+3.56,lo+.95,1.28,.8);
        wall(s,0x7b624e,28.66,a+3.12,28.66,a+4,lo+.32,lo+1.33);
        wall(s,0xa99578,28.66,a+3.12,29.66,a+3.12,lo+.32,lo+.95);
        wall(s,0x605348,29.66,a+3.12,29.66,a+4,lo+.32,lo+.95);
      }
    }
    for(const side of [-1,1]){
      const z=side*21;
      const rooms=level>=3;
      wall(g,glass,-31.6,z,rooms?-28.6:u,z,lo,hi);
      if(rooms)wall(g,0x296079,18.6,z,v,z,lo,hi);
      for(let i=0;i<9;i++){
        const a=-28.65+5.25*i,b=a+5.25;
        if(rooms){
          wall(s,timber,a,z,a,side*19.26,lo,hi);
          wall(g,0x1d3e52,a,side*19.38,b,side*19.38,lo,hi);
          wall(s,0xaa633e,a,side*19.55,a+.9,side*19.55,lo,hi);
          wall(g,0x356172,a,z,b,z,lo+.23,lo+1.16);
          wall(s,brass,a,z+.06*side,b,z+.06*side,lo+1.16,lo+1.26);
          if((i+level)%3===0)wall(l,light,a+1,side*19.61,b-.6,side*19.61,hi-.57,hi-.35);
        }
      }
      for(let i=0;i<25;i++){
        const x=-31.6+i*2.57;
        if(!rooms||x<-28.6||x>18.6)wall(s,steel,x,z+side*.04,x+.078,z+side*.04,lo,hi);
      }
      block(s,0x778f95,0,z,lo,63.7,.48,rooms?.24:.12);
      if(!level)wall(l,light,-31.57,z+side*.28,31.85,z+side*.28,lo+.13,lo+.22);
      if(rooms)for(let i=0;i<=9;i++){
        const a=-28.65+5.25*i;
        wall(s,brass,a,z+.095*side,a+.21,z+.095*side,lo+.24,hi);
      }
      if(side>0)s.quad(0x7c472d,p(u,20.6,lo),p(27.77,20.6,lo),p(27.77,20.6,hi),p(v,20.6,hi));
      s.quad(0x57808a,p(u,side*20.58,lo),p(u,side*21,lo),p(v,side*21,hi),p(v,side*20.58,hi));
    }
  }
  // Copper signage on the glazed parapets. Keep the lettering legible
  // from either flight direction without floating UI labels.
  block(g,0x2d6573,.45,0,24.19,64.6,42.23,2.01,true);
  block(s,0xc4b399,.45,0,26.2,64.84,42.45,.29);
  sign('THE FULLERTON BAY HOTEL',p(32.92,16,25.28),p(32.92,-16,25.28),1.69,0xf6c07d);
  sign('THE FULLERTON BAY HOTEL',p(-15,21.25,25.28),p(17,21.25,25.28),1.68,0xf6c07d);
  sign('THE FULLERTON BAY HOTEL',p(17,-21.25,25.28),p(-15,-21.25,25.28),1.68,0xf6c07d);
  // The lower restaurant, timber boardwalk and dining terraces over the water.
  block(s,0x7c5344,-4,23.87,1.18,52,5.42,.62,true);
  for(const [a,b] of [[-30,-22.2],[-13.8,-8.2],[.2,5.8],[14.2,22]]){
    wall(s,steel,a,26.54,b,26.54,2.74,2.83);
    for(const x of [a,b]){
      col(s,shade,x,26.52,.05,1.26,.21,.21,5);
      col(s,steel,x,26.54,1.81,.99,.075,.075,4);
    }
  }
  for(let i=-1;i<=1;i++){
    const x=i*14-4;
    block(s,timber,x,28.21,1.21,8.4,3.26,.68,true);
    wall(s,steel,x-4.16,29.85,x+4.16,29.85,2.81,2.9);
    col(s,steel,x,29.84,1.89,1,.076,.076,4);
    col(l,light,x,29.84,2.9,.21,.123,.113,5);
    shoreLights.push(p(x,29.84,2.79));
    for(const side of [-1,1]){
      const u=x+4.16*side,v=x+1.96*side;
      col(s,shade,u,29.72,.03,1.61,.23,.22,6);
      col(s,steel,u,29.84,1.89,1,.076,.076,4);
      wall(s,steel,u,26.54,u,29.85,2.81,2.9);
      umbrella(s,p,v,27.45,1.89,1.76);
      block(s,stone,v,27.45,1.89,1.24,.96,.66);
      for(const d of [-1,1]){
        block(s,0x674636,v+d*1.02,27.45,1.89,.48,.69,.43);
        wall(s,0x906c54,v+d*1.26,27.12,v+d*1.26,27.78,2.33,2.73);
      }
      planter(s,p,x+side*3.33,24.08,1.81,.73);
    }
  }
  // Lantern roof terrace, pool with a raised glass edge and shallow end.
  plane(s,0x594e40,0,0,26.52,62.3,40.6);
  block(s,stone,0,-2,26.53,29,14,.46);
  plane(g,0x2da8c3,0,-2,27.02,28.21,13.28);
  plane(g,0x64c2ca,0,-10.28,26.68,28,2.4);
  for(let i=0;i<7;i++){
    const x=i*4-12;
    plane(s,0xd0dad3,x,-10.23,26.8,2.25,.91);
    plane(l,0x9df6ff,x,-8.3,27.08,.6,.15);
    for(const z of [-12.1,7.72]){
      if(z<0&&i%2===0)continue;
      block(s,i%2?stone:limestone,x,z,26.58,2.04,.83,.39);
      block(s,timber,x-1,z,26.64,.23,.85,.58);
    }
  }
  for(const side of [-1,1]){
    const x=side*23.43;
    block(g,0x416575,x,-6.12,26.55,11.4,25.5,3.91);
    block(s,0xb5c8c7,x,-6.12,30.46,12,26,.36);
    for(let i=0;i<4;i++)wall(s,limestone,x-5.1+3.4*i,6.72,x-4.94+3.4*i,6.72,26.57,30.5);
    block(g,0x446873,x,12.1,26.55,11.1,10.7,3.12);
    block(s,0x9db2b6,x,12.1,29.67,11.44,11.2,.48);
    for(const v of [-19,18.84])block(s,0x3e6537,side*15,v,26.61,28,1.51,.72);
    // The ribs on these frosted roof panels are filtered in the material.
    for(const v of [-6.12,12.1]){
      const y=v<0?30.96:30.28,d=v<0?26:11;
      for(const i of [-1,1])wall(l,light,x-5.76,v+i*(d*.5+.09),x+5.76,v+i*(d*.5+.09),y-.36,y-.25);
    }
    for(const v of [-15,-6,3,13])planter(s,p,side*30.47,v,26.53,.83+.27*noise(v));
    for(const u of [3.6,10.3,15.5]){
      planter(s,p,side*u,-16.35,26.58,1.03+.16*noise(u));
      planter(s,p,side*u,17.49,26.56,.86);
    }
    for(let i=0;i<3;i++){
      const u=side*(4.6+i*4.61);
      block(s,timber,u,10.53,26.6,3,.62,.44);
      plane(s,stone,u,10.53,27.09,2.96,.58);
    }
    for(const j of [1,2])palm(s,p,side*j*6.8,-15,26.63,2.86,2.52);
    // Lantern's planted edge and lounge seats stand between the pool and
    // the river. Keep the water and the glasshouses clear of the canopies.
    for(const j of [0,1,2,3,4]){
      const x=side*(1.5+3.28*j);
      planter(s,p,x,18.69,27.29,.91+.28*noise(x));
      if(j<3)planter(s,p,x,-18.84,27.35,1.08+.19*noise(7+x));
    }
    for(const j of [0,1,2]){
      const u=side*(2.25+5.08*j);
      block(s,0x41483d,u,15.55,26.53,3.21,.97,.56);
      plane(s,stone,u,15.56,27.12,3.1,.87);
      wall(s,0xbcbcaa,u-1.59,16.09,u+1.59,16.09,27.02,27.59);
      for(const dx of [-1.48,1.48])col(l,light,u+dx,14.4,26.58,.96,.146,.153,5);
    }
    for(const j of [1,2,3]){
      const x=side*j*4.68;
      for(const a of [-1,1])for(const b of [-1,1])col(s,shade,x+1.64*a,13.64+1.46*b,26.6,2.57,.061,.061,4);
      block(s,shade,x,13.64,29.16,3.61,3.34,.13);
      plane(s,0x9ab1ad,x,13.64,29.33,3.28,3.12);
      wall(l,light,x-1.44,15.18,x+1.44,15.18,29.01,29.15);
    }
    block(s,0x456840,side*30,0,26.6,1,36,.66);
    for(const v of [-15,-4,7,15])col(l,light,side*31.2,v,26.55,1,.105);
  }
}

// An arched opening in a wall. The voussoirs and recess are shaped by
// geometry, so the pilasters remain separate against the interior glass.
function arcade({solid:s,windows:g,lamps:l},p,count,span,y,top) {
  const {block,wall}=tools(p);
  const step=span/count, r=.43*step;
  for(let i=0;i<count;i++){
    const mid=step*(i+.5)-span*.5;
    const at=(j,depth,delta=0)=>{
      const a=PI*j/8;
      return p(mid+(r+delta)*cos(a),depth,y+(r+delta)*sin(a));
    };
    for(let j=0;j<8;j++){
      const a=at(j,0),b=at(j+1,0);
      s.quad(stone,a,b,at(j+1,-.65),at(j,-.65));
      s.quad(limestone,a,b,b.clone().setY(top),a.clone().setY(top));
      s.quad(enamel,at(j,.08),at(j+1,.08),at(j+1,.08,.18),at(j,.08,.18));
    }
    wall(g,0x23434a,mid-r,-1.46,mid+r,-1.46,1.6,top-.1);
    wall(s,brass,mid-.094,-1.28,mid+.094,-1.28,1.9,y+r);
    wall(l,light,mid-r,-1.34,mid+r,-1.34,y-.13,y+.06);
  }
  for(let i=0;i<=count;i++){
    const x=step*i-span*.5;
    block(s,limestone,x,-.35,1.67,.14*step,.71,top-1.67);
    block(s,stone,x,-.35,1.65,.21*step,.93,.85);
    block(s,stone,x,-.35,y-.15,.2*step,1,.32);
  }
}

// A low timber landing on piles, with a diagonal steel pair between bents.
// The axis follows the surveyed quay edge. Positive v faces the water.
function landing({solid:s,lamps:l,shoreLights},p,span,bays){
  const {block,wall,col}=tools(p);
  block(s,0x645c50,0,-1.77,1.26,span,3.76,.35,true);
  block(s,0xab9172,0,-1.77,1.61,span,3.76,.18);
  wall(s,steel,-span/2,.18,span/2,.18,2.72,2.8);
  wall(l,light,-span/2,.14,span/2,.14,1.51,1.64);
  for(let i=0;i<=bays;i++){
    const a=span*(i/bays-.5),b=a+span/bays;
    col(s,0xcccbc1,a,.04,.02,1.56,.31,.34,5);
    col(s,steel,a,.18,1.8,.99,.077,.077,4);
    if(!(i%3)){
      col(l,0xffcf8c,a,.18,2.79,.21,.123,.113,5);
      shoreLights.push(p(a,.18,2.68));
    }
    if(i===bays)break;
    s.rod(0xb2b3ab,p(a,.12,.11),p(b,.12,1.34),.105,.105,4);
    s.rod(0xadb5ac,p(a,-.14,1.34),p(b,-.14,.11),.105,.105,4);
    if(i%2)block(s,0x354646,a+.7,-.48,1.79,.42,.51,.36);
  }
}

function cliffordPier(o) {
  const {solid:s,windows:g,lamps:l,sign}=o;
  const p=frame(-665.8,7.59,.0508);
  const {block,plane,wall,col}=tools(p);
  block(s,0x514d42,3.1,0,.16,79.9,30.3,1.18);
  block(s,0xbba68b,3.1,0,1.34,80.3,30.62,.47);
  block(s,0xd8cdb4,-35,0,1.81,12,27,5.34);
  block(g,0x3d6876,-35,19,1.82,15.3,11,5.39);
  block(s,0xc3c3b9,-35,19,7.21,15.93,11.67,.44);
  block(g,glass,-14,0,1.84,35,16.15,5.32);
  const front=(u,v,h)=>p(33.3+v,-u,h);
  arcade(o,front,4,20,4.92,7.49);
  for(const a of [-1,1]){
    arcade(o,(u,v,h)=>p(a*u,a*(10.2+v),h),12,66,4.72,7.49);
    const ridge=p(33.3*a,0,11.98);
    s.tri(limestone,p(33.3*a,-10.82,7.49),ridge,p(33.3*a,10.82,7.49));
    s.quad(a<0?0xc95240:0xa8382a,p(-34,0,12.08),p(34,0,12.08),
      p(34,a*10.86,7.54),p(-34,a*10.86,7.54));
    if(a>0)s.rod(0xd9806b,p(-34,0,12.1),p(34,0,12.1),.18);
    wall(s,enamel,-34,a*10.88,34,a*10.88,7.36,7.7);
    wall(l,light,-33.5,a*10.38,33.5,a*10.38,7.15,7.35);
    s.rod(enamel,p(34.02,0,12.1),p(34.02,a*10.9,7.54),.19,.19,4);
    for(let i=0;i<11;i++){
      const x=i*6.7-32.6;
      col(s,shade,x,a*15.36,.08,1.91,.26,.27,5);
      if(i%2)umbrella(s,p,x,a*13.2,1.86,1.52);
    }
  }
  for(let i=-5;i<=5;i++) {
    const z=i*.64;
    wall(g,0x243539,33.41,z-.235,33.41,z+.235,8.52,9.85-.037*z*z*3.2);
  }
  sign('CLIFFORD PIER',p(33.55,5,7.97),p(33.55,-5,7.97),.88,0x51392d);
  for(let i=-3;i<=3;i++){
    col(s,shade,43.21,i*4.92,.02,2.13,.31,.29,6);
    block(s,steel,42.5,i*4.92,1.87,.14,.14,1.1);
    if(i%2)umbrella(s,p,37,i*4.1,1.86,1.97);
  }
  for(let i=0;i<14;i++){
    const u=i*5.82-32;
    for(const side of [-1,1]){
      col(s,0xede8dd,u,side*15.51,.03,1.48,.24,.27,5);
      col(s,steel,u,side*15.32,1.8,1.11,.075,.075,4);
      if(i%3===0)planter(s,p,u,side*11.71,1.82,.78);
    }
  }
  for(const a of [-1,1])wall(s,steel,-33.5,a*15.32,42.5,a*15.32,2.88,2.98);
  wall(s,steel,42.5,-14.8,42.5,14.8,2.91,3.04);
  // Glazed lobby linking the former landing pier with the modern hotel.
  block(g,0x567885,-14,40.35,1.8,15.92,31,5.64);
  block(s,stone,-14,40.35,7.44,16.5,31.1,.37);
  for(let i=0;i<7;i++)plane(g,0x749499,-14,27.2+i*4.28,7.88,14.8,3.44);
  landing(o,(u,v,h)=>p(23.1-u,-24.15-v,h),47.8,11);
  landing(o,(u,v,h)=>p(47.31+v,1.7-u,h),42.98,10);
  // Café tables and planted edges break up the long, low pier silhouette.
  for(let i=0;i<9;i++){
    const x=2.9+i*5;
    block(s,0x62665c,x,-17.86,.42,4.91,5.21,.91);
    block(s,0xbeb296,x,-17.86,1.33,4.95,5.26,.41);
    if(i%3===1){
      planter(s,p,x,-18.96,1.78,.93);
      block(s,0x674d39,x,-17.1,1.74,3.27,.61,.48);
    }else{
      umbrella(s,p,x,-17.86,1.76,2.04);
      block(s,stone,x,-17.86,1.75,1.16,1.16,.71);
    }
  }
}

function customsHouse(o) {
  const {solid:s,windows:g,lamps:l,sign}=o;
  const p=frame(-671.92,162.73,.051);
  const {block,wall,col,plane,disc}=tools(p);
  // A U-shaped waterside restaurant and the octagonal lookout.
  block(s,shade,-1.1,0,.14,61.36,23.16,1.14);
  block(s,limestone,-1.1,0,1.28,61.56,23.3,.47);
  block(g,deep,-14.1,0,1.75,28,16,6.84);
  block(g,glass,11.3,-1,1.75,22.8,14,3.52);
  for(const a of [-1,1]){
    const x=a>0?24.43:-17.36;
    block(g,0x385662,x,-22.1,1.71,9.48,31,4.02);
    block(s,limestone,x,-22.1,5.73,9.9,31.68,.62);
    for(let i=0;i<7;i++)col(s,enamel,x+4.65,-35+i*4.36,1.77,3.99,.21,.19,4);
    for(let i=0;i<10;i++){
      const u=i*5.88-28;
      col(s,limestone,u,a*11.7,0,1.85,.32,.32,5);
      if(a>0)umbrella(s,p,u,9.79,1.77,1.67);
    }
  }
  for(const h of [5.07,8.32]){
    block(s,enamel,-14,0,h,29.49,17.56,.79);
    wall(l,light,-28,8.46,.3,8.46,h-.32,h-.06);
    for(let i=0;i<=8;i++)block(s,enamel,-28+i*3.47,8.12,h-3.24,.28,.31,3.3);
  }
  block(s,enamel,11.4,-1,5.27,23.7,15.44,.55);
  plane(s,0x466344,11,-1,5.87,22,13.9);
  for(const x of [1.76,6.6,12.17,19.1]){
    for(const z of [-6.6,4.57])planter(s,p,x,z,5.93,.75);
    umbrella(s,p,x-.68,.27,5.93,1.97);
  }
  for(let j=0;j<6;j++)planter(s,p,27,-9-j*4.7,1.81,.82);
  sign('CUSTOMS HOUSE',p(-25,8.84,8.68),p(-11,8.84,8.68),.91,0x47362b);
  for(let i=0;i<4;i++)block(s,0xaab6b9,-24+i*6.42,1,9.12,2.77,6,.45);
  const x=26.9,z=4.8;
  col(s,enamel,x,z,1.73,13.84,1.49,1.47);
  for(const d of [-1,1])wall(g,deep,x+d*1.48,z-.33,x+d*1.48,z+.33,3.2,14.82);
  for(const [r,b,h,c,m] of [[1.56,15.57,.92,enamel,3.77],[3.78,16.49,.38,enamel,3.78],
    [3.59,16.87,2.75,glass,4.12],[4.31,19.62,.43,enamel,4.31]]){
    col(c===glass?g:s,c,x,z,b,h,r,m);
  }
  for(let i=0;i<8;i++){
    const a=i*tau/8;
    s.rod(enamel,p(x+3.62*cos(a),z+3.62*sin(a),16.8),p(x+4.22*cos(a),z+4.22*sin(a),19.7),.12);
  }
  disc(s,enamel,x,z,20.06,4.31,8);
  col(s,enamel,x,z,20.06,2.93,.097);
  landing(o,(u,v,h)=>p(u-.46,15.67+v,h),61.6,14);
  landing(o,(u,v,h)=>p(35.16+v,-12.74-u,h),52.9,12);
  block(s,0xac997f,30.41,-11.83,.25,2.31,53.08,1.47);
  for(let i=0;i<8;i++){
    const z=9-i*6.1;
    if(i%3===0)planter(s,p,32.6,z,1.79,.87);
    else umbrella(s,p,31.81,z,1.8,1.47);
    const u=31.8;
    block(s,0x966f55,u,z-2.78,1.8,1.43,2.47,.69);
    plane(s,0xddcbb1,u,z-2.78,2.54,1.48,2.52);
    for(const dx of [-1.11,1.11]){
      block(s,0x493833,u+dx,z-2.78,1.8,.56,2.18,.45);
      wall(s,0x806252,u+1.28*dx,z-3.84,u+1.28*dx,z-1.72,2.25,2.82);
    }
    col(l,0xffda9a,u,z-2.78,2.56,.37,.16,.148,5);
    if(i>=3)wall(l,0xffc887,29.28,z+.1,29.28,z-3.98,5.35,5.63);
  }
  // Warm street-facing shopfronts sheltered below the white roof.
  for(let i=0;i<9;i++){
    const x=-26.08+i*5.91;
    block(s,0x855345,x,10.67,1.77,.65,.45,.58);
    block(s,0x7f5847,x,9.58,1.77,1.28,.92,.66);
    block(s,0x9e8065,x,13.59,1.8,3.41,1.31,.67);
    for(const side of [-1,1])block(s,0x77634f,x,13.59+side*1.09,1.8,2.94,.58,.49);
    col(l,0xffc887,x,13.59,2.5,.37,.18,.15,5);
    if(i%3===2)planter(s,p,x-2.42,10.27,1.76,.79);
    if(i<5)wall(l,0xffce8f,x-1.93,8.19,x+2.14,8.19,4.49,4.83);
    else if(i<8)wall(l,0xffce8f,x-1.93,6.14,x+2.14,6.14,4.49,4.83);
  }
  for(const u of [-26.54,-15.19,-3.8]){
    palm(s,p,u,6.42,9.17,2.98,2.56);
    block(s,0x395a34,u,6.42,9.12,2.62,1.28,.61);
  }
}

function rotunda({solid:s,windows:g,lamps:l},monti) {
  const [x,z]=monti?[-612.53,-74.66]:[-719.15,57.5];
  const p=frame(x,z,.05,monti?1:1.3),{col,disc,block}=tools(p);
  if(monti){
    block(s,0x847264,-23,0,1.13,25.6,5,.77,true);
    for(const v of [-2.32,2.32])block(s,steel,-23,v,2.79,25.6,.14,.14);
    for(let j=0;j<4;j++)for(const k of [-1,1])col(s,steel,-14-j*6,k*2.31,.1,2.69,.121);
  }
  const rings=monti?[[0,12.1],[1.84,12.53],[2.05,12.45],[5.25,11.46],[7.7,9.74],[9.52,7.28],[9.8,7.14]]:
    [[0,6.17],[20.29,6.17],[21.55,12.81],[22.17,12.89],[22.89,15.21],[25.26,16],[27.32,15.33],[27.86,15.8],[28.36,12.23]];
  const point=(i,r,h)=>p(r*cos(i*tau/28),r*sin(i*tau/28),h);
  for(let j=1;j<rings.length;j++){
    const [lo,r]=rings[j-1],[hi,R]=rings[j];
    const glazed=monti?j>=3&&j<=5:j===4||j===5||j===6;
    const o=glazed?g:j===2?l:s;
    for(let i=0;i<28;i++){
      const c=glazed?(monti?0x325260:0x334755):j===2?light:monti?shade:j===1?0x69767e:enamel;
      o.quad(c,point(i,r,lo),point(i+1,r,lo),point(i+1,R,hi),point(i,R,hi));
      if(glazed||(!monti&&j===1)){
        const width=j===1?.19:.061;
        s.quad(monti?steel:j===1?0xb1b3aa:enamel,point(i,r+.12,lo),point(i+width,r+.12,lo),
          point(i+width,R+.12,hi),point(i,R+.12,hi));
      }
    }
  }
  if(monti){
    disc(s,shade,0,0,9.82,7.18,28);
    disc(s,timber,0,0,9.9,5.98);
    for(let i=-1;i<=1;i++)umbrella(s,p,3*i,1,9.91,1.17);
  }else{
    disc(s,stone,0,0,28.37,12.23,28);
    col(s,limestone,0,0,28.38,1.98,6.46,6.27,20);disc(s,enamel,0,0,30.36,6.27,20);
  }
}

// The riverfront post office lost its entire front wing when the original
// outer way was reduced to two building parts. Restore the projecting bays,
// colonnade and roof instead of cladding the surviving rear block.
function postOffice({solid:s,windows:g,lamps:l,sign}) {
  const p=frame(-695.8,-246.1,-.021,1.21);
  const {wall,block,plane,col}=tools(p);
  const grey=0xc1bfb6;
  // Plan of the rear wing follows the bend of the Singapore River.
  const outline=[[-4,-50],[-29,-50],[-57,-13],[-58,4],[-38,49],[-4,49]];
  const top=p(-26,0,27.64);
  for(let i=1;i<outline.length;i++){
    const [x,z]=outline[i-1],[u,v]=outline[i];
    const at=(t,y,r=0)=>p(lerp(x,u,t)+r*(z-v),lerp(z,v,t)+r*(u-x),y);
    wall(s,stone,x,z,u,v,0,27.64);
    s.tri(0xb9b9ae,top,p(x,z,27.64),p(u,v,27.64));
    const span=Math.hypot(u-x,v-z);
    const n=Math.ceil(span/4);
    for(let j=0;j<n;j++){
      const a=(j+.16)/n,b=(j+.84)/n;
      for(const y of [3.1,8.6,14.1,21.44]){
        g.quad(deep,at(a,y,.16/span),at(b,y,.16/span),at(b,y+3.56,.16/span),at(a,y+3.56,.16/span));
      }
    }
    for(const y of [6.5,19.2,25.36,26.31]){
      s.quad(limestone,at(0,y,.66/span),at(1,y,.66/span),at(1,y+.67,.66/span),at(0,y+.67,.66/span));
    }
  }
  block(s,grey,-9,0,.04,15.5,100,28.9);
  block(g,deep,-1.54,0,.12,.73,91.4,19.94);
  // Stepped rusticated base, Doric gallery, projecting stone entablature.
  for(const [y,w,h,c] of [[.11,6.2,1.31,grey],[5.41,4.42,.81,grey],[6.23,4.76,.49,stone],
    [18.74,5.38,1.06,stone],[19.81,5.93,.47,limestone],[20.3,4.76,1.91,grey],
    [22.24,5.6,.55,stone],[22.83,6.36,.49,enamel]]){
    block(s,c,.07,0,y,w,95,h,y>6);
  }
  const n=16,span=85.92;
  for(let i=0;i<=n;i++){
    const z=(i/n-.5)*span;
    block(s,grey,.45,z,1.42,3.74,1.92,4.01);
    block(s,limestone,1.09,z,6.72,2,2.01,.75);
    col(s,stone,1.09,z,7.45,10.35,.87,.74,10);
    col(s,limestone,1.09,z,17.79,.49,.79,1.1,8);
    block(s,stone,1.09,z,18.26,2.26,2.26,.49);
    if(i===n)break;
    const t=z+span*.5/n;
    for(let j=0;j<3;j++){
      const start=7.25+3.71*j;
      wall(s,stone,-.88,z,-.88,z+5.37,start,start+.69);
      wall(s,stone,-.83,t-.13,-.83,t+.13,start+.69,start+3.67);
      wall(l,light,-.7,z+.84,-.7,z+4.5,start+.76,start+1);
    }
    block(s,0x485a38,1.85,t,6.77,1.07,2.52,.59);
    wall(s,0xa69b82,2.51,t-.92,2.51,t+.92,20.79,21.64);
    block(l,0xffc771,2.05,z,7.54,.16,.78,.28);
  }
  // Red tiled mansard wraps the upper storey, with inset dormers in each bay.
  block(s,stone,-3.82,0,23.33,10.62,87.6,3.49);
  s.quad(red,p(1.97,-45,26.24),p(1.97,45,26.24),p(-4.3,45,30.67),p(-4.3,-45,30.67));
  for(let i=0;i<n;i++){
    const z=span*((i+.5)/n-.5);
    wall(g,0x416271,1.55,z-1.65,1.55,z+1.65,23.77,25.98);
    block(s,limestone,-1.71,z,27.34,2.7,2.63,1.98);
    wall(g,deep,-.29,z-1.04,-.29,z+1.04,27.53,29.04);
    wall(s,stone,-.21,z-.08,-.21,z+.08,27.53,29.04);
    plane(s,0x965445,-2.06,z,29.4,3.96,2.87);
  }
  // A pair of terminal pavilions and the palms outside the porte cochère.
  for(const a of [-1,1]){
    const z=50*a;
    block(s,grey,-11,z,.1,22.9,13.9,23.5);
    block(s,stone,-11,z,23.61,23.68,14.47,.81);
    block(s,limestone,-12,z,24.43,19.72,12.86,2.27);
    block(s,grey,-6.72,z,26.73,8.24,10.24,2.33);
    block(s,steel,-6.72,z,29.08,8.97,10.91,.37);
    for(let j=-1;j<=1;j++)for(const y of [2.1,8.47,14,19.33]){
      wall(g,deep,.53,z+3.27*j-1.17,.53,z+3.27*j+1.17,y,y+3.3);
      block(s,limestone,.62,z+3.27*j,y+3.3,.78,2.71,.3);
    }
    for(let j=-2;j<=2;j++){
      const t=-11+j*4;
      col(s,stone,t,57.31*a,5.7,14,.72,.68,8);
      wall(g,0x4f6166,t-1.18,a*57,t+1.18,a*57,7.94,18.49);
    }
    for(let i=0;i<5;i++)palm(s,p,10.7+noise(i)*1.2,a*(16.8+i*9.28),.4,9.7+1.9*noise(i+71),4.3);
  }
  block(s,limestone,-14,0,28.95,19.56,87.95,4.77);
  block(s,enamel,-14,0,33.72,20.17,88.33,.64);
  for(let i=-10;i<=10;i++){
    const z=i*4;
    wall(g,0x45626a,-4.12,z-1.14,-4.12,z+1.14,30.93,32.83);
    wall(s,stone,-4.04,z-.074,-4.04,z+.074,30.93,32.83);
  }
  block(g,deep,-10,0,34.48,10.84,18.84,2.71);
  for(let i=-1;i<=1;i++) {
    const z=i*6;
    const peak=p(-10,z,39.14);
    for(const a of [-1,1]){
      s.tri(enamel,p(-15.62,z+3*a,37.21),p(-4.38,z+3*a,37.21),peak);
      s.tri(stone,p(-10+5.62*a,z+3,37.21),p(-10+5.62*a,z-3,37.21),peak);
    }
  }
  sign('THE FULLERTON HOTEL',p(-3.67,16.84,33.74),p(-3.67,-16.84,33.74),2.24,0x6c4829);
  for(const a of [-1,1]){
    s.quad(limestone,p(2.8,0,6.38),p(16.4,0,6.38),p(16.4,11.35*a,4.2),p(2.8,11.35*a,4.2));
    for(const d of [5,14])col(s,stone,d,10.55*a,.06,4.33,.15);
  }
}

// One Fullerton: long terraces, a rounded glass gallery and separate
// shallow roof vaults running down to Merlion Park.
function oneFullerton({solid:s,windows:g,lamps:l}) {
  const p=frame(-614.6,-197.8,.346);
  const {block,wall,plane,col}=tools(p);
  for(const [a,b] of [[-85,-31],[-30,-2],[-1,26],[27,54],[55,85]]){
    const depth=b-a,mid=(a+b)/2;
    const outline=(i,y,k=1)=>{
      const t=tau*i/24;
      const r=u=>Math.sign(u)*Math.pow(Math.abs(u),.51);
      const x=r(cos(t));
      return p(13.91*x*k,mid+depth*.49*r(sin(t))*k,y);
    };
    for(let i=0;i<24;i++){
      const sheet=(out,c,lo,hi,k,f)=>out.quad(c,outline(i,lo,k),outline(i+1,lo,k),outline(i+1,hi,f),outline(i,hi,f));
      sheet(g,i%3===0?0x32525d:0x385e67,.56,9.82,.87,.93);
      for(const y of [1.25,4.72,9.67]){
        sheet(s,limestone,y,y+.47,1,1);
        sheet(s,steel,y+.49,y+.53,1,.86);
        if(y>4)sheet(l,light,y-.21,y,.98,.98);
      }
      const roof=k=>outline(k,10.3+.91*(1-Math.abs(cos(tau*k/24))),1.025);
      s.tri(0xa7afb2,roof(i),roof(i+1),p(-2,mid,12.72));
      if(i%2===0)s.rod(0x9aa6ac,roof(i).addScaledVector(T.Object3D.DEFAULT_UP,.1),p(-2,mid,12.85),.079);
      s.rod(steel,outline(i,1.1,.94),outline(i,9.72,.95),.093);
    }
    for(let z=a+4;z<b-2;z+=4.24){
      col(s,stone,13.11,z,1.38,8.48,.18,.18,5);
      if(z<-40||z>55)umbrella(s,p,16,z,1.35,1.74);
    }
  }
  block(g,0x4d7982,-1,-50,11.36,11.9,27.75,3.32);
  plane(s,enamel,-1,-50,14.78,12.23,28.1);
  for(let i=0;i<10;i++)wall(s,stone,5.25,-63+i*2.77,5.25,-62.81+i*2.77,11.56,14.78);
}

// The bay-facing roof names are part of the architecture. A single local
// atlas makes them disappear naturally with distance. No remote fonts and
// no screen-space labels that follow the player.
function lettering(items) {
  if(!items.length || !globalThis.document?.createElement)return;
  const canvas=document.createElement('canvas'), w=1024, h=64;
  canvas.width=w;canvas.height=h*items.length;
  const context=canvas.getContext('2d');
  if(!context?.fillText || !context.measureText('A')?.width)return;
  const letters=new Faces(true);
  for(const [i,[name,a,b,height,tint]] of items.entries()){
    const font=name.includes('FULLERTON HOTEL')?'Georgia, serif':'Arial, sans-serif';
    context.fillStyle='#fff';context.textAlign='center';context.textBaseline='middle';
    context.font='bold 59px '+font;
    const px=Math.min(w-14,Math.ceil(context.measureText(name).width)+6);
    context.fillText(name,w*.5,i*h+h*.5,px-4);
    const offset=height*.5;
    letters.quad(tint,a.clone().setY(a.y-offset),b.clone().setY(b.y-offset),
      b.clone().setY(b.y+offset),a.clone().setY(a.y+offset),
      .5-px*.5/w,1-(i+1)/items.length,.5+px*.5/w,1-i/items.length);
  }
  const map=new T.CanvasTexture(canvas);
  map.name='Marina Bay · cornice lettering';
  map.minFilter=T.LinearMipmapLinearFilter;
  const mat=new T.MeshBasicMaterial({map,vertexColors:true,transparent:true,depthWrite:false});
  return letters.mesh(mat,'Fullerton · signs');
}

// The compact map dropped the common 16 m shopping podium as a duplicate
// of the two shafts above it. Its surveyed perimeter is OSM way 171999336.
function rafflesPodium({solid:s,windows:g,lamps:l,sign},field){
  const plan=[-804.2,56.3,-806.9,39,-865.9,49,-866.5,42,-869.9,6.5,-825.8,-1.4,
    -803.3,-5.5,-802.3,-2.1,-782,-8.8,-766.6,-14.4,-764.9,-9.1,-763.8,-6.1,
    -755.7,19,-747.2,45.2,-773.7,50.5,-785.6,52.8,-795.8,54.7];
  field.addPolygon(plan,16);
  const ring=[];
  for(let i=0;i<plan.length;i+=2)ring.push(new T.Vector2(plan[i],-plan[i+1]));
  const cover=ring.map(({x,y})=>world(x,y,15.97));
  for(const [i,j,k] of T.ShapeUtils.triangulateShape(ring,[]))s.tri(0x6d7779,cover[i],cover[j],cover[k]);
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length],dx=b.x-a.x,dz=b.y-a.y;
    const len=a.distanceTo(b);
    const at=(t,y,d=0)=>world(a.x+dx*t-dz*d/len,a.y+dz*t+dx*d/len,y);
    const strip=(batch,tint,y,h,d)=>batch.quad(tint,at(0,y,d),at(1,y,d),at(1,y+h,d),at(0,y+h,d));
    strip(g,0x283f49,0,16,0);
    strip(s,0x646d6b,0,1.19,.22);
    for(const y of [5.42,10.22,15.02]){
      strip(s,0x99abad,y,.86,.26);
      strip(l,light,y-.17,.16,.29);
    }
    const n=Math.max(1,Math.floor(len/6.2));
    for(let j=0;j<n;j++){
      const u=(j+.46)/n;
      s.quad(0xb8b9af,at(u,0,.34),at(u+.37/len,0,.34),at(u+.37/len,16,.34),at(u,16,.34));
    }
    if(i===12)sign('CIMB PLAZA',at(.14,13,.48),at(.86,13,.48),2.25,enamel);
  }
}

// Each upper outline is tied to its corresponding footprint in the city.
// The source survey only contains the water tower lantern and the rear
// part of the post office. Fill those gaps before planting or flying.
export function* quayLayers(group,sections,buildings,field,grain,px) {
  const solid=new Faces(),windows=new Faces(),lamps=new Faces(),names=[];
  const parts={solid,windows,lamps,shoreLights:[],sign:(...entry)=>names.push(entry)};
  if(sections.has('hotel')){
    field.addPolygon([-693,-109.7,-630.4,-112.9,-628.2,-69.8,-690.7,-66.7],30.9);
    field.addPolygon([-688,-117,-637,-119,-637,-110,-688,-108],4);
    bayHotel(parts);
  }
  if(sections.has('pier')){
    field.addPolygon([-700,-16.1,-633,-19.4,-632,1,-698.5,4.3],12.1);
    field.addPolygon([-665,16.3,-617.8,13.9,-619,-33.4,-623.3,-33.3,-621,6,-665,9.2],4.4);
    field.addPolygon([-689,-61,-674,-62,-673,-32,-688,-31],8);
    cliffordPier(parts);
  }
  if(sections.has('customs')){
    field.addPolygon([-702,-171,-644,-174,-643,-154,-701,-151],13);
    field.addPolygon([-692,-123,-682,-124,-683,-156,-693,-155],6.35);
    field.addPolygon([-651,-126,-641,-126,-642,-158,-652,-157],6.35);
    field.addDisc(-645,-167.5,4.35,21);customsHouse(parts);
  }
  if(sections.has('tower')){
    field.addDisc(-719.15,-57.5,6.55,39.5);
    field.addPolygon([-735,-58,-731,-69,-719,-74,-708,-69,-703,-57,-708,-46,-720,-42,-731,-47],37,26);
    rotunda(parts,false);
  }
  if(sections.has('monti')){
    field.addDisc(-612.53,74.66,12.65,10.4);
    rotunda(parts,true);
  }
  yield;
  if(sections.has('post')){
    field.addPolygon([-755,246,-755,260,-726,306,-697,303,-692,292,-691,202,
      -694,189,-723,184,-734,198],35.7);
    field.addPolygon([-722,292,-699,292,-697,203,-719,203],41.6);
    field.addPolygon([-713,256,-698,256,-698,236,-713,236],47.4);
    postOffice(parts);
  }
  if(sections.has('mall'))oneFullerton(parts);
  if(buildings.some(b=>b.site==='hitachi')&&!buildings.some(b=>b.n==='CIMB Plaza')){
    rafflesPodium(parts,field);
  }
  towerDetails(parts,buildings,field);
  if(!solid.position.length)return;
  yield;
  const dusk={value:0};
  const material=(roughness,metalness)=>new T.MeshStandardMaterial({
    vertexColors:true,side:T.DoubleSide,roughness,metalness
  });
  const masonry=solid.mesh(material(.84,.02),'Fullerton · stone');
  const curtain=windows.mesh(material(.27,.21),'Fullerton · glazing');
  const glow=lamps.mesh(new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true}),'Fullerton · lights');
  glow.userData.shoreLights=parts.shoreLights;
  const signs=lettering(names);
  yield;
  quayFinishes(masonry,curtain,glow,grain,dusk,px);
  group.add(masonry,curtain,glow);
  if(signs)group.add(signs);
  return night=>{
    dusk.value=+night;
    masonry.material.color.set(night?0xa5a9c3:0xfffdf8);
    curtain.material.color.set(night?0x647897:0xffffff);
    glow.material.color.set(night?0xffffff:0x86735c);
    if(signs)signs.material.color.setScalar(night?1.8:.87);
  };
}

// Keppel's aerial photograph shows two banks of panels around an open
// service spine. Follow the taper and slope of Ocean Financial Centre.
// The frame, cells and trusses share the existing stone draw call.
function solarCrown(s,b) {
  function point(u,v,lift=0) {
    const x=-832+(2*u+v)/Math.sqrt(5),z=100+(2*v-u)/Math.sqrt(5);
    return world(x,z,roofHeight(b,x,z)+lift);
  }
  const rail=0xd2d9d6,cell=0x293955;
  const width=u=>Math.min(13.4,13.4-.26*Math.max(u,0));
  for(const sign of [-1,1]){
    const at=(u,t,lift)=>point(u,sign*lerp(3,width(u),t),lift);
    for(let i=0;i<14;i++){
      const a=-27+4*i,d=a+3.6;
      for(const t of [0,1]){
        s.rod(rail,at(a,t,-6),at(a,t,1.15),.17);
        s.rod(rail,at(a,t,1.15),at(a+4,t,1.15),.15);
      }
      s.rod(steel,at(a,0,-3),at(a+4,0,1),.19);
      s.rod(rail,at(a,0,1.08),at(a,1,1.08),.17);
      for(let j=0;j<3;j++){
        const t=j/3,q=t+.318;
        s.quad(j===1?0x364561:cell,at(a,t,1.24),at(d,t,.91),at(d,q,.91),at(a,q,1.24));
      }
    }
  }
  for(let i=0;i<12;i++){
    const a=-26+i*4;
    s.rod(steel,point(a,-1.4,.33),point(a+4,1.4,.33),.2);
    s.rod(steel,point(a,1.4,.33),point(a+4,-1.4,.33),.2);
  }
}

// Parapets and corner returns above the curtains. The inclined coping is
// sampled with the very same function as the glass and the collision field.
function towerDetails({solid:s,windows:g,lamps:l,sign},buildings,field) {
  const shared=new Set();
  for(const b of buildings) {
    if(!b.site||b.civic)continue;
    const {site,p,h,n}=b;
    // The overlapping tiers already have a joint and a recessed lantern
    // in the curtain wall. Skip the inner copings on their shared roof.
    if(site==='capital')continue;
    const sail=site==='sail', finance=site==='centre', ocean=site==='ocean';
    const rise=site==='spring'||site==='garden';
    const stoneFrame=site==='raffles'||site==='uob'||site==='china';
    const main=site==='oue'||site==='union'||site==='quay';
    const finish=stoneFrame?0xdcdcd3:sail?0xc9d2d4:finance?0x456477:rise?0x939995:0x71868c;
    for(let i=0;i<p.length;i+=2){
      const j=(i+2)%p.length;
      const x=p[i],z=-p[i+1],dx=p[j]-x,dz=-p[j+1]-z;
      const len=Math.hypot(dx,dz);
      if(len<2)continue;
      // Adjacent parts at the same height can share a coping. Never lay
      // the same thin strip over itself in the opposite direction.
      const ends=[p[i]+','+p[i+1],p[j]+','+p[j+1]].sort();
      const key=h+':'+ends.join('|');
      if(shared.has(key))continue;
      shared.add(key);
      const at=(t,y,d)=>world(x+dx*t-dz*d/len,z+dz*t+dx*d/len,y);
      const left=roofHeight(b,x,z),right=roofHeight(b,x+dx,z+dz);
      const roof=t=>lerp(left,right,t);
      const band=(out,c,a,d,off,high=0,low=1)=>{
        out.quad(c,at(a,roof(a)-low,off),at(d,roof(d)-low,off),
          at(d,roof(d)-high,off),at(a,roof(a)-high,off));
      };
      const pier=(out,c,t,lo,hi,r,d)=>{
        const u=t+r/len;
        out.quad(c,at(t,lo,d),at(u,lo,d),at(u,hi,d),at(t,hi,d));
        out.quad(0x525b61,at(t,lo,d),at(t,lo,.02),at(t,hi,.02),at(t,hi,d));
        out.quad(0x59646a,at(u,lo,d),at(u,lo,.02),at(u,hi,.02),at(u,hi,d));
      };
      const strip=(out,c,lo,hi,d=.31,a=0,end=1)=>
        out.quad(c,at(a,lo,d),at(end,lo,d),at(end,hi,d),at(a,hi,d));
      const label=(text,y,a,end,height,color=limestone,off=.91)=>
        sign(text,at(a,y,off),at(end,y,off),height,color);

      // The thin rolled metal edge is visible from a rooftop delivery and
      // from the water. Leave the two delivery surfaces clear of plant.
      band(s,finish,0,1,.25,-.64,.21);
      band(s,shade,0,1,-.25,-.64,-.02);
      s.quad(finish,at(0,left+.64,.25),at(1,right+.64,.25),
        at(1,right+.64,-.25),at(0,left+.64,-.25));
      if((sail||finance||ocean||main||rise)&&len>4)band(l,finance||ocean?cool:light,0,1,.36,.33,.59);
      if(sail||ocean||finance){
        const depth=sail?14:finance?10:7;
        band(s,sail?steel:0x516575,0,1,.35,depth-.56,depth);
        if(sail&&len>9) {
          const mainJoint=i===30||i===32;
          pier(s,mainJoint?0xeae4d6:steel,.012,19,Math.min(left,right)-12,mainJoint?.67:.33,.67);
          for(const y of [50,112,183])if(y<h-15)strip(s,0x45505a,y,y+.81);
        }
        if(finance&&len>23){
          pier(s,0x406e83,.008,16,Math.min(left,right)-1,.96,.73);
          for(const y of [18,65,109,154,206])if(y<h-25)strip(s,0x253f58,y,y+1.76,.45);
        }
      }
      if(main&&len>15){
        if(site!=='quay')for(const t of [.005,.977])pier(s,site==='oue'?0x657079:steel,t,5,h-.68,.65,.61);
        if(site==='quay'){
          band(s,0x233938,0,1,.46,.9,3.7);
        }
        if(site==='oue'&&n==='OUE Bayfront'){
          if(i===6){
            for(const k of [.04,.13,.22,.31,.4])pier(s,0xcdd3d1,k,21.75,38.35,1.41,.68);
            strip(s,0x333c45,91.38,99.1,.39,0,.284);
            label('OUE',95.44,.034,.259,5.15,enamel);
            strip(s,0x6f7d83,89.96,90.75,.53,.307,.96);
            strip(s,0x60757c,39.14,40.63,.76,.021,.477);
            strip(s,0x273a45,2.22,11.68,1.88,.08,.97);
            for(let k=0;k<5;k++){
              const base=.162+k*.164;
              for(const d of [-1,1])s.rod(0xb6bec0,at(base,1.12,2.61),at(base+.064*d,12.27,2.61),.76,.62,6);
            }
            strip(s,0x899495,11.76,12.49,2.77,.058,.979);
            strip(l,light,11.33,11.74,2.48,.064,.98);
          }
        }
        if(site==='union' && (i===22||i===8)){
          // The planted sky lobby is recessed between white double-height
          // columns. Carry the red lettering on the silver return above.
          strip(s,0xaeb8af,133,162.85,.54,.07,.92);
          strip(s,0x335644,131,133.51,.78,.07,.92);
          for(const u of [.14,.32,.52,.7,.85])s.ring(0x354c29,at(u,133.53,.87),1.53,1.83,6,.12);
          label('NTUC',153.8,.17,.826,4.72,0xda3028,1.05);
          strip(s,0x162c2a,48.51,63.78,.58,.11,.89);
          strip(s,0x355139,48.5,50.32,.97,.11,.89);
          strip(s,0x93a699,63.78,64.49,.86,.09,.91);
          for(const u of [.1,.36,.62,.88])pier(s,0xbbc7c1,u,48.39,64.25,.61,1.17);
        }
        if(n==='One Raffles Quay North Tower'&&i===0)label('UBS',237,.32,.71,4.87,0xd63e37);
      }
      if(finance && n==='Marina Bay Financial Centre Tower 1'&&i===8) {
        strip(s,0x2d5363,155.7,167,.62,.064,.62);
        label('Standard Chartered',161.46,.081,.613,3.26);
      }
      if(finance && h===240&&i===4) {
        label('DBS',h-9,.38,.65,5.33);
      }
      if(site==='maybank'&&len>4)band(s,0xc4c6c2,0,1,.24,0,18.4);
      if(site==='myp'&&h>120&&(i===2||i===4)){
        label('MYP',132.51,.16,.82,4.12,0xf8f1e2);
      }
      if(site==='tung'&&i===2){
        label('TUNG CENTRE',91.7,.05,.69,2.09,0xd8d9c6);
      }
      if(site==='bank'&&len>20){
        band(s,0xa4b4ae,0,1,.38,0,6.25);
        if(i===4||i===2)label('21  COLLYER QUAY',h-3,.12,.86,2.79,0x27343c);
      }
      if(site==='land'&&len>27){
        strip(s,limestone,h-3.8,h+1.32,.57);
        for(const t of [.06,.5,.913])pier(s,stone,t,h-21,h+1.26,.97,.89);
      }
      if(site==='republic'&&h===275&&len>10){
        for(const t of [0,.915])pier(s,0x89614d,t,181,264,1.76,.45);
        band(s,0x252e38,0,1,.51,0,8.4);
        band(l,light,.14,.86,.67,6.24,6.62);
        strip(s,0x264557,178.85,186.47,.36,.14,.86);
        strip(s,0xbba793,181,181.8,.54,.17,.83);
        for(let u=.21;u<.8;u+=.103)strip(s,0x829a9d,181.8,186.5,.61,u,u+.011);
      }
      if(site==='garden'&&len>22){
        for(const y of [73,134,210])strip(s,0x54684e,y-4,y-2.42,.52);
      }
    }
    if(ocean&&h>220)solarCrown(s,b);
    if(site==='maybank'){
      const p=frame(-764.78,-213.09,-.014);
      const {wall}=tools(p);
      wall(s,0xf9ae13,.09,10.82,.09,-9.31,156.32,161.59);
      wall(l,0xffc52f,.23,10.5,.23,-9.06,156.63,161.27);
      sign('Maybank',p(.39,8.95,158.95),p(.39,-7.58,158.95),3.95,0x281c0a);
    }
    if(site==='hitachi' && h>150){
      const c=frame(-774,-9);
      const {col,disc}=tools(c);
      col(s,enamel,0,0,h,1.56,11.21,10.91,22);
      col(g,0x354f60,0,0,h+1.56,2.35,10.36,10.25,22);
      disc(s,stone,0,0,h+3.91,10.52,22);
      for(let k=0;k<16;k++)col(s,limestone,10.53*cos(k*PI/8),10.53*sin(k*PI/8),h+1.55,2.45,.2,.2,4);
      col(s,steel,0,0,164.32,1.68,3.59,3.31,12);
      disc(s,steel,0,0,166,3.31,12);
      col(s,steel,0,0,166,13,.38,.19,6);
      for(const y of [169,172,175])col(s,enamel,0,0,y,.29,2.97,2.97,8);
      field.addDisc(-774,9,11,164.32);field.addDisc(-774,9,3.4,179);
    }
    if(site==='spring'||site==='garden'){
      const green=site==='garden',c=green?frame(-1048,239):frame(-1052,15);
      for(let j=0;j<28;j++){
        const a=tau*j/28;
        const x=cos(a)*15,z=sin(a)*14;
        s.ring(j%3?0x294d38:0x567447,c(x,z,h),3.23,1.08+2.39*noise(j),6,.12);
      }
      // CapitaGreen's wind scoop rises from the planted crown.
      if(green){
        const {col,disc}=tools(c);
        col(s,0x364c52,0,0,h,5.2,7,6.83,18);
        disc(s,0x283a45,0,0,h+5.24,6.86,18);
        const bell=(a,t,r=0)=>{
          const reach=3.84+8*t*t+1.03*t+r;
          return c(reach*cos(a),reach*sin(a),h+4.62+19.38*t);
        };
        for(let i=0;i<4;i++){
          const a=i*PI/2+.26;
          const lip=(k,t,r)=>bell(a+k*(.39+.31*t),t,r);
          for(let j=0;j<6;j++){
            const u=j/6,v=(j+1)/6;
            for(let k=-4;k<4;k++){
              const m=k*.25,n=m+.25;
              s.quad(enamel,lip(m,u),lip(n,u),lip(n,v),lip(m,v));
              if(j===5)s.quad(steel,lip(m,v),lip(n,v),lip(n,v,-.38),lip(m,v,-.38));
            }
            for(const k of [-1,1])s.quad(0xbb212c,lip(k,u),lip(k,v),lip(k,v,-3.3),lip(k,u,-3.3));
            s.quad(0xbd2735,lip(1,u),lip(1,v),bell(a+PI/2-.39-.31*v,v),bell(a+PI/2-.39-.31*u,u));
          }
        }
        field.addDisc(-1048,-239,13.1,245);
      }
    }
  }
}
