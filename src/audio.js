// Nearly all sound is synthesised. Outside: a low drone, air, the ship. Inside: paper, pen, a few chords.
// Eight short recordings do what synthesis does badly: ceramic, stone, a sheet torn (inlined: the host serves no files).
const FILES = import.meta.glob('./sounds/*.mp3', { query: '?inline', eager: true, import: 'default' });
export function makeAudio() {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const now = () => ctx.currentTime;
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);

  const impulse = (sec, decay) => {
    const len = ctx.sampleRate * sec, b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return b;
  };
  const verb = ctx.createConvolver();
  verb.buffer = impulse(6, 2.4);
  const wet = ctx.createGain();
  wet.gain.value = 0.55;
  verb.connect(wet).connect(master);
  const bus = ctx.createGain();
  bus.connect(master);
  bus.connect(verb);

  const noiseBuf = (() => {
    const b = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { last = 0.97 * last + 0.03 * (Math.random() * 2 - 1); d[i] = last * 6 + (Math.random() * 2 - 1) * 0.15; }
    return b;
  })();
  const noise = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(); return s; };
  const osc = (type, f, g, dest) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; const gg = ctx.createGain(); gg.gain.value = g; o.connect(gg).connect(dest); o.start(); return { o, g: gg }; };
  const lfo = (rate, depth, param) => { const o = ctx.createOscillator(); o.frequency.value = rate; const g = ctx.createGain(); g.gain.value = depth; o.connect(g).connect(param); o.start(); };
  const filt = (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };

  const clips = {};
  for (const [path, uri] of Object.entries(FILES)) {
    const bin = atob(uri.slice(uri.indexOf(',') + 1)), a = new Uint8Array(bin.length);
    for (let i = 0; i < a.length; i++) a[i] = bin.charCodeAt(i);
    window.__clips = () => Object.keys(clips).length;  // verify/sandbox.mjs
    ctx.decodeAudioData(a.buffer).then((b) => { clips[path.match(/(\w+)\.mp3/)[1]] = b; }, () => {}); // without it there is still the synth under it
  }
  const clip = (name, { g = 0.5, rate = 1, lp = 20000, pan = 0, dest = bus } = {}) => {
    if (!clips[name]) return;
    const s = ctx.createBufferSource(), f = filt('lowpass', lp), G = ctx.createGain(), P = ctx.createStereoPanner();
    s.buffer = clips[name]; s.playbackRate.value = rate; G.gain.value = g; P.pan.value = pan;
    s.connect(f).connect(G).connect(P).connect(dest); s.start();
  };

  // ── exterior bed
  const ext = ctx.createGain();
  ext.gain.value = 0;
  ext.connect(bus);
  const dlp = filt('lowpass', 170);
  dlp.connect(ext);
  osc('sawtooth', 55, 0.11, dlp); osc('sawtooth', 55.35, 0.11, dlp); osc('sawtooth', 82.6, 0.05, dlp);
  osc('sine', 27.5, 0.22, ext);
  lfo(0.045, 70, dlp.frequency);
  const air = filt('bandpass', 520, 0.5);
  const airG = ctx.createGain(); airG.gain.value = 0.05;
  noise().connect(air).connect(airG).connect(ext);
  lfo(0.07, 0.035, airG.gain);
  lfo(0.031, 220, air.frequency);

  // ── ship
  const shipG = ctx.createGain();
  shipG.gain.value = 0;
  shipG.connect(bus);
  const hlp = filt('lowpass', 380);
  hlp.connect(shipG);
  const h1 = osc('sine', 68, 0.35, hlp), h2 = osc('triangle', 136, 0.12, hlp);
  const jet = filt('bandpass', 700, 0.8);
  const jetG = ctx.createGain(); jetG.gain.value = 0;
  noise().connect(jet).connect(jetG).connect(shipG);
  // the fusion torch: a sub that sits under everything and a roar that opens with the boost
  const subG = ctx.createGain(); subG.gain.value = 0; subG.connect(shipG);
  const sub = osc('sawtooth', 34, 0.5, (() => { const f = filt('lowpass', 90); f.connect(subG); return f; })());
  const roar = filt('lowpass', 300, 0.7);
  const roarG = ctx.createGain(); roarG.gain.value = 0;
  noise().connect(roar).connect(roarG).connect(shipG);
  // the lift beam: a soft high chord that swells
  const liftG = ctx.createGain(); liftG.gain.value = 0; liftG.connect(bus);
  const liftF = filt('lowpass', 2200); liftF.connect(liftG);
  for (const f of [440, 659.25, 880.6]) osc('sine', f, 0.05, liftF);

  // the portal's hold: mains hum that beats against itself, and something small going round the head
  const humG = ctx.createGain(); humG.gain.value = 0; humG.connect(bus);
  const humF = filt('lowpass', 240, 3); humF.connect(humG);
  osc('sawtooth', 50, 0.20, humF); osc('sawtooth', 50.7, 0.20, humF); osc('square', 100.4, 0.05, humF);
  const bzP = ctx.createStereoPanner(), bzG = ctx.createGain(), bz = filt('bandpass', 2600, 9);
  bzG.gain.value = 0; noise().connect(bz).connect(bzG).connect(bzP).connect(humG);
  lfo(2.4, 0.9, bzP.pan); lfo(17, 0.55, bzG.gain); lfo(0.6, 900, bz.frequency);

  // ── interior bed
  const inn = ctx.createGain();
  inn.gain.value = 0;
  inn.connect(bus);
  const roomTone = filt('lowpass', 900);
  const roomG = ctx.createGain(); roomG.gain.value = 0.012;
  noise().connect(roomTone).connect(roomG).connect(inn);
  const pen = filt('bandpass', 3800, 1.2);
  const penHP = filt('highpass', 1800);
  const penG = ctx.createGain(); penG.gain.value = 0;
  noise().connect(penHP).connect(pen).connect(penG).connect(inn);

  const ramp = (param, v, sec) => { param.cancelScheduledValues(now()); param.setValueAtTime(param.value, now()); param.linearRampToValueAtTime(v, now() + sec); };

  const env = (freqs, { type = 'sine', a = 2, d = 7, g = 0.05, dest = bus, lp = 4000 } = {}) => {
    const f = filt('lowpass', lp); const G = ctx.createGain(); G.gain.value = 0;
    f.connect(G).connect(dest);
    const t0 = now();
    G.gain.linearRampToValueAtTime(g, t0 + a);
    G.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
    for (const fr of freqs) {
      for (const det of [-3, 3]) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = fr; o.detune.value = det;
        o.connect(f); o.start(t0); o.stop(t0 + a + d + 0.2);
      }
    }
    return f;
  };

  // ── the collapse. Everything goes to `run`, which one cut() silences (the room keeps its tail a moment).
  const cOut = ctx.createGain(); cOut.gain.value = 0.9; cOut.connect(ctx.destination);
  const cVerb = ctx.createConvolver(); cVerb.buffer = impulse(4.5, 2); const cWet = ctx.createGain(); cWet.gain.value = 0.7;
  cVerb.connect(cWet).connect(cOut);
  let run = null;
  const cut = () => { if (run) { const g = run; g.gain.cancelScheduledValues(now()); g.gain.setValueAtTime(g.gain.value, now()); g.gain.linearRampToValueAtTime(0, now() + 0.008); setTimeout(() => g.disconnect(), 60); run = null; } };
  const grain = (t, len, gain, type, f, q, rate = 1, dest = run) => {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = rate;
    const fl = filt(type, f, q), g = ctx.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(fl).connect(g).connect(dest); s.start(t, Math.random() * 3, len + 0.05);
  };
  const tone = (t, type, f0, f1, len, gain, dest = run, a = 0.005) => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(dest); o.start(t); o.stop(t + len + 0.05);
  };
  const col = {
    // the seed leaves the nose: a glass tick and a fall in pitch, as if something tiny were very heavy
    seed() {
      run = ctx.createGain(); run.connect(cOut); run.connect(cVerb);
      const t = now();
      tone(t, 'sine', 2600, 1900, 0.09, 0.12);
      tone(t, 'sine', 190, 34, 1.15, 0.32, run, 0.02);
      grain(t, 0.05, 0.25, 'highpass', 3000, 0.7, 1.6);
    },
    // the strike: the world goes quiet, a body blow, then everything is drawn in for fourteen seconds and stops
    implode(T = 15) {
      if (!run) return;
      const t = now();
      tone(t, 'sine', 70, 19, 3.2, 0.7, run, 0.01);
      grain(t, 2.2, 0.5, 'lowpass', 240, 0.8, 0.5);
      const swell = (node, g0, g1, a = T) => { const g = ctx.createGain(); g.gain.setValueAtTime(g0, t); g.gain.linearRampToValueAtTime(g1, t + a); node.connect(g).connect(run); return g; };
      // under it all: a sub that rises
      for (const [f, g] of [[27.5, 0.35], [41.2, 0.16]]) { const o = ctx.createOscillator(); o.frequency.value = f; swell(o, 0.0001, g); o.start(t); o.stop(t + T + 0.1); }
      // a cluster sliding down an octave as the filter opens
      const lp = filt('lowpass', 160, 2); swell(lp, 0.0001, 0.14);
      lp.frequency.setValueAtTime(160, t); lp.frequency.exponentialRampToValueAtTime(1500, t + T);
      for (const f of [110, 116.5, 164.8, 174.6, 220.6]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f / 2, t + T); o.connect(lp); o.start(t); o.stop(t + T + 0.1); }
      // the inhale: air drawn through a narrowing throat
      const bp = filt('bandpass', 2400, 1.4); swell(bp, 0.0001, 0.42);
      bp.frequency.setValueAtTime(2400, t); bp.frequency.exponentialRampToValueAtTime(90, t + T);
      const n = noise(); n.connect(bp); n.stop(t + T + 0.1);
      // stone giving way, more and more of it
      for (let i = 0; i < 90; i++) { const x = Math.pow(Math.random(), 0.6); grain(t + 1 + x * (T - 1.2), 0.08 + Math.random() * 0.5, 0.05 + x * 0.22, 'lowpass', 120 + Math.random() * 900, 1, 0.4 + Math.random() * 0.6); }
      // and then nothing: the dry sound stops dead, the room rings out
      run.gain.setValueAtTime(1, t + T); run.gain.linearRampToValueAtTime(0, t + T + 0.012);
    },
    // the program fails: clicks, a broken buzz, cuts — more and more over sec seconds, then nothing at all
    fail(sec) {
      run = ctx.createGain(); run.connect(cOut);
      const t = now();
      for (let i = 0; i < 140; i++) {
        const x = Math.pow(Math.random(), 0.55), at = t + x * sec;
        if (Math.random() < 0.7) grain(at, 0.004 + Math.random() * 0.02, 0.08 + x * 0.3, 'highpass', 1500 + Math.random() * 5000, 0.7, 2);
        else tone(at, 'square', [50, 100, 1000, 2000][i % 4], [50, 100, 1000, 2000][i % 4] * (0.97 + Math.random() * 0.06), 0.03 + Math.random() * 0.14, 0.015 + x * 0.05);
      }
      run.gain.setValueAtTime(1, t + sec); run.gain.linearRampToValueAtTime(0, t + sec + 0.005);
    },
    // on black, after the words: one soft chord, very far away
    last() {
      run = ctx.createGain(); run.connect(cOut); run.connect(cVerb);
      env([440, 554.37, 659.25, 880], { a: 3.5, d: 10, g: 0.018, dest: run, lp: 2600 });
    },
  };

  return {
    ctx,
    start() { ctx.resume(); ramp(master.gain, 0.9, 3); ramp(ext.gain, 1, 4); },
    exterior() { ramp(inn.gain, 0, 1); ramp(ext.gain, 1, 3); },
    ship(on, speed01, boost = 0) {
      ramp(shipG.gain, on ? 0.32 + speed01 * 0.25 : 0, 0.25);
      subG.gain.setTargetAtTime(on ? 0.12 + boost * 0.5 : 0, now(), 0.15);
      sub.o.frequency.setTargetAtTime(30 + boost * 14, now(), 0.4);
      roarG.gain.setTargetAtTime(on ? boost * 0.55 : 0, now(), 0.2);
      roar.frequency.setTargetAtTime(220 + boost * 900, now(), 0.3);
      h1.o.frequency.setTargetAtTime(62 + speed01 * 55, now(), 0.2);
      h2.o.frequency.setTargetAtTime(124 + speed01 * 110, now(), 0.2);
      jetG.gain.setTargetAtTime(speed01 * 0.25, now(), 0.2);
      jet.frequency.setTargetAtTime(500 + speed01 * 1600, now(), 0.3);
    },
    step(inside, heavy = false) {
      const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = inside ? 2.5 : 0.7;
      const f = filt(inside ? 'highpass' : 'lowpass', inside ? 2400 : heavy ? 380 : 520); const g = ctx.createGain();
      const t0 = now(); g.gain.setValueAtTime(inside ? 0.025 : heavy ? 0.16 : 0.1, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      s.connect(f).connect(g).connect(bus); s.start(t0, Math.random() * 3, 0.25);
      if (!inside) this.boom(heavy ? 0.1 : 0.05, 48);
    },
    // a low body hit: a sine that drops
    boom(gain, f0 = 55, len = 0.5) {
      const o = ctx.createOscillator(), g = ctx.createGain(), t0 = now();
      o.frequency.setValueAtTime(f0 * 1.8, t0); o.frequency.exponentialRampToValueAtTime(f0 * 0.6, t0 + len);
      g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
      o.connect(g).connect(bus); o.start(t0); o.stop(t0 + len + 0.05);
    },
    thud(k) {
      this.boom(0.25 + k * 0.45, 46, 0.6 + k * 0.8);
      const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.5;
      const f = filt('lowpass', 260 + k * 300), g = ctx.createGain(), t0 = now();
      g.gain.setValueAtTime(0.18 + k * 0.3, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5 + k);
      s.connect(f).connect(g).connect(bus); s.start(t0, Math.random() * 3, 1.6);
    },
    jump() { this.boom(0.12, 70, 0.3); },
    grip() {
      const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 1.4;
      const f = filt('bandpass', 1300, 1.5), g = ctx.createGain(), t0 = now();
      g.gain.setValueAtTime(0.05, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
      s.connect(f).connect(g).connect(bus); s.start(t0, Math.random() * 3, 0.12);
    },
    lift(on) { liftG.gain.setTargetAtTime(0.5, now(), 0.3); setTimeout(() => liftG.gain.setTargetAtTime(0, now(), 0.6), on ? 3200 : 2400); },
    rise() { const f = env([220, 329.63, 440], { a: 1.4, d: 3, g: 0.03, lp: 3000 }); f.frequency.linearRampToValueAtTime(5000, now() + 1.6); },
    liftoff() { this.boom(0.35, 38, 1.4); },
    ignite() {
      this.boom(0.5, 32, 1.8);
      const s = ctx.createBufferSource(); s.buffer = noiseBuf;
      const f = filt('bandpass', 180, 0.6), g = ctx.createGain(), t0 = now();
      f.frequency.exponentialRampToValueAtTime(2400, t0 + 0.5); f.frequency.exponentialRampToValueAtTime(400, t0 + 1.6);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.5, t0 + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.8);
      s.connect(f).connect(g).connect(bus); s.start(t0, Math.random() * 2, 2);
    },
    braam() { const f = env([41.2, 55, 82.4, 110, 164.8], { type: 'sawtooth', a: 1.6, d: 6, g: 0.07, lp: 120 }); f.frequency.linearRampToValueAtTime(900, now() + 2.2); f.frequency.linearRampToValueAtTime(200, now() + 7); },
    // the guns: dry, short, one barrel a hair lower than the other
    shot(i) { clip('shot' + (i & 1), { g: 0.20, rate: 0.96 + Math.random() * 0.08, pan: i ? 0.18 : -0.18 }); this.boom(0.10, 62, 0.16); },
    // where it lands, as far away as it is
    strike(dist, slab) {
      const near = Math.max(0.05, 1 - dist / 900);
      setTimeout(() => { clip('strike' + (Math.random() < 0.5 ? 0 : 1), { g: 0.42 * near * near, rate: (slab ? 0.8 : 0.62) + Math.random() * 0.2, lp: 700 + 9000 * near * near }); }, Math.min(dist / 1.2, 500));
    },
    // the ship comes apart: a hole in the sound, the blow, then ceramic and glass for a long time
    wreck() {
      const t0 = now(), g = ext.gain;
      g.cancelScheduledValues(t0); g.setValueAtTime(0.05, t0); g.linearRampToValueAtTime(1, t0 + 7);
      this.boom(0.95, 34, 2.8); this.boom(0.5, 72, 0.5);
      clip('wreck', { g: 0.95, rate: 0.82 }); clip('wreck', { g: 0.35, rate: 0.41, lp: 900 });
      env([1244.5, 1318.5, 1864.7, 2489], { a: 0.02, d: 6, g: 0.012, lp: 5000 });
      env([36.7, 38.9, 55], { type: 'sawtooth', a: 0.4, d: 7, g: 0.07, lp: 150 });
    },
    hull(k) { clip('hull', { g: 0.25 + k * 0.4, rate: 0.85 + Math.random() * 0.15 }); },
    // what is left of it, burning: one pop at a time
    crackle(k) {
      const s = ctx.createBufferSource(), f = filt('bandpass', 700 + Math.random() * 3800, 2.5), G = ctx.createGain(), P = ctx.createStereoPanner(), t0 = now(), d = 0.008 + Math.random() * 0.05;
      s.buffer = noiseBuf; P.pan.value = 0.25 + Math.random() * 0.3; G.gain.setValueAtTime(k * (0.1 + Math.random() * 0.5), t0); G.gain.exponentialRampToValueAtTime(1e-4, t0 + d);
      s.connect(f).connect(G).connect(P).connect(bus); s.start(t0, Math.random() * 3.5, d + 0.02);
    },
    // the portal: how tight it holds (every frame), one front of light going through you, the last of the way in
    hum(k) { if (Math.abs(k - (this._hum ?? 0)) < 0.004) return; this._hum = k; humG.gain.setTargetAtTime(k * 0.42, now(), 0.12); humF.frequency.setTargetAtTime(160 + k * k * 1400, now(), 0.2); bzG.gain.setTargetAtTime(k * k * 0.6, now(), 0.2); },
    front(k) {
      clip('front', { g: 0.35 + k * 0.6, rate: 0.86 + Math.random() * 0.1 });
      this.boom(0.35 + k * 0.5, 40, 1.1);
      env([46.2, 49, 69.3, 98], { type: 'sawtooth', a: 0.05, d: 2.4, g: 0.05 * k, lp: 420 });
    },
    throat() {
      const f = env([55, 58.3, 82.4, 87.3, 116.5], { type: 'sawtooth', a: 4.6, d: 1.2, g: 0.075, lp: 110 });
      f.frequency.exponentialRampToValueAtTime(3200, now() + 5);
      for (const t of [0, 1150, 2300, 3300, 4100]) setTimeout(() => this.boom(0.4 + t / 12000, 38, 0.9), t);
    },
    // the way out: three strokes, and the sheet gives
    cut() { [0, 150, 290].forEach((t) => setTimeout(() => { penG.gain.setTargetAtTime(0.16, now(), 0.01); penG.gain.setTargetAtTime(0, now() + 0.10, 0.02); }, t)); setTimeout(() => { clip('tear', { g: 0.8, rate: 0.6, dest: inn }); clip('tear', { g: 0.5, rate: 0.35, lp: 1500, dest: inn }); this.boom(0.3, 44, 1.2); }, 430); },
    // and outside again: the air of a very large place
    exhale() {
      const f = filt('lowpass', 1800, 0.6), g = ctx.createGain(), s = noise(), t0 = now();
      s.connect(f).connect(g).connect(bus); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.32, t0 + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 5);
      f.frequency.exponentialRampToValueAtTime(140, t0 + 4.5); s.stop(t0 + 5.2);
      env([55, 82.4, 110, 164.8], { type: 'sawtooth', a: 1.2, d: 6, g: 0.045, lp: 260 });
    },
    sweep(back = false) {
      if (back) { // drawn through the tear
        const f = filt('bandpass', 5000, 2.4), g = ctx.createGain(), s = noise(), t0 = now();
        s.connect(f).connect(g).connect(bus); f.frequency.exponentialRampToValueAtTime(120, t0 + 1.4);
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.3, t0 + 1.1); g.gain.linearRampToValueAtTime(0, t0 + 1.45); s.stop(t0 + 1.6);
        return;
      }
      const f = filt('bandpass', 200, 3); const g = ctx.createGain(); g.gain.value = 0;
      const s = noise(); s.connect(f).connect(g).connect(bus);
      const t0 = now();
      f.frequency.exponentialRampToValueAtTime(7000, t0 + 2.4);
      g.gain.linearRampToValueAtTime(0.25, t0 + 2.3);
      g.gain.linearRampToValueAtTime(0, t0 + 2.45);
      s.stop(t0 + 2.6);
      const o = ctx.createOscillator(); o.frequency.value = 110; o.frequency.exponentialRampToValueAtTime(1760, t0 + 2.4);
      const og = ctx.createGain(); og.gain.value = 0; og.gain.linearRampToValueAtTime(0.06, t0 + 2.3); og.gain.linearRampToValueAtTime(0, t0 + 2.42);
      o.connect(og).connect(bus); o.start(); o.stop(t0 + 2.6);
    },
    inside() { ext.gain.cancelScheduledValues(now()); ext.gain.setValueAtTime(0, now()); ramp(shipG.gain, 0, 0.05); ramp(inn.gain, 1, 2.5); },
    pen(x) { penG.gain.setTargetAtTime(x * 0.09, now(), 0.05); pen.frequency.setTargetAtTime(3000 + Math.random() * 2200, now(), 0.02); },
    chord(i) {
      const C = [[220, 261.63, 329.63], [174.61, 220, 261.63, 349.23], [164.81, 261.63, 329.63, 392], [220, 277.18, 329.63, 493.88], [440, 659.25, 880, 1318.5]][i];
      env(C, { a: 2.5, d: 9, g: 0.035, dest: inn, lp: 2400 });
      env(C.map(f => f / 2), { type: 'triangle', a: 3, d: 8, g: 0.02, dest: inn, lp: 600 });
    },
    // the floor goes: a long low tearing, stone in a room with no walls
    crumble() {
      const f = filt('lowpass', 90, 1.2), g = ctx.createGain(), s = noise(), t0 = now();
      g.gain.value = 0; s.connect(f).connect(g).connect(bus);
      g.gain.linearRampToValueAtTime(0.55, t0 + 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 11);
      f.frequency.linearRampToValueAtTime(260, t0 + 1.2); f.frequency.exponentialRampToValueAtTime(50, t0 + 10);
      s.stop(t0 + 11.5);
      env([36.7, 38.9], { type: 'sawtooth', a: 0.6, d: 7, g: 0.05, lp: 140 });
    },
    // the ink floods: a low cluster that swells and then everything goes quiet
    flood() {
      env([55, 58.3, 82.4, 87.3], { type: 'sawtooth', a: 5, d: 9, g: 0.05, dest: inn, lp: 420 });
      ramp(master.gain, 0.0001, 11);
    },
    // a shard leaves the hand: a thin rising whistle
    toss() {
      const o = ctx.createOscillator(), g = ctx.createGain(), t0 = now();
      o.type = 'sine'; o.frequency.setValueAtTime(900, t0); o.frequency.exponentialRampToValueAtTime(2600, t0 + 0.55);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.03, t0 + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
      o.connect(g).connect(bus); o.start(t0); o.stop(t0 + 0.65);
      this.boom(0.08, 90, 0.25);
    },
    // the ship assembles out of light: a glassy cluster that rises and locks with a low hit
    summon() {
      const f = env([329.63, 493.88, 659.25, 987.77], { type: 'triangle', a: 1.3, d: 2.6, g: 0.03, lp: 1200 });
      f.frequency.exponentialRampToValueAtTime(7000, now() + 1.6);
      env([55, 82.4], { type: 'sawtooth', a: 1.4, d: 3, g: 0.05, lp: 160 });
      setTimeout(() => this.boom(0.45, 36, 1.6), 1650);
    },
    // the body comes apart into the ship (or back out of it): air drawn through glass, a chord that opens
    merge(out = false) {
      const f = filt('bandpass', out ? 5000 : 300, 2.2), g = ctx.createGain(), s = noise(), t0 = now();
      g.gain.value = 0; s.connect(f).connect(g).connect(bus);
      f.frequency.exponentialRampToValueAtTime(out ? 300 : 5000, t0 + 1.5);
      g.gain.linearRampToValueAtTime(0.14, t0 + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.2);
      s.stop(t0 + 2.4);
      env(out ? [220, 277.18, 329.63] : [220, 329.63, 440, 554.37], { a: 1.2, d: 3.2, g: 0.03, lp: 2600 });
    },
    // the hull meets stone: a deep hit, grit, a ringing of the glass inside
    crash(k) {
      this.thud(0.4 + k * 0.6);
      this.boom(0.3 + k * 0.4, 30, 1.2 + k);
      env([1318.5, 1760, 2349], { type: 'sine', a: 0.01, d: 1.5 + k * 2, g: 0.012 + k * 0.02, lp: 6000 });
    },
    end() { this.chord(4); ramp(master.gain, 0.6, 8); },
    reset() { ramp(master.gain, 0.9, 2); this.hum(0); this.exterior(); cut(); },
    hold(on) { if (on) ctx.suspend(); else ctx.resume(); },
    // ── the second ending: its own line to the speakers, so the world can go silent underneath it
    unmake() { cut(); col.seed(); },
    implode(sec) { ramp(master.gain, 0.0001, 0.18); col.implode(sec); },
    fail(sec) { col.fail(sec); },
    last() { col.last(); },
  };
}
