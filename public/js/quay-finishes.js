import * as T from 'three';
import { glaze } from './landmark-finishes.js';
import { bakeSun } from './sunlight.js';

// The west bank faces open water. Measure which walls and balconies can
// see that broad source of fill light. A local map resolves individual
// piers and column recesses that fall between pixels in the city sun map.
// The projected buffer is static, single-channel and shared by both draws.
const projection={west:-894,north:-385,width:628,x:-.93,z:-.45,maxY:68};

// Faces in this batch are independent flat triangles and quads. The
// shortest altitude estimates how much of the pixel a rail, louvre or
// window jamb can cover. Store it in 1/32 metre units, once per vertex.
function measureReveals(geometry){
  const p=geometry.attributes.position, idx=geometry.index.array;
  const width=new Uint8Array(p.count).fill(255);
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  for(let i=0;i<idx.length;i+=3){
    a.fromBufferAttribute(p,idx[i]);
    b.fromBufferAttribute(p,idx[i+1]).sub(a);
    c.fromBufferAttribute(p,idx[i+2]).sub(a);
    const longest=Math.max(b.length(),c.length(),b.distanceTo(c),.001);
    const size=Math.round(32*b.cross(c).length()/longest);
    for(let j=i;j<i+3;j++)width[idx[j]]=Math.min(width[idx[j]],size);
  }
  geometry.setAttribute('reveal',new T.BufferAttribute(width,1));
}

const materialDetail=/*glsl*/`
  uniform sampler2D uQuayGrain,uBayFill;
  uniform float uEvening,uQuayPx;
  varying float vReveal;
  float seam(float x,float width){
    float px=max(.001,fwidth(x));
    float coverage=clamp((.5*(width+px)-abs(fract(x+.5)-.5))/px,0.,min(1.,width/px));
    return mix(coverage,width,smoothstep(.17,.68,px));
  }
  float bayFill(vec3 p){
    vec2 uv=(p.xz+vec2(${projection.x},${projection.z})*p.y
             -vec2(${projection.west}.,${projection.north}.))/${projection.width}.;
    float edge=min(min(uv.x,uv.y),1.-max(uv.x,uv.y));
    float delta=texture2D(uBayFill,uv).r*${projection.maxY}.-p.y;
    return 1.-smoothstep(.19,2.24,delta)*smoothstep(0.,.02,edge);
  }
`;

