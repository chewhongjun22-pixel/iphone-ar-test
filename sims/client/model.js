// Original miniature city kit. A district is one batch per primitive rather
// than a draw call per window, tree or road marking.
import * as T from './three.module.js';
import {W,H,N,xOf,zOf,at,road,sea,seed,clamp} from './city.js';
export const G=.145, DECK=.179;
const cube=new T.BoxGeometry(), leaf=new T.IcosahedronGeometry(.5,0);
const hip=new T.CylinderGeometry(.335,Math.SQRT1_2,1,4).rotateY(Math.PI/4);
const cone=new T.CylinderGeometry(.035,.5,1,8),pole=new T.CylinderGeometry(.5,.5,1,10);
const ball=new T.SphereGeometry(.5,12,8);
const solids=[cube,leaf,hip,cone,pole,ball];
const material=new T.MeshLambertMaterial({color:0xffffff});
const mat=new T.Object3D(),colour=new T.Color();
const seafoam=0xd9faf5, cream=0xfff4d9, concrete=0xd7d9cd, dark=0x405971;
const roads=0x526374, glass=0x2d5773;
const bushes=[0x27855b,0x369953,0x5daf50,0x82bb4d,0x277c55,0x9ccb57,0x54a857];
const boxes=[0xe76d44,0xf3b348,0xd64f45,0x4ea0ad,0x42759b];
const choose=(list,r)=>list[Math.floor(r()*list.length)];
const shade=(c,f)=>colour.setHex(c).multiplyScalar(f).getHex();
export class Kit {
  shapes=solids.map(()=>[]);
  x=0;y=0;z=0;yaw=0;
  place(x,y,z,yaw=0) {
    this.x=x;this.y=y;this.z=z;this.yaw=yaw;this.c=Math.cos(yaw);this.s=Math.sin(yaw);
    return this;
  }
  add(k,x,y,z,w,h,d,c,yaw=0,rx=0,rz=0) {
    this.shapes[k].push(this.x+x*this.c+z*this.s,this.y+y,this.z+z*this.c-x*this.s,w,h,d,c,this.yaw+yaw,rx,rz);
  }
  box(...args){this.add(0,...args)}
  post(x,y,z,w,h,c){this.add(4,x,y,z,w,h,w,c)}
  group(shadows=true,surface=material) {
    const out=new T.Group(),paints=new Map();
    this.shapes.forEach((a,k)=>{
      if(!a.length)return;
      const m=new T.InstancedMesh(solids[k],surface,a.length/10);
      m.userData.primitive=k;
      for(let i=0;i<a.length;i+=10) {
        if(!a[i+8]&&!a[i+9]){
          // Most of the scene is yaw-only. Write scaled basis vectors
          // directly instead of composing a quaternion for each window.
          const c=Math.cos(a[i+7]),s=Math.sin(a[i+7]),w=a[i+3],d=a[i+5];
          mat.matrix.set(c*w,0,s*d,a[i], 0,a[i+4],0,a[i+1], -s*w,0,c*d,a[i+2], 0,0,0,1);
        }else{
          mat.position.set(a[i],a[i+1],a[i+2]);
          mat.scale.set(a[i+3],a[i+4],a[i+5]);
          mat.rotation.set(a[i+8],a[i+7],a[i+9],'YXZ');
          mat.updateMatrix();
        }
        m.setMatrixAt(i/10,mat.matrix);
        const tint=a[i+6];
        if(!paints.has(tint))paints.set(tint,new T.Color(tint));
        m.setColorAt(i/10,paints.get(tint));
      }
      m.castShadow=shadows;m.receiveShadow=shadows;out.add(m);
    });
    return out;
  }
}
export function release(obj) {
  obj?.traverse(m=>{
    if(m.isInstancedMesh)m.dispose();
    if(m.userData.ownGeometry)m.geometry.dispose();
    if(m.userData.ownMaterial)m.material.dispose();
  });
  obj?.removeFromParent();
}
function tree(k,x,z,s,r,pine=false) {
  const tint=choose(bushes,r);
  k.post(x,.12*s,z,.045*s,.24*s,0x7b6447);
  if(pine) {
    k.add(3,x,.30*s,z,.31*s,.39*s,.31*s,tint);
    k.add(3,x,.455*s,z,.235*s,.32*s,.235*s,shade(tint,1.22));
  }else{
    k.add(1,x,.30*s,z,.36*s,.41*s,.35*s,tint,r()*6,.3);
    k.add(1,x+.043*s,.41*s,z-.04*s,.26*s,.28*s,.26*s,shade(tint,1.16),r()*6);
  }
}
function garden(k,r,park) {
  if(park){
    k.box(0,.009,0,.88,.023,.88,0x97c765);
    k.box(0,.024,0,.96,.009,.11,0xe4d4a1);
    k.box(0,.025,0,.12,.011,.98,0xeadcae);
    k.post(0,.04,0,.37,.05,cream);k.post(0,.068,0,.315,.012,0x61c3cd);
    k.post(0,.10,0,.065,.08,cream);k.post(0,.139,0,.117,.025,0xcee6da);
    for(const s of [-1,1])for(const t of [-1,1]){
      tree(k,.31*s,.33*t,.85+r()*.35,r);
      k.box(.19*s,.057,.19*t,.13,.05,.054,0xa27548);
    }
  }else {
    for(let i=0;i<10;i++){
      const x=(i%3-1)*.29+(r()-.5)*.23,z=(Math.floor(i/3)-1)*.275+(r()-.5)*.17;
      tree(k,x,i===9?-.16:z,.63+r()*.85,r,r()<.24);
    }
  }
}
function house(k,x,z,w,d,h,wall,roof){
  k.box(x,h*.5,z,w,h,d,wall);
  k.box(x,h,z,w+.034,.028,d+.037,shade(roof,.75));
  k.add(2,x,h+.069,z,w+.052,.134,d+.057,roof);
  k.box(x+w*.18,h+.131,z-.04,.046,.11,.049,wall);
  k.box(x-w*.23,.07,z+d*.5,.065,.136,.014,0x624641);
  k.box(x+w*.18,.106,z+d*.5,.105,.069,.018,glass);
  k.box(x+w*.18,.155,z+d*.5+.019,.13,.019,.068,cream);
  k.box(x+w*.5,.107,z-.025,.013,.069,d*.6,glass);
  k.box(x-w*.5,.107,z,.013,.069,d*.53,glass);
  k.box(x,.115,z-d*.5,.145,.061,.015,glass);
  k.box(x-w*.22,.009,z+d*.5+.102,.1,.022,.20,0xf0e5c8);
}
function suburb(k,r) {
  const roofs=[0xe47448,0xd55b44,0xf39d4f,0x548297,0xc55c42,0x4d777b];
  const walls=[0xf5d69c,0xfff5da,0xffe2bb,0xc2e4d9,0xffefdf];
  k.box(0,.005,0,.91,.019,.89,0x9fc776);
  house(k,-.205,-.094,.37,.47,.25,choose(walls,r),choose(roofs,r));
  house(k,.216,.02,.334,.46,.21+r()*.05,choose(walls,r),choose(roofs,r));
  k.box(0,.019,.423,.94,.031,.117,concrete);
  k.box(.085,.05,-.386,.52,.102,.075,0x528f45);
  tree(k,-.365,.25,.63+r()*.22,r);
  tree(k,.353,-.3,.65+r()*.32,r);
}
function tower(k,r,i) {
  const tints=[0x4e9db3,0x6d9ab6,0x5985a4,0x407b93,0x538990];
  const tint=choose(tints,r),edge=choose([0xfff7de,0xe7f6f3,0xf9faf8,0xbad9e6],r);
  const h=i%7===0?2.47:1.03+r()*1.18,w=.44+r()*.19,d=.46+r()*.16;
  k.box(0,.029,0,.96,.073,.94,concrete);
  k.box(0,.166,0,.8,.25,.77,glass);k.box(0,.298,0,.864,.052,.805,edge);
  k.box(0,.333,0,.79,.027,.75,0x70a36d);
  k.box(0,h/2+.235,0,w,h,d,tint);
  for(let j=.40;j<h+.22;j+=.138){
    k.box(0,j,0,w+.026,.037,d+.026,j<h*.6?0xb4d1da:edge);
    k.box(0,j+.03,0,w+.016,.02,d+.016,shade(tint,.62));
  }
  const top=h+.235;
  for(const a of [-1,1])for(const b of [-1,1])
    k.box(a*w*.49,top/2+.08,b*d*.49,.038,top-.12,.038,edge);
  if(i%2)for(const s of [-1,1])k.box(0,top/2,s*d*.5,.047,top,.042,edge);
  k.box(0,top,0,w+.058,.068,d+.06,edge);
  k.box(0,top+.037,0,w-.023,.024,d-.034,0x8da5b5);
  k.box(-.04,top+.095,-.039,w*.60,.132,d*.56,concrete);
  for(const a of [-1,1])k.post(a*.073-.04,top+.164,-.06,.107,.024,0x738a95);
  if(i%3===1){k.post(.14,top+.154,.13,.022,.27,0xffffff);k.post(.14,top+.289,.13,.025,.036,0xf5724c)}
  tree(k,.363,.38,.58,r);tree(k,-.37,.39,.52,r);
}
function apron(k) {
  k.box(0,.025,0,.948,.06,.96,0xd4d6c5);
  k.box(0,.061,.33,.76,.02,.25,0x89969a);
  for(const x of [-.28,0,.28])k.box(x,.074,.34,.014,.007,.17,cream);
}
function hospital(k,r) {
  apron(k);
  k.box(0,.328,-.065,.75,.54,.58,0xf1f6ed);
  for(const y of [.179,.344,.506])k.box(0,y,-.065,.762,.084,.596,0x4786a0);
  k.box(0,.32,.213,.25,.544,.145,0xfff6ed);
  k.box(0,.154,.288,.166,.15,.045,glass);
  k.box(0,.233,.33,.31,.038,.21,0xde473c);
  k.box(0,.597,-.05,.814,.059,.678,cream);
  k.box(0,.631,-.082,.154,.02,.48,0xe53836);
  k.box(0,.631,-.082,.456,.02,.15,0xe53836);
  k.box(0,.418,.293,.131,.046,.018,0xe53836);k.box(0,.418,.293,.046,.131,.018,0xe53836);
  tree(k,.38,.32,.74,r);tree(k,-.38,.32,.62,r);
}
function headquarters(k,r) {
  apron(k);
  k.box(-.195,.275,-.11,.4,.426,.556,0xe9e4cc);
  k.box(.161,.218,-.199,.44,.312,.324,0x94afb6);
  for(const y of [.23,.408]) k.box(-.195,y,-.11,.428,.086,.568,glass);
  k.box(-.195,.485,-.11,.474,.066,.61,0x396577);
  k.box(.161,.378,-.199,.46,.03,.35,0x587475);
  k.post(-.205,.55,-.22,.24,.101,0x607888);
  k.add(5,-.205,.643,-.22,.235,.218,.235,0xfffdf2);
  k.post(.31,.58,-.23,.022,.634,0x697175);
  k.box(.18,.826,-.23,.25,.136,.021,0x16ccc1);
  k.post(.21,.092,.214,.455,.051,0x425e68);
  k.post(.21,.119,.214,.406,.012,0xeee3aa);k.post(.21,.126,.214,.373,.01,0x455760);
  k.box(.21,.136,.214,.19,.014,.036,cream);
  for(const dx of [-.085,.085])k.box(.21+dx,.136,.214,.035,.014,.208,cream);
  tree(k,-.375,.305,.68,r);
}
function freight(k,r,port) {
  apron(k);
  if(!port){
    k.box(0,.213,-.105,.812,.366,.502,0xe6aa59);
    for(const dx of [-.24,0,.24]){
      k.box(dx,.193,.156,.182,.24,.028,0x435c70);
      k.box(dx,.31,.185,.183,.022,.089,cream);
      k.box(dx,.151,.331,.134,.15,.246,0x678582);
      k.box(dx,.168,.411,.13,.096,.128,0xfba249);
    }
    k.add(2,0,.423,-.105,.893,.119,.581,0x607c87);
    for(const dx of [-.18,0,.18])k.box(dx,.49,-.105,.135,.014,.145,0x326288);
  } else {
    for(let i=0;i<8;i++){
      const y=i>=6?.247:.122,j=i%6;
      k.box((j%3-1)*.263,y,-.27+Math.floor(j/3)*.209,.255,.123,.18,choose(boxes,r));
    }
    const ochre=0xf9b339;
    k.box(.29,.424,.22,.106,.786,.109,ochre);
    k.box(.04,.818,.22,.91,.066,.085,ochre);
    k.box(.376,.767,.22,.227,.111,.113,dark);
    k.box(.202,.73,.22,.162,.158,.16,glass);
    k.box(-.339,.596,.22,.012,.39,.016,dark);
    k.box(-.339,.401,.22,.083,.034,.068,ochre);
    k.box(.02,.625,.22,.056,.665,.052,ochre,0,0,-1);
  }
}
function lightHouse(k){
  k.post(0,.054,0,.537,.111,0xc6b792);
  for(let j=0;j<5;j++)k.post(0,.157+j*.143,0,.327-j*.023,.148,j%2?0xde463a:cream);
  k.post(0,.821,0,.386,.054,dark);k.post(0,.922,0,.226,.16,0xffdf72);
  k.add(3,0,1.059,0,.373,.161,.373,0xcd4838);
  k.post(0,1.159,0,.03,.094,cream);
}
function street(k,dirs,bridge){
  const top=DECK-G;
  if(bridge){
    const ew=dirs[1]||dirs[3];
    k.box(0,top-.094,0,ew?1:.732,.13,ew?.732:1,0x9e9f92);
    k.box(0,-.055,0,ew?.204:.62,.221,ew?.62:.204,0x8b9291);
    for(const d of [-1,1]){
      k.box(ew?0:d*.349,top+.082,ew?d*.349:0,ew?1:.029,.033,ew?.029:1,cream);
      for(const i of [-.34,0,.34])k.box(ew?i:d*.349,top+.038,ew?d*.349:i,.026,.11,.026,concrete);
    }
  }
  k.box(0,top-.039,0,.74,.065,.74,concrete);
  k.box(0,top-.016,0,.547,.032,.547,roads);
  const count=dirs.filter(Boolean).length;
  if(count>2&&!bridge) {
    // A pair of verge trees and a street lamp mark junctions at eye level.
    k.post(-.34,.214,.346,.021,.411,0x344d5a);
    k.box(-.294,.415,.346,.111,.022,.023,0x344d5a);
    k.box(-.239,.407,.346,.068,.022,.051,cream);
    k.post(.353,.114,-.343,.028,.227,0x64716e);
    k.box(.353,.223,-.343,.133,.065,.022,0x307568);
    k.box(.353,.224,-.329,.098,.013,.01,cream);
  }
  if(count===0)k.box(0,top+.004,0,.036,.009,.21,cream);
  for(let i=0;i<4;i++)if(dirs[i]){
    const dw=i%2,dx=[0,1,0,-1][i],dz=[-1,0,1,0][i];
    k.box(dx*.382,top-.041,dz*.382,dw?.248:.74,.067,dw?.74:.248,concrete);
    k.box(dx*.389,top-.0165,dz*.389,dw?.226:.547,.032,dw?.547:.226,roads);
    if(count>2) {
      for(let j=-2;j<=2;j++)k.box(.35*dx+.086*j*dz,top+.001,.35*dz+.086*j*dx,dw?.097:.045,.002,dw?.045:.097,0xcbd5d1);
    } else {
      for(const t of [.145,.412])k.box(dx*t,top+.001,dz*t,dw?.142:.023,.002,dw?.023:.142,0xf3dea0);
    }
  }
}
export function model(k,type,i,board) {
  const x=i%W,z=Math.floor(i/W),r=seed(i*19877+33);
  const links=[at(x,z-1),at(x+1,z),at(x,z+1),at(x-1,z)].map(n=>board?road(board[n]):false);
  const front=links[2]?0:links[1]?Math.PI/2:links[3]?-Math.PI/2:links[0]?Math.PI:0;
  k.place(board?xOf(i):0,G,board?zOf(i):0,road(type)?0:front);
  if(road(type))street(k,board?links:[false,true,false,true],type==='b');
  if(type==='t')tower(k,r,i);
  if(type==='q')headquarters(k,r);
  if(type==='m')hospital(k,r);
  if(type==='h')suburb(k,r);
  if(type==='f'||type==='p')garden(k,r,type==='p');
  if(type==='d'||type==='k')freight(k,r,type==='k');
  if(type==='l')lightHouse(k);
  if(type==='.' && board && r()<.53) {
    for(let j=0;j<5;j++)k.add(1,r()*.78-.39,.023,r()*.78-.39,.07+r()*.16,.04+r()*.08,.089,choose(bushes,r));
  }
}

