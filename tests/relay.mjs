import test from 'node:test';
import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import { duplexPair } from 'node:stream';
import { request } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { createServer } from '../server/start.mjs';
import { Arena } from '../server/arena.mjs';

const room = 'BAY27';
const observer = { type: 'join', role: 'observer', room };
const pilot = { type: 'join', role: 'pilot', room, mission: 'tag', name: 'Jay' };
const pose = (x, y = 125, z = 80) => ({ type: 'pose', x, y, z, yaw: 0, stage: 1, score: 900 });

// A real HTTP parser and upgrade handshake over an in-memory pair. This also
// runs in CI environments where opening even a loopback connection is denied.
function host(t) {
  const server = createServer({ key: 'DESK' });
  t.after(() => server.close());
  const createConnection = () => {
    const [a, b] = duplexPair();
    for (const side of [a, b]) {
      for (const method of ['setNoDelay', 'setTimeout', 'setKeepAlive']) side[method] = () => side;
    }
    server.emit('connection', a);
    return b;
  };
  const get = (path, options = {}) => new Promise((resolve, reject) => {
    request('http://bay.test' + path, { createConnection, ...options }, response => {
      const parts = [];
      response.on('data', part => parts.push(part));
      response.on('end', () => resolve(new Response(response.statusCode === 304 ? null : Buffer.concat(parts), {
        status: response.statusCode, headers: response.headers
      })));
    }).on('error', reject).end();
  });
  return { createConnection, get };
}

function clientFrame(op, payload, fin = true) {
  const data = Buffer.from(payload);
  const head = Buffer.alloc(data.length < 126 ? 2 : 4);
  head[0] = op | (fin ? 128 : 0);
  head[1] = 128 | (head.length === 2 ? data.length : 126);
  if (head.length === 4) head.writeUInt16BE(data.length, 2);
  const mask = randomBytes(4);
  for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
  return Buffer.concat([head, mask, data]);
}

