// Static ground light field. The same texels shade sidewalks, tarmac and grass.
// World X runs to the east, Z to the south. No shadow pass is needed on mobile.
import * as T from 'three';
import {streetFinish} from './civic.js';

function image(bytes,w,h,repeat=false) {
  const map=new T.DataTexture(bytes,w,h);
  if(repeat) map.wrapS=map.wrapT=T.RepeatWrapping;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.magFilter=T.LinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return map;
}

// One texture for the fine irregularities of asphalt, stone and foliage. Use
// prefiltered layers to keep the grains from twinkling during a banking turn.
function grainMap() {
  const w=256, out=new Uint8Array(w*w*4);
  let seed=0x1bde3;
  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  const layer=new Float32Array(w*w);
  for(let i=0;i<layer.length;i++) layer[i]=random();
  const sample=(x,y)=>layer[(x&255)+((y&255)<<8)];
  for(let y=0;y<w;y++) for(let x=0;x<w;x++){
    const i=(x+y*w)*4;
    // Tileable bilinear value noise at 2-, 4- and 16-texel wavelengths.
    // Wrap each source cell to the wavelength's power-of-two period.
    const value=(period,ox,oy)=>{
      const a=x/period,b=y/period, j=Math.floor(a),k=Math.floor(b);
      const u=a-j,v=b-k,size=w/period;
      const at=(i,l)=>sample((i%size)+ox,(l%size)+oy);
      return (1-v)*((1-u)*at(j,k)+u*at(j+1,k))+v*((1-u)*at(j,k+1)+u*at(j+1,k+1));
    };
    const low=value(16,113,145), medium=value(4,75,49), high=value(2,0,97);
    out[i]=255*(.56*low+.29*medium+.15*high);
    out[i+1]=255*(.52*medium+.24*high+.24*random());
    out[i+2]=255*random();
    out[i+3]=255*(.5*high+.5*random());
  }
  return image(out,w,w,true);
}

export function terrainLight(bounds) {
  const [x0,y0,x1,y1]=bounds;
  const w=1024, h=912, sx=w/(x1-x0), sz=h/(y1-y0);
  const bytes=new Uint8Array(w*h*4);
  const texture=image(bytes,w,h);
  const uniforms={uDistrict:{value:texture},uAggregate:{value:grainMap()},
    uGrove:{value:image(Uint8Array.of(255,0,0,0),1,1)}};
  // RGBA = projected shade, lamp irradiance, canopy contact, vegetation cover.
  function stamp(x,z,radius,channel,intensity,lateralX=0,lateralZ=0) {
    const cx=(x-x0)*sx-.5, cy=(z+y1)*sz-.5, rx=radius*sx, ry=radius*sz;
    for(let j=Math.max(0,Math.floor(cy-ry));j<=Math.min(h-1,cy+ry);j++) {
      const y=(j-cy)/ry;
      const y2=y*y;
      for(let i=Math.max(0,Math.floor(cx-rx));i<=Math.min(w-1,cx+rx);i++) {
        const dx=(i-cx)/rx;
        const a=1-y2-dx*dx-(dx*lateralX+y*lateralZ)**2;
        if(a<=0)continue;
        const k=4*(i+j*w)+channel;
        bytes[k]=Math.max(bytes[k],intensity*a*a);
      }
    }
  }
  function tree(x,z,r,height) {
    stamp(x,z,r*1.45+2,2,220);
    stamp(x+height*.89,z+height*.55,r*1.55+1.2,0,187);
    stamp(x,z,r*1.44+1.4,3,224);
  }
  function lamp(x,z,r=13,gain=170,lx=0,lz=0) { stamp(x,z,r,1,gain,lx,lz); }

  // Propagate the skyline height away from the western sun. Bilinear
  // advection makes the penumbra grow gently with distance from its caster.
  function project(field) {
    const column=new Float32Array(h), last=new Float32Array(h);
    const north=.62*sz/sx;
    const fall=.73/sx;
    const open=new Uint8Array(w*h);
    for(let x=0;x<w;x++) {
      const wx=x0+(x+.5)/sx;
      for(let y=0;y<h;y++){
        const projected=(1-north)*last[y]+north*(y?last[y-1]:0)-fall;
        const height=field.at(wx,-y1+(y+.5)/sz);
        open[x+y*w]=height>0?0:96;
        column[y]=Math.max(height,projected);
        const k=(x+y*w)*4;
        bytes[k]=Math.max(bytes[k],210*Math.min(1,Math.max(0,projected)/13));
      }
      last.set(column);
    }
    // A chamfer distance map identifies the open parcels beyond the
    // commercial core. Keep paving next to buildings and on all road edges.
    for(let i=w+1;i<open.length;i++){
      open[i]=Math.min(open[i],open[i-1]+3,open[i-w]+3,open[i-1-w]+4,open[i+1-w]+4);
    }
    for(let i=open.length-w-2;i>=0;i--){
      const d=open[i]=Math.min(open[i],open[i+1]+3,open[i+w]+3,open[i+1+w]+4,open[i-1+w]+4);
      const x=x0+(i%w)/sx,z=-y1+Math.floor(i/w)/sz;
      const threshold=x+z*.62>510||z>482||x>700?18:44;
      const cover=Math.min(110,Math.max(0,(d-threshold)*4));
      bytes[4*i+3]=Math.max(bytes[4*i+3],cover);
    }
  }

  function finish(group,field) {
    const lamps=group.getObjectByName('quayLights')?.geometry.attributes.position;
    if(lamps)for(let n=0;n+23<lamps.count;n+=24){
      let x=0,y=0,z=0;
      for(let i=n;i<n+24;i++){x+=lamps.getX(i);y+=lamps.getY(i);z+=lamps.getZ(i)}
      if(y/24>4&&y/24<6)lamp(x/24,z/24,16,246);
    }
    project(field);
    texture.needsUpdate=true;
  }
  return {uniforms,tree,lamp,finish};
}

