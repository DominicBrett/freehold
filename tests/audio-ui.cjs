// Run after npm run build with electron tests/audio-ui.cjs [path/to/app.asar].
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
app.setPath('userData', path.join(root, '.scratch', 'audio-ui-profile'));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
setTimeout(() => app.exit(2), 60000);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1100, height: 680, useContentSize: true,
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  const web = win.webContents;
  web.setAudioMuted(true);
  web.setFrameRate(12);
  await web.session.clearStorageData({ storages: ['localstorage'] });
  await web.loadFile(path.resolve(process.argv[2] || root, 'dist/index.html'));
  const result = await web.executeJavaScript(`(async () => {
    const a = window.__freehold.audio;
    const q = s => document.querySelector(s);
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const check = (condition, message) => { if (!condition) throw new Error(message); };
    const until = async (fn, message) => {
      for (let i = 0; i < 100; i++) {
        if (fn()) return;
        await sleep(50);
      }
      throw new Error(message);
    };
    await until(() => a.soundtrack?.current, 'Autoplay failed');
    const music = a.soundtrack;
    const effects = await Promise.all([...a.effects.values()].flat());
    check(effects.length && effects.every(b => b?.numberOfChannels === 2 && b.duration > 0), 'Effect decode failed');
    const meter = bus => {
      const node = a.ctx.createAnalyser();
      node.fftSize = 8192;
      bus.connect(node);
      const samples = new Float32Array(node.fftSize);
      return () => {
        node.getFloatTimeDomainData(samples);
        return samples.some(x => Math.abs(x) > 0.001);
      };
    };
    const musicAudible = meter(a.musicBus);
    const effectAudible = meter(a.sfxBus);
    q('[data-act=settings]').click();
    const next = q('[data-next-track]');
    const toggle = q('[data-tog=musicOn]');
    const title = () => q('[data-track]').textContent;
    await until(musicAudible, 'Music bus silent');
    const opening = music.current.media;
    toggle.click();
    await until(() => opening.paused && !musicAudible(), 'Mute failed');
    check(next.disabled, 'Skip enabled while muted');
    const position = opening.currentTime;
    toggle.click();
    await until(() => opening.currentTime > position && musicAudible(), 'Resume failed');
    await a.play('reject');
    await until(() => effectAudible() && a.duck.gain.value < 0.8, 'No rejection or music duck');
    await until(() => a.duck.gain.value > 0.97, 'Music did not recover');
    await until(() => !effectAudible(), 'Rejection did not finish');
    a.kraken('breach');
    await until(effectAudible, 'No Kraken breach');
    a.kraken('break');
    const titles = new Set([title()]);
    opening.currentTime = opening.duration - 4;
    await until(() => music.current.media !== opening, 'Missing automatic transition');
    check(!opening.paused, 'Missing crossfade');
    for (let i = 1; i < 12; i++) {
      const media = music.current.media;
      await until(() => media.duration > 150 && media.currentTime > 0, 'Cannot stream ' + title());
      check(title() === music.title && !titles.has(title()), 'Stale or repeated title');
      titles.add(title());
      next.click();
    }
    await until(() => music.current.media.currentTime > 0 && music.players.filter(p => !p.media.paused).length === 1,
      'Playback did not settle after skipping into the next cycle');
    check(!music.failures && musicAudible(), 'Playlist restart failed');
    // Christmas swaps in its own programme and gives the usual one back.
    const list = () => [music.file, ...music.queue.map(t => t[0])];
    q('[data-christmas]').click();
    check(music.file === 'christmas-overture' && title() === 'Christmas Overture', 'Christmas soundtrack did not start');
    const carols = new Set();
    for (let i = 0; i < 12; i++) {
      const media = music.current.media;
      await until(() => media.duration > 60 && media.currentTime > 0, 'Cannot stream ' + title());
      check(!carols.has(music.file) && q('[data-track-credit]').textContent.includes(music.credit.name), 'Wrong credit for ' + title());
      carols.add(music.file);
      if (i < 11) next.click();
    }
    check(carols.has('o-come-all-ye-faithful') && carols.has('winter-waltz') && !music.failures, 'Christmas programme incomplete');
    q('[data-christmas]').click();
    check(!list().includes('christmas-overture') && list().includes('into-the-wilds'), 'Usual soundtrack did not return');
    // The film on the title screen has music of its own.
    q('[data-close]').click();
    q('[data-act=news]').click();
    const film = q('[data-key=news] video');
    await until(() => film.duration > 60 && film.videoWidth === 1920 && film.currentTime > 0, 'Film does not play');
    await until(() => music.players.every(p => p.media.paused), 'Soundtrack plays over the film');
    q('[data-key=news] [data-close]').click();
    await until(() => !music.current.media.paused && musicAudible(), 'Soundtrack did not return after the film');
    check(film.paused, 'Film kept playing after closing');
    a.setShore(1);
    await until(() => a.shore.currentTime > 0 && effectAudible(), 'Coastal ambience silent');
    a.set('sfxOn', false);
    await until(() => !effectAudible(), 'Effects mute failed');
    check(!music.current.media.paused, 'Effects mute interrupted music');
    a.setShore(0);
    return titles.size + ' streaming tracks, ' + carols.size + ' for Christmas, surf and ' + effects.length + ' stereo effects passed in Electron.';
  })()`);
  console.log(result);
  win.destroy();
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
