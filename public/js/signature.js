// Original architectural miniatures. All positions are in model metres, +y up and -z north.
// A small number of coloured meshes works both with WebGL and the offline iOS mesh bake.
import * as THREE from 'three';
import { glaze, terraceFinishes } from './landmark-finishes.js';

const TAU = Math.PI * 2;
const { sin, cos, PI } = Math;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const mix = (a, b, k) => a + (b - a) * k;
const circle = (at, r, a, h = 0) => V(at.x + r * cos(a), at.y + h, at.z + r * sin(a));
const noise = (i) => { const x = sin(i * 12.813) * 8229.29; return x - Math.floor(x); };

// Angles differ from one face to another, so assign a flat normal to each quad.
export class Faces {
  constructor(textured=false) {
    this.position = []; this.color = []; this.index = [];
    this.tint = new THREE.Color();
    if(textured)this.uv=[];
  }
  quad(c, a, b, d, e, u=0, v=0, u1=1, v1=1) {
    const i = this.position.length / 3;
    const { r, g, b: blue } = this.tint.set(c);
    for (const p of [a, b, d, e]) {
      this.position.push(p.x, p.y, p.z);
      this.color.push(r, g, blue);
    }
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    if(this.uv)this.uv.push(u,v,u1,v,u1,v1,u,v1);
  }
  tri(c,a,b,d) {
    const i=this.position.length/3;
    const tint=this.tint.set(c);
    for(const p of [a,b,d]){
      this.position.push(p.x,p.y,p.z);
      this.color.push(tint.r,tint.g,tint.b);
    }
    this.index.push(i,i+1,i+2);
  }
  // Three-sided wires read better than line primitives on mobile screens and in AR.
  rod(c, a, b, r, r2 = r, count = 3) {
    const axis = b.clone().sub(a).normalize();
    const u = V(0,0,0).crossVectors(Math.abs(axis.y) > .98 ? V(1,0,0) : UP, axis).normalize();
    const v = V(0,0,0).crossVectors(axis, u);
    let pa = a.clone().addScaledVector(u, r), pb = b.clone().addScaledVector(u, r2);
    for (let j = 1; j <= count; j++) {
      const theta = TAU * j / count;
      const dir = u.clone().multiplyScalar(cos(theta)).addScaledVector(v, sin(theta));
      const qa = a.clone().addScaledVector(dir, r), qb = b.clone().addScaledVector(dir, r2);
      this.quad(c, pa, qa, qb, pb);
      pa = qa; pb = qb;
    }
  }
  strip(c, steps, point) {
    let a = point(0,0), b = point(0,1);
    for (let i = 1; i <= steps; i++) {
      const d = point(i / steps, 1), e = point(i / steps, 0);
      this.quad(c, a, b, d, e);
      a = e; b = d;
    }
  }
  // Share vertices inside a curved sheet so computeVertexNormals gives it
  // a continuous highlight. Adjacent sheets retain their sharp folded edges.
  sheet(c, rows, columns, point) {
    const start=this.position.length/3, stride=columns+1;
    const tint=this.tint.set(c);
    for(let row=0;row<=rows;row++)for(let col=0;col<=columns;col++) {
      const p=point(row/rows,col/columns);
      this.position.push(p.x,p.y,p.z);
      this.color.push(tint.r,tint.g,tint.b);
      if(!row||!col)continue;
      const i=start+row*stride+col;
      this.index.push(i-stride-1,i-stride,i,i-stride-1,i,i-1);
    }
  }
  ring(c, p, r, height, segments = 24, r2 = r) {
    this.strip(c, segments, (u, v) => circle(p, v ? r2 : r, TAU * u, v * height));
  }
  mesh(material, label) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    if(this.uv)g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.setIndex(this.index);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    mesh.name = label;
    mesh.castShadow = !material.isMeshBasicMaterial;
    mesh.receiveShadow = !material.isMeshBasicMaterial;
    return mesh;
  }
}

// Longitudinal station, western edge and eastern edge of the curved SkyPark.
// Coordinates come from the supplied map polygon, rotated into the deck frame.
const outline = [
  [-206,-8.7,-8.5],[-205,-13.8,6.9],[-202,-20,8.3],[-194,-29.4,10.5],
  [-169,-22.2,17.6],[-150,-17.5,22.5],[-122,-11.3,27.3],[-100,-7.9,31.1],
  [-80,-5.7,33],[-61,-4.3,34.3],[-46,-3.6,35],[-27,-3.4,35.4],[-11,-3.6,35.4],
  [11,-4.5,34.2],[30,-6,32.3],[47,-7.9,30],[64,-10.3,27.5],[77,-12.2,24.6],
  [100,-13.6,18.4],[107,-14.9,16.4],[115,-16,11.9],[122,-15.5,7.6],
  [128,-13.8,4],[131,-11.5,.2],[133,-9,-5.8],[133.35,-7,-6.9],
];
const deck = (s, cross, h) => V(138.68 + s * sin(.4) + cross * cos(.4), h,
                                 -2.114 - s * cos(.4) + cross * sin(.4));
// Monotone cubic curves keep the deck tangential across the survey points.
// A plain spline overshoots on the short, steeply curved bow segments.
const edgeSlope = outline.map((p,i) => [1,2].map(k => {
  const prev = outline[i-1], next = outline[i+1];
  const left = prev && (p[k]-prev[k])/(p[0]-prev[0]);
  const right = next && (next[k]-p[k])/(next[0]-p[0]);
  if (!prev) return right;
  if (!next) return left;
  return left*right <= 0 ? 0 : 2*left*right/(left+right);
}));
function edgeAt(s, side = 0) {
  let i = 1;
  while (i < outline.length - 1 && s > outline[i][0]) ++i;
  const a = outline[i - 1], b = outline[i];
  const len = b[0]-a[0], t = (s-a[0])/len;
  return mix(a[side+1], b[side+1], t*t*(3-2*t))
    + len*t*(1-t)*((1-t)*edgeSlope[i-1][side]-t*edgeSlope[i][side]);
}
export const deckPoint = (s, side = .5, h = 207) => deck(s, mix(edgeAt(s), edgeAt(s, 1), side), h);

