// Architectural details generated from the edges of the OSM footprint. Geometry
// is batched by material rather than per building, including the iOS export.
import * as THREE from 'three';
import { facadeSeed } from './facades.js';
import { filterFixtures } from './quay-finishes.js';

const box = new THREE.BoxGeometry();
const deliveryPad = /^(One Raffles Place Tower 1|Marina Bay Financial Centre Tower 1|Millenia Tower)$/;
const flatOfficeRoofs=new Set(['bank','tung','maybank','land','quay','union','oue','arcade','chevron','china']);
const palette = [0xffc487, 0x99ccff, 0xffe3ba, 0x97c7cf, 0xff9969, 0xe9dfff];
const metal = [0x859cac, 0xc2c3c1, 0x68849f, 0xb38058, 0xbfb9ae, 0x658a9b];
const hash = x => { const h = Math.sin(x * 56.23) * 14812.56; return h - Math.floor(h); };
const tint = new THREE.Color();

function batch(name, luminous) {
  const positions = [], normals = [], colors = [], indices = [];
  function block(x, y, z, w, h, d, angle, rgb, gain = 1) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const p = box.attributes.position.array, n = box.attributes.normal.array;
    const base = positions.length / 3;
    tint.set(rgb).multiplyScalar(gain);
    for (let i = 0; i < p.length; i += 3) {
      const X = p[i] * w, Z = p[i + 2] * d;
      positions.push(x + c * X - s * Z, y + p[i + 1] * h, z + s * X + c * Z);
      normals.push(c * n[i] - s * n[i + 2], n[i + 1], s * n[i] + c * n[i + 2]);
      colors.push(tint.r, tint.g, tint.b);
    }
    for (const index of box.index.array) indices.push(index + base);
  }
  // Flush cooling fan with a raised metal collar. It lives in the same
  // solid batch as the enclosure. Three rings share the rim vertices.
  function fan(x,y,z,r) {
    const base=positions.length/3, steps=10;
    positions.push(x,y+.045,z);
    normals.push(0,1,0);
    colors.push(.16,.2,.25);
    for(const [ring,radius] of [.22,.85,1].entries()) {
      for(let i=0;i<steps;i++) {
        const phase=i*2*Math.PI/steps;
        positions.push(x+Math.cos(phase)*r*radius,y+(ring===2?.14:.045),z+Math.sin(phase)*r*radius);
        normals.push(0,1,0);
        const tone=ring===2?.54:ring===0?.135:i%2?.016:.055;
        colors.push(tone*.86,tone*.95,tone);
        const j=base+1+steps*ring+i, k=base+1+steps*ring+(i+1)%steps;
        if(ring===0) indices.push(base,k,j);
        else indices.push(j-steps,k,j,k-steps,k,j-steps);
      }
    }
  }
  function mesh() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    const material = luminous
      ? new THREE.MeshBasicMaterial({ vertexColors: true })
      : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.12 });
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.receiveShadow = !luminous;
    return mesh;
  }
  return { block, mesh, fan };
}

function edges(flat) {
  const sides = [];
  for (let i = 0; i < flat.length; i += 2) {
    const j = (i + 2) % flat.length;
    const x = flat[i], z = -flat[i + 1], dx = flat[j] - x, dz = -flat[j + 1] - z;
    const len = Math.hypot(dx, dz);
    if (len < 0.1) continue;
    sides.push({ x, z, dx, dz, len, angle: Math.atan2(dz, dx) });
  }
  return sides;
}

