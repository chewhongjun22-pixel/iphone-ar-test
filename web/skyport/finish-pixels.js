// Raw RGBA only. A worker can generate the resort surfaces while the
// renderer builds the city. Exports and offline demos run the same math.
const sat = a => Math.min(1, Math.max(0, a));
const ramp = (a,b,x) => { const v=sat((x-a)/(b-a)); return v*v*(3-2*v); };
const frac = n => n-Math.floor(n);
const hash = n => frac(Math.sin(n*45.133+13.84)*31295.623);
const { sin, cos, abs, PI, floor } = Math;
const TAU = PI*2;

export const dimensions={rooms:512,teak:256,pool:256,wall:128,glass:256};
export function finishPixels(key){
  const size=dimensions[key];
  const pixel={rooms:suite,teak,pool,wall,glass}[key];
  const pixels = new Uint8Array(size*size*4);
  for (let y=0,n=0; y<size; y++) for (let x=0; x<size; x++) {
    const color=pixel((x+.5)/size,(y+.5)/size,x,y);
    pixels[n++]=255*sat(color[0]); pixels[n++]=255*sat(color[1]);
    pixels[n++]=255*sat(color[2]); pixels[n++]=255;
  }
  return pixels;
}

// One small tile for all twelve vertical gardens. Fine leaves use mipmaps
// rather than individual geometry or unfiltered noise in the pixel shader.
function wall(u,v,x,y){
  const cluster=.24*sin(TAU*(u*5+v))+.18*sin(TAU*(v*5+u*3))+.11*cos(TAU*(u*2-v*4));
  const light=hash(947*x+y)*.56+hash(Math.floor(x/3)*617+Math.floor(y/4))*.35;
  const gain=sat(.084+light*.84+cluster);
  const bloom=cluster<-.15&&light>.695;
  return bloom?[.96,.17,.49]:[gain*.87,gain,.44*gain];
}

// Aluminium mullions, smaller cross-braces and bands of retractable
// shades repeat below the conservatory ribs. Use filtered UVs at altitude.
function glass(u,v,x,y){
  const i=x%32,j=y%32;
  if(i===0||j===0)return [.97,.98,.99];
  if(i===1||j===1)return [.21,.26,.32];
  const z=hash(floor(x/32)+13*floor(y/32));
  const screen=hash(floor(x/32)+31*floor(y/96))>.815;
  const tint=screen?.953:.51+.34*z;
  return [tint*.88,tint,tint*.99];
}

// Sixteen different suites. Red stores the interior light field, green is
// reflected glass, blue stores glazing occlusion at the aluminium frames.
function suite(s,t) {
  const id=floor(s*4)+4*floor(t*4);
  const u=frac(s*4),v=frac(t*4),x=id%2?1-u:u;
  const drapeL=.075+hash(id)*.19, drapeR=.92-hash(id+62)*.32;
  const reverseShade=id%5===0;
  const reveal=.975-(reverseShade?.23:.08)-hash(id+83)*.22;
  const curtain=x<drapeL || x>drapeR || v>reveal;
  const w=sin(26*TAU*x+.27*cos(4*v)+id)*.1;
  const glow=1/(1+20*((x-.27)**2+(v-.62)**2));
  let radiance=.21+.2*v+.48*glow;
  if (v<.17+.03*x) radiance*=.31;
  if (x>.48 && x<.89 && v>.36 && v<.66) radiance*=.74+.19*sin(5*x+v*11);
  if (v<.28 && x>.36) radiance*=.22;      // recessed sofa
  if (v<.23 && x>.44 && x<.88) radiance+=.19;
  if (x>.13 && x<.42 && v<.33) radiance*=.18;
  if (abs(x-.27)<.009 && v<.52) radiance*=.21;
  if (abs(x-.27)<.082-(v-.5)*.17 && v>.5 && v<.66) radiance=1;
  if (curtain) radiance=v>reveal?.38+.09*cos(v*159):.54+w+.13*glow;
  const bevel=.5+.5*sin((x-.28*v)*6.2);
  const glass=.68+.22*bevel+(curtain?.045+w*.28:0);
  const edge=Math.min(u,1-u,v,1-v,abs(u-.48)*1.45,abs(v-.83)*1.45);
  const frame=ramp(.012,.025,edge);
  // Roll off the shadow at each floor. The upper bevel catches a sliver
  // of daylight, then disappears into the mip levels at viewing distance.
  if(v<.115)return [.024,.38,.4+.49*ramp(.035,.078,v)-.21*ramp(.095,.115,v)];
  return [radiance*frame,glass*frame,.26+.74*frame];
}
function teak(u,v,x,y) {
  const row=floor(u*16);
  const across=frac(u*16), length=frac(v*2+hash(row+54));
  const base=.62+.18*hash(row*144+floor(v*2+hash(row+54)))+.12*hash(83*y+x);
  const grain=sin(TAU*(u*98+.11*sin(v*TAU+row)+.08*sin(v*2*TAU)))*.065;
  const gap=Math.min(across,1-across,length*7,(1-length)*7);
  const k=(base+grain)*(.28+.72*ramp(0,.085,gap));
  return [k,k*.92,k*.84];
}
function pool(u,v) {
  const a=TAU*u,b=TAU*v;
  const ray=sin(6*a+2.1*cos(4*b))+cos(5*b+1.3*sin(8*a))
    +.59*sin(8*b-5*a+1.7*sin(4*a+2*b))+.45*cos(7*a+7*b);
  const light=1-ramp(0,.42,abs(ray));
  const x=frac(u*24),y=frac(v*24);
  const grout=Math.min(x,y)<.083?.85:1;
  return [(.3+.67*light)*grout,(.7+.24*light+.035*ray)*grout,(.86+.14*light)*grout];
}
