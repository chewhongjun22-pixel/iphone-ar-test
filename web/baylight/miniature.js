// One compact architectural model for both cameras. The original
// survey, landmarks and street lighting are baked by scripts/baylight-table.
// No district construction, reflection camera or sky shaders on the table.
import * as T from '../vendor/three.module.js';
import {radius,festival} from './marina.js';
import {lights} from './festival.js';
import {tau} from './reach.js';
import {preparePrograms} from './landscape.js';
import {waterView} from './water-view.js';

function architecture(parent,{position,paint,index,eye,glass,width,height},map,atlas){
  const crowns=new T.Texture(atlas);
  crowns.flipY=false;crowns.needsUpdate=true;
  const probes=new T.DataTexture(glass,width,height);
  probes.minFilter=probes.magFilter=T.LinearFilter;
  probes.needsUpdate=true;
  const roofs=new T.Texture(map);
  roofs.anisotropy=2;roofs.needsUpdate=true;
  const geometry=new T.BufferGeometry();
  // The signed 16-bit positions already bound this city. It fills both
  // views, so skip rescanning every vertex for a tighter bounding sphere.
  geometry.boundingSphere=new T.Sphere(new T.Vector3(),Math.sqrt(3)*32768);
  geometry.setAttribute('position',new T.BufferAttribute(position,3));
  geometry.setAttribute('paint',new T.BufferAttribute(paint,4));
  geometry.setIndex(new T.BufferAttribute(index.subarray(0,eye),1));
  const material=new T.ShaderMaterial({
    side:T.DoubleSide,uniforms:{roofs:{value:roofs},probes:{value:probes},crowns:{value:crowns},approach:{value:0}},
    vertexShader:`
      attribute vec4 paint;
      varying vec3 p;
      varying vec4 surface;
      void main(){
        surface=vec4(paint.rgb/255.,paint.a);
        p=position/8.;
        if(paint.a==7.){
          // Only expand the canopy in the water-level draw range.
          float right=step(128.,paint.r);
          vec2 across=normalize(vec2(viewMatrix[0][0],viewMatrix[2][0]));
          p.xz+=across*(right-.5)*mod(paint.r,128.)*.25;
          surface=vec4(right,(paint.b+step(.1,p.y))*.25,paint.g/255.,7.);
        }
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p*8.,1.);
      }`,
    fragmentShader:`
      varying vec3 p;
      varying vec4 surface;
      uniform sampler2D roofs,probes,crowns;
      uniform float approach;
      const float R=${radius.toFixed(1)};
      const float north=${(festival.headingOffset/tau).toFixed(8)};
      // Floor bands fade into the glass when they approach a pixel.
      float line(float u,float w){
        float dx=max(fwidth(u),.01);
        return (1.-smoothstep(w-.45*dx,w+.45*dx,abs(fract(u+.5)-.5)))
          *(1.-smoothstep(.28,.83,dx));
      }
      void main(){
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        vec3 eye=normalize(cameraPosition*R-p);
        float edge=R*(1.+3.*approach);
        if(dot(p.xz,p.xz)>edge*edge)discard;
        // The sun direction is expressed in the rotated table's axes.
        vec3 sun=normalize(vec3(-.25,.66,1.15));
        float key=max(dot(n,sun),0.);
        float sky=max(n.y,0.);
        vec3 albedo=surface.rgb;
        float type=surface.a;
        vec3 light=vec3(.61,.685,.753)+key*vec3(.54,.47,.39)+sky*.11;
        vec3 rgb=albedo*light;
        vec2 roofUV=vec2(.5)+p.xz*vec2(.5,-.5)/R;
        vec3 roof=texture2D(roofs,roofUV).rgb;
        float distanceToEye=length(cameraPosition*R-p);
        float close=(1.-smoothstep(250.,980.,distanceToEye))*approach;
        if(abs(type-7.)<.4){
          float y=fract(surface.y*4.);
          float row=floor(surface.y*4.);
          vec2 uv=vec2(surface.x,(row+max(.002,(y-.18)/.82))*.25);
          vec4 leaf=texture2D(crowns,uv);
          if(leaf.a<.48&&abs(surface.x-.5)>.018)discard;
          float luma=leaf.g*(.64+.58*y)+.09*leaf.r;
          rgb=surface.z*mix(vec3(.235,.405,.376),vec3(1.04,1.34,.61),luma);
          if(leaf.a<.48)rgb=vec3(.22,.165,.12);
        }else if(abs(type-3.)<.4){
          // The original canopy colours are lit at the crown and shaded at its base.
          rgb=albedo*vec3(.82,1.04,.88)*(.88+key*.36);
        }else if(abs(type-5.)<.4){
          rgb=roof;
        }else if(abs(type-1.)<.4||type>3.6){
          vec3 ray=reflect(-eye,n);
          float reflectance=pow(1.-clamp(dot(n,eye),0.,1.),3.);
          float height=clamp(p.y/220.,0.,1.);
          float sheen=pow(max(dot(ray,normalize(vec3(-.78,.36,-.6))),0.),8.);
          float stripe=.5+.5*sin(dot(ray.xz,vec2(7.,11.)));
          float hotel=1.-step(.4,abs(type-6.));
          float tower=max(hotel,step(7.5,type));
          float floorPitch=hotel>.5?3.56:4.1,bayPitch=3.8;
          float reflected=0.;
          if(type>10.){
            // Reproject the surveyed neighbours onto the curtain walls.
            // The probes hold the nearest and tallest roof along each ray.
            vec3 profile=surface.rgb*255.;
            bayPitch=max(1.,profile.g*.05);
            floorPitch=max(1.,profile.b*.05);
            float row=(profile.r+.5)/float(textureSize(probes,0).y);
            albedo=texture2D(probes,vec2(.5/514.,row)).rgb;
            float azimuth=fract(atan(ray.z,ray.x)*.159154943+north);
            vec4 view=texture2D(probes,vec2((1.5+512.*azimuth)/514.,row));
            vec2 y=p.y+view.ga*1530.*ray.y/max(length(ray.xz),.16);
            vec2 end=view.rb*318.75;
            vec2 hit=smoothstep(-5.,5.,min(y,end-y))*step(vec2(1.),end);
            reflected=max(hit.x,hit.y);
          }
          float floorLine=line(p.y/floorPitch,.095);
          float u=dot(p.xz,vec2(n.z,-n.x));
          float mullion=line(u/bayPitch,.049);
          float metal=line(u*.083,.053);
          float belt=line(p.y/(floorPitch*12.),.01);
          float band=smoothstep(.25,.31,height+.07*stripe);
          vec3 glass=mix(vec3(.045,.123,.195),vec3(.61,.815,.94),.61*height+.13*stripe+.12*band);
          glass+=vec3(.34,.27,.15)*sheen+vec3(.18,.24,.29)*reflectance;
          float tint=mix(.20,.42,tower);
          rgb=mix(albedo*light,glass,tint);
          rgb*=.75+.285*key+.13*height;
          rgb*=1.-reflected*.31;
          rgb+=vec3(.11,.088,.058)*sheen*height;
          rgb+=vec3(.13,.105,.08)*smoothstep(.45,.95,key)*height;
          rgb+=.055*stripe*height;
          rgb+=vec3(.165,.178,.19)*floorLine+vec3(.14,.155,.175)*mullion;
          // Aluminium fins, structural piers and the warmer bronze caps
          // still read when a single storey occupies less than a pixel.
          float piers=type>10.?line(u/(bayPitch*5.),.08):metal;
          rgb+=tower*(.096*piers+.103*belt);
          if(abs(type-21.)<.4||abs(type-27.)<.4)rgb=mix(rgb,vec3(.78,.79,.76),.51*piers);
          if(abs(type-19.)<.4||abs(type-30.)<.4)rgb+=vec3(.17,.092,.029)*metal;
          // Rear-lit rooms, recessed floors and alternating fins. Fade
          // individual panes before their boundaries reach a single pixel.
          vec2 pane=vec2(u/bayPitch,p.y/floorPitch);
          float resolvable=1.-smoothstep(.26,.72,max(fwidth(pane.x),fwidth(pane.y)));
          vec2 cell=floor(pane);
          float room=fract(52.982*fract(dot(cell,vec2(.06711,.00584))));
          vec3 window=rgb*(.83+.24*room+.08*fract(pane.y));
          window+=.065*vec3(.24,.54,.66)*sin(u*.19+p.y*.024);
          window=mix(window,vec3(.98,.737,.429),smoothstep(.925,.99,room)*.72);
          rgb=mix(rgb,window,resolvable*(1.-max(mullion,floorLine))*close);
          rgb+=close*(vec3(.11,.10,.08)*metal+vec3(.12,.10,.07)*belt);
          rgb=mix(rgb,vec3(.068,.137,.187),.52*close*floorLine*(1.-metal));
          // High angles mostly reflect the nearby roofs and water. Keep
          // steel and spandrels visible as fine mullions fade into a pixel.
          float high=mix(1.,.255,approach);
          rgb*=mix(vec3(1.),vec3(.702,.64,.626),tower*high);
          rgb*=mix(vec3(1.),vec3(.98,.926,.91),hotel*approach);
        }else if(abs(type-2.)<.4){
          rgb=mix(rgb,roof,.8);
        }else if(sky>.5){
          rgb=mix(rgb,roof,.57*smoothstep(.5,.96,sky));
        }
        float fog=approach*smoothstep(540.,2440.,distanceToEye);
        gl_FragColor=vec4(mix(rgb,vec3(.783,.865,.91),fog),1.);
      }`
  });
  const model=new T.Mesh(geometry,material);
  model.scale.setScalar(1/(8*radius));
  parent.add(model);
  return model;
}