function resort({ solid, glass, lamp, warm, wood, water, shade }) {
  const ivory = 0xece3cf, nickel = 0x9faeb4;
  const stations = [outline[0][0]];
  for (let i = 1; i < outline.length; i++) {
    const a = outline[i - 1][0], b = outline[i][0];
    const steps = Math.ceil(Math.max(b-a,Math.abs(outline[i][1]-outline[i-1][1]),
      Math.abs(outline[i][2]-outline[i-1][2]))/8);
    for (let j = 1; j <= steps; j++) stations.push(mix(a,b,j/steps));
  }
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1], b = stations[i];
    // The long cantilever ends in a raised, rounded nose. Keep the mapped
    // plan intact and roll the silver soffit into a thin dark pool edge.
    const taper = s => 8.2*Math.pow(Math.max(0,s-68)/65.35,2.35);
    const at = (s,r,h) => deckPoint(s,r,h+taper(s)*Math.max(0,206.7-h)/13.8);
    const face = (out, color, r, h, r2, h2) =>
      out.quad(color, at(a,r,h), at(a,r2,h2), at(b,r2,h2), at(b,r,h));
    face(solid,0x858886,.25,192.9,.75,192.9);
    wood.quad(0xcfa986,at(a,0,207),at(a,1,207),at(b,1,207),at(b,0,207),
      edgeAt(a,0)/4,a/6,edgeAt(a,1)/4,b/6);
    wood.uv[wood.uv.length-4]=edgeAt(b,1)/4;
    wood.uv[wood.uv.length-2]=edgeAt(b,0)/4;
    for(const end of [0,1]){
      const edge=r=>end+(end?-r:r);
      const band=(out,c,r,h,v,y)=>face(out,c,edge(r),h,edge(v),y);
      band(solid,0x9b9c9b,.25,192.9,.145,193.9);
      band(solid,0xbab9b5,.145,193.9,.075,195.7);
      band(solid,0xd0cfc9,.075,195.7,.03,198.1);
      band(solid,0xe6e3da,.03,198.1,.008,200.8);
      band(solid,0xf0ede4,.008,200.8,0,204.75);
      band(warm,0xffdc9b,0,204.75,0,205.08);
      band(solid,0x41474a,0,205.08,0,206.16);
      band(solid,ivory,0,206.16,0,207.07);
      band(glass,0x415961,0,207.07,0,208.4);
      band(solid,nickel,0,208.4,0,208.61);
    }
  }
  // Low, pale service enclosures interrupt the line of palms. Recess the
  // dark ventilation band behind the cap and keep it below flight clearance.
  for(const [s,len] of [[-162,16],[37,10]]){
    const p=(u,v,y)=>deckPoint(s+u*len,v,y);
    for(const [lo,hi,c] of [[207,211.22,0xe8e6de],[211.22,211.71,0x78848a],[211.71,212.1,ivory]]){
      for(const v of [.52,.84])solid.quad(c,p(0,v,lo),p(1,v,lo),p(1,v,hi),p(0,v,hi));
      for(const u of [0,1])solid.quad(c,p(u,.52,lo),p(u,.84,lo),p(u,.84,hi),p(u,.52,hi));
    }
    solid.quad(0xd7d6d0,p(0,.52,212.1),p(1,.52,212.1),p(1,.84,212.1),p(0,.84,212.1));
  }
  // Pool on the bay side, split into three sections by two walkways.
  const ribbon = (out, color, s0, s1, l, r, h) =>
    out.strip(color, Math.ceil((s1-s0)/7), (u,v) => deckPoint(mix(s0,s1,u), v ? r : l, h));
  ribbon(solid, 0xf0ece0, -146, 14, .005, .395, 207.15);
  for(let i=0;i<40;i++) {
    const a=-145+i*3.95,b=a+3.95;
    const pool=(s,r)=>deckPoint(s,r,207.27);
    water.quad(0x45c2d1,pool(a,.022),pool(a,.369),pool(b,.369),pool(b,.022),0,a/6,2.1,b/6);
    if(i%2===0)lamp.quad(0xbff6f5,deckPoint(a,.328,207.32),deckPoint(a,.346,207.32),
      deckPoint(a+.55,.346,207.32),deckPoint(a+.55,.328,207.32));
  }
  ribbon(lamp, 0xbbfdf4, -145, 13, .022, .041, 207.33);
  ribbon(solid, 0x25667c, -145, 13, .353, .369, 207.33);
  ribbon(solid, 0x976446, -145, 13, .397, .408, 207.3);
  ribbon(solid, 0x557961, -181, 91, .72, .89, 207.15);
  ribbon(solid, ivory, -176, 46, .594, .65, 207.15);
  for (const s of [-92,-39]) ribbon(solid, ivory, s, s+1.2, .015, .39, 207.4);
  // Deck furniture has a soft contact patch even with mobile shadows off.
  const patch=(s,r,dx,dr,y=207.08)=>{
    shade.quad(0xffffff,deckPoint(s-dx,r-dr,y),deckPoint(s-dx,r+dr,y),
      deckPoint(s+dx,r+dr,y),deckPoint(s+dx,r-dr,y));
  };
  // Loungers with a timber base, articulated head rest and rolled towels.
  for (let i = 0; i < 42; i++) {
    const s = -141 + i * 3.58;
    const at=(t,y,w=0)=>deckPoint(s+w,t,y);
    const face=(c,t,y,t2,y2)=>solid.quad(c,at(t,y),at(t2,y2),at(t2,y2,1.55),at(t,y,1.55));
    face(0x875d48,.415,207.08,.415,207.56);
    face(i%2?ivory:0xdfdbd0,.415,207.56,.462,207.58);
    face(ivory,.462,207.58,.49,208.41);
    face(0x906851,.49,208.41,.49,207.08);
    for(const w of [0,1.55]) {
      solid.quad(0x956045,at(.415,207.05,w),at(.415,207.56,w),at(.478,207.57,w),at(.478,207.05,w));
    }
    solid.quad(i%3===0?0xd87b56:0x3d8290,at(.477,208.16,.14),at(.489,208.48,.14),
      at(.489,208.48,1.41),at(.477,208.16,1.41));
    patch(s+.78,.455,1.68,.064);
    if (i % 4 === 0) {
      const p = deckPoint(s, .548);
      patch(s+.25,.54,3.49,.087);
      solid.rod(nickel, p, p.clone().setY(209.5), .18);
      const rim=p.clone().setY(209.5);
      for(let n=0;n<10;n++) {
        const a=TAU*n/10,b=TAU*(n+1)/10;
        solid.tri(n%2?0xe8b48b:ivory,circle(rim,2.5,a),circle(rim,0,0,.92),circle(rim,2.5,b));
      }
    }
  }
  // Slatted sun roofs with an inset clerestory over the open-sided pavilions.
  for (const [s0,s1,edge] of [[-188,-158,.15],[22,43,.13]]) {
    for (let s = s0; s < s1; s += 6) {
      for (const t of [edge,edge+.28]) {
        solid.rod(ivory, deckPoint(s,t,207), deckPoint(s,t,211.7), .5);
      }
    }
    ribbon(solid, 0xe4e1d6, s0-1, s1+1, edge-.035, edge+.31, 211.7);
    ribbon(warm, 0xffba62, s0-1, s1+1, edge-.05, edge-.025, 211.75);
    ribbon(glass, 0x3b6373, s0, s1, edge, edge+.276, 211.85);
    for (let s=s0; s<=s1; s+=2.35) {
      solid.quad(ivory,deckPoint(s,edge,211.9),deckPoint(s,edge+.276,211.9),
        deckPoint(s+.67,edge+.276,212.6),deckPoint(s+.67,edge,212.6));
    }
  }
  // Garden beds flank the pool and the public terrace.
  const gardens = [[-186,-154,.62],[22,37,.71],[66,89,.12]];
  for (const [start,finish,edge] of gardens) {
    ribbon(solid,ivory,start,finish,edge-.02,edge+.23,207.32);
    ribbon(solid,0x2b5844,start+.4,finish-.4,edge,edge+.21,207.45);
    for (let s=start+2; s<finish-2; s+=3.9) {
      const p=deckPoint(s,edge+.103,207.43);
      solid.ring(noise(s)>.5 ? 0x769754 : 0x4e8051,p,2.36,1.35+noise(s),6,.08);
    }
  }
  // Safdie's north pavilion has two overlapping, round-ended canopies.
  // The timber observation deck continues around the terrace to the bow.
  function terrace(start,end,center,radius,height,wall,cap) {
    const at=(angle,y)=>deckPoint(end+radius*37*cos(angle),center+radius*sin(angle),y);
    const mid=deckPoint(end,center,height);
    const lo=center-radius,hi=center+radius;
    ribbon(solid,cap,start,end,lo,hi,height);
    solid.quad(wall,deckPoint(start,lo,207),deckPoint(start,hi,207),
      deckPoint(start,hi,height),deckPoint(start,lo,height));
    for(const side of [lo,hi]){
      const p=(s,y)=>deckPoint(s,side,y);
      solid.quad(wall,p(start,207),p(end,207),p(end,height-.39),p(start,height-.39));
      solid.quad(ivory,p(start,height-.39),p(end,height-.39),p(end,height),p(start,height));
    }
    for(let i=0;i<20;i++){
      const a=(i/20-.5)*Math.PI,b=((i+1)/20-.5)*Math.PI;
      solid.tri(cap,at(a,height),mid,at(b,height));
      solid.quad(wall,at(a,207),at(b,207),at(b,height-.39),at(a,height-.39));
      solid.quad(ivory,at(a,height-.39),at(b,height-.39),at(b,height),at(a,height));
      if(i%2===0)solid.rod(nickel,at(a,207),at(a,height),.17);
    }
  }
  terrace(49,89,.56,.303,208.35,0xa2a9a6,0x916d52);
  terrace(47,78,.556,.282,211.41,0x42545a,0xeeeadd);
  terrace(52,72,.55,.222,212.48,0x879390,0xfff9e8);
  for(let i=0;i<7;i++){
    const angle=(i/6-.5)*2.4;
    const p=deckPoint(89+8.25*cos(angle),.56+.24*sin(angle),208.4);
    solid.ring(ivory,p,1.56,1.05,9,1.55);
    solid.ring(0xfdf4dc,p.clone().setY(209.45),1.57,.27,9,.04);
  }
  // Close-spaced palms on the pool walk and white paving on the rear deck.
  ribbon(solid,0xe0d9ca,-146,15,.58,.706,207.22);
  for(let s=-141;s<14;s+=8.4){
    const p=deckPoint(s,.612,207.3),top=p.clone().setY(211.1+noise(s));
    solid.rod(0x71563d,p,top,.19,.12);
    for(let i=0;i<7;i++){
      const a=TAU*i/7+s;
      solid.quad(i%2?0x396444:0x64814b,top,circle(top,1.28,a-.36,.35),
        circle(top,2.47,a,-.63),circle(top,1.28,a+.36,.35));
    }
  }
  for (let i = 0; i < 46; i++) {
    const s = -180 + i * 5.7;
    if (s > 45 || (s > -165 && s < -142)) continue;
    const p = deckPoint(s, .81 + .03 * sin(i), 207.1), h = 3.2 + noise(i) * 1.65;
    patch(s+.42,.81,3.4,.105,207.2);
    solid.rod(0x967552, p, p.clone().setY(p.y+h), .34, .21);
    const top = p.clone().setY(p.y + h);
    for (let j = 0; j < 7; j++) {
      const a = j * TAU / 7 + i;
      solid.quad(j%2 ? 0x507b56 : 0x609461, top, circle(top,1.7,a-.34,.88),
        circle(top,3.42,a,-.55), circle(top,1.7,a+.34,.88));
    }
    solid.ring(0x996944,p,.67,.44,5,.82);
    warm.ring(0xffb978,p.clone().setY(207.54),.82,.24,5,.44);
  }
}

