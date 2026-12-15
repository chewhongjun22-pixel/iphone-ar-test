import * as T from 'three';

// Sample the same tropical sky from the water, tower windows and sky dome.
// The lower layer is mapped by bearing, so banks stay upright on the horizon.
// The higher layer uses a different plane and moves at a different speed.
export const sunSky=/* glsl */ `
  uniform sampler2D weather;
  float cloudBank(vec3 v, float time, out float light) {
    float h=max(0.,v.y);
    vec2 st=vec2(atan(v.x,v.z+.00001)*.318309886, h*.43);
    st+=vec2(.275+time*.00016,.345)+v.xz*vec2(.037,.024);
    vec3 layer=texture2D(weather,st).rgb;
    vec2 uv=st+.028*(layer.gb-.5);
    vec3 detail=texture2D(weather,uv*2.+.023*layer.gr).rgb;
    float billow=texture2D(weather,uv*4.+.024*detail.bb).r;
    float shape=.61*layer.r+.26*detail.r+.13*billow;
    float cap=.486+.39*h;
    float density=shape-cap+.028*(detail.g-.5);
    float up=texture2D(weather,st+vec2(.004,.014)).r;
    float depth=smoothstep(-.02,.155,density);
    light=clamp(.67+.62*h+2.2*(layer.r-up)+.38*(billow-.5)-.64*depth,.0,1.);
    return smoothstep(-.051,.035,density)*smoothstep(.012,.082,h)*(1.-smoothstep(.33,.68,h));
  }
  // Low-cost, broad shapes for moving reflections in the curtain walls.
  vec3 reflectedSky(vec3 v) {
    float h=max(.0,v.y);
    vec2 uv=vec2(atan(v.x,v.z+.00001)*.318309886+.275,h*.43+.345)+v.xz*vec2(.037,.024);
    vec3 f=texture2D(weather,uv).rgb;
    float cumulus=smoothstep(.37,.63,f.r+.19*(f.g-.5)-h*.28);
    vec3 blue=mix(vec3(.046,.23,.43),vec3(.37,.67,.84),exp(-5.6*h));
    return mix(blue,vec3(.92,.98,1.),cumulus*.81);
  }
`;

let skyTexture;
export function weatherMap() { return skyTexture??=cloudField(); }

// A tile of filtered, seamless fractal weather fields. Calculated once, then
// reused for perspective clouds, their sun-facing rims and high ice streaks.
// Storing three spectral bands lets coarse texture levels fade naturally.
export function cloudField(size=256) {
  let state=195772;
  const noise=()=>((state=Math.imul(state,1664525)+1013904223|0)>>>0)/4294967296;
  const bytes=new Uint8Array(size*size*4);
  const mix=(a,b,t)=>a+(b-a)*t;
  const ease=t=>t*t*(3-2*t);
  for(let level=0;level<6;level++){
    const s=8<<level, m=s-1, grid=Float32Array.from({length:s*s},noise);
    const value=(x,y)=>grid[(x&m)+(y&m)*s];
    for(let j=0;j<size;j++)for(let i=0;i<size;i++) {
      const x=i*s/size, y=j*s/size, a=Math.floor(x), b=Math.floor(y);
      const f=ease(x-a), g=ease(y-b);
      const n=mix(mix(value(a,b),value(a+1,b),f),mix(value(a,b+1),value(a+1,b+1),f),g);
      const k=(i+j*size)*4;
      bytes[k]+=Math.round(n*[95,66,42,26,16,10][level]);
      if(level>=2)bytes[k+1]+=Math.round(n*[0,0,101,75,49,30][level]);
      if(level<2)bytes[k+2]+=Math.round(n*(level?100:155));
      bytes[k+3]=255;
    }
  }
  const map=new T.DataTexture(bytes,size,size);
  map.wrapS=map.wrapT=T.RepeatWrapping;map.generateMipmaps=true;
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;
  map.needsUpdate=true;return map;
}