const relief=/*glsl*/`
  vec3 pos=cameraPosition-vViewPosition*mat3(viewMatrix);
  vec3 wn=inverseTransformDirection(normal,viewMatrix);
  float fill=bayFill(pos+wn*.21);
  float wash=max(0.,dot(wn,normalize(vec3(1.,.94,.45))));
  float wet=smoothstep(0.,1.85,pos.y);
  float upright=1.-abs(wn.y);
  float qx=dot(pos.xz,vec2(.99871,.05078));
  float qz=dot(pos.xz,vec2(-.05078,.99871));
  vec2 local=vec2(qx+655.135,qz-123.247);
  float hotel=step(abs(local.x),33.5)*step(abs(local.y),22.);
  // The Customs House shares the hotel's quay axis. Confine the warm light
  // to its two wings and the deck, leaving a dark gap in the centre.
  vec2 berth=local+vec2(7.66,-73.39);
  float wing=max(step(abs(berth.x-24.43),6.4),step(abs(berth.x+17.36),5.6));
  float customs=step(abs(berth.x),35.6)*step(pos.y,20.6)*
    max(step(abs(berth.y),16.1),wing*step(abs(berth.y+22.),16.));
  vec2 q=abs(wn.x)>.7?vec2(qz,pos.y):vec2(qx,pos.y);
  if(abs(wn.y)>.7)q=vec2(qx,qz);
  vec4 fine=texture2D(uQuayGrain,q*.106);
  vec4 grain=texture2D(uQuayGrain,q*.035);
  vec4 drift=texture2D(uQuayGrain,q*.012);
  vec3 pigment=vColor.rgb;
  float warm=step(pigment.g*1.65,pigment.r);
`;
const masonry=/*glsl*/`
  float joints=max(seam(q.y*1.59,.049),seam(q.x*.83+floor(q.y*1.59)*.5,.038));
  float tile=max(seam(q.x*4.1,.184),seam(q.y*3.4,.15));
  float roof=warm*step(.35,abs(wn.y))*step(.21,pigment.r);
  float detail=mix(1.-.14*joints,.79-.25*tile,roof);
  detail*=(.68+.18*drift.r+.26*fine.g+.2*grain.r+.08*fine.b);
  // Continuous coverage for the glasshouse ribs. A separate set of thin
  // polygons turned into white and black sparks from across the bay.
  float canopy=hotel*step(29.9,pos.y)*step(.92,abs(wn.y));
  float rib=max(seam((abs(local.x)-23.43)/2.26,.069),seam((local.y+18.7)/3.2,.055));
  detail*=1.-canopy*(.126+.46*rib);
  float under=smoothstep(-.96,.3,wn.y);
  vec3 daylight=outgoingLight*mix(vec3(.61,.62,.63),vec3(.91,.92,.89),fill);
  daylight+=pigment*vec3(.49,.432,.378)*wash*fill*under;
  daylight*=mix(.68,1.,fill)*(.64+.36*wet)*(.54+.46*under);
  // The Fullerton's upper roof is a darker terracotta than Clifford Pier.
  vec3 clay=mix(vec3(1.46,3.08,4.44),vec3(1.17,1.84,2.03),step(pos.z,-166.));
  daylight*=mix(vec3(1.),clay*(.84+.35*drift.g),roof);
  daylight*=1.-.29*step(53.,pos.y);
  // Uplights on the east colonnade and the white arcade over the water.
  float heritage=step(pos.z,-166.)*step(pos.x,-678.)*step(pos.y,48.);
  float arcade=step(abs(qz-41.4),14.)*step(pos.x,-605.)*step(pos.y,13.);
  float flutes=.44+.56*cos((pos.z+246.)*1.17);
  float lamp=.15+.82*flutes*flutes;
  vec3 evening=outgoingLight*(.57+.55*fill);
  float terrace=hotel*step(25.8,pos.y);
  evening+=pigment*vec3(.46,.295,.18)*terrace*(.47+.87*grain.r);
  // The white lookout is floodlit. On the boardwalk the broad pools
  // under the awnings remain visible when individual lamps are subpixel.
  float canopyLight=.5+.5*cos(.996*qx+1.038*qz);
  canopyLight=.29+.71*canopyLight*canopyLight;
  float deck=max(customs,step(abs(local.x+4.),26.3)*step(abs(local.y-25.8),4.3));
  vec3 warmPool=vec3(1.,.57,.264)*canopyLight;
  float downwash=1.-.67*(1.-upright)*smoothstep(4.,6.,pos.y);
  evening+=pigment*deck*wet*downwash*(vec3(.36,.265,.21)+warmPool*(.12+.74*upright+.41*(1.-smoothstep(2.,5.,pos.y))));
  // The walls on the end of the hotel are deep returns. Light from each
  // room falls across its timber reveal and onto the underside of the slab.
  float balcony=hotel*step(2.24,pos.y)*step(pos.y,24.1)*step(27.56,local.x);
  vec2 bay=vec2((local.y+20.6)/5.15,(pos.y-2.2)/3.65);
  float interior=textureGrad(uQuayGrain,(floor(bay+vec2(.01,0.))+vec2(119.5,44.5))/256.,
                    dFdx(bay)/236.,dFdy(bay)/236.).b;
  float washWall=.36+.64*smoothstep(0.,.79,fract(bay.y));
  float downlight=seam(bay.x,.082)*(.43+.57*washWall);
  float suiteLamp=.006+.2*smoothstep(.52,.93,interior);
  vec3 lightTone=vec3(1.,.405,.117)*(.62+.68*grain.r);
  evening+=lightTone*balcony*(suiteLamp*washWall+.074*downlight);
  evening+=pigment*vec3(.99,.396,.156)*hotel*upright*(.026+.12*fine.g);
  daylight*=1.-.14*balcony*upright;
  daylight*=1.+.14*hotel;
  evening+=pigment*vec3(1.,.479,.16)*(.23+.72*lamp)*max(heritage,arcade)*(.32+.68*upright);
  outgoingLight=mix(daylight,evening,uEvening)*detail;
`;
const glazing=/*glsl*/`
  // Align the window grid and the interior light with the physical bays.
  float endWall=step(.7,abs(wn.x));
  vec2 grid=vec2(q.x/1.64,pos.y/3.83);
  float rooms=hotel*step(2.1,pos.y)*step(pos.y,24.18);
  float opening=mix((local.x+28.65)/5.25,(local.y+20.6)/5.15,endWall);
  grid=mix(grid,vec2(3.*opening,(pos.y-2.2)/3.65),rooms);
  float jamb=seam(grid.x,.046),sill=seam(grid.y,.065);
  float vertical=seam(grid.x*2.,.025);
  float filterWidth=max(fwidth(grid.x),fwidth(grid.y));
  float readable=1.-smoothstep(.085,.72,filterWidth);
  vec4 suite=textureGrad(uQuayGrain,(floor(grid)+.5)/256.,
    dFdx(grid)/191.,dFdy(grid)/191.);
  float blind=smoothstep(1.-.68*suite.a,1.06-.68*suite.a,fract(grid.y))*readable;
  float frame=max(jamb,max(sill,vertical*.55));
  vec3 glassTone=mix(vec3(.013,.055,.072),pigment,.62);
  vec3 dayGlass=outgoingLight*vec3(.46,.56,.51)+glassTone*(.16+suite.g*.5);
  dayGlass*=.56+.44*fill;
  dayGlass*=.39+.36*grain.g+.69*suite.b;
  dayGlass+=vec3(.168,.155,.135)*blind*fill;
  float balconies=rooms*max(endWall,step(13.,pos.y)*step(abs(local.x+5.),23.6));
  float railing=balconies*seam(grid.y-.17,.34);
  vec2 leases=vec2(mix(grid.x*.37,opening,rooms),grid.y);
  vec4 room=textureGrad(uQuayGrain,(floor(leases)+vec2(119.5,44.5))/256.,
                dFdx(leases)/236.,dFdy(leases)/236.);
  float presence=smoothstep(.39+.13*rooms,.89,room.b)*(.83+.21*suite.a);
  float glow=seam(grid.y-.787,.108)+.28*seam(grid.y-.49,.225);
  vec3 nightGlass=outgoingLight*.39+glassTone*.21;
  vec3 bulb=mix(vec3(1.,.476,.165),vec3(.68,.756,.772),smoothstep(.47,.97,room.g));
  float lamp=(.123+.56*glow+.21*blind)*presence*(.48+.77*grain.g)*(.67+.33*fill);
  float dining=rooms*(1.-endWall)*step(pos.y,9.5);
  float curtain=max(seam(grid.x/3.,.17),.32*vertical);
  lamp+=rooms*(.2*presence+.028*blind)*(1.-curtain*.72);
  // Tall restaurant windows face the quay. Give them a bright ceiling,
  // pools of light at table level and cool, dark panes between the bays.
  float pendant=seam(grid.x/3.-.47,.13)*seam(grid.y-.69,.17);
  float restaurant=max(dining,customs*step(pos.y,8.6));
  lamp*=1.-.54*rooms;
  nightGlass+=bulb*lamp*(1.-.9*railing);
  nightGlass+=vec3(1.,.434,.126)*restaurant*(.08+.46*glow+1.82*pendant)*
    (.42+.9*room.b+.6*suite.b);
  dayGlass*=vec3(.94,1.06,1.18)*(.91+.14*room.g);
  nightGlass+=vec3(.017,.117,.182)*hotel*(.012+.22*railing+.32*step(25.9,pos.y));
  nightGlass+=vec3(1.,.375,.083)*(.06+.79*presence)*seam(grid.y-.89,.083)*balconies;
  nightGlass+=vec3(.673,.319,.099)*customs*step(15.,pos.y)*(.23+.94*glow);
  dayGlass*=1.-.07*rooms;
  // The curtain wall catches the sky at grazing angles. Vary the return
  // from panel to panel so it breaks up gradually at the corners.
  float edgeLight=1.-clamp(abs(dot(normalize(vViewPosition),normal)),0.,1.);
  dayGlass+=vec3(.04,.109,.145)*edgeLight*edgeLight*(.46+.94*suite.g)*fill;
  dayGlass+=vec3(.017,.078,.156)*(.27*railing+hotel*step(24.1,pos.y));
  dayGlass+=rooms*vec3(.11,.104,.08)*max(0.,suite.b-.64)*(1.-curtain);
  vec3 accent=mix(vec3(.24,.29,.27)*(.37+.76*fill),vec3(.07,.069,.071),uEvening);
  outgoingLight=mix(mix(dayGlass,nightGlass,uEvening),accent,frame*upright*.79);
  // Both water levels of the Lantern pool share the glazing draw. Give
  // them a turquoise mosaic floor visible below the reflected sky.
  float pool=step(.92,abs(wn.y))*step(.34,pigment.g)*step(pos.y,27.1)*step(26.6,pos.y);
  float mosaic=max(seam(qx*3.8,.066),seam(qz*3.8,.066));
  vec3 aqua=mix(vec3(.004,.199,.296),vec3(.036,.61,.77),fine.r);
  aqua*=.78+.48*fine.g+.17*fine.b-.19*mosaic;
  float spill=seam((qx+655.135)/4.,.12);
  vec3 poolLight=vec3(.097,.498,.768)*exp(-abs(local.y+8.34)*.59)*(.39+spill);
  outgoingLight=mix(outgoingLight,mix(aqua,aqua*vec3(.41,.72,.98)+poolLight,uEvening),pool);
`;

