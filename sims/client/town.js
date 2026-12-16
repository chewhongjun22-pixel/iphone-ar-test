// Seraya is an original kit of modular exercise buildings. The photo studies
// inform materials and proportions only. All footprints come from the editor.
import * as T from './three.module.js';
import {Kit,G,DECK} from './model.js';
import {W,H,N,at,xOf,zOf,address,paved,sea,seed,block,facility,adjustable,adjacent,clamp,walkway} from './city.js';
import {canal,canalShader} from './quay.js';

const F=.137, BASE=DECK+.009;
const steel=0x454a4d,inside=0x2d2e30,slab=0xadaeac,trim=0xd5d2c8;
const louvre=0x53585a;
const white=0xe9e8e0,amber=0xf3b52f,asphalt=0x666666,verge=0x868750;
const walls=[0xd6d6d6,0xd3d2d1,0xe3e0dc,0xbcbdbb,0xc6c7c2,0xe7e6df];
const treeGreens=[0x3a462c,0x475039,0x5a643d,0x465032,0x283526,0x2d3a23,0x545936,0x475536];
const rndItem=(r,list)=>list[Math.floor(r()*list.length)];
const mix=(a,b,t)=>a+(b-a)*t;
const temp=new T.Color();
const shade=(hex,t)=>temp.setHex(hex).multiplyScalar(t).getHex();
let surfaces,atlas;

// Bake ground contact into a small single-channel texture when a block
// changes. This keeps the broad, soft shadows stable as the camera moves.
const density=20;
function contact(city,map){
  const {width,height,data}=map.image;
  data.fill(255);
  for(let i=0;i<N;i++){
    const k=city.cells[i];
    if(k==='.'||paved(k)||sea(k)||k==='y')continue;
    const wood=k==='f',turned=Math.abs(Math.sin(orientation(city,i)))>.5;
    const wide=wood?.44:k==='o'?.47:.37,deep=wood?.41:k==='o'?.39:.274;
    const w=turned?deep:wide,d=turned?wide:deep;
    const reach=wood?.44:.22;
    const cx=(i%W+.5)*density,cz=(Math.floor(i/W)+.5)*density;
    for(let v=Math.max(0,cz-density);v<Math.min(height,cz+density);v++){
      const dz=Math.max(0,Math.abs((v+.5-cz)/density)-d);
      for(let u=Math.max(0,cx-density);u<Math.min(width,cx+density);u++){
        const dx=Math.max(0,Math.abs((u+.5-cx)/density)-w);
        const dist=clamp(Math.sqrt(dx*dx+dz*dz)/reach,0,1);
        const shade=1-(wood?.82:.78)*(1-dist)*(1-dist);
        data[v*width+u]=Math.min(data[v*width+u],Math.round(255*shade));
      }
    }
  }
  map.needsUpdate=true;
}

