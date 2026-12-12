import * as T from 'three';

// The flight model owns the gate radius and orientation. Only the small
// luminous ticks turn. The crossing plane remains fixed at every frame.
const turn=Math.PI*2;
const palette=[0xff812b,0x42e5ff,0xffcf35];

// The illuminated front and back of the gate share one annular surface.
// Antialiased markings, segmented emitters and a soft halo share a single
// draw. The hole is open geometry, even when seen from straight on.
export function signalFace(marker=false,secondary=false) {
  const surface=new T.ShaderMaterial({
    uniforms:{
      tint:{value:new T.Color(palette[secondary?1:0])},
      turn:{value:0}, power:{value:secondary?.74:1}
    },
    defines:marker?{MARKER:1}:{},
    transparent:true,side:T.DoubleSide,depthWrite:false,
    vertexShader:`
      varying vec2 point;
      void main(){
        point=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec3 tint;
      uniform float turn;
      uniform float power;
      varying vec2 point;
      float stroke(float d,float radius,float pixel){
        return 1.-smoothstep(radius-pixel,radius+pixel,abs(d));
      }
      void main(){
        float r=length(point);
        float pix=clamp(.62*fwidth(r),.0003,.049);
        float a=atan(point.y,point.x)*.159154943;
        float d=r-1.;
        float fade=1.-smoothstep(.009,.029,pix);
        float code=abs(fract((a-turn)*48.+.5)-.5);
        float major=abs(fract(a*8.+.5)-.5);
        float ticks=stroke(code,.085,pix*6.)*stroke(r-.93,.018,pix)*fade;
        float shaft=stroke(major,.042,pix*1.3)*stroke(r-.941,.033,pix);
        float fillet=stroke(r-.968,.0035,pix)*fade;
        #ifdef MARKER
          float sector=abs(fract(a*4.+.5)-.5);
          float segment=smoothstep(.043,.058,sector);
          float core=stroke(d,.018,pix)*segment;
          float white=stroke(d+.008,.0045,pix)*segment;
          float arrow=stroke(r-(.965+sector*1.48),.016,pix)*
            (1.-smoothstep(.041,.055,sector));
          shaft=max(shaft,arrow);
          float halo=exp(-abs(d)*34.)*(.25+.75*segment);
        #else
          float segment=smoothstep(.018,.039,major);
          float core=stroke(d,.019,pix)*segment;
          float white=stroke(d+.006,.006,pix)*segment;
          float halo=exp(-abs(d)*27.);
        #endif
        float ink=max(core,max(shaft,max(.65*fillet,ticks)));
        float alpha=power*max(ink,.56*halo);
        vec3 colour=tint*(1.08+.46*halo);
        colour=mix(colour,vec3(1.,.975,.84),clamp(white*.94+.7*shaft,0.,1.));
        gl_FragColor=vec4(colour,clamp(alpha,0.,1.));
        #include <colorspace_fragment>
      }`
  });
  surface.forceSinglePass=true;
  const face=new T.Mesh(new T.RingGeometry(.89,marker?1.12:1.09,128),surface);
  face.name=marker?'Navigation beacon':'Gate light';
  return face;
}

function bars(group,count,material,thickness,inner,outer){
  const bars=new T.InstancedMesh(new T.BoxGeometry(thickness,outer-inner,.032),material,count);
  const dummy=new T.Object3D();
  for(let i=0;i<count;i++){
    const angle=i*turn/count, r=(outer+inner)/2;
    dummy.rotation.z=angle;
    dummy.position.set(-r*Math.sin(angle),r*Math.cos(angle),0);
    dummy.updateMatrix();
    bars.setMatrixAt(i,dummy.matrix);
  }
  group.add(bars);
  return bars;
}

function hoop(secondary){
  const root=new T.Group();
  root.name=secondary?'On deck':'Active gate';
  const face=signalFace(false,secondary);
  const glow=face.material.uniforms;
  const shade=new T.MeshStandardMaterial({color:0x3d536e,roughness:.29,metalness:.36});
  const rim=new T.Mesh(new T.TorusGeometry(1.025,.025,8,112),shade);
  const bulbs=new T.MeshBasicMaterial({color:palette[secondary?1:0]});
  // Narrow light pipe remains visible from acute angles, when the flat
  // emitters disappear. Keep the outer housing clear of the crossing plane.
  const pipeMaterial=bulbs.clone();
  pipeMaterial.depthWrite=false;
  const pipe=new T.Mesh(new T.TorusGeometry(.997,.011,6,112),pipeMaterial);
  pipe.renderOrder=1;
  root.add(rim,pipe,face);
  if(!secondary){
    bars(root,8,shade,.086,1.012,1.106);
    bars(root,8,bulbs,.064,1.106,1.16);
  }
  root.visible=false;
  return {root,place(gate,finish,t,reduced){
    root.visible=!!gate;
    if(!gate)return;
    const tint=palette[secondary?1:finish?2:0];
    bulbs.color.set(tint);pipeMaterial.color.set(tint);glow.tint.value.set(tint);
    root.position.copy(gate);
    root.rotation.set(0,gate.yaw,0,'YXZ');
    root.scale.setScalar(gate.radius);
    if(!reduced){
      glow.turn.value=t*.24/turn;
      glow.power.value=(secondary?.72:1)*(.96+.065*Math.sin(t*3));
    }
  }};
}

export class RaceCourse {
  constructor(scene,reduced){
    this.reduced=reduced;
    this.active=hoop(false);
    this.next=hoop(true);
    this.burst=new T.Group();
    this.shine=new T.MeshBasicMaterial({color:0xffebb1,transparent:true,depthWrite:false,blending:T.AdditiveBlending});
    bars(this.burst,36,this.shine,.022,.95,1.18);
    this.burst.add(new T.Mesh(new T.TorusGeometry(1,.018,5,72),this.shine));
    this.burst.visible=false;
    scene.add(this.active.root,this.next.root,this.burst);
    this.reset();
  }
  reset(){
    this.active.root.visible=this.next.root.visible=this.burst.visible=false;
    this.last=0;
    this.pulse=-Infinity;
  }
  update(game,t){
    const {route,stage}=game;
    const current=route[stage];
    this.active.place(current,stage===route.length-1,t,this.reduced);
    this.next.place(route[stage+1],false,t,this.reduced);
    if(!this.reduced && stage>this.last){
      const passed=route[stage-1];
      this.burst.position.copy(passed);
      this.burst.rotation.set(0,passed.yaw,0,'YXZ');
      this.radius=passed.radius;
      this.pulse=t;
    }
    this.last=stage;
    const u=(t-this.pulse)/.55;
    this.burst.visible=u<1;
    if(this.burst.visible){
      this.burst.scale.setScalar(this.radius*(1+u*(1.2-.6*u)));
      this.shine.opacity=(1-u)**2;
    }
  }
}
