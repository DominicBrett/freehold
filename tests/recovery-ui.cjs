// Run with electron tests/recovery-ui.cjs after npm run build. Use separate
// profiles and real Trystero/WebRTC connections, with signalling kept local.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const scratch = path.resolve(__dirname, '../.scratch');
app.setPath('userData', path.join(scratch, 'recovery-ui-profile'));
const game = path.resolve(process.argv.find(arg => arg.endsWith('.asar')) || path.join(__dirname, '..'), 'dist/index.html');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const windows = new Set();
const errors = [];
setTimeout(() => app.exit(2), 120000);

function localRelay() {
  window.RTCPeerConnection = class extends RTCPeerConnection {
    constructor(config) { super({ ...config, iceServers: [] }); }
  };
  const sockets = new Set();
  window.WebSocket = class {
    constructor(url) {
      this.url = url;
      sockets.add(this);
      queueMicrotask(() => { this.readyState = 1; this.onopen?.(); });
    }
    close() { sockets.delete(this); }
    receive(message) { this.onmessage?.({ data: JSON.stringify(message) }); }
    send(json) {
      const [type, id, filter] = JSON.parse(json);
      if (type === 'REQ') {
        this.sub = id;
        this.topics = filter['#x'];
        queueMicrotask(() => this.receive(['EOSE', id]));
      } else if (type === 'EVENT' && this === sockets.values().next().value) {
        console.log('signal ' + JSON.stringify(id));
      }
    }
  };
  window.relay = event => {
    const topic = event.tags.find(t => t[0] === 'x')[1];
    for (const s of sockets) {
      if (s.topics?.includes(topic)) {
        s.receive(['EVENT', s.sub, event]);
        break;
      }
    }
  };
}

async function player(name) {
  const win = new BrowserWindow({ width: 1100, height: 680, show: false, useContentSize: true,
    webPreferences: { partition: name, offscreen: true, backgroundThrottling: false } });
  windows.add(win);
  const web = win.webContents;
  web.setAudioMuted(true);
  web.setFrameRate(10);
  web.on('console-message', e => {
    if (e.level === 'error') errors.push(name + ' ' + e.message);
    if (e.message.startsWith('signal ')) {
      const event = JSON.stringify(JSON.parse(e.message.slice(7)));
      for (const w of windows) if (w !== win && !w.isDestroyed()) {
        w.webContents.executeJavaScript(`window.relay?.(${event})`).catch(() => {});
      }
    }
  });
  const run = code => web.executeJavaScript(`(async () => {
    const a = window.__freehold, s = a.session, q = selector => document.querySelector(selector);
    const click = selector => {
      const el = q(selector);
      if (!el || el.disabled) throw new Error('Missing ' + selector + ' on ' + a.screen);
      el.click();
    };
    ${code}
  })()`);
  const check = async expression => {
    const until = Date.now() + 20000;
    while (Date.now() < until) {
      if (await run(`return !!(${expression})`)) return;
      await sleep(140);
    }
    throw new Error(name + ' timed out waiting for ' + expression + ' on ' +
      await run("return a.screen + ' ' + (q('.modal')?.innerText ?? '')") + ' ' + errors.join(', '));
  };
  const load = async () => {
    await win.loadFile(game);
    await run(`(${localRelay})(); a.profile.name = '${name}';`);
  };
  const shot = async title => {
    if (!process.argv.includes('--shots')) return;
    await sleep(650);
    fs.writeFileSync(path.join(scratch, `recovery-${title}.png`), (await web.capturePage()).toPNG());
  };
  await load();
  return { run, check, load, shot, win };
}

