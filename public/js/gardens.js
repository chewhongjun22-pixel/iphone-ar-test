// Gardens by the Bay. Everything here uses the shared metre frame and
// offline material batches, including the handrails and the roof lattice.
import * as THREE from 'three';

const {cos,sin,PI}=Math, tau=2*PI;
const v=(x,y,z)=>new THREE.Vector3(x,y,z);
const mix=(a,b,u)=>a+(b-a)*u;
const noise=i=>{const n=sin(i*47.139)*2591.731;return n-Math.floor(n)};

// The survey represents each Supertree as overlapping stem and crown levels.
// The twelve trees share a sculpted mesh in landmarks.js, not office facades.
export const isGroveLayer = b => !b.n && b.h >= 13 && b.h <= 50 &&
  b.p[0] > 425 && b.p[0] < 565 && b.p[1] < -155 && b.p[1] > -310;

// Group the stacked stem and canopy outlines, using the centre of the
// highest ring as both the rendered trunk and the flight-field centre.
export function groveSites(buildings){
  const trees=[];
  for(const {p,h} of buildings.filter(isGroveLayer)){
    const box=new THREE.Box2();
    for(let i=0;i<p.length;i+=2)box.expandByPoint(new THREE.Vector2(p[i],-p[i+1]));
    const {x,y:z}=box.getCenter(new THREE.Vector2());
    const tree=trees.find(t=>Math.hypot(t.x-x,t.z-z)<3);
    if(!tree)trees.push({x,z,h});
    else if(h>tree.h)Object.assign(tree,{x,z,h});
  }
  return trees;
}

// Angled steel strips have width in both plan and elevation. Fine
// branchwork can be baked and mip-safe without pixel-width WebGL lines.
function branch(batch,c,a,b,r,tip=r*.72){
  const axis=b.clone().sub(a);
  const lateral=v(-axis.z,0,axis.x).normalize();
  const dir=lateral.clone().addScaledVector(axis.cross(lateral).normalize(),.86);
  batch.quad(c,a.clone().addScaledVector(dir,r),b.clone().addScaledVector(dir,tip),
    b.clone().addScaledVector(dir,-tip),a.clone().addScaledVector(dir,-r));
}

