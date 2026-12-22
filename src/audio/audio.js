import { Soundtrack } from './soundtrack.js';

const SETTINGS_KEY = 'freehold.audio';
const DEFAULTS = { master: 0.8, music: 0.55, sfx: 0.8, musicOn: true, sfxOn: true, muted: false };

function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

// Repeated gestures have multiple takes. Keep the pitched cues at concert pitch.
const TAKES = {
  click: 3, dice: 3, road: 2, card: 2,
  rustle: 2, brush: 2, splash: 3, sheep: 2, cow: 2, gull: 3, goose: 2, hail: 2,
};
const CUES = [
  ...Object.keys(TAKES), 'settlement', 'city', 'produce', 'offer', 'trade', 'reject',
  'reveal', 'seven', 'robber', 'steal', 'turn', 'emote', 'chat', 'error', 'join',
  'award', 'win', 'defeat', 'snowfall', 'horse', 'hooves',
];
export const EFFECTS = Object.fromEntries(CUES.map(cue =>
  [cue, TAKES[cue] ? Array.from({ length: TAKES[cue] }, (_, n) => cue + (n + 1)) : [cue]]));

// What the island sounds like when it is clicked, for the player who clicked
// and nobody else. A voice breaks off when its owner speaks again.
const voice = (cue, rate = 1, volume = 1) => ({ cue, rate, volume, voice: true });
const hooves = volume => ({ cue: 'hooves', volume });
export const NUDGES = {
  tree: [{ cue: 'rustle' }], bush: [{ cue: 'brush' }], snow: [{ cue: 'snowfall' }], water: [{ cue: 'splash' }],
  sheep: [voice('sheep'), hooves(0.5)], lamb: [voice('sheep', 1.38, 0.8), hooves(0.3)],
  cattle: [voice('cow'), hooves(1)], horse: [voice('horse'), hooves(0.8)],
  gull: [voice('gull')], goose: [voice('goose')],
  driver: [voice('hail', 1.06)], drover: [voice('hail', 0.96)], fisher: [voice('hail', 0.88)],
};

// Music gain and hold time in seconds, independent of the user's volume controls.
const DUCK = {
  turn: [0.7, 0.55], reject: [0.58, 0.65], city: [0.55, 1.1],
  seven: [0.44, 1.5], award: [0.4, 1.35], win: [0.1, 4.35], defeat: [0.17, 2.9],
};

class AudioEngine {
  constructor() {
    this.settings = loadSettings();
    this.ctx = null;
    this.effects = new Map();
    this.voices = new Map();
    this.lastTake = {};
    this.duckUntil = 0;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -6;
    comp.knee.value = 6;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;
    this.master.connect(comp).connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.duck = ctx.createGain();
    this.duck.connect(this.musicBus).connect(this.master);
    this.sfxBus.connect(this.master);
    this.applySettings(true);
    this.soundtrack = new Soundtrack(ctx, this.duck, () => this.onTrackChange?.(), this.festive);

    // Only the short effects are decoded up front, so a roll or placement starts immediately.
    for (const [name, files] of Object.entries(EFFECTS)) this.effects.set(name, files.map(file => this.loadEffect(file)));
    return true;
  }

  async loadEffect(file) {
    try {
      const response = await fetch('./audio/sfx/' + file + '.ogg');
      return await this.ctx.decodeAudioData(await response.arrayBuffer());
    } catch (error) {
      console.warn('Unable to load sound effect', file, error);
      return null;
    }
  }

  set(key, value) {
    this.settings[key] = value;
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch {}
    this.applySettings();
    if (key === 'musicOn') {
      if (value) this.startMusic();
      else this.soundtrack?.pause();
      this.onTrackChange?.();
    }
  }

  applySettings(initial = false) {
    if (!this.ctx) return;
    const s = this.settings;
    const level = (node, value) => {
      if (initial) node.gain.value = value;
      else node.gain.setTargetAtTime(value, this.ctx.currentTime, 0.035);
    };
    level(this.master, s.muted ? 0 : s.master);
    level(this.musicBus, s.musicOn ? s.music * 0.82 : 0);
    level(this.sfxBus, s.sfxOn ? s.sfx : 0);
  }

  // Make way for a film with music of its own.
  hush(on) {
    if (!this.ctx) return;
    if (on) {
      this.musicBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
      this.soundtrack.pause();
    } else {
      this.applySettings();
      this.startMusic();
    }
  }