const integrate=/*glsl*/`
  // Integrate unresolved details against the local stone or glass tone.
  // Their geometry stays in place at every scale, including during turns.
  float pxPerM=gl_FragCoord.w*uQuayPx;
  float cosView=clamp(abs(dot(normal,normalize(vViewPosition))),.14,1.);
  float narrow=1.-smoothstep(.31,2.02,vReveal*pxPerM*cosView);
  float distant=1.-smoothstep(.58,3.41,pxPerM);
  float highRise=smoothstep(43.,54.,pos.y);
  float historic=step(pos.z,-163.)*step(pos.x,-678.)*(1.-highRise);
  vec3 nearby=mix(vec3(.092,.123,.132),vec3(.28,.294,.292),historic);
  nearby=mix(nearby,vec3(.079,.098,.113),highRise);
  vec3 background=mix(nearby,vec3(.058,.046,.045),uEvening);
  // A 9 cm handrail can be subpixel even when its floor fills the screen.
  // Use its own projected width before applying any distance fade.
  float coverage=(.8+.11*distant)*narrow;
  coverage+=.16*distant*(1.-highRise)*(1.-narrow);
  outgoingLight=mix(outgoingLight,background,coverage);
`;

function revealVertex(program){
  program.vertexShader='attribute float reveal; varying float vReveal;\n'+
    program.vertexShader.replace('#include <begin_vertex>','vReveal=reveal/32.;\n#include <begin_vertex>');
}