// Two prominent towers receive different architectural screens. The bronze
// fins fan towards a corner, while the blue glass tower has a stepped lantern
// with a dark reveal. Neither adds more than five metres to the OSM roof.
function highRiseScreen(side,h,bronze,solid,lights) {
  const {x,z,dx,dz,len,angle}=side;
  if(len<8) return;
  const row=(batch,t,y,w,dy,d,rgb,gain=1)=>{
    batch.block(x+dx*t,h+y,z+dz*t,w,dy,d,angle,rgb,gain);
  };
  if(bronze) {
    const count=Math.ceil(len/2.5);
    for(let i=0;i<count;i++) {
      const t=(i+.5)/count;
      const crest=.8+4*t;
      const depth=7+11*(1-t);
      row(solid,t,(crest-depth)*.5,len/count*.52,crest+depth,1.52,0xc2926d);
      row(lights,t,crest-.21,len/count,.57,1.62,0xffc185,.88);
      row(lights,t,-depth+.6,.47,1.23,1.62,0xffb262,.71);
    }
  } else {
    row(solid,.5,-4.4,len,11.2,1.25,0x233449);
    row(lights,.5,-9.82,len,.66,1.5,0x87d1fd,.84);
    for(const [fraction,level] of [[.86,2.3],[.54,4.3]]) {
      row(solid,.5,level-1.08,len*fraction,2.14,1.1,0x5a7195);
      row(lights,.5,level,len*fraction,.53,1.32,0xb1d8ff,1.05);
    }
    const count=Math.ceil(len/3.3);
    for(let i=0;i<count;i++)
      row(solid,(i+.5)/count,-4.5,.52,10.8,1.54,0x9bb1b9);
  }
}