  // Christmas brings its own soundtrack.
  setFestive(on) {
    this.festive = on;
    this.soundtrack?.setFestive(on);
  }

  startMusic() {
    if (this.settings.musicOn && this.ensure()) this.soundtrack.start();
  }

  setShore(level) {
    if (!this.ctx || this.shoreLevel === level) return;
    this.shoreLevel = level;
    if (!this.shore && !level) return;
    if (!this.shore) {
      this.shore = new Audio('./audio/sfx/shore.ogg');
      this.shore.loop = true;
      this.surf = this.ctx.createGain();
      this.surf.gain.value = 0;
      this.ctx.createMediaElementSource(this.shore).connect(this.surf).connect(this.sfxBus);
    }
    this.surf.gain.setTargetAtTime(level, this.ctx.currentTime, 0.48);
    clearTimeout(this.shoreTimer);
    if (!level) this.shoreTimer = setTimeout(() => this.shore.pause(), 3000);
    else if (this.shore.paused) this.shore.play().catch(error => console.warn('Unable to play surf', error));
  }

  // Returns a function that adds one swept tone or band of filtered noise.
  synth() {
    if (!this.settings.sfxOn || !this.settings.sfx || !this.ctx) return null;
    const ctx = this.ctx, start = ctx.currentTime;
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    const { noise } = this;
    return (delay, duration, from, to, volume, attack, type) => {
      const t = start + delay;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(volume, t + attack);
      env.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      env.connect(this.sfxBus);
      const source = type ? ctx.createBufferSource() : ctx.createOscillator();
      const filter = type ? ctx.createBiquadFilter() : source;
      if (type) {
        source.buffer = noise;
        filter.type = type;
        source.connect(filter);
      }
      filter.frequency.setValueAtTime(from, t);
      filter.frequency.exponentialRampToValueAtTime(to, t + duration);
      filter.connect(env);
      source.start(t);
      source.stop(t + duration);
    };
  }

  // Something on the island was clicked.
  nudge(kind) {
    for (const { cue, voice, ...how } of NUDGES[kind]) this.play(cue, 0, { ...how, speaker: voice && kind });
  }

  // Layer a falling low rumble with filtered surf. Short, uneven impulses
  // add the cracks of the mast and planking on the second beat.
  kraken(cue) {
    const layer = this.synth();
    if (!layer) return;
    const impact = cue === 'break';
    layer(0, 2.85, impact ? 107 : 73, 31, 0.19, impact ? 0.02 : 0.62);
    layer(0, 2.85, 370, 92, 0.95, impact ? 0.025 : 0.54, 'lowpass');
    layer(0.23, 2.74, 1850, 442, 0.21, 0.56, 'bandpass');
    if (impact) for (const delay of [0, 0.07, 0.11, 0.25, 0.4]) {
      layer(delay, 0.37, 810 + Math.random() * 1690, 163, 0.32, 0.003, 'bandpass');
    }
  }

  async play(name, delay = 0, { rate = 1, volume = 1, speaker } = {}) {
    if (!this.settings.sfxOn || !this.settings.sfx || !this.ensure()) return;
    const takes = this.effects.get(name);
    if (!takes) return;
    let index = 0;
    if (takes.length > 1) {
      const last = this.lastTake[name];
      index = last == null ? Math.floor(Math.random() * takes.length)
        : (last + 1 + Math.floor(Math.random() * (takes.length - 1))) % takes.length;
      this.lastTake[name] = index;
    }
    const buffer = await takes[index];
    if (!buffer || !this.settings.sfxOn || !this.settings.sfx) return;
    const t = this.ctx.currentTime + delay;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate * (takes.length > 1 ? 0.974 + Math.random() * 0.052 : 1);
    const level = this.ctx.createGain();
    level.gain.value = volume;
    source.connect(level).connect(this.sfxBus);
    source.start(t);
    if (speaker) {
      const last = this.voices.get(speaker);
      last?.level.gain.setTargetAtTime(0, t, 0.025);
      last?.source.stop(t + 0.15);
      this.voices.set(speaker, { source, level });
    }

    if (DUCK[name]) {
      const [gain, hold] = DUCK[name];
      if (t + hold <= this.duckUntil) return;
      this.duckUntil = t + hold;
      const param = this.duck.gain;
      param.cancelAndHoldAtTime(t);
      param.setTargetAtTime(gain, t, 0.045);
      param.setTargetAtTime(1, this.duckUntil, 0.38);
    }
  }
}

export const audio = new AudioEngine();
