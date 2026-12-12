// Local, in-memory review of this console's view of the round. Capture at
// 5 Hz, interpolate between adjacent poses, and cut over pauses and gaps.
const seconds = 600, interval = 0.2, capacity = 3001;
const clock = t => [Math.floor(t / 60), Math.floor(t % 60)]
  .map(v => String(v).padStart(2, '0')).join(':');
const turn = (a, b, k) => a + Math.atan2(Math.sin(b-a), Math.cos(b-a)) * k;

export class Replay {
  constructor() {
    this.frames = [];
    this.highlights = [];
    this.previous = null;
    this.phase = 'lobby';
    this.elapsed = 0;
    this.pos = 0;
    this.rate = 1;
    this.playing = false;
  }
  get active() { return !!this.render; }
  interrupt() { this.interrupted = true; }

  record(state, now = performance.now()) {
    const {phase,remaining} = state.round;
    const before = this.phase;
    // The observer may miss a reset while reconnecting. A clock that
    // increased during a gap belongs to a fresh challenge.
    const restarted = this.interrupted && remaining > this.remaining;
    const gap = this.interrupted;
    this.interrupted = false;
    this.remaining = remaining;
    this.phase = phase;
    if (!restarted && before === phase && (phase === 'lobby' || phase === 'debrief')) return;
    if (restarted || phase === 'lobby' || (phase === 'active' && before === 'debrief')) {
      this.close();
      this.frames.length = 0;
      this.highlights.length = 0;
      this.previous = null;
      this.elapsed = 0;
      if (phase === 'lobby') return;
    }
    if (phase === 'paused' || (phase === 'debrief' && before !== 'active')) return;
    const delta = !gap && before === 'active' ? Math.max(0, now - this.last) / 1000 : 0;
    this.last = now;
    const last = this.frames.at(-1);
    this.elapsed += delta;
    const jump = gap || before !== 'active' || delta > 1;
    if (jump && last) this.elapsed = last.time + interval;
    this.captureEvents(state, jump);
    if (phase !== 'debrief' && last && this.elapsed - last.time < interval - 0.005) return;
    // The demo mutates its player objects in place. Keep independent samples.
    this.frames.push({time:this.elapsed, jump, players:state.players.map(p => ({...p}))});
    while (this.frames.length > capacity || this.elapsed - this.frames[0].time > seconds)
      this.frames.shift();
    while (this.highlights.length && this.highlights[0].time < this.frames[0].time)
      this.highlights.shift();
  }

  captureEvents({players, orders = [], log = []}, jump) {
    // Inspect every incoming snapshot before sampling the tracks. A single
    // catch or arrival can appear on the tick between two captured frames.
    const old = this.previous;
    this.previous = {
      scores:new Map(players.map(p => [p.id, p.score])),
      jobs:new Map(orders.map(o => [o.unitId, {...o}])),
      log:new Set(log.map(e => e.id))
    };
    if (!old || jump) return;
    const mark = (pilot, kind, label) => {
      this.highlights.push({time:this.elapsed, id:pilot.id, kind, label});
      if (this.highlights.length > 512) this.highlights.shift();
    };
    // Only the relay can increase a tag pilot's score. A role transfer due
    // to a disconnect is not a catch, and a returning pilot starts fresh.
    for (const pilot of players) {
      if (pilot.mission === 'tag' && pilot.score - old.scores.get(pilot.id) >= 100)
        mark(pilot, 'tag', pilot.name + ' · Air tag');
    }
    // A disappearing assignment can also be cancelled. Only mark arrivals
    // acknowledged by the round's scored receipt. Match the previous unit
    // and waypoint to disambiguate students using the same display name.
    const used = new Set();
    for (const event of log) {
      if (event.kind) {
        if (event.kind==='arrival' && event.points===25 && !old.log.has(event.id)) {
          const pilot=players.find(p=>p.id===event.unitId);
          if(pilot) mark(pilot,'arrival',pilot.name+' · '+event.place);
        }
        continue;
      }
      if (old.log.has(event.id) || !event.text.endsWith(' · +25')) continue;
      const candidates = players.filter(p => !used.has(p.id) &&
        event.text.startsWith(p.name + ' reached '));
      const exact = candidates.filter(p => {
        const o = old.jobs.get(p.id);
        return o && event.text === p.name + ' reached ' + o.text + ' · +25' &&
          Math.hypot(p.x-o.x, p.y-o.y, p.z-o.z) <= 46;
      });
      const pilot = exact[0] ?? (candidates.length === 1 ? candidates[0] : null);
      if (!pilot) continue;
      used.add(pilot.id);
      const place = event.text.slice((pilot.name+' reached ').length, -' · +25'.length);
      mark(pilot, 'arrival', pilot.name + ' · ' + place);
    }
  }

  sample(t) {
    if (!this.frames.length) return [];
    let low = 0, high = this.frames.length;
    while (low + 1 < high) {
      const mid = (low + high) >> 1;
      if (this.frames[mid].time <= t) low = mid;
      else high = mid;
    }
    const a = this.frames[low], b = this.frames[high];
    if (!b || b.jump || t <= a.time) return a.players;
    const k = (t - a.time) / (b.time - a.time);
    const next = new Map(b.players.map(p => [p.id, p]));
    return a.players.map(p => {
      const q = next.get(p.id);
      if (!q) return p;
      return {...p, x:p.x+(q.x-p.x)*k, y:p.y+(q.y-p.y)*k, z:p.z+(q.z-p.z)*k,
        yaw:turn(p.yaw, q.yaw, k)};
    });
  }

