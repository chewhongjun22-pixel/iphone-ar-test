import * as THREE from 'three';
import { offshore } from './straits.js';
import { roofHeight } from './skyline.js';

// One map for the water shader, quays, and the land mask. Red measures
// shoreline proximity, green stores soft shadows and alpha identifies wet spots.
// The origin matches uBounds in city.js (west, north in east/south metres).
export function makeHarbourMap(data) {
  const size=1024, pixels=new Uint8Array(size*size*4);
  const [west,south,east,north]=data.meta.bounds;
  const dx=(east-west)/size, dz=(north-south)/size;
  const u=x=>(x-west)/dx-.5, v=y=>(north-y)/dz-.5;
  const clamp=i=>Math.max(0,Math.min(size-1,i));
  const cross=[];
  function fill(p) {
    let lo=size-1,hi=0;
    for(let i=1;i<p.length;i+=2) {
      const t=v(p[i]); lo=Math.min(lo,t); hi=Math.max(hi,t);
    }
    for(let row=clamp(Math.ceil(lo));row<=clamp(Math.floor(hi));row++) {
      cross.length=0;
      for(let i=0,j=p.length-2;i<p.length;j=i,i+=2) {
        const a=v(p[j+1]),b=v(p[i+1]);
        if((a>row)!==(b>row))cross.push(u(p[j]+(p[i]-p[j])*(row-a)/(b-a)));
      }
      cross.sort((a,b)=>a-b);
      for(let i=0;i+1<cross.length;i+=2) {
        const end=clamp(Math.floor(cross[i+1]));
        for(let col=clamp(Math.ceil(cross[i]));col<=end;col++){
          pixels[4*(row*size+col)+3]=255;
        }
      }
    }
  }
  for(const p of [...data.sea,...data.water]){
    fill(p);
    for(let i=0;i<p.length;i+=2) {
      const j=(i+2)%p.length, ax=p[i],ay=p[i+1],bx=p[j],by=p[j+1];
      // Ignore the outer edges left by clipping the map to the survey area.
      if((ax===bx&&(ax===west||ax===east)) || (ay===by&&(ay===north||ay===south)))continue;
      const x=bx-ax,y=by-ay,len=x*x+y*y||1;
      const left=clamp(Math.floor(u(Math.min(ax,bx)-40))),right=clamp(Math.ceil(u(Math.max(ax,bx)+40)));
      const top=clamp(Math.floor(v(Math.max(ay,by)+40))),bottom=clamp(Math.ceil(v(Math.min(ay,by)-40)));
      for(let row=top;row<=bottom;row++)for(let col=left;col<=right;col++){
        const a=west+(col+.5)*dx-ax,b=north-(row+.5)*dz-ay;
        const q=Math.max(0,Math.min(1,(a*x+b*y)/len));
        const dist=Math.sqrt((a-q*x)**2+(b-q*y)**2);
        const at=4*(row*size+col);
        pixels[at]=Math.max(pixels[at],Math.round(255*(1-dist/40)));
      }
    }
  }
  const map=new THREE.DataTexture(pixels,size,size);
  map.magFilter=map.minFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return map;
}

