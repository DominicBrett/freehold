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

// Christmas has a soundtrack of its own: carols for full band or orchestra
// between newer seasonal pieces.
const band = (name, file) => ({ name: `U.S. Air Force ${name}`, licence: 'Public domain', url: `https://commons.wikimedia.org/wiki/File:${file}.mp3` });
const BUCKLEY = { name: 'Scott Buckley', licence: 'CC BY 4.0', url: 'https://www.scottbuckley.com.au/library/' };
const MACLEOD = { name: 'Kevin MacLeod', licence: 'CC BY 4.0', url: 'https://incompetech.com/music/royalty-free/' };
const CAROLS = [
  ['christmas-overture', 'Christmas Overture'],
  ['carol-of-the-bells', 'Carol of the Bells', band('Heritage of America Band',
    'Carol_of_the_Bells,_Ukrainian_-_Concert_Band_-_United_States_Air_Force_Heritage_of_America_Band')],
  ['we-wish-you-a-merry-christmas', 'We Wish You a Merry Christmas', MACLEOD],
  ['sounds-of-the-season', 'A Christmas Overture', band('Reserve Band',
    'A_Christmas_Overture_-_Concert_Band_-_United_States_Air_Force_Reserve_Band')],
  ['dance-of-the-sugar-plum-fairies', 'Dance of the Sugar Plum Fairies', MACLEOD],
  ['fum-fum-fum', 'Fum, Fum, Fum', band('Heritage of America Band',
    'Three_European_Carols_-_I._Fum,_Fum,_Fum_-_Concert_Band_-_United_States_Air_Force_Heritage_of_America_Band')],
];
const FIRESIDE = [
  ['first-snow', 'First Snow'],
  ['o-holy-night', 'O Holy Night', band('Band of the Golden West',
    'Cantique_de_No%C3%ABl_(O_Holy_Night)_-_Concert_Band_-_United_States_Air_Force_Band_of_the_Golden_West')],
  ['frankincense-and-myrrh', 'Frankincense and Myrrh'],
  ['gesu-bambino', 'Gesù Bambino', band('Band of Mid-America',
    'Gesu_Bambino_-_Concert_Band_-_United_States_Air_Force_Band_of_Mid-America')],
  ['winter-waltz', 'Winter Waltz'],
  ['soar', 'Soar'],
];

export const TRACKS = [...THEMES, ...INTERLUDES];
export const FESTIVE = [...CAROLS, ...FIRESIDE];

function shuffled(tracks) {
  const order = [...tracks];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function playlist(opening = false, festive = false) {
  const lively = festive ? CAROLS : THEMES;
  const themes = opening ? [lively[0], ...shuffled(lively.slice(1))] : shuffled(lively);
  const quieter = shuffled(festive ? FIRESIDE : INTERLUDES);
  return themes.flatMap((theme, i) => [theme, quieter[i]]);
}

// Stream from the local installation. Only the two sides of a crossfade need players.
export class Soundtrack {
  constructor(ctx, output, onChange, festive = false) {
    this.festive = festive;
    this.ctx = ctx;
    this.onChange = onChange;
    this.queue = playlist(true, festive);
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

  // Change to the Christmas programme or back, crossfading if music is playing.
  setFestive(on) {
    if (on === this.festive) return;
    this.festive = on;
    this.queue = playlist(true, on);
    if (!this.current) return;
    const { file } = this;
    if ((on ? FESTIVE : TRACKS).some(track => track[0] === file)) this.queue = this.queue.filter(track => track[0] !== file);
    else if (this.current.media.paused) this.current = null; // start() picks from the new queue
    else this.next(2.6);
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
    if (!this.queue.length) this.queue = playlist(false, this.festive);
    const previous = this.current;
    const player = this.players.find(p => p !== previous);
    clearTimeout(player.stopTimer);
    const [file, title, credit = BUCKLEY] = this.queue.shift();
    player.media.src = './audio/music/' + file + '.ogg';
    this.current = player;
    Object.assign(this, { file, title, credit });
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
      if (this.failures < TRACKS.length) this.next();
    }
  }
}
