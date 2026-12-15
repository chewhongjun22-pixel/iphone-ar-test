// One draw for the curtain walls and one for the roofs, across the full city.
// Coordinates stay in metres. The same facade is occupied at noon and at dusk.
import * as THREE from 'three';
import { sunSky, weatherMap } from './atmosphere.js';
import { curtain } from './curtain.js';

// Keep all wings of a named property in the same architectural family,
// but give each wing its own interiors. Towers without a name inherit a
// stable site-specific profile rather than depending on map import order.
export function facadeSeed(p,name='') {
  const value=Math.sin(p[0]*3.7+p[1]*9.1)*43758.5453;
  const id=Math.floor((value-Math.floor(value))*4096);
  let kind=id%6;
  if(/Financial Centre Tower|One Raffles Place Tower 2|Centennial Tower/i.test(name)) kind=0;
  else if(/Raffles City|Capital Tower|OCBC/i.test(name)) kind=1;
  else if(/West Tower|Singapore Land|Chevron House/i.test(name)) kind=2;
  else if(/Hotel|Westin|Stamford|Pan Pacific|Marina Bay Tower/i.test(name)) kind=3;
  else if(/Residences?|Shenton|Apartments/i.test(name)) kind=4;
  else if(/Raffles Quay|Millenia|One Raffles Place Tower 1/i.test(name)) kind=5;
  return (Math.min(681,Math.floor(id/6))*6+kind)/4096;
}

function random(x) {
  x=Math.imul(x^(x>>>16),0x7feb352d);
  x=Math.imul(x^(x>>>15),0x846ca68b);
  return ((x^(x>>>16))>>>0)/4294967296;
}

function map(width,height,bytes) {
  const texture=new THREE.DataTexture(bytes,width,height);
  texture.wrapS=THREE.RepeatWrapping;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return texture;
}

// One texel per window. Shared leases give neighbouring panes a common
// light temperature, with unoccupied lifts, lowered blinds and dark floors.
export function officeMap() {
  const size=256;
  const data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++) {
    const floor=random(y*391+279), width=2+Math.floor(random(12+y)*3);
    for(let x=0;x<size;x++) {
      const i=y*size+x, unit=911*y+Math.floor((x+floor*8)/width);
      const lease=random(unit+5471), lamp=random(unit+411), desk=random(i+1772);
      const on=floor>.24 && lease>.67-.24*floor && desk>.1;
      const blinds=random(i+6372)>.68 ? .22+.75*random(i+1362) : .05;
      data[i*4]=on ? 255*(.25+.60*lease*lease+.15*desk)*(1-.4*blinds) : 1;
      data[i*4+1]=255*lamp;
      data[i*4+2]=255*blinds;
      data[i*4+3]=255*desk;
    }
  }
  const tex=map(size,size,data);
  tex.wrapT=THREE.RepeatWrapping;
  return tex;
}

// A small, seamless strip of silhouettes reflected by the glass. Its
// channels encode elevation, neighbouring lights and milled glass variation.
function skylineMap() {
  const w=1024,h=256,bytes=new Uint8Array(w*h*4);
  for(let x=0;x<w;x++) {
    const tower=Math.floor(x/32);
    const setback=Math.abs((x%32)-16)>11;
    const roof=12+Math.floor(random(tower+11)*122)-(setback?9:0);
    const tone=.16+.74*random(tower+234);
    for(let y=0;y<h;y++) {
      const i=4*(x+y*w);
      bytes[i]=y<roof?255:0;
      bytes[i+1]=255*tone;
      bytes[i+2]=(x%4 && y%5>1 && random((x>>2)+311*Math.floor(y/5))>.71)?175:0;
      bytes[i+3]=255*random(x+811*y);
    }
  }
  return map(w,h,bytes);
}