// A compact panoramic reflection for the camera tabletop and small devices.
// Project real tower footprints from below water onto a strip of azimuth and
// elevation. Turning or zooming reuses the strip. RG holds coverage and
// premultiplied brightness in 192 KiB. A dark tower covers as much sky as a
// pale one, even when a filtered sample straddles the edge of its roof.
export function reflectionStrip({buildings}) {
  const tones={sail:173,quay:115,centre:138,oue:62,tung:57,ocean:160,
    maybank:146,bank:158,union:84,republic:97,raffles:199,land:174,uob:185};
  const width=1024, height=96, angle=width/(2*Math.PI), rise=height*2/Math.PI;
  const eye=new THREE.Vector3(), camera=new THREE.Vector3();
  const uniforms={uStrip:{value:null}, uStripEye:{value:eye}, uNight:{value:0}};
  const blocks=[], visible=[];
  let previous=-Infinity,previousNight=-1;
  function draw(renderer,scene,view) {
    camera.setFromMatrixPosition(view.matrixWorld);
    const shift=camera.distanceToSquared(eye), now=performance.now(), night=uniforms.uNight.value;
    if(!uniforms.uStrip.value) {
      const map=new THREE.DataTexture(new Uint8Array(width*height*2),width,height,THREE.RGFormat);
      map.magFilter=THREE.LinearFilter;
      map.minFilter=THREE.LinearMipmapLinearFilter;
      map.generateMipmaps=true;
      map.wrapS=THREE.RepeatWrapping;
      uniforms.uStrip.value=map;
      for(const building of buildings) {
        const {p,h,m=0,n,site}=building;
        if(h<18 && (h<8||p[0]<-830||p[0]>-550||Math.abs(p[1])>330))continue;
        let x=0,z=0;
        for(let i=0;i<p.length;i+=2){x+=p[i];z-=p[i+1];}
        const caps=site?new Float32Array(p.length/2):null;
        if(caps)for(let k=0;k<p.length;k+=2)caps[k/2]=roofHeight(building,p[k],-p[k+1]);
        const hotel=n?.startsWith('Marina Bay Sands Tower');
        blocks.push({x:2*x/p.length,z:2*z/p.length,p,h,m,d:0,caps,
          seed:blocks.length+1,hotel,tone:hotel?211:tones[site]??(h<20?188:89+blocks.length%87)});
      }
    } else if(night===previousNight&&(shift<1 || (shift<900 && now-previous<132)))return;
    previous=now;previousNight=night;
    eye.copy(camera);
    const map=uniforms.uStrip.value, pixels=map.image.data;
    pixels.fill(0);
    visible.length=0;
    for(const block of blocks) {
      block.d=Math.hypot(block.x-eye.x,block.z-eye.z);
      if(block.d>3 && block.d<2400)visible.push(block);
    }
    visible.sort((a,b)=>b.d-a.d);
    const altitude=Math.max(.01,eye.y-.35);
    for(const {x,z,p,h,m,d,seed,hotel,caps,tone} of visible) {
      const ax=(x-eye.x)/d,az=(z-eye.z)/d;
      // Tangent coordinates keep footprints spanning the wrap seam intact.
      let left=0,right=0,near=d,lh=h,rh=h;
      for(let i=0;i<p.length;i+=2) {
        const dx=p[i]-x,dz=-p[i+1]-z;
        const side=az*dx-ax*dz;
        if(side<left){left=side;lh=caps?.[i/2]??h;}
        if(side>right){right=side;rh=caps?.[i/2]??h;}
        near=Math.min(near,d+ax*dx+az*dz);
      }
      if(near<=0)continue;
      const middle=Math.atan2(ax,az);
      const a=Math.round((middle+Math.atan2(left,d))*angle);
      const b=Math.round((middle+Math.atan2(right,d))*angle);
      const lo=Math.round(Math.atan2(altitude+m,d)*rise);
      const riseLeft=Math.atan2(altitude+lh,near)*rise;
      const riseRight=Math.atan2(altitude+rh,near)*rise;
      const glow=hotel?225:h>170?128:91;
      for(let col=a;col<b;col++){
        const u=(col+.5-a)/(b-a);
        const hi=Math.min(height,Math.round(riseLeft+(riseRight-riseLeft)*u));
        const shade=tone*(u<.23?.84:u>.86?1.07:1);
        for(let row=lo;row<hi;row++){
          const crown=row===hi-1 && h>60;
          const offset=2*(row*width+(col&(width-1)));
          const cell=Math.imul(Math.imul(row-lo+seed,393241)^(col-a),1597334677)>>>24;
          const lit=crown?180:cell>132?glow:cell>>2;
          const pane=shade*(.93+.00079*cell)+(crown?21:0);
          pixels[offset]=255;
          pixels[offset+1]=night?lit:Math.min(255,pane*pane/255+.117*lit);
        }
      }
    }
    map.needsUpdate=true;
  }
  return {draw,uniforms};
}

