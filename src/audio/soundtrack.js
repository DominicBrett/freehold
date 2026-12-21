// Alternate broad orchestral themes with quieter passages for building and trading.
const THEMES = [
  ['into-the-wilds', 'Into The Wilds'],
  ['the-great-sea', 'The Great Sea'],
  ['age-of-wonder', 'Age of Wonder'],
  ['ride-the-wind', 'Ride The Wind'],
  ['wayfarer', 'Wayfarer'],
  ['clarion', 'Clarion'],
];
const INTERLUDES = [
  ['memories-of-stone', 'Memories Of Stone'],
  ['echoes-of-home', 'Echoes Of Home'],
  ['path-through-the-mountains', 'Path Through The Mountains'],
  ['winter-waltz', 'Winter Waltz'],
  ['passage-of-time', 'Passage Of Time'],
  ['a-dragons-lullaby-2023', 'A Dragon’s Lullaby'],
];

export const TRACKS = [...THEMES, ...INTERLUDES];

function shuffled(tracks) {
  const order = [...tracks];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function playlist(opening = false) {
  const themes = opening ? [THEMES[0], ...shuffled(THEMES.slice(1))] : shuffled(THEMES);
  const quieter = shuffled(INTERLUDES);
  return themes.flatMap((theme, i) => [theme, quieter[i]]);
}

// Stream from the local installation. Only the two sides of a crossfade need players.
export class Soundtrack {
  constructor(ctx, output, onChange) {
    this.ctx = ctx;
    this.onChange = onChange;
    this.queue = playlist(true);
    this.players = [0, 1].map(() => {
      const media = new Audio();
      const gain = ctx.createGain();
      ctx.createMediaElementSource(media).connect(gain).connect(output);
      const player = { media, gain: gain.gain };
      media.ontimeupdate = () => {
        const remaining = media.duration - media.currentTime;
        if (player === this.current && !media.paused && remaining <= 5) this.next(remaining);
      };
      media.onended = () => {
        if (player === this.current) this.next();
      };
      return player;
    });
  }

  start() {
    clearTimeout(this.pauseTimer);
    if (!this.current) this.next();
    else if (this.current.media.paused) this.play(this.current);
  }

  pause() {
    // Let the music bus fade to silence before suspending playback.
    this.pauseTimer = setTimeout(() => {
      for (const player of this.players) player.media.pause();
    }, 220);
  }

  next(fade = 1.2) {
    if (!this.queue.length) this.queue = playlist();
    const previous = this.current;
    const player = this.players.find(p => p !== previous);
    clearTimeout(player.stopTimer);
    const [file, title] = this.queue.shift();
    player.media.src = './audio/music/' + file + '.ogg';
    this.current = player;
    this.title = title;
    this.onChange();

    const now = this.ctx.currentTime;
    if (previous) {
      previous.gain.cancelAndHoldAtTime(now);
      previous.gain.linearRampToValueAtTime(0, now + fade);
      previous.stopTimer = setTimeout(() => previous.media.pause(), fade * 1000 + 50);
    }
    player.gain.cancelScheduledValues(now);
    player.gain.setValueAtTime(0, now);
    player.gain.linearRampToValueAtTime(1, now + (previous ? Math.min(fade, 1.8) : 0.65));
    this.play(player);
  }

  async play(player) {
    try {
      await player.media.play();
      this.failures = 0;
    } catch (error) {
      // A fast skip, mute or the browser's gesture requirement can interrupt play().
      if (player !== this.current || error.name === 'AbortError' || error.name === 'NotAllowedError') return;
      console.warn('Unable to play', player.media.src, error);
      this.failures = (this.failures || 0) + 1;
      if (this.failures < THEMES.length + INTERLUDES.length) this.next();
    }
  }
}