// SceneKit's export pass reads the original MeshStandardMaterial colours.
// The web daylight pass uses the same ground detail as the twilight pass.
export function daylightSurface(standard,twilight,id) {
  standard.customProgramCacheKey=()=> 'skyport-'+id+'-day-1';
  standard.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,twilight.uniforms,{uDay:{value:1}});
    shader.vertexShader=twilight.vertexShader;
    shader.fragmentShader=twilight.fragmentShader;
  };
}

export const detail=/*glsl*/`
  uniform sampler2D uDistrict;
  uniform sampler2D uShore;
  uniform sampler2D uAggregate;
  uniform float uDay;
  float band(float d,float width,float aa){
    // Analytic coverage for narrow stripes viewed at a grazing angle.
    float e=max(.002,aa*.65);
    return (1.-smoothstep(max(0.,width-e),width+e,abs(d)))*min(1.,width/e);
  }
  float repeatDistance(float position,float spacing){
    return (fract(position/spacing+.5)-.5)*spacing;
  }

  // Staggered path lanterns. The first lobe is the warm wash on the paving,
  // the second the small glass cap with analytic subpixel coverage.
  float lantern(float side,float along,float aa){
    float dist=length(vec2(side,repeatDistance(along,24.)));
    float wash=max(0.,1.-dist/9.);
    return .24*wash*wash+1.45*band(dist,.38,aa);
  }
  vec3 trails(vec3 base,vec2 p,float grain,float garden){
    vec2 q=mat2(.89,.456,-.456,.89)*p;
    vec2 path=q+(sin(q.yx*.018)*26.+sin(q.yx*.042)*6.)*mix(.27,1.,garden);
    vec2 aa=max(fwidth(path),vec2(.01));
    float sx=mix(198.,128.,garden), sy=mix(238.,157.,garden);
    vec2 d=vec2(repeatDistance(path.x,sx),repeatDistance(path.y,sy));
    float edge=min(abs(d.x)-1.85,abs(d.y)-1.45);
    float footprint=max(aa.x,aa.y);
    float lane=max(band(d.x,1.85,aa.x),band(d.y,1.45,aa.y));
    float trim=band(edge-.29,.25,footprint);
    float glow=lantern(d.x-2.6,q.y,footprint)+lantern(d.y+2.25,q.x,footprint);
    float zones=texture2D(uAggregate,p/448.).r;
    // Narrow hedges and groups of flowering shrubs parallel the walks.
    float bed=band(edge-2.6,1.8,footprint)*smoothstep(.39,.54,zones);
    float blossom=smoothstep(.59,.77,grain-.39)*smoothstep(.52,.68,zones);
    vec3 hedge=mix(vec3(.022,.126,.057),vec3(.34,.084,.095),blossom);
    vec3 stone=mix(vec3(.058,.063,.070),vec3(.49,.432,.345),uDay);
    vec3 colour=mix(base,hedge*grain*(.51+.49*uDay),bed);
    colour=mix(colour,stone*grain,lane);
    colour=mix(colour,stone*1.41,trim);
    colour+=vec3(.88,.406,.097)*glow*(1.-uDay);
    // Surveyed pedestrian links replace synthetic trails on the north shore.
    float mapped=(1.-smoothstep(-456.,-338.,p.y))*(1.-smoothstep(686.,764.,p.x))*smoothstep(-1540.,-1480.,p.x);
    return mix(colour,base,mapped);
  }
`;