/**
 * Build a seamless displacement field. Each mode of the spectrum completes
 * an integer number of cycles on the tile. The first two channels carry
 * analytic slopes, the last two height and wind variation.
 * Mip filtering integrates sub-pixel crests to avoid flashes at a distance.
 */
export function makeWindField() {
  const n=128, field=new Float32Array(n*n*4);
  const phase=new Float32Array(n),q=new Float32Array(n);
  let state=7321;
  const random=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
  for(let k=0;k<48;k++) {
    const gust=k<8, ky=gust?1+Math.floor(random()*3):8+Math.floor(random()*28);
    const kx=Math.round(ky*(random()-.5)*(gust?2:.82));
    const origin=random()*Math.PI*2;
    const dx=kx/Math.hypot(kx,ky),dy=ky/Math.hypot(kx,ky);
    for(let x=0;x<n;x++) {
      const angle=origin+x*kx*2*Math.PI/n;
      phase[x]=Math.sin(angle); q[x]=Math.cos(angle);
    }
    for(let y=0;y<n;y++){
      const theta=y*ky*2*Math.PI/n, c=Math.cos(theta),s=Math.sin(theta);
      for(let x=0;x<n;x++){
        const i=(y*n+x)*4, h=phase[x]*c+q[x]*s;
        if(gust)field[i+3]+=h;
        else {
          const slope=q[x]*c-phase[x]*s;
          field[i]+=dx*slope; field[i+1]+=dy*slope; field[i+2]+=h;
        }
      }
    }
  }
  const data=new Uint8ClampedArray(field.length), gains=[99,25,23,49];
  for(let i=0;i<data.length;i++)data[i]=127.5+field[i]*gains[i%4];
  const map=new THREE.DataTexture(new Uint8Array(data.buffer),n,n);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.magFilter=THREE.LinearFilter;map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.anisotropy=2;
  map.needsUpdate=true;
  return map;
}

