// Procedural music + synthesized sound effects (no audio files needed).

const SETTINGS_KEY = 'freehold.audio';

const DEFAULTS = { master: 0.8, music: 0.55, sfx: 0.8, musicOn: true, sfxOn: true };

function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// D major / B minor flavoured progressions (MIDI root notes + chord intervals)
const SECTIONS = [
  [[50, [0, 4, 7]], [57, [0, 4, 7]], [59, [0, 3, 7]], [55, [0, 4, 7]]], // D A Bm G
  [[55, [0, 4, 7]], [50, [0, 4, 7]], [52, [0, 3, 7]], [57, [0, 4, 7, 10]]], // G D Em A7
  [[59, [0, 3, 7]], [55, [0, 4, 7]], [50, [0, 4, 7]], [57, [0, 4, 7]]], // Bm G D A
  [[52, [0, 3, 7]], [54, [0, 3, 7]], [55, [0, 4, 7]], [57, [0, 4, 7]]], // Em F#m G A
];
const SCALE = [0, 2, 4, 7, 9]; // major pentatonic over D

class AudioEngine {
  constructor() {
    this.settings = loadSettings();
    this.ctx = null;
    this.started = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    // reverb send
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.8);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.35;
    this.reverbSend.connect(this.reverb).connect(this.musicBus);
    this.noiseBuf = this.makeNoise();
    this.applySettings();
    return true;
  }

  impulse(sec) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    return buf;
  }

  makeNoise() {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // ----------------------------- settings -----------------------------------
  set(key, value) {
    this.settings[key] = value;
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch {}
    this.applySettings();
    if (key === 'musicOn' && value) this.startMusic();
  }

  applySettings() {
    if (!this.ctx) return;
    const s = this.settings;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.master, t, 0.05);
    this.musicBus.gain.setTargetAtTime(s.musicOn ? s.music * 0.6 : 0, t, 0.1);
    this.sfxBus.gain.setTargetAtTime(s.sfxOn ? s.sfx : 0, t, 0.05);
  }

  // ----------------------------- music --------------------------------------
  startMusic() {
    if (!this.ensure()) return;
    if (this.started) return;
    this.started = true;
    this.bpm = 82;
    this.beat = 60 / this.bpm;
    this.nextTime = this.ctx.currentTime + 0.2;
    this.bar = 0;
    this.section = 0;
    this.melodyNote = 2;
    this.timer = setInterval(() => this.schedule(), 120);
  }

  schedule() {
    const ctx = this.ctx;
    if (!ctx) return;
    while (this.nextTime < ctx.currentTime + 0.6) {
      this.scheduleBar(this.nextTime);
      this.nextTime += this.beat * 4;
      this.bar++;
      if (this.bar % 4 === 0) {
        this.section = (this.section + 1 + (Math.random() < 0.3 ? 1 : 0)) % SECTIONS.length;
      }
    }
  }

  scheduleBar(t0) {
    const [root, intervals] = SECTIONS[this.section][this.bar % 4];
    const b = this.beat;
    const chord = intervals.map((i) => root + i);
    const intensity = 0.6 + 0.4 * Math.sin(this.bar / 9); // slow swells
    // pad
    for (const n of chord) this.pad(midiToHz(n), t0, b * 4.1, 0.05 * intensity);
    // bass
    this.bass(midiToHz(root - 12), t0, b * 1.8, 0.16);
    this.bass(midiToHz(root - 12 + (Math.random() < 0.5 ? 7 : 0)), t0 + b * 2, b * 1.8, 0.12);
    // lute arpeggio on eighth notes
    const arp = [0, 1, 2, 1, 2, 1, 0, 2].map((k) => chord[k % chord.length] + 12);
    const pattern = this.bar % 2 === 0 ? [0, 1, 2, 3, 4, 5, 6, 7] : [0, 2, 3, 4, 6, 7];
    for (const i of pattern) this.pluck(midiToHz(arp[i]), t0 + i * b * 0.5 + Math.random() * 0.01, 0.07 + (i === 0 ? 0.03 : 0));
    // flute melody: phrases on 3 of every 4 bars
    if (this.bar % 4 !== 3) {
      const slots = [0, 1, 1.5, 2, 3, 3.5];
      let t = 0;
      for (const s of slots) {
        if (Math.random() < 0.3) continue;
        // random walk on pentatonic, pull towards chord tones on strong beats
        this.melodyNote += Math.floor(Math.random() * 3) - 1;
        this.melodyNote = Math.max(0, Math.min(9, this.melodyNote));
        let midi = 74 + SCALE[this.melodyNote % 5] + 12 * Math.floor(this.melodyNote / 5) - 12;
        if (s % 2 === 0) {
          const ct = chord.map((c) => c + 24).reduce((a, c) => (Math.abs(c - midi) < Math.abs(a - midi) ? c : a));
          midi = ct;
        }
        const len = (slots[slots.indexOf(s) + 1] ?? 4) - s;
        this.flute(midiToHz(midi), t0 + s * b, len * b * 0.95, 0.05 * intensity);
        t = s;
      }
      void t;
    }
    // soft percussion
    this.drum(t0, 0.25);
    this.drum(t0 + b * 2, 0.15);
    for (let i = 0; i < 8; i++) if (i % 2 === 1) this.shaker(t0 + i * b * 0.5, 0.025);
  }

  voiceOut(gain, reverbAmt = 0.5) {
    gain.connect(this.musicBus);
    const s = this.ctx.createGain();
    s.gain.value = reverbAmt;
    gain.connect(s).connect(this.reverbSend);
  }

  pad(f, t, dur, vol) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.35);
    g.gain.linearRampToValueAtTime(vol * 0.8, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, t + dur);
    lp.connect(g);
    this.voiceOut(g, 0.8);
    for (const det of [-7, 6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  bass(f, t, dur, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    this.voiceOut(g, 0.1);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  pluck(f, t, vol) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(f * 6, t);
    lp.frequency.exponentialRampToValueAtTime(f * 1.2, t + 0.5);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 1.1);
    lp.connect(g);
    this.voiceOut(g, 0.5);
    for (const [type, mul, v] of [['triangle', 1, 1], ['sine', 2, 0.35]]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * mul;
      const og = ctx.createGain();
      og.gain.value = v;
      o.connect(og).connect(lp);
      o.start(t);
      o.stop(t + 1.2);
    }
  }

  flute(f, t, dur, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.2;
    const vg = ctx.createGain();
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(0.4, dur));
    vib.connect(vg).connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.07);
    g.gain.setValueAtTime(vol, t + Math.max(0.08, dur - 0.1));
    g.gain.linearRampToValueAtTime(0, t + dur + 0.05);
    // breath noise
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f * 2;
    bp.Q.value = 2;
    const ng = ctx.createGain();
    ng.gain.value = 0.05;
    n.connect(bp).connect(ng).connect(g);
    o.connect(g);
    this.voiceOut(g, 0.9);
    o.start(t);
    vib.start(t);
    n.start(t, Math.random());
    const end = t + dur + 0.1;
    o.stop(end);
    vib.stop(end);
    n.stop(end);
  }

  drum(t, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(g);
    this.voiceOut(g, 0.3);
    o.start(t);
    o.stop(t + 0.45);
  }

  shaker(t, vol) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    n.connect(hp).connect(g);
    this.voiceOut(g, 0.2);
    n.start(t, Math.random());
    n.stop(t + 0.1);
  }

  // ----------------------------- SFX ----------------------------------------
  tone(f, t, dur, { type = 'sine', vol = 0.2, attack = 0.005, slide = null } = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise(t, dur, { vol = 0.2, freq = 1000, q = 1, type = 'bandpass', sweep = null } = {}) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    n.connect(f).connect(g).connect(this.sfxBus);
    n.start(t, Math.random());
    n.stop(t + dur + 0.05);
  }

  play(name) {
    if (!this.ensure() || !this.settings.sfxOn) return;
    const t = this.ctx.currentTime + 0.01;
    switch (name) {
      case 'click':
        this.tone(880, t, 0.08, { vol: 0.12 });
        this.tone(1320, t + 0.01, 0.06, { vol: 0.05 });
        break;
      case 'hover':
        this.tone(1500, t, 0.03, { vol: 0.025 });
        break;
      case 'dice':
        for (let i = 0; i < 9; i++) {
          const dt = i * 0.055 + Math.random() * 0.04;
          this.noise(t + dt, 0.05, { vol: 0.35 - i * 0.03, freq: 1800 + Math.random() * 1500, q: 4 });
          this.tone(300 + Math.random() * 300, t + dt, 0.04, { vol: 0.06, type: 'triangle' });
        }
        break;
      case 'settlement':
        this.tone(160, t, 0.25, { vol: 0.35, slide: 70 });
        this.noise(t, 0.12, { vol: 0.25, freq: 600, q: 1.2 });
        this.tone(660, t + 0.12, 0.25, { vol: 0.08, type: 'triangle' });
        this.tone(990, t + 0.2, 0.3, { vol: 0.06, type: 'triangle' });
        break;
      case 'city':
        for (let i = 0; i < 3; i++) {
          this.noise(t + i * 0.12, 0.06, { vol: 0.3, freq: 3500, q: 8 });
          this.tone(1200, t + i * 0.12, 0.15, { vol: 0.06, type: 'square' });
        }
        this.tone(130, t + 0.36, 0.4, { vol: 0.35, slide: 60 });
        [523, 659, 784].forEach((f, i) => this.tone(f, t + 0.42 + i * 0.07, 0.5, { vol: 0.08, type: 'triangle' }));
        break;
      case 'road':
        this.tone(220, t, 0.12, { vol: 0.25, slide: 120, type: 'triangle' });
        this.noise(t, 0.08, { vol: 0.2, freq: 900, q: 2 });
        break;
      case 'card':
        this.noise(t, 0.25, { vol: 0.25, freq: 800, sweep: 5000, q: 0.8 });
        break;
      case 'produce':
        [1046, 1318, 1568].forEach((f, i) => this.tone(f, t + i * 0.06, 0.35, { vol: 0.07, type: 'triangle' }));
        break;
      case 'trade':
        [1568, 2093].forEach((f, i) => this.tone(f, t + i * 0.09, 0.3, { vol: 0.08, type: 'square' }));
        this.noise(t, 0.1, { vol: 0.1, freq: 6000, q: 3 });
        break;
      case 'steal':
        [740, 622, 523].forEach((f, i) => this.tone(f, t + i * 0.1, 0.18, { vol: 0.1, type: 'triangle' }));
        break;
      case 'seven':
        [110, 116.5, 164.8].forEach((f) => this.tone(f, t, 1.4, { vol: 0.12, type: 'sawtooth', attack: 0.05 }));
        this.noise(t, 1.2, { vol: 0.25, freq: 120, q: 0.7, type: 'lowpass' });
        break;
      case 'raider':
        this.tone(200, t, 0.5, { vol: 0.15, slide: 90, type: 'sawtooth' });
        this.noise(t + 0.4, 0.3, { vol: 0.2, freq: 300, q: 1 });
        break;
      case 'turn':
        this.tone(784, t, 0.6, { vol: 0.12 });
        this.tone(1175, t + 0.15, 0.8, { vol: 0.1 });
        this.tone(1568, t + 0.15, 0.8, { vol: 0.03 });
        break;
      case 'emote':
        this.tone(500, t, 0.12, { vol: 0.15, slide: 1100 });
        break;
      case 'chat':
        this.tone(1046, t, 0.08, { vol: 0.06 });
        break;
      case 'error':
        this.tone(180, t, 0.12, { vol: 0.15, type: 'square' });
        this.tone(150, t + 0.13, 0.15, { vol: 0.15, type: 'square' });
        break;
      case 'award':
        [523, 784, 1046].forEach((f, i) => this.tone(f, t + i * 0.1, 0.6, { vol: 0.1, type: 'triangle' }));
        break;
      case 'win': {
        const seq = [523, 659, 784, 1046, 784, 1046, 1318];
        seq.forEach((f, i) => this.tone(f, t + i * 0.14, 0.5, { vol: 0.12, type: 'triangle' }));
        [523, 659, 784, 1046].forEach((f) => this.tone(f, t + 1.0, 2.0, { vol: 0.07, type: 'sawtooth', attack: 0.05 }));
        break;
      }
      case 'join':
        this.tone(660, t, 0.15, { vol: 0.1 });
        this.tone(990, t + 0.1, 0.25, { vol: 0.1 });
        break;
    }
  }
}

export const audio = new AudioEngine();
