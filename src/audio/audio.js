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
const TAKES = { click: 3, dice: 3, road: 2, card: 2 };
const CUES = [
  ...Object.keys(TAKES), 'settlement', 'city', 'produce', 'offer', 'trade', 'reject',
  'reveal', 'seven', 'robber', 'steal', 'turn', 'emote', 'chat', 'error', 'join',
  'award', 'win', 'defeat',
];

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
    this.soundtrack = new Soundtrack(ctx, this.duck, () => this.onTrackChange?.());

    // Only the short effects are decoded up front, so a roll or placement starts immediately.
    for (const name of CUES) {
      const count = TAKES[name] || 1;
      const takes = Array.from({ length: count }, (_, n) => this.loadEffect(count === 1 ? name : name + (n + 1)));
      this.effects.set(name, takes);
    }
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

  async play(name, delay = 0) {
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
    if (takes.length > 1) source.playbackRate.value = 0.974 + Math.random() * 0.052;
    source.connect(this.sfxBus);
    source.start(t);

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