// A signed shore profile blends the tile corners into coves and beaches.
// Every dry tile has a level central pad. Roads across wet tiles stay elevated.
export function terrain(cells) {
  const S=9, w=(W+2)*S, h=(H+2)*S, verts=[],rgb=[],indices=[],waterline=[];
  const land=(x,z)=>{const i=at(x,z);return i>=0&&!sea(cells[i])?1:0};
  const rnd=seed(46), grass=new T.Color(0x99c865),light=new T.Color(0xb0d676);
  const sand=new T.Color(0xf0d99b),surf=new T.Color(0xe8edbc);
  const color=new T.Color();
  const mix=(a,b,t)=>a+(b-a)*t;
  for(let v=0;v<=h;v++) for(let u=0;u<=w;u++) {
    const x=(u-w/2)/S,z=(v-h/2)/S;
    const a=Math.floor(x)+10,b=Math.floor(z)+8;
    const fx=x-Math.floor(x),fz=z-Math.floor(z);
    const t=mix(mix(land(a,b),land(a+1,b),fx),mix(land(a,b+1),land(a+1,b+1),fx),fz)
      +.016*Math.sin(x*6+Math.sin(z*7))+.013*Math.cos(z*6+x*9);
    const y=t>.455?G:t>.31?.062+(t-.31)*.572:t>.235?.038+(t-.235)*.32:(t-.19)*.844;
    if(t>.435)color.copy(grass).lerp(light,.48+.21*Math.sin(x*2.3+z)+.16*Math.cos(z*3)-.1*Math.sin(5*x+4*z));
    else color.copy(surf).lerp(sand,clamp((t-.16)*4,0,1));
    color.multiplyScalar(.955+.075*rnd());
    verts.push(x,y,z);rgb.push(color.r,color.g,color.b);
    const i=v*(w+1)+u;
    if(v&&u) {
      const j=i-w-1;indices.push(j-1,i-1,j,i-1,i,j);
      if(t>.072&&t<.29&&rnd()<.27)waterline.push([x,z]);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  const mesh=new T.Mesh(geometry,new T.MeshLambertMaterial({vertexColors:true}));
  mesh.receiveShadow=true;mesh.userData.ownMaterial=mesh.userData.ownGeometry=true;
  const k=new Kit();
  for(let i=0;i<N;i++)model(k,cells[i],i,cells);
  for(const [x,z] of waterline) {
    k.place(x,0,z);
    if(rnd()<.23)k.add(1,0,.01,0,.11+rnd()*.174,.06+rnd()*.13,.17,choose([0x7c8f82,0xc6bd9a,0xada68b],rnd),rnd()*5);
    else k.box(0,.012,0,.055+rnd()*.23,.01,.025,seafoam,rnd()*.6-.3);
  }
  const group=k.group();group.add(mesh);
  return group;
}

export function water() {
  const material=new T.ShaderMaterial({
    uniforms:{time:{value:0}},
    vertexShader:`varying vec3 vPos;
    void main() {
      vec4 p=modelMatrix*vec4(position,1.);
      vPos=p.xyz;
      gl_Position=projectionMatrix*viewMatrix*p;
    }`,
    fragmentShader:`varying vec3 vPos;
    uniform float time;
    float hash(vec2 p){return fract(sin(dot(mod(p,500.),vec2(37.,123.)))*2146.37);}
    void main(){
      vec2 p=vPos.xz;
      float r=length(p*vec2(.084,.103));
      float n=sin(p.x*.63+p.y*.3)*.085+sin(p.y*.91+cos(.33*p.x))*.075;
      float shore=1.-smoothstep(.43,1.59,r+n);
      vec3 ocean=mix(vec3(.009,.102,.177),vec3(.023,.542,.605),shore);
      ocean+=vec3(0.,.016,.017)*(sin(p.x*2.+p.y*.74)+cos(.49*p.y+sin(p.x*.83)));
      vec2 d=vec2(p.x*.86-p.y*.5,p.y*.86+p.x*.5);
      vec2 cell=d*vec2(1.24,5.);
      float k=hash(floor(cell));
      float w=.59+.4*sin(k*74.+time*1.42);
      vec2 q=fract(cell)-.5;
      float dist=length(vec2(q.x*1.52,q.y*3.45));
      ocean+=vec3(.18,.21,.23)*step(.77,k)*w*(1.-smoothstep(.06,.41*w+.1,dist));
      float dots=1.-smoothstep(.003,.021,length(fract(p+.5)-.5));
      ocean+=.061*dots;
      float fog=smoothstep(16.,46.,distance(cameraPosition.xz,vPos.xz)-cameraPosition.y*1.45);
      gl_FragColor=vec4(mix(ocean,vec3(.55,.79,.87),fog),1.);
      #include <colorspace_fragment>
    }`
  });
  const ocean=new T.Mesh(new T.PlaneGeometry(200,200).rotateX(-Math.PI/2),material);
  return ocean;
}
export function ship(big=false) {
  const k=new Kit().place(0,0,0);
  k.box(0,.046,0,.317,.108,.831,0x24415b);
  k.add(2,0,.081,.393,.275,.192,.24,0x24415b);
  k.box(0,.114,0,.338,.043,.836,cream);
  k.box(0,.205,-.24,.257,.16,.255,cream);
  k.box(0,.237,-.239,.264,.054,.266,glass);
  k.box(0,.307,-.24,.23,.035,.22,big?0xdd513b:cream);
  k.post(0,.381,-.24,.019,.164,0xeae7dc);
  if(big)for(let j=0;j<6;j++) k.box(j%2?.076:-.076,.21,.005+Math.floor(j/2)*.155,.141,.143,.145,boxes[j%5]);
  else k.box(0,.172,.134,.264,.076,.409,0x63a6c6);
  for(const s of [-1,1])k.box(.267*s,.012,-.548,.048,.014,1.04,seafoam,-s*.34);
  const m=k.group(false);
  m.scale.setScalar(big?1.42:.78);return m;
}

export function vehicle(col,air=false,compact=false) {
  const k=new Kit().place(0,0,0);
  if(air){
    k.add(5,0,.092,0,.34,.291,.547,col);
    k.add(5,0,.119,.116,.31,.232,.39,glass);
    k.box(0,.108,-.398,.069,.075,.617,col);
    k.box(0,.18,-.654,.038,.208,.122,col,0,-.31);
    k.box(0,.236,-.63,.31,.022,.093,col);
    for(const s of [-1,1])k.box(.128*s,-.044,.039,.029,.028,.475,dark);
    k.post(0,.281,0,.037,.143,dark);
    const rotor=new Kit().place(0,.356,0);
    rotor.box(0,0,0,1.158,.013,.038,dark);rotor.box(0,0,0,.038,.013,1.158,dark);
    const m=k.group(false);m.userData.rotor=rotor.group(false);m.add(m.userData.rotor);return m;
  }
  k.box(0,.076,0,.186,.105,.342,col);
  k.box(0,.131,.041,.177,.063,.199,glass);
  k.box(0,.175,.032,.17,.031,.168,compact?col:cream);
  for(const s of [-1,1]) {
    for(const t of [-1,1]) {
      k.add(4,s*.09,.042,t*.105,.087,.026,.087,0x263241,0,0,Math.PI/2);
      k.add(4,s*.105,.042,t*.105,.043,.01,.043,0x9eacb0,0,0,Math.PI/2);
    }
    k.box(s*.051,.097,-.174,.046,.025,.012,0xe84d32);
    k.box(s*.061,.088,.174,.042,.027,.013,0xfff2af);
  }
  if(!compact) {
    k.box(0,.156,-.11,.198,.177,.204,col);
    k.box(0,.26,-.11,.196,.031,.202,cream);
    k.box(0,.286,-.11,.16,.016,.059,col);k.box(0,.286,-.11,.059,.016,.16,col);
  }
  const m=k.group(false);m.scale.setScalar(compact?.75:1.37);return m;
}
export function skyDome(){
  const shell=new T.SphereGeometry(60,32,24);
  const color=new T.Color(), zenith=new T.Color(0x388fe0), haze=new T.Color(0xf9fcf0), colors=[];
  for(let i=0;i<shell.attributes.position.count;i++){
    const f=clamp(shell.attributes.position.getY(i)/59,0,1);
    color.copy(haze).lerp(zenith,Math.pow(f,.48));colors.push(color.r,color.g,color.b);
  }
  shell.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const sky=new T.Mesh(shell,new T.MeshBasicMaterial({vertexColors:true,side:T.BackSide,fog:false}));
  const cloud=new Kit(),rnd=seed(817);
  for(let j=0;j<15;j++){
    const a=j*2*Math.PI/15;
    cloud.place(31*Math.sin(a),3+rnd()*9,31*Math.cos(a),a);
    const scale=.52+rnd();
    for(let i=-3;i<=3;i++){
      const h=(1+3*rnd())*scale;
      cloud.add(1,i*1.64*scale,h*.36,rnd(),scale*4.6,h,scale*3,0xffffff,rnd()*5);
    }
  }
  const group=cloud.group(false);
  const clouds=new T.MeshBasicMaterial({color:0xffffff,fog:false});
  for(const part of group.children)part.material=clouds;
  group.add(sky);group.visible=false;return group;
}
export function mini(kind) {
  const k=new Kit().place(0,G/2,0);
  k.box(0,-.015,0,1,G,.997,kind==='~'?0x31bad3:0x7bb34d);
  k.box(0,-.053,0,.975,G,.97,kind==='~'?0x267aab:0xae8056);
  if(kind==='~'){
    for(const sign of [-1,1])k.box(.116*sign,.073,.18*sign,.498,.024,.042,seafoam);
  }else if(kind==='.')tree(k,-.241,-.15,.84,seed(45));
  else model(k,kind,69);
  return k.group();
}
