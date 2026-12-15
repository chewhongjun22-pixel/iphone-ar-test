import * as T from '../vendor/three.module.js';
import {sites,random,tau} from './reach.js';

// Pack the static pieces of each pavilion into one vertex-coloured mesh.
// The lamps are separate so a flip can change their light without rebuilding.
function masonry(){
  const c=document.createElement('canvas');c.width=c.height=512;
  const p=c.getContext('2d'),rand=random(262);
  p.fillStyle='#f4f3f0';p.fillRect(0,0,512,512);
  for(let j=0;j<900;j++){
    p.fillStyle='rgba(81,68,54,'+rand()*.09+')';
    p.fillRect(rand()*512,0,.35+rand()*2,rand()*512);
  }
  for(let j=0;j<34000;j++){
    p.fillStyle='rgba(58,57,49,'+rand()*.19+')';
    p.fillRect(rand()*512,rand()*512,1,1);
  }
  for(let j=0;j<12;j++){
    p.fillStyle='#1b211966';p.fillRect(0,j*512/12,512,1);
    p.fillStyle='#ffffffdc';p.fillRect(0,j*512/12+1,512,1);
  }
  const shade=p.createLinearGradient(0,0,0,512);
  shade.addColorStop(0,'#101e2ba3');shade.addColorStop(.07,'#20292805');
  shade.addColorStop(.82,'#20292805');shade.addColorStop(1,'#15241f70');
  p.fillStyle=shade;p.fillRect(0,0,512,512);
  const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;
  texture.wrapS=T.RepeatWrapping;texture.anisotropy=2;
  return texture;
}

export function stations(parent,{height}){
  const brass=0xad8e62,steel=0xa4aba9,mid=0x65777b,iron=0x283941,glass=0x345161,stone=0xe4e2d7;
  const render=new T.MeshLambertMaterial({vertexColors:true});
  const cement=new T.MeshLambertMaterial({map:masonry(),color:0xd5d2c3});
  const lamps=[];
  for(const [i,[x,z]] of sites.entries()){
    const root=new T.Group();root.scale.setScalar(.001);parent.add(root);
    root.position.set(x,height(x,z),z);
    const h=[20,27,22][i],sides=[32,12,8][i],radius=[5.1,4.25,5.45][i];
    const xyz=[],rgb=[],normals=[],color=new T.Color(),vec=new T.Vector3();
    function build(geo,tint){
      const {position,normal}=geo.attributes,index=geo.index;
      color.setHex(tint);
      for(let j=0;j<(index?index.count:position.count);j++){
        const k=index?index.getX(j):j;
        vec.fromBufferAttribute(position,k);xyz.push(vec.x,vec.y,vec.z);
        vec.fromBufferAttribute(normal,k);normals.push(vec.x,vec.y,vec.z);
        rgb.push(color.r,color.g,color.b);
      }
      geo.dispose();
    }
    function ring(y,a,b,depth,tint,n=sides){
      build(new T.CylinderGeometry(a,b,depth,n).translate(0,y,0),tint);
    }
    function block(y,width,depth,length,angle,dist,tint,lean=0){
      build(new T.BoxGeometry(width,depth,length).rotateX(lean).translate(0,y,dist).rotateY(angle),tint);
    }
    // Low steps, recessed entry hall and a weathered stone shaft.
    for(let n=0;n<4;n++)ring(.14+n*.22,15.5-n*.5,15.5-n*.5,.23,n%2?steel:mid,32);
    ring(1.95,10.2,10.2,2.2,glass,24);ring(3,11.4,11,.3,iron,24);
    ring(3.22,11.45,11.4,.12,stone,24);ring(3.5,8.2,9,.56,mid,24);
    const column=new T.Mesh(new T.CylinderGeometry(radius-1.4,radius+1.5,h-3,sides),cement);
    column.position.y=h*.5+2;root.add(column);
    for(let j=0;j<24;j++){
      const a=tau*j/24;
      block(1.91,.21,2.2,.32,a,10.26,steel);
      if(j%3===0)block(1.9,.38,2.4,.68,a,10.92,stone);
    }
    for(let j=0;j<sides;j++){
      const a=(j+.5)*tau/sides;
      if(i===0&&j%4)continue;
      block(h*.5+2,.25,h-3,.4,a,radius-.036,mid,-2.9/(h-3));
      if(j%2===0)for(let k=0;k<3;k++){
        const y=7+k*(h-9)/3;
        block(y,1.03,1.55,.42,a,radius+1.49-(y-3.5)*2.9/(h-3),iron,-.12);
      }
    }
    for(const y of [4.05,h-2.2,h-.7]){
      const r=radius+1.68-(y-3.5)*2.9/(h-3);
      ring(y,r,r,.38,mid);ring(y+.24,r+.03,r+.03,.12,brass);
    }
    if(i===0)ring(h*.52,5.48,5.73,1.52,0xa65637);
    if(i===2)for(let j=0;j<4;j++)block(h*.5+1,.89,h-3,2.2,tau*j/4,6.3,stone,-.13);
    // Lantern, glazing bars, circular gallery and handrail.
    const deck=7.1+.48*i;
    ring(h+.1,deck-1,4.2,1.6,iron);ring(h+1,deck,deck,.3,steel);
    ring(h+1.23,deck,deck,.2,brass);ring(h+1.7,4.5,4.5,.92,mid);
    ring(h+5.42,5,5,.37,iron);ring(h+6.07,1.3,5.31,1.07,steel);
    ring(h+6.73,1,1,.37,iron);ring(h+7.85,.1,.21,2.1,mid,8);
    for(let j=0;j<18;j++){
      const a=tau*j/18;
      block(h+1.89,.08,1.13,.08,a,deck-.18,iron);
      block(h+3.71,.16,3.12,.17,a,4.27,iron);
      block(h+2.42,deck*.356,.085,.1,a+tau/36,deck-.29,steel);
    }
    const lamp=new T.MeshBasicMaterial({color:0x83faff});
    const light=new T.Mesh(new T.CylinderGeometry(4.21,4.21,3.08,18),lamp);
    light.position.y=h+3.7;root.add(light);lamps.push(lamp);
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
    root.add(new T.Mesh(geo,render));
  }
  return lamps;
}
