// Original game miniatures in local model units. The exercise colours are
// repeated on the bibs, pennants and rotor guards so they read at street level.
import * as T from './three.module.js';
import {Kit,DECK,release} from './model.js';
import {team,kind,teams,position,boosted} from './flags.js';
import {clamp,xOf,zOf,seed,cell} from './city.js';
import {done,effects,runnerAt} from './crossing.js';

const boot=0x192220,slate=0x293432,olive=0x59603d,moss=0x798055,sand=0xb6b487;
const chalk=0xeff2da,gum=0x39442a,glass=0x1f393f;
const tint=id=>parseInt(teams[team(id)].colour.slice(1),16);
const mat=new T.Matrix4(),base=new T.Matrix4();
// Irregular patches of olive drill fabric. Keep the pattern in model
// space so it cannot slide when a piece moves.
function fieldCloth(){
  const size=64,values=new Uint8Array(size*size*4),r=seed(9308);
  values.fill(163);
  for(let i=0;i<126;i++){
    const c=[94,119,169,209,238][Math.floor(r()*5)];
    let x=Math.floor(r()*size),y=Math.floor(r()*size);
    for(let j=0;j<4;j++){
      const w=1+Math.floor(r()*6),h=1+Math.floor(r()*4);
      for(let a=0;a<w;a++)for(let b=0;b<h;b++){
        const at=((y+b)%size*size+(x+a)%size)*4;
        values[at]=values[at+1]=values[at+2]=c;
      }
      x+=1+Math.floor(r()*3);y+=Math.floor(r()*3);
    }
  }
  const print=new T.DataTexture(values,size,size);
  print.magFilter=T.NearestFilter;print.minFilter=T.LinearMipmapLinearFilter;print.generateMipmaps=true;
  print.wrapS=print.wrapT=T.RepeatWrapping;print.needsUpdate=true;
  const cloth=new T.MeshLambertMaterial();
  cloth.onBeforeCompile=shader=>{
    shader.uniforms.uWeave={value:print};
    shader.vertexShader='varying vec2 vPatch;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 panelSize = vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      vec3 point = position * panelSize;
      vec3 n = abs(normal);
      vPatch = n.y>.6 ? point.xz : (n.x>.6 ? point.zy : point.xy);
      vPatch = vPatch * .59 + instanceMatrix[3].xy;
    `);
    shader.fragmentShader='uniform sampler2D uWeave; varying vec2 vPatch;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 albedo=diffuseColor.rgb;
      if(albedo.g>albedo.r*.98 && albedo.g>albedo.b*1.55 && albedo.r>.045){
        float cloth=texture2D(uWeave,vPatch).r;
        diffuseColor.rgb *= .31+cloth*1.09;
        diffuseColor.rgb += vec3(.048,.039,.022)*max(0.,cloth-.73);
      }
    `);
  };
  return cloth;
}
const fabric=fieldCloth();