function supertree({solid,blossom,warm,glass,leaf},tree,index){
  const {x,z,h}=tree,n=12;
  const twist=1.2*index,angle=i=>tau*i/n+twist;
  const point=(i,r,y)=>v(x+h*r*cos(angle(i)),h*y,z+h*r*sin(angle(i)));
  const rim=(out,c,y,r,ny,nr,k=n)=>out.strip(c,k,(u,d)=>point(u*n,d?nr:r,d?ny:y));
  // A wall of planted panels and hanging vines tapers to the base of
  // the collector. Give each tree its own offset on the shared leaf map.
  const trunk=[[0,.152],[.24,.104],[.54,.077],[.694,.095]];
  const offset=noise(x);
  for(let i=0;i<n;i++){
    const tint=[0x92ae59,0x90ad56,0xafd46e,0x759a53,0xc3c766][(index+i)%5];
    for(let k=1;k<trunk.length;k++){
      const [u,r]=trunk[k-1],[t,end]=trunk[k];
      leaf.quad(tint,point(i,r,u),point(i+1,r,u),point(i+1,end,t),point(i,end,t),
        i/3+offset,u*4,(i+1)/3+offset,t*4);
    }
  }
  const observatory=h===50;
  const edge=observatory?.197:.132;
  rim(solid,0x947960,.683,.094,.846,edge);
  rim(solid,0xadb88e,.847,edge,.863,edge+.009);
  rim(warm,0xffd67d,.858,edge+.009,.87,edge+.008);
  if(observatory){
    // Wraparound glass, an overhanging observation deck and a planted crown.
    rim(glass,0x365451,.87,edge,.962,edge+.016,24);
    rim(solid,0xb6aa85,.953,.217,.968,.222,24);
    rim(solid,0xd3cdb1,.968,.222,.97,.174,24);
    rim(leaf,0xc1db7b,.972,.175,.977,.081,20);
    rim(solid,0xe3dec6,.974,.082,.998,.012,20);
  }else{
    rim(solid,0xd4d2a7,.869,edge+.007,.926,edge+.027);
    rim(solid,0xede9d8,.926,edge+.027,.927,.001);
    for(let i=0;i<8;i++){
      const a=i*1.5;
      glass.quad(0x446875,point(a,.132,.929),point(a+1.45,.132,.929),
        point(a+1.45,.034,.948),point(a,.034,.948));
    }
  }
  for(let i=0;i<n;i++){
    const root=point(i,.154,.014),shoulder=point(i-.72,.086,.544);
    const fork=point(i-.31,.132,.743),elbow=point(i,.201,.865);
    // Plum-coloured steel reads in the day. Smaller radial ribs pick up
    // the animated pinks and violets after dusk.
    const c=i%2?0x743844:0x7d3d56;
    branch(solid,c,root,shoulder,.204,.14);
    solid.rod(c,shoulder,fork,.171,.125);
    branch(solid,0x804055,point(i+.87,.116,.204),shoulder,.172);
    branch(solid,0x90425c,fork,elbow,.245,.209);
    branch(solid,c,point(i+.69,.132,.743),elbow,.188);
    for(const sign of [-1,1]){
      const joint=point(i+sign*.242,.291,.948);
      const bough=point(i+sign*.43,.341,.974);
      const top=.996+.004*noise(i*11+index);
      const tint=i%3?0xde7caf:0xf39499;
      branch(solid,0xb65073,elbow,joint,.241,.167);
      branch(blossom,tint,joint,bough,.213);
      branch(blossom,0xf588a4,joint,point(i+sign*.005,.328,.969),.169,.111);
      branch(solid,0x934268,joint,point(i+.5*sign,.257,.91),.168);
      branch(blossom,tint,bough,point(i+sign*.68,.401,top),.183,.114);
      branch(blossom,0xef91ad,bough,point(i+sign*.212,.404,top),.151,.115);
      branch(blossom,0xb95888,point(i+sign*.25,.217,.88),joint,.14);
      branch(blossom,0xdb6987,bough,point(i+sign*.05,.335,.981),.164);
      branch(solid,0x964654,point(i,.109,.812),joint,.115);
    }
    if(i%2===0)branch(blossom,0xffcc98,point(i,.132,.743),point(i,.201,.865),.119);
    // Scattered flowering strips follow the forward edge of the vines.
    for(let j=0;j<4;j++){
      const seed=x*3+17*i+j,y=.11+j*.102+noise(seed)*.065;
      const r=y<.24?.159-y*.2:.134-y*.095;
      const a=i+noise(seed+4)*.46;
      solid.tri(noise(seed+17)>.83?0xa44061:0x839446,point(a,r,y),point(a+.42,r,y+.041),
        point(a+.19,r+.011,y-.102));
    }
    if(observatory)solid.rod(0xccc6ba,point(i,.196,.872),point(i,.211,.963),.096);
  }
}

export function grove(parts,trees,skyway){
  trees.forEach((tree,i)=>supertree(parts,tree,i));
  if(!skyway?.length||!trees.length)return;
  const {solid,warm,rail}=parts;
  const points=[];
  for(let i=0;i<skyway.length;i+=2)points.push(v(skyway[i],22,-skyway[i+1]));
  // Preserve the two tight loops in the survey rather than sampling
  // by arc length and losing the rail corners around the two elevators.
  const path=new THREE.CatmullRomCurve3(points);
  const rows=points.map((_,i)=>{
    const t=i/(points.length-1),axis=path.getTangent(t),p=path.getPoint(t);
    return (x,y)=>p.clone().addScaledVector(v(-axis.z,0,axis.x),x).setY(y);
  });
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i];
    solid.quad(0x685d51,a(-1.17,22),a(1.17,22),b(1.17,22),b(-1.17,22));
    for (const sign of [-1,1]){
      const x=sign*1.17;
      const railEdge=(batch,c,low,high)=>batch.quad(c,a(x,low),b(x,low),b(x,high),a(x,high));
      railEdge(solid,0xe59a27,21.39,22.18);
      railEdge(rail,0xdfb971,22.18,23.11);
      railEdge(warm,0xffde55,23.11,23.32);
      solid.quad(0xffc44f,a(x,22),a(x,23.34),a(x*1.127,23.34),a(x*1.127,22));
    }
  }
  for(let i=2;i<rows.length;i+=4){
    const at=rows[i],anchor=at(0,22);
    const distance=t=>Math.hypot(anchor.x-t.x,anchor.z-t.z);
    const tree=trees.reduce((a,b)=>distance(b)<distance(a)?b:a);
    for(const side of [-1,1])
      solid.rod(0x625f54,at(side*1.27,21.93),v(tree.x,tree.h*.834,tree.z),.072);
  }
}

