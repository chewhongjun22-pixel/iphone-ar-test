// Close and fleet versions share the DL-01 motor centres, landing footprint
// and rotor plane. Build in the source model's units with the nose along +Z.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Finish codes are also consumed by the web fragment shader. The native
// exporter needs only vertex colour and glow, so keep those separately.
const paint=(hex,finish=1,glow=0)=>({colour:new T.Color(hex),finish,glow});
const weave=paint(0x29374a,0), porcelain=paint(0xe0e2dc), blue=paint(0x182338);
const alloy=paint(0x8797a9,2), titanium=paint(0x354359,2), copper=paint(0xcb6836,2);
const rubber=paint(0x121824,3), inset=paint(0x070d15,3), trim=paint(0xffffff,4,1);
const sensor=paint(0x193854,2), optic=paint(0x123552,5), white=paint(0xb5ebff,6,.5), red=paint(0xff3018,6,.5);
const green=paint(0x29ffb0,6,.5), decal=paint(0x1d2a3d,7);
const halfPi=Math.PI/2, yAxis=new T.Vector3(0,1,0);

// Each mark has a solid diffuser and a short, view-dependent glow. Keep
// both on the same mounting points when changing the motor bell dimensions.
function lights(mounts){
  const marks=[
    {x:0,y:.307,z:.738,w:.221,h:.018,mat:white,r:.146},
    {x:0,y:.31,z:-.759,w:.364,h:.028,mat:red,r:.205}
  ];
  for(const {x,z} of mounts)marks.push({
    x,y:.377,z:z+Math.sign(z)*.165,w:.105,h:.027,r:.156,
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
      uv.setXY(i,(u+v)*6.2,(u-v)*6.2);
    }
  }
  g.setAttribute('color',new T.BufferAttribute(colour,3));
  g.setAttribute('glow',new T.BufferAttribute(glow,1));
  g.setAttribute('finish',new T.BufferAttribute(finish,1));
  return g;
}