app.whenReady().then(async () => {
  const host = await player('Oak');
  assert.equal(await host.run("return q('[data-act=practice]').textContent.trim()"), 'Play vs bots');
  await host.run("click('[data-act=practice]'); click('[data-go]')");
  await host.check("s?.view");
  const match = await host.run("s.stopTimers(); return s.match.id");
  await host.run("click('[data-menu]'); click('[data-save-game]'); click('[data-yes]')");
  await host.check("a.screen === 'title'");
  await host.load();
  await host.shot('title');
  await host.run("click('[data-act=continue]')");
  assert.equal(await host.run("return q('.saved-game strong').textContent"), 'Vs Bots');
  await host.shot('saves');
  await host.run("click('[data-continue]')");
  await host.check('s?.view');
  assert.equal(await host.run('return s.match.id'), match);
  await host.run("click('[data-menu]'); click('[data-leave]'); click('[data-yes]')");
  await host.check("a.screen === 'title'");
  console.log('Practice save survived a renderer reload.');
  const guest = await player('Silver');
  const third = await player('Birch');
  await host.run("click('[data-act=online]')");
  await host.check("a.screen === 'online'");
  await host.run("click('[data-host]'); q('[data-pw]').value = 'lake'; click('[data-go]')");
  await host.check("a.screen === 'lobby'");
  const code = await host.run('return s.lobby.id');
  const join = async p => {
    await p.run("click('[data-act=online]')");
    await p.check("a.screen === 'online'");
    await p.run(`q('[data-code]').value = '${code}'; click('[data-join]');
      q('[data-pw]').value = 'lake'; click('[data-ok]')`);
    await p.check("a.screen === 'lobby'");
  };
  const rejoin = async p => {
    const button = `[data-rejoin-code="${code}"] [data-continue]`;
    await p.check(`q('${button}:enabled')`);
    await p.run(`click('${button}'); q('[data-pw]').value = 'lake'; click('[data-ok]')`);
  };
  await join(guest);
  await join(third);
  await guest.check("Object.keys(s.room.getPeers()).length === 2");
  await host.run("click('[data-start]')");
  await third.check("a.screen === 'game'");
  const id = await host.run("return s.match.id");
  console.log('Three players in a password-protected game.');
  await host.run(`
    Object.assign(s.state, { phase: 'play', sub: 'main', current: 1, turnNumber: 2 });
    s.state.players[1].hand.timber = 1;
    s.state.bank.timber--;
    s.broadcastState();
  `);
  await guest.check("s.view.sub === 'main'");
  await guest.run("s.act({ type: 'offerTrade', give: { timber: 1 }, want: { wool: 1 } })");
  await third.check("q('[data-counter]')");
  await third.run("click('[data-counter]')");
  await guest.check("q('.resp.drafting[data-review=\"2\"]')");
  await third.run("click('[data-key=trade] [data-close]')");
  await guest.check("!q('.resp.drafting')");
  await guest.run("click('[data-cancel]')");
  await third.check("!s.view.trade");
  console.log('Counteroffer status reached the proposer through the host.');
  await third.run("click('[data-menu]'); click('[data-leave]'); click('[data-yes]')");
  await guest.check("q('[data-rejoin]')?.textContent.startsWith('4:')");
  await third.run("click('[data-act=stats]')");
  assert.equal(await third.run("return q('[data-count]').textContent"), '0 completed games');
  await third.run("click('[data-back]')");
  await guest.shot('offline');
  await third.run("click('[data-act=continue]')");
  await rejoin(third);
  await third.check("a.screen === 'game' && s.mySeat === 2");
  await guest.check("!q('[data-rejoin]') && Object.keys(s.room.getPeers()).length === 2");
  console.log('Guest rejoined their original seat.');
  // Destroy the host without running the app's Leave handler.
  host.win.destroy();
  await guest.check("s?.isHost && q('[data-rejoin=\"0\"]')");
  await third.check("s?.lobby.seats[1].host && !s.retry && q('[data-rejoin=\"0\"]')");
  assert.equal(await guest.run('return s.match.id'), id);
  await third.run("click('[data-trade-open]')");
  await guest.check("s.state.players[2].openToTrades === false");
  await third.check("s.view.players[2].openToTrades === false && s.view.players[1].hand === null");
  await third.shot('migration');
  const returned = await player('Oak');
  await returned.run("click('[data-act=continue]')");
  await rejoin(returned);
  await returned.check("a.screen === 'game' && s.mySeat === 0 && !s.isHost");
  await guest.check("!q('[data-rejoin]')");
  // Finish establishing the returning player's connections before closing the table.
  await returned.check("Object.keys(s.room.getPeers()).length === 2 && a.directory.peerCount() === 2");
  console.log('Host migrated and returned as a guest.');
  await guest.run("click('[data-menu]'); click('[data-save-game]'); click('[data-yes]')");
  await third.check("a.screen === 'title' && q('.modal h2')?.textContent === 'Game saved'");
  await returned.check("a.screen === 'title' && q('.modal h2')?.textContent === 'Game saved'");
  await third.check(`!a.directory.lobbies.has('${code}')`);
  await third.run("click('[data-close]'); click('[data-act=continue]')");
  assert.equal(await third.run("return q('[data-continue]').disabled"), true, 'no host to rejoin');
  // Wait for both peers to observe the directory exit before reloading the host.
  await guest.run("await a.directory.room.leave()");
  await returned.check("a.directory.peerCount() === 1");
  await third.check("a.directory.peerCount() === 1");
  await guest.load();
  await guest.run("click('[data-act=continue]'); click('[data-continue]')");
  await guest.check("a.screen === 'lobby' && s.lobby.resuming");
  await guest.shot('paused');
  await rejoin(third);
  await third.check("a.screen === 'lobby' && s.mySeat === 2 && s.lobby.resuming");
  await guest.run("click('[data-start]')");
  await third.check("a.screen === 'game' && q('[data-rejoin=\"0\"]')");
  assert.equal(await guest.run('return s.match.id'), id);
  await guest.run("s.lobby.seats[0].rejoinUntil = s.now() + 100; s.scheduleRejoins()");
  await third.check("q('.pcard[data-seat=\"0\"] small')?.textContent === 'Bot 3' && !q('[data-rejoin]')");
  console.log('Reopened the same table, continued, and verified level 3 replacement.');
  await guest.run("click('[data-menu]'); click('[data-leave]'); click('[data-yes]')");
  await third.check("s?.isHost && s.mySeat === 2 && q('[data-rejoin=\"1\"]')");
  assert.equal(await third.run('return s.match.id'), id);
  assert.equal(await third.run('return s.state.players[2].openToTrades'), false);
  console.log('The host can also leave deliberately after a transfer.');
  // Hold up the new game connection but keep the existing directory link.
  await guest.run("window.relay = () => {}; click('[data-act=continue]')");
  await rejoin(guest);
  await guest.check("q('.modal h2')?.textContent === 'Joining…'");
  await third.run("click('[data-menu]'); click('[data-leave]'); click('[data-yes]')");
  await third.check("a.screen === 'title'");
  await guest.check("q('.modal p')?.textContent.includes('host is offline')");
  await guest.run("click('[data-close]'); click('[data-act=continue]')");
  await guest.check("q('[data-continue]:disabled')");
  await third.run("click('[data-act=continue]')");
  assert.equal(await third.run("return q('[data-continue]:enabled')?.textContent"), 'Reopen');
  console.log('After everyone leaves, only the last host can reopen the table.');
  assert.deepEqual(errors, []);
  app.exit(0);
}).catch(error => { console.error(error, errors); app.exit(1); });