// Approximate the surrounding skyline only once, at the two ends of each
// wall. The floor and sunlight cutoffs come from the real collision field.
// Sampling outwards avoids darkening a wall with its own footprint.
export function obstruction(field,x,z,nx,nz,out,index) {
  let left=0,centre=0,right=0,shade=0;
  const front=(-.85*nx-.527*nz)>0;
  for(let d=9;d<300;d*=1.72) {
    const u=x+nx*d,v=z+nz*d,side=d*.75;
    centre=Math.max(centre,field.at(u,v)-.51*d);
    left=Math.max(left,field.at(u+nz*side,v-nx*side)-.64*d);
    right=Math.max(right,field.at(u-nz*side,v+nx*side)-.64*d);
    if(front) shade=Math.max(shade,field.at(x-.85*d,z-.527*d)-.55*d);
  }
  out[index]=(left+2*centre+right)*.25;
  out[index+1]=shade;
}

const vertex = /* glsl */ `
  attribute vec4 edge;
  attribute float seed;
  attribute vec2 skyline;
  attribute vec4 frontage;
  varying vec4 vFrontage;
  varying vec4 vEdge;
  varying vec4 vBuilding;
  varying vec3 vN;
  varying vec3 vPos;
  varying float vDepth;
  void main() {
    vEdge=edge;
    vFrontage=frontage;
    vBuilding=vec4(seed,uv.x*52.0,skyline);
    vN=normal;
    vPos=position;
    vec4 mv=modelViewMatrix*vec4(position,1.);
    vDepth=-mv.z;
    gl_Position=projectionMatrix*mv;
  }`;

const surface = /* glsl */ `
  ${sunSky}
  varying vec4 vEdge;
  varying vec4 vBuilding;
  varying vec3 vN;
  uniform sampler2D uOffice;
  uniform sampler2D uSkyline;

  // Periodic box filter. At sub-pixel scales converge to the true area
  // of the strip so distant windows and frames cannot form moire fringes.
  float stripe(float t,float width,float dx) {
    float d=abs(fract(t+.5)-.5);
    float coverage=1.-smoothstep(.5*width-.5*dx,.5*width+.5*dx,d);
    return mix(coverage,width,smoothstep(.16,.72,dx));
  }
  float lineAA(float dist,float width,float dx) {
    return 1.-smoothstep(width-.5*dx,width+.5*dx,dist);
  }
`;