// DL-01 mount centres and its first rotor from vendor/dl01-model.js.
// The fleet shares one rotor. Building the entire lab demonstration for
// this part also built hundreds of unused meshes, labels and outlines.
export function rotorAssembly(){
  const mounts=[[-1.14,-.94],[1.14,-.94],[-1.14,.94],[1.14,.94]]
    .map(([x,z])=>new T.Vector3(x,.47,z));
  const cap=paint(0x99aaca,2),blade=paint(0x263348,0);
  const parts=[
    coatGeometry(new T.CylinderGeometry(.075,.075,.06,40).translate(0,.01,0),cap),
    coatGeometry(new T.CylinderGeometry(.025,.025,.075,40).translate(0,.02,0),cap)
  ];
  for(const side of [-1,1]){
    const shape=new T.Shape();
    shape.moveTo(.04*side,-.035);
    shape.bezierCurveTo(.3*side,-.12,.66*side,-.09,.72*side,.005);
    shape.bezierCurveTo(.64*side,.11,.24*side,.07,.04*side,.035);
    shape.closePath();
    const foil=new T.ExtrudeGeometry(shape,{depth:.018,bevelEnabled:true,
      bevelThickness:.008,bevelSize:.01,bevelSegments:2,steps:1});
    parts.push(coatGeometry(foil.rotateX(-halfPi),blade),
      coatGeometry(new T.BoxGeometry(.11,.02,.065).rotateY(.07*side).translate(side*.62,.014,0),trim));
  }
  return {mounts,rotor:mergeGeometries(parts)};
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
    add(new T.CylinderGeometry(top,base,h,high?segments:Math.min(segments,7)),mat,x,y,z,0,rx,rz);
  const rod=(a,b,r1,r2,mat,sides=10)=>{
    const p=new T.Vector3(...a),q=new T.Vector3(...b),v=q.clone().sub(p),mid=p.lerp(q,.5);
    const g=new T.CylinderGeometry(r2,r1,v.length(),high?sides:6);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(yAxis,v.normalize()));
    add(g,mat,mid.x,mid.y,mid.z);
  };
  // Loft the fairing and spars through rounded cross-sections. One row
  // gives Z, half-width, centre Y, top rise, bottom drop and lateral sweep.
  // Partial skins follow the exact same stations as their underlying shell.
  const loft=(rows,mat,options={})=>{
    const {yaw=0,power=.68,arc,offset=0}=options;
    const segments=high?(options.segments??20):arc?2:8;
    const pos=[],uv=[],idx=[];
    const unit=x=>Math.sign(x)*Math.abs(x)**power;
    for(let i=0;i<rows.length;i++){
      const [z,w,y,r,d=r,x=0]=rows[i];
      const a=arc?arc(i,rows[i]):[-Math.PI,Math.PI];
      const start=pos.length/3;
      for(let j=0;j<=segments;j++){
        const theta=a[0]+(a[1]-a[0])*j/segments;
        const h=Math.cos(theta);
        pos.push(x+(w+offset)*unit(Math.sin(theta)),y+((h<0?d:r)+offset)*unit(h),z);
        uv.push(j/segments,i/(rows.length-1));
        if(!i||!j)continue;
        const last=start+j,k=last-segments-1;
        idx.push(k-1,last-1,last,k-1,last,k);
      }
    }
    if(!arc){
      // Separate end caps give crisp shoulders at the motor seats.
      for(const end of [0,rows.length-1]){
        const k=pos.length/3;
        for(let j=0;j<segments;j++){
          const i=((segments+1)*end+j)*3;
          pos.push(pos[i],pos[i+1],pos[i+2]);
          uv.push(.5,.5);
          if(j>1)idx.push(k,k+(end?j:j-1),k+(end?j-1:j));
        }
      }
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setIndex(idx);geo.computeVertexNormals();
    add(geo,mat,0,0,0,yaw);
  };
  const stripe=(rows,mat,centre,width,yaw=0,offset=.004,segments=3)=>{
    const arc=i=>{
      const a=Array.isArray(centre)?centre[i]:centre;
      return [a-width,a+width];
    };
    loft(rows,mat,{arc,yaw,offset,segments});
  };

  // The central carbon tub carries the battery and a floating ceramic
  // shell. Both versions share these break lines, visible in a chase view.
  const hull=[
    [-.734,.188,.268,.093,.071],[-.68,.306,.245,.145,.113],
    [-.508,.381,.214,.167,.195],[-.245,.404,.195,.147,.283],
    [.069,.388,.184,.145,.322],[.32,.415,.203,.157,.253],
    [.51,.392,.239,.106,.143],[.68,.281,.274,.066,.071],[.716,.212,.29,.04,.037]
  ];
  const cowl=[
    [-.712,.211,.318,.066,.031],[-.66,.314,.332,.106,.048],
    [-.49,.377,.34,.151,.066],[-.219,.401,.345,.194,.054],
    [.067,.403,.349,.196,.058],[.305,.424,.356,.156,.049],
    [.489,.416,.343,.122,.055],[.636,.341,.329,.082,.037],[.711,.237,.312,.043,.024]
  ];
  loft(hull,weave);
  loft(cowl,porcelain);
  if(high)loft([[-.568,.203,.018,.093,.123],[-.46,.297,.006,.142,.163],
    [.113,.302,-.015,.117,.188],[.339,.225,.019,.137,.15]],rubber);
  stripe(cowl,blue,0,.43,0,.007,8);
  for(const s of [-1,1]){
    // Vary the stripe width across the shoulders to give the airframe a
    // clear front and rear. In multiplayer the material takes the pilot ID.
    stripe(cowl,trim,[.7,.676,.601,.58,.63,.794,.935,1.06,1.14].map(a=>a*s),.127);
    stripe(cowl,trim,1.6*s,.19,0,.006);
    if(high)stripe(hull,blue,1.41*s,.24);
  }
  // Rubber camera brow, paired forward sensors and flush signal lamps.
  box(.448,.075,.046,inset,0,.306,.708,.019);
  box(.482,.095,.058,inset,0,.302,-.721,.021);
  for(const l of lights(mounts))box(l.w,l.h,.022,l.mat,l.x,l.y,l.z,.008);
  for(const s of [-1,1]){
    if(high)box(.129,.092,.065,blue,s*.24,.317,.679,.016,-s*.44);
    cyl(.047,.055,.027,titanium,s*.235,.321,.701,20,halfPi);
    if(high)cyl(.04,.043,.008,inset,s*.235,.321,.718,18,halfPi);
    cyl(.031,.032,.009,sensor,s*.235,.321,.723,16,halfPi);
    box(.188,.028,.038,trim,s*.213,.24,-.688,.005,-s*.51);
    if(!high)continue;
    cyl(.006,.008,.003,white,s*.227,.33,.728,10,halfPi);
    // Slim horizontal seam below the ceramic cover.
    stripe(cowl,titanium,1.384*s,.027,0,.009,2);
    stripe(cowl,rubber,1.807*s,.033,0,.009,2);
    // Curved shoulder vents and a bayonet-style battery latch.
    box(.027,.119,.366,rubber,s*.393,.222,-.122,.01);
    for(let i=0;i<6;i++)box(.019,.086,.017,titanium,s*.41,.222,
      -.245+i*.048,0,0,-.39);
    box(.045,.041,.131,trim,s*.315,.058,-.124,.013);
    box(.068,.131,.206,blue,s*.281,.018,-.12,.003);
    box(.022,.015,.126,white,s*.423,.339,.252,.004,0,-.061);
    box(.026,.088,.271,blue,s*.413,.365,.16,.01);
    add(new T.PlaneGeometry(.211,.071),decal,s*.428,.364,.16,s*halfPi);
    for(const z of [-.462,.393]){
      cyl(.026,.025,.014,alloy,s*.244,.437,z,12);
      cyl(.013,.013,.004,inset,s*.244,.445,z,6);
    }
    // Recessed rear radiator. The illuminated red bar sits above it.
    box(.193,.082,.067,inset,s*.098,.193,-.681,.009);
    for(let i=0;i<3;i++)box(.179,.009,.024,titanium,s*.098,.169+i*.023,-.72);
    box(.083,.049,.069,alloy,s*.186,.355,-.694,.01);
    // Short, swept aerials keep the plane of each rotor clear.
    rod([s*.181,.358,-.698],[s*.217,.472,-.894],.029,.018,titanium);
    rod([s*.203,.423,-.827],[s*.258,.53,-1.02],.031,.018,blue);
    rod([s*.253,.52,-1.007],[s*.259,.532,-1.026],.019,.018,trim);
  }
  if(high){
    // Matte service hatch on the spine and a legible vector wordmark.
    box(.371,.019,.362,blue,0,.546,-.067,.008);
    add(new T.PlaneGeometry(.319,.119),decal,0,.557,-.073,Math.PI,-halfPi);
    for(let j=0;j<4;j++){
      box(.043,.016,.023,j===3?rubber:green,(j-1.5)*.06,.515,-.418,.004,0,-.15);
      box(.237,.017,.023,inset,0,.541-j*.008,.162+.046*j,.005,0,.128);
    }
  }
  // Suspended, three-axis survey camera. The gimbal hangs below the
  // flight electronics and the lens sits inside a stepped focus collar.
  const axis=-.016;
  box(.456,.089,.33,weave,0,.182,.481,.023);
  if(high)cyl(.181,.169,.074,titanium,0,.136,.515,24);
  if(high)cyl(.164,.163,.048,rubber,0,.111,.525,24);
  for(const s of [-1,1]){
    box(.072,.196,.273,blue,s*.269,.067,.562,.03,0,.27);
    cyl(.112,.121,.081,titanium,s*.262,axis,.654,24,0,halfPi);
    if(high){
      cyl(.094,.097,.016,rubber,s*.305,axis,.654,24,0,halfPi);
      cyl(.073,.077,.023,porcelain,s*.318,axis,.654,24,0,halfPi);
      cyl(.047,.05,.022,trim,s*.326,axis,.654,20,0,halfPi);
      cyl(.031,.033,.017,blue,s*.334,axis,.654,16,0,halfPi);
      cyl(.014,.014,.014,alloy,s*.341,axis,.654,6,0,halfPi);
    }
  }
  box(.453,.385,.336,blue,0,axis,.637,.084);
  const barrel=(r1,r2,h,z,mat)=>cyl(r1,r2,h,mat,0,axis,z,high?40:10,halfPi);
  if(high)barrel(.182,.192,.064,.824,titanium);
  barrel(.182,.182,high?.064:.119,high?.888:.861,rubber);
  barrel(.176,.181,.015,.927,trim);
  if(high)barrel(.161,.175,.025,.944,titanium);
  barrel(.149,.162,high?.017:.069,.965,inset);
  if(high){
    barrel(.144,.148,.008,.977,alloy);
    barrel(.137,.141,.008,.985,blue);
    barrel(.129,.132,.006,.992,copper);
    barrel(.123,.125,.004,.997,rubber);
    for(let j=0;j<32;j++){
      const a=j*Math.PI/16;
      box(.011,.009,.057,titanium,Math.cos(a)*.182,axis+Math.sin(a)*.182,.888,0,0,0,a);
    }
  }
  add(new T.CircleGeometry(high?.12:.145,high?48:16),optic,0,axis,1.001);

  for(const {x,z} of mounts){
    const sx=Math.sign(x),sz=Math.sign(z);
    const yaw=Math.atan2(x,z),span=Math.hypot(x,z);
    // Sweep opposite pairs away from the body centre, then turn the arms
    // back onto the established motor axes. The same stations support both
    // the graphite spar and the removable upper fairing.
    const sign=-sx*sz;
    const spar=[
      [.341*span,.153,.191,.135,.101,0],
      [.428*span,.134,.179,.136,.092,sign*.046],
      [.528*span,.105,.169,.114,.081,sign*.091],
      [.704*span,.085,.173,.091,.07,sign*.099],
      [.843*span,.106,.194,.089,.071,sign*.047],
      [.947*span,.134,.209,.055,.085,0],
      [span,.141,.2,.07,.082,0]
    ];
    loft(high?spar:[spar[0],spar[2],spar[3],spar[5]],weave,{yaw,power:.65,segments:14});
    const shoulder=spar.slice(0,4);
    stripe(shoulder,porcelain,0,1.286,yaw,high?.012:.024,8);
    stripe(spar.slice(1,6),trim,-sign*.47,.207,yaw,high?.019:.036,3);
    if(high){
      stripe(spar.slice(1,4),inset,sign*.54,.196,yaw,.014,3);
      stripe(spar.slice(3),alloy,sign*1.19,.11,yaw,.006);
      const cap=(w,h,d,mat,t,y,lane)=>box(w,h,d,mat,t*x+lane*z/span,
        y,t*z-lane*x/span,0,yaw,.1);
      for(let k=0;k<4;k++)cap(.036,.011,.012,rubber,.529+k*.034,.286-.0047*k,sign*.144);
      for(const k of [1,4]){
        const [dist,,cy,top,,lane]=spar[k];
        const a=(dist*x+lane*z)/span,b=(dist*z-lane*x)/span;
        cyl(.023,.023,.012,titanium,a,cy+top+.014,b,10);
        cyl(.01,.01,.005,inset,a,cy+top+.021,b,6);
      }
      // The lower fork leaves a sliver of sky visible below the swept arm.
      rod([x*.399,.082,z*.398],[x*.905,.121,z*.891],.034,.026,titanium);
    }
    // Tapered struts and short compliant landing pads.
    const knee=[.806*x,-.218,.831*z],foot=[.869*x,-.338,.883*z];
    rod([.694*x,.143,.729*z],high?knee:foot,.061,.028,weave);
    if(high)rod(knee,foot,.029,.034,titanium);
    if(high){
      rod([x*.808,.15,z*.859],knee,.021,.014,titanium);
      rod(knee,[.822*x,-.251,.845*z],.036,.035,trim);
    }
    box(.196,.046,.089,rubber,foot[0],-.349,foot[2],.018,-sx*sz*.32);

    // Compact, machined motor bells. Fine details sit on the pilot asset
    // only. Even the distant fleet keeps the colour ring and status light.
    if(!high){
      cyl(.166,.123,.212,blue,x,.216,z);
      cyl(.172,.172,.042,trim,x,.331,z);
      cyl(.093,.168,.127,titanium,x,.416,z);
      continue;
    }
    cyl(.163,.106,.096,titanium,x,.154,z);
    cyl(.159,.162,.046,blue,x,.221,z);
    cyl(.149,.152,.097,copper,x,.286,z,28);
    cyl(.166,.167,.082,weave,x,.365,z,28);
    cyl(.105,.163,.043,titanium,x,.427,z,24);
    cyl(.064,.087,.061,alloy,x,.469,z,22);
    cyl(.036,.041,.031,rubber,x,.505,z,6);
    cyl(.169,.169,.019,trim,x,.335,z,28);
    cyl(.101,.097,.015,sz>0?white:sx>0?red:green,x,.107,z,20);
    cyl(.166,.166,.01,alloy,x,.208,z,28);
    cyl(.163,.165,.01,alloy,x,.405,z,28);
    cyl(.078,.082,.018,rubber,x,.478,z,22);
    cyl(.043,.045,.011,trim,x,.505,z,16);
    cyl(.024,.024,.01,titanium,x,.524,z,6);
    for(let j=0;j<14;j++){
      const a=j*Math.PI/7,dx=Math.sin(a),dz=Math.cos(a);
      box(.035,.086,.022,blue,x+dx*.15,.286,z+dz*.15,0,a,0,.22);
      if(j%2===0)box(.027,.009,.042,inset,x+dx*.121,.436,z+dz*.121,0,a,.58);
    }
    for(let j=0;j<3;j++)cyl(.152,.152,.006,j===1?alloy:titanium,x,.254+j*.029,z,22);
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
