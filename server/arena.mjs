import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Round } from '../public/shared/round.js';
import { packet } from './wire.mjs';

const uid = () => randomBytes(5).toString('hex').toUpperCase();
const DISTANCE = 45, GRACE_MS = 4000;
const RESUME_MS = 8000, STALE_MS = 1100, MAX_TICKETS = 1024;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const decimal = value => Math.round(value * 100) / 100;
const count = value => Number.isInteger(value) && value >= 0 && value <= 1_000_000;
const playerName = (name, id) => [...String(typeof name === 'string' ? name : '')
  .normalize('NFKC').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim()]
  .slice(0, 20).join('') || 'Pilot ' + id.slice(-4);

class Room {
  constructor(code, now) {
    this.code = code;
    this.sessions = new Set();
    this.pilots = new Set();
    this.events = [];
    this.chaser = null;
    this.unlocked = new Set();
    this.nextCatch = now;
    this.round = new Round();
    this.lastStep = now;
  }

  players() { return Array.from(this.pilots, s => s.player); }

  log(text) {
    this.events.unshift({ id: uid(), text });
    if (this.events.length > 6) this.events.pop();
  }

  setChaser(session, now) {
    if (this.chaser) this.chaser.player.it = false;
    this.chaser = session;
    if (session) session.player.it = true;
    this.nextCatch = now + GRACE_MS;
    this.unlocked.clear();
  }

  leave(session, now) {
    this.sessions.delete(session);
    this.pilots.delete(session);
    this.unlocked.delete(session);
    if (!session.player) return;
    this.log(session.player.name + ' signed off');
    if (this.chaser === session) {
      const next = [...this.pilots].find(s => s.player.mission === 'tag');
      this.setChaser(next ?? null, now);
      if (next) this.log(next.player.name + ' is now it');
    }
  }

  tag(now) {
    const hunter = this.chaser;
    if (!hunter) return;
    // Shared spawn and reconnect positions never imply a catch. A pair must
    // first fly apart, then meet again. A stale phone cannot tag or be tagged.
    const fresh = s => s.lastPose !== null && now - s.lastPose < STALE_MS;
    if (!fresh(hunter)) { this.unlocked.clear(); return; }
    let closest = null, min = Infinity;
    for (const other of this.pilots) {
      if (other === hunter || other.player.mission !== 'tag') continue;
      if (!fresh(other)) { this.unlocked.delete(other); continue; }
      const d = distance(hunter.player, other.player);
      if (d > DISTANCE) { this.unlocked.add(other); continue; }
      if (now < this.nextCatch || now < hunter.ready || now < other.ready
        || !this.unlocked.has(other) || d >= min) continue;
      closest = other;
      min = d;
    }
    if (!closest) return;
    hunter.player.score += 100;
    this.setChaser(closest, now);
    this.log(hunter.player.name + ' tagged ' + closest.player.name + ' · +100');
  }

  step(now) {
    this.tag(now);
    for (const s of this.pilots) {
      if (s.player.mission === 'tag') {
        s.player.cooldown = Math.max(0, Math.ceil((Math.max(s.ready, this.nextCatch) - now) / 1000));
      }
    }
    const players = this.players();
    this.round.step(Math.min(0.5, (now - this.lastStep) / 1000), players);
    this.lastStep = now;
    const bytes = packet({ type: 'state', players, events: this.events, ...this.round.snapshot() });
    for (const s of this.sessions) s.peer.write(bytes);
  }
}

// Injecting a monotonic clock makes disconnections and tag hand-offs testable
// without waiting for a real-time round.
export class Arena {
  constructor({ key, clock = () => performance.now() }) {
    this.key = key;
    this.clock = clock;
    this.rooms = new Map();
    this.sessions = new Set();
    // Tickets never enter a room, its event log, or a broadcast snapshot.
    // Keep only the last pose and identity, not old peer/socket references.
    this.tickets = new Map();
  }