function roofDetails(buildings, solid, lights) {
  for (const { p, n, h, m = 0, site } of buildings) {
    // Selected flat roofs still have plant rooms. Sloped roofs and the
    // planted crowns use their own architecture in the waterfront batch.
    if(site&&!flatOfficeRoofs.has(site))continue;
    const height = h - m;
    if (height < 12 || h < 12) continue;
    const sides = edges(p);
    if (sides.length < 3) continue;
    const longest = sides.reduce((a, b) => a.len > b.len ? a : b);
    const podium=height<30 || h<35;
    if(podium && longest.len<60) continue;
    const seed = p[0] * 1.34 + p[1] * 2.76;
    // Match the broad ribs to the six profiles of the facade shader.
    const kind = Math.round(facadeSeed(p,n)*4096)%6;
    const color = palette[Math.floor(hash(seed + 7) * palette.length)];
    const tall = height > 105;
    const bronze=n==='Marina Bay Tower', lantern=n==='One Raffles Quay North Tower';
    // From CCW source polygons, exterior is to the right in (east,north)
    // and to the left in (east,south). Overhangs are limited to 0.8 m.
    if(!site)for (const { x, z, len, angle, dx, dz } of sides) {
      if (len < 6) continue;
      const mx = x + dx / 2, mz = z + dz / 2;
      if(bronze || lantern) highRiseScreen({x,z,len,angle,dx,dz},h,bronze,solid,lights);
      if (h>62 || len>18) solid.block(mx, h + 0.4, mz, len + 0.18, 1.2, 0.8, angle, metal[kind]);
      if (!tall) continue;
      if (kind !== 3 && kind !== 1 && !lantern) {
        const span=kind===5?.7:1;
        lights.block(mx,h-1.5,mz,len*span,.72,1.1,angle,color,.61);
      }
      if (len < 17) continue;
      if (kind === 2 || kind === 4) {
        const count = kind === 2 ? 2 : 3;
        for (let j = 1; j <= count; j++) {
          const y = m + (j / (count + 1)) * height;
          solid.block(mx, y, mz, len, 1.1, 1.4, angle, metal[kind]);
          solid.block(mx, y-1.13, mz, len, 1.16, 1.02, angle, 0x29374b);
        }
      } else {
        const count = Math.min(7, Math.ceil(len / (kind===1||kind===3 ? 11 : 24)));
        for (let j = 0; j < count; j++) {
          const f = kind===0 && count>1 ? .03+.94*j/(count-1) : (j+.5)/count;
          const u = x + dx * f, v = z + dz * f;
          solid.block(u, h - height * 0.47, v, kind===1?1.5:.87, height * 0.94, 1.6, angle, metal[kind]);
          if (kind === 3 && (j === 0 || j === count - 1)) {
            lights.block(u, h - height * 0.23, v, 0.43, height * 0.46, 1.88, angle, color, 0.62);
          }
        }
      }
    }
    if (deliveryPad.test(n)) continue;
    // A circle inscribed at the area centroid bounds the penthouse even on
    // non-rectangular roofs. Skip concave footprints with an exterior centre.
    let area = 0, cx = 0, cz = 0;
    for (const {x, z, dx, dz} of sides) {
      const a = x * dz - z * dx;
      area += a; cx += a * (2*x + dx); cz += a * (2*z + dz);
    }
    if (Math.abs(area) < 500) continue;
    cx /= 3*area; cz /= 3*area;
    let r = 18, inside = false;
    for (const {x, z, dx, dz, len} of sides) {
      if ((z > cz) !== (z + dz > cz) && cx < x + (cz - z) * dx / dz) inside = !inside;
      const f = THREE.MathUtils.clamp(((cx - x)*dx + (cz - z)*dz) / (len*len), 0, 1);
      r = Math.min(r, Math.hypot(cx - x - dx*f, cz - z - dz*f));
    }
    if (!inside || r < 5) continue;
    const a = longest.angle, c = Math.cos(a), s = Math.sin(a);
    // Mechanical plant stays under the six-metre flight clearance. Paint
    // service pads, shadows, ducts and lift overruns in the local roof axes.
    function deck(u,v,y,w,d,depth,rgb,gain) {
      solid.block(cx+c*u-s*v,h+y,cz+s*u+c*v,w,depth,d,a,rgb,gain);
    }
    const cap=Math.min(3.6,r*.38);
    deck(0,0,.065,r*1.51,r*1.14,.15,0x293443);
    if(podium) {
      // Low sawtooth light wells and a shielded air handling duct.
      for(let i=-1;i<=1;i++) {
        const v=i*r*.34;
        deck(0,v,.91,r*1.31,r*.25,1.61,0x60728b);
        deck(0,v,1.77,r*1.27,r*.21,.18,0x394b57);
        const offset=v+.117*r;
        lights.block(cx-s*offset,h+1.44,cz+c*offset,r*1.18,.5,.22,a,0xffcc90,.31);
      }
    } else if(!site&&(kind===3||kind===4)) {
      // A rooftop terrace, with a planted perimeter and brass path lights,
      // distinguishes residential and hospitality from the office roofs.
      deck(0,0,.22,r*1.44,r*1.10,.23,0x9d8a74);
      deck(-.49*r,0,cap*.5,r*.32,r*.90,cap,0x607487);
      deck(-.49*r,0,cap+.1,r*.36,r*.92,.3,0xb9bfc2);
      deck(.12*r,0,.41,r*.67,r*.37,.23,0x23677e);
      for(const sign of [-1,1]) {
        const v=sign*.445*r;
        deck(.15*r,v,.78,r*.87,r*.125,1,0x486943);
        lights.block(cx+c*.15*r-s*v,h+1.27,cz+s*.15*r+c*v,r*.73,.12,.18,a,0xffcc8e,.76);
      }
    } else if(kind===1 || kind===5) {
      deck(0,0,cap*.5,r*1.24,r*.77,cap,metal[kind]);
      deck(0,0,cap-.45,r*1.27,r*.8,.71,0x2b4256);
      deck(0,0,cap+.12,r*1.30,r*.85,.29,0xcecaca);
      deck(0,0,cap+.81,r*.79,r*.41,1.3,0x556473);
      if(tall) lights.block(cx,h+cap+1.47,cz,r*.84,.29,r*.46,a,color,.44);
    } else {
      const large=r>=8.5 && h>62;
      deck(.43*r,0,cap*.5,.38*r,.85*r,cap,metal[kind]);
      deck(.43*r,0,cap+.11,.41*r,.89*r,.27,0xc3cace);
      deck(.09*r,0,.61,.084*r,.88*r,.84,0x8b97a3);
      const rows=large&&hash(seed+54)>.35?2:1;
      if(rows===1 && large) {
        for(const sign of [-1,1]) deck(-.31*r,sign*r*.36,.72,r*.65,r*.11,1.16,0x96a8af);
      }
      for(let j=0;j<rows;j++) {
        const u=-.31*r,v=(j-.5*(rows-1))*.51*r;
        deck(u,v,1.09,.6*r,.43*r,1.96,0x718792);
        deck(u,v,1.69,.62*r,.45*r,.46,0x253545);
        deck(u,v,2.09,.64*r,.46*r,.29,0xabb9bc);
        if(large) for(const offset of [-.145,.145]) {
          solid.fan(cx+c*(u+offset*r)-s*v,h+2.235,cz+s*(u+offset*r)+c*v,r*.131);
        }
      }
    }
  }
}

