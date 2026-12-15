// Survey coordinates are local metres, east and south. Keep the base city's
// east/north arrays immutable, as they are also used by the race controller.
import * as T from 'three';
import {drives,walks,lawns,fields,trees,rows} from './civic-plan.js';

const survey=drives.map(([w,...p])=>({w,p:p.map((v,i)=>i%2?-v:v),local:true}));
const pitch=fields[0];
const east=pitch.filter((_,i)=>i%2===0),south=pitch.filter((_,i)=>i%2===1);
const westEdge=Math.min(...east),eastEdge=Math.max(...east);
const northEdge=Math.min(...south),southEdge=Math.max(...south);

export function streetNetwork(data){
  // Paint the small drives first so turning areas don't erase arterial lanes.
  if(data.meta.origin?.lon!==103.8595)return data.roads;
  return survey.concat(data.roads);
}

export function contains(x,z,p){
  let within=false;
  for(let i=0,j=p.length-2;i<p.length;j=i,i+=2){
    if((p[i+1]>z)!==(p[j+1]>z)&&x<(p[j]-p[i])*(z-p[i+1])/(p[j+1]-p[i+1])+p[i])within=!within;
  }
  return within;
}

export const onPadang=(x,z)=>x>=westEdge&&x<=eastEdge&&z>=northEdge&&z<=southEdge&&contains(x,z,pitch);

// One mipmapped, metre-scale coverage texture. Roads retain their geometry
// and lane shaders. Using a mask for the bordering pavement, verges, lawns
// and footways keeps overlapping strips from fighting for depth at altitude.
export function publicRealm(roads){
  const canvas=document.createElement('canvas');
  canvas.width=2304;canvas.height=1120;
  const c=canvas.getContext('2d');
  c.fillStyle='#000';c.fillRect(0,0,canvas.width,canvas.height);
  c.translate(1540,1382);
  c.lineCap='round';c.lineJoin='round';
  function trace(p,sign=1){
    c.moveTo(p[0],sign*p[1]);
    for(let i=2;i<p.length;i+=2)c.lineTo(p[i],sign*p[i+1]);
  }
  function lawn(p,colour){
    c.fillStyle=colour;c.beginPath();trace(p);c.closePath();c.fill();
  }
  for(const p of lawns)lawn(p,'#00dc00');
  // Cathedral Close, the Victoria Theatre gardens and the banks of the canal.
  lawn([-895,-946,-858,-1009,-751,-957,-785,-872,-812,-834,-852,-858],'#00ce00');
  lawn([-940,-469,-867,-575,-813,-541,-789,-514,-825,-431,-878,-399],'#00c400');
  for(const [border,colour] of [[10,'#009500'],[4.7,'#db0000'],[1.3,'#ff0000']]){
    // Join across way splits and at intersections before painting the next
    // band. Smooth lines allow small, curved branches to meet without gaps.
    for(const {p,w,b,local} of roads){
      if(b||p[1]<190||p[0]>1010)continue;
      if(local&&border===10)continue;
      c.strokeStyle=colour;c.lineWidth=w+border*(local?.58:1);
      c.beginPath();trace(p,-1);c.stroke();
    }
  }
  c.beginPath();
  for(const p of walks)trace(p);
  c.strokeStyle='#760000';c.lineWidth=3.5;c.stroke();
  c.strokeStyle='#f00000';c.lineWidth=2.15;c.stroke();
  // There is no public walkway diagonally across the playing field.
  lawn(pitch,'#0000ff');
  const tex=new T.CanvasTexture(canvas);
  tex.flipY=false;tex.generateMipmaps=true;
  tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;
  return tex;
}

