// Original metre-scale geometry for the waterfront museums. Work in the
// same X/east, -Z/north frame as the source rings and share the landmark
// materials so the mobile renderer and native bake see the same shape.
import * as T from 'three';

const {PI,sin,cos}=Math, tau=2*PI;
const vec=(x,y,z)=>new T.Vector3(x,y,z);
const blend=(a,b,u)=>a+(b-a)*u;
const random=n=>{const k=sin(78.61*n+27.4)*4259.12;return k-Math.floor(k)};
const radial=(p,r,a,h)=>vec(p.x+r*cos(a),h,p.z+r*sin(a));
const centre=(a,b,t)=>a.clone().lerp(b,t);
const at=(p,y)=>p.clone().setY(y);
function footprint(batch,flat,y,c){
  const boundary=[];
  for(let i=0;i<flat.length;i+=2)boundary.push(new T.Vector2(flat[i],-flat[i+1]));
  const faces=T.ShapeUtils.triangulateShape(boundary,[]);
  const points=boundary.map(q=>vec(q.x,y,q.y));
  for(const [a,b,d] of faces)batch.tri(c,points[a],points[b],points[d]);
  return points;
}
function sides(path,fn){
  for(let i=0;i<path.length;i++)fn(path[i],path[(i+1)%path.length],i);
}
const wall=(batch,c,a,b,y,h)=>batch.quad(c,at(a,y),at(b,y),at(b,h),at(a,h));
function contained(poly,x,z){
  let inRing=false;
  sides(poly,(a,b)=>{
    if((a.z>z)!==(b.z>z)&&x<(b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x)inRing=!inRing;
  });
  return inRing;
}
const localTo=(flat,p,r)=>flat.every((x,i)=>i%2||Math.hypot(x-p[0],flat[i+1]-p[1])<r);
export const museumShelter=(b,at)=>!!at&&!b.n&&
  ((b.h===6&&b.c==='#506674')||(b.h===3&&b.c==='#ffffff'))&&localTo(b.p,at,88);

function lilyGarden({solid,glass,warm},data,origin){
  // Preserve the three irregular water gardens and the dry wedges that
  // separate them. A raised circular plinth used to cut across the paths.
  for(const lake of data.water||[]){
    if(!localTo(lake,origin,70))continue;
    const edge=footprint(solid,lake,.61,0x235451);
    sides(edge,(a,b)=>{
      wall(solid,0x948c7a,a,b,.15,.76);
      solid.rod(0xcac2b6,at(a,.77),at(b,.77),.18);
    });
    const box=new T.Box3().setFromPoints(edge);
    let n=0;
    for(let x=box.min.x+1;x<box.max.x;x+=2.2)for(let z=box.min.z+1;z<box.max.z;z+=2.18){
      const i=n++,u=x+random(i)*1.6,v=z+random(i+44)*1.6;
      if(!contained(edge,u,v)||sin(x*.22)+cos(z*.26)+random(42+i)<-.18)continue;
      const r=.56+random(i+6)*.81,p=vec(u,.64+.055*random(i+4),v);
      const point=j=>radial(p,r,i+tau*j/5,p.y);
      const c=[0x32634c,0x668744,0x43713c,0x548451,0x909641][i%5];
      solid.tri(c,point(0),point(1),point(4));
      solid.quad(c,point(1),point(2),point(3),point(4));
      if(i%9===1)solid.tri(0xffb7d6,point(2),at(p,1.32),p);
    }
  }
  for(const b of data.buildings){
    if(!museumShelter(b,origin))continue;
    const entry=b.h===6,y=entry?6.1:4.25;
    const path=footprint(solid,b.p,y,entry?0x647883:0xf0efe8);
    sides(path,(a,b)=>{
      const length=a.distanceTo(b);
      wall(solid,entry?0xadb7b7:0xe9e7df,a,b,y-.32,y);
      const n=Math.ceil(length/(entry?2.6:6));
      if(entry)wall(glass,0x294452,a,b,.24,y-.32);
      for(let i=0;i<n;i++){
        const foot=centre(a,b,i/n);
        solid.rod(entry?0xc4cdcc:0xe0e1d9,at(foot,0),foot,entry?.095:.145);
      }
      if(length>4)warm.rod(0xffddae,at(a,y-.33),at(b,y-.33),.065);
    });
    if(!entry){
      // Open, thin white louvres at the promenade shelters.
      const long=path.slice().sort((a,b)=>a.x-b.x);
      for(let j=0;j<13;j++){
        const x=blend(long[0].x,long.at(-1).x,(j+.5)/13),hits=[];
        sides(path,(a,b)=>{if((a.x>x)!==(b.x>x))hits.push(centre(a,b,(x-a.x)/(b.x-a.x)))});
        if(hits.length===2)solid.rod(0xaaa99e,at(hits[0],y+.04),at(hits[1],y+.04),.055);
      }
    }
  }
}

// The white fingers share one shallow roof at the central rain collector.
// Each line gives top height, outer reach and depth of the glazed end.
// The tall fingers roll up to thin skylights, the low ones open to the bay.
export const galleryProfile=[
  [52.4,42.2,1.3],[39.4,41.5,2.3],[32.4,40.1,3.7],[29,37.2,4.8],
  [28.2,36.6,4.9],[28.9,36.8,4.8],[31.1,38.4,4.6],[36.2,40.7,3.8],
  [46.3,42.4,2.1],[60,43.2,1.2]
];
export function museum(parts,data,origin){
  const {solid,glass,warm}=parts;
  const p=vec(origin[0],0,-origin[1]);
  lilyGarden(parts,data,origin);
  const porcelain=0xf6f5ee;
  // The gallery is carried by independent raking dark ribs. Set the
  // entrance glass well inside them, exposing the V-shaped white lattice.
  solid.ring(0xa9a294,p,14.6,1.12,32,14.6);
  solid.ring(0xd3cfc3,at(p,1.12),14.6,.01,32,9.6);
  glass.ring(0x133442,at(p,1.13),9.9,11.32,32,11.2);
  for(const y of [4.3,8.1,11.7]){
    const r=9.95+(y-1.13)*.12;
    solid.ring(0x8d9a9a,at(p,y),r,.19,32,r);
  }
  for(let j=0;j<20;j++){
    const a=tau*j/20;
    solid.rod(0xe0e1df,radial(p,10.5,a,1.1),radial(p,11.95,a+.30,12.44),.21);
    if(j%2)solid.rod(0xcdd4d6,radial(p,10.5,a,1.1),radial(p,11.94,a-.3,12.44),.19);
  }
  const dir=-.19;
  for(const [i,[height,reach,end]] of galleryProfile.entries()){
    const angle=i*tau/10+dir, lift=(height-28)/32;
    const arc=1.18+.61*lift;
    // Horizontal widths contract towards the tips. At the centre all
    // ten roof segments meet at exactly the same height without slots.
    function point(u,v,top){
      const bend=u*arc,bow=sin(bend)/sin(arc);
      const start=12.15+top*10.35;
      const tip=height-end*(1-top);
      const y=blend(start,tip,(1-cos(bend))/(1-cos(arc)))+
        .61*v*v*u*(1-2*top)+top*(1.5-lift)*sin(PI*u);
      const r=blend(6.85,reach,bow)-top*(3.2+3.1*lift)*u-
        .65*u*v*v+1.1*sin(u*PI)*(1-top);
      const half=PI/10-(.124+.009*lift)*u**3.2;
      return radial(p,r,angle+v*half,y);
    }
    solid.sheet(0xe4e4de,12,5,(u,v)=>point(u,2*v-1,0));
    solid.sheet(porcelain,12,4,(u,v)=>point(u,2*v-1,1));
    for(const sign of [-1,1]){
      solid.sheet(0xc3c3c0,12,1,(u,k)=>point(u,sign,k));
      solid.strip(0xafa99e,12,(u,k)=>point(u,sign*(.989+.011*k),1.005));
      solid.strip(0xd6d5ce,11,(u,k)=>point(u,sign*(.976+.024*k),-.005));
    }
    const face=(v,t,depth=0)=>point(1-depth,v,t);
    for(const sign of [-1,1]){
      solid.strip(porcelain,5,(s,k)=>face(2*s-1,(sign>0?1:0)-sign*.102*k));
      solid.quad(porcelain,face(sign,.1),face(sign,.9),face(sign*.89,.9),face(sign*.89,.1));
    }
    // Panelled, recessed dark teal skylights. The soft top arc is
    // different on every finger when seen in profile across the bay.
    solid.strip(0x59727c,6,(v,k)=>face((v*2-1)*.9,.102,.01*k));
    for(let j=0;j<6;j++){
      const v=j*.3-.9;
      glass.quad(j%2?0x153642:0x214456,face(v,.089,.007),face(v+.302,.089,.007),
        face(v+.302,.92,.007),face(v,.92,.007));
      const w=v+.296;
      solid.quad(0x333f47,face(w,.095,.004),face(w+.017,.095,.004),
        face(w+.017,.91,.004),face(w,.91,.004));
    }
    const foot=radial(p,12.85,angle,.29),shoulder=point(.278,0,0);
    solid.rod(0x373f44,foot,shoulder,1.06,.96,5);
    solid.rod(0x636c6e,at(foot,.46),at(foot,1.45),1.17,1.1,5);
    warm.strip(0xffedc9,6,(u,k)=>point(.08+.72*u,.984+.015*k,.009));
  }
  // Recessed circular skylight and the open rainwater funnel.
  for(const [c,y,r,ny,nr] of [[0xb9b8b1,12.2,7,12.4,.1],[porcelain,22.52,7.14,22.35,6.42],
    [0x887e72,22.35,6.42,21.99,6.29],[porcelain,21.99,6.29,20.76,2.33],
    [0x8f8d85,20.76,2.33,20.39,2.1],[0x283a42,20.39,2.1,19.8,.03]]){
    solid.ring(c,at(p,y),r,ny-y,40,nr);
  }
}

// Fit the two Esplanade halls separately. The long axes are nearly perpendicular.
// Each shell has a glazed foyer, a band of copper fins and folded sunshades
// staggered above the glass. The glass remains visible between the shades.
export function esplanade({solid,glass,warm},building) {
  const poly=building.p, pts=[];
  for(let i=0;i<poly.length;i+=2)pts.push([poly[i],-poly[i+1]]);
  const mean=i=>pts.reduce((sum,p)=>sum+p[i],0)/pts.length;
  const x=mean(0),z=mean(1);
  let xx=0,xz=0,zz=0;
  for(const [u,v] of pts) {
    xx+=(u-x)**2;
    zz+=(v-z)**2;
    xz+=(u-x)*(v-z);
  }
  const yaw=.5*Math.atan2(2*xz,xx-zz);
  const frame=pts.map(([u,v])=>[(u-x)*cos(yaw)+(v-z)*sin(yaw),-(u-x)*sin(yaw)+(v-z)*cos(yaw)]);
  const bounds=i=>{
    const ns=frame.map(p=>p[i]);
    // These are radii. Using the full span makes the two halls overlap,
    // extending the concert hall onto Esplanade Drive.
    return [(Math.max(...ns)+Math.min(...ns))/2,(Math.max(...ns)-Math.min(...ns))*.492];
  };
  const [du,ra]=bounds(0),[dv,rb]=bounds(1);
  const local=(u,v,y)=>vec(x+(u+du)*cos(yaw)-(v+dv)*sin(yaw),y,z+(u+du)*sin(yaw)+(v+dv)*cos(yaw));
  const rim=12.65;
  // Rounded ends and a long barrel between them. Normalize the polar
  // coordinates instead of taking powers of sin/cos near the axes. This
  // keeps the fins evenly spaced through all four quadrants.
  const pole=(a,x,z,y)=>{
    const ca=cos(a),sa=sin(a),r=(Math.abs(ca)**2.55+Math.abs(sa)**2.55)**(-1/2.55);
    return local(x*r*ca,z*r*sa,y);
  };
  const skirt=(a,r,y)=>pole(a,ra+r,rb+r,y);
  const band=(out,c,y1,y2,r1,r2)=>out.strip(c,44,(u,k)=>skirt(u*tau,k?r2:r1,k?y2:y1));
  band(solid,0x9b8775,0,1.2,-1.1,-1.1);
  band(glass,0x205c58,1.2,rim,-3.7,-1.7);
  band(warm,0xffdea1,4.6,5.02,-3.02,-2.94);
  band(solid,0x44413a,rim-1.3,rim-.86,.8,1.1);
  band(solid,0xc9a187,rim-.86,rim-.34,1.1,1.16);
  band(solid,0xeae1ce,rim-.34,rim+.14,1.16,1.24);
  band(solid,0x544f46,rim+.14,rim+.14,1.24,-1.88);
  // The white forks carry the lower steel ring in front of the foyer.
  for(let j=0;j<21;j++){
    const a=tau*j/21,base=skirt(a,-1.22,.33),fork=skirt(a,-1.12,6.3);
    solid.rod(0xcab59c,base,fork,.87,.59,4);
    for(const side of [-1,1])solid.rod(0xefe8d9,fork,skirt(a+side*.145,.56,rim-1.11),.52,.36);
  }
  const crown=building.h-rim;
  const skin=(a,t,lift=0)=>{
    const bend=t*PI/2,c=cos(bend),s=sin(bend);
    return pole(a,(ra+lift)*c**.66,(rb+lift)*c**.9,rim+(crown+lift)*s);
  };
  glass.sheet(0x104434,11,40,(u,v)=>skin(v*tau,u));
  // Each shade is a folded blade with free lower edge and two attachment
  // points. Leave the north glass visible between the blades, especially
  // at the foot. Narrower rings at the crown avoid a polar pinwheel.
  const rows=24;
  for(let j=0;j<rows;j++){
    const count=j<12?100:j<16?88:j<19?68:j<21?50:j<23?34:15;
    const da=tau/count,t=(j+.68)/rows;
    for(let i=0;i<count;i++){
      const a=da*(i+.5*(j%2));
      const exposed=sin(a+yaw)*.5+.5;
      const width=(.14+.39*Math.min(1,t*2.09+.25*exposed))*da;
      const pitch=.39+Math.min(.62,t*1.41+.09*exposed);
      const tip=skin(a,Math.min(1,t+1.06/rows),.23);
      const peak=skin(a,t-pitch/rows,.55+.77*sin(PI*t));
      const l=skin(a-width,t,.15),r=skin(a+width,t,.15);
      solid.tri(0xf7ebd8,l,peak,tip);
      solid.tri(0xc3a889,peak,r,tip);
    }
  }
}

function rooftopGarden({solid},x,z,rx,rz,h){
  const rim=(a,r,y)=>vec(x+rx*r*cos(a),y,z+rz*r*sin(a));
  solid.strip(0xb3927d,18,(u,k)=>rim(tau*u,1,h-.68+k*.72));
  solid.strip(0x647a47,18,(u,k)=>rim(tau*u,k,h+.04));
  for(let j=0;j<13;j++){
    const r=1.06+1.78*random(j),b=rim(2.4*j,.15+.68*random(j+100),h);
    const c=[0x667e39,0x37513a,0x465e39,0x739743,0x537645][j%5];
    const top=radial(b,r*.2,j+1,h+1.43*r);
    let prev=radial(b,r,j,h-.09),shoulder=radial(b,r*.81,j,h+r);
    for(let i=1;i<=5;i++){
      const a=j+tau*i/5;
      const next=radial(b,r,a,h-.09),edge=radial(b,r*.85,a,h+r*(.65+.52*random(j*17+i)));
      solid.tri(c,shoulder,top,edge);
      solid.quad(c,prev,shoulder,edge,next);
      prev=next;
      shoulder=edge;
    }
  }
}

export function esplanadeMall(parts,building){
  const {solid,glass,warm}=parts;
  const annex=building.n==='Esplanade Annexe',h=building.h;
  const path=footprint(solid,building.p,h,annex?0x9eaa8c:0xd6bda5);
  sides(path,(a,b)=>{
    const span=a.distanceTo(b);
    wall(solid,0x96786a,a,b,.1,1.48);
    for(let i=0;i<3;i++){
      const y=1.48+i*(h-1.48)/3,end=y+(h-1.48)/3;
      wall(i===1?glass:solid,i===1?0x426264:0x385152,a,b,y,end-1.41);
      wall(solid,i===2?0xc39d87:0xb79280,a,b,end-1.41,end+.01);
    }
    const panels=Math.max(1,Math.round(span/3.6));
    // Draw individual stone pilasters only across the tall window bays.
    for(let i=0;i<panels;i++){
      const centreBay=centre(a,b,(i+.5)/panels);
      const along=b.clone().sub(a).normalize().multiplyScalar(.29);
      const front=vec(-along.z,0,along.x);
      centreBay.addScaledVector(front,.48);
      wall(solid,0xd2b5a3,centreBay.clone().sub(along),centreBay.clone().add(along),1.41,h);

    }
    wall(solid,0xa9816c,a,b,h,h+.8);
    const dir=b.clone().sub(a).normalize();
    const edge=vec(-dir.z,0,dir.x).multiplyScalar(.42);
    solid.quad(0xe8d0b3,at(a,h+.82),at(b,h+.82),at(b,h+.82).add(edge),at(a,h+.82).add(edge));
  });
  if(annex)return;
  // Vary the profile seen across the water. Two terraced rotundas sit
  // either side of the planted, open-air courtyard and circular stair.
  function rotunda(x,z,rx,rz,low,c){
    const pt=(u,r,y)=>vec(x+r*rx*cos(tau*u),y,z+r*rz*sin(tau*u));
    const ring=(out,tint,r1,r2,h1,h2)=>out.strip(tint,30,(u,k)=>pt(u,k?r2:r1,k?h2:h1));
    ring(glass,0x354e52,.89,.89,h,low);
    ring(solid,0xc39575,1,1,low,low+.82);
    ring(solid,c,1,0,low+.82,low+1.55);
    ring(warm,0xffc679,.9,.9,low-.33,low);
    ring(solid,0xd6c5b8,1,.98,low+.82,low+.93);
  }
  rotunda(-443,-572,22,13,17.14,0xb4bcc2);
  rotunda(-376,-643,22.8,18.5,16.2,0xb9b6aa);
  const vent=vec(-376,17.64,-643);
  solid.ring(0xe3d4b7,vent,13,.44,24);
  solid.ring(0xc0b8aa,at(vent,18.08),13,.03,24,.02);
  rooftopGarden(parts,-420,-607,11,17,h+.74);
  rooftopGarden(parts,-395,-627,13,4.8,h+.74);
  rooftopGarden(parts,-362,-605,6.7,18,h+.74);
  rooftopGarden(parts,-382,-671,16,4.8,h+.74);
  // Glazed, swept entrance canopy on the inland side of the two halls.
  const point=(u,k)=>vec(-506+33*u+17*k,14.1+4.4*sin(PI*u)+2.1*k,-620-57*u+9*k);
  glass.sheet(0x46666f,14,3,point);
  solid.strip(0xc5b59b,16,(u,k)=>point(u,.035*k));
}

// Waterfront stage. The two curved fabric roofs have separate ridges,
// open seating between them and four tall, raked masts at their corners.
export function outdoorStage({solid,glass,warm},building){
  const path=footprint(solid,building.p,1.12,0xbba998);
  sides(path,(a,b)=>wall(solid,0x988d82,a,b,.1,1.12));
  const o=vec(-388,0,-539),stage=vec(-388,1.14,-530);
  for(let i=0;i<7;i++){
    const r=9.1+i*2.4,y=1.12+i*.49;
    const seating=(u,dr,h)=>radial(stage,r+dr,-PI*.5+(u-.5)*1.9,y+h);
    solid.strip(0x938473,12,(u,k)=>seating(u,2.38*k,.45));
    solid.strip(0xc0aa8c,12,(u,k)=>seating(u,0,.45*k));
  }
  for(const id of [-1,1]){
    const rear=id<0,w=rear?22.4:13.8;
    const roof=(u,k)=>{
      const v=2*u-1,s=1-v*v;
      return vec(o.x+w*v*(1-.15*k), (rear?14:10)+s*(rear?3.7:3.1)-3.1*k,
        o.z+id*((rear?8.9:10.8)+s*(rear?1.9:.8)+(k-.5)*(rear?13:11.6)));
    };
    solid.sheet(0xfffcf4,14,3,roof);
    for(const side of [0,1]){
      solid.strip(0xcccfc7,16,(u,k)=>at(roof(u,side),roof(u,side).y-.43*k));
      const root=at(roof(side,.64),.6);
      const mast=at(roof(side,.19),rear?23.2:21.3);
      solid.rod(0xf6f4e9,root,mast,.69,.1,5);
      for(const k of [0,1])solid.rod(0xbfb8ad,mast,roof(.28+side*.44,k),.085);
      warm.rod(0xffd79f,root,at(root,2.1),.26);
    }
  }
  glass.ring(0x224958,stage,8.5,.94,22);
  solid.ring(0x705948,at(stage,2.08),8.5,.02,22,.01);
}
