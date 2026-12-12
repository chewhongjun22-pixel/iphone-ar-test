// Hand-built landmark models placed at their OSM positions.

import * as THREE from 'three';
import { merlionSculpture } from './merlion.js';
import { signatureLandmarks, deckPoint, Faces } from './signature.js';
import { toWorld, isGroveLayer } from './city.js';

const flatToPoints = (flat, y = 0) => {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push(toWorld(flat[i], flat[i + 1], y));
  return out;
};

const rand = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

export const buildLandmarks = (data, field) => {
  const group = new THREE.Group();
  group.name = 'Landmarks';
  const L = data.landmarks;
  const anchors = {};
  const updaters = [];
  const nightHooks = [];
  const trees = [];
  const mappedTrees = [];

  // ---------- Singapore Flyer ----------
  if (L.flyer) {
    const flyer = new THREE.Group();
    flyer.name = 'Singapore Flyer';
    const R=72, hub=90, count=28, tau=Math.PI*2;
    const v=(x,y,z)=>new THREE.Vector3(x,y,z);
    const at=(u,r,z)=>v(r*Math.cos(u*tau),r*Math.sin(u*tau),z);
    const fixed=new Faces(),frame=new Faces(),glow=new Faces(),platform=new Faces();
    const standard={vertexColors:true,side:THREE.DoubleSide};
    const ceramic=new THREE.MeshStandardMaterial({...standard,roughness:.36,metalness:.21});
    const ivory=0xf4ece3, bronze=0xb37c5e, blue=0x385e7d;
    // Two rim rails, outer walk, diagonal bracing, paired spoke stays and
    // outward-facing saddles. Only the rim moves. The gondolas stay level.
    const wheel=new THREE.Group();
    wheel.name='Flyer · rotating truss';
    wheel.position.y=hub;
    for(let i=0;i<count;i++) {
      const a=i/count,b=(i+1)/count,m=(a+b)*.5;
      for(const sign of [-1,1]) {
        frame.rod(0xa5b8c5,at(a,4,sign*7.2),at(a,68,sign*2.75),.27,.19);
        frame.rod(0xd2dbd9,at(a+.04,5,sign*7.2),at(a,68,-sign*2.75),.18,.21);
        frame.rod(ivory,at(a,68,sign*2.75),at(m,R,sign*2.75),.43);
        frame.rod(0x9eabb7,at(m,R,sign*2.75),at(b,68,sign*2.75),.42);
        for(const t of [a,m]) {
          frame.rod(ivory,at(t,R,sign*2.75),at(t+.5/count,R,sign*2.75),.9,.9,5);
          frame.rod(0x8799a4,at(t,68,sign*2.75),at(t+.5/count,68,sign*2.75),.55,.55,4);
          glow.rod(i%7===0?0xffb17d:0x70c7f7,at(t,R,sign*3.62),at(t+.5/count,R,sign*3.62),.34);
        }
        frame.rod(bronze,at(a,R,sign*2.75),at(a,76.7,sign*3.9),.77,.48,5);
      }
      frame.rod(0x90acbe,at(a,68,2.75),at(a,R,-2.75),.49);
      frame.rod(ivory,at(a,R,2.75),at(a,68,-2.75),.49);
    }
    const lightMat=new THREE.MeshBasicMaterial(standard);
    wheel.add(frame.mesh(ceramic,'Flyer · rim and spokes'),glow.mesh(lightMat,'Flyer · running lights'));
    flyer.add(wheel);

    // The cabin is a single instanced, faceted glass lantern. Twin steel hoops
    // wrap each capsule, with a solid floor, a sun visor and warm interior.
    const cab=new Faces();
    const side=(a,z,r=2.31)=>v(Math.cos(a)*r,Math.sin(a)*r,z);
    for(let i=0;i<10;i++){
      const a=i*tau/10,b=(i+1)*tau/10;
      const shell=(c,z,z1,r,r1)=>cab.quad(c,side(a,z,r),side(b,z,r),side(b,z1,r1),side(a,z1,r1));
      const tint=i===2?ivory:i===7?0x8b5c4c:i===0||i===4?0x91c8d2:blue;
      shell(tint,-3.67,3.67,2.31,2.31);
      for(const s of [-1,1]){
        shell(ivory,s*3.67,s*4.1,2.39,2.03);
        shell(i%3===1?0x7cb0c2:0x305477,s*4.1,s*4.73,2.03,1.35);
        cab.tri(0x234664,side(a,s*4.73,1.35),side(b,s*4.73,1.35),v(0,0,s*4.89));
        shell(0xe4dfcd,s*1.1,s*1.36,2.35,2.35);
      }
    }
    cab.quad(0xffbe81,v(-1.89,-1.1,-3.62),v(-1.89,-1.1,3.62),v(1.89,-1.1,3.62),v(1.89,-1.1,-3.62));
    for(const s of [-1,1]){
      cab.quad(0xffb674,v(s*2.25,-.71,-3.68),v(s*2.25,-.71,3.68),v(s*2.25,-.94,3.68),v(s*2.25,-.94,-3.68));
    }
    const cabMaterial=new THREE.MeshStandardMaterial({...standard,roughness:.24,metalness:.14,emissive:0x224764});
    const capsule=cab.mesh(cabMaterial,'Flyer pod');
    const cabins=new THREE.InstancedMesh(capsule.geometry,cabMaterial,count);
    cabins.name='Flyer · panoramic capsules';
    cabins.position.y=hub;
    cabins.frustumCulled=false;
    flyer.add(cabins);
    const matrix=new THREE.Matrix4();
    const spin=t=>{
      const angle=t*.01;
      wheel.rotation.z=angle;
      for(let i=0;i<count;i++){
        const a=i*tau/count+angle;
        cabins.setMatrixAt(i,matrix.makeTranslation(76.7*Math.cos(a),76.7*Math.sin(a),0));
      }
      cabins.instanceMatrix.needsUpdate=true;
    };
    spin(0);
    updaters.push(spin);

    // Tapered V supports meet at the bearing, with stays descending to the
    // stepped podium. Align the boarding level with the bottom of the wheel.
    for(const s of [-1,1]){
      for(const t of [-1,1]){
        const pier=v(s*42,0,t*16.8),top=v(0,hub,t*6.8);
        fixed.rod(0xcdd6dc,pier,top,3.25,1.85,8);
        fixed.rod(0xb99171,pier,pier.clone().setY(13),3.75,3.3,8);
        fixed.rod(0xaebfcd,top,v(s*52,10,t*18),.29,.25);
        fixed.rod(ivory,v(s*11,hub-22,t*9.1),v(s*23,hub-22,t*11.3),.27,.27);
      }
      fixed.rod(bronze,v(0,hub,s*9.2),v(0,hub,s*10.2),5.7,4.4,20);
      fixed.rod(0x213e60,v(0,hub,s*10.2),v(0,hub,s*10.5),4.4,.01,20);
      for(let i=0;i<28;i++) {
        const a=i*tau/28,b=(i+1)*tau/28;
        fixed.quad(0xf4e1c1,v(Math.cos(a)*4.5,hub+Math.sin(a)*4.5,s*10.6),v(Math.cos(b)*4.5,hub+Math.sin(b)*4.5,s*10.6),
          v(Math.cos(b)*3.3,hub+Math.sin(b)*3.3,s*10.6),v(Math.cos(a)*3.3,hub+Math.sin(a)*3.3,s*10.6));
      }
    }
    fixed.rod(0xb8cad0,v(0,hub,-9.3),v(0,hub,9.3),5.75,5.75,24);
    const terminal=(a,h,k)=>v(54*k*Math.sign(Math.cos(a))*Math.pow(Math.abs(Math.cos(a)),.49),h,
      19*k*Math.sign(Math.sin(a))*Math.pow(Math.abs(Math.sin(a)),.55));
    const belt=(out,c,h,r,y,s)=>out.strip(c,52,(u,k)=>terminal(u*tau,k?y:h,k?s:r));
    for(const h of [.5,4,7.5]){
      belt(fixed,0x1d415e,h,.97,h+2.9,.98);
      belt(platform,0xffbc79,h+2.9,.98,h+3.1,1.01);
      belt(fixed,0xd5cdc0,h+3.1,1.01,h+3.5,1);
    }
    belt(fixed,0xc8bda9,11,1,11.1,0);
    belt(fixed,0x4d826a,11.2,.95,11.2,.78);
    for(let i=0;i<40;i++){
      const a=i*tau/40;
      fixed.rod(ivory,terminal(a,1,.99),terminal(a,11,1),.34,.27);
    }
    flyer.add(fixed.mesh(ceramic,'Flyer · station and pylons'),platform.mesh(lightMat,'Flyer · platform lights'));
    const p=toWorld(L.flyer[0],L.flyer[1]);
    flyer.position.copy(p);
    flyer.rotation.y=L.flyerAngle??.55;
    group.add(flyer);
    anchors.flyer=p.clone().setY(hub);
    field.addDisc(L.flyer[0],L.flyer[1],30,167);
    nightHooks.push(n=>{
      lightMat.color.setScalar(n?1.28:.57);
      ceramic.emissive.setHex(n?0x222839:0);
      cabMaterial.emissiveIntensity=n?.76:0;
    });
  }
  // ---------- Supertree Grove + OCBC Skyway ----------
  if (L.supertreeGrove) {
    const ring = flatToPoints(L.supertreeGrove);
    const center = ring.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / ring.length);
    anchors.supertrees = center.clone().setY(40);
    const r = rand(42);
    // Place trees inside the grove polygon (rejection sampling)
    const inside = (x, z) => {
      let c = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
      }
      return c;
    };
    let tries = 0;
    while (trees.length < 12 && tries++ < 4000) {
      const x = center.x + (r() - 0.5) * 220, z = center.z + (r() - 0.5) * 220;
      if (!inside(x, z) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 24)) continue;
      trees.push({ x, z, h: trees.length < 2 ? 50 : 25 + r() * 16 });
    }
    // Keep the established tree positions and collision footprints.
    trees.sort((a, b) => Math.hypot(a.x - center.x, a.z - center.z) - Math.hypot(b.x - center.x, b.z - center.z));
    trees.forEach((t, i) => { t.h = i < 1 ? 50 : 25 + ((i * 37) % 17); });
    for(const t of trees)field.addDisc(t.x,-t.z,t.h*.36,t.h);
    // Each tree surveyed by OSM is stored as a stack of tapered cylinders.
    // Collapse each stack around its bounding centre for the visual model.
    // Leave the original shapes and the game's additional tree discs intact.
    for(const b of data.buildings.filter(isGroveLayer)){
      const box=new THREE.Box3().setFromPoints(flatToPoints(b.p));
      const {x,z}=box.getCenter(new THREE.Vector3());
      const stack=mappedTrees.find(t=>Math.hypot(t.x-x,t.z-z)<3);
      if(!stack)mappedTrees.push({x,z,h:b.h});
      else if(b.h>stack.h)Object.assign(stack,{x,z,h:b.h});
    }
    group.userData.grovePlan={trees,mappedTrees};
  }

  // The architecture batch adds the curved bridge, museum, grove lattice and hotel.
  if (L.artScience) {
    anchors.artScience = toWorld(L.artScience[0], L.artScience[1], 30);
    field.addDisc(L.artScience[0], L.artScience[1], 43, 62);
  }

  // ---------- Merlion ----------
  if (L.merlion) {
    const origin=toWorld(L.merlion[0],L.merlion[1]);
    group.add(merlionSculpture(origin,nightHooks,updaters));
    anchors.merlion=origin.clone().setY(12);
  }

  // ---------- Marina Bay Sands: SkyPark accent strip ----------
  const mbs = data.buildings.find((b) => b.n === 'SkyPark');
  if (mbs) {
    let x = 0, y = 0;
    for (let i = 0; i < mbs.p.length; i += 2) { x += mbs.p[i]; y += mbs.p[i + 1]; }
    const n = mbs.p.length / 2;
    anchors.skypark = toWorld(x / n, y / n, mbs.h + 2);
    // Each light is a soft axial billboard. Face the camera in view space,
    // preserving the deck's world scale when the city shrinks to a tabletop.
    // Emission disperses along the beam and reaches zero before its far edge.
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xc2e8ff, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    beamMat.forceSinglePass = true;
    beamMat.onBeforeCompile = shader => {
      shader.vertexShader='varying vec2 vBeam;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        vBeam=uv;
        mat4 frame=modelViewMatrix*instanceMatrix;
        vec3 axis=frame[1].xyz;
        vec3 side=cross(axis,frame[3].xyz);
        float width=mix(5.3,21.0,uv.y)*length(axis);
        vec3 across=length(side)>.000001 ? normalize(side) : normalize(frame[0].xyz);
        vec4 mvPosition=vec4(frame[3].xyz+axis*position.y+across*(2.0*uv.x-1.0)*width,1.);
        gl_Position=projectionMatrix*mvPosition;`);
      shader.fragmentShader='varying vec2 vBeam;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
        float d=abs(2.*vBeam.x-1.);
        float profile=exp(-9.*d*d)*.64+.36*(1.-smoothstep(.03,1.,d));
        float fade=(1.-smoothstep(.05,.98,vBeam.y))*exp(-1.48*vBeam.y);
        diffuseColor.a*=profile*fade;
        #include <opaque_fragment>`);
    };
    const g = new THREE.PlaneGeometry(42,700).translate(0,350,0);
    const beams=new THREE.InstancedMesh(g,beamMat,6);
    const mounts=Array.from({length:6},(_,i)=>deckPoint(-156+i*48,.72,210));
    const beamPose=new THREE.Object3D();
    beams.name='SkyPark · roof lights';
    beams.frustumCulled=false;
    beams.visible = false;
    group.add(beams);
    nightHooks.push((nt) => { beams.visible = nt; beamMat.opacity = nt ? .105 : 0; });
    updaters.push((t, _dt, night) => {
      if (!night) return;
      mounts.forEach((p,i)=>{
        beamPose.position.copy(p);
        beamPose.rotation.z=Math.sin(t*.4+i)*.35;
        beamPose.rotation.x=Math.cos(t*.3+i*.7)*.2;
        beamPose.updateMatrix();
        beams.setMatrixAt(i,beamPose.matrix);
      });
      beams.instanceMatrix.needsUpdate=true;
    });
  }

  signatureLandmarks(data, group, anchors, trees, nightHooks, updaters, mappedTrees);

  // Other useful anchors for scenarios
  const label = (name) => data.labels.find((l) => l.n === name);
  const toW = (l, h) => (l ? toWorld(l.p[0], l.p[1], h) : null);
  anchors.mbs = anchors.skypark || toW(label('Marina Bay Sands'), 200);
  anchors.barrage = L.barrage ? toWorld(L.barrage[0], L.barrage[1], 10) : toW(label('Marina Barrage'), 10);
  anchors.raffles = toW(label('Raffles Place'), 0);
  anchors.esplanade = toW(label('Esplanade'), 0);
  anchors.bay = new THREE.Vector3(-350, 0, -200); // open water in the middle of the basin

  let night = false;
  return {
    group,
    anchors,
    update: (t, dt) => updaters.forEach((u) => u(t, dt, night)),
    setNight: (n) => { night = n; nightHooks.forEach((h) => h(n)); },
  };
};
