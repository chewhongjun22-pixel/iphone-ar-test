import assert from 'node:assert/strict';
import test from 'node:test';
import { Arena } from '../server/arena.mjs';
import { ShowPilot } from '../scripts/airshow.mjs';

// Real room engine and encoded WebSocket snapshots, with deterministic clock
// and in-memory peers. This checks simulation stability, not network latency.
test('ten-minute classroom rehearsal with 12 pilots, one commander and a spectator', t => {
  let now = 0;
  const arena = new Arena({ key: 'practice', clock: () => now });
  const room = 'AIRSHOW';
  t.after(() => arena.close());
  function connect(join) {
    const peer = {
      frames: 0, pings: 0, bytes: 0,
      write(packet) {
        assert.equal(packet[0], 0x81);
        const header = packet[1] === 126 ? 4 : packet[1] === 127 ? 10 : 2;
        const body = packet.subarray(header);
        assert.equal(body.length, header === 2 ? packet[1] : packet.readUIntBE(2, header - 2));
        this.last = JSON.parse(body);
        if (this.last.type === 'state') {
          this.frames++;
          this.bytes += packet.length;
        }
      },
      send(msg) { this.onActivity(); this.onMessage(msg); },
      ping() { this.pings++; this.onActivity(); },
      fail(reason) { assert.fail(reason); },
      close() { this.onLeave(); }
    };
    arena.connect(peer);
    peer.send(join);
    assert.equal(peer.last.type, 'welcome');
    return peer;
  }
  const watch = { type: 'join', role: 'observer', room };
  const spectator = connect(watch), desk = connect({ ...watch, key: 'practice' });
  assert.equal(spectator.last.commander, false);
  assert.equal(desk.last.commander, true);
  const pilots = Array.from({ length: 12 }, (_, i) => {
    const bot = new ShowPilot(i);
    const peer = connect(bot.join(room));
    bot.read(peer.last);
    return { bot, peer, best: 0 };
  });
  const clients = [spectator, desk, ...pilots.map(p => p.peer)];
  const staff = (op, fields) => {
    desk.send({ type: 'cmd', op, ...fields });
    assert.notEqual(desk.last.type, 'error', desk.last.message);
  };
  const health = { ok: true, rooms: 1, observers: 2, pilots: 12 };
  let acknowledged = 0, catches = 0, previous = '', lastCatch = 0, orders = 0;
  staff('start');
  for (let tick = 1; tick <= 6000; tick++) {
    now = tick * 100;
    if (tick === 1800) {
      spectator.send({ type: 'cmd', op: 'end' });
      assert.match(spectator.last.message, /operator key/);
    }
    const dispatch = [80, 1200, 3000, 5400].indexOf(tick);
    if (dispatch >= 0) {
      staff('order', {
        unitId: pilots[dispatch * 3].bot.id,
        p: [-245, 160, 80], text: 'Return to the bay'
      });
      orders++;
    }
    if (tick === 500) pilots[1].peer.send({ type: 'report', kind: 'sos' });
    if (tick === 510) {
      assert.equal(desk.last.reports.length, 1);
      staff('ackReport', { reportId: desk.last.reports[0].id });
    }
    for (const { bot, peer } of pilots) peer.send(bot.step(0.1));
    arena.tick();
    const state = desk.last;
    assert.equal(state.type, 'state');
    assert.equal(state.players.length, 12);
    assert.equal(state.round.phase, tick === 6000 ? 'debrief' : 'active');
    assert.equal(state.round.score, spectator.last.round.score);
    assert.equal(state.players.filter(p => p.it).length, 1);
    const chaser = state.players.find(p => p.it);
    assert.equal(chaser.mission, 'tag');
    if (previous && chaser.id !== previous) {
      assert.ok(now - lastCatch >= 4000);
      catches++;
      lastCatch = now;
    }
    previous = chaser.id;
    for (let i = 0; i < pilots.length; i++) {
      const pilot = pilots[i];
      const player = state.players[i];
      assert.equal(player.id, pilot.bot.id);
      pilot.best = Math.max(pilot.best, player.score);
      assert.equal(pilot.peer.last.type, 'state');
      const response = pilot.bot.read(pilot.peer.last);
      if (response) {
        pilot.peer.send(response);
        acknowledged++;
      }
    }
    if (tick % 100 === 0) assert.deepEqual(arena.health(), health);
  }
  for (const peer of clients) {
    assert.equal(peer.frames, 6000);
    assert.ok(peer.pings > 50);
    assert.equal(peer.bytes, desk.bytes);
    assert.deepEqual(peer.last.round, desk.last.round);
  }
  for (const p of pilots) if (p.bot.mission !== 'tag') assert.equal(p.best, 500);
  const { round, reports, orders: open } = desk.last;
  assert.equal(round.remaining, 0);
  assert.equal(round.table.length, 12);
  assert.ok(catches >= 6);
  assert.equal(round.table.reduce((n, p) => n + p.catches, 0), catches);
  assert.equal(acknowledged, orders);
  assert.equal(round.table.reduce((n, p) => n + p.orders, 0), orders);
  assert.equal(round.score, catches * 100 + orders * 25);
  assert.equal(round.table.reduce((n, p) => n + p.points, 0), round.score);
  assert.deepEqual(reports, []);
  assert.deepEqual(open, []);
  t.diagnostic(clients.length * desk.frames + ' delivered frames, ' + catches +
    ' tags, ' + orders + ' assignments, ' + Math.round(desk.bytes / desk.frames) + ' bytes/frame on average');
  staff('reset');
  now += 100;
  arena.tick();
  assert.equal(desk.last.round.phase, 'lobby');
  assert.equal(desk.last.round.score, 0);
  assert.deepEqual(arena.health(), health);
  for (const peer of clients) peer.close();
  assert.deepEqual(arena.health(), { ok: true, rooms: 0, pilots: 0, observers: 0 });
});
