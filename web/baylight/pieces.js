import * as T from '../vendor/three.module.js';
import {clamp,tau,wrap} from './reach.js';
import {pace} from './game.js';

// Original models shared by the offline atlas baker and live close-ups.
// One kit per landscape keeps materials local to the renderer's lifetime.
export function pieceKit(){
  const pi=Math.PI;
  const dark=0x172639,carbon=0x0b1523,alloy=0x62748a,white=0xf5f4f4,cream=0xffedc2,
    ember=0xe54a0a,orange=0xff9323,ice=0x2974ab,cyan=0x32dadd,indigo=0x5c4ad4,gold=0xf3bf2b;
  const glow=color=>new T.MeshBasicMaterial({color});
  const jet=glow(0x77fcff),hot=glow(0xffd857),pink=glow(0xffb3fc),lit=glow(0xffffff);
  const mats=new Map();
  function mat(color){
    if(color.isMaterial)return color;
    if(!mats.has(color))mats.set(color,new T.MeshStandardMaterial({color,roughness:.54,metalness:.17,flatShading:true}));
    return mats.get(color);
  }
  function model(id,stride=0){
    const root=new T.Group(),animation=[];
    function pivot(start,x,y,z){
      const joint=new T.Group();
      joint.position.set(x,y,z);
      for(const node of root.children.slice(start)){
        node.position.sub(joint.position);joint.add(node);
      }
      root.add(joint);
      return joint;
    }
    function add(geometry,color,x=0,y=0,z=0){
      const mesh=new T.Mesh(geometry,mat(color));
      mesh.position.set(x,y,z);root.add(mesh);return mesh;
    }
    function block(col,x,y,z,w,h,d,cut=.09){
      // Chamfer the corners and bevel the upper and lower plates.
      const k=Math.min(cut,w*.35,d*.35,h*.32);
      const shape=new T.Shape(),a=w*.5-k*.45,b=d*.5-k*.45;
      shape.moveTo(-a+k,-b);
      for(const [u,v] of [[a-k,-b],[a,-b+k],[a,b-k],[a-k,b],[-a+k,b],[-a,b],[-a,-b+k]])shape.lineTo(u,v);
      shape.closePath();
      const g=new T.ExtrudeGeometry(shape,{depth:h-k*.9,bevelSize:k*.45,bevelThickness:k*.45,bevelSegments:1,steps:1});
      g.rotateX(-pi/2).center();
      return add(g,col,x,y,z);
    }
    function drum(col,x,y,z,r,h,top=r,sides=12){
      return add(new T.CylinderGeometry(top,r,h,sides),col,x,y,z);
    }
    const ring=(col,x,y,z,r,b)=>add(new T.TorusGeometry(r,b,6,32).rotateX(pi/2),col,x,y,z);
    const orb=(col,x,y,z,r)=>add(new T.IcosahedronGeometry(r,1),col,x,y,z);
    function rod(col,a,b,r){
      const u=new T.Vector3(...a),v=new T.Vector3(...b),m=u.clone().lerp(v,.5);
      const node=drum(col,m.x,m.y,m.z,r,u.distanceTo(v),r,8);
      node.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.sub(u).normalize());
      return node;
    }
    const mirror=[-1,1];
    if(id===0){
      // Stubby quadcopter with orange rim lights and a bright visor.
      for(const i of mirror)for(const j of mirror){
        const x=i*.91,z=j*.82;
        rod(dark,[0,-.12,0],[x,-.05,z],.14);
        rod(orange,[0,.03,0],[x,.09,z],.058);
        drum(carbon,x,0,z,.21,.44,.24);drum(ember,x,.17,z,.26,.16);
        ring(dark,x,.21,z,.53,.095);ring(hot,x,.29,z,.53,.038);
        const blade=block(alloy,x,.25,z,.95,.06,.13);
        blade.rotation.y=i*j*.6;
        animation.push((t,speed)=>{blade.rotation.y=i*j*(.6+t*1.9*speed)});
        drum(white,x,.3,z,.13,.13);
      }
      block(dark,0,0,0,1.2,.62,1.62,.19);
      block(white,0,.27,.01,1.04,.34,1.47,.13);
      block(ember,0,.43,.05,.55,.14,1.28);
      block(carbon,0,.1,-.81,.94,.42,.18);
      block(jet,0,.14,-.91,.65,.14,.08);
      for(const i of mirror){
        block(dark,i*.46,-.44,0,.12,.36,.95);
        block(ember,i*.33,0,.8,.46,.24,.06);
        block(hot,i*.33,.04,.85,.32,.095,.03);
      }
      block(alloy,0,.29,.67,.42,.08,.5);
    }else if(id===1){
      // Swept-wing mini drones. One unit per animated sprite.
      block(dark,0,0,.08,.84,.6,2.2,.23);
      block(orange,0,.18,-.08,.62,.58,2.13,.21);
      block(carbon,0,.46,-.33,.43,.19,.79);
      block(hot,0,.55,-.56,.29,.06,.17);
      for(const i of mirror){
        block(ember,.69*i,.01,.1,.7,.29,2.31,.22).rotation.y=i*.58;
        block(white,1.06*i,.15,.56,.37,.34,1.16).rotation.y=i*.47;
        block(dark,1.25*i,.28,.98,.19,.57,.74);
        block(jet,i*.38,0,1.05,.34,.28,.25);
      }
    }else if(id===2||id===8){
      const mech=id===2;
      for(const i of mirror){
        const legRoot=root.children.length;
        const x=i*(mech?.58:.37),s=stride*i;
        const y=Math.max(0,s)*.26,z=s*(mech?.36:.59);
        rod(carbon,[x,-.14,.07],[x,y-.99,z-.2],mech?.25:.18);
        const shinRoot=root.children.length;
        rod(alloy,[x,y-.99,z-.2],[x,-1.4+y,z],.19);
        block(mech?ember:indigo,x,y-.93,z-.14,mech?.64:.46,.69,.68,.13);
        block(dark,x,y-1.39,z-.24,mech?.82:.54,.35,mech?1.1:.84);
        block(hot,x,y-1.39,z-(mech?.8:.67),mech?.57:.38,.11,.06);
        block(alloy,x,y-1,z+.18,mech?.39:.31,.43,.2);
        block(hot,x,y-1.34,z+(mech?.31:.19),mech?.49:.28,.085,.06);
        const shin=pivot(shinRoot,x,y-.99,z-.2),leg=pivot(legRoot,x,-.14,.07);
        const shoulder=root.children.length;
        const arm=i*(mech?1.18:.72),az=-s*(mech?.22:.55);
        rod(dark,[arm,.65,0],[arm,0,az],.18);
        block(mech?orange:gold,arm,.71,0,mech?.8:.5,mech?.9:.53,mech?1.32:.59,.14);
        block(mech?white:cream,arm,.96,-.08,mech?.55:.36,mech?.5:.21,mech?1.4:.56);
        block(dark,arm,.01,az,mech?.74:.48,mech?.84:.56,mech?1.08:.55,.15);
        block(mech?ember:indigo,arm,.08,az-(mech?.49:.27),mech?.49:.37,.39,.21);
        block(hot,arm,.2,az-(mech?.6:.39),.26,.11,.05);
        block(orange,arm,.14,az+(mech?.5:.25),mech?.39:.29,.28,.11);
        const sleeve=pivot(shoulder,arm,.71,0);
        animation.push(t=>{
          const wave=Math.sin(t)*i,lift=Math.max(0,i*Math.cos(t));
          leg.rotation.x=wave*(mech?.36:.55)+lift*.22;
          shin.rotation.x=-lift*(mech?.65:.99);
          sleeve.rotation.x=-wave*(mech?.32:.65);
        });
      }
      block(dark,0,.14,0,mech?1.76:1.18,1.4,1.16,.22);
      block(mech?ember:gold,0,.45,-.39,mech?1.62:1.1,.83,.77,.15);
      block(cream,0,.49,-.74,.34,.57,.12);
      block(mech?orange:white,0,mech?1.04:1,0,mech?1.29:1.56,mech?.84:1.29,1.36,.22);
      block(carbon,0,1.04,-.61,mech?1.21:1.56,mech?.46:.82,.45,.18);
      block(mech?jet:pink,0,1.03,-.85,mech?.81:.91,mech?.15:.22,.08);
      block(mech?dark:gold,0,mech?1.47:1.66,.18,.41,.12,.87);
      // The rear visor and backpack read from the riding camera.
      block(alloy,0,.31,.62,mech?1.34:.96,1,.34,.11);
      block(carbon,0,.35,.81,mech?1.12:.74,.78,.13);
      for(const i of mirror){
        block(orange,i*(mech?.59:.42),.36,.78,.14,.84,.17);
        block(mech?jet:pink,i*(mech?.34:.2),.53,.89,.25,.14,.08);
        block(ember,i*.33,1.05,.65,.37,.22,.1);
      }
      for(let j=0;j<3;j++)block(alloy,0,.04+j*.115,.91,mech?.77:.53,.056,.053);
      block(hot,0,1.05,.714,.67,.07,.039);
    }else if(id===6){
      block(dark,0,-.02,0,1.45,.58,2.82,.28);
      block(orange,0,.22,-.15,1.4,.44,2.8,.21);
      block(carbon,0,.53,.17,.97,.59,1.5,.23).rotation.x=-.19;
      block(jet,0,.69,.03,.68,.17,.69).rotation.x=-.19;
      for(const i of mirror){
        block(white,.86*i,.11,.08,.65,.56,2.59,.19).rotation.y=-.15*i;
        block(ember,1.01*i,.17,.41,.29,.61,2.16,.15).rotation.y=-.15*i;
        block(dark,.86*i,.16,.98,.67,.64,.95);
        block(jet,.86*i,.18,1.49,.44,.35,.08);
        block(orange,.98*i,.59,1.16,.18,.91,.65).rotation.x=.37;
      }
    }else{
      const tint=id===9?indigo:ice,shine=id===9?pink:jet;
      drum(carbon,0,-1.25,0,1.22,.41,1.18,8);
      drum(tint,0,-1,0,1.18,.37,.82,8);
      ring(shine,0,-1.1,0,1.15,.061);
      drum(white,0,-.66,0,.76,.59,.54,8);
      drum(dark,0,-.33,0,.59,.32,.77,8);
      if(id===3){
        drum(ice,0,.18,0,.45,1.1,.29);
        for(const i of mirror){
          block(white,i*.59,.31,0,.26,1.7,.43).rotation.z=-i*.28;
          orb(jet,i*.84,1.13,0,.19);
        }
        orb(cyan,0,.86,0,.51);orb(lit,0,1.06,-.22,.32);
        ring(jet,0,.81,0,1.09,.046);ring(ice,0,1.11,0,1.37,.04);
      }
      if(id===4){
        for(let i=0;i<5;i++){
          const a=tau*i/5;
          const x=1.05*Math.cos(a),z=1.05*Math.sin(a);
          rod(alloy,[x*.68,-.51,z*.68],[x,.31,z],.14);orb(jet,x,.39,z,.12);
        }
        add(new T.OctahedronGeometry(.84),cyan,0,.72,0).scale.y=1.25;
        ring(white,0,.72,0,.94,.072).rotation.x=.3;
        ring(jet,0,.65,0,1.19,.06).rotation.z=-.36;
        add(new T.OctahedronGeometry(.35),lit,0,.85,-.51);
      }
      if(id===5){
        const glass=new T.MeshPhongMaterial({color:0x45dcff,transparent:true,opacity:.5});
        add(new T.SphereGeometry(1.65,24,12,0,tau,0,pi/2),glass,0,-.33,0);
        ring(jet,0,-.33,0,1.66,.07);
        for(const i of mirror)ring(lit,0,-.33,0,1.64,.03).rotation.z=i*.62;
        add(new T.IcosahedronGeometry(.65,0),cyan,0,.3,0);
      }
      if(id===7){
        for(let i=0;i<=6;i++){
          const a=tau*i/6;
          const crystal=add(new T.OctahedronGeometry(i?.42:.54),i%2?cyan:white,0,.42,0);
          crystal.scale.y=2.57;
          if(i){
            crystal.rotation.z=-.77;crystal.rotation.order='YXZ';crystal.rotation.y=a;
            crystal.position.set(Math.cos(a)*.8,.2,-Math.sin(a)*.8);
          }
        }
        ring(jet,0,-.17,0,1.43,.07);
      }
      if(id===9){
        orb(indigo,0,.4,0,.89);orb(shine,0,.45,-.25,.81);
        for(let i=-1;i<=1;i++){
          const hoop=ring(i?gold:lit,0,.44,0,1.37,.081);
          hoop.rotation.x=pi*.3;hoop.rotation.z=i*pi*.37;
        }
      }
    }
    root.animate=(phase,speed)=>{for(const move of animation)move(phase,speed)};
    return root;
  }
  return model;
}