// A single turned-metal dial. Draw its minute marks in screen-aware widths
// rather than several hundred one-pixel line primitives at grazing angles.
function bezel(parent){
  const profile=[[1,.0001],[1,-.009],[1.006,-.012],[1.039,-.012],[1.046,-.016],
    [1.046,-.026],[1.039,-.03],[1.039,-.042],[1.042,-.045],[1.042,-.055],[1.03,-.064],[1.01,-.068]];
  const shape=new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),192);
  const metal=new T.ShaderMaterial({side:T.DoubleSide,vertexShader:`
    varying vec3 p;
    void main(){
      p=position;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,fragmentShader:`
    varying vec3 p;
    void main(){
      float angle=atan(p.x,p.z);
      float r=length(p.xz),depth=-p.y;
      float l=.5+.5*cos(2.*angle+.7);
      vec3 col=mix(vec3(.038,.071,.102),vec3(.17,.235,.28),l);
      if(depth<.015){
        float scale=angle*28.64789;
        float w=clamp(fwidth(scale),.014,.42);
        float ticks=1.-smoothstep(.035,.05+w,abs(fract(scale+.5)-.5));
        float major=step(abs(fract(scale/5.+.5)-.5),.07);
        float section=step(abs(fract(scale/15.+.5)-.5),.025);
        float length=.005+.008*major+.008*section;
        float edge=smoothstep(1.035-length-.0008,1.035-length+.0008,r)*(1.-smoothstep(1.035,1.037,r));
        col=mix(col,vec3(.64,.83,.88)+.15*major,ticks*edge);
        if(r<1.004)col=vec3(.28,.76,.80);
        if(r>1.038)col=vec3(.33,.53,.59)+l*.22;
      }else if(depth>.028&&depth<.032){
        col=vec3(.21,.77,.83)*(.62+.38*l);
      }else if(depth>.042)col*=.65;
      gl_FragColor=vec4(col,1.);
    }`});
  parent.add(new T.Mesh(shape,metal));
  const shadow=new T.Mesh(new T.PlaneGeometry(2.64,2.64),new T.ShaderMaterial({
    transparent:true,depthWrite:false,vertexShader:`
      varying vec2 coord;
      void main(){
        coord=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,fragmentShader:`
      varying vec2 coord;
      void main(){
        float d=length(coord);
        gl_FragColor=vec4(.005,.014,.025,.64*(1.-smoothstep(.85,1.29,d)));
      }`
  }));
  shadow.rotation.x=-Math.PI/2;shadow.position.set(.01,-.084,-.023);parent.add(shadow);
}

