// Offline material atlas. The 3D model uses world-space UVs, so that every
// pane, blind, and lane marker is the same size across differently sized blocks.
import { crc32, deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const clamp = (x, m = 1) => Math.min(m, Math.max(0, x));
const fract = (x) => x - Math.floor(x);
const hash = (x, y) => fract(Math.sin(x * 76.31 + y * 287.1) * 32415.614);
const mix = (a, b, f) => a.map((v, i) => v + f * (b[i] - v));
function u32(n) {
  const word = Buffer.alloc(4);
  word.writeUInt32BE(n);
  return word;
}
function chunk(key, data) {
  const bytes = Buffer.concat([Buffer.from(key), data]);
  return Buffer.concat([u32(data.length), bytes, u32(crc32(bytes))]);
}
function paint(url, w, h, shader) {
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    let p = (w * 3 + 1) * y;
    rows[p++] = 1; // horizontal difference filter
    let prev = [0, 0, 0];
    for (let x = 0; x < w; x++) {
      const color = shader((x + 0.5) / w, (y + 0.5) / h).map(v => Math.round(clamp(v, 255)));
      for (let c = 0; c < 3; c++) rows[p++] = color[c] - prev[c];
      prev = color;
    }
  }
  writeFileSync(url, Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(w), u32(h), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]));
}

function facade(u, v) {
  const col = Math.floor(u * 48), row = Math.floor(v * 40);
  const x = fract(u * 48), y = fract(v * 40);
  const suite = hash(Math.floor(col / 4), row);
  const pane = hash(col, row + 13), floor = hash(76, row);
  // Spandrels, silver mullions and a recessed shadow at the slab.
  if (x < .046 || x > .956) return x < .02 ? [176, 188, 198] : [84, 104, 120];
  if (y < .11 || y > .87) return y > .93 ? [172, 184, 197] : [73, 91, 104];
  if (Math.abs(x - .5) < .014) return [47, 68, 85];
  const on = suite * .60 + pane * .24 + floor * .16 > .815;
  const bounce = (1 + Math.sin(Math.PI * (u * 12 + v * 4))) * .5;
  const reflection = mix([59, 94, 118], [172, 199, 221], bounce * .44 + pane * .25 + x * .17);
  if (!on) {
    if (y > .77 && hash(5, col) > .88) return [85, 132, 151];
    return reflection;
  }
  const tint = hash(Math.floor(col / 6), row + 43);
  const light = tint < .24 ? [165, 231, 255] : (tint < .6 ? [255, 224, 172] : [255, 182, 113]);
  const shade = y < .14 + .64 * hash(col, row + 8) ? .76 + .13 * Math.sin(y * 90) : 1;
  const shadow = (y > .67 && x > .3 && pane < .52) ? .42 : 1;
  return mix(reflection, light, shade * shadow * (.9 + .22 * pane - .35 * y));
}

function asphalt(u, v) {
  const side = v > .50;
  const r = Math.abs(v - .5) * 2;
  if (r > .86) return r < .925 ? [238, 175, 103] : [73, 66, 61];
  if (r < .06) return [179, 152, 120];
  if (Math.abs(r - .44) < .024 && fract(u * 19) < .45) return [177, 181, 170];
  const t = .5 + .5 * Math.cos(12 * Math.PI * u);
  let base = [50 + t * 46, 55 + t * 28, 70 + t * 5];
  for (let i = 1; i <= 10; i++) {
    const offset = hash(i, side ? 3 : 5) * .95 + .025;
    const x = Math.abs(u - offset), y = Math.abs(r - (i % 2 ? .66 : .26));
    const car = Math.max(0, 1 - x * 27 - y * 2.1);
    base = mix(base, side ? [255, 88, 52] : [220, 246, 255], car);
  }
  return base;
}

function water(u, v) {
  // Periodic wave trains at three angles for a seamless tile anchored to world metres.
  const x = Math.PI * 2 * u, y = Math.PI * 2 * v;
  const swell = Math.sin(x + 2 * y) * .56 + Math.cos(y * 5 - x) * .32;
  const chop = Math.sin(y * 29 + x * 3 + 3 * Math.sin(x * 5)) * .32
             + Math.sin(y * 67 - x * 5 + 1.5 * Math.sin(x * 17)) * .34
             + Math.cos(y * 43 + x * 13) * .34;
  const glimmer = Math.pow(clamp(chop * .62 + .47), 9);
  const lit = clamp(.42 + swell * .23 + chop * .28);
  // A muted jade basin in daylight, with the same blue-green shadows as
  // the low flight view. The native texture stays fixed to the shoreline.
  const body = mix([68, 111, 116], [157, 181, 163], lit);
  return mix(body, [184, 231, 231], glimmer * .34);
}

export function makeTextures(folder) {
  paint(new URL('WindowLights.png', folder), 1536, 1280, facade);
  paint(new URL('Boulevard.png', folder), 512, 64, asphalt);
  paint(new URL('Tide.png', folder), 512, 512, water);
}