  connect(peer) {
    if (this.sessions.size >= 512) return peer.fail('This relay is full. Try another event host.');
    const now = this.clock();
    const s = {
      peer, id: uid(), joined: now, active: now, ping: now,
      lastPose: null, room: null, player: null, commander: false, credit: 25,
      lastJump: -Infinity, sequence: -1
    };
    this.sessions.add(s);
    peer.onActivity = () => { s.active = this.clock(); };
    peer.onMessage = message => this.receive(s, message);
    peer.onLeave = () => {
      if (!this.sessions.delete(s) || !s.room) return;
      const now = this.clock();
      s.room.leave(s, now);
      if (s.player) {
        const last = s.lastPose ?? s.joined;
        const until = (now - last >= STALE_MS ? last : now) + RESUME_MS;
        if (until > now) {
          if (this.tickets.size >= MAX_TICKETS) this.tickets.delete(this.tickets.keys().next().value);
          this.tickets.set(s.resume, { code: s.room.code, player: { ...s.player, it: false }, until });
        }
      }
      if (!s.room.sessions.size) this.rooms.delete(s.room.code);
    };
  }

  // While a network path is half-open the client may have a new socket
  // before the relay notices the interruption. Never displace a live pilot.
  // Failed matches simply start fresh and cannot consume another ticket.
  recover(msg, code, now) {
    const token = msg.resume;
    if (msg.role !== 'pilot' || typeof token !== 'string' || token.length !== 32) return;
    const matches = p => p.mission === msg.mission && p.name === playerName(msg.name, p.id);
    const previous = [...this.sessions].find(s => s.resume === token);
    if (previous && previous.room.code === code && matches(previous.player)) {
      if (now - (previous.lastPose ?? previous.joined) < STALE_MS) return 'busy';
      previous.peer.close(1001);
    }
    const ticket = this.tickets.get(token);
    if (ticket && ticket.until > now && ticket.code === code && matches(ticket.player)) return ticket.player;
  }

  join(s, msg, now) {
    const code = typeof msg.room === 'string' ? msg.room.trim().toUpperCase() : '';
    if (msg.type !== 'join' || !['pilot', 'observer'].includes(msg.role)) {
      return s.peer.fail('Join as a pilot or observer first.');
    }
    if (!/^[A-Z0-9_-]{1,12}$/.test(code)) return s.peer.fail('Enter a room code with 1–12 letters, digits, - or _.');
    if (msg.role === 'pilot' && !['explore', 'delivery', 'tag'].includes(msg.mission)) {
      return s.peer.fail('Select Explore, Delivery or Tag before flying.');
    }
    const saved = this.recover(msg, code, now);
    if (saved === 'busy') return s.peer.fail('Pilot still connected. Retry in a moment.');
    const room = this.rooms.get(code) ?? new Room(code, now);
    if (room.sessions.size >= 160 || (msg.role === 'pilot' && room.pilots.size >= 64)) {
      return s.peer.fail('This room is full. Choose another room code.');
    }
    this.rooms.set(code, room);
    s.room = room;
    room.sessions.add(s);
    s.commander = msg.role === 'observer' && !!this.key && msg.key === this.key;
    if (msg.role === 'pilot') {
      if (saved) {
        this.tickets.delete(msg.resume);
        s.id = saved.id;
      }
      s.resume = randomBytes(24).toString('base64url');
      s.player = saved ?? {
        id: s.id, name: playerName(msg.name, s.id), mission: msg.mission,
        x: -245, y: 125, z: 80, yaw: 0, score: 0, stage: 0, it: false
      };
      s.ready = now + GRACE_MS;
      room.pilots.add(s);
      room.log(s.player.name + ' joined · ' + msg.mission);
      if (msg.mission === 'tag' && !room.chaser) room.setChaser(s, now);
    }
    s.peer.write(packet({ type: 'welcome', id: s.id, room: code, commander: s.commander,
      ...(s.player && { resume: s.resume, resumed: !!saved }) }));
  }

