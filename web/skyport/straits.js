import * as T from 'three';

// Beyond the playable 3 km survey tile. The skyline and freighters are
// scenery only. Nothing here is part of the collision grid, route planner,
// or tabletop. Keep it as two draws even at the longest sight lines.
export function createStraits(bounds,night) {
  const {x0,x1,z0,z1}=bounds;
  // Use Object3D so renderOrder does not sort the entire batch before the sky.
  const group=new T.Object3D();group.name='Offshore and distant districts';
  group.renderOrder=-920;
  const uniforms={night,extent:{value:new T.Vector4(x0,z0,x1,z1)}};
  const common=`
    uniform float night;
    varying vec3 point;
    float hash(vec2 id){
      vec3 p=fract(id.xyx*vec3(.1031,.11369,.13787));
      p+=dot(p,p.yzx+19.19);
      return fract((p.x+p.y)*p.z);
    }
    vec3 haze(vec3 ray) {
      float s=pow(max(dot(ray.xz,normalize(vec2(-1.,-.62)))*.5+.5,0.),4.);
      return mix(vec3(.876,.909,.944),mix(vec3(.974,.661,.591),vec3(1.,.854,.554),s),night);
    }
    vec4 film(vec3 col){
      return sRGBTransferEOTF(vec4(clamp(col,0.,1.),1.));
    }
  `;
  const base=new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,depthWrite:false,
    vertexShader:`varying vec3 point;
      void main(){
        point=vec3(position.x*8400.,-.42,position.y*8400.);
        gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      }`,
    fragmentShader:common+`
      uniform vec4 extent;
      void main(){
        vec2 p=point.xz;
        if(p.x>extent.x+.7&&p.y>extent.y+.7&&p.x<extent.z-.7&&p.y<extent.w-.7)discard;
        vec3 sight=point-cameraPosition;
        vec3 v=normalize(sight);
        float len=length(sight);
        float coast=min(1382.-p.y,217.-p.y-(p.x-1558.)*.64);
        if(p.x<1558.)coast=1382.-p.y+max(0.,-p.x-881.)*.52;
        coast-=sin(p.x*.0045+p.y*.005)*40.;
        vec2 cell=p*vec2(.061,.67);
        float crest=mix(hash(floor(cell)),.5,smoothstep(.4,2.,length(fwidth(cell))));
        vec2 block=fract((p+sin(p.yx*.0013)*120.)/vec2(119.,182.));
        vec2 st=min(block,1.-block);
        float sf=1.-smoothstep(.006,.048,min(st.x,st.y));
        float tint=hash(floor(p/31.));
        vec3 land=mix(vec3(.43,.506,.495),vec3(.141,.161,.215),night)+tint*.060;
        land+=sf*mix(vec3(.09),vec3(.43,.219,.118),night)*(.5+.5*crest);
        vec3 sea=mix(vec3(.325,.63,.754),vec3(.184,.268,.392),night);
        float sun=pow(max(0.,dot(v.xz,normalize(vec2(-1.,-.62)))),16.);
        sea=mix(sea,haze(v),(.31+.22*sun)*night+.12);
        sea+=mix(.035,.108,sun)*(crest-.5);
        sea+=vec3(.38,.18,.04)*pow(sun,13.)*crest;
        vec3 color=mix(sea,land,smoothstep(-10.,12.,coast));
        color=mix(color,mix(vec3(.73,.81,.87),vec3(.491,.427,.556),night),smoothstep(280.,3700.,len)*.82);
        color=mix(color,haze(v),smoothstep(2570.,8230.,len));
        gl_FragColor=film(color);
        #include <colorspace_fragment>
      }`
  });
  const sea=new T.Mesh(new T.PlaneGeometry(2,2),base);
  sea.frustumCulled=false;sea.renderOrder=-982;group.add(sea);
  let seed=1918;
  function random(){seed=Math.imul(seed,1664525)+1013904223|0;return (seed>>>0)/4294967296}
  const matrix=new T.Object3D(),items=[];
  function box(x,y,z,w,h,d,yaw,category,shade){
    matrix.position.set(x,y+h/2,z);matrix.scale.set(w,h,d);matrix.rotation.y=yaw;matrix.updateMatrix();
    items.push([matrix.matrix.clone(),category,shade]);
  }
  for(let a=-46;a<=46;a++)for(let b=-43;b<22;b++){
    let x=a*101+55*random(),z=b*104+56*random();
    const r=Math.hypot(x,z);
    if(r>4760||(Math.abs(x)<x1+69 && Math.abs(z)<z1+68))continue;
    if(z>1362+Math.max(0,-x-881)*.52-101||x>x1&&z>105-(x-x1)*.64)continue;
    if(x>x1&&x<2010&&z>-860)continue;
    if(random()<.31||Math.abs(z+598)<49&&x<x0)continue;
    const key=Math.sin(x*.0041-z*.004)*Math.cos(z*.0025)+Math.sin(x*.003-7);
    const yaw=.49*Math.sin(x*.0011+z*.002);
    const tall=key>.45&&random()<.69;
    const h=tall?63+random()*62+27*key:11+random()**2*62;
    const width=29+27*random(),depth=27+random()*38;
    box(x,-1,z,width,h,depth,yaw,0,random());
    if(tall&&random()>.52)box(x,h-1,z,width*.67,3+random()*11,depth*.67,yaw,0,random());
  }
  // Distant silhouettes along the shipping lanes with an offset bridge,
  // stacked containers and mast. No surface vessels inside the play area.
  for(let i=0;i<69;i++){
    const x=random()*7200-2450,z=1850+random()*3900;
    const yaw=.28+random()*.68, w=75+random()*113;
    const hull=(dx,y,width,height,depth,type)=>box(x+dx*Math.cos(yaw),y,z-dx*Math.sin(yaw),width,height,depth,yaw,type,random());
    hull(0,-1,w,10,21,1);
    hull(.34*w,9,18,18,18,2);
    hull(.34*w,27,3,10,3,1);
    for(let q=-3;q<=1;q++)hull(q*w*.127,9,w*.116,4+random()*8,16,1);
  }
  const wall=new T.ShaderMaterial({
    uniforms,
    vertexShader:`
      varying vec3 point;
      varying vec2 face;
      varying vec3 style;
      attribute vec2 district;
      void main(){
        point=(instanceMatrix*vec4(position,1.)).xyz;
        face=vec2(normal.x==0.?point.x:point.z,point.y);
        style=vec3(district,.7+dot(normal,vec3(-.17,.26,-.12)));
        gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      }`,
    fragmentShader:common+`
      varying vec2 face;
      varying vec3 style;
      void main(){
        vec3 sight=point-cameraPosition;
        float d=length(sight);
        vec3 v=normalize(sight);
        vec3 tower=mix(vec3(.54,.614,.69),vec3(.245,.235,.313),night)*style.z;
        tower+=vec3(.119,.101,.129)*style.y;
        if(style.x>1.5)tower+=.22;
        vec2 uv=face*vec2(.165,.22);
        vec2 aa=max(fwidth(uv),vec2(.002));
        float lit=hash(floor(uv)+style.y);
        float aperture=(1.-smoothstep(.21,.43,abs(fract(uv.y)-.5)))*step(.68,lit);
        aperture=mix(aperture,.134,smoothstep(.21,1.67,max(aa.x,aa.y)));
        if(style.z>.93||style.x==1.)aperture=0.;
        tower+=mix(vec3(.07,.085,.092),vec3(.585,.346,.122),night)*aperture;
        vec3 vapor=mix(vec3(.703,.803,.892),vec3(.459,.386,.542),night);
        tower=mix(tower,vapor,.69*smoothstep(170.,3800.,d));
        tower=mix(tower,haze(v),mix(.74,.46,step(.5,style.x))*smoothstep(1750.,6940.,d));
        gl_FragColor=film(tower);
        #include <colorspace_fragment>
      }`
  });
  const geo=new T.BoxGeometry(),district=new Float32Array(items.length*2);
  const blocks=new T.InstancedMesh(geo,wall,items.length);
  items.forEach(([transform,type,tint],i)=>{blocks.setMatrixAt(i,transform);district.set([type,tint],2*i)});
  geo.setAttribute('district',new T.InstancedBufferAttribute(district,2));
  blocks.renderOrder=-965;
  group.add(blocks);
  return group;
}
