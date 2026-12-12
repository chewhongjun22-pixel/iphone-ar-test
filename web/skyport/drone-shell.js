// Close and fleet versions share the DL-01 motor centres, landing footprint
// and rotor plane. Build in the source model's units with the nose along +Z.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Finish codes are also consumed by the web fragment shader. The native
// exporter needs only vertex colour and glow, so keep those separately.
const paint=(hex,finish=1,glow=0)=>({colour:new T.Color(hex),finish,glow});
const weave=paint(0x29374a,0), shell=paint(0x34445a), blue=paint(0x182338);
const alloy=paint(0x8797a9,2), titanium=paint(0x354359,2), copper=paint(0xcb6836,2);
const rubber=paint(0x121824,3), inset=paint(0x070d15,3), trim=paint(0xffffff,4,1);
const optic=paint(0x123552,5), white=paint(0xb5ebff,6,.5), red=paint(0xff3018,6,.5);
const green=paint(0x29ffb0,6,.5), decal=paint(0x1d2a3d,7);
const halfPi=Math.PI/2, yAxis=new T.Vector3(0,1,0);

// Each mark has a solid diffuser and a short, view-dependent glow. Keep
// both on the same mounting points when changing the motor bell dimensions.
function lights(mounts){
  const marks=[
    {x:0,y:.346,z:.682,w:.218,h:.03,mat:white,r:.146},
    {x:0,y:.365,z:-.671,w:.365,h:.037,mat:red,r:.205}
  ];
  for(const {x,z} of mounts)marks.push({
    x,y:.377,z:z+Math.sign(z)*.171,w:.111,h:.027,r:.156,
    mat:z>0?white:x>0?red:green
  });
  return marks;
}

export function beaconGeometry(mounts,fix){
  const pos=[],uv=[],col=[],radius=[],direction=[];
  for(const lamp of lights(mounts)){
    for(const corner of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){
      pos.push(lamp.x,lamp.y,lamp.z+Math.sign(lamp.z)*.014);
      uv.push(...corner);col.push(...lamp.mat.colour.toArray());
      radius.push(lamp.r);direction.push(0,0,Math.sign(lamp.z));
    }
  }
  const g=new T.BufferGeometry();
  for(const [name,array,n] of [['position',pos,3],['normal',direction,3],['uv',uv,2],
      ['color',col,3],['radius',radius,1]])g.setAttribute(name,new T.Float32BufferAttribute(array,n));
  return g.applyMatrix4(fix);
}

// Rounded hard-surface parts with planar centres and curved chamfers. Extra
// vertices only at the edge bands, where they catch the environment light.
function fillet(w,h,d,r) {
  if(!r)return new T.BoxGeometry(w,h,d);
  const g=new T.BoxGeometry(w,h,d,3,3,3);
  const p=g.attributes.position,n=g.attributes.normal;
  const outer=new T.Vector3(w/2,h/2,d/2),inner=outer.clone().subScalar(r);
  const a=new T.Vector3(),normal=new T.Vector3();
  for(let i=0;i<p.count;i++){
    a.fromBufferAttribute(p,i);
    normal.set(0,0,0);
    for(const k of ['x','y','z']){
      const sign=Math.sign(a[k]);
      if(Math.abs(a[k])>outer[k]*.8)normal[k]=sign;
      a[k]=inner[k]*sign;
    }
    normal.normalize();
    a.addScaledVector(normal,r);
    p.setXYZ(i,a.x,a.y,a.z);
    n.setXYZ(i,normal.x,normal.y,normal.z);
  }
  return g;
}

