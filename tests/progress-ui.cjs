// Run after npm run build with electron tests/progress-ui.cjs [--shots].
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const game = path.resolve(process.argv.find(arg => arg.endsWith('.asar')) || root, 'dist/index.html');
const scratch = path.join(root, '.scratch');
app.setPath('userData', path.join(scratch, 'progress-ui-profile'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => app.exit(2), 90000);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1100, height: 680, useContentSize: true,
    webPreferences: { offscreen: true, backgroundThrottling: false, partition: 'progress-ui' },
  });
  const web = win.webContents;
  web.setAudioMuted(true);
  web.setFrameRate(12);
  const errors = [];
  web.on('console-message', e => {
    if (e.level === 'error') errors.push(e.message);
  });
  const run = code => web.executeJavaScript(`(async () => {
    const a = window.__freehold, s = a.session, g = s?.state;
    const q = sel => document.querySelector(sel);
    const check = (ok, msg) => { if (!ok) throw new Error(msg); };
    const click = sel => {
      const b = q(sel);
      check(b && !b.disabled && b.offsetWidth, 'Missing or disabled ' + sel + ' on ' + s?.lesson?.title);
      b.click();
    };
    const results = () => Object.keys(localStorage).filter(k => k.startsWith('freehold.match.'));
    const fit = sel => {
      const el = q(sel);
      check(el && el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1, 'Overflow ' + sel + ' ' + s?.lesson?.title + ' ' + el?.scrollHeight + '/' + el?.clientHeight);
    };
    const place = () => {
      const target = q('[data-target]');
      const rect = target.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2);
      check(hit === target, 'Covered tutorial target ' + s.lesson.title + ' by ' + hit?.outerHTML.slice(0, 120));
      click('[data-target]');
    };
    ${code}
  })()`);
  const shot = async name => {
    if (!process.argv.includes('--shots')) return;
    await sleep(name === 'tutorial' ? 3200 : 950);
    fs.writeFileSync(path.join(scratch, 'progress-' + name + '.png'), (await web.capturePage()).toPNG());
  };
  await win.loadFile(game);
  await shot('menu');
  await run(`
    click('[data-act=stats]');
    check(q('.records-empty'), 'fresh profile');
    click('[data-page=history]');
    click('[data-back]');
    click('[data-act=tutorial]');
  `);
  await sleep(650);
  await shot('tutorial');
  await run(`
    place();
    click('[data-prev]');
    check(s.past.length === 0 && !Object.keys(s.state.buildings).length, 'undo');
    place(); place(); place(); place();
    check(s.view.phase === 'play', 'setup complete');
    check(q('[data-a=end]') === null && q('[data-a=trade]').disabled, 'actions guided');
    click('[data-a=roll]');
    click('[data-a=road]'); place();
    click('[data-a=end]'); click('[data-a=roll]');
  `);
  await shot('robber');
  await run(`
    place(); click('[data-a=settlement]'); place();
    click('[data-a=end]'); click('[data-a=roll]'); click('[data-a=trade]');
    click('[data-give=timber]'); click('[data-get=ore]');
    check(q('button[data-bank]').disabled, 'wrong deal cannot advance');
    click('[data-give=wool]'); click('button[data-bank]');
    await Promise.resolve();
    click('[data-a=city]'); place();
    click('[data-a=end]'); click('[data-a=roll]'); click('[data-a=trade]');
    click('[data-tab=players]');
    fit('[data-key=trade] .modal');
  `);
  await shot('trade');
  await run(`
    click('[data-side=give][data-r=ore][data-d="1"]');
    click('[data-side=want][data-r=wool][data-d="1"]');
    click('button[data-offer]');
    await Promise.resolve();
    click('[data-review="1"]'); click('[data-with="1"]');
    click('[data-a=dev]'); click('[data-a=end]');
    click('[data-dev=roadBuilding]'); place(); place();
    check(s.state.winner === 0 && results().length === 0, 'tutorial does not count');
  `);
  await sleep(900);
  await shot('complete');
  await run(`
    click('[data-key=tutorial-win] [data-practice]');
    click('[data-go]');
  `);
  await run(`
    clearTimeout(s.botTimer);
    s.scheduleBots = () => {};
    // Create a winning upgrade through the normal host and renderer.
    Object.assign(g, {current: 0, turnNumber: 42, phase: 'play', sub: 'main'});
    g.buildings = { 1: { owner: 0, type: 'settlement' }, 30: {owner: 0, type: 'city'},
      20: {owner: 0, type: 'city'}, 34: {owner: 0, type: 'city'}, 19: {owner: 0, type: 'settlement'} };
    g.players[0].dev = [{type:'market', turn: 10}];
    g.players[0].hand.grain = 2;
    g.players[0].hand.ore = 3;
    s.broadcastState();
    s.act({type:'placeCity', vertex:1});
    s.broadcastState();
    check(results().length === 1, 'practice win saved once');
  `);
  await sleep(1700);
  await run(`
    check(a.board.fireworks.launches.length === 5, 'one launcher per winning building');
    check(!q('[data-key=winner]'), 'first volley visible before scores');
  `);
  await shot('fireworks');
  await sleep(2650);
  await run(`
    click('[data-key=winner] [data-menu]');
    click('[data-act=stats]');
    check(q('.win-ring strong').textContent === '100%', 'win rate');
    click('[data-mode=join]');
    check(q('.records-empty'), 'filtered empty');
    click('[data-back]');
    // Fill out a longer local history for layout and filter checks.
    const example = JSON.parse(localStorage.getItem(results()[0]));
    for (let i = 1; i < 36; i++) {
      const match = structuredClone(example);
      Object.assign(match, { id: String(i), mode: i%2 ? 'host' : 'join', winner: i%3 === 0 ? 0 : 1,
        endedAt: Date.now() - i*86400000, turns: 57 + i });
      match.players[1].difficulty = null;
      match.players[1].name = 'Alex & <b>Jo</b>';
      Object.assign(match.players[1], { vp: match.winner ? 10 : 7, grandRoad: true, road: 9, length: 7 });
      Object.assign(match.players[0], { vp: match.winner ? 8 : 10, road: 7, knights: 2 });
      Object.assign(match.details, {duration: 1486000, playerTrades: 3, bankTrades: 4, bestRoad: 6, bought: 4,
        production: { timber: 12, clay: 7, wool: 10, grain: 17, ore: 9 },
        rolls: [1,3,6,7,9,13,10,7,4,3,1] });
      localStorage.setItem('freehold.match.v1.' + i, JSON.stringify(match));
    }
  `);
  await win.loadFile(game);
  await run(`
    click('[data-act=stats]');
    check(q('.win-ring strong').textContent === '33.3%', 'persistent rate');
  `);
  await shot('stats');
  await run("fit('.record-body')");
  await run(`
    click('[data-page=history]');
    click('.more-matches');
    check(document.querySelectorAll('details').length === 36, 'pagination');
    click('[data-mode=online]');
    check(q('[data-count]').textContent === '35 completed games', 'both online roles');
    click('[data-mode=join]');
    click('summary');
    check(q('.match-details table').textContent.includes('<b>Jo</b>'), 'escaped name');
    check(q('.record-body').scrollWidth <= q('.record-body').clientWidth, 'history width');
  `);
  await shot('history');
  await run(`
    click('[data-mode=practice]');
    check(document.querySelectorAll('details').length === 1, 'practice filter');
    click('[data-page=stats]');
    check(q('.win-ring strong').textContent === '100%', 'filter carried over');
    q('[data-level]').value = '1';
    q('[data-level]').dispatchEvent(new Event('change'));
    check(q('.records-empty'), 'difficulty filtered out');
    q('[data-level]').value = '3';
    q('[data-level]').dispatchEvent(new Event('change'));
    check(q('.win-ring strong').textContent === '100%', 'practice difficulty');
  `);
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('Tutorial, local results and match history UI passed');
  app.exit(0);
}).catch(e => { console.error(e); app.exit(1); });
