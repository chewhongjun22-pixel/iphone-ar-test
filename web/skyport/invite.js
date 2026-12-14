// Self-contained byte-mode QR, version 5-L. One Reed–Solomon block, 37×37
// modules, up to 106 UTF-8 bytes. No pilot URL is sent to a QR service.
const SIDE = 37;
const DATA = 108;
const ECC = 26;

function product(x, y) {
  let result = 0;
  while (y) {
    if (y & 1) result ^= x;
    x = (x << 1) ^ (x & 128 ? 0x11d : 0);
    y >>>= 1;
  }
  return result;
}

function encode(url) {
  const bytes = new TextEncoder().encode(url);
  if (bytes.length > DATA - 2) throw new RangeError('Use a shorter host address for the invite QR.');
  const block = new Uint8Array(DATA + ECC);
  block[0] = 0x40 | (bytes.length >> 4);
  block[1] = bytes.length << 4;
  // The trailing four zero bits are the terminator.
  bytes.forEach((b, i) => {
    block[i + 1] |= b >> 4;
    block[i + 2] = b << 4;
  });
  for (let i = bytes.length + 2; i < DATA; i++) block[i] = (i - bytes.length) % 2 ? 0x11 : 0xec;

  // Form the monic generator polynomial over GF(256).
  const g = new Uint8Array(ECC + 1);
  g[0] = 1;
  for (let i = 0, root = 1; i < ECC; i++, root = product(root, 2)) {
    for (let j = i + 1; j > 0; j--) g[j] ^= product(g[j - 1], root);
  }
  const work = block.slice();
  for (let i = 0; i < DATA; i++) {
    for (let j = 1; j <= ECC; j++) work[i + j] ^= product(work[i], g[j]);
  }
  block.set(work.subarray(DATA), DATA);
  return block;
}

const masks = [
  (x,y) => (x + y) % 2,
  (x,y) => y % 2,
  x => x % 3,
  (x,y) => (x + y) % 3,
  (x,y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2,
  (x,y) => x * y % 2 + x * y % 3,
  (x,y) => (x * y % 2 + x * y % 3) % 2,
  (x,y) => ((x + y) % 2 + x * y % 3) % 2
];

function symbol(block, mask) {
  const cells = Array.from({ length: SIDE }, () => Array(SIDE).fill(null));
  function square(cx, cy, size, rings) {
    for (let dy = -size; dy <= size; dy++) {
      for (let dx = -size; dx <= size; dx++) {
        const x = cx + dx, y = cy + dy;
        if (cells[y] && x >= 0 && x < SIDE)
          cells[y][x] = rings[Math.max(Math.abs(dx), Math.abs(dy))];
      }
    }
  }
  for (let i = 8; i < SIDE - 8; i++) cells[6][i] = cells[i][6] = 1 - (i % 2);
  for (const [x, y] of [[3,3], [3,33], [33,3]]) square(x, y, 4, [1,1,0,1,0]);
  square(30, 30, 2, [1,0,1]);

  // Format bits for level L and this mask, BCH(15,5), repeated twice.
  let fmt = (8 | mask) << 10;
  let rem = fmt;
  for (let bit = 14; bit >= 10; bit--) if ((rem >> bit) & 1) rem ^= 0x537 << (bit - 10);
  fmt ^= rem ^ 0x5412;
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> i) & 1;
    if (i < 8) cells[i < 6 ? i : i + 1][8] = cells[8][SIDE - 1 - i] = bit;
    else cells[8][i === 8 ? 7 : 14 - i] = cells[SIDE - 15 + i][8] = bit;
  }
  cells[SIDE - 8][8] = 1;

  let cursor = 0, up = true;
  for (let col = SIDE - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let row = 0; row < SIDE; row++) {
      const y = up ? SIDE - 1 - row : row;
      for (let x = col; x >= col - 1; x--) {
        if (cells[y][x] !== null) continue;
        const bit = (block[cursor >> 3] >> (7 - (cursor & 7))) & 1;
        cells[y][x] = bit ^ Number(masks[mask](x,y) === 0);
        cursor++;
      }
    }
    up = !up;
  }
  return cells;
}

function penalty(grid) {
  let score = 0, dark = 0;
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const v = grid[y][x];
      dark += v;
      if (x && y && grid[y][x-1] === v && grid[y-1][x] === v && grid[y-1][x-1] === v) score += 3;
    }
    for (const line of [grid[y], grid.map(row => row[y])]) {
      let run = 1, bits = 0;
      for (let i = 0; i < SIDE; i++) {
        run = line[i] === line[i-1] ? run + 1 : 1;
        score += run === 5 ? 3 : run > 5 ? 1 : 0;
        bits = ((bits << 1) | line[i]) & 0x7ff;
        if (i >= 10 && (bits === 0x5d0 || bits === 0x05d)) score += 40;
      }
    }
  }
  return score + 10 * Math.floor(Math.abs(20 * dark / (SIDE * SIDE) - 10));
}

// Invites carry the room and host only. Never include an operator key, a
// network credential or individual pilot information. Native invitations
// are limited to the same private event LAN as the unsigned iPhone build.
export function nativeInvite(origin, room) {
  if (typeof room !== 'string' || !/^[A-Z0-9_-]{1,12}$/.test(room)) return '';
  let parsed;
  try { parsed = new URL(origin); } catch { return ''; }
  if (parsed.protocol !== 'http:' || parsed.username || parsed.password) return '';
  const host = parsed.hostname;
  const v4 = host.split('.').map(Number);
  const privateIP = v4.length === 4 && v4.every(n => Number.isInteger(n) && n >= 0 && n <= 255)
    && (v4[0] === 10 || (v4[0] === 192 && v4[1] === 168) ||
        (v4[0] === 172 && v4[1] >= 16 && v4[1] <= 31));
  const localName = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.local$/i.test(host);
  if (!privateIP && !localName) return '';
  const port = parsed.port || '80';
  if (Number(port) < 1) return '';
  const link = 'skyport-bay://join?host=' + host + ':' + port + '&room=' + room;
  return link.length <= DATA - 2 ? link : '';
}

export function inviteQR(url) {
  const block = encode(String(url));
  let best, low = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const cells = symbol(block, mask);
    const score = penalty(cells);
    if (score < low) { best = cells; low = score; }
  }
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'Scan to join this flight room');
  const px = 8;
  canvas.width = canvas.height = (SIDE + 8) * px;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#081119';
  best.forEach((row, y) => row.forEach((v, x) => {
    if (v) ctx.fillRect((x + 4) * px, (y + 4) * px, px, px);
  }));
  return canvas;
}