// Work in the same normalized stage coordinates as the map. Both the pilot
// and C3 derive these poses locally, including the stagger in a formation.
export function silhouette(land,d,f){
  const {card,lane,rank}=d,air=card===0||card===1;
  const pos=land.at(lane,f);
  const before=land.at(lane,f-.025),ahead=land.at(lane,f+.025);
  const yaw=Math.atan2(ahead[0]-before[0],before[1]-ahead[1]);
  const wing=(rank%2?1:-1)*(card===1?.012:card===8?.009:0)*Math.sin(f*Math.PI);
  pos[0]+=wing*Math.cos(yaw);pos[1]+=wing*Math.sin(yaw);
  const size=[.013,.01,.019,0,0,0,.016,0,.012][card],scale=size/4.72;
  const up=air?.027+.013*Math.sin(f*Math.PI):scale*(card===6?.51:1.59);
  return {pos,yaw,air,wing,size,up,scale};
}

// Match the table cues when riding close. The faceted ice shell and the
// two tapered gold trails stay in model space, including through a turn.
function rideEffects(track){
  const ice=new T.Group(),boost=new T.Group();
  track.add(ice,boost);
  const crystal=new T.DodecahedronGeometry(2.27);
  const shell=new T.Mesh(crystal,new T.MeshPhongMaterial({
    color:0x66dbff,emissive:0x0d8099,specular:0xdafaff,shininess:16,
    transparent:true,opacity:.34,depthWrite:false,flatShading:true
  }));
  const rim=new T.LineSegments(new T.EdgesGeometry(crystal),new T.LineBasicMaterial({
    color:0xbefcff,transparent:true,opacity:.82,depthWrite:false
  }));
  shell.renderOrder=2;rim.renderOrder=3;
  ice.add(shell,rim);
  const material=new T.MeshBasicMaterial({vertexColors:true,depthWrite:false,transparent:true,side:T.DoubleSide});
  const trail=new T.BufferGeometry();
  trail.setAttribute('position',new T.Float32BufferAttribute([0,.19,0,0,-.19,0,.62,0,4.25],3));
  trail.setAttribute('color',new T.Float32BufferAttribute([1,.91,.48,.85,1,.45,.07,.92,1,.27,.03,0],4));
  for(const side of [-1,1]){
    const stripe=new T.Mesh(trail,material);
    stripe.position.set(side*1.02,0,.58);stripe.scale.x=side;
    boost.add(stripe);
  }
  return (lane,t,y,walker,f,still,unit)=>{
    const speed=pace(lane,t,unit);
    ice.visible=speed===0;
    boost.visible=speed===2;
    if(ice.visible){
      ice.position.y=y;
      ice.scale.set(1,walker?1.05:.68,1);
      ice.rotation.y=.36;
      shell.material.opacity=.2+.18*Math.min(1,(lane.frost.until-t)/5);
    }
    if(boost.visible){
      boost.position.y=y+(walker?.24:.02);
      boost.scale.z=still?1:1+.18*Math.sin(f*119);
    }
  };
}