const wall = /* glsl */ `
  ${curtain}
  void main() {
    float id=floor(vBuilding.x*4096.+.5);
    float variant=fract(id*.618034);
    float family=mod(id,6.);
    float h=vEdge.z, height=vEdge.w;
    float street=smoothstep(0.,12.,vPos.y);
    float tower=smoothstep(28.,88.,height);
    float upper=clamp(vPos.y/230.,0.,1.);
    float ledge=height-h;
    float edgeDist=min(vEdge.x,vEdge.y-vEdge.x);
    vec3 n=normalize(vN);
    vec3 eye=normalize(cameraPosition-vPos);
    vec3 tangent=vec3(n.z,0.,-n.x);
    float facing=clamp(dot(eye,n),0.,1.);
    float rim=pow(1.-facing,3.);
    float orientation=dot(n,vec3(-.85,0.,-.527));
    float sun=max(orientation,0.) * smoothstep(-6.,10.,vPos.y-vBuilding.w);
    float exposure=.5+.5*smoothstep(-42.,56.,vPos.y-vBuilding.z);
    exposure*=.64+.36*street;
    if(vFrontage.x>.5) {
      vec3 elevation=curtainWall(n,eye,rim,sun,exposure);
      gl_FragColor=vec4(withFog(elevation),holoAlpha(.99,vPos.xz));
      #include <colorspace_fragment>
      return;
    }

    // Six families: flush glass, fluted stone, ribbon offices, bronze
    // fins, deep residential galleries and blue-green double skin.
    float mirror=float(family==0.);
    float stone=float(family==1.);
    float ribbon=float(family==2.);
    float bronze=float(family==3.);
    float hotel=float(family==4.);
    float teal=float(family==5.);
    float pitch=1.79+.34*variant+.83*hotel+.64*stone+.35*bronze+.42*(1.-tower);
    float storeys=max(1.,floor(height/(3.42+.48*variant+.22*ribbon-.27*hotel+.36*mirror)+.5));
    float floorH=max(height/storeys,.5);
    float wallWidth=max(1.,vEdge.y);
    float bays=max(1.,floor(wallWidth/pitch+.5));
    float wide=smoothstep(3.,7.,wallWidth);
    float along=mix(vBuilding.y/pitch,vEdge.x*bays/wallWidth,wide);
    vec2 grid=vec2(along,h/floorH);
    vec2 px=max(fwidth(grid),vec2(.0001));
    vec2 metres=max(fwidth(vEdge.xz),vec2(.001));
    vec2 f=fract(grid);
    float lod=1.-smoothstep(.082,.38,max(px.x,px.y));
    float side=floor(31.*dot(n,vec3(.73,0.,-.42))+.5);
    // Keep the centre of a close window uniformly lit, then widen the
    // sampling footprint continuously as the glass recedes from view.
    vec2 offset=mix(vec2(.5),f,smoothstep(vec2(.04),vec2(.65),px));
    vec2 source=(floor(grid)+offset+floor(vec2(113.,157.)*vBuilding.x)+vec2(side,0.))/256.;
    float farView=smoothstep(.33,1.42,max(px.x,px.y));
    float mip=(1.+.62*farView)/256.;
    vec4 unit=textureGrad(uOffice,source,dFdx(grid)*mip,dFdy(grid)*mip);
    float jamb=.078+.195*stone+.19*hotel+.09*bronze+.13*(1.-tower);
    float slab=.135+.17*ribbon+.19*hotel+.075*bronze+.14*(1.-tower);
    float panel=1.-stripe(grid.x,jamb,px.x);
    float pane=panel*(1.-stripe(grid.y,slab,px.y));
    float mullion=stripe(grid.x*2.,.043,2.*px.x);
    float shaft=stripe(grid.x/(4.+2.*stone),.068+.05*stone,px.x/(4.+2.*stone));
    shaft*=.15+.62*stone+.45*bronze+.30*teal;
    float services=stripe((grid.y+.5)/(11.+family),.058,px.y/(11.+family));
    services*=tower*smoothstep(5.,10.,ledge);
    float crown=lineAA(ledge,1.6,metres.y);
    float corner=lineAA(edgeDist,.48,metres.x)*wide;
    float lobby=1.-smoothstep(5.,8.,vPos.y);
    float solid=max(max(shaft,services),max(crown,corner));

    #ifdef SUNLIT
      vec3 solar=normalize(vec3(-1.,.65,-.62));
    #else
      vec3 solar=normalize(vec3(-1.,.078,-.62));
    #endif
    vec3 reflected=reflect(-eye,n);
    // Fine variation between sheets of tempered glass breaks up a sun
    // reflection close to the surface. Wider highlights remain continuous.
    float skyAngle=reflected.y-.062+(unit.a-.5)*.016*lod;
    float west=clamp(dot(reflected,solar),0.,1.);
    float bearing=atan(reflected.z,reflected.x)*.15915494;
    vec2 skyUV=vec2(bearing+variant*.29+vBuilding.y*.00065,
                    .24+skyAngle*.98+upper*.19);
    vec4 skyline=texture2D(uSkyline,skyUV);
    float horizon=exp(-abs(skyAngle)*6.2);
    vec3 tint=mix(vec3(.67,.81,1.23),vec3(.61,.96,1.08),variant);
    tint=mix(tint,vec3(.63,.36,.87),mirror);
    tint=mix(tint,vec3(1.21,.73,.68),bronze);
    tint=mix(tint,vec3(.49,1.05,1.13),teal);
    vec3 litMetal=mix(vec3(.19,.24,.32),vec3(.54,.57,.59),.76*stone+.24*variant);
    litMetal=mix(litMetal,vec3(.46,.285,.15),bronze);
    float shine=pow(west,8.);
    #ifdef SUNLIT
      // The same sky bends across the tower, with a small difference in
      // temper from one sheet of glass to the next. Avoid blue-purple casts.
      tint=mix(vec3(.48,.82,1.),vec3(.83,.94,1.),variant);
      tint=mix(tint,vec3(.34,.83,.89),teal+.28*mirror);
      tint=mix(tint,vec3(1.,.896,.756),bronze*.78);
      vec3 sky=reflectedSky(reflected+vec3(.034,.038,0.)*(unit.a-.5)*lod);
      sky+=vec3(.73,.52,.305)*shine+.94*pow(west,180.);
      float lightSide=.5+.5*orientation;
      float insideY=smoothstep(-.56,.12,reflected.y+.16*upper);
      vec3 sea=mix(vec3(.025,.079,.10),vec3(.042,.24,.254),variant);
      sky=mix(sea,sky,insideY);
      vec3 glass=mix(vec3(.008,.039,.066),sky,.39+.46*rim);
      glass*=tint*(.45+.50*upper+.24*sun+.22*lightSide);
      litMetal=mix(litMetal,vec3(.78,.751,.65),.63*stone+.39*hotel);
      vec3 metal=litMetal*(.49+1.26*sun+.26*upper);
      vec3 reflectedTower=vec3(.009,.037,.071)+skyline.g*vec3(.048,.096,.113);
    #else
      vec3 sky=mix(vec3(.012,.029,.087),vec3(.105,.165,.305),horizon);
      sky=mix(sky,vec3(.52,.18,.16),shine*.94*horizon);
      vec3 glass=mix(vec3(.003,.008,.022),sky,.30+.39*rim);
      glass*=tint*(.32+.71*upper+.14*sun);
      vec3 metal=litMetal*(.105+.19*sun+.11*upper);
      vec3 reflectedTower=vec3(.003,.007,.016)+skyline.g*vec3(.012,.015,.034);
      reflectedTower+=skyline.b*vec3(.057,.039,.028);
    #endif
    float reflective=.58+.42*mirror+.24*teal-.19*hotel;
    glass=mix(glass,reflectedTower,skyline.r*(.89-.19*rim)*(.96-.36*upper));
    vec3 solarLight=vec3(1.,.48,.256)*pow(west,54.)*.47+vec3(1.,.79,.58)*pow(west,514.)*2.;
    float silk=exp(-abs(skyAngle-.10+.12*variant+.09*reflected.x)*24.);
    float softbox=exp(-abs(dot(reflected.xz,vec2(.78,.626))-.27)*17.);
    glass+=(solarLight+vec3(.073,.067,.16)*silk+vec3(.075,.105,.17)*softbox)
           *reflective*(.2+.8*upper)*(.98-.75*skyline.r);
    glass*=.963+.085*unit.a;
    glass*=.87+.13*panel;

    // Lit suites have a recessed box behind the curtain wall. Trace the
    // short eye ray to the first partition, ceiling or rear wall. Fade
    // interior detail out before the partitions are smaller than a pixel.
    float room=.81, blind=0., warmEdge=0.;
    if(lod>.001) {
      vec2 ray=-vec2(dot(eye,tangent),eye.y)*vec2(1.09,.82)/max(facing,.16);
      vec2 wallDist=mix(f,1.-f,step(vec2(0.),ray))/max(abs(ray),vec2(.0001));
      float travel=min(1.,min(wallDist.x,wallDist.y));
      vec2 interior=f+ray*travel;
      float divider=1.-smoothstep(.95,1.,travel);
      float ceiling=smoothstep(.91,1.,interior.y);
      float depthLight=.62+.42*interior.y+.39*ceiling-.19*divider;
      float desk=1.-smoothstep(.13,.19,interior.y-.15*unit.a);
      float cupboard=lineAA(abs(interior.x-.63),.091,px.x)*
                     (1.-smoothstep(.46,.52,interior.y));
      float fixture=lineAA(abs(interior.y-.82),.031,px.y)*
                    (1.-smoothstep(.25,.34,abs(interior.x-.5)));
      room=mix(room,depthLight*(1.-.58*max(desk,cupboard))+.45*fixture,lod);
      blind=smoothstep(1.-unit.b-.04,1.-unit.b+.04,f.y)*lod;
      blind*=.78+.22*stripe(grid.y*18.,.4,px.y*18.);
      warmEdge=lod*lineAA(abs(f.y-slab*.5),.029,px.y);
    }
    float frameShadow=stripe(grid.y-.045,slab+.05+.11*hotel,px.y);
    float reveal=stripe(grid.x-.034,jamb+.074,px.x);
    // Floor leases determine where the lights are on. Coated curtain walls
    // transmit much less light than a residence or a clear office window.
    float dim=.14*mirror+.62*stone+.82*ribbon+.60*bronze+.87*hotel+.33*teal;
    float lightLevel=(.49+.51*tower)*(.49+.71*variant)*dim;
    float officeBand=stripe((grid.y+.5+family)/(8.+family),.26,px.y/(8.+family));
    float luminous=unit.r*lightLevel*(1.-.58*rim)*(1.-.43*farView);
    luminous*=.57+.72*officeBand+.17*hotel+.17*bronze;
    float temp=clamp(unit.g*.76+.38*ribbon+.30*mirror+.38*teal-.23*bronze-.19*hotel+.12*stone,0.,1.);
    vec3 lamp=mix(vec3(1.,.423,.157),vec3(1.,.806,.594),smoothstep(.14,.6,temp));
    lamp=mix(lamp,vec3(.452,.736,1.),smoothstep(.57,.84,temp));
    #ifdef SUNLIT
      glass=mix(glass,vec3(.47,.56,.62),blind*.34);
      glass+=lamp*room*luminous*.077;
    #else
      glass+=lamp*luminous*(room+.28*warmEdge)*(1.-.43*blind)*1.31;
      glass+=vec3(.25,.097,.034)*lobby*(.34+.66*unit.r);
    #endif
    glass*=1.-.24*max(reveal,frameShadow);
    float extrusion=max(max(1.-pane,mullion),solid);
    // Fritted dots at spandrels disappear smoothly before the pattern
    // falls below two samples per dot.
    vec2 dots=fract(vEdge.xz*7.5)-.5;
    float frit=(1.-smoothstep(.12,.29,length(dots)))*(1.-smoothstep(.014,.057,max(metres.x,metres.y)));
    glass*=1.-frit*.25*stripe(grid.y-.14,.21,px.y);
    // The lower lip of a floor slab and the sun-facing side of each metal
    // pier catch a narrow highlight. Wider shadows give depth at midrange.
    float lip=stripe(grid.y+slab*.5,.043+.029*hotel,px.y);
    float bevel=stripe(grid.x-jamb*.5,.041,px.x)*(1.-ribbon*.73);
    float profile=max(lip,bevel);
    metal*=(.49+.43*shaft+.22*corner)*(1.-.49*mirror-.31*teal);
    vec3 col=mix(glass,metal,extrusion);
    col+=litMetal*profile*(.10+.27*sun+.16*rim)*(1.-.68*mirror-.46*teal);
    col+=litMetal*(.13+.16*sun)*lineAA(edgeDist,.15,metres.x)*wide;
    float visor=stripe(grid.y-.5,hotel*.17+.015,px.y);
    col=mix(col,metal*.63,visor*hotel*.82);
    float spine=lineAA(edgeDist,mix(1.2,2.8,stone),metres.x)*wide;
    col+=litMetal*spine*tower*(.036+.18*sun)*(.28+.72*upper);
    col*=exposure;
    #ifdef SUNLIT
      // Shadow lines, a champagne coping and recessed two-storey gardens
      // give long rows of curtain wall a rhythm at flight distance.
      float balcony=lineAA(abs(h-height*(.43+.25*variant)),3.3,metres.y)*tower*(hotel+teal+stone);
      float plants=texture2D(uOffice,vec2(along*.021,id*.062)).b;
      col=mix(col,vec3(.019,.074,.059)+vec3(.046,.106,.015)*plants,balcony*.86);
      col+=vec3(.36,.33,.235)*lineAA(ledge,.86,metres.y)*(.4+.6*sun);
      col*=mix(vec3(1.),vec3(.41,.58,.74),occlusion(vPos+n*.9));
    #else
      float trim=lineAA(abs(ledge-1.16),.19,metres.y);
      col+=mix(vec3(.44,.186,.067),vec3(.14,.32,.53),variant)*trim*tower*.52;
      float inset=abs(edgeDist-1.24);
      float vertical=lineAA(inset,.24,metres.x)*wide*upper*(.57*bronze+.19*stone+.18*mirror);
      col+=mix(vec3(.93,.46,.21),vec3(.25,.48,1.),mirror)*vertical*tower;
      // Broad two-storey sky lobbies break up long curtain walls and are
      // legible in the overview after the individual windows disappear.
      float skyLobby=lineAA(abs(h-height*(.49+.36*variant)),2.3,metres.y);
      float strip=stripe(grid.x*.5,.68,px.x*.5);
      col+=mix(vec3(.22,.103,.042),vec3(.053,.134,.216),teal+mirror)*skyLobby*tower*
           (.19+.37*strip)*(.44+.56*unit.a);
      col+=vec3(.12,.063,.025)*surfaceLight(vPos.xz).r*exp(-vPos.y*.075);
    #endif
    gl_FragColor=vec4(withFog(col),holoAlpha(.965+luminous,vPos.xz));
    #include <colorspace_fragment>
  }`;