function promenade(data, solid, lights) {
  const [xmin, zmin, xmax, zmax] = data.meta.bounds;
  for (const flat of data.water) {
    if (flat.length < 150) continue;
    for (const {x, z, dx, dz, len, angle} of edges(flat)) {
      const mx = x + dx/2, mz = z + dz/2;
      if (mx < xmin + 3 || -mz < zmin + 3 || mx > xmax - 3 || -mz > zmax - 3 || len < 1) continue;
      const central = mx < 350 && mz > -800 && mz < 410;
      const quay=mx>-740 && mx<-495 && mz>-350 && mz<255;
      // The original six-metre path wrapped the narrow piers as well as
      // the promenade. Keep their piles exposed below a slim stone coping.
      const pier=quay && mz>-19 && mz<182;
      solid.block(mx, 0.65, mz, len+.28, 1.32, pier ? 1.14 : quay ? 3.34 : central ? 6 : 3, angle,
        quay ? 0x9f9b8f : central ? 0xd2bca1 : 0x998e7e);
      if (central) lights.block(mx, 1.36, mz, len, 0.15, quay?.25:1.2, angle, 0xffba72, 0.48);
      if (pier && mx>-689) continue;
      const count = Math.round(len / (central ? 27 : 55));
      for (let i = 0; i < count; i++) {
        const q = (i+0.5)/count, u = x+dx*q, v = z+dz*q;
        solid.block(u, 2.94, v, quay?.16:.42, 3.56, quay?.16:.42, angle, 0x49515a);
        lights.block(u, 4.75, v, quay?.57:1.5, quay?.32:1.02, quay?.57:1.5, angle, 0xffe0af, 1.45);
      }
    }
  }
  for (const r of data.roads) {
    if (!r.b) continue;
    const parts = edges(r.p);
    parts.pop(); // roads, unlike footprints, are open polylines
    for (const {x, z, dx, dz, len, angle} of parts) {
      if (len < 2) continue;
      const u = x + dx/2, v = z + dz/2;
      if (u < xmin || -v < zmin || u > xmax || -v > zmax) continue;
      solid.block(u, 7.9, v, len+0.2, 2.0, r.w, angle, 0x989b9b);
      if (len > 22) solid.block(u, 3.6, v, 3.5, 7.2, r.w*0.55, angle, 0x888b8d);
      for (const sign of [-1,1]) {
        const lateral = sign * r.w * 0.49 / len;
        lights.block(u-dz*lateral, 9.3, v+dx*lateral, len, 0.52, 0.7, angle, 0xffce92, 0.69);
      }
    }
  }
}

export function addDistrict(group, data, buildings,px) {
  const roof = batch('roofscape'), crown = batch('crownLights', true);
  const edge = batch('boardwalk'), lamps = batch('quayLights', true);
  roofDetails(buildings, roof, crown);
  promenade(data, edge, lamps);
  const solids = [roof.mesh(), edge.mesh()], lights = [crown.mesh(), lamps.mesh()];
  if(px)for(const fixtures of lights)filterFixtures(fixtures,px);
  group.add(...solids, ...lights);
  return night => {
    solids[0].material.color.set(night?0x8397b5:0xf2f4ff);
    lights[0].material.color.set(night?0xffffff:0xa5adb7);
    solids[1].material.color.set(night?0x576b83:0xffffff);
    lights[1].material.color.set(night?0xffffff:0xd5d5d5);
  };
}