// Seamless multi-scale noise with proper mip filtering for both close-up
// concrete and the table. Shared between batches, including all thumbnails.
function grain(){
  const size=256,r=seed(4881),rgba=new Uint8Array(size*size*4);
  const sum=new Float32Array(size*size);
  for(const [n,gain] of [[4,38],[8,30],[16,25],[32,21],[64,18],[128,13],[256,18]]){
    const field=Float32Array.from({length:n*n},()=>r()*2-1);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const u=x*n/size,v=y*n/size,i=Math.floor(u),j=Math.floor(v);
      const a=(i+1)%n,b=(j+1)%n;
      sum[y*size+x]+=gain*mix(mix(field[j*n+i],field[j*n+a],u-i),mix(field[b*n+i],field[b*n+a],u-i),v-j);
    }
  }
  for(let i=0;i<sum.length;i++){
    rgba[i*4]=Math.max(0,Math.min(255,127+sum[i]));
    rgba[i*4+1]=r()*255;rgba[i*4+2]=Math.max(0,Math.min(255,127+sum[sum.length-1-i]));rgba[i*4+3]=255;
  }
  const t=new T.DataTexture(rgba,size,size);
  t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;
  t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;
  return t;
}
function materials(){
  if(surfaces)return surfaces;
  const tex=grain();
  const ao=new T.DataTexture(new Uint8Array(N*density*density).fill(255),W*density,H*density,T.RedFormat);
  ao.magFilter=ao.minFilter=T.LinearFilter;ao.needsUpdate=true;
  const mat=new T.MeshLambertMaterial();
  mat.onBeforeCompile=shader=>{
    shader.uniforms.grainTex={value:tex};
    shader.uniforms.baseShade={value:ao};
    shader.vertexShader='varying vec3 geo; varying vec3 faceDir;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      vec4 localPos=vec4(transformed,1.);
      vec3 n=normal;
      #ifdef USE_INSTANCING
        localPos=instanceMatrix*localPos;
        n=normalize(mat3(instanceMatrix)*normal);
      #endif
      geo=(modelMatrix*localPos).xyz;
      faceDir=abs(n);
      #include <project_vertex>`);
    shader.fragmentShader='varying vec3 geo; varying vec3 faceDir; uniform sampler2D grainTex,baseShade;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      bool leafy = diffuseColor.g>diffuseColor.b*1.33 && diffuseColor.g>=diffuseColor.r*.87;
      vec2 uv = faceDir.y>.6 ? geo.xz : vec2(faceDir.x>.6 ? geo.z : geo.x,geo.y);
      vec3 a=texture2D(grainTex,uv*.86).rgb;
      vec3 b=texture2D(grainTex,uv*vec2(3.45,faceDir.y>.6?3.45:.73)).rgb;
      float m=(a.r-.5)+(b.r-.5)*.69+(b.g-.5)*.29;
      float weather=1.+m*(leafy?1.14:1.02);
      if(faceDir.y>.7 && geo.y>.22)weather+=.24;
      // Filter sub-pixel joints and louvres out of the aerial view. Keep
      // their spacing in town coordinates so the grain never follows the eye.
      if(faceDir.y<.2 && !leafy){
        vec2 panel=vec2(uv.x*5.5,(geo.y-.188)/.137);
        vec2 aa=max(fwidth(panel),vec2(.002));
        vec2 seam=abs(fract(panel+.5)-.5);
        float gap=1.-smoothstep(.002,.009+max(aa.x,aa.y)*.66,min(seam.x,seam.y));
        weather*=1.-gap*.43*(1.-smoothstep(.04,.28,max(aa.x,aa.y)));
        weather-=.23*(1.-smoothstep(.29,.52,b.b+a.g*.1));
        if(distance(diffuseColor.rgb,vec3(.0865,.0976,.1022))<.002){
          float period=geo.y*149.;
          weather*=.87+.62*cos(period*6.283185)*(1.-smoothstep(.18,.54,fwidth(period)));
        }
      }
      if(!leafy && faceDir.y>.75){
        float stain=1.-smoothstep(.38,.51,a.b+b.b*.23);
        weather-=stain*(geo.y>.22?.66:.35);
        if(geo.y>.22) diffuseColor.rgb*=mix(vec3(1.),vec3(1.,.88,.72),stain*.82);
        vec2 coord=geo.xz*5.;
        vec2 dist=abs(fract(coord+.5)-.5)/max(fwidth(coord),vec2(.005));
        float line=1.-smoothstep(.12,.65,min(dist.x,dist.y));
        weather*=1.-.15*line*(1.-smoothstep(.2,.52,max(fwidth(coord).x,fwidth(coord).y)));
      }
      diffuseColor.rgb*=max(.18,weather);
      vec2 district=geo.xz/vec2(${W}.0,${H}.0)+.5;
      float shadow=texture2D(baseShade,district).r;
      diffuseColor.rgb*=mix(shadow,1.,smoothstep(.19,.31,geo.y));
      if(geo.y>.19 && faceDir.y<.2)diffuseColor.rgb*=.65+.35*smoothstep(.19,.29,geo.y);
      ${canalShader}
    `).replace('#include <colorspace_fragment>',`
      #include <colorspace_fragment>
      gl_FragColor.rgb=clamp(.43+(gl_FragColor.rgb-.43)*1.17,0.,1.);
    `);
  };
  surfaces={mat,tex,ao};
  return surfaces;
}
const signText=['EXCON','AID POST','TRANSPORT','SERAYA','ASSEMBLY','SCHOOL','HALL','RAIL','WAY OUT','BUS','TRAINING','SELAT','BANYAN','CENTRAL'];
function signAtlas(){
  if(atlas)return atlas;
  const cv=document.createElement('canvas');cv.width=1536;cv.height=1152;
  const g=cv.getContext('2d');g.textAlign='center';g.textBaseline='middle';
  for(let i=0;i<N+signText.length;i++){
    const x=i%16*96,y=Math.floor(i/16)*48;
    const title=i<N?address(i):signText[i-N];
    g.fillStyle=i<N?'#dad8ce':['#374937','#883d33','#3e5666','#3e5646','#365345','#254952','#3a4942','#a13d34'][i-N]||'#35484c';
    g.fillRect(x,y,96,48);
    g.fillStyle=i<N?'#181c1d':'#fcf8eb';g.font=i<N?'bold 38px Arial':'bold 22px Arial';
    g.fillText(title,x+48,y+26,88);
  }
  const map=new T.CanvasTexture(cv);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  atlas=new T.MeshLambertMaterial({map});return atlas;
}
class Signs {
  points=[];uv=[];indices=[];
  constructor(name=''){
    this.district=N+(/^Selat/i.test(name)?11:/^Banyan/i.test(name)?12:/^Seraya/i.test(name)?3:13);
  }
  add(k,id,x,y,z,w,h){
    if(id<0)return;
    const n=this.points.length/3;
    for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
      const dx=x+(a-.5)*w;
      this.points.push(k.x+dx*k.c+z*k.s,k.y+y+(b-.5)*h,k.z+z*k.c-dx*k.s);
      this.uv.push((id%16+.04+a*.92)/16,1-(Math.floor(id/16)+.06+(1-b)*.88)/24);
    }
    this.indices.push(n,n+1,n+2,n,n+2,n+3);
  }
  mesh(){
    if(!this.points.length)return null;
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.points,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    g.setIndex(this.indices);g.computeVertexNormals();
    const out=new T.Mesh(g,signAtlas());out.userData.ownGeometry=true;out.receiveShadow=true;
    return out;
  }
}
export function orientation(city,i) {
  const links=adjacent(i).filter(j=>paved(city.cells[j]));
  const base=links.includes(i+W)?0:links.includes(i+1)?1:links.includes(i-1)?-1:links.includes(i-W)?2:0;
  return (base+block(city,i).turn)*Math.PI/2;
}
export function roofHeight(city,i) {
  const k=city.cells[i];
  if(adjustable(k)||facility(k))return BASE+block(city,i).floors*F+.075;
  return BASE+(({v:.31,j:.395,y:.02,f:.4,o:.345})[k]??.012);
}
function railing(k,x,y,z,width,n=6,height=.04){
  k.box(x,y+height,z,width,.005,.006,steel);
  for(let j=0;j<=n;j++)k.box(x+width*(j/n-.5),y+height*.5,z,.004,height,.004,steel);
}
function stair(k,x,y,z,flip=1){
  // The paired stringers, flights and handrails cast their own shadows.
  const run=.245,angle=Math.atan2(F,run)*flip,length=Math.hypot(run,F);
  k.box(x,y+F*.5,z,length,.018,.088,slab,0,0,angle);
  for(let j=0;j<9;j++)k.box(x+flip*run*((j+.5)/9-.5),y+F*(j+.77)/9,z,run/9+.001,.013,.086,0xb6b5b0);
  for(const s of [-1,1]) {
    k.box(x,y+F*.5+.05,z+s*.043,length,.005,.005,steel,0,0,angle);
    for(let j=-2;j<=2;j++)k.box(x+flip*j*run*.25,y+F*(j*.25+.5)+.024,z+s*.043,.004,.054,.004,steel);
  }
  k.box(x+flip*.173,y+F,z,.106,.018,.094,slab);
  railing(k,x+flip*.17,y+F,z+.044,.105,2);
}
function parapet(k,x,y,z,w,d,h=.035) {
  for(const a of [-1,1]){
    k.box(x,y+h*.5,z+a*d*.5,w+.013,h,.012,trim);
    k.box(x+a*w*.5,y+h*.5,z,.012,h,d-.012,slab);
  }
}
function roof(k,w,d,h,r,frame) {
  // Roof slab, weather lip, service enclosure, vents and an occasional
  // open concrete crown. Avoid identical decorative caps on every block.
  k.box(0,h,0,w+.014,.019,d+.014,r()>.5?0xb9b7b1:0x999a98);
  parapet(k,0,h+.008,0,w,d,.034);
  const x=(r()>.5?1:-1)*(w*.5-.116),z=-d*.5+.12;
  k.box(x,h+.061,z,.171,.116,.159,0xb7b7b1);
  k.box(x,h+.125,z,.18,.013,.167,trim);
  k.box(x+.02,h+.055,z+.081,.049,.09,.007,steel);
  if(r()>.5)for(const u of [0,.1]){
    k.box(-x,h+.029,z+u,.156,.04,.082,0x7a8080);
    k.box(-x,h+.054,z+u,.16,.011,.086,0xbcbeba);
    for(let j=-2;j<=2;j++)k.box(-x+j*.025,h+.061,z+u,.012,.005,.063,0x5c6263);
  }else {
    const ox=-x*.8;
    k.box(ox,h+.014,z+.072,.179,.012,.26,inside);
    parapet(k,ox,h+.01,z+.072,.179,.26,.035);
    for(const n of [-1,0,1])k.box(ox,h+.04,z+.071*n+.072,.162,.012,.006,steel);
  }
  if(frame) {
    const roofY=h+F;
    for(const a of [-1,1]){
      for(let j=0;j<=4;j++)k.box((j/4-.5)*(w-.024),h+F*.5,a*(d*.5-.014),.021,F,.021,slab);
      k.box(0,roofY,a*(d*.5-.014),w,.018,.023,slab);
      k.box(a*(w*.5-.012),roofY,0,.024,.02,d-.046,slab);
    }
  }else if(r()>.44)railing(k,0,h+.041,d*.5,w,9);
}

function building(k,signs,type,i,floors,r) {
  const high=type==='u',shop=type==='s',school=type==='c',service=facility(type);
  const w=high?.64+i%3*.069:shop?.909:school?.914:service?.746:.674+.068*(i%4);
  const d=high?.6:shop?.57:school?.434:service?.488:.46+.049*(i%3);
  const wall=rndItem(r,walls),h=floors*F,front=d/2,edge=w/2;
  const external=!shop&&!service&&(i%4===1||school);
  const cols=high?5:shop?4:6;
  const core=high?.17:shop?0:.128;
  const cx=-edge+core*.5;
  // Open ground storey backed by a recessed interior. Upper openings
  // are voids between piers and precast spandrels, not blue glass bands.
  k.box(0,.01,0,w+.086,.02,d+.096,slab);
  const arcade=!shop&&!service&&i%3!==1;
  if(arcade){
    k.box(0,F*.5,-.066,w*.71,F-.012,d*.42,0x414141);
    k.box(.091,.053,.053,.061,.106,.009,inside);
    for(const s of [-1,1])k.box(.06+s*.214,.068,front-.12,.02,.136,.021,slab);
  }else k.box(0,F*.5,0,w-.096,F-.014,d-.154,inside);
  if(high){
    // Double-height void with a side core, intermediate columns and a
    // smaller open floor near the top. Light passes through these bays.
    k.box(0,2*F,0,w-.09,2*F,d-.119,inside);
    if(floors>7)k.box(0,(floors+3)*F*.5,0,w-.09,(floors-7)*F,d-.119,inside);
    k.box(0,h-F*.5,0,w-.09,F,d-.119,inside);
    for(const x of [-.109,.109])k.box(x,4*F,0,.018,2*F,.022,slab);
  }else if(floors>1)k.box(0,(h+F)*.5,0,w-.099,h-F,d-.133,inside);
  if(core){
    k.box(cx,h*.5,0,core,h,d+.038,shade(wall,.89));
    k.box(cx,.053,front+.021,.068,.106,.008,steel);
    k.box(cx+core*.5+.006,h/2,front,.014,h,.062,trim);
  }
  for(let j=0;j<floors;j++){
    const y=j*F, col=shade(wall,.92+.11*r());
    const through=high&&(j===3||j===4||j===floors-2);
    const open=through||!j;
    if(!(high&&j===4))k.box(0,y+.004,0,w+.004,.012,d+.008,0x898a8a);
    for(const s of [-1,1]){
      const z=s*(front-.008);
      if(!open){
        k.box(core*.5,y+.029,z-.009*s,w-core,.049,.037,col);
        k.box(core*.5,y+.122,z-.009*s,w-core,.031,.038,col);
      }
      const count=through?3:cols;
      for(let c=0;c<=count;c++){
        const dx=-edge+core+.01+c/count*(w-core-.02);
        k.box(dx,y+F*.5,z-.009*s,open?.021:(high?.036:.022),open?F-.006:.073,.04,col);
      }
      if(through&&j!==4)railing(k,core*.5,y+.01,z+.012*s,w-core,6);
      else if(j&&i%3===0) {
        k.box(core*.5,y+.107,z+.018*s,w-core,.008,.049,shade(wall,.81));
      }
      if(core&&j>0&&j!==floors-1)k.box(cx,y+.078,s*(front+.021),.057,.049,.005,louvre);
      // Recessed openings on the secondary elevations and narrow returns.
      const x=s*(edge-.005);
      if(s===-1&&core) {
        k.box(x-.01,y+.075,0,.008,.054,.16,louvre);
        k.box(x-.012,y+.078,0,.01,.004,.167,0x879092);
        continue;
      }
      if(open) {
        k.box(x,y+F*.5,0,.018,F,.022,col);
      }else{
        k.box(x-s*.008,y+.03,0,.03,.048,d-.04,col);
        k.box(x-s*.008,y+.12,0,.03,.032,d-.04,col);
        for(const n of [-1.5,-.5,.5,1.5])k.box(x-s*.008,y+.078,n*(d-.089)/3,.032,.058,.049,col);
        if(i%3!==1)k.box(x-s*.031,y+.078,0,.008,.058,d-.044,louvre);
      }
    }
    if(external&&j<Math.min(3,floors-1))stair(k,.066,y,front+.071,j%2?-1:1);
    if(school&&j>0) {
      k.box(.03,y,.351,w-.039,.015,.106,slab);
      railing(k,.047,y+.007,.394,w-.086,17,.048);
    }
  }
  if(external){
    for(const a of [-1,1])k.box(.066+.204*a,.5*F*Math.min(floors-1,3),front+.096,.012,F*Math.min(floors-1,3),.012,steel);
  }
  if(school) {
    k.box(-.305,h*.5,.338,.119,h,.122,slab);
    for(let n=0;n<5;n++)k.box(-.21+n*.152,h*.5,.388,.016,h,.016,0xa4a29c);
    k.box(.016,h,.324,w,.02,.21,0x9c9c93);
  }
  if(high){
    k.box(edge-.011,h/2,front+.008,.026,h,.032,wall);
    k.box(edge-.014,h/2,-front-.008,.028,h,.032,wall);
  }
  if(shop||service) {
    const fabric=service?({q:0x4a635a,m:0xa54b41,d:0x596469})[type]:rndItem(r,[0x69817c,0x908474,0x7a6558,0xb1a580]);
    k.box(0,.129,front+.061,w+.047,.019,.157,fabric);
    for(const a of [-1,1])k.box(a*(edge-.011),.066,front+.124,.015,.132,.016,wall);
    const count=service?2:4;
    for(let j=0;j<count;j++){
      const x=core/2+(w-core)*((j+.5)/count-.5);
      k.box(x,.058,front-.042,(w-core)/count-.025,.102,.011,j%2?0x626668:0x474f51);
      if(!service)for(let n=1;n<7;n++)k.box(x,n*.015,front-.034,(w-core)/count-.025,.003,.007,0x737674);
    }
    if(service)signs.add(k,N+({q:0,m:1,d:2})[type],0,.141,front+.142,.282,.061);
  }
  if(school)signs.add(k,N+5,0,.127,front+.018,.2,.042);
  if(i>=0)signs.add(k,i,core?cx:0,h-.045,front+.024,.105,.053);
  roof(k,w,d,h,r,!service&&!shop&&(high||i%4===2));
  if(type==='m') {
    k.box(0,h+.016,0,.053,.01,.242,0xb33530);
    k.box(0,h+.017,0,.247,.011,.053,0xb33530);
  }
  if(type==='q'){
    k.post(.36,.294,.365,.009,.59,steel);
    k.box(.284,.547,.366,.153,.081,.005,0x58614b);
    k.box(.33,.547,.369,.03,.078,.006,white);
  }
}
function atrium(k,signs,i) {
  const rim=0xc8c6bf,back=0x363c3e;
  // A sunken square, two walkable-looking continuous galleries and a
  // weathered service roof. Modules meet across the lot edges.
  k.box(0,.006,0,.94,.016,.79,0x766f61);
  for(const upper of [false,true]){
    const y=upper?2*F:F;
    for(const side of [-1,1]){
      k.box(side*.343,y,0,.314,.024,.85,upper?0xaaa9a2:slab);
      k.box(0,y,side*.293,.372,.024,.264,upper?0xafaead:slab);
      k.box(0,y-.026,side*.419,1,.04,.023,rim);
      k.box(side*.249,y-.061,side*.174,.486,.104,.017,back);
      k.box(side*.208,y-.065,0,.019,.114,.339,back);
      for(let j=0;j<8;j++){
        const x=(j-3.5)*.138;
        k.box(x,y-F/2,side*.394,.019,F,.022,slab);
        k.box(x,y-.067,side*.185,.008,.108,.008,0x8e908d);
      }
    }
  }
  parapet(k,0,2*F+.012,0,.374,.329,.043);
  parapet(k,0,2*F+.012,0,.988,.84,.036);
  k.box(-.362,2*F+.05,-.214,.184,.091,.263,rim);
  for(let j=0;j<6;j++)k.box(-.268,2*F+.031+j*.011,-.214,.004,.007,.221,steel);
  k.box(.324,2*F+.036,.163,.169,.048,.171,0x828585);
  k.box(.324,2*F+.064,.163,.178,.009,.183,trim);
  stair(k,.06,0,.45);
  stair(k,.06,F,.45,-1);
  signs.add(k,i,-.353,.248,.434,.123,.056);
}
function transit(k,signs,i){
  // Raised station, island platform and a static passenger carriage.
  for(const a of [-1,1])for(const b of [-1,1]){
    k.box(a*.225,.092,b*.24,.044,.185,.048,slab);
    k.box(a*.225,.165,0,.056,.04,.69,slab);
    k.box(a*.232,.29,b*.27,.015,.192,.018,steel);
  }
  k.box(0,.185,0,.999,.037,.676,0xa8a8a5);
  k.box(0,.211,.168,.998,.019,.328,0xc5c3b9);
  k.box(0,.222,.033,.998,.004,.02,0xffcc3a);
  for(const a of [-1,1])k.box(0,.211,-.142+a*.044,1,.016,.011,steel);
  for(const a of [-1,1]) {
    const x=a*.25;
    k.box(x,.274,-.142,.49,.113,.143,0xd5d5d5);
    k.box(x,.281,-.142,.494,.059,.15,0x252d32);
    for(let n=-2;n<=2;n++)k.box(x+n*.093,.28,-.142,.023,.076,.152,0xcacbca);
    k.box(x,.25,-.142,.495,.016,.153,0xcd4336);
    k.box(x,.339,-.142,.472,.024,.125,0x89908e);
    k.box(x,.379,.015,.49,.022,.707,0x676e70,0,.051);
    k.box(x,.389,.278,.476,.016,.18,0xb7bcbb,0,.051);
  }
  railing(k,0,.221,.332,.96,12,.06);
  k.box(0,.156,.341,.53,.057,.02,steel);
  signs.add(k,signs.district,-.085,.156,.353,.279,.055);
  signs.add(k,N+7,.142,.156,.353,.158,.054);
  stair(k,-.09,0,.396,1);
  k.box(.186,.103,.392,.139,.206,.129,slab);
  k.box(.184,.059,.461,.082,.102,.006,steel);
  if(i>=0)signs.add(k,i,.179,.159,.461,.097,.05);
}
function hall(k,signs,i) {
  const w=.87,d=.68;
  k.box(0,.129,0,w,.257,d,slab);
  for(let j=-2;j<=2;j++) {
    const x=j*.164;
    k.box(x,.116,d*.5,.143,.217,.006,inside);
    k.box(x,.218,d*.5+.008,.15,.03,.02,steel);
    for(const a of [-1,1])k.box(x+a*.069,.033,d*.5+.006,.009,.066,.012,amber);
  }
  for(const a of [-1,1]){
    k.box(0,.278,a*.176,.95,.026,.361,0x656967,0,a*.15);
    for(let j=-6;j<=6;j++)k.box(j*.074,.294,a*.176,.006,.007,.361,0x94958c,0,a*.15);
  }
  signs.add(k,N+6,0,.251,d*.5+.024,.17,.044);
  if(i>=0)signs.add(k,i,-.348,.249,d*.5+.018,.083,.042);
}
function parade(k,signs,i) {
  k.box(0,.004,0,.852,.012,.873,0x767973);
  for(const a of [-1,1]){
    k.box(0,.011,a*.39,.78,.002,.007,white);k.box(a*.39,.011,0,.007,.002,.78,white);
  }
  for(let j=-2;j<=2;j++)for(let n=-3;n<=3;n++)k.box(j*.145,.012,n*.091,.039,.003,.012,0xe4ddac);
  k.box(0,.052,-.35,.424,.106,.089,0xbab9ab);
  k.box(0,.107,-.35,.456,.017,.12,steel);
  signs.add(k,N+4,0,.068,-.302,.207,.048);
  if(i>=0)signs.add(k,i,.152,.067,-.302,.074,.037);
  for(const a of [-1,1])k.post(a*.248,.15,-.348,.008,.3,steel);
}

function avenue(k,signs,city,i,r) {
  const {cells}=city;
  const x=i%W,z=Math.floor(i/W),px=xOf(i),pz=zOf(i);
  const dirs=[at(x,z+1),at(x+1,z),at(x,z-1),at(x-1,z)];
  const count=dirs.filter(j=>paved(cells[j])).length;
  k.box(0,-.008,0,1,.051,1,0x909084);
  k.box(0,.01,0,.402,.038,.402,asphalt);
  for(const [n,j] of dirs.entries()){
    k.place(px,G,pz,n*Math.PI/2);
    if(paved(cells[j])) {
      k.box(0,.01,.35,.402,.038,.3,asphalt);
      if(count>2) {
        for(let b=-4;b<=4;b++)k.box(.041*b,.03,.298,.019,.002,.077,0xd7d8ca);
        k.box(.093,.03,.378,.171,.002,.009,white);
      }else {
        for(let j=0;j<2;j++)k.box(0,.03,.111+j*.259,.007,.002,.131,0xdadbd2);
      }
      for(const a of [-1,1]){
        k.box(a*.18,.0297,.35,.005,.001,.3,0xcdbf80);
        for(let t=0;t<4;t++)k.box(a*.21,.027,.235+t*.076,.021,.026,.076,t%2?0xe6e3d7:0x303336);
        k.box(a*.268,.023,.35,.105,.028,.3,0xacaea7);
      }
    }else {
      k.box(0,.019,.351,.404,.036,.297,0xb2b2a9);
      if(!facility(cells[j])&&cells[j]!=='y'){
        for(let t=0;t<8;t++)k.box(t*.05-.175,.031,.207,.05,.015,.017,t%2?0xe1ddd1:0x383b3a);
        k.box(0,.027,.407,.399,.026,.189,verge);
      }
    }
    if(!paved(cells[j])&&!paved(cells[dirs[(n+1)%4]]))continue;
    k.box(.352,.016,.352,.275,.036,.275,verge);
    k.box(.275,.028,.265,.098,.021,.105,0xb4b4ae);
    if(n===1&&(count>2||i%4===2)){
      k.post(.246,.174,.245,.009,.292,steel);
      k.box(.246,.324,.209,.01,.012,.09,steel,0,.145);
      k.box(.246,.331,.159,.027,.016,.065,0x333c3c);
      k.box(.246,.322,.157,.023,.006,.061,0xffedb4);
    }
    if(n===3&&count>2){
      k.post(.263,.117,.257,.008,.165,steel);
      k.box(.263,.184,.26,.157,.048,.01,steel);
      signs.add(k,signs.district,.263,.184,.267,.15,.043);
    }
  }
  k.place(px,DECK-.004,pz);
  if(count>2)for(const a of [-1,1]) {
    k.box(a*.136,0,0,.007,.002,.277,0xc7b886);
    k.box(0,0,a*.136,.277,.002,.007,0xc7b886);
    k.box(0,0,0,.381,.002,.006,0xc7b886,a*Math.PI/4);
  }
  if(cells[i]==='w'){
    // Portable red and white roadworks barriers at each open end.
    for(const [n,j] of dirs.entries())if(paved(cells[j])||!count&&n===0){
      k.place(px,DECK,pz,n*Math.PI/2);
      const front=count?.311:0;
      for(let j=-3;j<=3;j++){
        const c=j%2?0xf0633a:white;
        k.box(j*.052,.018,front,.052,.04,.03,c);
        k.box(j*.052,.043,front,.052,.013,.019,c);
      }
      for(const a of [-1,1])k.box(.134*a,.057,front,.018,.017,.016,amber);
    }
  }
  const n=walkway(city,i);
  if(n!==-1){
    // The span connects opposing blocks, and vanishes when either end
    // is rebuilt or the street is changed.
    k.place(px,BASE,pz,Math.PI*.5*(1-n));
    k.box(0,2*F,0,1.58,.021,.132,0x636769);
    k.box(0,2*F+.113,0,1.58,.013,.149,0x777979);
    for(const s of [-1,1]){
      k.box(0,2*F+.025,s*.058,1.56,.034,.012,0xb3b3af);
      for(let b=0;b<=10;b++){
        k.box(-.7+b*.14,2*F+.057,s*.057,.01,.11,.011,steel);
        if(b<10)k.box(-.63+b*.14,2*F+.063,s*.057,.158,.01,.009,steel,0,0,b%2?.55:-.55);
      }
      k.box(s*.305,F,0,.036,2*F,.117,slab);
    }
  }
}
function supportVan(k,x,y,z,paint) {
  k.box(x,y+.035,z,.236,.032,.092,0x363836);
  k.box(x-.04,y+.073,z,.148,.059,.095,paint);
  k.box(x+.079,y+.069,z,.067,.058,.096,paint);
  k.box(x+.081,y+.076,z,.066,.028,.099,0x242c33);
  k.box(x+.08,y+.1,z,.07,.012,.096,paint);
  for(const a of [-1,1])for(const b of [-1,1])
    k.add(4,x+.078*a,y+.024,z+.045*b,.048,.016,.048,0x1b2021,0,Math.PI*.5);
}
function grove(k,i,r){
  k.place(xOf(i),G,zOf(i));
  k.box(0,-.07,0,1,.14,1,0x717550);
  for(let j=0;j<7;j++) {
    const x=(j%3-1)*.305+(r()-.5)*.23,z=(j<6?Math.floor(j/3)-.56:1)*.293+(r()-.5)*.18;
    const s=.57+r()*.85;
    k.box(x,.114*s,z,.028*s,.231*s,.033*s,0x443f32);
    const tint=rndItem(r,treeGreens);
    k.add(1,x,.279*s,z,.464*s,.394*s,.451*s,tint,r()*6,.1);
    k.add(1,x+.073,.377*s,z+.024,.32*s,.3*s,.299*s,shade(tint,1.26),r()*6);
  }
}
function promenade(k,city,i,r){
  // Landscaping belongs to an empty bank. Replacing the lot or adding
  // an adjoining span clears the entire verge along with it.
  const edge=adjacent(i).find(j=>city.cells[j]==='~');
  if(edge==null||adjacent(i).some(j=>city.cells[j]==='b'||city.cells[j]==='B'))return;
  const x=xOf(i),z=zOf(i);
  k.place(x,G+.035,z,Math.atan2(xOf(edge)-x,zOf(edge)-z));
  k.box(0,.003,.335,1,.008,.33,0xb9b4a2);
  for(let n=-2;n<3;n++)k.box(n*.2,.007,.335,.004,.002,.328,0x8a8a7c);
  const flip=i%2?1:-1;
  for(const j of [-1,1]){
    const u=flip*(.188+j*.097);
    k.box(u,.031,.204,.017,.045,.069,steel);
    k.box(u,.066,.169,.014,.066,.011,steel);
  }
  for(let n=0;n<3;n++)k.box(flip*.188,.055,.182+n*.025,.254,.009,.021,0x956444);
  k.box(flip*.188,.085,.175,.254,.029,.008,0xa77650);
  const s=.78+.45*r(),u=-flip*.235,tint=rndItem(r,treeGreens);
  k.box(u,.01,.06,.195,.021,.195,0x676c59);
  k.post(u,.126*s,.06,.025,.268*s,0x5e4c39);
  k.add(1,u,.297*s,.06,.327*s,.26*s,.322*s,shade(tint,1.37),r()*6);
  k.add(1,u+.055,.377*s,.045,.244*s,.213*s,.209*s,shade(tint,1.69),r()*6);
}
function lot(k,signs,city,i) {
  const type=city.cells[i],r=seed(i*37231+240),x=xOf(i),z=zOf(i);
  if(sea(type))return canal(k,city.cells,i);
  k.place(x,G,z);
  if(paved(type))return avenue(k,signs,city,i,r);
  if(type==='f')return grove(k,i,r);
  if(type==='.'){
    const structures=adjacent(i).filter(j=>adjustable(city.cells[j])||facility(city.cells[j]));
    if(structures.length>1) {
      // Broad shared hardstands, expansion joints and service parking.
      k.box(0,.017,0,1,.049,1,shade(0x96958c,.91+r()*.19));
      for(const s of [-1,1])k.box(s*.47,.043,0,.006,.002,.98,0xc6bba0);
      if(i%2)for(let n=0;n<=5;n++)k.box(.324,.043,n*.128-.32,.254,.002,.006,0xccc8af);
      if(i%3===0)for(const u of [-.19,0,.19])supportVan(k,-.27,.042,u,u?0x525946:0xb0b3aa);
    }else{
      k.box(0,.017,0,1,.036,1,0x777e55);
      promenade(k,city,i,r);
    }
    return;
  }
  k.place(x,G,z,orientation(city,i));
  const tone=shade(0xabaaa2,.93+r()*.15);
  k.box(0,.018,0,1,2*(BASE-G-.018),1,tone);
  k.place(x,BASE,z,k.yaw);
  if(adjustable(type)||facility(type))building(k,signs,type,i,block(city,i).floors,r);
  if(type==='j')transit(k,signs,i);
  if(type==='o')atrium(k,signs,i);
  if(type==='v')hall(k,signs,i);
  if(type==='y')parade(k,signs,i);
}
function finish(k,signs,shadows=true) {
  const {mat}=materials(),crowns=foliage(k),out=k.group(shadows,mat);
  if(crowns)out.add(crowns);
  const faces=signs.mesh();if(faces)out.add(faces);
  return out;
}
// Keep the wooded horizon separate from the edited lots. It is never
// regenerated while painting and needs no update loop in an idle editor.
export function surroundings(){
  const k=new Kit().place(0,G,0),r=seed(7781);
  // Keep the ground beneath the editable lots lower than the canal bed.
  k.box(0,-.214,0,128,.18,128,0x717550);
  for(const sign of [-1,1]){
    k.box(sign*(32+W*.5),-.073,0,64,.146,H,0x717550);
    k.box(0,-.073,sign*(32+H*.5),128,.146,64,0x717550);
  }
  const trees=new Kit().place(0,G,0);
  for(let z=-23;z<=23;z++)for(let x=-25;x<=25;x++){
    const distance=Math.max(Math.abs(x)-W/2,Math.abs(z)-H/2);
    if(distance<=0)continue;
    const h=Math.min(3.6,distance*.26)*(.87+.33*Math.sin(x*.43+z*.23)+.24*Math.cos(z*.76-x*.4));
    const size=1.07+r()*.62;
    trees.add(1,x+r()*.61-.31,h*.49,z+r()*.62-.31,size,.91+h*.92,size,rndItem(r,treeGreens),r()*6);
    if(distance<7)for(let j=0;j<4;j++)
      trees.add(1,x+r()-.5,h*.97+.27,z+r()-.5,.44+r()*.49,.39+r()*.37,.7,rndItem(r,treeGreens),r()*6);
  }
  const out=k.group(false,materials().mat);
  out.children[0].receiveShadow=true;out.add(foliage(trees));return out;
}
export function townModel(city) {
  const k=new Kit(),signs=new Signs(city.name);
  contact(city,materials().ao);
  for(let i=0;i<N;i++)lot(k,signs,city,i);
  const group=finish(k,signs);
  // These batches cover the same editable rectangle. Computing their bounds
  // window by window on every first draw would stall the frame after an edit.
  for(const mesh of group.children)if(mesh.isInstancedMesh)
    mesh.boundingSphere=new T.Sphere(new T.Vector3(0,1,0),Math.hypot(W*.5+1,H*.5+1,2));
  return group;
}
export function townMini(kind){
  const cells=[...'.'.repeat(N)];cells[178]=kind;cells[177]=cells[179]='r';
  const city={cells:cells.join('')};
  const k=new Kit().place(0,G*.5,0),signs=new Signs();
  if(sea(kind)){
    canal(k,city.cells,178,true);
    return finish(k,signs,false);
  }
  k.box(0,-.012,0,.995,G,.995,0x78824d);
  if(kind==='.')k.box(0,.084,0,.984,.03,.988,0x8d945d);
  else lot(k,signs,kind==='r'?city:{cells:city.cells.replaceAll('r','.')},178);
  return finish(k,signs,false);
}


export function townSky(){
  const mesh=new T.Mesh(new T.SphereGeometry(65,32,18),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms:{clouds:{value:materials().tex}},
    vertexShader:`varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D clouds;varying vec3 dir;
      void main(){
        vec3 v=normalize(dir);
        vec2 uv=v.xz/max(.12,v.y+.09)*.074;
        vec3 c=texture2D(clouds,uv).rgb;
        float cover=smoothstep(.395,.723,.83*c.r+.23*c.b+.09*texture2D(clouds,uv*3.7).r);
        float sun=pow(max(0.,dot(v,normalize(vec3(12.,14.,4.)))),18.);
        vec3 sky=mix(vec3(.83,.85,.88),vec3(.106,.246,.485),pow(max(0.,v.y),.52));
        vec3 haze=mix(vec3(.63,.665,.721),vec3(.95,.97,.97),cover);
        gl_FragColor=vec4(mix(sky,haze,cover*.74)+vec3(sun*.25),1.);
        #include <colorspace_fragment>
      }`
  }));
  mesh.renderOrder=-2;return mesh;
}

// Layered crowns face the camera, like the small trees on Baylight's table.
// Generate four cutout silhouettes once. Baking the foliage detail into a
// texture replaces thousands of polygonal crowns with one batch of quads.
let leaves;
function leafMaterial(){
  if(leaves)return leaves;
  const texels=128,cv=document.createElement('canvas');cv.width=texels*4;cv.height=texels;
  const g=cv.getContext('2d'),r=seed(8195);
  for(let n=0;n<4;n++){
    g.save();g.translate(n*texels+64,64);
    const tufts=[];
    for(let j=0;j<125;j++){
      const a=r()*Math.PI*2,len=Math.sqrt(r())*(43+3.9*Math.cos(a*4+n)+2.4*Math.sin(7*a));
      const x=Math.cos(a)*len,y=Math.sin(a)*len;
      tufts.push({x,y,z:Math.sqrt(2600-len*len)+r()*9,radius:7+r()*8});
    }
    for(const {x,y,z,radius} of tufts.sort((a,b)=>a.z-b.z)){
      const lit=.45+.6*z/55-.33*y/55+(.13+r()*.17);
      for(let j=0;j<90;j++){
        const a=r()*Math.PI*2,d=radius*Math.sqrt(r());
        const px=x+Math.cos(a)*d,py=y+Math.sin(a)*d;
        const brightness=Math.floor(Math.min(252,Math.max(12,125*lit*(.68+.57*r()-.37*d/radius+.26*(y-py)/radius))));
        g.fillStyle='rgb('+brightness+','+brightness+','+brightness+')';
        g.fillRect(px,py,1+r()*2.4,1+r()*2.5);
      }
    }
    g.restore();
  }
  const map=new T.CanvasTexture(cv);
  // Depth-tested opaque cutouts provide crisp edges and correct occlusion
  // with no alpha sorting while the town is rotated.
  leaves=new T.ShaderMaterial({uniforms:{atlas:{value:map}},
    vertexShader:`varying vec2 coords;varying vec3 tint;varying float depth;
    void main(){
      vec4 mv=modelViewMatrix*vec4(instanceMatrix[3].xyz,1.);
      float width=instanceMatrix[0][0];
      float height=mix(instanceMatrix[1][1],width,smoothstep(3.,14.,cameraPosition.y));
      mv.xy+=position.xy*vec2(width,height);
      gl_Position=projectionMatrix*mv;
      coords=vec2((uv.x+mod(float(gl_InstanceID),4.))*.25,uv.y);
      tint=instanceColor.rgb;depth=cameraPosition.y<2.?-mv.z:0.;
    }`,
    fragmentShader:`uniform sampler2D atlas;varying vec2 coords;varying vec3 tint;varying float depth;
    void main(){
      vec4 a=texture2D(atlas,coords);
      if(a.a<.42)discard;
      float l=a.r/max(.5,a.a);
      vec3 leaf=tint*(.13+l*l*3.36);
      leaf=mix(leaf,vec3(dot(leaf,vec3(.24,.68,.08))),.28);
      gl_FragColor=vec4(mix(leaf,vec3(.54,.585,.64),smoothstep(20.,83.,depth)),1.);
      #include <colorspace_fragment>
    }`});
  return leaves;
}
const card=new T.PlaneGeometry();
function foliage(k) {
  const all=k.shapes[1];
  if(!all.length)return;
  const m=new T.InstancedMesh(card,leafMaterial(),all.length/10),transform=new T.Matrix4();
  for(let i=0;i<all.length;i+=10){
    transform.makeScale(all[i+3]*1.38,all[i+4]*1.52,1);
    transform.setPosition(all[i],all[i+1],all[i+2]);
    m.setMatrixAt(i/10,transform);
    m.setColorAt(i/10,temp.setHex(all[i+6]));
  }
  k.shapes[1]=[];
  return m;
}