export const pavement=detail+streetFinish+/*glsl*/`
  // An oval arrival drive on the clear apron beside the first hotel tower.
  // The central reflecting basin sits between two pairs of royal palms.
  vec3 hotelCourt(vec2 p,vec3 ground,float grain,vec4 lighting){
    vec2 q=mat2(.8944,-.4472,.4472,.8944)*(p-vec2(135.,146.));
    float aa=max(.01,max(fwidth(q.x),fwidth(q.y)));
    float r=length(vec2(q.x,max(abs(q.y)-15.,0.)));
    if(r>42.)return ground;
    float apron=1.-smoothstep(28.,41.,r);
    float pavers=max(band(repeatDistance(q.x,2.4),.04,aa),band(repeatDistance(q.y,1.2),.04,aa));
    float joints=band(repeatDistance(q.y,7.2),.24,aa);
    vec3 granite=mix(vec3(.041,.047,.056),vec3(.474,.435,.372),uDay);
    ground=mix(ground,granite*grain*(1.-.32*pavers+.17*joints),apron);
    float lobby=lantern(1.18*(q.x+17.),q.y*2.,aa);
    ground+=vec3(.82,.42,.14)*(1.-uDay)*lobby*apron;
    float daylight=uDay;
    vec3 drive=mix(vec3(.038,.049,.067),vec3(.125,.151,.155),daylight);
    vec3 stone=mix(vec3(.218,.164,.112),vec3(.581,.523,.441),daylight);
    float island=1.-smoothstep(6.5,7.2,r);
    vec3 garden=mix(vec3(.012,.076,.05),vec3(.064,.206,.089),daylight);
    vec3 colour=mix(drive,garden,island);
    float kerb=max(band(r-7.2,.49,aa),band(r-14.,.52,aa));
    colour=mix(colour,stone,kerb);
    float markings=band(r-10.5,.12,aa)*band(repeatDistance(q.y,5.2),1.1,aa);
    colour+=vec3(.42,.44,.4)*markings*(1.-smoothstep(14.7,15.,abs(q.y)));
    float pool=length(vec2(q.x,max(abs(q.y)-7.,0.)));
    float ripple=.69+.063*sin(pool*5.+uTime*1.35)+.12*sin(q.x*3.+q.y*1.6-uTime*.83);
    vec3 blue=mix(vec3(.014,.26,.34),vec3(.046,.251,.302),daylight);
    colour=mix(colour,blue*ripple,1.-smoothstep(3.64,4.01,pool));
    colour=mix(colour,stone,band(pool-4.14,.44,aa));
    float glow=band(r-7.6,.22,aa)+band(r-14.2,.2,aa)+band(pool-3.51,.18,aa);
    float bollards=band(length(abs(q)-vec2(4.3,15.))-1.7,.19,aa);
    colour+=(1.-daylight)*vec3(.945,.45,.098)*(.26*glow+.22*bollards);
    colour*=grain*(1.-.58*lighting.b);
    colour=mix(colour,ground,smoothstep(14.4,15.,r));
    // Two approach spurs meet the kerb lane. Keep the entrance open.
    float apronY=abs(q.y)-17.-.21*(q.x-14.);
    float roadCentre=mix(22.,28.,step(0.,q.y));
    float spur=smoothstep(8.8,12.,q.x)*(1.-smoothstep(roadCentre-1.,roadCentre+1.,q.x));
    float curb=band(abs(apronY)-3.95,.31,aa);
    vec3 entry=mix(drive*grain,stone,curb);
    entry+=vec3(.27,.114,.04)*(1.-daylight)*curb;
    colour=mix(colour,entry,spur*band(apronY,4.31,aa));
    return colour;
  }

  void main() {
    vec2 p=vPos.xz, uv=(p-uBounds.xy)/(uBounds.zw-uBounds.xy);
    vec2 city=surfaceLight(p);
    vec4 local=texture2D(uDistrict,uv);
    float shore=texture2D(uShore,uv).r;
    float quay=smoothstep(.55,.86,shore);
    vec3 mineral=texture2D(uAggregate,p/45.7).rgb;
    vec2 strata=texture2D(uAggregate,p/322.).rg;
    float mottling=.72+.29*strata.x+.19*mineral.r+.06*mineral.b;
    // Warm stone paving at the bay, larger expansion bays in the city.
    vec2 q=mat2(.837,.547,-.547,.837)*p;
    vec2 pitch=mix(vec2(4.8,4.8),vec2(1.6,.8),step(.5,quay));
    vec2 tile=q/pitch;
    tile.x+=.5*mod(floor(tile.y),2.);
    vec2 seam=abs(fract(tile+.5)-.5)*pitch;
    vec2 footprint=max(fwidth(q),vec2(.01));
    float visDetail=1.-smoothstep(.15,1.15,max(footprint.x,footprint.y)/pitch.y);
    float joints=max(band(seam.x,.024,footprint.x),band(seam.y,.024,footprint.y));
    float joint=visDetail*(.48*joints+.14*hash(floor(tile)));
    float bed=smoothstep(.43,.73,local.a)*(1.-.85*quay);
    float meadow=smoothstep(.066,.419,local.a+.072*(strata.x-.5));
    meadow*=(1.-smoothstep(.015,.25,city.r))*(1.-quay);
    float district=smoothstep(.2,.83,strata.r+.23*strata.g);
    vec3 day=mix(vec3(.32,.34,.315),vec3(.486,.456,.386),district);
    vec3 late=mix(vec3(.019,.032,.055),vec3(.039,.053,.073),district);
    day=mix(day,vec3(.635,.568,.473),quay);
    late=mix(late,vec3(.062,.066,.077),quay);
    vec3 colour=mix(late,day,uDay)*(mottling-joint);
    float cover=clamp(strata.x*1.7+.3*strata.y+.16*mineral.r-.59,0.,1.);
    float cut=sin(q.y*.48)*.046;
    vec3 grass=mix(vec3(.008,.034,.036),vec3(.039,.091,.045),cover);
    grass=mix(grass,mix(vec3(.045,.12,.074),vec3(.205,.321,.133),cover),uDay);
    grass=trails(grass*(mottling+cut),p,mottling,0.);
    colour=mix(colour,grass,meadow);
    colour=mix(colour,mix(vec3(.008,.045,.032),vec3(.075,.153,.067),uDay),bed);
    colour=streets(colour,p,mottling);
    vec3 shade=mix(vec3(.50,.62,.79),vec3(.32,.47,.63),uDay);
    float eclipse=mix(local.r,max(local.r*.46,occlusion(vPos)),uDay);
    colour*=mix(vec3(1.),shade,eclipse)*(1.-.52*city.g)*(1.-.73*local.b);
    float reflected=pow(max(0.,dot(normalize(cameraPosition-vPos),normalize(vec3(1.,.19,.62)))),9.);
    colour+=vec3(.09,.042,.017)*reflected*(1.-local.r)*(.35+mineral.g);
    colour+=vec3(.42,.172,.047)*(1.-uDay)*(.55*city.r*city.r+local.g)*(.84+.16*mineral.r);
    // Inlaid aggregate and a thin brass edge along the wider quays.
    float inset=band(shore*40.-31.,.28,40.*fwidth(shore));
    colour=mix(colour,mix(vec3(.261,.143,.051),vec3(.387,.313,.18),uDay),inset*.67);
    colour=hotelCourt(p,colour,mottling,local);
    gl_FragColor=vec4(withFog(colour),mix(holoAlpha(.56+.25*city.r,p),1.,uDay));
    #include <colorspace_fragment>
  }`;