  receive(s, msg) {
    if (!this.sessions.has(s)) return;
    const now = this.clock();
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return s.peer.fail('Expected a JSON object.');
    if (!s.room) return this.join(s, msg, now);
    const warn = message => s.peer.write(packet({ type: 'error', message }));
    if (['cmd', 'ack', 'report'].includes(msg.type)) {
      if (msg.type === 'cmd' ? !s.commander : !s.player) {
        return warn(msg.type === 'cmd' ? 'Enter the operator key to issue commands.' : 'Only pilots can respond.');
      }
      if (msg.type === 'cmd' && msg.op === 'order') {
        if (!Array.isArray(msg.p)) return warn('Select an assignment point in the city.');
        msg.text = typeof msg.text === 'string'
          ? msg.text.replace(/[<>\x00-\x1f]/g, '').trim().slice(0, 34) : 'Rally point';
      }
      const error = s.room.round.handle(s.id, msg, s.room.players());
      if (error) warn(error);
      return;
    }
    if (!s.player || msg.type !== 'pose') return warn('Unexpected message for this connection.');
    // A reconnect starts a new sequence. Legacy clients can use ordered
    // WebSocket delivery alone. Once opted in, never regress or mix modes.
    if (msg.seq !== undefined || s.sequence >= 0) {
      if (!Number.isSafeInteger(msg.seq) || msg.seq <= s.sequence) return;
      s.sequence = msg.seq;
    }
    const { x, y, z, yaw, score = 0, stage = 0 } = msg;
    if (![x, y, z, yaw].every(Number.isFinite) || Math.abs(x) > 1558.1 || y < 0
      || y > 400 || Math.abs(z) > 1382.2 || !count(score) || !count(stage)) {
      return warn('Pose outside the Marina Bay simulation bounds.');
    }
    const p = s.player;
    if (p.mission === 'tag') {
      // An app reset can move the pilot abruptly. Permit the new position
      // but restore the no-contact grace interval. Budget absorbs LAN jitter.
      if (s.lastPose !== null) {
        const gap = now - s.lastPose;
        const credit = Math.min(100, s.credit + gap * 0.095) - distance(p, msg);
        if (credit < 0 || gap >= STALE_MS) {
          s.ready = now + GRACE_MS;
          if (s === s.room.chaser) s.room.unlocked.clear();
          else s.room.unlocked.delete(s);
          // Permit an occasional reset. Repeated jumps hold the last valid
          // position and cannot collect a tag during the rejection interval.
          if (credit < 0 && now - s.lastJump < 2000) return;
          if (credit < 0) s.lastJump = now;
          s.credit = 25;
        } else s.credit = credit;
      } else s.ready = now + GRACE_MS;
    } else p.score = score;
    s.lastPose = now;
    Object.assign(p, { x: decimal(x), y: decimal(y), z: decimal(z),
      yaw: Math.round(Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 10000) / 10000, stage });
  }

  tick() {
    const now = this.clock();
    for (const [token, ticket] of this.tickets) if (now >= ticket.until) this.tickets.delete(token);
    for (const s of this.sessions) {
      if (!s.room && now - s.joined > 5000) { s.peer.fail('Join timed out. Reconnect to the room.'); continue; }
      if ((s.player && now - (s.lastPose ?? s.joined) > 12000) || now - s.active > 30000) {
        s.peer.fail('Connection idle. Rejoin when ready to fly.');
        continue;
      }
      if (now - s.ping > 10000) { s.peer.ping(); s.ping = now; }
    }
    for (const room of this.rooms.values()) room.step(now);
  }

  health() {
    let pilots = 0, observers = 0;
    for (const r of this.rooms.values()) {
      pilots += r.pilots.size;
      observers += r.sessions.size - r.pilots.size;
    }
    return { ok: true, rooms: this.rooms.size, pilots, observers };
  }

  close() {
    for (const s of this.sessions) s.peer.close(1001);
    this.tickets.clear();
  }
}
