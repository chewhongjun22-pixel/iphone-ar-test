// Usage: node scripts/airshow.mjs [room=AIRSHOW] [pilots=12] [port=8080]
// Runs on the same computer as the relay. No commander key is needed.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const routes = JSON.parse(readFileSync(new URL('../public/data/missions.json', import.meta.url)));
const names = ['Kite', 'Swift', 'Ibis', 'Tern', 'Lark', 'Heron', 'Puffin', 'Robin', 'Crane', 'Finch', 'Jay', 'Wren'];
const clamp = (n, limit) => Math.max(-limit, Math.min(n, limit));
const range = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// Synthetic positions for event rehearsal and network tests. This controller
// follows a scripted route, independently of the game clients' flight physics.
export class ShowPilot {
  constructor(index) {
    this.name = 'Bot ' + names[index];
    this.mission = ['explore', 'delivery', 'tag'][index % 3];
    this.slot = Math.floor(index / 3);
    this.pos = { x: -245, y: 125, z: 80 };
    this.score = this.stage = this.dwell = this.yaw = this.seconds = 0;
    this.route = routes[this.mission];
    this.order = null;
    this.players = [];
  }

  join(room) {
    return { type: 'join', role: 'pilot', name: this.name, mission: this.mission, room };
  }

  read(message) {
    if (message.type === 'welcome') this.id = message.id;
    if (message.type !== 'state') return;
    this.players = message.players;
    const order = message.orders.find(o => o.unitId === this.id);
    const respond = order && !order.ack && this.order?.id !== order.id;
    this.order = order;
    if (respond) return { type: 'ack', orderId: order.id };
  }

  tagGoal() {
    const me = this.players.find(p => p.id === this.id);
    if (me?.it) {
      const other = this.players.filter(p => p.id !== me.id && p.mission === 'tag');
      if (other.length) return other.sort((a, b) => range(this.pos, a) - range(this.pos, b))[0];
    }
    const a = this.seconds * (0.17 + this.slot * 0.012) + this.slot * Math.PI / 2;
    return { x: -300 + Math.cos(a) * 173, y: 130 + 35 * Math.sin(a * 1.6), z: -164 + Math.sin(a) * 166 };
  }

  step(dt) {
    this.seconds += dt;
    const p = this.pos;
    const checkpoint = this.route?.[this.stage];
    const goal = this.order || checkpoint || this.tagGoal();
    const dx = goal.x - p.x, dz = goal.z - p.z, d = Math.hypot(dx, dz);
    // Cross the city above the 305 m skyline, then descend to the roof.
    // Tag pilots stay over the bay unless the commander assigns a waypoint.
    const transit = (this.route || this.order) && d > 1;
    const cruise = 325 + this.slot * 9;
    const canMove = !transit || p.y >= cruise - 1;
    const speed = this.mission === 'tag' ? 60 : 55 - this.slot * 4;
    const scale = canMove && d > 0 ? Math.min(1, dt * speed / d) : 0;
    if (d > 0.01) {
      const diff = Math.atan2(-dx, -dz) - this.yaw;
      this.yaw += clamp(Math.atan2(Math.sin(diff), Math.cos(diff)), dt * 2.1);
    }
    p.y += clamp((transit ? cruise : goal.y) - p.y, 30 * dt);
    p.x += dx * scale;
    p.z += dz * scale;
    if (!this.order && checkpoint && range(p, goal) < 1) {
      this.dwell += dt;
      if (this.dwell >= goal.hold) {
        this.dwell = 0;
        this.score += goal.points;
        this.stage++;
      }
    } else this.dwell = 0;
    const pose = { type: 'pose', ...p, yaw: this.yaw, stage: this.stage, score: this.score };
    // Repeat the course so the display stays active between student sessions.
    if (this.route && this.stage === this.route.length) this.stage = this.score = 0;
    return pose;
  }
}

function show([rawRoom = 'AIRSHOW', rawCount = '12', rawPort = '8080']) {
  const room = rawRoom.toUpperCase(), count = Number(rawCount), port = Number(rawPort);
  if (!/^[A-Z0-9_-]{1,12}$/.test(room) || !Number.isInteger(count) || count < 1 || count > names.length ||
      !Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('Usage: node scripts/airshow.mjs [room] [1–12 pilots] [port]');
    process.exitCode = 1;
    return;
  }
  const origin = '127.0.0.1:' + port;
  const sockets = new Set();
  let stopping = false;
  function finish(problem) {
    if (stopping) return;
    stopping = true;
    if (problem) { console.error(problem); process.exitCode = 1; }
    for (const ws of sockets) ws.close();
  }
  process.once('SIGINT', () => finish());
  process.once('SIGTERM', () => finish());
  let onboard = 0;
  for (let i = 0; i < count; i++) {
    const bot = new ShowPilot(i);
    const ws = new WebSocket('ws://' + origin + '/live');
    sockets.add(ws);
    const send = m => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    };
    const timer = setInterval(() => {
      if (bot.id && ws.bufferedAmount < 8192) send(bot.step(0.1));
    }, 100);
    ws.onopen = () => send(bot.join(room));
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'error') return finish(msg.message);
      if (msg.type === 'welcome' && ++onboard === count) {
        console.log(count + ' rehearsal pilots joined. Open http://' + origin + '/?room=' + room);
        console.log('Press Ctrl+C to remove the pilots.');
      }
      const reply = bot.read(msg);
      if (reply) send(reply);
    };
    ws.onerror = () => finish('Cannot connect to ' + origin + '. Start node server/start.mjs first.');
    ws.onclose = () => {
      clearInterval(timer);
      sockets.delete(ws);
      if (!stopping) finish('One pilot disconnected. Closing this rehearsal.');
    };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) show(process.argv.slice(2));
