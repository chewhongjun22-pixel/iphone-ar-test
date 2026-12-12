// Survey-specific elevations on the west side of the bay. Preserve the OSM
// plan and separate the changing parapet height from the regular floor grid.
// In the compact survey many of the named ways have been split into unnamed
// building:parts. Identify those by a retained corner and height, never by
// their (unstable) order in the file. All coordinates here use +z south.
import * as T from 'three';

// [elevation, glass transmission RGB, bay width, floor pitch] in metres.
// Colours are linear multipliers for the reflected sky, not painted windows.
const profiles={
  centre:[1,0x397dd2,1.75,4.4],
  sail:[2,0xb7d7de,1.45,3.18],
  quay:[3,0x3a9084,1.55,4.6],
  ocean:[4,0x70a598,2.05,4.94],
  oue:[5,0x213748,1.7,5.4],
  union:[6,0x24524e,1.53,4.62],
  republic:[7,0x193f63,1.55,4.16],
  raffles:[8,0x677687,2.42,4.36],
  land:[9,0x354961,2.7,4.03],
  maybank:[10,0x255999,2.05,4.76],
  uob:[11,0x8e969c,2.14,4.08],
  garden:[12,0x326460,1.77,5.08],
  spring:[13,0x5b6877,1.58,4.51],
  homes:[14,0x384653,3.12,3.43],
  myp:[15,0x467986,1.58,4.1],
  hitachi:[16,0x32628c,1.84,4.37],
  bank:[17,0x8b9997,1.8,4.02],
  chevron:[18,0x637b90,1.74,4.25],
  china:[19,0x516779,2.04,4.3],
  arcade:[20,0x393541,1.69,4.72],
  tung:[21,0x233e54,1.6,4.02],
  capital:[22,0x355775,1.53,4.51],
};
const sites = new Map([
  ['Marina Bay Tower','sail'],['Central Park Tower','sail'],
  ['Marina Bay Financial Centre Tower 1','centre'],['Marina Bay Financial Centre Tower 2','centre'],
  ['One Raffles Quay North Tower','quay'],['One Raffles Quay South Tower','quay'],
  ['Marina Bay Residences','homes'],['OUE Bayfront','oue'],
  ['One Raffles Place Tower 1','raffles'],['One Raffles Place Tower 2','land'],
  ['Singapore Land Tower','land'],['Chevron House','chevron'],['HSBC','bank'],['Tung Centre','tung']
]);
const corners = [
  [-839.9,84.6,245,'ocean'], [-879.1,99.2,195,'ocean'],
  [-778.2,199,163,'union'], [-762.8,-9.5,179,'hitachi'],
  [-781.5,-23.9,100,'hitachi'], [-758,-24.8,70,'hitachi'], [-819.9,-105.2,148,'myp'],
  [-795.3,-137.5,43,'myp'], [-805.8,-132.9,69,'myp'], [-795.3,-137.5,96,'myp'],
  [-831.6,31.3,65,'arcade'],
  [-765.3,-213.2,175,'maybank'], [-809,-177.7,168,'china'],
  [-857.8,-191.4,174,'chevron'], [-1079.5,258.4,242,'garden'],
  [-1048.6,-23.3,280,'spring'], [-811.5,434.2,227,'homes'],
  [-549.9,496.6,245,'homes'], [-1007.2,218.2,180,'quay']
];
function site(b) {
  if(b.n?.startsWith('Capital Tower (') || (b.h===254&&b.m===229&&b.p[0]<-1294&&b.p[0]>-1350))return 'capital';
  if(b.n)return b.h>=45 && sites.get(b.n);
  const [x,y]=b.p;
  if(x>=-590 && x<=-548 && -y>=530 && -y<=581 && b.h>=218)return 'centre';
  if(Math.abs(x+955)<25 && Math.abs(y+111)<24 && b.h>=180)return 'republic';
  if(Math.abs(x+1034)<23 && Math.abs(y-164)<25 && b.h>=180)return 'uob';
  return corners.find(([u,v,h])=>b.h===h && u===x && v===-y)?.[3];
}
const clamp=x=>Math.min(1,Math.max(0,x));
// Roof planes read from the bay. Keep orthogonal floor lines behind the
// inclined glass screens. The final few metres of each crown are unoccupied.
export function roofHeight(b,x,z) {
  const {h,site}=b;
  switch(site){
    case 'sail': return h-(h>220 ? 15*clamp((-702-x)/19)+13*clamp((-721-x)/46) : 17*clamp((x+747)/36));
    case 'ocean': return h-(h>220?42*Math.pow(clamp((-796-x)/73),1.68):0);
    case 'centre': return h-(h===186?16*clamp((-555-x)/67):h===245?4*clamp((z-460)/57):0);
    case 'myp': return h-(h>120?16*clamp((z+133)/29):0);
    case 'raffles': return h-(h>270?7*clamp((x+958.5)/45.5):0);
    default: return h;
  }
}

