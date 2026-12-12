// node --test tests/turnover.mjs   short rounds for regression checks
// node tests/turnover.mjs --full   four hours of ten-minute rounds plus changeovers
//
// Virtual time at 500 ms per step. This exercises the room and round state
// machines. No network sockets, wall-clock delays or heap-size assumptions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Arena } from '../server/arena.mjs';

const full = process.argv.includes('--full');
const classrooms = ['NORTH', 'EAST', 'WEST'];
const rounds = 24;
const missions = ['explore', 'delivery', 'tag', 'tag'];
const stepMs = 500;

function fixture(t) {
  let now = 0, frames = 0;
  const arena = new Arena({ key: 'fixture', clock: () => now });
  t.after(() => arena.close());

  function connect(join) {
    // Hold just one packet, as a slow screen would. Decode only at checkpoints.
    const peer = {
      write(packet) { this.packet = packet; frames++; },
      read() {
        const offset = this.packet[1] === 126 ? 4 : this.packet[1] === 127 ? 10 : 2;
        return JSON.parse(this.packet.subarray(offset));
      },
      send(msg) { this.onActivity(); this.onMessage(msg); },
      ping() { this.onActivity(); },
      close() { this.onLeave(); },
      fail(reason) { assert.fail(reason); }
    };
    arena.connect(peer);
    peer.send({ type: 'join', ...join });
    const welcome = peer.read();
    assert.equal(welcome.type, 'welcome', welcome.message);
    peer.id = welcome.id;
    peer.resume = welcome.resume;
    return peer;
  }
  return {
    arena, connect, tick(ms = stepMs) { now += ms; arena.tick(); },
    summary() { return { now, frames }; }
  };
}

test('three simultaneous classrooms isolate results and release state across repeated changeovers', t => {
  const { arena, connect, tick, summary } = fixture(t);
  const rooms = classrooms.map((code, index) => {
    const desk = connect({ role: 'observer', room: code, key: 'fixture' });
    const order = index !== 1, catchTag = index !== 0;
    return {
      code, desk, order, catchTag,
      total: (order ? 25 : 0) + (catchTag ? 100 : 0),
      command(op, fields) { desk.send({ type: 'cmd', op, ...fields }); }
    };
  });
  const steps = full ? 600_000 / stepMs : 16;
  for (let cycle = 0; cycle < rounds; cycle++) {
    for (const group of rooms) {
      group.joins = missions.map((mission, i) => ({
        role: 'pilot', room: group.code, name: group.code + '-' + cycle + '-' + i, mission
      }));
      group.peers = group.joins.map(connect);
      group.ids = group.peers.map(p => p.id);
      group.command('start');
    }
    assert.equal(arena.sessions.size, 15);

    for (let step = 0; step < steps; step++) {
      for (const g of rooms) {
        const [scout, courier, chaser, runner] = g.peers;
        if (step === 1) {
          scout.send({ type: 'report' });
          if (g.order) g.command('order', { unitId: courier.id, p: [100, 125, 80], text: g.code });
        }
        if (step === 2) {
          const view = g.desk.read();
          assert.equal(view.reports.length, 1);
          assert.equal(view.reports[0].unitId, scout.id);
          assert.equal(view.orders.length, Number(g.order));
          if (g.order) courier.send({ type: 'ack', orderId: view.orders[0].id });
          scout.close();
        }
        if (step === 12) {
          const rejoined = connect({ ...g.joins[0], resume: scout.resume });
          assert.equal(rejoined.id, scout.id);
          assert.notEqual(rejoined.resume, scout.resume);
          g.peers[0] = rejoined;
          // A delayed message from the former connection must have no effect.
          scout.send({ type: 'report' });
        }
        const pose = { type: 'pose', x: 0, y: 125, z: 80, yaw: 0, stage: 1, score: 100 };
        if (step < 2 || step > 12) scout.send({ ...pose, x: -200 });
        courier.send({ ...pose, x: Math.min(100, step * 25) });
        chaser.send(pose);
        runner.send({ ...pose, x: g.catchTag && step >= 9 ? 40 : 60 });
      }
      tick();
      if (step === 2 || step === 12) {
        const away = step === 2;
        assert.equal(arena.tickets.size, away ? 3 : 0);
        assert.deepEqual(arena.health(), { ok: true, rooms: 3, observers: 3, pilots: away ? 9 : 12 });
        for (const g of rooms) {
          const view = g.desk.read();
          assert.equal(view.reports.length, 0);
          assert.equal(view.players.filter(p => p.it).length, 1);
          assert.ok(view.players.every(p => g.ids.includes(p.id)));
          if (away && g.order) assert.equal(view.orders[0].ack, true);
          if (!away) {
            const restored = view.players.find(p => p.id === g.ids[0]);
            assert.deepEqual([restored.x, restored.score, restored.stage], [-200, 100, 1]);
          }
        }
      }
    }
    if (!full) {
      for (const g of rooms) g.command('end');
      tick();
    }
    for (const g of rooms) {
      const view = g.desk.read();
      assert.equal(view.round.phase, 'debrief');
      if (full) assert.equal(view.round.remaining, 0);
      assert.equal(view.round.score, g.total);
      assert.deepEqual(view.round.table.map(row => row.id).sort(), [...g.ids].sort());
      assert.equal(view.round.table.reduce((sum, row) => sum + row.points, 0), g.total);
      assert.equal(view.orders.length, 0);
      assert.equal(view.reports.length, 0);
      assert.ok(view.events.length <= 6 && view.log.length <= 12);
      for (const p of g.peers) p.close();
      g.command('reset');
    }
    assert.equal(arena.tickets.size, 12);
    assert.equal(arena.sessions.size, 3);
    tick(8000);
    assert.equal(arena.tickets.size, 0);
    for (const g of rooms) {
      const room = arena.rooms.get(g.code);
      assert.equal(room.sessions.size, 1);
      assert.equal(room.pilots.size, 0);
      assert.equal(room.chaser, null);
      assert.equal(room.unlocked.size, 0);
      assert.equal(room.round.scores.size, 0);
      const view = g.desk.read();
      assert.equal(view.round.phase, 'lobby');
      assert.equal(view.round.score, 0);
      assert.deepEqual(view.round.table, []);
      assert.deepEqual(view.players, []);
    }
  }
  for (const g of rooms) g.desk.close();
  assert.equal(arena.sessions.size, 0);
  assert.equal(arena.rooms.size, 0);
  assert.equal(arena.tickets.size, 0);
  const { now, frames } = summary();
  t.diagnostic(`${rounds * rooms.length} rounds, ${rounds * rooms.length} five-second interruptions, ` +
    `${now / 1000} simulated seconds, ${frames} in-memory packets including welcomes`);
});

test('rapid room recycling bounds the reconnect cache and expires all retained pilot records', t => {
  const { arena, connect, tick } = fixture(t);
  for (let i = 0; i < 1100; i++) {
    const p = connect({ role: 'pilot', room: 'BAY' + i, mission: 'explore', name: 'Fixture' });
    p.close();
  }
  assert.equal(arena.sessions.size, 0);
  assert.equal(arena.rooms.size, 0);
  assert.equal(arena.tickets.size, 1024);
  for (const ticket of arena.tickets.values()) {
    assert.equal(ticket.peer, undefined);
    assert.equal(ticket.room, undefined);
    assert.equal(ticket.player.peer, undefined);
  }
  tick(8000);
  assert.equal(arena.tickets.size, 0);
  assert.deepEqual(arena.health(), { ok: true, rooms: 0, observers: 0, pilots: 0 });
});