  mount(element, render, follow, exit) {
    if (this.host === element) {
      if (this.active) this.render = render;
      this.follow = follow;
      this.exit = exit;
      return;
    }
    this.close();
    this.host = element;
    element.hidden = false;
    if (this.frames.length < 2 || !this.frames.some(frame => frame.players.length)) {
      element.innerHTML = '<div class="sub">No flight tracks recorded on this console.</div>';
      return;
    }
    this.render = render;
    this.follow = follow;
    this.exit = exit;
    const start = this.frames[0].time, end = this.frames.at(-1).time;
    element.innerHTML = `
      <div style="padding:12px 16px 0;border-top:1px solid var(--edge)">
        <div class="line"><strong>Flight replay</strong><output class="value"></output></div>
        <div style="position:relative">
          <input type="range" aria-label="Replay position" min="0" step="0.01"
            style="display:block;margin:3px 0 5px;padding:0;accent-color:var(--signal);height:30px;cursor:pointer">
          <div data-ticks aria-hidden="true" style="position:absolute;inset:auto 8px 1px;height:6px;pointer-events:none"></div>
        </div>
        <div class="line" style="gap:6px">
          <button class="chip" type="button" title="Return to start" aria-label="Return to start">
            <svg viewBox="0 0 24 24"><path d="M5 5v14m14-14L8 12l11 7Z"/></svg>
          </button>
          <button class="chip" type="button" style="flex:1">Play</button>
          <button class="chip" type="button" title="Change playback speed" aria-label="Change playback speed"></button>
        </div>
        <select hidden aria-label="Jump to a highlight and follow the pilot"
          style="font-size:13px;padding:7px;min-width:0"></select>
        <button type="button" data-return style="width:100%;color:var(--blue);font-size:13px;margin-top:3px">Return to live view</button>
      </div>`;
    const [rewind, play, speed] = element.querySelectorAll('button');
    const slider = element.querySelector('input'), text = element.querySelector('output');
    const menu = element.querySelector('select');
    const ticks = element.querySelector('[data-ticks]');
    const goLive = element.querySelector('[data-return]');
    goLive.onclick = () => {
      if (this.exit) this.exit();
      else document.querySelector('[data-pane="fleet"]')?.click();
    };
    slider.max = String(end - start);
    const pause = () => {
      this.playing = false;
      cancelAnimationFrame(this.frame);
      play.textContent = this.pos >= end ? 'Replay' : 'Play';
    };
    const seek = t => {
      const old = this.pos;
      this.pos = Math.max(start, Math.min(end, t));
      this.render(this.sample(this.pos), Math.abs(this.pos - old) > 1);
      const offset = this.pos - start;
      slider.value = String(offset);
      slider.setAttribute('aria-valuetext', clock(offset));
      text.textContent = clock(offset)+' / '+clock(end - start);
      if (this.pos >= end) pause();
    };
    const marks = this.highlights.filter(e => e.time >= start && e.time <= end);
    if (marks.length && end > start) {
      menu.hidden = false;
      menu.add(new Option('Jump to a highlight ('+marks.length+')', ''));
      marks.forEach((event, i) => {
        const stamp = clock(event.time - start);
        const tick = document.createElement('i');
        const fraction = (event.time-start)/(end-start);
        const color = event.kind === 'tag' ? 'var(--signal)' : 'var(--blue)';
        tick.style.cssText = 'position:absolute;width:3px;height:6px;border-radius:2px;left:' +
          fraction*100 + '%;background:' + color;
        ticks.append(tick);
        menu.add(new Option(stamp+'   '+event.label, String(i)));
      });
      menu.onchange = () => {
        const event = marks[menu.value];
        if (!event) return;
        seek(event.time);
        pause();
        this.follow?.(event.id);
        // Reset so the same highlight can be selected repeatedly.
        menu.value = '';
      };
    }
    let last;
    const tick = now => {
      if (!this.playing) return;
      seek(this.pos + Math.min(.1, Math.max(0, now - last) / 1000) * this.rate);
      last = now;
      if (this.playing) this.frame = requestAnimationFrame(tick);
    };
    rewind.onclick = () => { seek(start); pause(); };
    slider.oninput = () => { seek(start + Number(slider.value)); pause(); };
    play.onclick = () => {
      if (this.playing) return pause();
      if (this.pos >= end) seek(start);
      play.textContent = 'Pause';
      this.playing = true;
      last = performance.now();
      this.frame = requestAnimationFrame(tick);
    };
    speed.onclick = () => {
      this.rate = this.rate === 8 ? 1 : this.rate * 2;
      speed.textContent = this.rate+'×';
    };
    speed.textContent = this.rate+'×';
    this.pos = end;
    seek(start);
  }

  close() {
    if (!this.host) return;
    this.playing = false;
    cancelAnimationFrame(this.frame);
    this.host.replaceChildren();
    this.host.hidden = true;
    this.host = this.render = this.follow = this.exit = null;
  }
}
