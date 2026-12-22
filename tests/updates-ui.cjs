// Run after npm run build with electron tests/updates-ui.cjs [--shots].
// Uses the real updater and preload script. Only GitHub's replies, the browser
// and the installer are replaced.
const { app, BrowserWindow, protocol, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const scratch = path.join(root, '.scratch');
app.setPath('userData', path.join(scratch, 'updates-ui-profile'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => app.exit(2), 90000);

const installed = require('../package.json').version;
const github = { latest: installed, down: false, checks: 0, calls: [] };
shell.openExternal = async url => { github.calls.push(url); };
autoUpdater.checkForUpdates = async () => ({ isUpdateAvailable: true });
autoUpdater.downloadUpdate = () => new Promise((resolve, reject) => Object.assign(github, { resolve, reject }));
autoUpdater.quitAndInstall = (silent, reopen) => { github.calls.push({ silent, reopen }); };
require('../src/main/updates.cjs');
const releases = 'https://github.com/DominicBrett/freehold/releases';

app.whenReady().then(async () => {
  protocol.handle('https', ({ url }) => {
    assert.equal(url, releases + '/latest');
    github.checks++;
    return github.down ? new Response('', { status: 503 }) : Response.json({ tag_name: 'v' + github.latest });
  });
  const win = new BrowserWindow({
    show: false, width: 1100, height: 680, useContentSize: true,
    webPreferences: {
      preload: path.join(root, 'src/main/preload.cjs'), offscreen: true, backgroundThrottling: false,
      partition: 'updates-ui', // in memory, so every run starts fresh
    },
  });
  const web = win.webContents;
  web.setAudioMuted(true);
  web.setFrameRate(12);
  const errors = [];
  web.on('console-message', e => { if (e.level === 'error') errors.push(e.message); });
  const run = code => web.executeJavaScript(`(async () => {
    const a = window.__freehold, s = a.session, q = sel => document.querySelector(sel);
    const click = sel => {
      const el = q(sel);
      if (!el || el.disabled || !el.offsetWidth) throw new Error('Missing ' + sel + ' on ' + a.screen);
      const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      if (!el.contains(hit)) throw new Error('Covered ' + sel + ' by ' + hit?.outerHTML.slice(0, 120));
      el.click();
    };
    ${code}
  })()`);
  const check = async expression => {
    const until = Date.now() + 8000;
    while (Date.now() < until) {
      if (await run(`return !!(${expression})`)) return;
      await sleep(60);
    }
    throw new Error('Timed out waiting for ' + expression + ' on ' +
      await run("return a.screen + ' ' + (q('.modal')?.innerText ?? 'no dialog')") + ' ' + errors.join(', '));
  };
  const never = async (expression, why) => {
    await sleep(700);
    assert.equal(await run(`return !!(${expression})`), false, why);
  };
  const shot = async name => {
    if (!process.argv.includes('--shots')) return;
    await sleep(700);
    fs.writeFileSync(path.join(scratch, `updates-${name}.png`), (await web.capturePage()).toPNG());
  };
  const load = async () => {
    await win.loadFile(path.join(root, 'dist/index.html'));
    // Host and browse without reaching any relay.
    await run('window.WebSocket = class { close() {} send() {} }');
  };
  const stale = () => run('a.updates.checkedAt = null');
  const popup = "q('[data-key=update]')";
  const notice = "q('[data-act=update]')?.offsetWidth";

  await load();
  assert.equal(await run("return q('.version').textContent.includes('v" + installed + "')"), true);
  await check('a.updates.checkedAt != null');
  await never(`${popup} || ${notice}`, 'nothing to say on the latest version');
  await run("click('[data-act=online]')");
  await check("a.screen === 'online'");
  console.log('The latest version goes straight to the lobbies.');

  github.latest = '99.0.0';
  await load();
  await check(popup);
  assert.match(await run("return q('.modal').innerText"), /99\.0\.0[^]*online/);
  await shot('popup');
  await run("click('[data-later]')");
  await check(`!${popup} && ${notice}`);
  const box = await run("const r = q('[data-act=update]').getBoundingClientRect(); return [r.left / innerWidth, r.bottom / innerHeight]");
  assert.ok(box[0] < .2 && box[1] > .85 && box[1] <= 1, 'the notice sits in the bottom left');
  await shot('notice');
  const clear = `const r = q('[data-act=quit]').getBoundingClientRect(), n = q('[data-act=update]').getBoundingClientRect();
    return r.bottom <= n.top && r.right > 0`;
  assert.equal(await run(clear), true, 'the notice leaves the menu clear');
  await run("click('[data-act=online]')");
  await check(popup);
  assert.equal(await run('return a.screen'), 'title');
  await run("click('[data-later]')");
  await load();
  await check(`${notice} && a.updates.checkedAt != null`);
  await never(popup, 'a declined version does not ask again');
  console.log('Declining leaves a notice, survives a restart and keeps online play locked.');

  await run("click('[data-act=practice]')");
  github.latest = '99.1.0';
  await stale();
  await run('await a.updates.check()');
  await never(popup, 'the popup waits for the open dialog');
  await run("click('[data-close]')");
  await check(popup);
  console.log('A newer version asks again, but not over another dialog.');

  await run("click('[data-update]')");
  await check("q('[data-key=update] progress')");
  autoUpdater.emit('download-progress', { percent: 42.6 });
  await check("q('[data-key=update]').innerText.includes('42%')");
  await shot('downloading');
  await run("click('[data-later]')");
  await check("q('[data-act=update]').innerText.includes('42%')");
  await never(popup, 'hiding the download keeps it hidden');
  github.resolve();
  await check("q('[data-act=update]').innerText.includes('Restart')");
  await never(popup, 'a finished download does not interrupt');
  await run("click('[data-act=update]')");
  await shot('ready');
  assert.deepEqual(github.calls, []);
  await run("click('[data-install]')");
  await sleep(100);
  assert.deepEqual(github.calls, [{ silent: true, reopen: true }]);
  console.log('The download runs in the background and installs only when asked.');

  await load();
  await check(notice);
  await run("click('[data-act=update]'); click('[data-update]')");
  await sleep(100);
  github.reject(new Error('404'));
  await check("q('[data-open]')");
  await shot('failed');
  await run("click('[data-open]')");
  await sleep(100);
  assert.equal(github.calls.pop(), releases + '/latest');
  console.log('A failed download offers GitHub instead.');

  process.env.PORTABLE_EXECUTABLE_FILE = 'FREEHOLD.exe';
  await load();
  await check('a.updates.portable');
  await run("click('[data-act=update]')");
  await shot('portable');
  await run("click('[data-open]')");
  await check(`!${popup} && ${notice}`);
  assert.equal(github.calls.pop(), releases + '/download/v99.1.0/FREEHOLD-Portable-99.1.0.exe');
  delete process.env.PORTABLE_EXECUTABLE_FILE;
  console.log('The portable edition opens its download.');

  github.down = true;
  await load();
  await run("click('[data-act=online]')");
  await check("q('.modal h2')?.textContent.includes('check for updates')");
  assert.equal(await run('return a.screen'), 'title');
  await shot('offline');
  await run("click('[data-close]')");
  await check(notice);
  console.log('Online play stays locked while GitHub is unreachable.');

  // A dropped player can return to a live table, but not start a session on a paused one.
  await run(`localStorage.setItem('freehold.continue.v1.ABCDEF',
    JSON.stringify({ savedAt: Date.now(), table: { id: 'ABCDEF', name: 'Lake', locked: false } }))`);
  await load();
  await check(notice);
  await shot('continue');
  for (const size of [[1100, 680], [1366, 768], [1600, 900], [1920, 1080], [2560, 1440]]) {
    win.setContentSize(...size);
    await check(`innerWidth === ${size[0]}`);
    assert.equal(await run(clear), true, `the notice leaves the longer menu clear at ${size.join('x')}`);
    if (size[0] === 1920) await shot('large');
  }
  win.setContentSize(1100, 680);
  const table = status => `a.directory.lobbies.set('ABCDEF', { id: 'ABCDEF', host: 'Oak', status: '${status}', seen: Infinity });
    a.directory.emit('change'); click('[data-continue]')`;
  await run(`click('[data-act=continue]'); ${table('paused')}`);
  await check("q('.modal h2')?.textContent.includes('check for updates')");
  await run("click('[data-close]')");
  await run(`click('[data-act=continue]'); ${table('playing')}`);
  await check("[...document.querySelectorAll('.modal h2')].some(h => h.textContent === 'Joining…')");
  await run("[...document.querySelectorAll('.modal [data-close]')].at(-1).click(); localStorage.clear()");
  console.log('Rejoining a live game skips the lock.');

  github.down = false;
  github.latest = installed;
  await load();
  await run("click('[data-act=online]')");
  await check("a.screen === 'online'");
  await run("click('[data-host]'); click('[data-go]')");
  await check("a.screen === 'lobby'");
  await run("s.addBot(1); click('[data-start]')");
  await check("a.screen === 'game' && a.view");
  const checks = github.checks;
  github.latest = '99.2.0';
  await stale();
  await never(popup, 'no popup during a game');
  assert.equal(github.checks, checks, 'no check during a game');
  await run(`s.stopTimers(); s.state.buildings[0] = { type: 'settlement', owner: 0 };
    Object.assign(s.state, { phase: 'ended', winner: 0 }); s.broadcastState()`);
  await check("q('[data-again]')");
  await never(popup, 'no popup on the results');
  await run("click('[data-again]')");
  await check(popup);
  assert.equal(await run("return a.screen + s.state.phase"), 'gameended');
  await shot('rematch');
  await run("click('[data-later]')");
  await check(`!${popup} && q('[data-again]')`);
  github.latest = installed;
  await stale();
  await run("click('[data-again]')");
  await check("a.screen === 'lobby'");
  console.log('A game is never interrupted. Play again checks first.');

  github.latest = '99.3.0';
  await stale();
  await run("click('[data-leave]')");
  await check(`a.screen === 'title' && ${popup}`);
  console.log('Leaving the lobby checks again.');
  assert.deepEqual(errors, []);
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