// The water, quay and city use the same world coordinates in metres.
// Surface, sky and reflection colors are composed in linear light.
// Above this height both water surfaces use only the sky. Keep the CPU
// capture and the shader fade in lockstep, even for the first frame.
export const skyOnlyHeight=1050;
export const waterFragment=offshore+/* glsl */ `
  uniform sampler2D uMirror;
  uniform mat4 uReflect;
  uniform float uGlass;
  uniform sampler2D uRipples;
  uniform sampler2D uShore;
  uniform float uNight;
  uniform vec4 uWash;
  uniform sampler2D uStrip;
  uniform vec3 uStripEye;
  uniform vec2 uSweep;
  uniform float uWaterTime;

  vec3 skyline(vec2 wobble, vec3 sky, float night, float footprint, float sweep) {
    vec3 ray=vPos-uStripEye;
    vec2 uv=vec2(atan(ray.x,ray.z+.00001)*.15915494,atan(-ray.y,length(ray.xz))*.63661977);
    uv+=wobble*vec2(.0022,.019)*(1.-.38*smoothstep(.04,.88,footprint));
    // Resolve reflected panes in groups. A tiny wave can otherwise swap
    // one bright office for a dark window every frame on the same pixel.
    // A fast turn can move the reflection farther than the width of a
    // glass panel in one frame. Keep this extra filter off while hovering.
    float lod=.75+1.37*smoothstep(.04,1.12,footprint)+1.2*smoothstep(.54,1.25,sweep);
    vec2 facade=textureLod(uStrip,uv,lod).rg;
    vec3 stone=vec3(.343,.421,.428)*facade.g;
    vec3 lights=facade.r*vec3(.009,.021,.047)+facade.g*vec3(.65,.331,.126);
    return sky*(1.-facade.r)+mix(stone,lights,night);
  }

  void main() {
    vec2 p=vPos.xz;
    vec3 eye=normalize(cameraPosition-vPos);
    float night=uNight;
    vec4 harbour=texture2D(uShore,(p-uBounds.xy)/(uBounds.zw-uBounds.xy));
    float shore=harbour.r;
    vec2 light=surfaceLight(p);
    // Keep the shelter, depth and swell anchored in survey metres. Only
    // the small wave slopes oscillate, with no accumulating UV offset.
    mat2 wind=mat2(.527,.850,-.850,.527);
    mat2 current=mat2(.929,.37,-.37,.929);
    vec2 uv=wind*p, flow=current*p;
    float t=uWaterTime;
    float breeze=texture2D(uRipples,p/690.).a*2.-1.;
    uv+=8.*sin(flow.yx*vec2(.019,.033)+2.*breeze)+vec2(13.,5.)*breeze;
    flow+=5.*sin(p*vec2(.037,.027)+1.71*breeze)+vec2(-5.,7.)*breeze;
    // A fast pass can cross several wave crests per frame. Filter the
    // slopes before they deflect a bright reflection, using both projected
    // pixel size and travel between frames. At rest the mip bias is zero.
    float pixel=max(length(dFdx(p)),length(dFdy(p)));
    // A tabletop orbit moves the camera by hundreds of metres without
    // crossing the water. Avoid changing mip levels on every drag/release.
    float aerial=smoothstep(420.,${skyOnlyHeight}.,cameraPosition.y);
    float sweep=(1.-aerial)*min(4.,uSweep.x+uSweep.y*length(cameraPosition-vPos));
    float footprint=length(vec2(pixel,1.15*sweep));
    float bias=clamp(log2(footprint/max(pixel,.001)),0.,4.);
    vec4 a=texture2D(uRipples,uv/336.,bias)*2.-1.;
    vec4 b=texture2D(uRipples,flow/119.,bias)*2.-1.;
    vec4 c=texture2D(uRipples,(uv+vec2(.09,-.24)*sin(1.21*t+3.*a.b))/39.+a.rg*.007,bias)*2.-1.;
    vec4 d=texture2D(uRipples,(flow+vec2(-.06,.12)*sin(1.86*t+4.*b.b))/12.+b.rg*.008,bias)*2.-1.;
    d*=1.-smoothstep(.09,.65,footprint);
    c*=1.-smoothstep(.38,2.2,footprint);
    float gust=clamp(.85+.16*a.w+.09*b.w+.24*breeze-.11*shore,.42,1.35);
    vec2 slope=(vec2(.24,.45)*a.xy+vec2(.24,.53)*c.xy)*wind;
    slope+=(vec2(.22,.38)*b.xy+vec2(.18,.40)*d.xy)*current;
    slope*=gust;
    float spray=0.;
    if(uWash.w>.001){
      vec2 local=p-uWash.xy;
      float dist=length(local);
      float radius=dist/uWash.z;
      float ridge=sin(2.7*dist-uTime*7.6+.67*b.x+.83*c.y);
      float weight=uWash.w*smoothstep(.12,.55,radius)*(1.-smoothstep(.62,1.62,radius));
      slope+=local/max(dist,.1)*ridge*weight*1.76;
      spray=weight*smoothstep(.26,.92,ridge+.36*a.x+.44*b.z);
    }
    slope*=1.-.62*aerial;
    vec3 n=normalize(vec3(slope.x*.137,1.,slope.y*.137));
    vec3 r=reflect(-eye,n);
    float fresnel=pow(1.-clamp(dot(eye,n),0.,1.),3.7);
    float crest=(a.b*.30+b.b*.39+c.b*.50+d.b*.31)*gust;

    vec3 sun=normalize(vec3(-1.,mix(.65,.078,night),-.62));
    float toward=clamp(dot(r,sun),0.,1.);
    // An angular average of the sky used where reflections are out of view
    // and behind the panoramic skyline. The rose band fades into indigo.
    float height=max(0.,r.y);
    vec3 daySky=mix(vec3(.072,.255,.63),vec3(.57,.76,.95),exp(-height*3.9));
    vec3 duskSky=mix(vec3(.019,.042,.112),vec3(.58,.249,.292),exp(-height*5.8));
    vec3 sky=mix(daySky,duskSky,night);
    sky+=mix(vec3(.22,.21,.16),vec3(.61,.214,.104),night)*pow(toward,8.);
    vec2 wobble=vec2(dot(slope,vec2(viewMatrix[0].x,viewMatrix[2].x)),
                    dot(slope,vec2(viewMatrix[0].z,viewMatrix[2].z)));
    vec3 reflected;
    // The local skyline strip has a finite radius. Fade it out before
    // distant buildings can pop in and out as the board turns.
    if(aerial>=1.) {
      reflected=sky;
    } else if(uGlass>.5) {
      vec4 q=uReflect*vec4(vPos,1.);
      vec2 base=.5+.5*q.xy/max(q.w,.001);
      vec2 st=base+wobble*vec2(.009,.033)*(.72+.42*eye.y);
      float inside=min(min(st.x,1.-st.x),min(st.y,1.-st.y));
      vec3 city=texture2D(uMirror,clamp(st,0.,1.)).rgb;
      // Flanking samples stretch individual lights into broken strips.
      vec2 blur=vec2(.00055,.0075)*(1.+abs(crest));
      city=.60*city+.20*(texture2D(uMirror,clamp(st+blur,0.,1.)).rgb+
                         texture2D(uMirror,clamp(st-blur,0.,1.)).rgb);
      reflected=mix(sky,city,smoothstep(0.,.045,inside)*step(.001,q.w));
    } else {
      reflected=skyline(wobble,sky,night,footprint,sweep);
    }
    reflected=mix(reflected,sky,aerial);
    // Jade water along the sheltered quays. Shift to deeper blue in the
    // basin and let wavelets break up the skyline towards the horizon.
    vec3 deep=mix(vec3(.029,.079,.078),vec3(.001,.025,.053),night);
    vec3 shoal=mix(vec3(.084,.172,.136),vec3(.003,.099,.127),night);
    float currentBand=texture2D(uRipples,p/1180.).a;
    vec3 body=mix(deep,shoal,clamp(.23+.14*breeze+.105*crest+.56*shore+
      (1.-night)*.25*currentBand,0.,1.));
    body*=1.-light.g*.46;
    float scatter=mix(.183,.32,night);
    vec3 col=mix(body,reflected*mix(vec3(.84,.87,.787),vec3(.88,.98,1.),night),scatter+(.51-.08*night)*fresnel);
    // Suspended sediment is strongest close to the quay. Keep open water
    // darker so the reflection stays legible from a low flight camera.
    float reservoir=step(.30,vPos.y)*(1.-night);
    float milk=reservoir*(.084+.061*shore+.202*smoothstep(40.,640.,length(cameraPosition-vPos)));
    col=mix(col,vec3(.592,.686,.509)*(.93+.065*currentBand+.03*breeze),milk);
    float shadow=harbour.g*(1.-night);
    col*=mix(vec3(1.),vec3(.738,.803,.887),shadow);
    col*=clamp(1.+.09*crest+.082*wobble.y,.76,1.24);

    // Sun glitter is long along the reflected light path and narrow across
    // it. Broaden the lobe as a pixel grows, conserving its total brightness.
    vec3 halfDir=normalize(eye+sun+vec3(.0,.0001,.0));
    float width=clamp(footprint*.006,0.,.033);
    float variance=(.037+width)*(.037+width);
    float shine=exp(-max(0.,1.-dot(n,halfDir))/variance)*(.00137/variance);
    float ribbon=pow(toward,48.)*(.44+.28*crest);
    vec3 peach=mix(vec3(1.,.87,.64),vec3(1.,.478,.163),night);
    // Unresolved capillary waves spread the low sun into a broken band.
    // Project on the cross-sun axis so its centre follows the actual sun
    // in wide, off-axis and portrait cameras alike.
    vec2 bearing=normalize(sun.xz);
    float west=dot(-eye.xz,bearing);
    float transverse=dot(eye.xz,vec2(-bearing.y,bearing.x))+.034*wobble.x;
    float track=exp(-225.*transverse*transverse)*smoothstep(.64,.96,west);
    float glitter=.75*b.g+.42*c.b+.29*a.g+.33*crest;
    float sparks=smoothstep(.12,.72,glitter)+.55*smoothstep(.62,1.06,glitter);
    float lightPath=track*(.12+.94*sparks)*exp(-2.4*max(.0,eye.y-.13));
    col+=peach*(1.56*shine+.31*ribbon+night*lightPath)*(1.-.84*shadow);
    col+=vec3(.023,.053,.06)*smoothstep(.51,.97,crest+abs(wobble.x)*.28);
    float flecks=smoothstep(.43,.89,crest+.18*breeze+.38*c.g+.54*d.g);
    col+=vec3(.078,.099,.089)*flecks*(1.-night)*(.36+.64*fresnel)*(1.-smoothstep(.5,3.,footprint));

    // Wet edge, small capillary lines and sheltered reflections at the quays.
    float bank=shore*shore;
    float margin=smoothstep(.77,.98,shore+.032*crest);
    col*=1.-.45*margin;
    col+=vec3(.08,.16,.17)*bank*max(0.,crest+.04);
    col+=night*vec3(.38,.144,.035)*light.r*light.r*(.14+bank)*(.76+.48*crest);
    col+=vec3(.154,.248,.295)*spray;
    vec2 offEdge=uBounds.zw-p;
    float border=min(min(offEdge.x,offEdge.y),p.y-uBounds.y);
    float fade=(1.-smoothstep(0.,190.,border))*uSolid;
    // The open sea is one polygon at .25 m, reservoir polygons at .35 m.
    // Fog the offshore band by distance to the eye on both sides of the
    // survey line, independent of C3's orbit-dependent building fog.
    float ocean=1.-step(.3,vPos.y);
    float haze=smoothstep(470.,2930.,length(cameraPosition-vPos));
    float reach=max(ocean*haze,smoothstep(1070.,1480.,p.x)*.68);
    vec3 distanceColor=mix(withFog(col),openWater(p,night),max(fade,uSolid*reach));
    gl_FragColor=vec4(distanceColor,mix(1.,holoAlpha(.68,p),night));
    #include <colorspace_fragment>
  }`;