export function createSky() {
  const field=weatherMap();
  const mat=new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,depthTest:false,
    uniforms:{night:{value:1},weather:{value:field},seconds:{value:0}},
    vertexShader:`
      varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 ray;
      ${sunSky}
      uniform float night,seconds;
      float sat(float n){return clamp(n,0.,1.);}
      float noise(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      void main(){
        vec3 v=normalize(ray);
        float h=max(0.,v.y);
        vec3 sun=normalize(vec3(-1.,mix(.65,.078,night),-.62));
        float d=length(v-sun);
        float sunward=pow(sat(dot(v.xz,sun.xz)*.5+.5),4.);
        float glow=exp(-d*2.9);
        vec3 horizon=mix(vec3(.98,.675,.575),vec3(1.,.797,.49),sunward);
        vec3 blue=mix(vec3(.182,.246,.46),vec3(.41,.376,.535),sunward);
        vec3 dusk=mix(mix(horizon,vec3(.72,.46,.584),smoothstep(-.04,.155,h)),blue,smoothstep(.035,.295,h));
        dusk=mix(dusk,vec3(.038,.07,.186),1.-exp(-max(h-.244,0.)*3.8));
        dusk+=vec3(.445,.235,.08)*glow+vec3(.12,.044,.012)*sunward*exp(-h*5.);
        vec3 day=mix(vec3(.803,.846,.882),vec3(.242,.483,.687),1.-exp(-h*5.02));
        day=mix(day,vec3(.094,.297,.578),smoothstep(.19,.98,h));
        vec3 col=mix(day,dusk,night);
        // Small disc with a narrow aureole and a low scattering tail.
        col+=vec3(1.,.68,.32)*.18*exp(-d*14.)+vec3(.49,.39,.24)*exp(-d*28.);
        col=mix(col,vec3(1.,1.,.94),1.-smoothstep(.013,.016,d));
        if(night<.5){
          float lit=0.;
          float cover=cloudBank(v,seconds,lit);
          vec2 high=v.xz/(h+.085)*vec2(.104,.047)+vec2(-seconds*.000095,.11);
          vec3 wisps=texture2D(weather,high).rgb;
          float ice=smoothstep(.42,.76,wisps.r+.16*(wisps.g-.46));
          col=mix(col,vec3(.95,.992,1.),.38*ice*smoothstep(.046,.24,h));
          vec3 clouds=mix(vec3(.399,.513,.635),vec3(.977,.972,.958),lit);
          clouds+=vec3(.11,.076,.028)*sunward*(.42+lit)*(1.-cover*.48);
          col=mix(col,clouds,cover*(.96-.25*glow));
          col+=vec3(.12,.089,.049)*sunward*exp(-5.*h);
          col=mix(col,vec3(.876,.909,.944),1.-smoothstep(-.021,.038,v.y));
          col+=(noise(gl_FragCoord.xy)-.5)/255.;
          gl_FragColor=sRGBTransferEOTF(vec4(clamp(col,0.,1.),1.));
          #include <colorspace_fragment>
          return;
        }
        // Thin cirrus above a broken layer of self-shadowed altocumulus.
        vec2 uv=v.xz/(h+.083)*vec2(.129,.084);
        uv+=vec2(seconds*.00017,-seconds*.00004);
        vec3 fb=texture2D(weather,uv+vec2(.12,.43)).rgb;
        vec2 warp=vec2(fb.g-.5,fb.b-.5);
        vec3 detail=texture2D(weather,uv*2.37+warp*.068).rgb;
        vec3 plume=texture2D(weather,uv*vec2(.56,1.7)+warp*.074).rgb;
        float n=fb.r*.73+detail.r*.27+.094*(detail.g-.5);
        float light=texture2D(weather,uv+vec2(.003,.007)).r;
        float rim=sat(.5+3.4*(n-light))*(1.-smoothstep(.57,.68,n));
        float vapour=smoothstep(.422,.693,plume.r+.1*(detail.g-.5));
        float cov=smoothstep(.46,.65,n)*smoothstep(.003,.087,h);
        float under=exp(-h*4.)*(.54+.66*sunward);
        vec3 warm=mix(vec3(.86,.503,.49),vec3(1.,.705,.413),sunward);
        vec3 dark=mix(vec3(.38,.314,.49),vec3(.075,.122,.265),smoothstep(.035,.53,h));
        vec3 edge=mix(dark,warm,sat(under+1.4*glow));
        vec3 cloud=mix(dark,edge,sat(rim*1.1+under*.44));
        cloud+=vec3(.25,.162,.074)*rim*sunward;
        cloud+=.12*(fb.g-.5);
        cloud=mix(mix(vec3(.94,.978,1.),vec3(.54,.69,.849),smoothstep(.54,.82,n)),cloud,night);
        col=mix(col,mix(vec3(.975),edge+vec3(.29,.21,.165),night),vapour*.38*smoothstep(.03,.145,h));
        col=mix(col,cloud,cov*(.94-.22*sunward));
        // Atmospheric extinction below the horizon matches the far field.
        vec3 floorColor=mix(vec3(.68,.81,.914),vec3(.34,.34,.494),night);
        col=mix(col,floorColor,smoothstep(.025,.115,-v.y)*.39);
        col=mix(col,mix(vec3(.85,.918,.99),mix(vec3(.974,.661,.591),vec3(1.,.854,.554),sunward),night),1.-smoothstep(-.01,.063,v.y));
        float speck=noise(floor(v.xz/(v.y+1.2)*970.));
        col+=.36*step(.9991,speck)*night*smoothstep(.33,.75,h)*(1.-cov);
        col+=(noise(gl_FragCoord.xy)-.5)/255.;
        gl_FragColor=sRGBTransferEOTF(vec4(clamp(col,0.,1.),1.));
        #include <colorspace_fragment>
      }`
  });
  const sky=new T.Mesh(new T.SphereGeometry(10400,48,28),mat);
  sky.name='Straits sky';sky.renderOrder=-999;sky.frustumCulled=false;
  return sky;
}

// The lightweight Baylight water view uses this same weather texture
// without loading the flight renderer and its full city model.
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
  const map=new T.DataTexture(new Uint8Array(data.buffer),n,n);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.anisotropy=2;
  map.needsUpdate=true;
  return map;
}
