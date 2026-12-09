// Rasterises the app icon to PNG without dependencies (apple-touch-icon must be PNG).
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const render = (size) => {
  const s = size / 64;
  const px = Buffer.alloc(size * size * 3);
  const rect = (x, y, w, h, col, r = 0) => {
    const c = hex(col);
    for (let j = Math.floor(y * s); j < Math.ceil((y + h) * s); j++) for (let i = Math.floor(x * s); i < Math.ceil((x + w) * s); i++) {
      if (i < 0 || j < 0 || i >= size || j >= size) continue;
      if (r) {
        const cx = Math.min(Math.max(i / s, x + r), x + w - r), cy = Math.min(Math.max(j / s, y + r), y + h - r);
        if ((i / s - cx) ** 2 + (j / s - cy) ** 2 > r * r) continue;
      }
      px.set(c, (j * size + i) * 3);
    }
  };
  rect(0, 0, 64, 64, '#0b1220');
  rect(0, 44, 64, 20, '#163a5c');
  for (const x of [15, 28.5, 42]) rect(x, 20, 7, 26, '#f4f1ea');
  rect(11, 15, 44, 5, '#ff7a45', 2.5);
  rect(50, 7, 4, 4, '#39d0ff', 2);
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 3 + 1)] = 0; px.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
for (const n of [180, 192, 512]) writeFileSync(`web/icons/icon-${n}.png`, render(n));
console.log('icons written');