// A single moving model in the 3D pass for the close camera. Reuse each
// model and its materials for subsequent rides, including in the C3 inset.
export function riders(root,land){
  const kit=pieceKit(),models=new Map(),track=new T.Group();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  root.add(track);
  const floor=new T.Group();track.add(floor);
  const flat=(geometry,color,opacity=1)=>{
    const material=new T.MeshBasicMaterial({color,opacity,transparent:true,depthWrite:false,side:T.DoubleSide});
    const mesh=new T.Mesh(geometry,material);
    mesh.rotation.x=-Math.PI/2;floor.add(mesh);return mesh;
  };
  const shadow=flat(new T.CircleGeometry(1,32),0x0b2535,.34);
  // A soft spray of foam, fading away behind each hover pod. Generate
  // one small transparent texture shared by both sides and all frames.
  const spray=document.createElement('canvas');
  spray.width=96;spray.height=256;
  const c=spray.getContext('2d');
  let seed=4198;
  function noise(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  for(let i=0;i<1500;i++){
    const t=noise(),spread=3+t*41;
    const x=48+(noise()+noise()-1)*spread+4*Math.sin(35*t);
    c.fillStyle='rgba(228,255,255,'+(.05+.69*noise()*(1-t))+')';
    c.beginPath();c.ellipse(x,t*256,1+noise()*4,1+noise()*7,0,0,tau);c.fill();
  }
  const map=new T.CanvasTexture(spray);
  const wakes=[-1,1].map(side=>{
    const foam=flat(new T.PlaneGeometry(2.12,7.7),0xc3ffff,.93);
    foam.material.map=map;
    const step=flat(new T.CircleGeometry(.95,6),0x63eaff,.3);
    const rim=flat(new T.RingGeometry(.87,.94,6),0xffe8a6,.83);
    const ripple=flat(new T.RingGeometry(.87,1,28),0xe3fdff);
    return {foam,ripple,side,step,rim};
  });
  const effects=rideEffects(track);
  let active;
  return (rig,game)=>{
    const mount=rig.mount;
    const live=mount&&rig.blend>.69;
    track.visible=!!live;rig.solidRide=live?mount.id:0;
    if(!live)return;
    const {card,f,scale,yaw,pos,up,air}=mount;
    const [x,z]=pos;
    const phase=reduced.matches?0:f*tau*(card===8?12:card===2?8:10);
    if(!models.has(card)){
      const model=kit(card);
      models.set(card,model);track.add(model);
    }
    if(active)active.visible=false;
    active=models.get(card);active.visible=true;
    const ground=land.height(x,z);
    track.position.set(x,ground,z);track.rotation.y=-yaw;
    track.scale.setScalar(scale);
    const walker=card===2||card===8,hover=card===6;
    const bob=walker?.085*Math.abs(Math.sin(phase)):Math.sin(phase)*.048;
    active.position.y=up/scale+bob;
    effects(game.lanes[mount.lane],game.tick,active.position.y,walker,f,reduced.matches,game.drones.find(d=>d.id===mount.id));
    const next=land.at(mount.lane,f+.045),prev=land.at(mount.lane,f-.045);
    const a=Math.atan2(next[0]-x,z-next[1]);
    const bank=reduced.matches||walker?0:clamp(wrap(a-yaw),-.42,.42);
    const grade=(land.height(...next)-land.height(...prev))/Math.max(.001,Math.hypot(next[0]-prev[0],next[1]-prev[1]));
    const slope=land.marina||air?0:clamp(Math.atan(grade),-.42,.42);
    active.rotation.set(slope+(air?-.115:0),0,walker?Math.sin(phase)*.045:-bank,'YXZ');
    active.animate(phase,1);
    floor.rotation.x=slope;floor.position.y=.06;
    shadow.scale.set(1.58,1.23,1);
    shadow.material.opacity=air?.17:.47;
    for(const {foam,ripple,side,step,rim} of wakes){
      const k=(f*16+(side+1)*.25)%1;
      foam.visible=hover;
      foam.rotation.z=side*.26;
      foam.position.set(side*1.98,.045,4.5);
      foam.material.opacity=.88+.11*Math.sin(phase*2);
      step.visible=rim.visible=land.marina&&walker;
      step.position.set(side*(card===2?.59:.45),.041,-.16-.45*side*Math.sin(phase));
      rim.position.copy(step.position);
      step.material.opacity=.2+.3*Math.max(0,-side*Math.cos(phase));
      ripple.visible=!air;
      ripple.material.opacity=(1-k)*(hover?.43:.67);
      ripple.scale.set(.5+k*1.56,.48+k*2.3,1);
      ripple.position.set(side*(hover?1.3:.53),.062,k*3.2);
      ripple.material.color.setHex(land.marina?0xc4faff:0xffbc56);
    }
  };
}