export const streetFinish=/*glsl*/`
  uniform sampler2D uRealm;
  vec3 streets(vec3 original,vec2 p,float grain){
    vec2 uv=(p+vec2(1540.,1382.))/vec2(2304.,1120.);
    vec3 mask=texture2D(uRealm,uv).rgb;
    vec2 d=min(uv,1.-uv)*vec2(2304.,1120.);
    float coverage=smoothstep(0.,13.,min(d.x,d.y));
    mask*=coverage;
    vec3 stone=mix(vec3(.055,.060,.073),vec3(.478,.465,.421),uDay);
    vec3 grass=mix(vec3(.012,.049,.033),vec3(.086,.212,.066),uDay);
    // Broad mowing stripes run across the short axis of the Padang.
    vec2 q=mat2(.879,-.477,.477,.879)*(p-vec2(-722.,-726.));
    float stripe=sin(q.y*.372)*(1.-smoothstep(2.,11.,fwidth(q.y)));
    float fieldGrain=.95+.27*(grain-.86)+.042*stripe;
    vec3 turf=mix(vec3(.021,.069,.029),vec3(.181,.337,.066),uDay)*fieldGrain;
    // The two rolled cricket squares are covered during maintenance.
    float square=max(band(q.x-5.,11.7,fwidth(q.x))*band(abs(q.y)-71.,7.,fwidth(q.y)),0.);
    turf=mix(turf,mix(vec3(.008,.054,.047),vec3(.028,.22,.154),uDay),square*.82);
    return original*max(0.,1.-dot(mask,vec3(1.)))+
           (mask.r*stone+mask.g*grass)*(.66+.33*grain)+mask.b*turf;
  }
`;

// The renderer filters each candidate against streets, water, buildings,
// existing crowns and the cricket field. Only the explicit OSM locations
// are surveyed. Intermediate crowns approximate the continuous tree cover.
export function civicGroves(plant,random){
  for(const [x,z] of trees)plant(x,z,'survey');
  function stand(p,spacing,spread){
    for(let i=2;i<p.length;i+=2){
      const x=p[i-2],z=p[i-1],dx=p[i]-x,dz=p[i+1]-z;
      const count=Math.ceil(Math.hypot(dx,dz)/spacing);
      for(let j=0;j<count;j++){
        const a=(j+random())/count;
        plant(x+dx*a+(random()-.5)*spread,z+dz*a+(random()-.5)*spread,'grove');
      }
    }
  }
  for(const p of rows)stand(p,7,3);
  // Open fields framed by mature rain trees. Multiple staggered rows
  // follow Connaught Drive, St Andrew's Road and the river promenade.
  for(const p of [
    [-739,-556,-665,-693,-588,-839],[-750,-553,-821,-599],
    [-722,-547,-616,-745,-565,-846],[-700,-538,-540,-828],
    [-863,-627,-731,-875],[-885,-650,-762,-883],[-848,-880,-795,-981],
    [-937,-532,-963,-441,-872,-409],[-857,-410,-806,-510,-699,-501],
    [-942,-694,-825,-849],[-993,-662,-947,-769,-899,-832],
    [-737,-935,-794,-867,-886,-911,-848,-996,-747,-948],
    [-611,-1009,-507,-1061,-455,-941,-522,-871,-613,-916,-611,-1009],
    [-470,-791,-387,-681,-277,-643,-228,-616],
    [-356,-969,-198,-867,-59,-787,121,-720],
    [231,-855,286,-709,198,-611,128,-550],
    [-567,-1150,-484,-1104,-414,-1038,-389,-990],
    [-253,-1125,-191,-1084,-150,-1027],
    [466,-984,490,-1095,668,-1135],[491,-782,546,-924,656,-1013]
  ])stand(p,3.4,22);
  for(const p of lawns)stand(p,8,7);
}

// The approach ramps to the Helix are footways, outside the road mask.
// Keep both the modelled trunks and the distant crown layer off the deck.
export function onHelixApproach(x,z){
  return (z>=-572 && z<=-505 && Math.abs(x-85.2-(z+558.7)*.39)<13.5)
      || (z>=-299 && z<=-243 && Math.abs(x-83.9+(z+253)*.52)<9);
}