// The unequal lean and height are visible in profile even from the
// opposite bank. Model the highest point of the steel, including the rib.
export const conservatoryRoofs={'Flower Dome':38,'Cloud Forest':58};

export function conservatory({panes,solid,warm},building){
  const long=building.n==='Flower Dome';
  const [x,z,a,r,angle,count,lean] = long
    ? [571.076,-55.266,83.664,48.179,-.423277,15,.31]
    : [726.516,18.049,59.251,42.165,-.597412,11,.475];
  const crown=conservatoryRoofs[building.n]-2.11;
  // A high, steep face towards the water and a continuous sweep down to
  // the entrance. The two grid directions meet at the tips of the shell.
  const point=(u,t,lift=0)=>{
    const k=Math.sqrt(Math.max(0,1-u*u)),s=sin(PI*t),c=cos(PI*t);
    const stretch=1+(long?.09:-.15)*u;
    const across=(r+lift)*k*(c+lean*s*s)*stretch;
    const along=(a+lift)*u+(long?3.1:-3.7)*s*k;
    return v(x+along*cos(angle)-across*sin(angle),
      (crown+lift)*s*k**.89+.2,z-along*sin(angle)-across*cos(angle));
  };
  panes.sheet(long?0x749da2:0x598991,long?28:24,19,
    (u,t)=>point(sin((u-.5)*PI),t));
  const n=long?20:23;
  for(let i=0;i<count;i++){
    // The arches splay towards the reservoir. Their projecting end shoes
    // sit in the planting beyond the foot of the glass.
    const centre=.986*(2*i/(count-1)-1);
    const girder=(t,w=0,h=0)=>{
      const u=centre*(.797+.203*cos(t*PI))+(w-.5)*(long?1.12:1.22)/a;
      const q=point(u,t,1.76+.15*sin(PI*t));
      const foot=1-sin(PI*t);
      const extension=foot*foot*(t<.5?4.9:-3.9);
      q.x-=sin(angle)*extension;
      q.z-=cos(angle)*extension;
      q.y-=h*(1.36+.34*sin(PI*t));
      return q;
    };
    solid.strip(0xfffdf6,n,(t,k)=>girder(t,k));
    solid.strip(0xadb9b9,n,(t,k)=>girder(t,0,k));
    solid.strip(0xd1d6d1,n,(t,k)=>girder(t,1,k));
    if(i%3===1)warm.strip(0xffde93,n,(t,k)=>girder(t,k,.95));
  }
}

// The Canopy is a covered garden link between the glasshouses. The
// surveyed ribbon splits into several narrow arms around open courtyards.
export function gardenLink({solid,glass,warm},building){
  const flat=building.p,path=[];
  for(let i=0;i<flat.length;i+=2)path.push(new THREE.Vector2(flat[i],-flat[i+1]));
  const faces=THREE.ShapeUtils.triangulateShape(path,[]);
  const roof=path.map(({x,y:z})=>v(x,8.64+1.16*cos(.073*x-.049*z),z));
  for(const [a,b,c] of faces)solid.tri(0xb8c1be,roof[a],roof[b],roof[c]);
  roof.forEach((p,i)=>{
    const q=roof[(i+1)%roof.length],down=v(0,-.84,0);
    solid.quad(0xf7f6ee,p,q,q.clone().add(down),p.clone().add(down));
    if(i%2)solid.rod(0xe1e3de,p,p.clone().setY(.1),.47,.26);
    if(i%3===0)warm.rod(0xffcb79,p.clone().add(down),q.clone().add(down),.108);
  });
  for(let j=0;j<4;j++){
    const o=v(632+j*9,9.35,1-j*6.73);
    const at=(u,k)=>o.clone().add(v((u-.5)*6,1.42*sin(PI*u),k*14-7));
    glass.strip(0x638c95,7,at);
    solid.rod(0xf1ecdf,at(.5,0),at(.5,1),.18);
  }
}