// Record just the parts that move. A whole section shares one instanced
// mesh for its limbs, including boots and jointed strides.
function joint(k,list,type,axis,pivot,fn,draw){
  const data=k.shapes[type],a=data.length/10;
  draw();list.push({type,a,b:data.length/10,axis,pivot,fn});
}
function articulated(k,list){
  const group=k.group(false,fabric);
  for(const entry of list){
    const m=group.children.find(v=>v.userData.primitive===entry.type);
    entry.mesh=m;entry.data=m.instanceMatrix.array.slice(entry.a*16,entry.b*16);
  }
  group.userData.animate=(seconds,walking)=>{
    for(const {mesh,a,b,data,axis,pivot,fn} of list){
      const [x,y,z]=pivot,angle=fn(seconds,walking);
      if(axis==='x')mat.makeRotationX(angle);else mat.makeRotationY(angle);
      const e=mat.elements;
      mat.setPosition(x-x*e[0]-y*e[4]-z*e[8],y-x*e[1]-y*e[5]-z*e[9],z-x*e[2]-y*e[6]-z*e[10]);
      for(let i=a;i<b;i++)mesh.setMatrixAt(i,base.fromArray(data,(i-a)*16).premultiply(mat));
      mesh.instanceMatrix.needsUpdate=true;
    }
  };
  group.children.forEach(m=>{m.frustumCulled=false});
  return group;
}
function section(colour,single=false){
  const k=new Kit(),joints=[];
  for(let n=0;n<(single?1:4);n++){
    const x=single?0:(n%2?1:-1)*.69,z=single?0:(n<2?.78:-.78)+(n%2?-.27:.19);
    const skin=[0xb37149,0x855238,0xe7b87b,0x995f43][n];
    const cloth=[moss,olive,0x686c47,0x707950][n];
    const stride=(t,w)=>w?Math.sin(t*17+n*1.74):.09*(n%2?1:-1);
    k.place(x,0,z);
    // Webbing, day pack, helmet, name tape and coloured exercise bib.
    k.box(0,1.115,0,.448,.577,.294,cloth);
    k.box(0,1.16,.021,.47,.4,.342,gum);
    k.box(0,1.157,-.223,.372,.455,.172,olive);
    k.box(0,1.27,-.315,.354,.16,.045,cloth);
    k.box(0,1.28,-.345,.25,.081,.02,colour);
    k.box(0,1.072,-.319,.306,.182,.052,moss);
    if(single){
      k.box(0,1.157,-.355,.355,.355,.033,colour);
      for(const side of [-1,1])for(const y of [1.09,1.22])
        k.box(side*.064,y,-.376,.167,.044,.016,chalk,0,0,side*-.51);
    }
    for(const s of [-1,1]){
      k.box(s*.112,1.075,-.354,.026,.174,.019,gum);
      k.box(s*.122,1.316,-.35,.051,.016,.011,chalk);
      k.box(s*.155,1.575,-.108,.055,.124,.09,slate);
    }
    // A small two-tone exercise flash on the sleeve and a helmet band.
    k.box(0,1.642,-.216,.196,.028,.031,colour);
    k.box(0,1.15,.197,.42,.092,.024,colour);
    k.box(0,.895,.003,.468,.083,.347,boot);
    k.box(0,1.53,.039,.314,.321,.29,skin);
    k.box(0,1.582,.185,.337,.089,.032,glass);
    k.box(0,1.49,-.099,.327,.195,.112,boot);
    k.add(5,0,1.702,.016,.45,.32,.464,cloth);
    k.add(4,0,1.643,.045,.455,.082,.51,olive);
    k.box(.032,1.667,.282,.115,.063,.024,colour);
    k.box(-.094,1.759,.134,.109,.063,.096,gum);
    k.box(.056,1.803,-.069,.16,.049,.119,sand);
    for(const s of [-1,1]){
      k.box(.15*s,1.232,-.01,.068,.355,.419,0x494d36);
      k.box(s*.146,1.009,.184,.114,.165,.106,olive);
      k.box(s*.147,1.093,.195,.121,.048,.114,moss);
      const px=s*.119,arm=s*.291;
      joint(k,joints,0,'x',[x,.89,z],(t,w)=>s*stride(t,w)*.57,()=>{
        k.box(px,.676,0,.19,.405,.205,cloth);
        k.box(px,.334,0,.168,.41,.171,olive);
        k.box(px,.502,.078,.187,.18,.088,gum);
        k.box(px,.154,.026,.185,.208,.244,boot);
        k.box(px,.067,.07,.19,.114,.318,slate);
        for(let i=0;i<3;i++)k.box(px+s*.042,.79-i*.104,.106,.068,.086,.01,[moss,gum,sand][i]);
      });
      joint(k,joints,0,'x',[x,1.34,z],(t,w)=>-s*stride(t,w)*.52-.08,()=>{
        k.box(arm,1.206,.009,.153,.37,.193,cloth,0,.13);
        k.box(arm,1.27,.022,.161,.092,.198,colour);
        k.box(arm+s*.083,1.199,.022,.014,.033,.106,0xde3d37);
        k.box(arm+s*.083,1.169,.022,.014,.031,.106,chalk);
        k.box(arm,1.084,-.018,.158,.158,.185,olive);
        k.box(arm,.947,.049,.134,.289,.151,cloth,0,-.49);
        k.box(arm,.838,.147,.15,.159,.169,slate);
      });
    }
  }
  const group=articulated(k,joints);
  const march=group.userData.animate;
  group.userData.animate=(t,w)=>{
    march(t,w);
    group.position.y+=w?.0018*Math.abs(Math.sin(t*17)):0;
  };
  return group;
}
function tank(colour){
  const k=new Kit(),joints=[];
  k.place(0,0,0);
  // A small tracked exercise piece with a raised scoring pod and pennant.
  k.box(0,.829,0,2.57,.92,5.64,gum);
  k.box(0,1.167,.082,3.2,.55,5.98,olive);
  k.box(0,1.31,2.83,2.41,.43,1.02,moss,0,.35);
  k.box(0,1.432,.003,2.76,.39,4.77,moss);
  k.box(0,.866,3.001,2.47,.328,.658,olive,0,-.46);
  for(const s of [-1,1]){
    const lane=s*1.408;
    k.box(lane,.538,.018,.595,.74,5.46,boot);
    for(const sign of [-1,1])k.box(lane,.57,sign*2.747,.589,.257,.941,slate,0,-sign*.73);
    for(let i=-10;i<=10;i++){
      k.box(lane,.106,i*.254,.626,.149,.202,slate);
      k.box(lane+.29*s,.146,i*.254,.065,.112,.164,0x4c5047);
    }
    for(let n=-3;n<=3;n++){
      const z=n*.774;
      for(const [offset,size,tone] of [[0,.812,0x171d1e],[.058,.65,0x586243],[.089,.308,0x737b58],[.112,.147,gum]]){
        k.add(4,lane+s*(.255+offset),.54,z,size,.119,size,tone,0,0,Math.PI/2);
      }
    }
    for(let n=0;n<6;n++){
      const z=(n-2.5)*.92;
      k.box(lane+s*.23,1.132,z,.256,.487,.875,n%3===1?moss:olive);
      k.box(lane+s*.364,1.083,z+.128,.022,.217,.546,[gum,sand,olive,moss,gum,moss][n]);
      k.box(lane+s*.37,1.258,z-.24,.03,.134,.315,n%3?moss:gum);
      k.box(lane+s*.373,1.299,z+.35,.04,.077,.079,sand);
      k.box(lane+s*.37,1.299,z-.35,.04,.077,.079,sand);
      k.box(lane+s*.371,1.017,z-.131,.029,.184,.135,gum);
    }
    for(let j=0;j<5;j++){
      k.box(lane,.626+j*.076,-2.98-j*.061,.622,.041,.089,0x535951,0,.62);
      k.box(lane,.627+j*.076,2.98+j*.061,.622,.041,.089,0x535951,0,-.62);
    }
    k.box(lane,1.424,0,.763,.165,5.988,olive);
    k.box(lane,1.524,1.998,.691,.051,.57,colour);
    k.box(lane,1.57,2.83,.587,.156,.297,slate);
    k.box(lane,1.564,2.997,.415,.117,.057,chalk);
    k.box(lane,1.318,-3.019,.502,.259,.122,slate);
    k.box(lane,1.354,-3.089,.248,.139,.069,0xff3428);
    k.box(lane+s*.168,1.354,-3.089,.089,.139,.069,0xffbf56);
    k.box(lane,.637,-3.125,.644,.56,.064,0x282f29);
    k.box(lane,.729,-3.166,.515,.056,.048,gum);
    k.box(lane,1.557,-1.01,.535,.156,1.63,gum);
    for(let n=0;n<7;n++)k.box(lane,1.663,-1.662+n*.218,.493,.045,.078,moss);
    k.box(s*.841,1.664,-1.99,.804,.106,.77,slate);
    for(let n=0;n<6;n++)k.box(s*.841,1.729,-2.297+.119*n,.756,.041,.055,gum);
  }
  k.box(0,.962,-2.976,2.208,.678,.156,gum);
  k.box(0,1.193,-3.078,1.985,.227,.07,boot);
  for(let n=0;n<18;n++)k.box(-.935+n*.11,1.193,-3.12,.043,.191,.04,olive);
  for(const s of [-1,1]){
    k.box(.761*s,.847,-3.068,.494,.168,.128,olive);
    k.box(.761*s,.858,-3.139,.359,.061,.039,sand);
    k.box(.857*s,1.569,-2.722,.933,.164,.208,slate);
    k.box(.857*s,1.657,-2.722,.382,.024,.211,colour);
  }
  k.box(0,.84,-3.105,.766,.298,.045,slate);
  k.box(0,.874,-3.137,.526,.038,.021,0xc54535);
  k.box(0,.805,-3.137,.526,.04,.021,chalk);
  k.add(4,0,1.722,.259,2.465,.327,2.688,gum);
  k.box(0,1.983,.201,2.354,.53,2.695,olive);
  k.add(2,0,2.24,.213,2.551,.427,2.825,moss);
  k.box(0,2.236,1.451,1.76,.23,.457,gum,0,.31);
  k.box(0,2.26,1.695,.753,.108,.056,glass);
  k.box(0,2.464,.424,.327,.049,1.812,colour);
  // Soft stowage, high-visibility bands and a number panel on the rear.
  k.box(0,2.079,-1.305,2.248,.624,.459,gum);
  k.box(0,2.076,-1.568,1.048,.481,.106,slate);
  k.box(-.316,2.072,-1.626,.093,.32,.034,chalk);
  k.box(-.061,2.202,-1.626,.224,.069,.034,chalk);
  k.box(-.105,2.053,-1.626,.081,.283,.034,chalk,0,0,-.31);
  k.box(.316,2.074,-1.626,.236,.358,.034,colour);
  for(let n=0;n<3;n++)k.box(0,1.66,-1.747-.235*n,.449,.084,.132,olive);
  for(const s of [-1,1]){
    k.box(s*1.163,2.058,.382,.193,.533,2.474,moss,s*.095,0,-s*.164);
    k.box(s*1.269,2.065,.32,.078,.339,.539,colour,s*.095);
    k.box(s*.843,2.274,-.955,.606,.372,.589,gum);
    k.box(s*.813,2.118,-1.482,.513,.535,.409,olive);
    k.box(s*.818,2.418,-1.48,.49,.107,.381,moss);
    k.box(s*.813,2.208,-1.709,.462,.14,.061,colour);
    k.box(s*.81,2.021,-1.696,.071,.233,.037,gum);
    k.box(s*.49,1.573,2.662,.224,.085,.695,s>0?chalk:0xc94530,0,.35);
  }
  k.post(-.455,2.461,-.289,.818,.105,gum);k.post(-.455,2.536,-.289,.68,.093,olive);
  k.post(.58,2.54,.143,.552,.238,slate);k.post(.58,2.691,.143,.597,.101,colour);
  k.post(-.903,2.824,-.907,.045,1.579,slate);
  k.box(-.903,3.385,-1.284,.031,.438,.752,colour);
  k.box(-.903,3.333,-1.381,.035,.085,.555,chalk);
  k.post(1.024,2.797,-.803,.035,1.544,boot);
  k.post(1.024,3.599,-.803,.066,.092,sand);
  return articulated(k,joints);
}
function drone(colour){
  const k=new Kit(),joints=[];
  k.place(0,0,0);
  k.box(0,0,0,1.18,.543,1.923,slate);
  k.add(2,0,.333,0,1.317,.37,2.131,moss);
  k.box(0,.503,-.092,.77,.105,1.102,olive);
  k.box(0,.563,.254,.676,.036,.244,colour);
  k.box(0,.314,-.801,1.034,.248,.385,gum);
  k.box(0,.436,-.817,.673,.04,.209,colour);
  for(let n=0;n<6;n++)k.box(-.333+.132*n,.124,-.975,.078,.154,.043,olive);
  k.box(0,-.082,-.997,.502,.093,.064,0xfe7651);
  k.box(0,.152,.947,.857,.236,.094,glass);
  k.box(0,.153,1.001,.428,.073,.046,chalk);
  for(const s of [-1,1]){
    k.box(.518*s,-.452,-.05,.119,.621,.144,slate,0,0,s*.25);
    k.box(.589*s,-.745,-.05,.11,.118,1.101,boot);
    k.box(.587*s,.096,-.12,.216,.314,.976,olive);
    k.box(.587*s,.122,-.263,.24,.348,.183,colour);
    for(const v of [-1,1]){
      const x=s*1.57,z=v*1.57;
      k.box(x*.519,.064,z*.519,.237,.242,2.408,gum,s*v*Math.PI/4);
      k.box(x*.75,.199,z*.75,.312,.129,.342,colour,s*v*Math.PI/4);
      k.post(x,.086,z,.475,.647,slate);k.post(x,.326,z,.51,.125,colour);
      k.post(x,.525,z,.183,.265,gum);
      joint(k,joints,0,'y',[x,.501,z],(t,m)=>t*(m?35:24)*s*v,()=>{
        k.box(x,.525,z,2.13,.074,.169,0x202425);
        for(const end of [-1,1])k.box(x+.997*end,.536,z,.179,.08,.171,chalk);
      });
      for(let n=0;n<20;n++){
        const a=n*Math.PI*.1;
        k.box(x+Math.sin(a)*1.178,.41,z+Math.cos(a)*1.178,.381,.104,.071,n%5?colour:slate,a);
      }
    }
  }
  return articulated(k,joints);
}
export function miniature(id){
  const unit=[section,tank,drone][kind(id)](tint(id));
  unit.name=kind(id)===2?'Kite':kind(id)===1?'Tapir':'Rimba';
  return unit;
}

