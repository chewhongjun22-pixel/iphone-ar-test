// Software rasterizer for the front-end still, using the shipped geometry.
// node scripts/postcard.mjs [width=1800] [supersample=2] [x,y,z,az,tilt,focal] [output.png] [city]
import {readFileSync,writeFileSync} from 'node:fs';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
const out=name=>new URL('../ios/Skyport/'+name, import.meta.url);
const SS=+(process.argv[3]||2), W=+(process.argv[2]||1800)*SS, H=W/2;
const {sin,cos,floor,min,max,abs,sqrt,exp,pow,PI}=Math;
const clamp=x=>min(1,max(0,x));
const rgb=new Float32Array(W*H*3), depth=new Float32Array(W*H), layer=new Uint8Array(W*H);
function mesh(name){
  const data=readFileSync(out(name+'.bin'));
  const slots=data.readUInt32LE(8), parts=[];
  let off=12+slots*12;
  const hubs=Array.from({length:slots},(_,i)=>[0,1,2].map(j=>data.readFloatLE(12+i*12+j*4)));
  for(let i=0;i<4;i++){
    const [id,stride,n,k]=[0,4,8,12].map(j=>data.readUInt32LE(off+j));off+=16;
    const vertices=new Float32Array(data.buffer,data.byteOffset+off,n*stride);off+=n*stride*4;
    const idx=new Uint32Array(data.buffer,data.byteOffset+off,k);off+=k*4;
    parts.push({id,stride,n,vertices,idx});
  }
  return {hubs,parts};
}
// Read the Sub-filtered RGB material maps emitted by materials.mjs.
function texture(name){
  const d=readFileSync(out(name+'.png')), w=d.readUInt32BE(16), h=d.readUInt32BE(20);
  const bytes=inflateSync(d.subarray(41,41+d.readUInt32BE(33))), buf=new Float32Array(w*h*3);
  for(let y=0,i=0,k=0;y<h;y++){
    if(bytes[i++]!==1)throw Error('Expected Sub');
    for(let x=0;x<3*w;x++){if(x>=3)bytes[i]+=bytes[i-3];buf[k++]=pow(bytes[i++]/255,2.2)}
  }
  return {buf,w,h};
}
const mats=[null,null,texture('WindowLights'),texture('Boulevard'),texture('Tide')];
const city=mesh('Marina'), craft=mesh('DL01');
const [cx,cy,cz,az,tilt,focus]=process.argv[4]?.split(',').map(Number)||[-638,114,-272,-.023,.061,.613];
const F=W*focus, cc=cos(az),sc=sin(az), ct=cos(tilt),st=sin(tilt);
const horizon=.5*H-F*Math.tan(tilt);
function raster(part,mirror=false,hub=[0,0,0],spin=0){
  const {id,stride,n,vertices:a,idx}=part, tex=mats[id];
  const v=new Float32Array(n*8);
  const drone=id>4, bank=-.23, yaw=2.04;
  const range=55, centerR=.176*W/F*range, centerD=.143*W/F*range;
  for(let i=0,j=0,k=0;i<n;i++,j+=stride,k+=8){
    let X=a[j]-cx,Y=a[j+1]*(mirror?-1:1)-cy,Z=a[j+2]-cz;
    let r=1,g=1,b=1,u=0,l=0;
    if(drone){
      const x=cos(spin)*a[j]+sin(spin)*a[j+2]+hub[0],z=-sin(spin)*a[j]+cos(spin)*a[j+2]+hub[2],y=a[j+1]+hub[1];
      const x1=x*cos(bank)-y*sin(bank),y1=x*sin(bank)+y*cos(bank);
      const f=cos(yaw)*x1+sin(yaw)*z,d=-sin(yaw)*x1+cos(yaw)*z;
      X=f+(ct*range+st*centerD)*cc-sc*centerR;Z=d+(ct*range+st*centerD)*sc+cc*centerR;Y=y1-st*range-ct*centerD;
      if(id%2===1){r=3.7;g=.38;b=.035}
      else {
        const nx=cos(spin)*a[j+3]+sin(spin)*a[j+5], nz=-sin(spin)*a[j+3]+cos(spin)*a[j+5],ny=a[j+4];
        const h=clamp(ny*.75+nx*.55-nz*.4), e=clamp(-nx*.4+ny*.36+nz*.87);
        const sky=clamp(ny+.3),spec=.49*pow(clamp(.84*ny+.52*nz-.15*nx),24),rim=pow(clamp(-.21*nx+.29*ny-.93*nz),7);
        r=a[j+6]*(.21+1.3*h+e*.45)+.025*sky+spec+rim*.74;
        g=a[j+7]*(.31+.59*h+e*.78)+.05*sky+spec*.78+rim*.24;
        b=a[j+8]*(.52+.53*h+e*1.2)+.097*sky+spec*.58+rim*.065;
      }
    }else{
      if(id<=2){r=a[j+3];g=a[j+4];b=a[j+5]}
      if(tex){u=a[j+stride-2];l=a[j+stride-1]}
    }
    const planar=cc*X+sc*Z, D=ct*planar-st*Y, inv=1/D;
    v[k]=W/2+F*inv*(-sc*X+cc*Z);v[k+1]=H/2-F*inv*(ct*Y+st*planar);v[k+2]=inv;
    v[k+3]=r*inv;v[k+4]=g*inv;v[k+5]=b*inv;v[k+6]=u*inv;v[k+7]=l*inv;
  }
  for(let s=0;s<idx.length;s+=3){
    if(mirror && max(part.vertices[idx[s]*stride+1],part.vertices[idx[s+1]*stride+1],part.vertices[idx[s+2]*stride+1])<2)continue;
    const a=idx[s]*8,b=idx[s+1]*8,c=idx[s+2]*8;
    if(v[a+2]<=0||v[b+2]<=0||v[c+2]<=0)continue;
    const ax=v[a],ay=v[a+1],bx=v[b],by=v[b+1],cx=v[c],cy=v[c+1];
    const x0=max(0,Math.ceil(min(ax,bx,cx))),x1=min(W-1,floor(max(ax,bx,cx)));
    const y0=max(0,Math.ceil(min(ay,by,cy))),y1=min(H-1,floor(max(ay,by,cy)));
    if(x0>x1||y0>y1)continue;
    const den=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
    if(abs(den)<1e-7)continue;
    const ux=(cy-ay)/den,vx=(ay-by)/den,uy=(ax-cx)/den,vy=(bx-ax)/den;
    for(let y=y0;y<=y1;y++){
      let u=(x0-ax)*ux+(y-ay)*uy,l=(x0-ax)*vx+(y-ay)*vy;
      for(let x=x0,q=y*W+x0;x<=x1;x++,q++,u+=ux,l+=vx){
        const m=1-u-l;
        if(u<0||l<0||m<0)continue;
        const inv=v[a+2]*m+v[b+2]*u+v[c+2]*l;
        if(inv<=depth[q])continue;
        depth[q]=inv;layer[q]=id;
        const k=q*3, dist=1/inv;
        let R=(v[a+3]*m+v[b+3]*u+v[c+3]*l)*dist,G=(v[a+4]*m+v[b+4]*u+v[c+4]*l)*dist,B=(v[a+5]*m+v[b+5]*u+v[c+5]*l)*dist;
        if(tex){
          const U=(v[a+6]*m+v[b+6]*u+v[c+6]*l)*dist,V=(v[a+7]*m+v[b+7]*u+v[c+7]*l)*dist;
          const pos=3*(floor((U-floor(U))*tex.w)+floor((V-floor(V))*tex.h)*tex.w);
          const gain=id===2?1.44:id===3?1.68:.3;
          R*=tex.buf[pos]*gain;G*=tex.buf[pos+1]*gain;B*=tex.buf[pos+2]*gain;
        }
        const haze=clamp((dist-390)/1770),fog=haze*haze*(3-2*haze)*.77;
        const warm=exp(-12*(x/W-.57)**2), vis=1-fog;
        rgb[k]=R*vis+fog*(.076+.19*warm);rgb[k+1]=G*vis+fog*(.13+.055*warm);rgb[k+2]=B*vis+fog*.248;
      }
    }
  }
}
let seed=7121;
const rand=()=>(seed=(seed*16807)%2147483647)/2147483647;
const n=Float32Array.from({length:65536},rand);
function noise(x,y){
  const X=floor(x),Y=floor(y),i=(X+Y*137)&65535;
  const u=x-X,v=y-Y,du=u*u*(3-2*u),dv=v*v*(3-2*v);
  return (n[i]*(1-du)+n[(i+1)&65535]*du)*(1-dv)+(n[(i+137)&65535]*(1-du)+n[(i+138)&65535]*du)*dv;
}
function sky(){
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const h=max(0,(horizon-y)/H),u=x/W,k=(x+y*W)*3;
   const dusk=exp(-8.5*h), sun=exp(-20*(u-.57)**2-13*h);
   const a=u*9,b=h*34,c=noise(a,b)*.5+noise(a*2,b*2)*.27+noise(a*4,b*4)*.14+noise(a*8,b*8)*.09;
   const clouds=clamp((c-.5)*4)*exp(-8*h)*(.25+.68*sun);
   const star=(rand()>.9995?rand()*.3:0)*clamp(h*4);
   const sunRadius=sqrt((u-.578)**2+((h-.023)*.5)**2);
   const corona=.42*exp(-sunRadius*23)+2.9*exp(-sunRadius*179)+2*clamp((.008-sunRadius)*650);
   const sea=clamp((y-horizon)*.16)*(.46+noise(u*51,y/H*590)*.22);
   rgb[k]=(.002+.095*dusk+.69*sun+.43*clouds+star+corona)*(1-sea);
   rgb[k+1]=(.012+.11*dusk+.194*sun+.13*clouds+star+corona*.64)*(1-sea*.79);
   rgb[k+2]=(.058+.18*dusk+.035*sun+.09*clouds+star+corona*.32)*(1-sea*.44);
 }
}
sky();
for(const p of city.parts)if(p.id<3)raster(p,true);
const reflect=rgb.slice();depth.fill(0);layer.fill(0);
sky();
for(const p of city.parts)raster(p);
if(process.argv[6]!=='city')for(const p of craft.parts)if(p.id<18)raster(p);else craft.hubs.forEach((h,i)=>raster(p,false,h,i*.88));
for(let y=0;y<H;y++){
 for(let x=0;x<W;x++){
  const q=y*W+x,k=q*3;
  if(layer[q]!==4)continue;
  const u=x/W,v=y/H;
  const jitter=noise(u*66,v*310)+.4*noise(u*152,v*790)-.7;
  const i=min(W-1,max(0,floor(x+.018*W*jitter))),j=min(H-1,max(0,floor(y+H*(.065*jitter+.022*(rand()-.5)))));
  const pos=(j*W+i)*3;
  const f=.29+.15*rand(), shine=pow(noise(u*85,v*396),7);
  rgb[k]+=reflect[pos]*f+shine*.066;rgb[k+1]+=reflect[pos+1]*f+shine*.1;rgb[k+2]+=reflect[pos+2]*f+shine*.11;
 }
}
const width=W/SS,height=H/SS,image=new Float32Array(width*height*3);
for(let y=0;y<H;y++)for(let x=0;x<W;x++){
 const k=3*(y*W+x),j=3*(floor(y/SS)*width+floor(x/SS));
 for(let c=0;c<3;c++)image[j+c]+=rgb[k+c]/(SS*SS);
}
// Linear-space soft knee and separable bloom.
const glow=image.map(c=>max(0,c-.38)),temp=glow.slice();
function blur(src,dest,r,d){
 const per=d===3?width:height, lines=d===3?height:width, stride=d===3?3*width:3;
 for(let l=0;l<lines;l++)for(let c=0;c<3;c++){
  const start=l*stride+c;
  let sum=src[start]*r;
  for(let i=0;i<=r;i++)sum+=src[start+i*d];
  for(let i=0;i<per;i++){
    dest[start+i*d]=sum/(2*r+1);
    sum+=src[start+min(per-1,i+r+1)*d]-src[start+max(0,i-r)*d];
  }
 }
}
for(const r of [2,5,12,26]){
  blur(glow,temp,r,3);blur(temp,glow,r,3*width);
  for(let j=0;j<image.length;j++)image[j]+=glow[j]*.27;
}
const output=Buffer.alloc((3*width+1)*height);
for(let y=0;y<height;y++)for(let x=0;x<width;x++){
 const vignette=1-.44*((x/width-.60)**2+(y/height-.46)**2);
 const grain=(rand()-.5)*1.4;
 for(let c=0;c<3;c++){
   let z=image[(y*width+x)*3+c]*vignette;
   z=z<.56?z:.56+.44*(1-exp(-2.272*(z-.56)));
   output[(3*width+1)*y+1+x*3+c]=min(255,max(0,Math.round(255*pow(clamp(z),.49)+grain)));
 }
}
const word=v=>{const b=Buffer.alloc(4);b.writeUInt32BE(v);return b};
function chunk(name,data){
 const bytes=Buffer.concat([Buffer.from(name),data]);
 return Buffer.concat([word(data.length),bytes,word(crc32(bytes))]);
}
writeFileSync(process.argv[5]||out('Bay.png'),Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([word(width),word(height),Buffer.from([8,2,0,0,0])])),chunk('IDAT',deflateSync(output)),chunk('IEND',Buffer.alloc(0))]));