const roof = /* glsl */ `
  varying vec4 vFrontage;
  void main() {
    // Lay pavers and service strips along the longest footprint edge.
    vec2 uv=vEdge.xy;
    vec2 px=max(fwidth(uv),vec2(.001));
    vec4 weather=texture2D(uOffice,uv/612.+vBuilding.x);
    float light=clamp(vPos.y/215.,0.,1.);
    float exposure=smoothstep(-5.,14.,vPos.y-vBuilding.w);
    float grout=max(stripe(uv.x*.47,.036,px.x*.47),stripe(uv.y*.47,.036,px.y*.47));
    float conduit=stripe((uv.x+1.)*.064,.023,px.x*.064);
    float rough=.84+.16*weather.a+.08*weather.b;
    vec2 frame=abs(fract(uv/vec2(13.,9.))-.5);
    float shaft=lineAA(frame.x,.15,px.x/13.)*lineAA(frame.y,.132,px.y/9.);
    shaft*=smoothstep(.57,.73,vBuilding.x)*(1.-smoothstep(.5,2.,max(px.x,px.y)));
    float grille=stripe(uv.x*2.,.33,px.x*2.);
    vec2 border=min(uv,vEdge.zw-uv);
    float rim=min(border.x,border.y);
    float dx=max(px.x,px.y);
    float ao=1.-smoothstep(0.,2.7,rim);
    float coping=lineAA(abs(rim-.31),.28,dx);
    float perimeter=lineAA(abs(rim-2.3),.63,dx);
    vec2 thermal=texture2D(uOffice,uv/3127.+.16*vBuilding.x).ba;
    // Reserve large installations for broad, low roofs. A narrow wing
    // does not have enough clear span for a panel bank or an atrium.
    float broad=smoothstep(54.,84.,max(vEdge.w,vEdge.z))*smoothstep(21.,38.,min(vEdge.w,vEdge.z))
      *(1.-smoothstep(32.,61.,vPos.y));
    // Terraces, pools and civic cupolas already occupy these roofs.
    float civic=step(22.5,vFrontage.x);
    broad*=1.-civic;
    // Rows of solar collector glass and light wells on wide podiums.
    float bank=stripe((uv.y+1.7)/17.,.57,px.y/17.)*stripe(uv.x/31.,.83,px.x/31.);
    bank*=smoothstep(3.,6.,rim)*broad*step(.69,vBuilding.x);
    float cell=max(stripe(uv.x*.53,.046,px.x*.53),stripe(uv.y*.95,.068,px.y*.95));
    float ridge=stripe(uv.y/3.4,.24,px.y/3.4);
    float roofWindow=stripe((uv.x+2.5)/35.,.067,px.x/35.)*
                     stripe(uv.y/19.,.5,px.y/19.)*broad*smoothstep(2.,5.,rim);
    #ifdef SUNLIT
      vec3 col=mix(vec3(.19,.236,.27),vec3(.50,.485,.44),vBuilding.x);
      col=mix(col,vec3(.57,.575,.543),.69*civic);
      col*=.47+.69*exposure+.10*light;
      vec3 glass=vec3(.054,.137,.219);
      vec3 atrium=vec3(.16,.29,.41);
    #else
      vec3 col=mix(vec3(.027,.046,.085),vec3(.092,.117,.154),vBuilding.x);
      col*=.56+.19*exposure+.64*light;
      vec3 glass=vec3(.008,.019,.053);
      vec3 atrium=vec3(.30,.164,.073);
    #endif
    col*=rough*(1.-.27*grout+.23*conduit)*(.74+.24*thermal.x+.36*thermal.y);
    // Use the actual roof triangle for pitched crowns. A constant up
    // normal made the inclined screen read like a flat concrete slab.
    vec3 face=normalize(cross(dFdx(vPos),dFdy(vPos)));
    col*=.68+.32*abs(face.y)-.21*face.x*sign(face.y);
    col=mix(col,col*(.32+.48*grille),shaft);
    col*=1.-.52*ao+.73*coping+.20*perimeter;
    glass*=1.-.53*ridge+.11*thermal.y;
    col=mix(col,glass+vec3(.036,.062,.086)*cell,bank);
    col=mix(col,atrium*(1.-.7*grille),roofWindow);
    #ifdef SUNLIT
      float garden=step(vBuilding.x,.16)*broad*smoothstep(2.,6.,rim);
      float canopy=texture2D(uOffice,uv*.0016+vBuilding.x).a;
      float promenade=stripe(uv.x/44.,.083,px.x/44.);
      vec3 green=mix(vec3(.021,.082,.067),vec3(.14,.235,.088),canopy);
      col=mix(col,mix(green,vec3(.37,.36,.31),promenade),garden*(1.-bank*.84));
      col*=mix(vec3(1.),vec3(.37,.52,.69),occlusion(vPos));
    #endif
    gl_FragColor=vec4(withFog(col),holoAlpha(.98,vPos.xz));
    #include <colorspace_fragment>
  }`;

export function architecture(common,uniforms,material,glazing) {
  const maps={uOffice:{value:officeMap()},uSkyline:{value:skylineMap()},weather:{value:weatherMap()},
    uGlazing:{value:glazing}};
  function create(name,fragment) {
    const dark=material(surface+fragment,{vertexShader:vertex,uniforms:maps});
    dark.name='Dusk '+name;
    // The native exporter expects the daylight mesh to carry vertex colors
    // and UVs. Retain that material and replace only its WebGL program.
    const day=new THREE.MeshStandardMaterial({vertexColors:true});
    day.name='Day '+name;
    day.customProgramCacheKey=()=>'skyport-'+name;
    day.onBeforeCompile=program=>{
      Object.assign(program.uniforms,uniforms,maps);
      program.vertexShader=vertex;
      program.fragmentShader='#define SUNLIT\n'+common+surface+fragment;
    };
    return {day,dark};
  }
  return {walls:create('windows',wall),roofs:create('roof',roof)};
}
