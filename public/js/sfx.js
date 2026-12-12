// Tiny synthesised sound set (no audio files) plus haptics.
// On a phone or tablet sound starts ON at a medium level; on a desktop it starts OFF.
// The Settings switch overrides either, and the choice is remembered. While sound is
// off no AudioContext exists at all, so the page never touches the audio output.

let ctx = null;
let master = null;
let hum = null;
const LEVEL = 0.5; // medium master volume
const isMobile = (navigator.maxTouchPoints || 0) > 0 && window.matchMedia?.('(pointer: coarse)').matches;
let muted = !isMobile;
try {
  const saved = localStorage.getItem('bay-sound-v2'); // v2: new defaults, so an old "off" doesn't stick
  if (saved) muted = saved !== 'on';
} catch { /* storage unavailable */ }

const tone = (freq, { type = 'sine', dur = 0.18, gain = 0.18, at = 0, slide = 0 } = {}) => {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
};

const noise = (dur = 0.4, gain = 0.25, lowpass = 900) => {
  if (!ctx || muted) return;
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = lowpass;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master);
  src.start();
};

// iOS Safari has no vibrate(); toggling a native switch control produces a system haptic tick (iOS 17.4+).
let hapticLabel = null;
const ensureHaptic = () => {
  if (hapticLabel) return;
  hapticLabel = document.createElement('label');
  hapticLabel.style.cssText = 'position:fixed;left:-99px;top:-99px;opacity:0;pointer-events:none';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  hapticLabel.appendChild(input);
  document.body.appendChild(hapticLabel);
};

export const sfx = {
  get muted() { return muted; },
  // Call from a tap (the Settings toggle): browsers only allow audio to start from a gesture.
  setMuted(m) {
    muted = m;
    try { localStorage.setItem('bay-sound-v2', m ? 'off' : 'on'); } catch { /* storage unavailable */ }
    if (m) {
      // shut the audio engine down completely
      hum = null;
      ctx?.close?.().catch(() => {});
      ctx = null;
      master = null;
    } else {
      this.unlock();
    }
  },
  // Start the audio engine if sound is on. Does nothing while muted.
  unlock() {
    if (muted) return;
    if (ctx) { ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = LEVEL;
    master.connect(ctx.destination);
  },
  haptic(times = 1) {
    try {
      if (navigator.vibrate) { navigator.vibrate(times > 1 ? [30, 40, 30] : 20); return; }
      ensureHaptic();
      for (let i = 0; i < times; i++) setTimeout(() => hapticLabel.click(), i * 90);
    } catch { /* haptics unavailable */ }
  },
  tap() { tone(660, { dur: 0.07, gain: 0.08, type: 'triangle' }); },
  ok() { tone(660, { dur: 0.14 }); tone(880, { dur: 0.16, at: 0.1 }); tone(1320, { dur: 0.3, at: 0.2, gain: 0.14 }); },
  gate(number) {
    const note=[392,440,523,587,659,784,880,1047][number-1]||660;
    tone(note,{dur:.21,gain:.14,type:'triangle',slide:1.07});
    tone(note*1.5,{dur:.25,gain:.09,at:.045});
    noise(.14,.055,1700);
  },
  warn() { tone(520, { type: 'square', dur: 0.12, gain: 0.07 }); tone(520, { type: 'square', dur: 0.12, gain: 0.07, at: 0.2 }); },
  bad() { tone(220, { type: 'sawtooth', dur: 0.35, gain: 0.12, slide: -120 }); noise(0.35, 0.3, 700); },
  whoosh() { noise(0.45, 0.16, 2400); tone(300, { dur: 0.4, gain: 0.05, slide: 500 }); },
  reveal() { tone(196, { dur: 1.4, gain: 0.1, slide: 400 }); tone(392, { dur: 1.2, gain: 0.06, at: 0.3, slide: 500 }); noise(1.2, 0.05, 3000); },
  // soft chord when the light show changes formation
  chord(step = 0) {
    const roots = [261.6, 293.7, 349.2, 392, 440];
    const r = roots[step % roots.length];
    [1, 1.25, 1.5, 2].forEach((k, i) => tone(r * k, { dur: 1.6, gain: 0.05, at: i * 0.07, type: 'triangle' }));
  },
  // continuous rotor hum; level 0..1 sets loudness, pitch 0..1 the motor speed
  hum(level, pitch = 0.3) {
    if (!ctx || muted) return;
    if (!hum) {
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
      o1.type = 'sawtooth'; o2.type = 'square';
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 700;
      const g = ctx.createGain();
      g.gain.value = 0;
      o1.connect(f); o2.connect(f); f.connect(g).connect(master);
      o1.start(); o2.start();
      hum = { o1, o2, g, f };
    }
    const t = ctx.currentTime;
    const base = 95 + pitch * 150;
    hum.o1.frequency.setTargetAtTime(base, t, 0.08);
    hum.o2.frequency.setTargetAtTime(base * 2.02, t, 0.08);
    hum.f.frequency.setTargetAtTime(500 + pitch * 1400, t, 0.1);
    hum.g.gain.setTargetAtTime(level * 0.05, t, 0.15);
  },
};