// Capture the scene from below the actual water plane. Keeping the last
// projection together with its texture makes the reflection stay attached
// to the shoreline between captures, even when the camera is moving.
export function installMirror(renderer,scene,camera,uniforms,water,hidden,enabled) {
  const target=new THREE.WebGLRenderTarget(1,1,{depthBuffer:true});
  const eye=new THREE.PerspectiveCamera(),normal=new THREE.Vector3();
  const plane=new THREE.Vector3(),dir=new THREE.Vector3(),tmp=new THREE.Vector3();
  const lastPosition=new THREE.Vector3(),lastRotation=new THREE.Quaternion();
  const lastLens=new THREE.Matrix4();
  const restore=[];
  const city=water.parent;
  let last=-Infinity, stamp=-1, previousNight=-1;
  // Finish the offscreen pass before drawing any part of the main view.
  // Switching framebuffers mid-way through the first water draw can leave
  // a band of uncovered ground, especially on a newly sized canvas.
  const capture=()=>{
    if(!enabled() || camera.position.y>=skyOnlyHeight){
      uniforms.uGlass.value=0;
      previousNight=-1; // reproject immediately on descent, even if paused
      return;
    }
    const gl=renderer;
    const night=uniforms.uNight.value;
    const now=performance.now();
    const shift=camera.position.distanceToSquared(lastPosition);
    const turn=1-Math.abs(camera.quaternion.dot(lastRotation));
    const frozen=stamp===uniforms.uTime.value;
    // ~5 updates/s in an idle view, ~15 while flying. Refresh immediately
    // on camera cuts, hard banks, or switching the city between day and dusk.
    if(night===previousNight && shift<80*80 && turn<.004 && (!frozen||lastLens.equals(camera.projectionMatrix))){
      // A paused tour or a redraw of the same shot needs no new mirror.
      // A rotated phone or moved side panel can still change the lens.
      if(frozen && shift<.0001 && turn<1e-8)return;
      if(now-last < (shift<1.5 && turn<.000002 ? 200 : 66))return;
    }
    camera.updateMatrixWorld();
    water.updateWorldMatrix(true,false);
    const aspect=THREE.MathUtils.clamp(camera.aspect,.48,2.3);
    const pixels=Math.max(gl.domElement.width,gl.domElement.height);
    const long=pixels>1200 ? 576 : pixels>680 ? 448 : 336;
    target.setSize(Math.round(long*Math.min(1,aspect)),Math.round(long/Math.max(1,aspect)));
    normal.set(0,1,0).transformDirection(water.matrixWorld);
    plane.set(0,.35,0).applyMatrix4(water.matrixWorld);
    eye.position.setFromMatrixPosition(camera.matrixWorld);
    eye.position.addScaledVector(normal,-2*tmp.subVectors(eye.position,plane).dot(normal));
    camera.getWorldDirection(dir).reflect(normal).add(eye.position);
    eye.up.set(0,1,0).transformDirection(camera.matrixWorld).reflect(normal);
    eye.lookAt(dir);
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    // Mirror the off-axis C3 projection horizontally. The extra margin
    // keeps displaced samples in bounds near the screen edges.
    const proj=eye.projectionMatrix.elements;
    proj[0]*=.91;proj[5]*=.85;proj[8]*=-.91;proj[9]*=.85;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    eye.near=camera.near;eye.far=camera.far;
    eye.layers.mask=camera.layers.mask;
    uniforms.uReflect.value.copy(eye.projectionMatrix).multiply(eye.matrixWorldInverse).multiply(water.matrixWorld);

    const oldTarget=gl.getRenderTarget(),oldShadow=gl.shadowMap.autoUpdate,oldXR=gl.xr.enabled;
    const hide=mesh=>{if(mesh.visible){restore.push(mesh);mesh.visible=false;}};
    try {
      for(const mesh of hidden)hide(mesh);
      for(const obj of scene.children){
        // Do not project HUDs, game markers, or water effects back into
        // the bay. Boats and the physical city remain visible in the pass.
        if(obj.name==='Bay and river traffic'){
          for(const mesh of obj.children)if(mesh.material.transparent)hide(mesh);
        }else if(obj!==city && obj.name!=='Landmarks' && !obj.isLight && obj.renderOrder>-900)hide(obj);
      }
      gl.xr.enabled=false;
      gl.shadowMap.autoUpdate=false;
      gl.setRenderTarget(target);
      if(!gl.autoClear)gl.clear();
      gl.render(scene,eye);
      uniforms.uMirror.value=target.texture;
      uniforms.uGlass.value=1;
      previousNight=night;
      stamp=uniforms.uTime.value;
      last=now;
      lastPosition.copy(camera.position);
      lastRotation.copy(camera.quaternion);
      lastLens.copy(camera.projectionMatrix);
    } finally {
      gl.setRenderTarget(oldTarget);
      gl.shadowMap.autoUpdate=oldShadow;
      gl.xr.enabled=oldXR;
      for(const mesh of restore)mesh.visible=true;
      restore.length=0;
    }
  };
  const dispose=()=>{
    uniforms.uMirror.value=null;
    uniforms.uGlass.value=0;
    target.dispose();
  };
  return {capture,dispose};
}