export function skylinePlan(buildings) {
  const parts=[];
  for(const b of buildings){
    // 8 Shenton Way is still a construction site. Stop the unfinished
    // upper blade at the last modelled setback instead of showing the
    // proposed 305 m roof as a completed, occupied tower.
    if(b.h===305 && b.p[0]===-1365.2 && b.p[1]===-859.3){
      parts.push({...b,h:155});
      continue;
    }
    // At Marina View the compact survey kept the upper floors and a
    // short floating base, leaving a 70 m hole. Extend the stepped lower
    // volume to the transfer floor. Its narrow lift core stays inside it.
    if(b.p[0]===-1048.9 && b.p[1]===-866.8 && b.h===52.4) {
      parts.push({...b,m:0,h:122.4,site:'homes'});
      continue;
    }
    if(b.m===122.4 && (b.p[0]===-1104 || b.p[0]===-1068.1)) {
      parts.push({...b,site:'homes'});
      continue;
    }
    if(b.h===124.4 && b.m===50.4 && b.p[0]>-1092 && b.p[0]<-1075 && b.p[1]<-798)continue;
    // Maybank's penthouse is represented three times. Keep the complete
    // exterior hull and omit the two coincident slices of that same hull.
    if(b.h===175 && b.m===46.8 && b.p[0]>=-785 && b.p[0]<=-768 && b.p[1]>195)continue;
    // Inner cores share their roof plane with the outermost stepped cap of
    // Republic Plaza and the terrace at 9 Battery Road.
    if(b.h===280 && (b.p[0]===-968.1||b.p[0]===-970.7))continue;
    if(b.h===92 && b.m===86 && b.p[0]===-823.8)continue;
    const key=site(b);
    if(!key){parts.push(b);continue;}
    // The compact map uses the tallest roof on the block for all of MBFC.
    // Use the individual architectural heights for both glass and collision.
    let h=b.h;
    if(b.n==='Marina Bay Financial Centre Tower 1')h=186;
    if(b.n==='Marina Bay Residences'||key==='homes'&&h===245)h=222;
    if(key==='centre' && h===239)h=240;
    if(b.n==='HSBC')h=95;
    if(b.n==='Tung Centre')h=96;
    if(key==='arcade')h=110;
    if(key==='myp' && h===148)h=155;
    if(key==='hitachi' && h===179)h=160.26; // stepped cap to 166, spire to 179
    if(key==='garden')h=221; // trellis and wind scoop above the last storey
    parts.push({...b,h,site:key});
  }
  return parts;
}

// Each tower gets a 360-degree strip of the geometry around it. RG and BA
// store the height and range of two silhouettes along a bearing. A close
// low roof reveals the farther skyline above it. This gives parallax as the
// viewer climbs, without a cube camera, a network texture or per-frame work.
const bearings=512;
export function glazingMap(buildings) {
  const towers=buildings.filter(b=>b.site);
  const rows=Math.max(1,towers.length), width=bearings+2;
  const pixels=new Uint8Array(width*rows*4);
  const nearby=buildings.filter(b=>b.h>=22);
  const near=new Float32Array(bearings),far=new Float32Array(bearings);
  const scale=bearings/(2*Math.PI);
  for(const [row,building] of towers.entries()) {
    const base=row*width*4;
    const [style,rgb,pitch,step]=profiles[building.site];
    building.frontage=[style,Math.round(pitch*20),Math.round(step*20),row];
    pixels.set([rgb>>16,(rgb>>8)&255,rgb&255,255],base);
    const plan=building.p;
    let x=0,z=0;
    for(let i=0;i<plan.length;i+=2){x+=plan[i];z-=plan[i+1];}
    x*=2/plan.length;z*=2/plan.length;
    near.fill(1600);far.fill(0);
    for(const other of nearby) {
      if(other===building || other.site===building.site&&['republic','uob','capital'].includes(building.site))continue;
      const p=other.p;
      for(let i=0,j=p.length-2;i<p.length;j=i,i+=2){
        const ax=p[j]-x,az=-p[j+1]-z,bx=p[i]-x,bz=-p[i+1]-z;
        // Only the side facing the probe contributes. Ignore overlapping
        // parts of the same core rather than reflecting its own windows.
        if(ax*bz-az*bx<=0)continue;
        const d=Math.hypot((ax+bx)*.5,(az+bz)*.5);
        if(d<18||d>1500)continue;
        const start=Math.atan2(az,ax)*scale;
        let end=Math.atan2(bz,bx)*scale;
        if(end<start)end+=bearings;
        if(end-start>bearings*.33)continue;
        const h=roofHeight(other,x+(ax+bx)*.5,z+(az+bz)*.5);
        for(let k=Math.ceil(start);k<=end;k++) {
          const col=(k+bearings)%bearings, pos=base+(col+1)*4;
          if(d<near[col]){
            near[col]=d;
            pixels[pos]=Math.round(h*.8);pixels[pos+1]=Math.round(d/6);
          }
          if(h>far[col]){
            far[col]=h;
            pixels[pos+2]=Math.round(h*.8);pixels[pos+3]=Math.round(d/6);
          }
        }
      }
    }
    // Linear filtering across the -pi/+pi seam without touching the tint.
    pixels.copyWithin(base+4*(bearings+1),base+4,base+8);
  }
  const map=new T.DataTexture(pixels,width,rows);
  map.name='Raffles Place · reflected elevations';
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  return map;
}