export function coatGeometry(geometry,coating) {
  const g=geometry.index?geometry.toNonIndexed():geometry;
  for(const name in g.attributes)if(!['position','normal','uv'].includes(name))g.deleteAttribute(name);
  const p=g.attributes.position,n=g.attributes.normal,count=p.count;
  const colour=new Float32Array(count*3);
  const glow=new Float32Array(count).fill(coating.glow);
  const finish=new Float32Array(count).fill(coating.finish);
  const uv=g.attributes.uv;
  for(let i=0;i<count;i++){
    coating.colour.toArray(colour,3*i);
    if(coating.finish===0){
      // Project a continuous weave along each part before merging meshes.
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      const side=Math.abs(n.getX(i))>.65, top=Math.abs(n.getY(i))>.65;
      const u=side?z:x,v=top?z:y;
      uv.setXY(i,(u+v)*3.8,(u-v)*3.8);
    }
  }
  g.setAttribute('color',new T.BufferAttribute(colour,3));
  g.setAttribute('glow',new T.BufferAttribute(glow,1));
  g.setAttribute('finish',new T.BufferAttribute(finish,1));
  return g;
}

export function buildShell(mounts,high){
  const parts=[];
  const add=(g,mat,x,y,z,ry=0,rx=0,rz=0)=>{
    const part=coatGeometry(g,mat);
    part.rotateZ(rz).rotateX(rx).rotateY(ry).translate(x,y,z);
    parts.push(part);
  };
  const box=(w,h,d,mat,x,y,z,r=0,ry=0,rx=0,rz=0)=>
    add(fillet(w,h,d,high?Math.min(r,w*.46,h*.46,d*.46):0),mat,x,y,z,ry,rx,rz);
  const cyl=(top,base,h,mat,x,y,z,segments=24,rx=0,rz=0)=>
    add(new T.CylinderGeometry(top,base,h,high?segments:Math.min(segments,10)),mat,x,y,z,0,rx,rz);
  const rod=(a,b,r1,r2,mat,sides=10)=>{
    const p=new T.Vector3(...a),q=new T.Vector3(...b),v=q.clone().sub(p),mid=p.lerp(q,.5);
    const g=new T.CylinderGeometry(r2,r1,v.length(),high?sides:6);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(yAxis,v.normalize()));
    add(g,mat,mid.x,mid.y,mid.z);
  };
  const deck=(w,d,cut,depth,y,b,mat)=>{
    const points=[[-w+cut,-d],[w-cut,-d],[w,-d+cut],[w,d-cut],
      [w-cut,d],[-w+cut,d],[-w,d-cut],[-w,-d+cut]];
    const shape=new T.Shape(points.map(([x,z])=>new T.Vector2(x,z)));
    const g=new T.ExtrudeGeometry(shape,{depth,steps:1,bevelEnabled:high&&b>0,
      bevelSegments:2,bevelSize:b,bevelThickness:b});
    add(g,mat,0,y,0,0,-halfPi);
  };
  // A continuous orange gasket between the two carbon plates. The raised
  // shoulders are separate so the black intake slots read from a chase view.
  deck(.426,.63,.14,.093,.072,.021,weave);
  deck(.434,.632,.14,.027,.188,.004,trim);
  deck(.414,.615,.15,.061,.226,.014,blue);
  deck(.385,.594,.17,.111,.300,.026,shell);
  deck(.342,.539,.155,.051,.435,.023,weave);
  box(.54,.206,.832,rubber,0,-.05,-.068,.049);
  box(.442,.112,.37,blue,0,-.133,.33,.033);
  box(.56,.109,.087,blue,0,.336,.613,.032);
  box(.41,.041,.036,inset,0,.345,.662,.012);
  box(.5,.114,.082,inset,0,.343,-.627,.025);
  for(const l of lights(mounts))box(l.w,l.h,.022,l.mat,l.x,l.y,l.z,.009);
  for(const s of [-1,1]){
    box(.072,.025,.68,trim,s*.267,.507,-.005,.01);
    box(.042,.092,.61,blue,s*.406,.36,0,.015);
    if(!high)continue;
    box(.018,.026,.425,titanium,s*.323,.494,-.057,.004);
    box(.025,.028,.122,white,s*.422,.354,.212,.009);
    box(.043,.041,.19,trim,s*.403,.4,.28,.008,0,-.09);
    for(let j=0;j<3;j++)box(.019,.054,.023,inset,s*.426,.36,-.25+j*.053,0,0,-.32);
    add(new T.PlaneGeometry(.242,.072),decal,s*.428,.361,.012,s*halfPi);
    for(const z of [-.43,.43]){
      cyl(.029,.029,.014,titanium,s*.212,.504,z,12);
      cyl(.014,.014,.005,inset,s*.212,.513,z,6);
    }
    // Lower battery pack retention bands and sockets.
    box(.565,.196,.065,titanium,0,-.055,-.08+s*.245,.012);
    box(.217,.051,.037,inset,s*.128,.313,-.663,.008);
    for(let j=0;j<3;j++)box(.139,.008,.012,titanium,s*.128,.302+j*.016,-.685);
    for(const z of [-.34,.34])box(.074,.074,.098,rubber,s*.44,.194,z,.018,s*Math.sign(z)*.78);
    // Small hinged aerials seated at the rear of the enclosure.
    rod([s*.166,.442,-.491],[s*.29,.627,-.772],.017,.009,titanium);
    rod([s*.244,.56,-.664],[s*.317,.664,-.825],.022,.016,blue);
    rod([s*.306,.648,-.8],[s*.318,.666,-.828],.017,.017,trim);
  }
  if(high){
    box(.377,.025,.47,blue,0,.506,-.04,.01);
    add(new T.PlaneGeometry(.351,.135),decal,0,.52,-.018,0,-halfPi);
    for(let j=0;j<5;j++)box(.316,.01,.012,inset,0,.51,.263+j*.035);
    // Rear battery meter, visible between the two aerials.
    for(let j=0;j<4;j++)box(.044,.008,.024,j===3?blue:green,(j-1.5)*.065,.512,-.402);
  }

  // Suspended camera, with nested stepped rings and a coated front element.
  const axis=.071;
  box(.55,.079,.206,weave,0,.223,.643,.023);
  for(const s of [-1,1]){
    box(.078,.228,.185,shell,s*.244,.141,.671,.033);
    cyl(.101,.101,.074,blue,s*.244,axis,.692,24,0,halfPi);
    if(high){
      cyl(.072,.072,.022,titanium,s*.285,axis,.692,32,0,halfPi);
      cyl(.055,.055,.023,trim,s*.293,axis,.692,24,0,halfPi);
      cyl(.032,.032,.022,inset,s*.302,axis,.692,16,0,halfPi);
      cyl(.019,.019,.015,alloy,s*.309,axis,.692,6,0,halfPi);
    }
  }
  box(.407,.339,.323,blue,0,axis,.682,.067);
  const barrel=(r1,r2,h,z,mat)=>cyl(r1,r2,h,mat,0,axis,z,48,halfPi);
  barrel(.153,.17,.074,.844,titanium);
  barrel(.15,.15,.069,.909,rubber);
  barrel(.142,.151,.021,.948,trim);
  barrel(.129,.141,.019,.968,titanium);
  barrel(.122,.127,.011,.983,inset);
  if(high){
    barrel(.111,.111,.006,.991,copper);
    barrel(.101,.103,.006,.997,rubber);
    for(let i=0;i<28;i++){
      const a=i*Math.PI/14;
      box(.012,.013,.052,titanium,Math.cos(a)*.15,axis+Math.sin(a)*.15,.911,0,0,0,a);
    }
  }
  add(new T.CircleGeometry(.096,high?48:16),optic,0,axis,1.001);

  for(const mount of mounts){
    const {x,z}=mount,sx=Math.sign(x),sz=Math.sign(z);
    const yaw=Math.atan2(x,z),span=Math.hypot(x,z);
    const arm=(w,h,d,mat,t,y,r=0,lane=0)=>box(w,h,d,mat,
      t*x+lane*z/span,y,t*z-lane*x/span,r,yaw);
    arm(.191,.129,span*.65,weave,.651,.15,.029);
    arm(.265,.16,.225,blue,.408,.161,.028);
    arm(.255,.174,.045,trim,.481,.164,.011);
    arm(.252,.156,.231,blue,.91,.167,.024);
    arm(.181,.075,.325,titanium,.661,.235,.014);
    arm(.205,.03,.246,weave,.659,.285,.011);
    if(high){
      arm(.041,.011,.614,trim,.681,.22,.004,.058);
      for(const lane of [-.082,.082]){
        arm(.015,.022,.31,alloy,.66,.26,.004,lane);
        arm(.025,.018,.201,trim,.65,.298,.004,lane);
      }
      for(let k=0;k<5;k++)arm(.116,.02,.014,inset,.602+k*.026,.301);
      for(const t of [.369,.436]){
        cyl(.026,.026,.018,alloy,t*x,.247,t*z,12);
        cyl(.013,.013,.005,inset,t*x,.258,t*z,6);
      }
    }
    // Soft feet and swept bracing, meeting the arm at a broad rubber boss.
    arm(.165,.082,.149,rubber,.745,.064,.018);
    rod([.741*x,.048,.741*z],[.836*x,-.371,.806*z],.065,.034,weave);
    if(high){
      rod([.627*x,.087,.627*z],[.782*x,-.37,.785*z],.022,.018,titanium);
      rod([.799*x,-.205,.781*z],[.808*x,-.255,.789*z],.052,.049,trim);
    }
    box(.283,.063,.127,rubber,.82*x,-.377,.8*z,.02,-sx*sz*.34);
    // Motor bells, copper windings, knurled edges and recessed prop fasteners.
    cyl(.185,.117,.106,titanium,x,.155,z);
    cyl(.177,.181,.058,blue,x,.222,z);
    cyl(.155,.155,.102,copper,x,.288,z,32);
    cyl(.169,.173,.081,blue,x,.365,z,32);
    cyl(.125,.168,.045,titanium,x,.426,z,32);
    cyl(.069,.094,.071,alloy,x,.475,z,24);
    cyl(.037,.044,.039,rubber,x,.523,z,6);
    cyl(.175,.175,.019,trim,x,.35,z,32);
    cyl(.128,.11,.031,sz>0?white:sx>0?red:green,x,.106,z,24);
    if(!high)continue;
    cyl(.183,.187,.014,alloy,x,.207,z,32);
    cyl(.166,.167,.012,alloy,x,.402,z,32);
    cyl(.047,.047,.009,trim,x,.515,z,16);
    cyl(.021,.021,.012,titanium,x,.543,z,6);
    for(let j=0;j<16;j++){
      const a=j*Math.PI/8,dx=Math.sin(a),dz=Math.cos(a);
      box(.025,.084,.022,blue,x+dx*.155,.287,z+dz*.155,0,a,0,.16);
      if(j%2===0)box(.023,.01,.04,inset,x+dx*.11,.448,z+dz*.11,0,a);
    }
    for(let j=0;j<3;j++)cyl(.156,.156,.007,j===1?alloy:titanium,x,.258+j*.03,z,32);
  }
  const geometry=mergeGeometries(parts);
  for(const part of parts)part.dispose();
  return geometry;
}