export function filterFixtures(lamps,px){
  // A line of bright LEDs on a railing can be well below one pixel.
  // Keep the broad halo and water glint independent of the fixture area.
  measureReveals(lamps.geometry);
  lamps.material.customProgramCacheKey=()=>'quay-lights';
  lamps.material.onBeforeCompile=program=>{
    program.uniforms.uQuayPx=px;
    revealVertex(program);
    program.fragmentShader='uniform float uQuayPx; varying float vReveal;\n'+
      program.fragmentShader.replace('#include <opaque_fragment>',`
        float diameter=vReveal*gl_FragCoord.w*uQuayPx;
        float energy=.091+.909*smoothstep(.12,1.44,diameter);
        outgoingLight=mix(vec3(.032,.034,.039),outgoingLight,energy);
        #include <opaque_fragment>`);
  };
}

export function quayFinishes(stone,glass,lamps,grain,dusk,px){
  const light=bakeSun([stone,glass],1024,projection);
  light.name='Collyer Quay · bay fill';
  filterFixtures(lamps,px);
  glaze(glass.material,dusk);
  for(const mesh of [stone,glass]){
    measureReveals(mesh.geometry);
    const mat=mesh.material;
    const original=mat.onBeforeCompile;
    mat.customProgramCacheKey=()=>mesh===stone?'quay-stone':'quay-glass';
    mat.onBeforeCompile=(program,renderer)=>{
      original.call(mat,program,renderer);
      Object.assign(program.uniforms,{uBayFill:{value:light},uQuayGrain:grain,uEvening:dusk,uQuayPx:px});
      revealVertex(program);
      program.fragmentShader=materialDetail+program.fragmentShader.replace(
        '#include <opaque_fragment>',relief+(mesh===stone?masonry:glazing)+integrate+'\n#include <opaque_fragment>');
    };
  }
}