function flag(colour){
  const k=new Kit();
  k.place(0,0,0);k.post(0,.018,0,.124,.035,slate);k.post(0,.207,0,.016,.398,chalk);
  k.post(0,.41,0,.027,.031,colour);
  k.box(.081,.33,0,.16,.122,.009,colour);k.box(.062,.351,.001,.069,.015,.012,chalk);
  k.box(.187,.328,.011,.064,.122,.009,colour,-.31);
  return k.group(false);
}
const white=0xf4fff9;
// Baked translucent contact patches. They move with each foot group and
// the tracks without forcing a second render of the town's shadow map.
function shadowPatch(foot){
  const size=64,rgba=new Uint8Array(size*size*4);
  const centres=foot?[[-.415,-.348],[.415,-.632],[-.415,.568],[.415,.298]]:[[0,0]];
  for(let i=0;i<size*size;i++){
    const x=i%size*2/size-1,z=Math.floor(i/size)*2/size-1;
    const power=foot?2:4,w=foot?.44:1,h=foot?.36:1;
    const d=Math.min(...centres.map(([a,b])=>((x-a)/w)**power+((z-b)/h)**power));
    rgba.set([255,255,255,Math.floor(141*clamp(1-d,0,1)**2)],4*i);
  }
  const mask=new T.DataTexture(rgba,size,size);
  mask.minFilter=mask.magFilter=T.LinearFilter;mask.needsUpdate=true;
  return mask;
}
const patches=[shadowPatch(true),shadowPatch(false)];
function contact(k){
  const shadow=new T.Mesh(new T.PlaneGeometry(2,2).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({color:0x060b09,map:patches[k],transparent:true,depthWrite:false}));
  Object.assign(shadow.userData,{ownGeometry:true,ownMaterial:true});
  return shadow;
}
function ring(width,colour){
  const geo=new T.RingGeometry(1-width,1,42).rotateX(-Math.PI/2);
  const mat=new T.MeshBasicMaterial({color:colour,depthWrite:false,transparent:true,side:T.DoubleSide});
  const mesh=new T.Mesh(geo,mat);
  Object.assign(mesh.userData,{ownGeometry:true,ownMaterial:true});return mesh;
}
export class FieldPieces{
  constructor(world){
    this.group=new T.Group();world.add(this.group);
    this.models=Array.from({length:6},(_,id)=>{
      const model=miniature(id),halo=ring(.09,tint(id)),pulse=ring(.13,white),shadow=kind(id)===2?null:contact(kind(id));
      this.group.add(model,halo,pulse);if(shadow)this.group.add(shadow);
      return {model,halo,pulse,shadow,marker:new T.Vector3(),angle:null};
    });
    this.flags=[];this.selected=-1;
  }
  sync(g){
    for(const [i,post] of g.posts.entries()){
      const old=this.flags[i];
      if(!old||old.owner!==post.owner){
        if(old){release(old.pole);release(old.band)}
        const colour=tint(post.owner*3),pole=flag(colour),band=ring(.093,colour);
        this.group.add(pole,band);this.flags[i]={owner:post.owner,pole,band};
      }
      const {pole,band}=this.flags[i];
      pole.position.set(xOf(post.i)+.247,DECK,zOf(post.i)-.261);
      band.scale.setScalar(.454);band.position.set(xOf(post.i),DECK+.008,zOf(post.i));
      band.material.opacity=.86;
    }
  }
  animate(g,t,follow,reduced,ratio,dt){
    for(const u of g.units){
      const id=u.id,k=kind(id),air=k===2,side=team(id)===0?1:-1;
      const item=this.models[id],{model,halo,pulse,shadow,marker}=item;
      const p=position(u,t),moving=t<u.arrive,small=follow>=0?1:clamp(145/ratio,1,1.45);
      const crossing=moving?Math.min(1,(u.arrive-t)/270):0;
      const r=(air?.048:k===0?.051:.042)*small;
      const spread=air?1:1-.6*Math.min(1,Math.max(0,t-u.start)/330,crossing);
      const x=p.x-side*(air?.187:k===1?.11:.153)*spread,z=p.z+side*(air?.11:k===1?.088:-.143)*spread;
      const bob=(!reduced&&air?Math.cos(t*.003+id)*.024:0);
      const y=air?2.26+bob:DECK+.002;
      model.position.set(x,y,z);model.scale.setScalar(r);
      const diff=item.angle==null?0:Math.atan2(Math.sin(p.angle-item.angle),Math.cos(p.angle-item.angle));
      item.angle=item.angle==null||reduced||!dt?p.angle:item.angle+diff*(1-Math.exp(-dt*17));
      model.rotation.set(air?.138*crossing:0,item.angle,air?-.18*diff*crossing:0,'YXZ');
      model.userData.animate(reduced?0:t/1000,moving&&!reduced);
      const rx=k===1?.187:.146;
      halo.position.set(x,DECK+.013,z);halo.scale.setScalar(rx*small);
      halo.visible=!air&&follow<0;halo.material.opacity=id===this.selected?1:.6;
      if(shadow){
        shadow.position.set(x,DECK+.004,z);
        shadow.scale.set((k===1?.138:.086)*small,1,(k===1?.207:.088)*small);shadow.rotation.y=item.angle;
      }
      const active=boosted(u,t);
      pulse.visible=follow<0&&(active||id===this.selected);
      pulse.position.set(x,air?y-.075:DECK+.014,z);
      const phase=reduced?0:(t%840)/840;
      pulse.scale.setScalar(rx*small*(1.12+(active?.61*phase:0)));
      pulse.material.opacity=active?1-phase:.78;
      marker.set(x,y+[.102,.147,.046][k]*small,z);
    }
  }
  dispose(){release(this.group)}
}