// Each of the twelve petals goes dark with one festival light. Updating a
// single uniform changes both camera views without rebuilding the stage.
function lanterns(parent,land){
  const pos=[],paint=[],segments=[],lit={value:lights};
  for(const [x,z] of land.sites){
    function face(a,b,c,tint,segment=0){
      for(const [u,y,v] of [a,b,c]){
        pos.push(x+u*.001,y*.001,z+v*.001);
        paint.push(...tint);segments.push(segment);
      }
    }
    const top=30.7;
    const p=(a,r,y)=>[r*Math.cos(a),y,r*Math.sin(a)];
    const steel=[.088,.181,.23],gilt=[.98,.736,.39],glow=[0,0,0],white=[1,.958,.84];
    // Narrow bronze rails, a lit waterline and a faceted pearl above
    // the two crowns of curved porcelain petals.
    for(let j=0;j<24;j++){
      const a=tau*j/24,b=tau*(j+1)/24;
      function band(r,h,s,k,tint){
        face(p(a,r,h),p(a,s,k),p(b,r,h),tint);
        face(p(a,s,k),p(b,s,k),p(b,r,h),tint);
      }
      band(17,-.3,18,1.2,steel);
      band(18,1.2,18,1.62,glow);
      band(18,1.62,17.5,2,gilt);
      band(17.5,2,6,2,steel);
      band(6,2,3,3,gilt);
      band(3,3,.83,top-4,glow);
      band(0,top-4,3.2,top-1,glow);
      band(3.2,top-1,3.2,top+1,white);
      band(3.2,top+1,0,top+4,glow);
      band(6,top-.36,6,top+.12,gilt);
    }
    const petals=lights;
    for(let j=0;j<petals;j++)for(let k=0;k<2;k++){
      const a=(j+k*.5)*tau/petals;
      const l=p(a-2.5/petals,k?12:7,k?6:top*.38);
      const r=p(a+2.5/petals,k?12:7,k?6:top*.38);
      const vein=p(a,k?13:8,k?6:top*.38);
      const tip=p(a,k?16:6,k?top*.49:top*.88),root=p(a,4,2);
      face(root,l,vein,k?[.415,.69,.74]:[.81,.87,.89]);
      face(root,vein,r,k?[.2,.46,.53]:[.48,.64,.71]);
      face(l,vein,tip,k?glow:white,j);
      face(vein,r,tip,k?glow:[.86,.8,.66],j);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('tint',new T.Float32BufferAttribute(paint,3));
  g.setAttribute('segment',new T.Float32BufferAttribute(segments,1));
  parent.add(new T.Mesh(g,new T.ShaderMaterial({side:T.DoubleSide,uniforms:{lit},
    vertexShader:`
      uniform float lit;attribute float segment;attribute vec3 tint;varying vec3 color;
      void main(){
        color=tint.x==0.?(segment<lit?vec3(.32,1.,1.):vec3(.09,.19,.25)):tint;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,fragmentShader:'varying vec3 color;void main(){gl_FragColor=vec4(color,1.);}'
  })));
  return lanes=>{lit.value=lanes[0].hp};
}

export function miniature(renderer,land){
  const scene=new T.Scene(),stand=new T.Group();
  const texture=new T.Texture(land.ground);
  texture.colorSpace=T.SRGBColorSpace;texture.needsUpdate=true;
  texture.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  const floor=new T.Mesh(new T.CircleGeometry(1,256),new T.MeshBasicMaterial({map:texture}));
  floor.rotation.x=-Math.PI/2;
  scene.add(stand,floor);
  bezel(stand);
  const city=architecture(scene,land.model,land.map,land.crowns);
  const water=waterView(renderer,scene,city,land.model,texture);
  const light=lanterns(scene,land);
  return {scene,dispose:water.dispose,async prepare(signal,camera){
    renderer.initTexture(texture);
    await preparePrograms(renderer,scene,camera,signal);
  },camera(rig,game){
    stand.visible=rig.blend<.44;
    const approach=T.MathUtils.smoothstep(rig.blend,.46,.74);
    const {board,close,eye}=land.model;
    const count=approach?eye:rig.camera.fov<11.8?close:board;
    city.geometry.setDrawRange(0,count);
    city.material.uniforms.approach.value=approach;
    light(game.lanes);water.update(rig);
    return rig.camera;
  }};
}
