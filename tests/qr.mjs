import test from 'node:test';
import assert from 'node:assert/strict';
import { inviteQR } from '../public/js/invite.js';

// Read the actual canvas drawing commands, without access to the encoder's
// internal matrix. Check the quiet zone and every pixel of each module.
function render(value) {
  const before = globalThis.document;
  let pixels;
  const canvas = {
    setAttribute() {},
    getContext(kind) {
      assert.equal(kind, '2d');
      pixels = new Uint8Array(canvas.width * canvas.height).fill(2);
      return {
        fillRect(x, y, width, height) {
          const rgb = this.fillStyle.match(/[0-9a-f]{2}/gi).map(s => parseInt(s, 16));
          assert.ok(rgb.every(x => x < 50) || rgb.every(x => x > 205), 'low contrast');
          const dark = Number(rgb[0] < 50);
          for (let row = y; row < y + height; row++) {
            const start = row * canvas.width + x;
            pixels.fill(dark, start, start + width);
          }
        }
      };
    }
  };
  globalThis.document = { createElement(tag) { assert.equal(tag, 'canvas'); return canvas; } };
  try { assert.equal(inviteQR(value), canvas); }
  finally {
    if (before === undefined) delete globalThis.document;
    else globalThis.document = before;
  }
  const w = canvas.width, scale = w / 45;
  assert.ok(w === canvas.height && Number.isInteger(scale) && scale > 0);
  const grid = Array.from({ length: 37 }, () => Array(37));
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const r = Math.floor(y / scale) - 4, c = Math.floor(x / scale) - 4;
    const v = pixels[y * w + x];
    if (v > 1) assert.fail('unpainted pixel');
    if (r < 0 || c < 0 || r > 36 || c > 36) {
      if (v) assert.fail('non-white quiet zone');
    } else {
      grid[r][c] ??= v;
      if (v !== grid[r][c]) assert.fail('inconsistent module');
    }
  }
  return grid;
}

const integer = digits => Number.parseInt(digits.join(''), 2);
const span = (n, start = 0) => Array.from({ length: n }, (_, i) => start + i);

// Version 5 has no version field. Read both independent copies of the
// format word against the eight fixed L-level format codewords.
function readMask(a) {
  const one = integer([...a[8].slice(0, 6), a[8][7], a[8][8], a[7][8], ...span(6).map(i => a[5-i][8])]);
  const two = integer([...span(7).map(i => a[36-i][8]), ...a[8].slice(29)]);
  assert.equal(one, two, 'format words differ');
  const masks = [0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976];
  const mask = masks.indexOf(one);
  assert.notEqual(mask, -1, 'invalid level L format');
  return mask;
}

function verifyPatterns(a) {
  const finder = ['1111111','1000001','1011101','1011101','1011101','1000001','1111111'];
  for (const [r, c] of [[0,0],[30,0],[0,30]]) {
    assert.deepEqual(a.slice(r, r+7).map(row => row.slice(c, c+7).join('')), finder);
    for (const i of span(8)) {
      assert.equal(a[r ? 29 : 7][c ? 29 + i : i], 0);
      assert.equal(a[r ? 29 + i : i][c ? 29 : 7], 0);
    }
  }
  assert.deepEqual(a.slice(28, 33).map(row => row.slice(28, 33).join('')),
    ['11111','10001','10101','10001','11111']);
  assert.equal(a[29][8], 1);
  for (const i of span(21, 8)) {
    assert.equal(a[i][6], Number(i % 2 === 0));
    assert.equal(a[6][i], a[i][6]);
  }
}

function masked(r, c, mask) {
  const p = r*c;
  return [
    (r+c)%2 === 0, r%2 === 0, c%3 === 0, (r+c)%3 === 0,
    Math.floor(r/2)%2 === Math.floor(c/3)%2, p%6 === 0,
    p%6 < 3, ((r+c)%2 === 1) === (p%3 === 1)
  ][mask];
}

// Evaluate the received polynomial at all 26 Reed-Solomon roots using
// log/antilog tables. No correction: even a single bad module must fail.
function parity(bytes) {
  const power = [], log = [];
  for (let i = 0, x = 1; i < 255; i++) {
    power[i] = x;
    log[x] = i;
    x *= 2;
    if (x >= 256) x ^= 0x11d;
  }
  for (const root of span(26)) {
    let syndrome = 0;
    bytes.forEach((v, i) => {
      if (v) syndrome ^= power[(log[v] + root * (bytes.length - 1 - i)) % 255];
    });
    assert.equal(syndrome, 0, 'Reed-Solomon syndrome ' + root);
  }
}

function decode(a) {
  verifyPatterns(a);
  const mask = readMask(a);
  const data = [];
  // Rank all non-functional cells by stripe, scan line and column.
  for (let r = 0; r < 37; r++) for (let c = 0; c < 37; c++) {
    if (r === 6 || c === 6 || (r < 9 && (c < 9 || c >= 29)) || (r >= 29 && c < 9)
      || (r >= 28 && r <= 32 && c >= 28 && c <= 32)) continue;
    const x = 36 - c - Number(c < 6);
    const stripe = Math.floor(x / 2);
    const rank = stripe * 74 + (stripe % 2 ? r : 36-r) * 2 + x % 2;
    data.push({ rank, bit: a[r][c] ^ Number(masked(r, c, mask)) });
  }
  const bits = data.sort((a, b) => a.rank - b.rank).map(v => v.bit);
  assert.equal(bits.length, 134 * 8 + 7);
  assert.deepEqual(bits.slice(-7), Array(7).fill(0));
  const read = (at, size) => integer(bits.slice(at, at+size));
  const bytes = span(134).map(i => read(i*8, 8));
  parity(bytes);
  assert.equal(read(0, 4), 4, 'byte mode');
  const length = read(4, 8);
  assert.ok(length <= 106);
  assert.equal(read(12 + length*8, 4), 0, 'terminator');
  bytes.slice(length+2, 108).forEach((v, i) => assert.equal(v, i%2 ? 0x11 : 0xec));
  const payload = Buffer.from(span(length).map(i => read(12 + 8*i, 8)));
  return { mask, payload };
}

const web = 'http://192.168.1.20:8080/fly?room=BAY27';
const native = 'skyport-bay://join?host=192.168.1.20:8080&room=BAY27';

test('web and iOS join QR codes decode to the exact requested bytes', t => {
  for (const url of [web, native, 'https://chewhongjun.com/ar/?mission=race&room=GATE27']) {
    const { mask, payload } = decode(render(url));
    assert.deepEqual(payload, Buffer.from(url));
    t.diagnostic(url.split(':')[0] + ' · version 5-L, mask ' + mask + ', ' + payload.length + ' bytes');
  }
});

test('QR capacity counts encoded bytes and rejects overflow', () => {
  const max = '\u00e9'.repeat(53);
  assert.deepEqual(decode(render(max)).payload, Buffer.from(max));
  assert.throws(() => render(max + 'a'), RangeError);
});

test('independent decoder detects damaged format and data modules', () => {
  const grid = render(web);
  grid[8][0] ^= 1;
  assert.throws(() => decode(grid), /format words differ/);
  grid[8][0] ^= 1;
  grid[36][36] ^= 1;
  assert.throws(() => decode(grid), /Reed-Solomon syndrome/);
});