// One straight slab and a curving second wing form each split tower. The three
// local frames follow the footprint orientations instead of repeating a single block.
function hotel({ solid, glass, lamp, warm, rooms: suites }, x, z, bearing, width, base, id) {
  const point = (u, v, y) => V(x + u*sin(bearing) + v*cos(bearing), y, z - u*cos(bearing) + v*sin(bearing));
  const bay = y => -base + (base - 14 + id*1.25) * (1 - Math.pow(1 - y/193, 2.65));
  const garden = y => base - (base-14-id*1.25) * (1 - Math.pow(1 - y/193, 1.65));
  const h = 187.5, floors = 53, step = h / floors;
  const sand = 0xe9e8e0, steel = 0x586c74, white = 0xf2f0ea;
  // The SkyPark rests on recessed bearings above a lighter penthouse
  // parapet. Its tapered underside should read separately from the glass.
  const cap=(l,r,lo,hi,c,a,b)=>{
    for (const [u,v,w,z] of [[l,a,r,a],[r,a,r,b],[r,b,l,b],[l,b,l,a]]) {
      solid.quad(c,point(u,v,lo),point(w,z,lo),point(w,z,hi),point(u,v,hi));
    }
    solid.quad(c,point(l,a,hi),point(l,b,hi),point(r,b,hi),point(r,a,hi));
  };
  const front=bay(h),back=garden(h);
  cap(-width,width,h,h+.67,0x9baeb2,front,back);
  cap(1.6-width,width-1.6,h+.67,h+2.75,0xdce0d8,front+1.3,back-1.3);
  cap(5-width,width-5,h+2.75,194.6,0x506065,front+6.5,back-4);
  for(const x of [-.76,-.32,.32,.76]){
    cap(x*width-.68,x*width+.68,h+2.75,195.9,0xb9b5a5,front+4.9,front+7);
  }
  for (const side of [-1,1]) {
    const face = side < 0 ? bay : garden;
    const P = (u,y,off=0) => point(u,face(y)+off*side,y);
    const stripe = (out,c,u,v,off,off2) => out.strip(c, 7, (t,k) => P(k ? v : u, h*t, k ? off2 : off));
    const rooms = 18;
    const reflection = new THREE.Color(0x85a4ad), tint = new THREE.Color();
    for (let j = 0; j < floors; j++) {
      const y = j * step, y1 = (j+1) * step;
      // The fine sill and secondary mullions live in the mipmapped suite
      // texture. Subpixel strips of metal otherwise flash as the camera
      // moves across thousands of little alternating glass and steel faces.
      const service=j===17||j===36;
      if(service){
        solid.quad(0x394954,P(-width,y),P(width,y),P(width,y+.31,.51),P(-width,y+.31,.51));
        solid.quad(0x61747c,P(-width,y+.31,.51),P(width,y+.31,.51),P(width,y+.57),P(-width,y+.57));
      }
      const bottom=service?y+.57:y;
      for (let k = 0; k < rooms; k++) {
        const seed = 379*id + j*47 + k*3 + side;
        const u = mix(-width,width,k/rooms), v = mix(-width,width,(k+1)/rooms);
        const lit = noise(seed) > .742 && j > 1 && k > 0 && k < rooms-1;
        // Reflection gradient with an oblique shaft of sky.
        const centre=k>=6 && k<12;
        const highlight = centre ? .24+.16*noise(seed+1) : .5+.18*cos(k*.51+j*.09+id)+.51*noise(seed+5);
        const tone = tint.set(0x16323f).lerp(reflection, Math.min(1.16,highlight));
        const pane = lit ? (noise(seed+1) > .65 ? 0xffe1ac : 0xe09358) : tone;
        const tile=Math.floor(noise(seed+39)*16), s=(tile%4)/4, t=Math.floor(tile/4)/4;
        suites.quad(pane,P(u,bottom),P(v,bottom),P(v,y1),P(u,y1),s,t,s+.25,t+.25);
      }
    }
    for (let k = 3; side > 0 && k < rooms; k+=3) {
      const u = mix(-width,width,k/rooms);
      stripe(solid,steel,u-.14,u-.14,0,.82);
      stripe(solid,0x8d9da0,u-.14,u+.14,.82,.82);
      stripe(solid,0x415560,u+.14,u+.14,.82,0);
    }
    for (const end of [-1,1]) {
      const e = end * width;
      stripe(solid, sand,e,e-1.25*end,1.23,1.23);
      stripe(lamp,0xccc4b8,e-1.25*end,e-1.55*end,1.24,1.24);
      stripe(solid, sand,e,e,0,1.23);
      // The end elevation includes a deep central reveal and narrow service windows.
      const flank = (out,c,from,to,off) => out.strip(c, 18, (t,k) =>
        point(e+end*off, face(h*t)-side*(k ? from : to),h*t));
      flank(solid, white, 0, 3.3,.48);
      flank(glass,0x7e969c,3.3,5.6,.16);
      flank(solid, sand,5.6,9.85,.24);
      flank(solid, 0xb4b1a5,9.85,11.5,.24);
      flank(warm,0xfed99a,11.5,12.3,.31);
      flank(solid, white,12.3,13.45,.28);
      for (let j = 1; j < floors; j += 2) {
        const y = step*j;
        solid.quad(steel, point(e+end*.2,face(y)-side*3.3,y),
          point(e+end*.2,face(y)-side*5.6,y),point(e+end*.2,face(y)-side*5.6,y+.55),
          point(e+end*.2,face(y)-side*3.3,y+.55));
      }
    }
    // The bay-facing wall is an uninterrupted sweep of reflective glass.
    for(let floor=6;side>0 && floor<52;floor+=6) {
      const y=floor*step+.55;
      for(const end of [-1,1]) {
        const u=end*(width-3.5),v=end*(width-11.5);
        solid.quad(0xdab28c,P(u,y),P(u,y,2.25),P(v,y,2.25),P(v,y));
        solid.quad(0xe8ddcc,P(u,y-.5,2.25),P(v,y-.5,2.25),P(v,y+.3,2.25),P(u,y+.3,2.25));
        warm.quad(0xffb15e,P(u,y-.54,2.26),P(v,y-.54,2.26),P(v,y-.37,2.26),P(u,y-.37,2.26));
        solid.quad(0x39765c,P(u,y+.25,2.18),P(v,y+.25,2.18),P(v,y+1.05,1.85),P(u,y+1.25,1.85));
        solid.quad(0x5f9254,P(u,y+1.25,1.85),P(v,y+1.05,1.85),P(v,y+.75,.46),P(u,y+.91,.46));
      }
    }
    // Inner wall facing the atrium.
    glass.strip(0x24405b, 15, (t,k) => point(k ? width : -width, face(h*t)-side*13.4,h*t));
  }
  for (const end of [-1,1]) {
    glass.strip(0x25425c, 18, (t,k) => point((width-2.2)*end, k ? garden(h*t)-13 : bay(h*t)+13, h*t));
    for (let j = 0; j < 14; j++) {
      const y = 2.8+j*5.3;
      solid.rod(steel,point(end*(width-1.8),bay(y)+13,y),
        point(end*(width-1.8),garden(y)-13,y),.55);
    }
  }
}

// The two existing low roofs between the tower footprints. Parameterise the
// curved bay-facing edge separately so the planted walls follow its bend.
// All details stay below the flight model's six-metre roof clearance.
function podiums({ solid, glass, warm }) {
  const roofs = [
    [18, [[96.7,62.3],[93.6,68.9],[86.8,87.5],[71.4,108.2]], [[142.6,83.4],[109.1,134.2]]],
    [13, [[141.6,-32.3],[122.6,7.5]], [[171.5,-23.9],[154.9,22.2]]],
  ];
  for (const [roof, front, back] of roofs) {
    const along = (line,u) => {
      const t = u*(line.length-1), i = Math.min(Math.floor(t),line.length-2);
      return V(...[0,1].map(k => mix(line[i][k],line[i+1][k],t-i)));
    };
    const at = (u,v,d) => {
      const p = along(front,u).lerp(along(back,u),v);
      return V(p.x,roof+d,p.y);
    };
    const band = (out,c,v0,h0,v1,h1) =>
      out.strip(c,front.length-1,(u,k)=>k ? at(u,v1,h1) : at(u,v0,h0));
    for (const level of [-roof*.64,-roof*.32,0]) {
      band(solid,0xdccfbb,-.028,level-.36,0,level+.06);
      band(warm,0xffc68e,-.029,level-.79,-.028,level-.36);
    }
    for (let i=0; i<=12; i++) {
      const u=i/12;
      solid.rod(0xadb7bb,at(u,-.016,-roof+.4),at(u,-.016,.25),.39,.3,4);
    }
    band(solid,0xbeac92,0,.12,1,.12);
    band(solid,0xeeece1,0,.09,0,1.5);
    band(solid,0xf3e6cc,0,1.5,.06,1.5);
    band(solid,0x43765a,.06,1.4,.25,1.4);
    band(solid,0x43765a,.25,1.4,.25,.12);
    for (let i=0; i<10; i++) {
      const u=(i+.5)/10;
      const base=at(u,.148,1.4), tree=base.clone().setY(roof+2.78);
      solid.rod(0x74553e,base,tree,.3,.24);
      solid.ring(0x306148,tree,1.2,.9,6,2.38);
      solid.ring(i%3 ? 0x5b8e56 : 0x739f57,tree.clone().setY(roof+3.68),2.38,1.38,6,.08);
      warm.ring(0xffcc78,base,.48,.72,5);
    }
    // Long barrel vault, curved transoms and champagne-coloured soffits.
    const vault = (u,t,offset=0) => at(u,.638-.21*cos(t*PI),.15+4.6*sin(t*PI)+offset);
    for (let j=0; j<8; j++) {
      glass.strip(j%2 ? 0x4b8498 : 0x679caf,front.length-1,(u,k)=>vault(u,(j+k)/8));
    }
    for (let j=0;j<10;j++) {
      const u=j*.1+.035;
      solid.strip(0xecead6,8,(t,k)=>vault(u+.017*k,t,.23));
    }
    for (const v of [.39,.88]) band(warm,0xffce87,v,.23,v+.014,.23);
  }
}

