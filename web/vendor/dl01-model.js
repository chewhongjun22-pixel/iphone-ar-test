// DL-01 quadcopter model from the BrainHack 27 Drone Lab (project/dist/stations/drone-lab/model.js), copied unmodified.
// js/drone.js bakes it into a few merged meshes for the AR fleet.
import * as THREE from 'three';
let gradient=null;
function toonRamp(){
 if(gradient)return gradient;
 gradient=new THREE.DataTexture(new Uint8Array([120,120,120,255,200,200,200,255,255,255,255,255]),3,1);
 gradient.minFilter=gradient.magFilter=THREE.NearestFilter;gradient.needsUpdate=true;return gradient;
}
/** Flat, illustrated paint: three light bands and no specular shine, like an ink-and-wash drawing. */
export function paint(color,extra={}){return new THREE.MeshToonMaterial({color,gradientMap:toonRamp(),...extra});}
export function buildDroneModel(scene){
let drone,rotorBases=[],rotors=[],assembly=[],labelAnchors={},forceArrows=[],payloadGroup,weightArrow,highlightMeshes=[];
function mesh(geo,mat,x=0,y=0,z=0,parent=drone){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;}
function box(w,h,d,mat,x,y,z,parent){return mesh(new THREE.BoxGeometry(w,h,d),mat,x,y,z,parent);}
function cyl(r1,r2,h,mat,x,y,z,parent,segments=40){return mesh(new THREE.CylinderGeometry(r1,r2,h,segments),mat,x,y,z,parent);}
function group(part,base,offset){const g=new THREE.Group();g.position.copy(base);g.userData.part=part;drone.add(g);assembly.push({g,base:base.clone(),offset});return g;}
function lineBetween(a,b,mat,r=.025,parent=drone){const vec=b.clone().sub(a),m=mesh(new THREE.CylinderGeometry(r,r,vec.length(),12),mat,0,0,0,parent);m.position.copy(a).add(b).multiplyScalar(.5);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),vec.normalize());return m;}
function labelAnchor(key,g,pos){const a=new THREE.Object3D();a.position.set(...pos);g.add(a);labelAnchors[key]=a;}
function buildDrone(){
 drone=new THREE.Group();scene.add(drone);
 const cream=paint('#eceee8'),dark=paint('#2c3b55'),rubber=paint('#1d2c40'),orange=paint('#e08a4f'),copper=paint('#c27a4c'),silver=paint('#a5b2aa'),pcb=paint('#3a86a2'),black=paint('#26354c'),led=paint('#badd8b',{emissive:'#7da456',emissiveIntensity:.7});
 const frame=group('frame',new THREE.Vector3(0,.15,0),new THREE.Vector3(0,0,0));
 box(.9,.075,1.25,dark,0,0,0,frame);box(.85,.04,1.18,cream,0,.07,0,frame);
 for(const x of [-.34,.34])for(const z of [-.48,.48]){cyl(.045,.045,.1,silver,x,.08,z,frame,12);cyl(.018,.018,.105,black,x,.087,z,frame,6);}
 // Layered shell, camera nose and four chassis arms.
 const shell=group('frame',new THREE.Vector3(0,.34,0),new THREE.Vector3(0,.85,0));
 const bodyGeo=new THREE.CapsuleGeometry(.38,.54,6,24);const body=mesh(bodyGeo,cream,0,0,0,shell);body.rotation.x=Math.PI/2;body.scale.set(1,.9,.48);
 box(.12,.018,.75,orange,-.14,.18,0,shell);box(.055,.018,.75,dark,.07,.18,0,shell);
 const textCanvas=document.createElement('canvas');textCanvas.width=512;textCanvas.height=256;const ctx=textCanvas.getContext('2d');ctx.clearRect(0,0,512,256);ctx.fillStyle='#294b3e';ctx.font='700 65px sans-serif';ctx.fillText('DL–01',80,110);ctx.font='22px sans-serif';ctx.fillText('EXPERIMENTAL / 01',80,160);const tex=new THREE.CanvasTexture(textCanvas);const decal=mesh(new THREE.PlaneGeometry(.33,.17),new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}),.2,.19,.05,shell);decal.rotation.x=-Math.PI/2;
 const nose=box(.26,.19,.2,dark,0,-.07,.64,shell);const lens=mesh(new THREE.CylinderGeometry(.075,.075,.04,32),black,0,-.07,.76,shell);lens.rotation.x=Math.PI/2;const glass=mesh(new THREE.CircleGeometry(.052,24),paint('#5aa39a'),0,-.07,.783,shell);
 for(let i=0;i<5;i++)box(.2,.02,.018,dark,-.2,.14,-.23+i*.065,shell);
 const board=group('controller',new THREE.Vector3(0,.26,0),new THREE.Vector3(0,.42,0));box(.57,.035,.53,pcb,0,0,0,board);box(.2,.05,.21,black,0,.045,0,board);for(let i=0;i<7;i++){box(.04,.025,.02,silver,-.15+i*.05,.025,.22,board);box(.02,.025,.04,silver,.24,.025,-.15+i*.05,board);}box(.06,.025,.04,led,-.19,.035,-.15,board);
 const battery=group('battery',new THREE.Vector3(0,-.06,-.03),new THREE.Vector3(0,-.42,0));box(.54,.2,.78,rubber,0,0,0,battery);box(.56,.025,.12,orange,0,.11,.15,battery);box(.56,.025,.12,orange,0,.11,-.19,battery);box(.36,.008,.18,cream,0,.105,-.03,battery);
 const wireMat=paint('#c8684a');lineBetween(new THREE.Vector3(.18,0,.38),new THREE.Vector3(.3,.13,.45),wireMat,.018,battery);lineBetween(new THREE.Vector3(.3,.13,.45),new THREE.Vector3(.22,.2,.1),wireMat,.018,battery);
 // The parts the Components lesson names that sit on top: GPS on a mast, the receiver's two antennas and the video antenna.
 const gps=group('gps',new THREE.Vector3(.14,.5,-.38),new THREE.Vector3(0,.55,-.1));
 cyl(.016,.016,.2,silver,0,.1,0,gps,8);cyl(.13,.13,.05,cream,0,.22,0,gps,32);cyl(.1,.1,.012,dark,0,.251,0,gps,32);
 const north=new THREE.Shape();north.moveTo(0,-.06);north.lineTo(.035,.03);north.lineTo(0,.01);north.lineTo(-.035,.03);north.closePath();
 mesh(new THREE.ShapeGeometry(north),cream,0,.258,0,gps).rotation.x=-Math.PI/2;
 const receiver=group('receiver',new THREE.Vector3(0,.42,-.5),new THREE.Vector3(0,.2,-.35));
 box(.12,.03,.09,black,0,0,0,receiver);
 for(const side of [-1,1]){const tip=new THREE.Vector3(side*.3,.22,-.3);lineBetween(new THREE.Vector3(side*.04,.01,-.02),tip,dark,.011,receiver);lineBetween(tip.clone().multiplyScalar(.72),tip,cream,.02,receiver);}
 const vtx=group('vtx',new THREE.Vector3(-.16,.45,-.36),new THREE.Vector3(0,.35,-.2));
 const vtxTip=new THREE.Vector3(-.05,.2,-.13);lineBetween(new THREE.Vector3(),vtxTip,dark,.02,vtx);mesh(new THREE.SphereGeometry(.055,18,12),orange,vtxTip.x,vtxTip.y+.03,vtxTip.z,vtx).scale.set(1,.7,1);
 const positions=[[-1.14,-.94],[1.14,-.94],[-1.14,.94],[1.14,.94]];
 positions.forEach(([x,z],i)=>{
 const arm=group('frame',new THREE.Vector3(),new THREE.Vector3(x*.1,0,z*.1));
 const a=new THREE.Vector3(x*.25,.1,z*.25),b=new THREE.Vector3(x,.14,z);lineBetween(a,b,dark,.095,arm);lineBetween(a.clone().add(new THREE.Vector3(0,.07,0)),b.clone().add(new THREE.Vector3(0,.07,0)),cream,.035,arm);
 for(const xx of [-.03,.03])lineBetween(a.clone().add(new THREE.Vector3(xx,.1,0)),b.clone().add(new THREE.Vector3(xx,.1,0)),i%2?orange:black,.012,arm);
 const esc=group('esc',new THREE.Vector3(x*.65,.23,z*.65),new THREE.Vector3(x*.14,.3,z*.14));box(.23,.045,.3,pcb,0,0,0,esc);box(.18,.025,.19,black,0,.04,0,esc);for(let j=0;j<4;j++)box(.16,.025,.015,silver,0,.06,-.08+j*.05,esc);
 const motor=group('motor',new THREE.Vector3(x,.2,z),new THREE.Vector3(x*.15,.12,z*.15));cyl(.17,.14,.1,dark,0,0,0,motor);cyl(.135,.135,.15,copper,0,.09,0,motor);cyl(.155,.155,.09,dark,0,.17,0,motor);cyl(.08,.08,.035,silver,0,.23,0,motor);for(let j=0;j<12;j++){const ang=j*Math.PI/6;box(.023,.13,.035,black,Math.cos(ang)*.137,.1,Math.sin(ang)*.137,motor).rotation.y=-ang;}
 const prop=group('prop',new THREE.Vector3(x,.47,z),new THREE.Vector3(x*.15,.4,z*.15));const rotor=new THREE.Group();prop.add(rotor);rotors.push(rotor);cyl(.075,.075,.06,cream,0,.01,0,rotor);cyl(.025,.025,.075,silver,0,.02,0,rotor);
 for(let side of [-1,1]){const shape=new THREE.Shape();shape.moveTo(.04*side,-.035);shape.bezierCurveTo(.3*side,-.12,.66*side,-.09,.72*side,.005);shape.bezierCurveTo(.64*side,.11,.24*side,.07,.04*side,.035);shape.closePath();const blade=mesh(new THREE.ExtrudeGeometry(shape,{depth:.018,bevelEnabled:true,bevelThickness:.008,bevelSize:.01,bevelSegments:2,steps:1}),i<2?dark:rubber,0,0,0,rotor);blade.rotation.x=-Math.PI/2;box(.11,.02,.065,orange,side*.62,.014,0,rotor).rotation.y=.07*side;}
 rotor.rotation.y=i*.9;rotorBases.push(new THREE.Vector3(x,.47,z));
 for(const dx of [-.18,.18]){lineBetween(new THREE.Vector3(x*.72+dx,.07,z*.72),new THREE.Vector3(x*.78+dx,-.5,z*.75),silver,.025,frame);}box(.5,.055,.09,rubber,x*.78,-.52,z*.75,frame);
 if(i===0){labelAnchor('motor',motor,[-.1,.15,-.23]);labelAnchor('esc',esc,[-.24,.08,.02]);}if(i===1)labelAnchor('prop',prop,[.25,.13,0]);
 const arrow=new THREE.ArrowHelper(new THREE.Vector3(0,1,0),new THREE.Vector3(x,.5,z),.9,0x3b8f71,.12,.07);drone.add(arrow);forceArrows.push(arrow);
 });
 labelAnchor('frame',frame,[-.65,.1,.1]);labelAnchor('controller',board,[.25,.08,-.23]);labelAnchor('battery',battery,[.3,-.13,.3]);
 payloadGroup=new THREE.Group();drone.add(payloadGroup);box(.7,.38,.58,paint('#d39a62'),0,-.45,0,payloadGroup);box(.72,.02,.08,cream,0,-.25,0,payloadGroup);box(.08,.02,.6,cream,0,-.25,0,payloadGroup);box(.22,.12,.01,cream,0,-.45,.296,payloadGroup);
 weightArrow=new THREE.ArrowHelper(new THREE.Vector3(0,-1,0),new THREE.Vector3(0,0,0),1,0xd78349,.12,.07);scene.add(weightArrow);
 drone.traverse(o=>{if(o.isMesh){let p=o;while(p&&!p.userData.part)p=p.parent;if(p){o.userData.part=p.userData.part;highlightMeshes.push(o);}}});
}