export const gardens=detail+streetFinish+/*glsl*/`
  uniform sampler2D uGrove;
  void main() {
    vec2 p=vPos.xz,uv=(p-uBounds.xy)/(uBounds.zw-uBounds.xy);
    vec2 light=surfaceLight(p);
    vec4 local=texture2D(uDistrict,uv);
    vec4 edge=texture2D(uShore,uv);
    vec3 blades=texture2D(uAggregate,p/29.).rgb;
    vec2 sward=texture2D(uAggregate,p/254.).rg;
    vec2 grove=texture2D(uAggregate,p/726.).rg;
    float field=clamp(.92*grove.r+.42*sward.g+.34*sward.r-.34,0.,1.);
    float grain=.62+.47*blades.r+.19*blades.g+.11*blades.b;
    vec3 late=mix(vec3(.004,.032,.029),vec3(.029,.101,.048),field);
    vec3 day=mix(vec3(.013,.104,.063),vec3(.226,.424,.096),field);
    vec3 colour=mix(late,day,uDay)*grain;
    colour=trails(colour,p,grain,1.);
    // An elliptical planted terrace around the Supertree Grove.
    vec2 groveCentre=(p-vec2(490.,215.))*vec2(.83,1.16);
    float r=length(groveCentre);
    float radial=max(fwidth(r),.02);
    float ring=band(r-94.,2.31,radial);
    float border=band(r-88.,2.95,radial)+band(r-101.,2.65,radial);
    vec3 shrub=mix(vec3(.018,.093,.038),vec3(.401,.078,.082),smoothstep(.52,.73,sward.r)*smoothstep(.81,1.25,grain));
    shrub*=mix(.36,1.,uDay)*grain;
    colour=mix(colour,shrub,min(1.,border));
    vec3 pathStone=mix(vec3(.092,.082,.072),vec3(.54,.455,.35),uDay);
    colour=mix(colour,pathStone*grain,max(ring,smoothstep(.61,.86,edge.r)));
    float angle=atan(groveCentre.y,groveCentre.x);
    float glow=lantern(r-96.5,angle*95.493,radial);
    colour+=vec3(.965,.44,.122)*glow*(1.-uDay);
    // Beds share their boundary with the actual planting above the ground.
    // Separate the mossy understorey from bands of blossom and limestone.
    vec4 garden=texture2D(uGrove,(p-vec2(346.,76.))/288.);
    float dist=mix(garden.r*24.-8.,16.,smoothstep(.76,.91,edge.r));
    float aa=max(.03,max(fwidth(dist),.55*max(fwidth(p.x),fwidth(p.y))));
    vec2 paving=mat2(.89,.456,-.456,.89)*p;
    float grout=max(band(repeatDistance(paving.x,1.5),.039,aa),
                    band(repeatDistance(paving.y,.75),.034,aa));
    float inner=1.-smoothstep(5.,8.,dist);
    vec3 terrace=mix(vec3(.114,.092,.081),vec3(.52,.442,.351),uDay);
    vec3 marble=mix(vec3(.173,.133,.104),vec3(.7,.646,.523),uDay);
    vec3 cap=mix(terrace,marble,band(dist-3.,.15,aa))*grain*(1.-.27*grout);
    colour=mix(colour,cap,max(inner,ring*.6));
    vec3 under=mix(vec3(.008,.039,.024),vec3(.046,.159,.051),uDay)*grain;
    vec3 petals=mix(vec3(.56,.079,.239),vec3(.88,.353,.056),garden.g);
    float bloom=band(dist+1.63,1.24,aa)*smoothstep(.21,.78,blades.r);
    under=mix(under,petals*(.15+uDay*.47)*grain,bloom);
    colour=mix(colour,under,1.-smoothstep(-.29,.1,dist));
    colour=mix(colour,marble,band(dist,.235,aa));
    colour=streets(colour,p,grain);
    float eclipse=mix(local.r,max(local.r*.49,occlusion(vPos)),uDay);
    colour*=mix(vec3(1.),vec3(.39,.53,.65),eclipse)*(1.-.68*local.b)*(1.-.44*light.g);
    colour+=vec3(.21,.103,.035)*garden.a*(1.-uDay);
    colour+=vec3(.395,.165,.038)*(local.g+.33*light.r*light.r)*(1.-uDay);
    float alpha=mix(holoAlpha(.72,p)*(1.-smoothstep(.23,.65,edge.a)),1.,uDay);
    gl_FragColor=vec4(withFog(colour),alpha);
    #include <colorspace_fragment>
  }`;