// The Shoppes. Each long vault follows a different fan of surveyed roof ribs.
// Stations are [bay end X,Z, hotel end X,Z, higher adjacent roof elevation].
// Keep the handrails and standing seams within clearance of the stepped roof.
function shoppes({glass,solid,warm},buildings) {
  const roofs=[
    [[-202,260,-140,295,30],[-192,253,-133,286,31],[-182,246,-126,278,32],
     [-172,238,-118,271,33],[-163,230,-111,263,34],[-155,221,-103,256,35],
     [-146,212,-95,248,36],[-138,202,-87,240,36],[-131,192,-81,231,35],
     [-123,182,-76,223,34],[-117,171,-70,214,33],[-111,160,-64,205,32],
     [-105,148,-58,196,31],[-100,134,-53,188,30],[-95,120,-47,179,29],
     [-91,105,-41,171,28],[-88,89,-35,162,27],[-86,70,-29,154,26]],
    [[-38,50,-16,77,30],[-31,45,-8,72,31],[-26,39,0,68,32],
     [-21,33,10,65,33],[-16,26,18,61,34],[-11,19,27,56,35],
     [-6,11,36,51,35],[-3,1,42,42,34],[0,-9,48,32,32],
     [2,-21,54,23,31],[3,-32,59,14,30],[3,-45,64,5,29],
     [2,-59,70,-4,28],[0,-73,75,-14,27],[-6,-89,79,-23,26]],
    [[24,-94,66,-66,30],[28,-99,71,-73,31],[32,-104,78,-80,32],
     [35,-111,84,-86,33],[38,-117,91,-94,34],[41,-125,98,-103,34],
     [43,-133,100,-114,33],[44,-141,101,-124,32],[45,-149,103,-134,31],
     [46,-157,104,-144,30],[46,-166,105,-155,29],[45,-174,106,-165,28],
     [43,-182,105,-175,27],[42,-190,105,-186,26]],
  ];
  const ivory=0xf2f1eb, brass=0x9e9284;
  for(const stations of roofs) {
    for(let i=1;i<stations.length;i++) {
      const a=stations[i-1], b=stations[i];
      // The expo roofs step towards the water in broad overlapping white
      // vaults. The narrow clerestories sit in the shade of the next lip.
      const row=(s,t,y)=>V(mix(s[0],s[2],t),s[4]+y+2.5*sin(PI*t),mix(s[1],s[3],t));
      const point=(u,t,y)=>row(a,t,y).lerp(row(b,t,y),u);
      const skin=(out,c,t,y,t2,y2)=>
        out.quad(c,row(a,t,y),row(a,t2,y2),row(b,t2,y2),row(b,t,y));
      for(let j=0;j<6;j++){
        const l=-.058+j*.184,r=l+.184;
        // Rounded standing seam, bright upper sheet and a thin shaded return.
        skin(solid,0xf6f6f2,l,1.62,l+.032,1.81);
        skin(solid,j%2?0xf0f0ec:0xe8eae8,l+.032,1.81,r,1.21);
        skin(glass,0xe4eff0,r,1.21,r,1.62);
        if(j===0||j===5)skin(warm,0xffdab0,l,1.52,l,1.62);
      }
      for(const t of [-.058,1.046]) {
        skin(solid,0xf7f5f0,t,1.06,t,1.68);
        const front=t<0;
        const bevel=front?-.014:.014;
        solid.quad(front?0xa5a6aa:0xbfc0bf,row(a,t,1.06),row(a,t,1.06).setY(24.86),
          row(b,t,1.06).setY(24.86),row(b,t,1.06));
        skin(solid,brass,t,1.06,t+bevel,.81);
        skin(warm,front?0xffbc73:0xfed196,t+bevel,.81,t+bevel,.25);
        skin(solid,ivory,t+bevel,.25,t,-.25);
        if(front) {
          // Edge outriggers cast a second rhythm over the upper gallery.
          const foot=point(.26,t+.045,-.21).setY(25.14);
          solid.rod(0xf1f0eb,foot,point(.06,t-.019,.12),.38,.26,4);
          solid.rod(0xe0e1df,foot,point(.76,t-.019,.16),.31,.21);
        }
      }
    }
    // Close both ends with raked, pleated glazing.
    for(const station of [stations[0],stations[stations.length-1]]) {
      const end=(t,h)=>V(mix(station[0],station[2],t),h,mix(station[1],station[3],t));
      for(let j=0;j<14;j++) {
        const a=-.058+1.104*j/14, b=a+1.104/14;
        const top=t=>station[4]+1.36+2.5*sin(PI*t);
        glass.quad(j%3?0x416484:0x6d96ad,end(a,25),end(a,top(a)),end(b,top(b)),end(b,25));
        solid.rod(ivory,end(a,25),end(a,top(a)),.26,.22);
        warm.quad(0xffda9d,end(a,top(a)),end(b,top(b)),end(b,top(b)+.34),end(a,top(a)+.34));
      }
    }
  }
  // The stepped convention halls sit on three mapped podiums. Follow the
  // curved street edge with a continuous low canopy and cable-supported walk.
  const galleries=new Map([[-138.3,[7,11]],[13.7,[4,6]],[123.2,[10,16]]]);
  for(const b of buildings) {
    if(b.h!==25 || b.n || !galleries.has(b.p[0]))continue;
    const [start,end]=galleries.get(b.p[0]);
    const roof=[];
    for(let i=0;i<b.p.length;i+=2)roof.push(new THREE.Vector2(b.p[i],-b.p[i+1]));
    const slab=roof.map(p=>V(p.x,25.23,p.y));
    for(const [a,b,c] of THREE.ShapeUtils.triangulateShape(roof,[]))solid.tri(0xb7b9b4,slab[a],slab[b],slab[c]);
    for(let i=0;i<b.p.length;i+=2) {
      const j=(i+2)%b.p.length;
      const x=b.p[i],z=-b.p[i+1],dx=b.p[j]-x,dz=-b.p[j+1]-z;
      const len=Math.hypot(dx,dz);
      if(len<.1)continue;
      const at=(u,y,d)=>V(x+u*dx-dz*d/len,y,z+u*dz+dx*d/len);
      const stripe=(out,c,h,d,h2,d2)=>
        out.quad(c,at(0,h,d),at(1,h,d),at(1,h2,d2),at(0,h2,d2));
      stripe(solid,ivory,24.3,1.45,25.52,.75);
      stripe(solid,0xbbc4c3,25.52,.75,25.55,-.92);
      stripe(warm,0xffc885,23.62,1.45,24.3,1.45);
      stripe(solid,0x73523f,23.31,.09,23.62,1.45);
      stripe(solid,0x829393,13.75,1.1,14.51,.24);
      stripe(warm,0xf4b374,13.36,1.1,13.75,1.1);
      stripe(solid,ivory,8.66,.05,8.27,2.95);
      stripe(solid,0x966a50,8.27,2.95,7.69,2.95);
      stripe(warm,0xffd9a2,7.69,2.95,7.26,2.95);
      if(i/2>=start&&i/2<end){
        // Join the inward offsets at each corner instead of leaving cracks
        // between the different survey bearings.
        const normal=idx=>{
          const a=roof[idx-1],b=roof[idx],c=roof[idx+1];
          const prev=b.clone().sub(a).normalize(),next=c.clone().sub(b).normalize();
          const bisector=prev.clone().add(next).normalize();
          return new THREE.Vector2(-bisector.y,bisector.x).divideScalar(Math.max(.68,bisector.dot(prev)));
        };
        const n0=normal(i/2),n1=normal(i/2+1);
        const roofAt=(u,d,h)=>V(x+u*dx+mix(n0.x,n1.x,u)*d,h,z+u*dz+mix(n0.y,n1.y,u)*d);
        const band=(out,c,d,y,d2,y2)=>out.quad(c,roofAt(0,d,y),roofAt(0,d2,y2),
          roofAt(1,d2,y2),roofAt(1,d,y));
        band(solid,0x445b59,-32,25.48,-21,25.48);
        band(solid,0x577649,-21,25.48,-16,25.5);
        band(solid,ivory,-16,25.5,-11,28.3);
        band(glass,0x68868c,-11,28.3,-9,28.77);
        band(solid,0xf9f9f5,-9,28.77,-3,28.84);
        band(solid,0xedeeeb,-3,28.84,1.65,27.56);
        band(solid,0xdadeda,1.65,27.56,3.39,25.14);
        band(glass,0x648189,3.39,25.14,1.76,19.13);
        stripe(solid,0x59784b,17.6,2.07,19.13,1.76);
        stripe(solid,ivory,16.3,3.26,17.6,2.07);
        stripe(solid,0x304447,15.95,.1,16.3,3.26);
        const count=Math.max(1,Math.round(len/10));
        for(let k=0;k<count;k++){
          const u=k/count;
          const peak=roofAt(u,3.84,30.39);
          solid.rod(0xccd3d3,roofAt(u,3.55,17.31),peak,.25,.15);
          for(const sign of [-1,1]){
            solid.rod(0xc3cdcd,peak,roofAt(u+sign*.48/count,3.49,17.84),.143);
          }
          solid.rod(0xc6c9c5,roofAt(u,-15.8,26.03),roofAt(u,-6.7,29.17),.17);
          solid.rod(0xc6c9c5,roofAt(u,-6.7,29.17),roofAt(u,1.5,27.79),.17);
          const bed=roofAt(u+.5/count,-19,25.58);
          const h=1.82+noise(bed.x)*1.52;
          solid.ring(0x335441,bed,3.74,h*.61,6,4.55);
          solid.ring(k%3?0x517242:0x75944c,bed.clone().setY(25.58+h*.61),4.55,h*.39,6,.01);
        }
      }
      const count=Math.floor(len/10);
      for(let k=0;k<count;k++) {
        const u=(k+.46)/count;
        solid.rod(k%3?0xb59b7d:ivory,at(u,1,1.46),at(u,8.36,2.28),.56,.32,4);
        solid.quad(k%3?0xab8158:0xdbd4bf,at(u,8.24,.42),at(u+.51/len,8.24,.42),
          at(u+1.5/len,23.91,.92),at(u+.74/len,23.91,.92));
      }
    }
  }
  // The mapped octagonal pool on the promenade contains the Rain Oculus.
  // A shallow glass bowl sits inside two limestone steps and a bronze lip.
  const eye=V(-89.2,.28,8.25);
  solid.ring(0x927564,eye,12.9,.54,28);
  solid.ring(0xdac9ac,eye.clone().setY(.82),12.9,.04,28,11.62);
  glass.ring(0x4e95a0,eye.clone().setY(.86),11.62,.63,28,11.5);
  warm.ring(0xffdeaf,eye.clone().setY(1.49),11.58,.21,28,11.52);
  solid.ring(brass,eye.clone().setY(1.7),11.52,.05,28,11.16);
  glass.ring(0x319caa,eye.clone().setY(1.75),11.16,-.53,28,4.8);
  glass.ring(0x266188,eye.clone().setY(1.22),4.8,-.89,28,.85);
  for(let i=0;i<28;i++) {
    const a=i*TAU/28;
    solid.quad(0x92c0c8,circle(eye,11.16,a,1.53),circle(eye,4.8,a,.98),
      circle(eye,4.8,a+.018,.98),circle(eye,11.16,a+.018,1.53));
  }
  // The free-standing promenade cafés get wrap-around awnings and a timber
  // roof lantern over their existing frontages. Use the actual mapped corners.
  for(const b of buildings) {
    if(!['Bazin','Dallas Cafe & Bar','Da Paolo Gastronomia'].includes(b.n))continue;
    const outline=[];
    for(let i=0;i<b.p.length;i+=2)outline.push(V(b.p[i],b.h,-b.p[i+1]));
    const center=outline.reduce((sum,p)=>sum.add(p),V(0,0,0)).divideScalar(outline.length);
    const point=(i,k,y)=>outline[i%outline.length].clone().lerp(center,1-k).setY(y);
    for(let i=0;i<outline.length;i++) {
      const edge=(out,c,k,y,k2,y2)=>out.quad(c,point(i,k,y),point(i+1,k,y),
        point(i+1,k2,y2),point(i,k2,y2));
      edge(solid,0x553d33,1.02,.56,1.02,1.4);
      edge(solid,0xf7dec3,1.45,3.21,1.01,4.48);
      edge(warm,0xffc382,1.45,2.97,1.45,3.21);
      edge(solid,0x865443,1.02,4.48,1.02,5.9);
      edge(warm,0xffb16e,1.03,8.24,1.03,8.64);
      edge(solid,0xa36e4f,1.12,8.64,1.12,9.26);
      edge(solid,0xf5ead9,1.12,9.26,.65,10.32);
      solid.tri(0x704a3f,point(i,.65,10.32),point(i+1,.65,10.32),center.clone().setY(10.68));
      solid.rod(ivory,point(i,1.36,.42),point(i,1.36,3.58),.21,.17);
    }
  }
}

