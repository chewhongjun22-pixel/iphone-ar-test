import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { signalFace } from './course.js';

const ink=0x1e2c43, rubber=0x354760, alloy=0xcbd4df, orange=0xff8b29, amber=0xffb439;
const ivory=0xfff2d0, ice=0xa7f6ff;
const up=new T.Vector3(0,1,0);

// Rounded equipment cases, with separate face, bevel and corner normals.
function housing(w,h,d,r) {
  if(!r)return new T.BoxGeometry(w,h,d);
  const g=new T.BoxGeometry(2,2,2,3,3,3);
  const {position,normal}=g.attributes;
  const n=new T.Vector3();
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    n.set(Math.round(x),Math.round(y),Math.round(z)).normalize();
    normal.setXYZ(i,n.x,n.y,n.z);
    position.setXYZ(i,
      Math.sign(x)*(w/2-r)+r*n.x,
      Math.sign(y)*(h/2-r)+r*n.y,
      Math.sign(z)*(d/2-r)+r*n.z);
  }
  return g;
}

// Colour-coded metalwork and self-lit markings each become one indexed mesh.
// All positions stay local so mission animation only moves the parent group.
function build(name) {
  const pieces=[[],[]],tint=new T.Color();
  function add(geometry,c,lamp=false) {
    tint.set(c);
    const count=geometry.attributes.position.count;
    const rgb=new Float32Array(3*count);
    for(let i=0;i<count;i++) tint.toArray(rgb,3*i);
    geometry.setAttribute('color',new T.BufferAttribute(rgb,3));
    geometry.deleteAttribute('uv');
    pieces[+lamp].push(geometry);
  }
  function box(c,x,y,z,w,h,d,r=0,lit=false,angle=0) {
    add(housing(w,h,d,r).rotateZ(angle).translate(x,y,z),c,lit);
  }
  function barrel(c,top,bottom,height,y,lit=false) {
    add(new T.CylinderGeometry(top,bottom,height,32).translate(0,y,0),c,lit);
  }
  function rod(c,a,b,r,lit=false) {
    const start=new T.Vector3(...a),end=new T.Vector3(...b);
    const direction=end.clone().sub(start);
    const tube=new T.CylinderGeometry(r,r,direction.length(),8);
    tube.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,direction.normalize()));
    add(tube.translate(...start.lerp(end,.5).toArray()),c,lit);
  }
  function finish(scene,visible=false) {
    const group=new T.Group();
    group.name=name;
    for(const [slot,parts] of pieces.entries()) {
      if(!parts.length) continue;
      const geo=mergeGeometries(parts);
      geo.computeBoundingSphere();
      const material=slot
        ? new T.MeshBasicMaterial({vertexColors:true})
        : new T.MeshStandardMaterial({vertexColors:true,metalness:.15,roughness:.42});
      const mesh=new T.Mesh(geo,material);
      mesh.name=name+(slot?' lights':' housing');
      group.add(mesh);
      for(const g of parts)g.dispose();
    }
    group.visible=visible;
    scene.add(group);
    return group;
  }
  return {add,box,barrel,rod,finish};
}

export function makeRing(scene) {
  const group=new T.Group();
  group.name='Mission ring';
  group.add(signalFace(true));
  group.visible=false;
  scene.add(group);
  return group;
}