buildDrone();
const originals=new Map();
for(const m of highlightMeshes){const key=m.userData.part+':'+m.material.uuid;if(!originals.has(key)){const mat=m.material.clone();mat.userData.baseEmissive=mat.emissive?.clone();mat.userData.baseIntensity=mat.emissiveIntensity;originals.set(key,mat);}m.material=originals.get(key);}
const outlines=[];
// Ink: an inverted hull pushed out along smoothed normals draws a solid silhouette line around each
// larger part, the way the Arduino lab's models are inked; thin edge lines add the creases inside.
const ink=new THREE.ShaderMaterial({side:THREE.BackSide,uniforms:{width:{value:.013},color:{value:new THREE.Color('#1c2638')}},
 vertexShader:'attribute vec3 inkNormal;uniform float width;void main(){vec4 p=modelMatrix*vec4(position,1.);p.xyz+=normalize(mat3(modelMatrix)*inkNormal)*width;gl_Position=projectionMatrix*viewMatrix*p;}',
 fragmentShader:'uniform vec3 color;void main(){gl_FragColor=vec4(color,1.);\n#include <colorspace_fragment>\n}'});
function addInkNormals(geo){
 if(geo.attributes.inkNormal)return;
 const pos=geo.attributes.position,nor=geo.attributes.normal,sum=new Map(),key=i=>`${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
 for(let i=0;i<pos.count;i++){const k=key(i),v=sum.get(k)||[0,0,0];v[0]+=nor.getX(i);v[1]+=nor.getY(i);v[2]+=nor.getZ(i);sum.set(k,v);}
 const out=new Float32Array(pos.count*3);for(let i=0;i<pos.count;i++){const v=sum.get(key(i)),l=Math.hypot(...v)||1;out.set([v[0]/l,v[1]/l,v[2]/l],i*3);}
 geo.setAttribute('inkNormal',new THREE.BufferAttribute(out,3));
}
for(const m of [...highlightMeshes]){
 const size=(m.geometry.boundingBox||(m.geometry.computeBoundingBox(),m.geometry.boundingBox)).getSize(new THREE.Vector3()).length();
 const flat=m.geometry.type==='PlaneGeometry'||m.geometry.type==='CircleGeometry'||m.geometry.type==='ShapeGeometry'||m.material.isMeshBasicMaterial;
 if(size>.16&&!flat){addInkNormals(m.geometry);const hull=new THREE.Mesh(m.geometry,ink);hull.userData.part=m.userData.part;hull.raycast=()=>{};m.add(hull);}
 if(size>.28){const line=new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry,28),new THREE.LineBasicMaterial({color:0x1f2a3d,transparent:true,opacity:.45}));line.userData.part=m.userData.part;m.add(line);outlines.push(line);}
}
return {drone,rotorBases,rotors,assembly,labelAnchors,forceArrows,payloadGroup,weightArrow,highlightMeshes,select(key){for(const m of highlightMeshes){if(!m.material.emissive)continue;m.material.emissive.copy(m.material.userData.baseEmissive);m.material.emissiveIntensity=m.material.userData.baseIntensity;if(m.userData.part===key){m.material.emissive.set('#3c8496');m.material.emissiveIntensity=.32;}}outlines.forEach(m=>{m.material.opacity=m.userData.part===key?.9:.5;});}};
}