async function open({ createConnection }) {
  const key = randomBytes(16).toString('base64');
  const req = request('http://bay.test/live', { createConnection, headers: {
    Connection: 'Upgrade', Upgrade: 'websocket', Origin: 'http://bay.test',
    'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': key
  } });
  const upgraded = once(req, 'upgrade', { signal: AbortSignal.timeout(3000) });
  req.end();
  const [response, socket] = await upgraded;
  assert.equal(response.statusCode, 101);
  assert.equal(response.headers['sec-websocket-accept'],
    createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64'));
  const ws = new EventEmitter();
  ws.send = data => socket.write(clientFrame(Buffer.isBuffer(data) ? 2 : 1, data));
  ws.close = () => socket.write(clientFrame(8, ''));
  ws.fragment = data => {
    const bytes = Buffer.from(JSON.stringify(data));
    const first = clientFrame(1, bytes.subarray(0, 10), false);
    socket.write(first.subarray(0, 3));
    socket.write(Buffer.concat([first.subarray(3), clientFrame(9, 'ping'), clientFrame(0, bytes.subarray(10))]));
  };
  const messages = [];
  let waiter = null;
  socket.on('data', bytes => {
    const op = bytes[0] & 15;
    const offset = bytes[1] === 126 ? 4 : bytes[1] === 127 ? 10 : 2;
    if (op === 8) {
      ws.emit('close', { code: bytes.length > 2 ? bytes.readUInt16BE(2) : 1000 });
      socket.end();
      return;
    }
    if (op === 10) return ws.emit('pong', bytes.subarray(offset).toString());
    if (op === 9) return socket.write(clientFrame(10, bytes.subarray(offset)));
    assert.equal(op, 1);
    const data = JSON.parse(bytes.subarray(offset));
    if (waiter && waiter.match(data)) {
      const { resolve, timer } = waiter;
      waiter = null;
      clearTimeout(timer);
      resolve(data);
    } else messages.push(data);
  });
  return {
    ws,
    send: (value, binary = false) => {
      const data = JSON.stringify(value);
      ws.send(binary ? Buffer.from(data) : data);
    },
    next: (type, filter = () => true) => {
      const match = msg => msg.type === type && filter(msg);
      const found = messages.findIndex(match);
      if (found >= 0) return Promise.resolve(messages.splice(found, 1)[0]);
      return new Promise((resolve, reject) => {
        waiter = { match, resolve, timer: setTimeout(() => {
          waiter = null;
          reject(new Error('Timed out waiting for ' + type));
        }, 3000) };
      });
    }
  };
}

test('HTTP serves map and health, keeps server sources and operator key private', async t => {
  const { get } = host(t);
  const data = await get('/data/marina.json');
  assert.equal(data.status, 200);
  assert.ok((await data.json()).buildings.length >= 2000);
  const headers = { 'If-None-Match': data.headers.get('etag') };
  assert.equal((await get('/data/marina.json', { headers })).status, 304);
  for (const path of ['/', '/c3?room=BAY27', '/fly?room=BAY27']) {
    const page = await get(path);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
  }
  assert.equal((await get('/server/start.mjs')).status, 404);
  assert.equal((await get('/..%2Fserver%2Fstart.mjs')).status, 404);
  assert.equal((await get('/live')).status, 426);
  assert.equal((await get('/health', { method: 'POST' })).status, 405);
  assert.deepEqual(await (await get('/health')).json(), { ok: true, rooms: 0, pilots: 0, observers: 0 });
});

test('WebSocket carries browser text and native binary poses, isolates rooms and roles', async t => {
  const base = await host(t);
  const [desk, phone, guest, other] = await Promise.all(Array.from({ length: 4 }, () => open(base)));
  const pong = once(desk.ws, 'pong');
  desk.ws.fragment({ ...observer, key: 'DESK' });
  assert.equal((await pong)[0], 'ping');
  phone.send({ ...pilot, room: ' bay27 ', mission: 'delivery', name: '甲<script> 🚁', key: 'DESK' }, true);
  guest.send({ ...observer, key: 'WRONG' });
  other.send({ ...observer, room: 'OTHER' });
  const [controller, pilotHello, viewer, isolated] =
    await Promise.all([desk, phone, guest, other].map(client => client.next('welcome')));
  assert.equal(controller.commander, true);
  assert.equal(controller.resume, undefined);
  assert.match(pilotHello.resume, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(pilotHello.resumed, false);
  assert.equal(pilotHello.commander, false);
  assert.equal(viewer.commander, false);
  assert.equal(isolated.commander, false);
  assert.equal(pilotHello.room, room);
  phone.send({ ...pose(104.5), yaw: 1.2, padding: 'x'.repeat(200) }, true);
  const state = await desk.next('state', s => s.players.some(p => p.x === 104.5));
  assert.equal(JSON.stringify(state).includes(pilotHello.resume), false);
  assert.equal(state.players.length, 1);
  assert.equal(state.players[0].id, pilotHello.id);
  assert.equal(state.players[0].name, '甲script');
  assert.equal(state.players[0].yaw, 1.2);
  assert.equal(state.players[0].score, 900);
  assert.equal(state.players[0].stage, 1);
  assert.equal(state.players[0].it, false);
  assert.deepEqual((await other.next('state')).players, []);
  for (const sender of [guest, phone]) {
    sender.send({ type: 'cmd', action: 'start' });
    assert.match((await sender.next('error')).message, /operator key/);
  }
  desk.send({ type: 'ack' });
  assert.match((await desk.next('error')).message, /pilots/);
  phone.send(pose(9000));
  assert.match((await phone.next('error')).message, /bounds/);
  assert.deepEqual(await (await base.get('/health')).json(), { ok: true, rooms: 2, pilots: 1, observers: 3 });
  phone.ws.close();
  const after = await desk.next('state', s => !s.players.length && s.events.some(e => e.text.includes('signed off')));
  assert.equal(after.players.length, 0);
});

test('commander assigns, pilot acknowledges and reports, arrival scores exactly once', async t => {
  const base = host(t);
  const [desk, phone] = await Promise.all([open(base), open(base)]);
  desk.send({ ...observer, key: 'DESK' });
  phone.send({ ...pilot, mission: 'explore' });
  await desk.next('welcome');
  const { id } = await phone.next('welcome');
  desk.send({ type: 'cmd', op: 'start' });
  desk.send({ type: 'cmd', op: 'order', unitId: id, p: { length: 3 } });
  assert.match((await desk.next('error')).message, /assignment/);
  desk.send({ type: 'cmd', op: 'order', unitId: id, p: [139, 240, -2], text: 'SkyPark' });
  const assigned = await phone.next('state', state => state.orders.length > 0);
  assert.equal(assigned.round.phase, 'active');
  assert.equal(assigned.orders[0].unitId, id);
  phone.send({ type: 'ack', orderId: assigned.orders[0].id });
  phone.send({ type: 'report' });
  const help = await desk.next('state', state => state.orders[0]?.ack && state.reports.length > 0);
  assert.equal(help.reports[0].unitId, id);
  desk.send({ type: 'cmd', op: 'ackReport', reportId: help.reports[0].id });
  phone.send(pose(139, 240, -2));
  const arrival = await phone.next('state', s => !s.orders.length && s.round.score > 0);
  assert.equal(arrival.round.score, 25);
  assert.equal(arrival.reports.length, 0);
  desk.send({ type: 'cmd', op: 'end' });
  const debrief = await desk.next('state', s => s.round.phase === 'debrief');
  assert.equal(debrief.round.table[0].orders, 1);
  assert.equal(debrief.round.score, 25);
});

test('native Node WebSocket and HTTP over loopback when permitted', async t => {
  const server = createServer({ key: 'TEST' });
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = '127.0.0.1:' + server.address().port;
  try {
    const result = await fetch('http://' + origin + '/health', { signal: AbortSignal.timeout(3000) });
    assert.equal(result.status, 200);
  } catch (err) {
    if (['EACCES', 'EPERM'].includes(err.cause?.code)) return t.skip('Loopback blocked by host policy');
    throw err;
  }
  const ws = new WebSocket('ws://' + origin + '/live');
  const signal = AbortSignal.timeout(3000);
  await once(ws, 'open', { signal });
  ws.send(JSON.stringify(pilot));
  const [event] = await once(ws, 'message', { signal });
  assert.equal(JSON.parse(event.data).type, 'welcome');
  ws.close();
});

test('bad joins and oversized frames close only the offending connection', async t => {
  const base = await host(t);
  const bad = await open(base);
  bad.send({ ...pilot, room: 'invalid room' });
  assert.match((await bad.next('error')).message, /room code/);
  const large = await open(base);
  const closed = once(large.ws, 'close');
  large.ws.send('x'.repeat(4097));
  assert.equal((await closed)[0].code, 1009);
  const good = await open(base);
  good.send(pilot);
  assert.equal((await good.next('welcome')).room, room);
});

function simulation() {
  let now = 0;
  const arena = new Arena({ key: 'DESK', clock: () => now });
  function join(msg) {
    const peer = {
      write(bytes) {
        const offset = bytes[1] === 126 ? 4 : bytes[1] === 127 ? 10 : 2;
        const data = JSON.parse(bytes.subarray(offset));
        if (data.type === 'welcome') { this.id = data.id; this.welcome = data; }
        if (data.type === 'state') this.state = data;
      },
      ping() {},
      close() { this.onLeave(); },
      fail(reason) { this.error = reason; this.close(); },
      send(value) { this.onActivity(); this.onMessage(value); }
    };
    arena.connect(peer);
    peer.send(msg);
    return peer;
  }
  return { arena, join, tick: (ms = 100) => { now += ms; arena.tick(); } };
}

test('five-second recovery rotates private tickets, preserves progress and rejects stale input', () => {
  const { arena, join, tick } = simulation();
  const flight = { ...pilot, mission: 'delivery', name: 'Kite' };
  const desk = join(observer);
  const a = join(flight);
  const token = a.welcome.resume;
  a.send({ ...pose(121), score: 250, stage: 2, seq: 8 });
  tick();
  a.close();
  tick(5000);
  assert.equal(desk.state.players.length, 0);
  const b = join({ ...flight, resume: token });
  assert.equal(b.id, a.id);
  assert.equal(b.welcome.resumed, true);
  assert.notEqual(b.welcome.resume, token);
  tick();
  const restored = desk.state.players[0];
  assert.deepEqual([restored.x, restored.score, restored.stage], [121, 250, 2]);
  assert.equal(JSON.stringify(desk.state).includes(b.welcome.resume), false);
  b.send({ ...pose(125), seq: 0 });
  b.send({ ...pose(126), seq: 1 });
  b.send({ ...pose(801), seq: 1 });
  b.send({ ...pose(802), seq: 0 });
  b.send(pose(803));
  a.send({ ...pose(804), seq: 9 });
  a.send({ type: 'report' });
  a.close();
  tick();
  assert.equal(desk.state.players[0].x, 126);
  assert.deepEqual(desk.state.reports, []);
  const replay = join({ ...flight, resume: token });
  assert.notEqual(replay.id, a.id);
  assert.equal(replay.welcome.resumed, false);
  assert.equal(arena.health().pilots, 2);
});

test('recovery requires matching room, callsign, role, mission and an unexpired ticket', () => {
  const { arena, join, tick } = simulation();
  const a = join(pilot);
  const resume = a.welcome.resume;
  a.close();
  assert.equal(arena.rooms.size, 0);
  for (const msg of [{ room: 'OTHER' }, { name: 'Another' }, { role: 'observer' }, { mission: 'delivery' }]) {
    const wrong = join({ ...pilot, resume, ...msg });
    assert.notEqual(wrong.id, a.id);
    wrong.close();
  }
  const fresh = join(pilot);
  assert.notEqual(fresh.id, a.id);
  fresh.close();
  tick(7999);
  const b = join({ ...pilot, resume });
  assert.equal(b.id, a.id);
  b.close();
  tick(8000);
  assert.equal(arena.tickets.size, 0);
  const expired = join({ ...pilot, resume: b.welcome.resume });
  assert.notEqual(expired.id, b.id);
  assert.equal(expired.welcome.resumed, false);
  arena.close();
  assert.equal(arena.tickets.size, 0);
});

test('a fresh connection cannot be displaced, a half-open connection can be reclaimed once', () => {
  const { arena, join, tick } = simulation();
  const original = join(pilot);
  original.send(pose(0));
  const resume = original.welcome.resume;
  const duplicate = join({ ...pilot, resume });
  assert.match(duplicate.error, /still connected/);
  assert.equal(arena.health().pilots, 1);
  tick(5000);
  const replacement = join({ ...pilot, resume });
  assert.equal(replacement.id, original.id);
  assert.equal(arena.health().pilots, 1);
  replacement.send(pose(300));
  original.send(pose(0));
  tick();
  assert.equal(replacement.state.players[0].x, 300);
});

test('returning tag pilot keeps score and cannot displace the current chaser', () => {
  const { join, tick } = simulation();
  const a = join(pilot), b = join({ ...pilot, name: 'Swift' });
  const c = join({ ...pilot, name: 'Wren' });
  for (let i = 0; i < 40; i++) {
    a.send(pose(0)); b.send(pose(50)); c.send(pose(400)); tick();
  }
  assert.equal(a.state.players[0].cooldown, 0);
  a.send(pose(0)); b.send(pose(40)); tick();
  assert.equal(a.state.players[0].score, 100);
  assert.equal(a.state.players[1].cooldown, 4);
  assert.equal(a.state.players[1].it, true);
  b.close();
  tick();
  assert.equal(a.state.players[0].it, true);
  a.close();
  tick(5000);
  const back = join({ ...pilot, resume: a.welcome.resume });
  back.send(pose(405));
  tick();
  const current = back.state.players.find(p => p.id === back.id);
  assert.equal(current.score, 100);
  assert.equal(current.it, false);
  assert.equal(current.cooldown, 4);
  assert.deepEqual(back.state.players.filter(p => p.it).map(p => p.id), [c.id]);
});

test('repeated impossible tag position jumps hold the last position and suspend catches', () => {
  const { join, tick } = simulation();
  const a = join(pilot), b = join({ ...pilot, name: 'Kite' });
  for (let i = 0; i < 45; i++) { a.send(pose(0)); b.send(pose(900)); tick(); }
  a.send(pose(450)); tick();
  a.send(pose(899)); tick();
  assert.equal(a.state.players[0].x, 450);
  assert.equal(a.state.players[0].cooldown, 4);
  assert.equal(a.state.players[0].score, 0);
  a.send(pose(459)); tick();
  assert.equal(a.state.players[0].x, 459);
});

test('tag requires separation, counts 3D distance, awards once and reassigns after disconnect', () => {
  const { join, tick } = simulation();
  const a = join(pilot), b = join({ ...pilot, name: 'Bea' });
  const c = join({ ...pilot, mission: 'explore' });
  const move = (bX, bY = 125) => {
    a.send(pose(0)); b.send(pose(bX, bY)); c.send(pose(1)); tick();
  };
  const players = () => a.state.players.map(p => [p.it, p.score]);
  for (let i = 0; i < 42; i++) move(0);
  assert.deepEqual(players(), [[true, 0], [false, 0], [false, 900]]);
  move(0, 175);
  assert.equal(a.state.players[0].score, 0);
  move(0, 170);
  assert.deepEqual(players(), [[false, 100], [true, 0], [false, 900]]);
  for (let i = 0; i < 41; i++) move(0, 170);
  assert.equal(a.state.players[1].score, 0);
  move(25, 170);
  move(0, 170);
  assert.deepEqual(players(), [[true, 100], [false, 100], [false, 900]]);
  a.close();
  tick();
  assert.equal(b.state.players[0].it, true);
  assert.equal(b.state.players[1].it, false);
});

test('join shield, cooldown, stale poses and room cleanup use the server clock', () => {
  const { arena, join, tick } = simulation();
  const a = join(pilot), b = join(pilot);
  for (let i = 0; i < 38; i++) {
    a.send(pose(0)); b.send(pose(i === 0 ? 50 : 44)); tick();
  }
  assert.equal(a.state.players[0].score, 0);
  for (let i = 0; i < 3; i++) { a.send(pose(0)); b.send(pose(44)); tick(); }
  assert.equal(a.state.players[0].score, 100);
  b.send(pose(50)); tick();
  b.send(pose(44)); tick();
  assert.equal(a.state.players[1].score, 0);
  for (let i = 0; i < 42; i++) { a.send(pose(0)); tick(); }
  assert.equal(a.state.players[1].score, 0);
  tick(8100);
  assert.match(b.error, /idle/);
  assert.equal(arena.health().pilots, 1);
  a.close();
  assert.equal(arena.rooms.size, 0);
});
