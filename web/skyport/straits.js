import * as T from 'three';
import {backdrop,cruisePier,dry,northPaving,northSkyline,vergeTrees} from './approaches.js';

// Both sides of the offshore boundary sample this function in linear
// space. Use real distance, as the C3 orbit changes its near/far fog range.
export const offshore=/* glsl */ `
  vec3 openWater(vec2 p,float dusk){
    vec3 view=vec3(p.x,0.,p.y)-cameraPosition;
    float d=length(view);
    float glint=pow(max(0.,dot(normalize(view).xz,normalize(vec2(-1.,-.62)))),13.);
    float horizon=smoothstep(1120.,11400.,d);
    vec3 noon=mix(vec3(.083,.225,.259),vec3(.492,.67,.76),sqrt(horizon));
    vec3 nightSea=mix(vec3(.009,.027,.067),vec3(.158,.142,.233),horizon);
    vec3 swatch=mix(noon,nightSea,dusk);
    swatch+=mix(vec3(.037,.061,.06),vec3(.197,.054,.009),dusk)*glint;
    return swatch;
  }
`;

// Beyond the playable 3 km survey tile. The skyline and freighters are
// scenery only. Nothing here is part of the collision grid, route planner,
// or tabletop. The outer streets are a single additional culled mesh.
export function createStraits(bounds,night,fog,trees) {
  const {x0,x1,z0,z1}=bounds;
  // Use Object3D so renderOrder does not sort the entire batch before the sky.
  const group=new T.Object3D();group.name='Offshore and distant districts';
  group.renderOrder=-920;
  const uniforms={...fog,night,north:{value:northPaving()},shores:{value:backdrop()},extent:{value:new T.Vector4(x0,z0,x1,z1)}};
  const common=`
    uniform float night,uFogNear,uFogFar;
    uniform vec3 uFogColor;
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
        point=vec3(position.x*17400.,-.14,position.y*17400.);
        gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      }`,
    fragmentShader:common+offshore+`
      uniform vec4 extent;
      uniform sampler2D north,shores;
      void main(){
        vec2 p=point.xz;
        if(p.x>extent.x+.7&&p.y>extent.y+.7&&p.x<extent.z-.7&&p.y<extent.w-.7)discard;
        vec3 sight=point-cameraPosition;
        vec3 v=normalize(sight);
        float len=length(sight);
        vec2 survey=(p+vec2(5632.,3584.))/vec2(14336.,8192.);
        vec3 chart=texture2D(shores,survey).rgb;
        float coast=smoothstep(.2,.8,chart.r);
        float beach=1.-smoothstep(.13,.5,abs(.5-chart.r));
        if(p.y>4608.)coast*=1.-smoothstep(4608.,5350.,p.y);
        vec2 cell=p*vec2(.061,.67);
        float crest=mix(hash(floor(cell)),.5,smoothstep(.4,2.,length(fwidth(cell))));
        vec2 block=fract((p+sin(p.yx*.0013)*120.)/vec2(119.,182.));
        vec2 st=min(block,1.-block);
        float sf=1.-smoothstep(.006,.048,min(st.x,st.y));
        float tint=hash(floor(p/28.));
        float canopy=hash(floor(p/11.));
        canopy=mix(canopy,.5,smoothstep(7.,28.,length(fwidth(p))));
        vec3 land=mix(vec3(.43,.506,.495),vec3(.141,.161,.215),night)+tint*.060;
        // East Coast Park, the Barrage gardens and reclaimed land south
        // of Marina South continue past the detailed flight surface.
        float south=smoothstep(1090.,1390.,p.y)*(1.-smoothstep(830.,1720.,abs(p.x-60.)));
        float east=smoothstep(1270.,1590.,p.x)*(1.-smoothstep(2470.,3610.,p.x))*
                   smoothstep(-985.,-340.,p.y);
        float vegetation=max(east,south);
        float park=max(chart.b,vegetation*(.71+.29*sin(p.x*.019+p.y*.013)));
        land=mix(land,mix(vec3(.196,.357,.183),vec3(.045,.104,.078),night)+tint*.088,park);
        land*=1.+park*.24*(canopy-.5);
        sf=sf*.56*(1.-park);
        land=mix(land,vec3(.198,.215,.245)*mix(1.,.43,night),chart.g);
        land+=sf*mix(vec3(.09),vec3(.43,.219,.118),night)*(.5+.5*crest);
        vec2 mapUV=(p+vec2(2176.,2240.))/vec2(4096.,1024.);
        vec2 border=min(mapUV,1.-mapUV);
        vec3 paving=texture2D(north,mapUV).rgb;
        paving=mix(paving,paving*vec3(.33,.33,.42)+vec3(.026,.052,.082),night);
        float reach=smoothstep(.0,.11,border.x)*smoothstep(.0,.145,border.y);
        land=mix(land,paving,reach);
        float sun=pow(max(0.,dot(v.xz,normalize(vec2(-1.,-.62)))),16.);
        vec3 sea=openWater(p,night)*(1.+(.09+.36*sun)*(crest-.5));
        land=mix(land,mix(vec3(.84,.776,.639),vec3(.375,.273,.153),night),beach*.55);
        // Match city.js view-space fog exactly at the survey boundary,
        // then haze into the horizon as detail runs out.
        float depth=-(viewMatrix*vec4(point,1.)).z;
        float fog=smoothstep(uFogNear,uFogFar,depth);
        float edge=max(abs(p.x)-extent.z,abs(p.y)-extent.w);
        vec3 fringe=mix(film(land).rgb,uFogColor,min(.8,fog));
        fringe=mix(fringe,film(haze(v)).rgb,.64*smoothstep(3270.,9320.,len));
        fringe=mix(fringe,uFogColor,.47*smoothstep(260.,3090.,edge));
        vec3 water=mix(sea,film(haze(v)).rgb,smoothstep(9390.,13700.,len)*.72);
        gl_FragColor=vec4(mix(water,fringe,coast),1.);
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
    if(!dry(x,z)||!dry(x-32,z)||!dry(x+32,z)||!dry(x,z-32)||!dry(x,z+32))continue;
    // Parkland and piers have a low horizon.
    if(x>x1&&z>-680||z>1280&&x>-1670)continue;
    if(random()<.31||Math.abs(z+598)<49&&x<x0)continue;
    if(z< -1382&&z> -2150&&x> -1930&&x<1600)continue;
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
    const yaw=.28+random()*.68, w=80+random()*119;
    if(dry(x,z)||dry(x-w*.5,z+w*.4)||dry(x+w*.5,z-w*.4))continue;
    if(Math.abs(x-85)<360&&z<2350)continue;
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
        if(style.x>.5)tower*=.66;
        if(style.x>1.5)tower+=.314;
        vec2 uv=face*vec2(.165,.22);
        vec2 aa=max(fwidth(uv),vec2(.002));
        float lit=hash(floor(uv)+style.y);
        float aperture=(1.-smoothstep(.21,.43,abs(fract(uv.y)-.5)))*step(.68,lit);
        aperture=mix(aperture,.134,smoothstep(.21,1.67,max(aa.x,aa.y)));
        if(style.z>.93||style.x==1.)aperture=0.;
        tower+=mix(vec3(.07,.085,.092),vec3(.585,.346,.122),night)*aperture;
        vec3 vapor=mix(vec3(.703,.803,.892),vec3(.459,.386,.542),night);
        float depth=-(viewMatrix*vec4(point,1.)).z;
        float atmosphere=smoothstep(uFogNear,uFogFar,depth);
        tower=mix(tower,vapor,style.x>.5?.36*smoothstep(170.,4930.,d):
                   .62*atmosphere+.13*smoothstep(200.,2500.,max(abs(point.x)-1558.,-point.z-1382.)));
        tower=mix(tower,haze(v),mix(.74,.46,step(.5,style.x))*smoothstep(1750.,6940.,d));
        if(style.x>.5)tower=mix(tower,vec3(.756,.86,.89),.22*smoothstep(3100.,6500.,d)*(1.-night));
        gl_FragColor=film(tower);
        #include <colorspace_fragment>
      }`
  });
  const geo=new T.BoxGeometry(),district=new Float32Array(items.length*2);
  const blocks=new T.InstancedMesh(geo,wall,items.length);
  items.forEach(([transform,type,tint],i)=>{blocks.setMatrixAt(i,transform);district.set([type,tint],2*i)});
  geo.setAttribute('district',new T.InstancedBufferAttribute(district,2));
  blocks.renderOrder=-965;
  group.add(blocks,northSkyline(night,fog),cruisePier(night),vergeTrees(trees));
  return group;
}