// Follow the actual bend around the bay. Each strand twists in the bridge's
// local frame so it stays centred over the deck, including on the curved sections.
function bridge({ solid, lamp, warm, glass }, data, anchors) {
  const path = [];
  for (let i = 0; i < data.length; i += 2) path.push(V(data[i], 8.8, -data[i+1]));
  const curve = new THREE.CatmullRomCurve3(path);
  const offset = (t,d,h) => {
    const tangent = curve.getTangentAt(t);
    return curve.getPointAt(t).addScaledVector(V(-tangent.z,0,tangent.x),d).setY(h);
  };
  const strip = (out,c,d1,h1,d2,h2) =>
    out.strip(c,54,(t,v) => offset(t,v?d2:d1,v?h2:h1));
  strip(solid,0xcfc1aa,-3.9,7.2,3.9,7.2);
  strip(solid,0x777d88,-3.9,6,3.9,6);
  for (const side of [-1,1]) {
    strip(solid,0x98aaba,side*3.9,6,side*3.9,7.3);
    strip(warm,0xffc76c,side*3.9,7.3,side*3.9,7.72);
    strip(glass,0x627d91,side*3.9,7.72,side*3.9,8.6);
    strip(solid,0xe5e3dc,side*3.9,8.6,side*3.9,8.9);
    strip(solid,0xa47e5b,side*2.31,7.27,side*2.83,7.27);
    strip(solid,0x596677,side*2.83,7.28,side*2.94,7.28);
    for(let i=0;i<68;i++){
      const t=i/68;
      solid.quad(0xa0adbc,offset(t,3.87*side,7.21),offset(t+.0007,3.87*side,7.21),
        offset(t+.0007,3.87*side,8.92),offset(t,3.87*side,8.92));
      const tile=(dx,dy)=>offset(t+.002+dy,side*1.43+dx,7.33);
      lamp.quad(i%2?0x4fa8bc:0xff8863,tile(-.31,0),tile(0,-.0012),tile(.31,0),tile(0,.0012));
    }
  }
  const strand = (t,phase,r=6.2) => {
    const a = TAU*t*11 + phase;
    return offset(t, r*cos(a),9.9 + r*sin(a));
  };
  for (const phase of [0,PI]) {
    for (let i = 0; i < 220; ++i) {
      const a = i/220, b=(i+1)/220;
      const p=phase+.25;
      lamp.rod(phase ? 0xba95ff : 0x67d7f4, strand(a,phase),strand(b,phase),.48);
      solid.rod(0xc5cfdb,strand(a,p,5.9),strand(b,p,5.9),.31);
      if (i%2 === 0) solid.rod(0xa8b8bd,strand(a,phase),strand(b,p,5.9),.21);
    }
  }
  // Translucent-looking, curved sail sections sit between the winding ribs.
  // Narrow gaps expose the deck and the coloured inlays along the centre.
  for(let i=0;i<22;i++) {
    const center=(i+.5)/22;
    const roof=(t,v,raise=0)=>offset(center+(t-.5)*(.035-.005*Math.abs(v)),v*3.04,
      13.93-1.31*v*v+.41*sin(t*PI)+raise);
    for(const sign of [-1,1]) {
      glass.strip(i%2?0x7fabb9:0x7693a7,5,(u,k)=>roof(u,sign*k));
      solid.strip(0xdfded1,5,(u,k)=>roof(u,sign*(.94+k*.08),.08));
      for(const t of [.11,.88]) {
        solid.strip(0xefe6d2,4,(v,k)=>roof(t+.034*k,sign*v,.11));
      }
      solid.rod(0xa8bac7,roof(.5,sign),offset(center,3.77*sign,7.33),.18);
    }
    warm.strip(0xffe2b5,5,(u,k)=>roof(u,(k-.5)*.11,.09));
  }
  for (const t of [.16,.36,.57,.78]) {
    const base = offset(t,0,0);
    solid.ring(0x968e88,base,2.2,5,10,2.8);
    solid.ring(0xb0a8a5,base.clone().setY(5),2.8,1.9,10,4.3);
    const deck = offset(t,6.5,7.27);
    solid.ring(0xc6b996,deck,5,.01,16,.01);
    solid.ring(0x966a54,deck.clone().setY(6.32),5,.93,18);
    lamp.ring(0xff9184,deck,5,.31,18);
    const along=curve.getTangentAt(t),out=V(-along.z,0,along.x);
    const at=(u,r,y)=>deck.clone().addScaledVector(out,r*cos((u-.5)*PI*1.33))
      .addScaledVector(along,r*sin((u-.5)*PI*1.33)).setY(y);
    glass.strip(0x6895a6,16,(u,k)=>at(u,4.9,7.56+1.06*k));
    solid.strip(0xf9d4a9,16,(u,k)=>at(u,4.91,8.62+.24*k));
    for(let i=0;i<7;i++)solid.rod(0xb1b8c0,at(i/6,4.89,7.37),at(i/6,4.89,8.86),.12);
    solid.rod(0x946f5b,base.clone().setY(2.1),at(.5,2.9,6.4),.96,.64,5);
  }
  anchors.helixA = path[0].clone().setY(8);
  anchors.helixB = path[path.length-1].clone().setY(8);
  anchors.helix = curve.getPointAt(.5).setY(8);
}