// Light hoops, checkered exit and translucent board effects for Crossing.
// The static pieces are batched and rebuilt only on a marker change.
const bright=new T.MeshBasicMaterial({color:0xffffff});
const warm=0xff9844,sea=0x4af7cb;
function courseArt(g){
  const k=new Kit();
  for(const [n,i] of g.course.entries()){
    const exit=n===4,col=!n?warm:exit?(done(g)?sea:0x89a8be):g.marks.includes(n)?sea:0xffed98;
    const x=xOf(i),z=zOf(i);
    k.place(x,DECK+.01,z);
    for(const s of [-1,1]){
      k.box(.272*s,.009,0,.021,.01,.48,col);
      k.box(0,.009,.272*s,.48,.01,.021,col);
    }
    if(!n||exit){
      for(const s of [-1,1])for(const d of [-1,1]){
        k.box(.269*s,.107,.269*d,.022,.21,.022,col);
        k.box(.269*s,.202,.269*d,.038,.035,.038,chalk);
      }
      if(exit){
        for(let j=0;j<9;j++)for(let h=0;h<2;h++)for(const s of [-1,1]){
          const a=(j-4)*.06,y=.257-h*.044,c=(j+h)%2?slate:chalk;
          k.box(a,y,s*.27,.061,.044,.012,c);k.box(s*.27,y,a,.012,.044,.061,c);
        }
      }
    }else{
      for(let j=0;j<12;j++){
        const a=j*Math.PI/6;
        k.box(.156*Math.sin(a),.012,.156*Math.cos(a),.07,.012,.021,col,a);
      }
      if(!g.marks.includes(n)&&!done(g)){
        k.add(1,0,.156,0,.093,.158,.093,col);
        for(const s of [-1,1])k.box(.046*s,.248,0,.111,.019,.022,chalk,0,0,s*-.57);
      }
    }
  }
  return k.group(false,bright);
}
export function effectMini(kind){
  const k=new Kit().place(0,DECK,0);
  k.box(0,-.061,0,.87,.116,.87,0x415456);
  k.box(0,0,0,.81,.019,.81,0x1c272d);
  const slab=k.group(false);
  const glyph=effectArt({pads:[{kind,i:cell(0,0)}]});
  glyph.scale.set(1.32,1.52,1.32);glyph.position.y=-DECK*.52;
  slab.add(glyph);
  return slab;
}
export function effectArt(g,preview=false){
  const k=new Kit(),field=new Kit();
  for(const p of g.pads){
    const col=Number('0x'+effects[p.kind].colour.slice(1));
    const x=xOf(p.i),z=zOf(p.i),gate=p.kind==='gate';
    k.place(x,DECK+.012,z);field.place(x,DECK+.012,z);
    const raised=gate&&!preview;
    field.box(0,raised?.103:.014,0,.535,raised?.205:.025,.535,col);
    for(let n=0;n<4;n++){
      k.place(x,DECK+.012,z,n*Math.PI/2);
      k.box(0,.014,.267,.537,.013,.017,col);
      if(gate&&preview){
        for(let j=-2;j<=2;j++)k.box(j*.089,.028,.206,.021,.008,.081,col,.55);
      }else if(gate){
        k.box(.267,.118,.267,.018,.23,.018,col);
        k.box(0,.235,.267,.54,.013,.017,col);
        for(let j=-2;j<=2;j++)k.box(j*.09,.118,.267,.021,.107,.012,col,0,0,-.62);
      }else if(p.kind==='ice'){
        k.box(0,.045,.109,.016,.012,.209,col);
        for(const s of [-1,1])k.box(s*.041,.046,.144,.105,.014,.014,col,s*.68);
        k.add(1,.236,.065,.236,.042,.125,.042,col);
      }else{
        for(const d of [.083,.168])for(const s of [-1,1])
          k.box(s*.05,.043,d,.134,.015,.034,col,-s*.54);
      }
    }
  }
  const art=k.group(false,bright);
  if(g.pads.length){
    const glass=new T.MeshBasicMaterial({transparent:true,opacity:.45,depthWrite:false});
    const volume=field.group(false,glass);
    volume.children[0].userData.ownMaterial=true;art.add(volume);
  }
  return art;
}
export class CrossingPieces{
  constructor(world){
    this.group=new T.Group();world.add(this.group);
    const model=section(warm,true),halo=ring(.085,warm),shadow=contact(1);
    this.models=[{model,halo,shadow,angle:null}];
    this.group.add(model,halo,shadow);
  }
  sync(g){
    if(this.round!==g.round){
      this.round=g.round;
      this.models[0].angle=null;
    }
    const key=g.round+'/'+g.marks.join();
    if(key!==this.key){
      release(this.course);this.course=courseArt(g);this.group.add(this.course);this.key=key;
    }
    const active=g.pads.map(p=>p.kind+p.i).join();
    if(active!==this.active){
      release(this.effects);this.effects=effectArt(g);this.group.add(this.effects);this.active=active;
    }
    const path=g.route.join();
    if(this.path!==path){
      release(this.trail);
      const k=new Kit();
      for(let j=1;j<g.route.length;j++){
        const a=g.route[j-1],b=g.route[j],x=xOf(a),z=zOf(a);
        const dx=xOf(b)-x,dz=zOf(b)-z;
        for(const d of [.34,.67]){
          k.place(x+d*dx,DECK+.016,z+d*dz,Math.atan2(dx,dz));
          for(const s of [-1,1])k.box(s*.023,.009,0,.066,.009,.014,0xffd296,s*.64);
        }
      }
      this.path=path;this.trail=k.group(false,bright);this.group.add(this.trail);
    }
  }
  animate(g,t,follow,reduced,ratio,dt){
    const p=runnerAt(g,t),item=this.models[0],{model,shadow,halo}=item;
    const foot=follow>=0?.071:clamp(.075*126/ratio,.07,.135);
    const delta=item.angle===null?0:Math.atan2(Math.sin(p.angle-item.angle),Math.cos(p.angle-item.angle));
    item.angle=item.angle===null||reduced||!dt?p.angle:item.angle+delta*(1-Math.exp(-dt*10));
    model.position.set(p.x,DECK+.003,p.z);
    model.scale.setScalar(foot);
    model.rotation.set(p.going?.065:0,item.angle,0,'YXZ');
    model.userData.animate(reduced?0:t*.001*(g.slow?.52:1),p.going&&!reduced);
    shadow.position.set(p.x,DECK+.005,p.z);shadow.scale.set(foot*.9,1,foot*1.26);
    halo.visible=follow<0||g.armed||!!g.wait;
    halo.position.set(p.x,DECK+.027,p.z);halo.scale.setScalar(foot*1.12);
    halo.material.color.set(g.armed?sea:g.wait?effects[g.wait.kind].colour:warm);
    this.trail.visible=follow>=0;
  }
  dispose(){release(this.group)}
}