// Camera-independent, mipmapped two-over-two twill. The first two channels
// encode the cylindrical fibres, the third the alternating specular response.
export function carbonTexture(){
  const n=128,pixels=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=(x+y*n)*4;
    const cross=((Math.floor(x/16)+Math.floor(y/16))%4)<2;
    const axis=cross?x:y,along=cross?y:x;
    const a=((axis+.5)%16)/16,curve=Math.cos(a*Math.PI);
    const fleck=Math.sin(axis*2.87+Math.sin(along*Math.PI/64)*.75);
    pixels[i]=128+(cross?curve*100:0);
    pixels[i+1]=128+(cross?0:curve*100);
    pixels[i+2]=Math.round(38+Math.sin(a*Math.PI)*(cross?184:109)+fleck*13);
    pixels[i+3]=255;
  }
  const tex=new T.DataTexture(pixels,n,n);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;
  tex.generateMipmaps=true;tex.needsUpdate=true;
  return tex;
}

export function insigniaTexture(){
  // A small vector stencil avoids depending on a local typeface or a font
  // load race. The same artwork is legible on either shoulder and the deck.
  const w=512,h=192,pixels=new Uint8Array(w*h*4);
  const ivory=[235,241,247,255],copper=[255,114,41,255],cut=[0,0,0,0];
  function shape(points,colour=ivory,slant=.14){
    const left=points.map(([x,y])=>[x+(116-y)*slant,y]);
    for(let y=0;y<h;y++){
      const edges=[];
      for(let i=0;i<left.length;i++){
        const [x0,y0]=left[i],[x1,y1]=left[(i+1)%left.length];
        if((y0>y)!==(y1>y))edges.push(x0+(x1-x0)*(y-y0)/(y1-y0));
      }
      edges.sort((a,b)=>a-b);
      for(let k=0;k<edges.length;k+=2)
        for(let x=Math.ceil(edges[k]);x<edges[k+1];x++)pixels.set(colour,4*((h-y-1)*w+x));
    }
  }
  shape([[12,12],[76,12],[103,39],[103,90],[77,116],[12,116]]);
  shape([[35,34],[66,34],[79,47],[79,82],[66,95],[35,95]],cut);
  shape([[119,12],[144,12],[144,94],[197,94],[197,116],[119,116]]);
  shape([[202,54],[242,54],[242,75],[202,75]],copper);
  shape([[273,12],[328,12],[346,30],[346,98],[328,116],[273,116],[255,98],[255,30]]);
  shape([[288,34],[313,34],[321,42],[321,86],[313,94],[288,94],[280,86],[280,42]],cut);
  shape([[361,34],[384,12],[403,12],[403,116],[378,116],[378,47],[361,62]]);
  for(const x of [419,447,475])shape([[x,12],[x+17,12],[x+17,116],[x,116]],copper);
  // SKYPORT, engineered to read as a second line even from a few pixels.
  const lettering=[
    [[8,0],[0,0],[0,5],[8,5],[8,10],[0,10]],
    [[0,0],[0,10],null,[0,6],[8,0],null,[3,4],[8,10]],
    [[0,0],[4,5],[8,0],null,[4,5],[4,10]],
    [[0,10],[0,0],[8,0],[8,5],[0,5]],
    [[0,0],[8,0],[8,10],[0,10],[0,0]],
    [[0,10],[0,0],[8,0],[8,5],[0,5],null,[3,5],[8,10]],
    [[0,0],[8,0],null,[4,0],[4,10]]
  ];
  lettering.forEach((path,index)=>{
    for(let j=1;j<path.length;j++){
      if(!path[j]||!path[j-1])continue;
      const [a,b]=path[j-1],[c,d]=path[j],x=15+index*55;
      const scale=3.3/Math.hypot(c-a,d-b),dx=(c-a)*scale,dy=(d-b)*scale;
      const p=x+a*4,q=137+b*4,r=x+c*4,s=137+d*4;
      shape([[p-dx-dy,q-dy+dx],[p-dx+dy,q-dy-dx],[r+dx+dy,s+dy-dx],[r+dx-dy,s+dy+dx]],ivory,0);
    }
  });
  shape([[407,176],[449,131],[491,176],[449,156]],copper,0);
  const tex=new T.DataTexture(pixels,w,h);
  tex.name='DL-01';tex.colorSpace=T.SRGBColorSpace;
  tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;
  tex.generateMipmaps=true;tex.needsUpdate=true;
  return tex;
}