export function makeBuoy(scene) {
  const {add,barrel,rod,finish}=build('Training buoy');
  // Flotation collar, rubber rub rail, tapered beacon housing.
  barrel(ink,4.32,3.61,.72,-4.79);
  barrel(rubber,5.2,4.32,.77,-4.045);
  barrel(ink,4.13,5.2,.83,-3.245);
  barrel(orange,4.86,5.18,.25,-3.485,true);
  barrel(0xec681e,2.04,4.08,5.05,-.33);
  barrel(ink,2.85,3.52,1.61,-.22);
  barrel(ivory,3.14,3.34,.48,-.22,true);
  barrel(ink,1.93,2.27,.45,2.09);
  barrel(alloy,.72,.89,3.62,3.98);
  barrel(ink,1.57,1.17,.56,5.14);
  barrel(ice,1.46,1.46,1.28,6.01,true);
  barrel(ink,1.64,1.64,.23,6.72);
  add(new T.SphereGeometry(1.45,24,8,0,2*Math.PI,0,Math.PI/2).translate(0,6.90,0),amber,true);
  barrel(orange,1.45,1.45,.1,6.86);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4,x=Math.cos(a),z=Math.sin(a);
    const p=(r,h)=>[r*x,h,r*z];
    rod(ink,p(4.19,-2.94),p(2.12,2.15),.14);
    rod(alloy,p(4.18,-2.84),p(3.68,-1.63),.09);
    if(i%2===0) {
      rod(ink,p(1.49,5.23),p(1.49,6.78),.10);
      rod(orange,p(1.53,2.17),p(.87,4.96),.115);
    }
  }
  return finish(scene);
}

export function makeParcel(scene) {
  const {box,rod,finish}=build('Skyport cargo');
  // The sling pivot sits at local zero. The bottom stays at -4.98 m for
  // the drop animation's existing clearance and the straps rise to -0.54 m.
  box(0xf37a20,0,-3.81,0,3.73,2.20,3.04,.135);
  box(ink,0,-2.995,0,3.76,.14,3.07,.039);
  box(orange,0,-2.677,0,3.74,.56,3.04,.119);
  box(0x4b5364,0,-4.82,0,3.71,.23,3.07,.059);
  for(const s of [-1,1]) {
    // Slung cables terminate in two metallic eyelets on the lid.
    const x=s*1.20;
    box(ink,x,-3.65,0,.295,2.66,3.13,.052);
    box(0x61738b,x,-2.328,0,.39,.142,.54,.045);
    rod(rubber,[x,-2.30,0],[s*.62,-.567,0],.077);
    rod(alloy,[x,-2.30,0],[s*1.091,-1.978,0],.105);
    rod(amber,[s*1.079,-1.941,0],[s*1.045,-1.839,0],.095,true);
    // Recessed side handles, latches and a reflective stripe on each end.
    box(ink,s*1.873,-3.50,0,.051,.354,1.32);
    box(alloy,s*1.894,-3.43,0,.012,.105,1.02);
    box(amber,s*1.893,-2.754,0,.014,.105,1.49,0,true);
    for(const side of [-1,1]) {
      const z=side*1.411;
      box(rubber,s*1.747,-2.698,z,.306,.59,.315,.064);
      box(ink,s*1.719,-4.644,z,.358,.60,.339,.072);
      box(alloy,x,-3.19,side*1.548,.37,.45,.07,.022);
      box(ink,x,-3.19,side*1.574,.276,.303,.023);
      box(amber,x,-3.226,side*1.586,.191,.061,.007,0,true);
      for(const y of [-4.57,-2.67])
        box(alloy,s*1.745,y,side*1.579,.064,.064,.021);
    }
    // A graphic shipping label, two chevrons and a machine-readable-style
    // stripe identify the crate from both chase and tabletop viewpoints.
    box(ink,0,-3.852,s*1.525,1.766,1.162,.034,.014);
    box(ivory,0,-3.85,s*1.552,1.607,.984,.025,0,true);
    for(const dx of [-1,1]) for(const y of [-3.766,-4.034])
      box(ink,s*(-.395+.124*dx),y,s*1.575,.398,.113,.021,0,true,-dx*s*.69);
    const bars=[.06,.035,.078,.022,.035,.065,.032];
    let cursor=.060;
    for(const w of bars) {
      box(ink,s*(cursor+w*.5),-3.762,s*1.574,w,.437,.016,0,true);
      cursor+=w+.041;
    }
    box(ink,s*.349,-4.113,s*1.574,.576,.081,.016,0,true);
    box(amber,0,-2.671,s*1.534,1.13,.100,.034,0,true);
    box(ice,0,-2.671,s*1.555,.41,.054,.012,0,true);
  }
  return finish(scene,true);
}
