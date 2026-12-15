import * as T from '../vendor/three.module.js';
import {createSky} from '../skyport/atmosphere.js';
import {sites,random,tau,clamp} from './reach.js';
import {riders} from './pieces.js';
import {stations} from './beacons.js';

// Keep a compiling scene alive until its link requests have settled.
// Changing maps abandons the old view immediately, but deleting
// its pending programs too early causes driver errors on the next map.
export async function preparePrograms(renderer,scene,camera,signal){
  const gl=renderer.getContext();
  if(signal.aborted||gl.isContextLost())return;
  const previous=new Set(renderer.info.programs);
  renderer.compile(scene,camera);
  const ext=gl.getExtension('KHR_parallel_shader_compile');
  if(!ext)return;
  const deadline=performance.now()+1600;
  const batch=renderer.info.programs.filter(p=>!previous.has(p));
  if(!batch.length)return;
  gl.flush();
  // The completion flag is only a hint. Even if it never arrives, a draw
  // can finish linking normally. A newer map must not extend this wait.
  while(batch.length&&!gl.isContextLost()&&performance.now()<deadline){
    const {program}=batch[batch.length-1];
    if(!program||gl.getProgramParameter(program,ext.COMPLETION_STATUS_KHR))batch.pop();
    else await new Promise(resolve=>setTimeout(resolve,10));
  }
}

function mesh(parent,geometry,material){
  const o=new T.Mesh(geometry,material);
  parent.add(o);return o;
}
const solid=color=>new T.MeshLambertMaterial({color});
const basic=color=>new T.MeshBasicMaterial({color});
const tube=(r1,r2,h,n=32)=>new T.CylinderGeometry(r1,r2,h,n);

