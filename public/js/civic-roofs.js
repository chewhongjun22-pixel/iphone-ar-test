// Architectural details on the Civic District side of the bay. Offsets are
// east / south in survey metres. The architectural finishes are original,
// guided by the references in docs/civic-district.md. No projected photos.
import * as T from 'three';
import { Faces } from './signature.js';
import { pools, courts } from './civic-plan.js';

const tau=Math.PI*2, {cos,sin}=Math;
const V=(x,y,z)=>new T.Vector3(x,y,z);
const stone=0xf4edde, marble=0xe1ded3, trim=0xc8cac5, slate=0x3c5261;
const tile=0xc75c3b, clay=0x993f2c, copper=0x95baba;

export function civicRoofs(group,buildings,field,streets) {
  if(!buildings.some(b=>b.site==='stamford'))return;
  const f=new Faces();
  const frame=(x,z,r=0)=>(u,h,v)=>V(x+u*cos(r)-v*sin(r),h,z+u*sin(r)+v*cos(r));
  const card=(at,w,d,h)=>[at(-w/2,h,-d/2),at(-w/2,h,d/2),at(w/2,h,d/2),at(w/2,h,-d/2)];
  function rect(at,w,d,y,h,color,top=color) {
    const a=card(at,w,d,y),b=card(at,w,d,y+h);
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      f.quad(color,a[i],a[j],b[j],b[i]);
    }
    f.quad(top,...b);
  }
  // Only add the parts projecting above the measured roofline to the flight
  // grid. This is the same field that the native bake and room server encode.
  const volume=(points,h)=>field.addPolygon(points.flatMap(p=>[p.x,-p.z]),h);
  function roof(x,z,angle,w,d,y,h,c=tile,shade=clay){
    const at=frame(x,z,angle);
    const [a,b,k,l]=card(at,w,d,y);
    const u=at(-w*.5+Math.min(w*.4,d*.44),y+h,0),v=at(w*.5-Math.min(w*.4,d*.44),y+h,0);
    f.tri(shade,a,b,u);f.quad(c,b,k,v,u);f.tri(c,k,l,v);f.quad(shade,l,a,u,v);
    rect(at,w+.25,d+.25,y-.49,.48,marble);
    volume([a,b,k,l],y+h);
  }
  function cap(center,r,c,n=24){
    const pt=j=>V(center.x+r*cos(tau*j/n),center.y,center.z+r*sin(tau*j/n));
    for(let i=0;i<n;i++)f.tri(c,center,pt(i+1),pt(i));
  }
  function flutes(x,z,r,y,h,n,rad,c){
    for(let j=0;j<n;j++) {
      const p=V(x+r*cos(tau*j/n),y,z+r*sin(tau*j/n));
      f.rod(c,p,p.clone().setY(y+h),rad,rad*.89,5);
    }
  }

  // Victoria Theatre and Concert Hall. The central clock has four dials
  // between the white bell stage and the paired terracotta hall roofs.
  const rot=-.61;
  for(const side of [-1,1]){
    roof(-881+side*14,-481+side*20,rot,54,21,15.38,6.4);
    roof(-898+side*14,-469+side*20,rot+Math.PI/2,23,12,15.55,5.7);
  }
  const clock=frame(-901,-466,rot);
  for(const [w,y,h,c] of [[10,14,19,stone],[11.5,33,1.1,trim],[9.8,34.1,7,stone],
     [11,41.1,1.2,marble],[7.6,42.3,6.1,slate],[9.6,48.4,1.23,stone]]){
    rect(clock,w,w,y,h,c);
  }
  for(let j=0;j<4;j++){
    const side=frame(-901,-466,rot+j*Math.PI/2);
    for(const x of [-3.71,0,3.71])f.rod(stone,side(x,42.3,3.91),side(x,48.4,3.91),.59,.47,5);
    f.tri(copper,side(-4.8,49.63,4.8),side(4.8,49.63,4.8),side(0,54,0));
    f.strip(0x474746,16,(t,k)=>side(cos(t*tau)*(k?2.56:2.04),37.65+sin(t*tau)*(k?2.56:2.04),4.98));
    f.rod(slate,side(0,37.65,5.07),side(1.27,38.25,5.07),.14);
    f.rod(slate,side(0,37.65,5.07),side(-.72,39.25,5.07),.11);
  }
  volume(card(clock,10,10,0),54);
  roof(-940,-515,rot+Math.PI/2,51,21,15.34,4.8);
  roof(-961,-449,rot+Math.PI/2,34,15,15.29,3.9);
  roof(-902,-388,rot+.02,40,14,15.48,4.5);
  roof(-935,-415,rot+.05,40,13,15.45,4.6);
  roof(-821,-553,.47,67,19,15.32,5.7,0x914230,0x7b3927);
  roof(-827,-543,2.04,26,17,15.6,5.86);
  roof(-645,-893,.46,76,22,13.1,3.4,0xb75a39,0xa24a33);
  // Cathedral nave and transept. The octagonal spire rises from the
  // southwest, over the surveyed bell tower footprint.
  roof(-806,-921,-1.067,56,14,13.32,8.6,0x616773,0x475361);
  roof(-806,-922,.504,58,12,13.46,6.5,0x54606b,0x3e5059);
  const belfry=frame(-822,-894,.5);
  rect(belfry,13.4,13.4,16.2,14.4,stone);
  rect(belfry,14,14,30.6,.96,marble);
  for(const x of [-6,6])for(const z of [-6,6])f.rod(stone,belfry(x,25,z),belfry(x,39,z),1.48,.12,5);
  f.ring(stone,belfry(0,31.56,0),6.5,31.54,8,.11);
  volume(card(belfry,13,13,0),63.1);
  // Four slender, separated fins of the Civilian War Memorial.
  const memorial=frame(-532.6,-983.8,.51);
  rect(memorial,16,16,.52,1.35,marble);
  for(const x of [-1,1])for(const z of [-1,1]){
    const fin=(u,y,v)=>memorial(x*(2.95-y*.022)+u,y,z*(2.95-y*.022)+v);
    const start=card(fin,4,4,1.87),end=card(fin,1.51,1.51,67);
    for(let j=0;j<4;j++)f.quad(stone,start[j],start[(j+1)%4],end[(j+1)%4],end[j]);
    f.quad(marble,...end);
  }
  field.addDisc(-532.6,983.8,5.7,67);

  // National Gallery. Peristyle facing the Padang, long metallic canopy,
  // two old court wings and the small ribbed oxidised copper dome.
  const hall=frame(-868.6,-732,.508);
  rect(hall,57,123,23.1,.83,stone);
  for(const u of [-25,24])f.quad(0xd8d2be,hall(u-3,24,-61),hall(u-3,24,61),hall(u+3,24,61),hall(u+3,24,-61));
  rect(hall,40,124,23.95,1.24,slate,0xa49b85);
  for(let i=-58;i<60;i+=5)f.quad(0xe3decd,hall(-20,25.24,i),hall(-20,25.24,i+.62),hall(20,25.24,i+.62),hall(20,25.24,i));
  for(let j=0;j<18;j++) {
    const v=j*5.46-46.41;
    f.rod(stone,hall(30.8,3,v),hall(30.8,21.83,v),.99,.87,6);
  }
  rect((u,y,v)=>hall(30.35+u,y,v),4,99,21.82,1.41,stone);
  volume(card(hall,59,124,0),25.2);
  roof(-890,-654,.508+Math.PI/2,31,18,20.6,4.74);
  roof(-918,-607,.508+Math.PI/2,31,18,20.47,4.95);
  roof(-941,-654,.508+Math.PI/2,70,12,20.28,3.19);
  f.ring(slate,V(-903,26,-630),9.35,9.55,24);
  flutes(-903,-630,9.52,25.35,10.68,24,.51,stone);
  f.ring(marble,V(-903,35.49,-630),10.32,1.26,32);
  f.sheet(copper,9,36,(t,u)=>{
    const r=10.07*cos(t*1.45);
    return V(-903+r*cos(u*tau),36.75+10.95*sin(t*1.45),-630+r*sin(u*tau));
  });
  f.ring(stone,V(-903,47.52,-630),1.41,2.35,10,.6);
  f.rod(0x545e62,V(-903,49.78,-630),V(-903,51.9,-630),.43,.09);
  field.addDisc(-903,630,10.4,48);
  field.addDisc(-903,630,3.8,52);
  // Saucer of the new Supreme Court, clearly separate from the old dome.
  const sx=-973.35,sz=-723;
  f.ring(slate,V(sx,34.3,sz),15,7.7,36,25.7);
  f.ring(0x696663,V(sx,42,sz),25.7,3,40,31.3);
  f.ring(stone,V(sx,45,sz),31.3,1.84,40,31.35);
  f.ring(trim,V(sx,46.84,sz),31.35,2.48,40,18);
  f.ring(0x9d9890,V(sx,49.32,sz),18,1.73,40,5);
  cap(V(sx,51.05,sz),5,marble,40);
  field.addDisc(sx,-sz,31.4,49.4);
  field.addDisc(sx,-sz,18,51.1);

  // The circular crown over The Stamford, rooftop dining band, and open
  // service well. A horizontal band remains clear even at table distance.
  const tx=-677.9,tz=-1028.6;
  for(const [y,h,r,r2,c] of [[206,1.06,25.3,25.68,stone],[207.06,6.27,25.68,25.47,0x243b4a],
      [213.33,1.22,25.47,25.9,marble],[214.55,5.47,25.9,25.45,0xd8d7cb],
      [220.02,1.92,25.45,25.1,stone],[221.94,0,25.1,14.3,trim],[221.94,3.95,14.3,14,slate]]){
    f.ring(c,V(tx,y,tz),r,h,48,r2);
  }
  flutes(tx,tz,25.57,207.1,6.2,44,.265,trim);
  cap(V(tx,225.89,tz),14,trim,48);
  field.addDisc(tx,-tz,25.9,222);
  field.addDisc(tx,-tz,14.3,226);
  // Surveyed red/green tennis courts and free-form swimming pools on
  // the podium. One baked mesh avoids a separate renderer per roof.
  for(const p of courts){
    if(p[1]>-1030||p[0]<-780||p[0]>-684)continue;
    const corner=(i,y)=>V(p[i*2],y,p[i*2+1]);
    const uv=(u,v,y=30.42)=>corner(0,y).lerp(corner(1,y),u).lerp(corner(3,y).lerp(corner(2,y),u),v);
    const paint=(c,x,z,w,d,y)=>f.quad(c,uv(x,z,y),uv(x+w,z,y),uv(x+w,z+d,y),uv(x,z+d,y));
    paint(0x507353,-.104,-.102,1.208,1.204,30.23);
    paint(p[0]<-746?0x567451:0xc0553c,0,0,1,1,30.31);
    for(const u of [.025,.963])paint(stone,u,.05,.013,.9);
    for(const v of [.05,.248,.752,.95])paint(stone,.025,v,.95,.008);
    paint(stone,.495,.25,.013,.5);
    f.quad(0x475455,uv(-.03,.5),uv(1.03,.5),uv(1.03,.5,31.5),uv(-.03,.5,31.5));
  }
  function pool(p,y){
    const pts=[];
    for(let i=0;i<p.length;i+=2)pts.push(new T.Vector2(p[i],p[i+1]));
    const center=pts.reduce((v,w)=>v.add(w),new T.Vector2()).multiplyScalar(1/pts.length);
    const at=(i,k,h)=>V(center.x+(pts[i].x-center.x)*k,h,center.y+(pts[i].y-center.y)*k);
    for(const face of T.ShapeUtils.triangulateShape(pts,[])){
      f.tri(0x2ac0c9,...face.map(i=>at(i,1,y)));
    }
    for(let i=0;i<pts.length;i++){
      const j=(i+1)%pts.length;
      f.quad(stone,at(i,1,y),at(i,1.13,y+.14),at(j,1.13,y+.14),at(j,1,y));
      f.quad(0x4a6e38,at(i,1.13,y+.14),at(i,1.46,y+.17),at(j,1.46,y+.17),at(j,1.13,y+.14));
    }
  }
  for(const p of pools){
    if(p[0]<-630&&p[0]>-695&&p[1]<-1020)pool(p,30.49);
    if(p[0]===-352)pool(p,16.88);
    if(p[0]===-149)pool(p,13.19);
    if(p[0]===-86)pool(p,16.83);
  }
  const cityTower=frame(-725.65,-1124.6,.16);
  rect(cityTower,31,33,158,1.25,marble);
  rect(cityTower,20,16,159.25,3.8,slate,trim);
  volume(card(cityTower,20,16,0),163);

  // Long tiled wings either side of the Raffles Hotel gardens.
  const raffles=-.597;
  roof(-581.3,-1209.6,raffles,107,28,20.25,4.83,0xb75137,0x9e3d29);
  for(const side of [-1,1]){
    const p=frame(-581.3,-1209.6,raffles)(side*46,0,0);
    roof(p.x,p.z,raffles+Math.PI/2,35,14.2,20.3,6.1);
  }
  roof(-654,-1247,raffles+Math.PI/2,65,21,22.24,4.11);
  roof(-566,-1303,raffles+Math.PI/2,55,15.6,22.35,4.1);
  roof(-599,-1264,raffles,102,17.1,22.27,4.27);
  roof(-596,-1326,raffles+Math.PI/2,61,26.4,22.21,4.5);
  roof(-558,-1303,raffles,48,15,22.37,4.35);

  // One Raffles Link. A shallow silver vault sweeps between the two
  // splayed edges, with a shaded eave and regularly spaced raised seams.
  const link=(t,u,dy=0)=>{
    const edge=V(-448.4+55.3*t,40.6,-854-97.1*t);
    edge.lerp(V(-412.5+46.1*t,40.6,-820.5-125*t),u);
    edge.x-=4.2*sin(Math.PI*t)*sin(Math.PI*u);
    edge.y+=dy+6.8*sin(Math.PI*u);
    return edge;
  };
  f.sheet(0xbac7ce,16,12,(t,u)=>link(t,u));
  for(const u of [0,1])f.strip(slate,16,(t,k)=>link(t,u,k?0:-.63));
  for(const t of [0,1]){
    f.strip(trim,12,(u,k)=>k?link(t,u):link(t,u).setY(40.12));
  }
  for(let j=0;j<16;j++){
    const t=j/15;
    f.strip(stone,12,(u,k)=>link(t+(k?.005:-.005),u,.16));
    f.rod(marble,link(t,0,-.25),link(t,0,-3.64),.48);
  }
  for(const u of [.13,.18,.72]){
    f.strip(0x728994,16,(t,k)=>link(t,u+k*.031,.11));
  }
  volume([link(0,0),link(1,0),link(1,1),link(0,1)],47.4);

  // Interpret the published NS Square proposal at the former Float site.
  // Face the platform markings towards the seats, with Marina Bay behind.
  if(buildings.some(b=>b.n==='NS Square')){
    const x=-77,z=-466;
    const arc=(a,r,y)=>V(x+r*cos(a),y,z+r*sin(a));
    const fan=(t,r,y)=>arc(-2.83+3.16*t,r,y);
    f.ring(trim,V(x,.19,z),62,4.58,64);
    cap(V(x,4.77,z),62,stone,64);
    const scarlet=0xbc3535;
    for(const [r,w,c] of [[59,2.4,0x917b6d],[53.5,1.5,scarlet],[47,2.4,scarlet],[39,2.7,scarlet]]){
      f.strip(c,64,(t,k)=>arc(t*tau,r+w*k,4.93));
    }
    const stage=frame(x,z,Math.PI+.32);
    const letter=new T.Path();
    letter.moveTo(-6,-10);
    letter.bezierCurveTo(-10,-18,-27,-16,-26,-7);
    letter.bezierCurveTo(-25,1,-5,-2,-5,7);
    letter.bezierCurveTo(-5,16,-23,19,-27,9);
    f.strip(scarlet,36,(t,k)=>{
      const p=letter.getPointAt(t),n=letter.getTangentAt(t),w=k?2.56:-2.56;
      return stage(p.x-n.y*w,4.93,p.y+n.x*w);
    });
    f.strip(scarlet,32,(t,k)=>{
      const a=.12+t*(tau-.82);
      return stage(15+(10.2+5.2*k)*cos(a),4.93,(12.4+5.2*k)*sin(a));
    });
    f.quad(scarlet,stage(14,4.93,.9),stage(14,4.93,5.7),stage(25.65,4.93,5.7),stage(25.65,4.93,.9));
    field.addDisc(x,-z,62,4.87);
    // Stepped banks of seats, broken by access aisles and shaded portals.
    const risers=[0xde5c53,0xd9cec2,0xc6bcb5,0xdfd3cc,0xe16459,0xd0443b,0xb1ada5,
                  0xd0c8bd,0xdb6259,0xc7c1b9,0xcecbc5,0xdf5e52,0xdddad4,0xc9b9ac,0xe07066];
    const level=i=>4.89+1.26*i, radius=i=>62+3.65*i;
    for(let j=0;j<risers.length;j++){
      const r=radius(j),h=level(j);
      f.strip(risers[j],40,(t,k)=>fan(t,k?radius(j+1):r,h));
      f.strip(j%5===1?slate:marble,40,(t,k)=>fan(t,radius(j+1),h+1.26*k));
    }
    for(let j=0;j<=14;j++){
      const t=j/14;
      f.strip(marble,5,(u,k)=>fan(t+(k-.5)*.006,radius(15*u),level(15*u)+.23));
      if(j>0&&j<14){
        const l=j%2?6:11,at=(u,y,v)=>fan(t+u*.0035,radius(l)-v,level(l)+y);
        rect(at,4.8,3.7,-.8,1.9,0x354754,trim);
      }
    }
    // Enclose the ends with a dark gallery and slim vertical fins. The
    // front edge of the gallery reaches the platform before it rises.
    for(const t of [0,1]){
      const sign=t?1:-1;
      f.strip(0x3b4a54,5,(u,k)=>fan(t,radius(15*u),k?level(15*u)+1:2.6));
      f.strip(stone,5,(u,k)=>fan(t+k*.006*sign,radius(15*u),level(15*u)+1.1));
      for(let j=1;j<15;j+=2){
        const r=radius(j);
        f.rod(trim,fan(t,r,2.6),fan(t,r,level(j)+1),.39,.32,4);
      }
    }
    const high=level(15);
    f.strip(slate,40,(t,k)=>fan(t,radius(15),k?high+1.4:4.05));
    f.strip(marble,40,(t,k)=>fan(t,radius(15)+k*2.3,high+1.4));
    // Press gallery overlooking the middle of the fan.
    const gallery=(u,y,v)=>fan(.5+u/370,114.6-v,y);
    rect(gallery,40,6.8,22,4,0x233849,trim);
    rect(gallery,43,8.2,26,.74,marble,stone);
    volume(card(gallery,43,8.2,0),26.74);
    for(let j=0;j<20;j++){
      const a=j/20,b=(j+1)/20;
      for(let l=0;l<15;l+=3)volume([fan(a,radius(l),0),fan(b,radius(l),0),
        fan(b,radius(l+3),0),fan(a,radius(l+3),0)],level(l+3));
    }
    // The bay-facing promenade sits below the planting and colonnade.
    const front=(t,r,y)=>arc(.35+3.08*t,r,y);
    f.strip(0x44533d,44,(t,k)=>front(t,k?61.3:58.7,5.36));
    f.strip(0x766254,44,(t,k)=>front(t,61.3,k?5.36:4.77));
    for(let j=0;j<27;j++){
      const p=front((j+.5)/27,60,5.43);
      f.rod(0x625447,p,p.clone().setY(7.62),.25,.19,4);
      f.rod(j%3?0x506b36:0x748348,p.clone().setY(6.94),p.clone().setY(8.68),1.33,1.91,5);
      cap(p.clone().setY(8.68),1.91,0x6c8a4f,5);
    }
    // A separate upper concourse steps down to the promenade.
    const deck=[[-181,-606],[-84,-608],[43,-598],[67,-583],[43,-522],[61,-421],[41,-420]];
    for(let j=0;j<=28;j++){
      const p=fan(.984-.762*j/28,radius(15)+.6,0);
      deck.push([p.x,p.z]);
    }
    const edge=deck.map(([a,b])=>V(a,18.2,b));
    for(const face of T.ShapeUtils.triangulateShape(deck.map(([a,b])=>new T.Vector2(a,b)),[])){
      f.tri(0xaaa49b,...face.map(i=>edge[i]));
    }
    for(let i=0;i<edge.length;i++){
      const a=edge[i],b=edge[(i+1)%edge.length];
      f.quad(0x445562,a,b,b.clone().setY(2.6),a.clone().setY(2.6));
      f.rod(stone,a,b,.8);
      if(i<6||i===edge.length-1){
        const count=Math.floor(a.distanceTo(b)/4.6);
        for(let j=1;j<count;j++){
          const p=a.clone().lerp(b,j/count);
          f.rod(trim,p.clone().setY(3.4),p,.35,.51,4);
        }
      }
    }
    volume(edge,18.52);
    // Photovoltaic canopies above planted terraces. Individual modules
    // share the same civic batch as the bowl, including in the AR bake.
    for(const [a,b,angle,w,d] of [[-138,-593,-.03,56,16],[-80,-596,-.03,40,14],
        [-31,-589,.08,47,17],[19,-582,.08,40,20],[37,-551,.12,18,28]]){
      const at=frame(a,b,angle);
      rect(at,w,d,18.19,1.2,0x6d7c53,0x60794c);
      rect(at,w-1,d-1,19.38,1.65,slate,trim);
      const cols=Math.round(w/7);
      for(let j=0;j<cols;j++){
        const start=-w/2+.94+(w-1.88)*j/cols,stop=start+(w-1.88)/cols-.33;
        for(const side of [-1,1]){
          const end=(d/2-.92)*side;
          f.quad(j%3?0x455d76:0x536e89,at(start,21.57,.21*side),at(stop,21.57,.21*side),
            at(stop,21.23,end),at(start,21.23,end));
        }
      }
      volume(card(at,w,d,0),21.57);
    }
    const pool=frame(48,-450,-.17);
    rect(pool,12.7,47,18.17,1,trim,stone);
    f.quad(0x3c9daf,...card(pool,10.2,44,19.36));
    volume(card(pool,12.7,47,0),19.36);
  }

  // Millenia's glazed pyramid follows the four surveyed corners. The
  // stepped clearance narrows towards the cap, as do the mullions.
  const millenia=buildings.find(b=>b.n==='Millenia Tower');
  if(millenia){
    const base=millenia.p, apex=V(89.2,223,-954.4);
    const ring=t=>[0,2,4,6].map(i=>V(base[i],191,-base[i+1]).lerp(apex,t));
    const stops=[0,.12,.21,.28,.35,.42,.49,.56,.63,.7,.77,.84,.91,.96];
    for(let i=0;i<stops.length-1;i++){
      const a=ring(stops[i]),b=ring(stops[i+1]);
      for(let side=0;side<4;side++){
        const j=(side+1)%4;
        f.quad(i===0?slate:0xa5b6bb,a[side],a[j],b[j],b[side]);
        f.rod(i<2?slate:marble,a[side],a[j],.34);
      }
    }
    f.quad(stone,...ring(.96));
    for(let side=0;side<4;side++){
      const a=ring(0),p=a[side],q=a[(side+1)%4];
      for(let j=0;j<7;j++){
        const start=p.clone().lerp(q,j/7);
        f.rod(marble,start,start.clone().lerp(apex,.95),j?.22:.42,.15);
      }
      f.rod(marble,p.clone().setY(.14),p,1.16,1.16,5);
    }
    for(let j=0;j<5;j++)volume(ring(j*.2),191+(j+1)*6.4);
  }
  // Suntec's five fingers. The stepped towers have small open service
  // wells and slab parapets. The lower square tower has a gridded skylight.
  for(const b of buildings)if(b.site==='suntec'&&b.h===181){
    const p=b.p,c=V(0,181,0),rim=[];
    for(let i=0;i<p.length;i+=2){
      rim.push(V(p[i],181.1,-p[i+1]));c.x+=2*p[i]/p.length;c.z-=2*p[i+1]/p.length;
    }
    const at=frame(c.x,c.z,c.x< -30?-1.245:-.24);
    for(let i=0;i<rim.length;i++){
      const a=rim[i],k=rim[(i+1)%rim.length];
      f.rod(marble,a,k,.89,.89,4);
      f.quad(0x879575,a,k,k.clone().lerp(c,.25),a.clone().lerp(c,.25));
    }
    rect(at,21,14,181.17,1.74,0x889799,0x737f7d);
    rect((u,h,v)=>at(u-5,h,v),8.6,10,182.91,1.58,marble,trim);
    for(const dx of [2.8,8])for(const dz of [-3.1,3.1]){
      const pt=at(dx,182.91,dz);
      f.ring(trim,pt,2.29,1.2,10,1.77);
      cap(V(pt.x,184.11,pt.z),1.77,slate,10);
    }
    volume(card(at,21,14,0),184.5);
  }
  const fifth=frame(-170.06,-1163.85,.517);
  rect(fifth,54,54,72.11,1.07,trim,0x788581);
  rect(fifth,29,29,73.18,.92,marble,0x657f90);
  for(let i=-3;i<=3;i++){
    const d=i*4.74;
    f.rod(stone,fifth(-14.45,74.18,d),fifth(14.45,74.18,d),.25);
    f.rod(stone,fifth(d,74.18,-14.45),fifth(d,74.18,14.45),.25);
  }
  for(let j=0;j<4;j++)for(let i=-2;i<=2;i++){
    const a=frame(-170.06,-1163.85,.517+j*Math.PI*.5)(i*8.69,73.18,21.5);
    f.ring(marble,a,3.3,1.7,10,2.74);
    cap(V(a.x,74.88,a.z),2.74,slate,10);
  }
  volume(card(fifth,53,53,0),74.9);
  const gold=0xeeb342;
  const fountain=(t,r,h)=>V(-64.4+r*cos(t*tau),h,-1190.2+r*sin(t*tau));
  f.strip(0x948270,48,(u,k)=>fountain(u,23.35+3.41*k,.54));
  f.sheet(gold,6,48,(v,t)=>fountain(t,17.3+1.1*cos(tau*v),6+1.1*sin(tau*v)));
  for(let i=0;i<4;i++){
    const a=i*.25+.093;
    f.rod(0xc68a31,fountain(a,2.6,.46),fountain(a,16.96,5.91),1.24,1.08,6);
  }
  f.ring(gold,fountain(0,0,.44),3.62,1.4,16,4.63);
  field.addDisc(-64.4,1190.2,18.4,7.1);

  // The grass spiral follows the pump house's surveyed open courtyard.
  // The roof contains only one small fan of solar collectors to the south.
  const pump=buildings.find(b=>b.n==='Marina Barrage Pump House');
  if(pump){
    const pts=[],top=[];
    for(let i=0;i<pump.p.length;i+=2){
      const x=pump.p[i],z=-pump.p[i+1];
      pts.push(new T.Vector2(x,z));top.push(V(x,18,z));
    }
    for(const face of T.ShapeUtils.triangulateShape(pts,[])){
      f.tri(0x84a541,...face.map(i=>top[i]));
    }
    for(let i=0;i<top.length;i++){
      const a=top[i],b=top[(i+1)%top.length];
      f.quad(stone,a,b,b.clone().setY(16.84),a.clone().setY(16.84));
    }
    volume(top,18.1);
    const bank=(u,r,h)=>V(1236+r*cos(.67+u*.86),h,389+r*sin(.67+u*.86));
    f.strip(marble,26,(u,k)=>bank(u,57+24*k,18.18));
    for(let j=0;j<12;j++){
      f.strip(0x365971,2,(u,k)=>bank((j+.88*k)/12,58+21*u,18.39));
    }
    f.sheet(marble,6,12,(u,v)=>V(1215+23*u-7*v,18.23+8*sin(u*Math.PI)*(1-v),298-8*u+27*v));
    field.addDisc(1222,-308,11,25.7);
    const crossing=frame(1441,296.5,-.629);
    rect(crossing,285,10.8,5.1,1.27,0xa0b8c2,marble);
    for(const z of [-5,5])f.rod(stone,crossing(-142,6.83,z),crossing(142,6.83,z),.43);
    for(let j=0;j<8;j++){
      const u=-111.8+j*33.8;
      rect((a,h,v)=>crossing(u+a,h,v),8.6,14.1,8.46,1.14,trim,stone);
    }
    // Only the part within the world bounds enters the collision map.
    field.addPolygon(card(crossing,285,10.8,0).flatMap(p=>[p.x,-p.z]),6.8,5.1);
  }

  // Separate translucent-looking skylights on the exhibition centre.
  // Retain their existing surveyed top in the collision map.
  for(const b of buildings)if(suntecLight(b)){
    const p=b.p,center=V(0,33,0),rim=[];
    for(let i=0;i<p.length;i+=2){
      rim.push(V(p[i],28.36,-p[i+1]));
      center.x+=2*p[i]/p.length;center.z-=2*p[i+1]/p.length;
    }
    for(let j=0;j<rim.length;j++){
      const a=rim[j],k=rim[(j+1)%rim.length];
      f.tri(j%2?0xbac8d3:0x839aaf,a,k,center);
      f.rod(marble,a,center,.39,.28);
      f.rod(trim,a,k,.25);
    }
  }
  // Carry the two road bridges behind the Helix on paired concrete piers.
  // Use the actual road vertices so split carriageways, ramps and moving
  // traffic stay together in the phone, race, and miniature models.
  const positions=streets.attributes.position;
  const vertex=i=>new T.Vector3().fromBufferAttribute(positions,i);
  for(const {crossing,base,end,width} of streets.userData.runs){
    if(!crossing)continue;
    const express=crossing==='sheares',thickness=express?2.16:1.58;
    const step=express?53:44;
    for(let i=base;i+2<end;i+=2){
      const a=vertex(i),b=vertex(i+1),c=vertex(i+2),d=vertex(i+3);
      const top=Math.max(a.y,c.y);
      if(top<1.1)continue;
      const at=(u,v,h=0)=>{
        const p=a.clone().lerp(b,u).lerp(c.clone().lerp(d,u),v);
        p.y+=h;
        return p;
      };
      f.quad(0x596069,at(0,0,-thickness),at(1,0,-thickness),at(1,1,-thickness),at(0,1,-thickness));
      for(const edge of [0,1]){
        const inset=edge?1-.4/width:.4/width;
        f.quad(0x97958c,at(edge,0,-thickness),at(edge,1,-thickness),at(edge,1,-.36),at(edge,0,-.36));
        f.quad(marble,at(edge,0,-.36),at(edge,1,-.36),at(edge,1,.79),at(edge,0,.79));
        f.quad(stone,at(edge,0,.79),at(edge,1,.79),at(inset,1,.79),at(inset,0,.79));
      }
      // Keep collision steps below a metre on the ramps. The flight floor
      // already rules out passing beneath these low spans.
      const parts=Math.max(1,Math.ceil(Math.abs(a.y-c.y)));
      for(let j=0;j<parts;j++){
        const s=j/parts,t=(j+1)/parts,l=at(0,s),r=at(1,t);
        volume([l,at(1,s),r,at(0,t)],Math.max(l.y,r.y)+.79);
      }
      const y0=-(a.z+b.z)/2,y1=-(c.z+d.z)/2;
      for(let n=Math.ceil(Math.min(y0,y1)/step)*step;n<Math.max(y0,y1);n+=step){
        const p=at(.5,(n-y0)/(y1-y0),-thickness);
        if(p.y<2.4)continue;
        const angle=Math.atan2(b.z-a.z,b.x-a.x);
        const base=frame(p.x,p.z,angle);
        rect(base,6,4.8,-.4,1.42,trim);
        rect(base,3.4,2.83,.99,p.y-2.39,0xb4b3aa);
        for(const side of [-1,1]){
          for(const axis of [-1,1]){
            f.quad(trim,base(1.7*side,p.y-1.4,1.41*axis),base(0,p.y-1.4,1.41*axis),
              base(0,p.y,1.68*axis),base(width*.39*side,p.y,1.68*axis));
          }
          f.quad(0xabab9f,base(1.7*side,p.y-1.4,-1.41),base(1.7*side,p.y-1.4,1.41),
            base(width*.39*side,p.y,1.68),base(width*.39*side,p.y,-1.68));
        }
      }
    }
  }
  // Broad parapets around the Esplanade road bridge and the lower,
  // curving pedestrian deck on its bay side. Deck height in city.js is 9.
  const drive=frame(-600.55,-438.1,.19);
  for(const side of [-1,1]){
    rect((x,y,z)=>drive(x+side*18.9,y,z),2.7,252,7.1,2.19,trim,stone);
    f.rod(stone,drive(side*20.1,10.4,-126),drive(side*20.1,10.4,126),.27,.27,5);
    for(let z=-126;z<=126;z+=6)f.rod(marble,drive(side*20.1,9.26,z),drive(side*20.1,10.42,z),.14);
    for(let j=-3;j<=3;j++) {
      const z=j*33.7;
      rect((u,y,v)=>drive(u+side*9,y,v+z),12.51,4.8,-.35,6.24,trim);
      f.rod(marble,drive(side*9,5.82,z),drive(side*9,8.96,z),7,9,9);
    }
  }
  rect(drive,36,251,6.47,2.27,0xb5aea1,0x787773);
  rect(drive,1.08,251,8.82,.86,trim,marble);
  volume(card(drive,40,251,0),10.4);
  const walkway=new T.CatmullRomCurve3([[-565,-326],[-571,-350],[-576,-396],[-574,-437],[-558,-489],[-541,-521],[-524,-544]]
    .map(([x,z],j)=>V(x,1.37+sin(j*Math.PI/6)*4.12,z)));
  const foot=(u,x,h=0)=>{
    const p=walkway.getPoint(u),axis=walkway.getTangent(u);
    return p.add(V(-axis.z*x,h,axis.x*x));
  };
  f.strip(0xe0d6bb,42,(u,k)=>foot(u,k?3.18:-3.18));
  for(const side of [-1,1]){
    f.strip(marble,42,(u,k)=>foot(u,side*3.18,k?.14:-.96));
    f.strip(trim,42,(u,k)=>foot(u,side*3.12,k?1.28:1.14));
    for(let j=0;j<=73;j++){
      const u=j/73;
      f.rod(trim,foot(u,side*3.12,.05),foot(u,side*3.12,1.21),.057);
    }
    for(const u of [.17,.41,.64,.86])f.rod(trim,foot(u,side*1.66,-6),foot(u,side*1.66,-.38),.68,1.44,6);
  }
  f.strip(0x8c9295,42,(u,k)=>foot(u,k?3.18:-3.18,-.96));
  for(const end of [0,1])f.strip(stone,1,(u,k)=>foot(end,6.36*(u-.5),k?0:-1.42));
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.69,side:T.DoubleSide});
  const mesh=f.mesh(mat,'Civic District · roofs and bridges');
  group.add(mesh);
  return night=>mat.color.setHex(night?0x8e98b5:0xffffff);
}

export const suntecLight=b=>!b.n&&b.m===28&&b.h===33&&b.p[0]>-360&&b.p[0]<-145&&b.p[1]>940&&b.p[1]<1154;