// These small footprints are the museum entrance and the two open
// promenade shelters. Rendering them as offices hides the reflecting pool.
const nearby=(flat,at,r)=>flat.every((x,i)=>i%2 || Math.hypot(x-at[0],flat[i+1]-at[1])<r);
export const museumShelter=(b,at)=>!!at && !b.n &&
  ((b.h===6 && b.c==='#506674') || (b.h===3 && b.c==='#ffffff')) && nearby(b.p,at,88);

function forecourt({solid,warm},data,at) {
  const terrace=(flat,y,c)=>{
    const ring=[];
    for(let i=0;i<flat.length;i+=2)ring.push(new THREE.Vector2(flat[i],-flat[i+1]));
    const faces=THREE.ShapeUtils.triangulateShape(ring,[]);
    const points=ring.map(q=>V(q.x,y,q.y));
    for(const [a,b,d] of faces)solid.tri(c,points[a],points[b],points[d]);
    return points;
  };
  // The three small mapped ponds are sheltered lotus beds. The open
  // bay and the inner reflecting pool keep their own water materials.
  for(const lake of data.water||[]){
    if(!nearby(lake,at,70))continue;
    const edge=terrace(lake,.58,0x406644);
    for(let i=0;i<edge.length;i++){
      const a=edge[i],b=edge[(i+1)%edge.length],len=a.distanceTo(b);
      solid.rod(0x8d8069,a,b,.28);
      for(let j=.5;j<len;j+=2.8){
        const bud=a.clone().lerp(b,j/len);
        bud.y=.78;
        solid.ring(i%2?0x5d843d:0x377351,bud,.65+noise(j+i)*.9,.32,6,.44);
      }
    }
  }
  for(const b of data.buildings){
    if(!museumShelter(b,at))continue;
    const entry=b.h===6, y=entry?4.08:3.64;
    const points=terrace(b.p,y,entry?0xd1c5ae:0xf1efe5);
    for(let i=0;i<points.length;i++){
      const a=points[i],d=points[(i+1)%points.length];
      const low=a.clone().setY(y-.5),end=d.clone().setY(y-.5);
      solid.quad(0xeee8d8,a,d,end,low);
      warm.rod(0xffdcaa,low,end,.12);
      const support=a.clone().lerp(d,.38).setY(y-.25);
      solid.rod(0x877e6f,support,support.clone().setY(0),entry ? .35 : .23);
    }
  }
}

function flower({ solid, lamp, glass, warm }, at) {
  const p = V(at[0],0,-at[1]);
  solid.ring(0xc4b69e,p,40,3,48,39);
  solid.ring(0xb9bdba,p.clone().setY(3),39,0,48,14);
  glass.ring(0x245352,p.clone().setY(3.13),36,.02,48,16.4);
  // The water garden surrounds the piers. Two crescent beds soften the
  // pond edge, leaving the approaches open.
  for(const angle of [.65,3.62]){
    solid.strip(0x648449,20,(u,k)=>circle(p,k?35.5:30-2.2*sin(PI*u),angle+1.79*u,3.28));
  }
  warm.ring(0xffdda0,p.clone().setY(3.19),36.45,.09,48,35.95);
  solid.ring(0xf1dfbf,p.clone().setY(2.75),40.2,.3,64,39.7);
  warm.ring(0xffb078,p.clone().setY(2.45),40,.28,64,40.1);
  solid.ring(0x996d56,p.clone().setY(.5),40.4,.7,64,40.2);
  // Water garden: irregular islands of lily pads, segmented bronze drain and
  // a series of low warm bollards on the outer circumference.
  for(let i=0;i<24;i++) {
    const a=TAU*i/24;
    const pole=circle(p,37.5,a,3.06);
    solid.ring(0x815543,pole,.36,.72,5);
    warm.ring(0xffda99,pole.clone().setY(3.78),.35,.64,5,.31);
    solid.quad(0x846f5b,circle(p,36.7,a,3.08),circle(p,39.55,a,3.08),
      circle(p,39.55,a+.0045,3.08),circle(p,36.7,a+.0045,3.08));
    for(let j=0;j<3;j++){
      const q=circle(p,30+4.72*noise(i+17*j),a+j*.052,3.25+noise(i+34*j)*.08);
      const radius=.6+noise(i*39+j)*.92;
      const bud=q.clone().setY(q.y+.06);
      for(let k=0;k<6;k++) {
        solid.tri(j===0?0x588653:0x286653,bud,circle(q,radius,k*PI/3),
          circle(q,radius,(k+1)*PI/3));
      }
      if(j===1 && i%2===0)solid.ring(0xf4c9b3,q.clone().setY(3.41),.48,.37,6,.13);
    }
  }
  // The glazed lobby sits behind splayed supports. Leave daylight
  // between the gallery shell and the reflecting pool.
  glass.ring(0x1b343a,p.clone().setY(3),15.8,8,40,13.8);
  solid.ring(0xa89e89,p.clone().setY(4),18.7,.67,40,18.7);
  solid.ring(0xebe6d8,p.clone().setY(4.67),18.7,0,40,15.1);
  warm.ring(0xffd9a5,p.clone().setY(4.05),18.79,.48,40,18.79);
  solid.ring(0xecece8,p.clone().setY(11),14,.5,36,7);
  glass.ring(0x355974,p.clone().setY(11.42),7.5,.02,36,.02);
  lamp.ring(0x84d8e7,p.clone().setY(11.4),8,.7,36,6.8);
  solid.ring(0xf5e9d6,p.clone().setY(12.14),8.31,.95,48,5.9);
  solid.ring(0x986e4d,p.clone().setY(12.08),5.9,1.01,48,5.86);
  glass.ring(0x153649,p.clone().setY(11.68),5.88,.02,48,.01);
  // Ten unequal galleries surround the rain oculus. The outer shell rolls
  // from a near-flat belly towards vertical at the tallest finger. Only
  // the recessed ends are glazed. A straight taper reads as a fan of fins.
  const tips=[56,49,42,34,28,24,24,26,34,45];
  const porcelain=0xf7f5ee, underside=0xe6e2d9;
  for (let i=0;i<10;i++) {
    const azimuth=TAU*i/10-.13, height=tips[i], reach=38.5+(height-27)*.14;
    const arc=1.08+.47*(height-24)/32;
    // u runs from drum to skylight, v across the finger, w across its depth.
    const pt=(u,v,w)=>{
      const t=u*arc;
      const r=7.1+(reach-7.1)*sin(t)/sin(arc)-w*(.5+6.4*u)-v*v*u*.58;
      const y=11.8+(height-11.8)*(1-cos(t))/(1-cos(arc))
        +w*(2.4+4.95*sin(PI*u)+1.42*u)+v*v*(.5-w)*u*1.1;
      return circle(p,r,azimuth+v*(.313-.055*u**4),y);
    };
    solid.sheet(underside,11,4,(u,t)=>pt(u,2*t-1,0));
    solid.sheet(porcelain,11,4,(u,t)=>pt(u,2*t-1,1));
    for(const sign of [-1,1]) {
      solid.sheet(0xc6c6c3,11,1,(u,k)=>pt(u,sign,k));
      // Narrow standing seams and a warm, recessed light below the lip.
      solid.strip(0xe0ded9,11,(u,k)=>pt(u,sign*(.96+.04*k),1.006));
      warm.strip(0xffe0af,6,(u,k)=>pt(.46+.54*u,sign*1.003,.78+.027*k));
    }
    const edge=(a,b,c,d,color)=>solid.strip(color,4,(t,k)=>pt(1,mix(a,b,t),k?c:d));
    edge(-1,1,0,.14,porcelain);
    edge(-1,1,.87,1,porcelain);
    for(const sign of [-1,1]){
      edge(.91*sign,sign,.14,.87,porcelain);
      solid.quad(0x777775,pt(1,.91*sign,.14),pt(1,.91*sign,.87),
        pt(.988,.91*sign,.87),pt(.988,.91*sign,.14));
    }
    solid.strip(0x142934,5,(t,k)=>pt(.993,(2*t-1)*.92,.13+.75*k));
    // A splayed dark support and a pair of slim braces meet each rib.
    solid.rod(0x393836,circle(p,17.2,azimuth,3.1),pt(.44,0,0),1.15,.93,5);
    for(const side of [-1,1])solid.rod(0xe1ddd0,circle(p,18.1,azimuth,4.66),pt(.32,side,0),.39);
  }
  // Stepped inner rim slopes towards the rainwater collector.
  solid.ring(porcelain,p.clone().setY(14.38),9.6,-.91,40,7.6);
  solid.ring(0xb5aba0,p.clone().setY(13.47),7.6,-.35,40,6.1);
  glass.ring(0x183646,p.clone().setY(13.11),6.1,-1.33,40,5.8);
}