// Triangulate a height field in world space. Snap the outside row to the
// circular cut instead of masking a flat square with a CSS ellipse.
function surface(parent,{map,height,floor},renderer,low){
  const segments=low?192:288,stride=segments+1;
  const pos=[],uv=[],indices=[];
  for(let j=0;j<=segments;j++){
    for(let i=0;i<=segments;i++){
      let x=2*i/segments-1,z=2*j/segments-1;
      const len=Math.max(1,Math.hypot(x,z));
      x/=len;z/=len;
      pos.push(x,height(x,z),z);
      uv.push(.5+x/2,.5-z/2);
      if(i===segments||j===segments||len>1+3/segments)continue;
      const k=j*stride+i;
      indices.push(k,k+stride,k+1,k+1,k+stride,k+stride+1);
    }
  }
  const shape=new T.BufferGeometry();
  shape.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  shape.setAttribute('uv',new T.Float32BufferAttribute(uv,2));shape.setIndex(indices);
  const color=new T.Texture(map);
  color.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  color.colorSpace=T.SRGBColorSpace;color.needsUpdate=true;
  // Blend a tiled detail layer only where a ground-level view can resolve it.
  const detail=new T.Texture(floor);detail.needsUpdate=true;
  detail.wrapS=detail.wrapT=T.RepeatWrapping;
  detail.anisotropy=color.anisotropy;
  const material=new T.MeshBasicMaterial({map:color});
  // The floor grain is a shader uniform, not a material map.
  material.addEventListener('dispose',()=>detail.dispose());
  material.onBeforeCompile=shader=>{
    shader.uniforms.grain={value:detail};
    shader.fragmentShader='uniform sampler2D grain;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      float amplitude=1.0-smoothstep(0.15,1.3,gl_FragCoord.z/gl_FragCoord.w);
      float n=texture2D(grain,vMapUv*196.).r+0.85*texture2D(grain,vMapUv*48.).r+0.67*texture2D(grain,vMapUv*11.).r-1.27;
      diffuseColor.rgb *= mix(1.,clamp(.77+1.85*n,.18,1.58),amplitude);
    `);
  };
  mesh(parent,shape,material);
  return [color,detail];
}

function plinth(parent,{height}){
  const wall=[],tint=[],index=[],steps=640;
  for(let j=0;j<=steps;j++){
    const a=tau*j/steps,x=Math.sin(a),z=Math.cos(a),h=height(x,z);
    const k=2*j;
    wall.push(x,-.038,z,x,h+.0003,z);
    const shade=.095-.048*x-.017*z;
    tint.push(.009,.013,.016,shade,shade*1.13,shade*1.05);
    if(j)index.push(k-2,k,k+1,k-2,k+1,k-1);
  }
  const shape=new T.BufferGeometry();
  shape.setAttribute('position',new T.Float32BufferAttribute(wall,3));
  shape.setAttribute('color',new T.Float32BufferAttribute(tint,3));shape.setIndex(index);
  mesh(parent,shape,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}));
  for(const [r1,r2,y,h,c] of [
    [1.048,1.055,-.035,.028,0x455052],[1.054,1.053,-.054,.011,0x8b9797],
    [1.052,1.022,-.073,.026,0x252d31],[1.019,1.001,-.093,.016,0x12171b]
  ])mesh(parent,tube(r1,r2,h,256),solid(c)).position.y=y;
  for(const [r,y,c] of [[1.044,-.0205,0x889293],[1.006,-.0205,0x757e80],[1.050,-.035,0x25282b]]){
    const edge=mesh(parent,new T.TorusGeometry(r,.0016,5,256),basic(c));
    edge.rotation.x=Math.PI/2;edge.position.y=y;
  }
  const ticks=[];
  for(let i=0;i<360;i++){
    const x=Math.sin(i*tau/360),z=Math.cos(i*tau/360),r=i%30===0?1.012:i%5===0?1.021:1.031;
    ticks.push(r*x,-.019,r*z,1.04*x,-.019,1.04*z);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(ticks,3));
  parent.add(new T.LineSegments(geo,new T.LineBasicMaterial({color:0xd7ddd6,transparent:true,opacity:.69})));
  const shadow=document.createElement('canvas');shadow.width=shadow.height=256;
  const ctx=shadow.getContext('2d'),g=ctx.createRadialGradient(128,128,10,128,128,128);
  g.addColorStop(0,'#020509');g.addColorStop(.68,'#020509f5');g.addColorStop(.82,'#02050970');g.addColorStop(1,'#02050900');
  ctx.fillStyle=g;ctx.fillRect(0,0,256,256);
  const base=mesh(parent,new T.PlaneGeometry(2.83,2.83),new T.MeshBasicMaterial({
    map:new T.CanvasTexture(shadow),transparent:true,depthWrite:false}));
  base.position.set(.03,-.103,.045);base.rotation.x=-Math.PI/2;
}

function villages(parent,{height}){
  const rand=random(750),dummy=new T.Object3D(),color=new T.Color();
  const housing=new T.InstancedMesh(new T.BoxGeometry(),solid(0xffffff),1152);
  let count=0;
  for(const [a,b,r] of [[-.52,.22,.31],[-.06,.396,-.19],[.47,.194,.51],[-.602,-.209,-.16]]){
    for(let i=-6;i<6;i++){
      for(let j=-6;j<6;j++){
        const p=(i+.5)*.0105,q=(j+.5)*.0105;
        const x=a+p+r*q,z=b+q-r*p,y=height(x,z);
        if(y<.003||sites.some(([a,b])=>Math.hypot(x-a,z-b-.116)<.083)||rand()<.34||Math.abs(height(x-.005,z)-height(x+.005,z))>.004)continue;
        const h=.0035+rand()*.005;
        dummy.position.set(x,y+h*.25,z);dummy.rotation.y=Math.atan(r);
        dummy.scale.set(.004+.003*rand(),h*1.5,.003+.002*rand());
        dummy.updateMatrix();housing.setMatrixAt(count,dummy.matrix);
        housing.setColorAt(count++,color.setHex(rand()>.46?0xb2a497:0xe7dfca));
        dummy.position.y=y+h;dummy.scale.y=.00074;
        dummy.scale.x*=1.14;dummy.scale.z*=1.2;dummy.updateMatrix();
        housing.setMatrixAt(count,dummy.matrix);
        housing.setColorAt(count++,color.setHex([0x747777,0x845044,0x68645e,0x999791][Math.floor(rand()*4)]));
      }
    }
  }
  housing.count=count;parent.add(housing);
}

function woods(parent,{height,cover,canopy},low){
  // Thousands of trees, one instanced draw. Only the foliage turns toward
  // the camera. Trunks stay rooted at a fixed height when changing views.
  const tex=new T.Texture(canopy);tex.needsUpdate=true;
  tex.colorSpace=T.SRGBColorSpace;
  const rand=random(9407),right=new T.Vector3(),top=new T.Vector3();
  const material=new T.MeshBasicMaterial({map:tex,alphaTest:.43,side:T.DoubleSide});
  material.onBeforeCompile=s=>{
    s.uniforms.face={value:right};s.uniforms.lift={value:top};
    s.vertexShader='uniform vec3 face,lift; attribute vec4 tree; attribute vec3 tint; varying vec3 vTint;\n'+s.vertexShader
      .replace('#include <begin_vertex>',`
        // Keep the player clear of opaque foliage when stepping into a grove.
        float clearance=smoothstep(.013,.030,length(tree.xz-cameraPosition.xz));
        float size=tree.w*clearance;
        float kind=floor(tint.x);
        vTint=vec3(tint.y,tint.z,tint.y)*smoothstep(-.88,.06,position.y);
        vMapUv.x=(kind+uv.x)/3.0;
        vec3 transformed=tree.xyz+size*((position.y+.5)*lift+position.x*face);
      `);
    s.fragmentShader='varying vec3 vTint;\n'+s.fragmentShader.replace('#include <color_fragment>','diffuseColor.rgb*=vTint;');
  };
  const data=[],colors=[];
  for(let i=0;i<(low?41000:76000);i++){
    const x=2*rand()-1,z=2*rand()-1;
    if(x*x+z*z>.984)continue;
    const y=height(x,z),f=cover(x,z);
    if(y<.002||rand()>f*.82+.026)continue;
    if(sites.some(([a,b])=>Math.hypot(x-a,z-b)<.027))continue;
    const kind=f<.19?2:rand()<.36||y>.108?0:1;
    const scale=(kind===2?.003+rand()*.004:.009+rand()*.012)*(.79+.28*f);
    const light=.63+rand()*.55;
    data.push(x,y-scale*.11,z,scale);colors.push(kind,light,light*(.87+rand()*.3));
  }
  const geo=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry());
  geo.setAttribute('tree',new T.InstancedBufferAttribute(new Float32Array(data),4));
  geo.setAttribute('tint',new T.InstancedBufferAttribute(new Float32Array(colors),3));
  geo.instanceCount=data.length/4;
  const trees=mesh(parent,geo,material);trees.frustumCulled=false;
  return camera=>{
    right.setFromMatrixColumn(camera.matrixWorld,0);
    top.setFromMatrixColumn(camera.matrixWorld,1).lerp(new T.Vector3(0,1,0),.57);
  };
}

// Wind-swept tufts are streamed in a small square around the walker. The
// integer cell seed keeps the distribution fixed when the square advances.
function meadow(parent,{height,cover,tufts},low){
  const blades=new T.Texture(tufts);blades.needsUpdate=true;
  blades.colorSpace=T.SRGBColorSpace;
  const geometry=new T.BufferGeometry(),mat=new T.MeshBasicMaterial({map:blades,alphaTest:.31,vertexColors:true,side:T.DoubleSide});
  const grass=mesh(parent,geometry,mat);grass.frustumCulled=false;
  const step=low?.00113:.00092,reach=low?34:48;
  const pos=new T.BufferAttribute(new Float32Array((reach*2+1)**2*18),3);
  const shade=new T.BufferAttribute(new Float32Array(pos.array.length),3);
  const uv=new T.BufferAttribute(new Float32Array(pos.count*2),2);
  geometry.setAttribute('position',pos);geometry.setAttribute('color',shade);geometry.setAttribute('uv',uv);
  let lastX=Infinity,lastZ=Infinity;
  return (camera,on)=>{
    grass.visible=on;
    if(!on)return;
    const x0=Math.round(camera.position.x/step),z0=Math.round(camera.position.z/step);
    if(Math.abs(x0-lastX)<11&&Math.abs(z0-lastZ)<11)return;
    lastX=x0;lastZ=z0;
    let k=0;
    for(let i=x0-reach;i<=x0+reach;i++)for(let j=z0-reach;j<=z0+reach;j++){
      const rand=random(Math.imul(i,912931)^Math.imul(j,37939));
      const x=(i+rand())*step,z=(j+rand())*step,y=height(x,z);
      if(y<.002||rand()<.11)continue;
      const size=.00041+rand()**3*.00136;
      const l=(.56+rand()*.57)*(1-cover(x,z)*.51);
      const s=rand()*2.-1.,dx=Math.cos(s)*size*.8,dz=Math.sin(s)*size*.8;
      const u=Math.floor(rand()*4)*.25;
      for(const idx of [0,1,2,2,1,3]){
        const a=idx%2,b=idx>>1,sign=a*2-1;
        pos.setXYZ(k,x+dx*sign,y-.00016+size*b,z+dz*sign);
        uv.setXY(k,u+a*.25,b);shade.setXYZ(k,l,l,l);k++;
      }
    }
    geometry.setDrawRange(0,k);uv.needsUpdate=pos.needsUpdate=shade.needsUpdate=true;
  };
}

function skyDome(scene){
  const sky=createSky();
  sky.material.uniforms.night.value=.06;
  sky.scale.setScalar(6/10400);scene.add(sky);
  const r=random(3453);
  const horizon=new T.Group();scene.add(horizon);
  for(let ring=0;ring<2;ring++){
    const m=new T.CylinderGeometry(1.16+ring*.45,1.16+ring*.45,1,300,1,true);
    const p=m.attributes.position;
    for(let j=0;j<=300;j++){
      const a=tau*j/300;
      p.setY(j,.063+Math.sin(a*5+ring)*.053+Math.sin(a*17+ring)*.017+r()*.018+ring*.087);
    }
    mesh(horizon,m,new T.MeshBasicMaterial({color:ring?0x788c90:0x526f67,side:T.BackSide}));
  }
  mesh(horizon,new T.CircleGeometry(3,72),basic(0x4d7683)).rotation.x=-Math.PI/2;
  horizon.children.at(-1).position.y=-.003;
  return (camera,blend)=>{
    sky.position.copy(camera.position);
    horizon.visible=sky.visible=blend>.73;
  };
}

function island(renderer,land,low){
  const scene=new T.Scene(),stand=new T.Group();
  scene.add(stand,new T.HemisphereLight(0xfffdf5,0x97abb8,1.8));
  const sun=new T.DirectionalLight(0xffefd2,2.08);sun.position.set(-.74,.66,-.26);scene.add(sun);
  const textures=surface(scene,land,renderer,low);
  plinth(stand,land);
  villages(scene,land);
  const forest=woods(scene,land,low),grass=meadow(scene,land,low),sky=skyDome(scene);
  let lamps;
  const haze=new T.FogExp2(0xadbfc9,0);
  scene.fog=haze;
  return {scene,async prepare(signal,camera,pause){
    // Stage the largest texture uploads while the terrain controls are
    // active. Upload each texture once, outside the first visible draw.
    await pause(signal);
    lamps=stations(scene,land);
    await pause(signal);
    for(const texture of textures){
      renderer.initTexture(texture);
      await pause(signal);
    }
    await preparePrograms(renderer,scene,camera,signal);
  },camera(rig,game){
    // Asset generation also supports a single synchronous render.
    lamps??=stations(scene,land);
    const {camera,blend}=rig;
    stand.visible=blend<.75;
    haze.density=1.89*clamp((blend-.78)/.22,0,1)**3;
    forest(camera);grass(camera,blend>.983);sky(camera,blend);
    lamps.forEach((m,i)=>m.color.setHex(game.lanes[i].hp?0x90ffff:0xff7452));
    return camera;
  }};
}

// Both maps draw into the same WebGL context. The room can change maps
// repeatedly on an iPhone without accumulating active WebGL canvases.
export function device(canvas,context){
  return new T.WebGLRenderer({canvas,context,alpha:true,antialias:true});
}
export function landscape(renderer,land,display){
  const canvas=renderer.domElement,front=display.getContext('2d');
  const low=matchMedia('(pointer:coarse)').matches||innerWidth<760;
  const view=land.createScene?land.createScene(renderer,land,low,plinth):island(renderer,land,low);
  const {scene}=view;
  const animate=riders(view.board||scene,land);
  let motionScale=1;
  return {
    prepare:view.prepare,warmWater:view.warmWater,
    dispose(){
      view.dispose?.();
      const materials=new Set(),textures=view.textures||new Set(),geometry=new Set();
      scene.traverse(o=>{
        if(o.geometry)geometry.add(o.geometry);
        if(o.isInstancedMesh)o.dispose();
        if(o.material)for(const m of [o.material].flat())materials.add(m);
      });
      for(const m of materials){
        for(const v of Object.values(m))if(v?.isTexture)textures.add(v);
        for(const v of Object.values(m.uniforms||{}))if(v.value?.isTexture)textures.add(v.value);
        m.dispose();
      }
      for(const g of geometry)g.dispose();
      for(const t of textures)t.dispose();
      renderer.renderLists.dispose();
    },
    resize(w,h){
      // Give thin mullions and the circular rim subpixel coverage on
      // ordinary 1x displays. Moving views keep their original pixel cost.
      const density=land.marina?Math.max(1.35,devicePixelRatio):devicePixelRatio;
      const dpr=Math.min(density,low?(land.marina?2:1.75):1.6,Math.sqrt(2160000/(w*h)));
      if(canvas.width!==Math.floor(w*dpr)||canvas.height!==Math.floor(h*dpr)||renderer.getPixelRatio()!==dpr){
        renderer.setDrawingBufferSize(w,h,dpr);
      }
      // Keep the presentation canvas at the render size. A second upscale
      // to a 3x phone screen here adds a full-frame copy during steering.
      if(display.width!==canvas.width)display.width=canvas.width;
      if(display.height!==canvas.height)display.height=canvas.height;
      // The original CSS pixel limit still shaded the entire multisampled
      // buffer on a large monitor. Cap moving terrain by area as well. No
      // buffer resize or change to the HUD, inset or the final still frame.
      const densityLimit=low?1.15/dpr:land.marina?Math.max(1,devicePixelRatio)/dpr:1;
      const budget=land.marina?(low?560000:1120000):Infinity;
      motionScale=Math.min(1,densityLimit,Math.sqrt(budget/(canvas.width*canvas.height)));
    },
    render(rig,game,inset=null,moving=false){
      // Render the C3 window into the corner of the same drawing buffer.
      // The full-size presentation is already copied. A second GL context,
      // terrain, texture set and scene graph are never needed.
      const ratio=renderer.getPixelRatio();
      const scale=moving&&!inset?motionScale:1;
      const width=inset?.width??Math.round(canvas.width*scale);
      const height=inset?.height??Math.round(canvas.height*scale);
      renderer.setViewport(0,0,width/ratio,height/ratio);
      const cropped=!!inset||scale<1;
      renderer.setScissorTest(cropped);
      if(cropped)renderer.setScissor(0,0,width/ratio,height/ratio);
      animate(rig,game);
      const camera=view.camera(rig,game,height,!!inset);
      renderer.render(scene,camera);
      if(inset){
        const window2d=inset.getContext('2d');
        window2d.globalCompositeOperation='copy';
        window2d.drawImage(canvas,0,canvas.height-inset.height,inset.width,inset.height,0,0,inset.width,inset.height);
      }else{
        front.globalCompositeOperation='copy';
        if(cropped)front.drawImage(canvas,0,canvas.height-height,width,height,0,0,display.width,display.height);
        else front.drawImage(canvas,0,0);
      }
      return scale<1;
    }
  };
}