// Fit the two Esplanade halls separately. The long axes are nearly perpendicular.
// Each shell has a glazed foyer, a band of copper fins and folded sunshades
// staggered above the glass. The glass remains visible between the shades.
function esplanade({solid,glass,warm},building) {
  const poly=building.p, pts=[];
  for(let i=0;i<poly.length;i+=2)pts.push([poly[i],-poly[i+1]]);
  const mean=i=>pts.reduce((sum,p)=>sum+p[i],0)/pts.length;
  const x=mean(0),z=mean(1);
  let xx=0,xz=0,zz=0;
  for(const [u,v] of pts) {
    xx+=(u-x)**2;
    zz+=(v-z)**2;
    xz+=(u-x)*(v-z);
  }
  const yaw=.5*Math.atan2(2*xz,xx-zz);
  const frame=pts.map(([u,v])=>[(u-x)*cos(yaw)+(v-z)*sin(yaw),-(u-x)*sin(yaw)+(v-z)*cos(yaw)]);
  const bounds=i=>{
    const ns=frame.map(p=>p[i]);
    // These are radii. Using the full span makes the two halls overlap,
    // extending the concert hall onto Esplanade Drive.
    return [(Math.max(...ns)+Math.min(...ns))/2,(Math.max(...ns)-Math.min(...ns))*.492];
  };
  const [du,ra]=bounds(0),[dv,rb]=bounds(1);
  const local=(u,v,y)=>V(x+(u+du)*cos(yaw)-(v+dv)*sin(yaw),y,z+(u+du)*sin(yaw)+(v+dv)*cos(yaw));
  const round=t=>Math.sign(t)*Math.pow(Math.abs(t),.915);
  const podium=(a,h,r=0)=>local((ra+r)*round(cos(a)),(rb+r)*round(sin(a)),h);
  const band=(out,c,y1,y2,r1,r2)=>out.strip(c,48,(u,k)=>podium(u*TAU,k?y2:y1,k?r2:r1));
  band(solid,0xbbab93,.6,2.2,.52,.54);
  band(glass,0x285472,2.2,12.6,-.65,-.11);
  band(solid,0xe4d6bd,2.2,2.3,.55,-.66);
  band(warm,0xffad68,4.8,5.2,-.12,-.12);
  band(solid,0xbf8462,5.2,5.6,-.12,.35);
  band(warm,0xffc786,11.6,12.14,.12,.18);
  band(solid,0xf7edda,12.14,12.79,.18,.44);
  band(solid,0xb69f88,12.79,12.83,.44,-.35);
  for(let i=0;i<56;i++) {
    const a=(i+.25)*TAU/56;
    solid.quad(i%4?0xb99372:0xe5d2b3,podium(a,2.15,.1),podium(a+.018,2.15,.1),
      podium(a+.04,11.65,.08),podium(a+.023,11.65,.08));
  }
  const top=building.h-12.5;
  const shell=(a,t,lift=0)=>{
    const arc=PI*.5*t;
    const unitU=round(cos(a))*cos(arc),unitV=round(sin(a))*cos(arc);
    return local((ra+lift)*unitU,(rb+lift)*unitV,12.5+(top+lift)*sin(arc));
  };
  const steps=57, rows=12;
  for(let i=0;i<steps;i++) {
    for(let j=0;j<rows;j++) {
      const a=(i+(j%2)*.5)*TAU/steps,da=TAU/steps;
      const t=j/rows;
      const p=(u,v,h=0)=>shell(a+u*da,t+v/rows,h);
      const color=noise(i*52+j*3);
      // A continuous inner dome sits behind a perforated shingle layer.
      const start=i*da;
      const pane=warmAt(i,j)?warm:glass;
      pane.quad(pane===warm?0xd4bc90:color>.4?0x515a5c:0x686d69,
        shell(start,t),shell(start+da,t),shell(start+da,t+1/rows),shell(start,t+1/rows));
      if(j===rows-1)continue;
      const crown=p(.48,.43,.55+.83*sin(t*PI));
      const left=p(-.03,.34,.25),right=p(1.03,.34,.25);
      const bottom=p(.5,-.61,.21),tip=p(.5,1.4,.3);
      solid.tri(color>.4?0xe8e5d5:0xd2d2c5,left,crown,tip);
      solid.tri(color>.4?0xc7c7b9:0xb0b0a4,crown,right,tip);
      solid.tri(0xb2b0a4,bottom,crown,left);
      solid.tri(0x858681,bottom,right,crown);
    }
  }
  // An elliptical smoke vent and stepped rim cap the highest part of each roof.
  function warmAt(i,j){return j<4 && (i+7*j)%6===1}
  for(const [out,c,t,h,t1,h1] of [[solid,0xe6d3af,.855,.52,.88,.85],[warm,0xffca8a,.88,.85,.907,.71],
    [glass,0x315063,.907,.71,1,.8]]) {
    out.strip(c,42,(u,k)=>shell(u*TAU,k?t1:t,k?h1:h));
  }
}

// The reservoir-facing elevation is steep. The other side sweeps down into
// the planting. Bend the ribs and glazing together inside the mapped base.
function conservatory({ solid, warm, glass }, b) {
  const [x,z,a,r,angle,count,lean] = b.n === 'Flower Dome'
    ? [571.076,-55.266,83.664,48.179,-.423277,16,.34]
    : [726.516,18.049,59.251,42.165,-.597412,11,.42];
  const point = (u,t,lift) => {
    const k = Math.sqrt(Math.max(0,1-u*u));
    const slope=cos(PI*t), crown=sin(PI*t);
    const along=(a+lift)*u;
    const across=(r+lift)*k*(slope+lean*crown*crown);
    return V(x+along*cos(angle)-across*sin(angle), (b.h*1.25+lift)*k*crown,
             z-along*sin(angle)-across*cos(angle));
  };
  // Glass panes follow the shell under the arched trusses. Intermittent
  // linen strips reflect daylight, echoing the movable shades inside.
  for(let i=0;i<32;i++) {
    for(let j=0;j<18;j++) {
      const tile=(u,t,h=.39)=>point(Math.sin(((i+u)/32-.5)*PI),(j+t)/18,h);
      const tint=[0x213c4a,0x456670,0x264554,0x406574][(i*13+j*7)%4];
      glass.quad(tint,tile(0,0),tile(1,0),tile(1,1),tile(0,1));
      if(i%6===3 && j>3 && j<11 && i>4 && i<28) {
        solid.quad(0xcbdbd7,tile(.05,.03,.62),tile(.94,.03,.62),tile(.94,.93,.62),tile(.05,.93,.62));
      }
    }
  }
  for (let j=0;j<count;j++) {
    const center=.948*(2*j/(count-1)-1);
    // Fan the arch feet along the water and gather them on the garden side.
    const u=t=>center*(.866+.134*cos(t*PI));
    solid.strip(0xfffdf5,18,(t,k)=>point(u(t)+(k-.5)*1.95/a,t,2.27));
    solid.strip(0xdee2dc,18,(t,k)=>point(u(t)-.975/a,t,k?2.27:.23));
    if (j%3 === 1) warm.strip(0xffda9a,18,(t,k)=>point(u(t)+.98/a,t,k?2.27:1.76));
  }
  for (let i=1;i<8;i++) {
    solid.strip(0xb2c5d6,24,(u,k)=>point((u-.5)*1.946,i/8+k*.005,.8));
  }
}

function pavilion({ glass, solid, warm }, building) {
  const base = V(0,building.h,0), polygon = building.p;
  for (let j = 0; j < polygon.length; j+=2) {
    base.x += polygon[j]; base.z -= polygon[j+1];
  }
  base.multiplyScalar(2/polygon.length).setY(building.h);
  const cap = (u,v,r=16) => circle(base,r*cos(v*PI/2),u*TAU,r*sin(v*PI/2));
  for (let i = 0; i < 24; ++i) {
    glass.strip(i%3 === 0 ? 0x475d6b : 0x344d5b,9,(v,k)=>cap((i+k)/24,v));
    solid.strip(0xc0c9cc,9,(v,k)=>cap((i+k*.037)/24,v,16.075));
  }
  warm.ring(0xffdb92,base.clone().setY(.1),16.2,1.08,36);
  solid.ring(0xf8f5ea,base.clone().setY(15.82),3.8,.55,20,.02);
}

// Slender satellite trees at the game's original obstacle discs around the
// Skyway. Their smaller crowns leave open air around the full-size sculptures.
function arboretum({solid, blossom, warm}, trees, mapped) {
  for (const { x, z, h } of trees) {
    const distance=Math.min(...mapped.map(p=>Math.hypot(p.x-x,p.z-z)));
    if(distance<7)continue; // The same tree appears in the survey.
    const p=V(x,0,z);
    const reach=Math.max(.13,Math.min(.284,(distance-7)/h));
    const at=(i,r,y)=>circle(p,h*r,TAU*i/8,h*y);
    // Alternating pinched, planted columns with bronze outriggers.
    solid.ring(0x496d40,p,h*.122,h*.38,8,h*.065);
    solid.ring(0x285a45,p.clone().setY(h*.38),h*.065,h*.39,8,h*.061);
    solid.ring(0x5f784c,p.clone().setY(h*.77),h*.061,h*.16,8,h*.117);
    solid.ring(0x6f4d53,p.clone().setY(h*.93),h*.118,.23,8,.01);
    warm.ring(0xffbb75,p.clone().setY(h*.918),h*.12,.57,8);
    for(let i=0;i<8;i++) {
      const root=at(i,.138,.025), waist=at(i-.67,.078,.67);
      const fork=at(i,.125,.895),tip=at(i+.58,reach,1);
      solid.rod(i%2?0x995e52:0x7f3e62,root,waist,.42,.31);
      solid.rod(0xad655b,waist,fork,.39,.34);
      solid.rod(0x99566d,fork,tip,.34,.25);
      blossom.rod(i%2?0xfdaf70:0xfc91b8,fork,at(i-.42,reach,1),.22,.15);
      blossom.rod(0xfeb876,tip,at(i-.42,reach,1),.19);
    }
  }
}

function grove({ solid, blossom, warm, glass }, trees, skyway) {
  for (const { x, z, h } of trees) {
    const p = V(x,0,z);
    const at = (i,r,y) => circle(p,r*h,TAU*i/12,h*y);
    // A planted, gently pinched trunk rather than a solid purple funnel.
    solid.ring(0x466f45,p,h*.132,h*.24,12,h*.076);
    solid.ring(0x274f40,p.clone().setY(h*.24),h*.076,h*.39,12,h*.06);
    solid.ring(0x457253,p.clone().setY(h*.63),h*.06,h*.27,12,h*.158);
    solid.ring(0x815d44,p.clone().setY(1.34),h*.204,.38,18,h*.132);
    warm.ring(0xffcb78,p.clone().setY(1.41),h*.206,.23,18);
    for (let i = 0; i < 12; i++) {
      const root=at(i,.15,.045),waist=at(i-.75,.078,.63);
      const fork=at(i,.15,.85),tip=at(i+.75,.398,1.04);
      const knee=at(i+.11,.243,.963);
      solid.rod(0x825673,root,waist,.57,.4);
      solid.rod(0xa65663,waist,fork,.48,.42);
      solid.rod(0x824165,fork,knee,.5,.4);
      solid.rod(0xa15f6b,knee,tip,.43,.34);
      blossom.rod(i%3===0?0xff926a:0xe2a6ff,fork,at(i-.25,.398,1.04),.35,.23);
      blossom.rod(0xff96d2,knee,at(i+.85,.313,1.012),.27);
      blossom.rod(0xd7a2ff,tip,at(i-.25,.398,1.04),.25);
      solid.rod(0xaa7287,knee,at(i+1.11,.243,.963),.38);
      solid.rod(0xb76987,at(i,.15,.89),at(i+.4,.19,1.01),.64,.4);
      // Irregular clumps of ferns occupy the gaps between steel ribs.
      for(let j=0;j<5;j++) {
        const seed=x+i*32+j*9,a=i-.55*j/5;
        const y=.18+j*.107, radius=.095-.006*j;
        solid.tri(noise(seed)>.35?0x527f48:0x86a543,at(a,radius,y+.08),
          at(a+.77,radius,y+.069),at(a+.3,radius+.018*noise(seed+61),y-.07));
      }
      if(h>40) {
        const roof=at(i,.171,.91),edge=at(i+1,.171,.91);
        glass.quad(0x366481,roof,edge,at(i+1,.168,.96),at(i,.168,.96));
        warm.quad(0xffc37c,roof,edge,at(i+1,.17,.922),at(i,.17,.922));
      }
    }
    warm.ring(0xffcf92,p.clone().setY(h*.73),h*.103,.9,18);
    solid.ring(0x844c62,p.clone().setY(h*.945),h*.168,.85,18,.02);
    solid.ring(0x35546a,p.clone().setY(h*.98),h*.137,.6,12,.01);
    blossom.ring(0xf198be,p.clone().setY(h*.978),h*.15,.46,16);
  }
  if(!skyway)return;
  const pts=[];
  for(let i=0;i<skyway.length;i+=2)pts.push(V(skyway[i],22,-skyway[i+1]));
  const path=new THREE.CatmullRomCurve3(pts);
  const point=(t,offset,y)=>{
    const tangent=path.getTangentAt(t);
    return path.getPointAt(t).addScaledVector(V(-tangent.z,0,tangent.x),offset).setY(y);
  };
  solid.strip(0xd0a878,120,(t,k)=>point(t,k?1.23:-1.23,22));
  for (const sign of [-1,1]) {
    const rail=(batch,c,y0,y1)=>batch.strip(c,120,(t,k)=>point(t,sign*1.23,k?y1:y0));
    rail(solid,0xa16f43,21.38,22);
    rail(glass,0x7796ab,22,23);
    rail(warm,0xffc175,23,23.28);
    for(let i=1;i<50;i++) {
      const t=i/50;
      solid.quad(0xe8ceaa,point(t,sign*1.27,21.86),point(t+.0011,sign*1.27,21.86),
        point(t+.0011,sign*1.27,23.26),point(t,sign*1.27,23.26));
    }
  }
  // Tension stays end on the closest tree, even on the return loops.
  for(let i=1;i<16;i++) {
    const anchor=point(i/16,0,22.06);
    const distance=t=>Math.hypot(anchor.x-t.x,anchor.z-t.z);
    const tree=trees.filter(t=>t.h>30).reduce((a,b)=>distance(b)<distance(a)?b:a,trees[0]);
    solid.rod(0xccb9a8,anchor,V(tree.x,tree.h*.79,tree.z),.125);
  }
}

export function signatureLandmarks(data, group, anchors, trees, nightHooks, updaters=[], mappedTrees=[]) {
  const L = data.landmarks;
  const parts = { solid: new Faces(), glass: new Faces(), warm: new Faces(), lamp: new Faces(),
    rooms:new Faces(true), wood:new Faces(true), water:new Faces(true), shade:new Faces(true), blossom:new Faces() };
  if (anchors.skypark) {
    resort(parts);
    podiums(parts);
    shoppes(parts,data.buildings);
    hotel(parts, 76.08,146.90,.60,29.2,26,1);
    hotel(parts,132.6,45.45,.435,30.3,25,2);
    hotel(parts,163.95,-53.4,.265,26.6,15.6,3);
  }
  const apple = data.buildings.find(b => b.n === 'Apple Marina Bay Sands');
  if (apple) pavilion(parts,apple);
  for (const b of data.buildings) {
    if (b.n === 'Flower Dome' || b.n === 'Cloud Forest') conservatory(parts,b);
    if (b.n === 'Esplanade Concert Hall' || b.n === 'Esplanade Theatre') esplanade(parts,b);
  }
  if (mappedTrees.length) arboretum(parts,trees,mappedTrees);
  if (trees.length) grove(parts,mappedTrees.length?mappedTrees:trees,L.skyway);
  if (L.helix) bridge(parts,L.helix,anchors);
  if (L.artScience) {
    forecourt(parts,data,L.artScience);
    flower(parts,L.artScience);
  }

  const common = { vertexColors: true, side: THREE.DoubleSide };
  const dusk={value:0};
  const solid = new THREE.MeshStandardMaterial({ ...common, roughness:.64, metalness:.05 });
  const glass = glaze(new THREE.MeshStandardMaterial({ ...common, roughness:.24, metalness:.17 }),dusk);
  const warm = new THREE.MeshBasicMaterial(common);
  const lamp = new THREE.MeshBasicMaterial(common);
  const blossom=new THREE.MeshBasicMaterial(common);
  const mats = { solid, glass, warm, lamp, blossom };
  if(anchors.skypark) {
    Object.assign(mats,terraceFinishes(common,dusk,updaters));
    mats.rooms=glaze(new THREE.MeshStandardMaterial({...common,roughness:.24,metalness:.17}),dusk,true);
  }
  for (const [key, out] of Object.entries(parts)) {
    if (out.index.length) group.add(out.mesh(mats[key],'Bay architecture • '+key));
  }
  const lighting = night => {
    dusk.value=+night;
    if(mats.water)mats.water.color.setScalar(night?.78:1.14);
    blossom.color.setScalar(night?1.16:.49);
    warm.color.setScalar(night ? .94 : .41);
    lamp.color.setScalar(night ? 1.22 : .72);
    solid.emissive.setHex(night ? 0x24212b : 0);
    glass.emissive.setHex(night ? 0x0a1a25 : 0);
  };
  lighting(false);
  nightHooks.push(lighting);
  updaters.push((t,dt,night)=>{
    if(night)blossom.color.setRGB(1.12+.16*sin(.72*t),.78+.18*cos(.48*t),1.15+.22*cos(.72*t));
  });
}
