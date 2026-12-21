// Run after npm run build with electron tests/trading-ui.cjs.
// Exercise the real renderer and synchronous host. Switch the local view
// between seats so each player clicks the controls in their own redacted view.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const root = path.resolve(__dirname, '..');
const scratch = path.join(root, '.scratch');
app.setPath('userData', path.join(scratch, 'trading-ui-profile'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => app.exit(2), 60000);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1100, height: 680, useContentSize: true,
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  const web = win.webContents;
  web.setAudioMuted(true);
  web.setFrameRate(12);
  const errors = [];
  web.on('console-message', e => { if (e.level === 'error') errors.push(e.message); });
  await win.loadFile(path.join(root, 'dist/index.html'));
  const run = code => web.executeJavaScript(`(async () => {
    const a = window.__freehold, s = a.session, g = s?.state;
    const q = selector => document.querySelector(selector);
    const check = (ok, msg) => { if (!ok) throw new Error(msg); };
    const click = selector => {
      const button = q(selector);
      check(button && !button.disabled, 'Missing or disabled ' + selector);
      button.click();
    };
    ${code}
  })()`);
  const shot = async (name) => {
    if (!process.argv.includes('--shots')) return;
    await sleep(1050);
    fs.writeFileSync(path.join(scratch, 'trading-' + name + '.png'), (await web.capturePage()).toPNG());
  };

  await run(`
    click('[data-act=credits]');
    check(q('[data-key=credits]').textContent.includes('Scott Buckley'), 'credits page');
    check(document.querySelectorAll('.credits-columns li').length === 12, 'track list');
  `);
  await shot('credits');
  await run(`
    click('[data-close]');
    click('[data-act=settings]');
    check(!q('[name=traffic]'), 'no traffic preference');
    check(!a.chatDisabled, 'chat on initially');
    click('[data-disable-chat]');
    check(localStorage.getItem('freehold.chatDisabled') === 'true', 'disable chat saved');
    click('[data-disable-chat]');
    click('[data-close]');
    click('[data-act=profile]');
    const input = q('[data-name]');
    const name = input.value;
    input.value = 's.h.1.t';
    click('[data-save]');
    check(q('[data-name]') && a.profile.name === name, 'blocks offensive player name');
    check(q('.toast.err').innerText.includes('name'), 'name filter feedback');
    q('.toast.err').remove();
    input.value = name;
    check(q('[data-c=amber]').title === 'Orange', 'legacy amber profile uses orange');
    click('[data-c=black]');
    click('[data-save]');
    check(q('.profile-chip .av').dataset.team === 'black', 'black profile color');
    click('[data-act=profile]');
    click('[data-c=azure]');
    click('[data-save]');
    click('[data-act=rules]');
  `);
  await shot('help');
  await run("click('[data-topic=\"1\"]')");
  await shot('building');
  await run(`
    for (let i = 0; i < 5; i++) {
      click('[data-topic="' + i + '"]');
      check(document.querySelectorAll('.rules section:not([hidden])').length === 1, 'guide page');
      check(q('.rules').scrollWidth <= q('.rules').clientWidth, 'guide overflow');
    }
    click('[data-close]');
    click('[data-act=practice]');
    check(q('[name=difficulty]:checked').value === '3', 'default difficulty');
    check(document.querySelectorAll('[name=difficulty]').length === 5, 'five levels');
    click('[name=difficulty][value="5"]');
    check(q('[data-level-info]').textContent.includes('rivals'), 'difficulty description');
  `);
  await shot('practice');
  await run(`
    click('[data-go]');
  `);
  await sleep(350);
  await run(`
    clearTimeout(s.botTimer);
    s.scheduleBots = () => {};
    check(g.players.slice(1).every(p => p.difficulty === 5), 'shared practice difficulty');
    check(q('.pcard[data-seat="1"] small').title === 'Master', 'level in standings');
    // Reuse the local host to exercise the online rematch lobby without advertising it.
    s.online = true;
    s.lobby.started = false;
    s.state = s.view = null;
    s.broadcastLobby();
    click('[data-mute-chat]');
    check(s.chatMuted, 'lobby chat muted');
    click('[data-mute-chat]');
    check(!q('[data-difficulty="0"]'), 'no difficulty for humans');
    const first = q('[data-difficulty="1"]');
    check(getComputedStyle(first).appearance === 'base-select', 'themed difficulty picker');
    for (const control of [first, first.options[0]]) {
      check(getComputedStyle(control).cursor.includes('needle-lit.svg'), 'custom cursor on difficulty control');
    }
    first.value = '1';
    first.dispatchEvent(new Event('change'));
    click('[data-kick="3"]');
    click('[data-addbot]');
    check(Array.from(document.querySelectorAll('[data-difficulty]'), el => el.value).join() === '1,5,3', 'individual lobby choices');
    check(q('[data-seats]').scrollWidth <= q('[data-seats]').clientWidth, 'seats fit');
  `);
  await shot('bot-lobby');
  await web.executeJavaScript("document.querySelector('[data-difficulty]').showPicker()", true);
  await run("check(q('select:open'), 'open the themed difficulty menu')");
  await shot('difficulty');
  web.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  web.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await sleep(100);
  await run("check(!q('select:open') && a.screen === 'lobby', 'Escape only closes the picker')");
  await run(`
    s.online = false;
    click('[data-start]');
  `);
  await run(`
    check(g.players.slice(1).map(p => p.difficulty).join() === '1,5,3', 'individual levels in match');
    const teams = Array.from(document.querySelectorAll('.pcard'), p => p.dataset.team);
    check(teams.join() === 'azure,crimson,amber,black', 'distinct blue, red, orange and black seats');
    g.current = 0;
    g.phase = 'play';
    g.sub = 'main';
    g.turnNumber = 1;
    for (let i = 1; i < g.players.length; i++) {
      s.lobby.seats[i].kind = 'human';
      g.players[i].isBot = false;
    }
    g.players[0].hand.timber = 8;
    g.bank.timber = 11;
    s.broadcastState();
    check(q('[data-clock]').hidden, 'practice has no countdown');
    const board = a.board;
    const { winter, breathe } = board.robber.userData;
    const peaks = g.board.hexes.findIndex(h => h.terrain === 'mountains');
    check(!winter.visible, 'no scarf on dunes');
    board.moveRobber(peaks, false);
    breathe(0.6);
    check(winter.visible && winter.children.some(p => p.isSprite && p.visible && p.position.z > 0.13), 'scarf and breath on ore');
    breathe(1.6);
    check(winter.children.every(p => !p.isSprite || !p.visible), 'breath fades between puffs');
    board.moveRobber(g.raider, false);
    check(!winter.visible, 'winter gear removed');
    const stock = () => q('[data-a=dev] .stock').textContent;
    check(Number(stock()) === g.devDeck.length, 'development deck stock');
    const deck = g.devDeck;
    g.devDeck = [];
    s.broadcastState();
    check(stock() === '0' && q('[data-a=dev]:disabled .empty-stock'), 'empty development deck');
    g.devDeck = deck;
    s.broadcastState();
    a.audio.set('musicOn', false);
    click('[data-mute]');
    check(a.audio.settings.muted, 'master mute');
    click('[data-mute]');
    check(!a.audio.settings.muted && !a.audio.settings.musicOn, 'master mute preserves music setting');
    a.audio.set('musicOn', true);
    const input = q('[data-chat] input');
    const count = s.chat.length;
    input.value = 'f u c k';
    q('[data-chat]').requestSubmit();
    check(s.chat.length === count && input.value, 'rejected message kept for editing');
    check(q('.toast.err').innerText.includes('Message not sent'), 'chat filter feedback');
    q('.toast.err').remove();
    input.value = '';
    click('[data-mute-chat]');
    s.pushChat({ seat: 1, name: 'Guest', text: 'Quiet please' });
    check(!q('.dot') && !q('[data-msgs]').textContent.includes('Quiet please'), 'chat mute suppresses unread');
    click('[data-mute-chat]');
    click('[data-t=chat]');
    click('[data-settings]');
    click('[data-disable-chat]');
    click('[data-close]');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    check(!q('[data-t=chat]') && input.disabled && !q('[data-emotebtn]').offsetWidth && !q('[data-mute-player]'), 'disabled chat UI');
    check(a.sideTab === 'log' && q('[data-log]').offsetWidth, 'activity available');
    s.sendChat('blocked');
    s.relayEmote(1, 'GG');
    check(s.chat.at(-1).text !== 'blocked' && !q('.bubble'), 'disabled chat ignores emotes and cannot send');
    click('[data-settings]');
    click('[data-disable-chat]');
    click('[data-close]');
    check(q('[data-t=chat]') && !input.disabled, 'chat restored');
    // Replay timed host snapshots without joining a public lobby.
    const timer = { seats: [0], remaining: 45000, total: 90000 };
    s.emit('state', { ...s.view, timer });
    const clock = q('.banner [data-clock]');
    check(clock.classList.contains('mine') && clock.querySelector('b').textContent === '0:45', 'local countdown');
    check(Math.abs(Number(clock.style.getPropertyValue('--remaining')) - 0.5) < 0.01, 'half-full gauge');
    click('[data-a=trade]');
    s.emit('state', { ...s.view, timer: { ...timer, remaining: 10000 } });
    check(q('.modal [data-clock].urgent b').textContent === '0:10' && clock.classList.contains('urgent'), 'trade and banner warn together');
    click('[data-give=timber]');
    click('[data-get=grain]');
    click('button[data-bank]');
    check(s.state.players[0].hand.timber === 4, 'first bank trade');
    check(clock.hidden && q('.modal [data-clock]').hidden, 'untimed snapshot clears both clocks');
    check(q('[data-give=timber].sel') && q('[data-get=grain].sel'), 'repeat selection');
  `);
  await shot('repeat');
  await run(`
    click('button[data-bank]');
    check(s.state.players[0].hand.grain === 2 && s.state.players[0].hand.timber === 0, 'second bank trade');
    check(q('button[data-bank]').disabled && !q('.toast.err'), 'invalid repeat');
    click('[data-close]');
  `);
  await run(`
    g.players[0].hand.timber = 8;
    g.bank.timber = 11;
    g.players[2].hand.ore = 18;
    g.bank.ore = 1;
    s.broadcastState();
    click('[data-a=trade]');
    click('[data-give=timber]');
    click('[data-get=ore]');
    click('button[data-bank]');
    check(s.state.bank.ore === 0 && q('button[data-bank]').disabled && q('[data-get=ore].dis'), 'bank depleted');
    click('[data-close]');
  `);
  await run(`
    g.buildings[0] = { type: 'settlement', owner: 0 };
    g.players[0].hand.clay = 1;
    g.players[1].hand.wool = 1;
    g.players[3].hand.ore = 1;
    g.players[2].hand.ore = 1;
    g.bank.ore = 16;
    g.bank.clay = g.bank.wool = 18;
    s.broadcastState();
    check(!q('[data-a=road]').disabled && q('[data-a=settlement]').disabled, 'build affordability');
    check(getComputedStyle(q('[data-a=settlement] .emblem')).filter.includes('grayscale(1)'), 'gray icon');
    check(q('[data-a=settlement] .shortfall'), 'missing resource');
    click('[data-emotebtn]');
    check(document.querySelectorAll('[data-e]').length === 16, 'emote count');
    s.relayEmote(1, '😈');
    check(q('.bubble .emote-art'), 'emote art');
  `);
  await shot('emotes');
  await run(`
    click('[data-emotebtn]');
    const chat = () => s.pushChat({ seat: 1, name: 'Guest', text: 'Muted chat' });
    chat();
    check(q('.dot'), 'unread chat');
    click('[data-mute-player="1"]');
    check(!q('.bubble') && !q('.dot'), 'clear current emote and notification');
    s.relayEmote(1, '😈');
    chat();
    check(!q('.bubble') && !q('.dot') && !q('[data-msgs]').innerText.includes('Muted chat'), 'muted player');
    s.relayEmote(2, 'GG');
    check(q('.bubble[data-seat="2"]'), 'other player still visible');
    click('[data-mute-player="1"]');
    s.relayEmote(1, '😈');
    check(q('.bubble[data-seat="1"]'), 'unmute');
    click('[data-a=trade]');
    click('[data-tab=players]');
    click('[data-side=give][data-r=timber][data-d="1"]');
    click('[data-side=want][data-r=ore][data-d="1"]');
    click('button[data-offer]');
    s.mySeat = 1;
    s.broadcastState();
    check(q('[data-acc]').disabled, 'short on original terms');
    check(q('.offer-line .give').textContent.includes('Ore') && q('.offer-line .receive').textContent.includes('Timber'), 'recipient perspective');
    check(q('[data-trade-open]').ariaChecked === 'true', 'open by default');
    click('[data-trade-open]');
    check(!q('.offer-box') && s.state.trade.responses[1] === 'closed', 'withdraw from incoming trade');
    click('[data-hide]');
    s.apply(0, { type: 'offerTrade', give: { timber: 1 }, want: { ore: 1 } });
    check(!q('.offer-box') && q('.hud.scenic'), 'incoming offers stay quiet');
    click('[data-hide]');
    click('[data-trade-open]');
    check(q('.offer-box') && !s.state.trade.responses[1], 'can reply after reopening');
  `);
  await shot('incoming');
  await run(`
    click('[data-counter]');
    check(q('button[data-offer]').disabled, 'cannot counter with missing goods');
    click('[data-side=give][data-r=ore][data-d="-1"]');
    click('[data-side=give][data-r=wool][data-d="1"]');
    click('[data-side=want][data-r=timber][data-d="1"]');
  `);
  await shot('edit');
  await run(`
    click('button[data-offer]');
    check(s.state.trade.counters[1].give.wool === 1 && s.state.trade.counters[1].want.timber === 2, 'counter terms');
    s.mySeat = 0;
    s.apply(2, { type: 'respondTrade', id: g.trade.id, accept: true });
    s.apply(3, { type: 'respondTrade', id: g.trade.id, accept: false });
    click('[data-review="2"]');
    check(q('[data-with="2"]') && !q('[data-reject]'), 'review acceptance');
    click('[data-review="1"]');
    check(q('[data-with="1"]') && q('[data-reject]'), 'review counter');
    check(q('.offer-line .give').textContent.includes('Timber') && q('.offer-line .receive').textContent.includes('Wool'), 'proposer perspective');
  `);
  await shot('review');
  await run(`
    const cues = window.tradeCues = [];
    const play = a.audio.play.bind(a.audio);
    a.audio.play = (name, ...args) => {
      if (['offer', 'trade', 'reject'].includes(name)) cues.push(name);
      return play(name, ...args);
    };
    s.apply(1, { type: 'counterTrade', id: g.trade.id, give: { wool: 1 }, want: { timber: 3 } });
    check(!q('[data-with]'), 'changed terms need another review');
    click('[data-review="1"]');
    click('[data-with="1"]');
    check(cues.splice(0).join() === 'offer,trade', 'counter and confirmed trade have distinct cues');
    check(!s.state.trade && s.state.players[1].hand.timber === 3 && s.state.players[0].hand.wool === 1, 'confirm');
    s.act({ type: 'offerTrade', give: { timber: 1 }, want: { ore: 1 } });
    s.mySeat = 2;
    s.broadcastState();
    const id = s.state.trade.id;
    s.act({ type: 'counterTrade', id, give: { ore: 1 }, want: { clay: 1 } });
    s.apply(0, { type: 'rejectCounter', id, with: 2, counterId: s.state.trade.counters[2].id });
    s.emit('state', { ...s.view, timer: { seats: [0], remaining: 90000, total: 120000 } });
    check(cues.splice(0).join() === 'reject', 'the rejected player hears one refusal, including after a timer update');
    check(q('[data-clock]:not(.mine) b').textContent === '1:30', 'other player countdown');
    check(q('.counter-declined') && q('.counter-result').textContent.includes('declined'), 'explicit rejection');
    check(q('[data-status]').getBoundingClientRect().bottom < q('.counter-result').getBoundingClientRect().top, 'notice clears clock');
    check(q('.counter-result').getBoundingClientRect().bottom < q('.offer-box').getBoundingClientRect().top, 'notice clears original trade');
  `);
  await shot('rejected');
  await run(`
    click('.counter-result button');
    s.act({ type: 'counterTrade', id: g.trade.id, give: { ore: 1 }, want: { clay: 1 } });
    click('[data-counter]');
    s.apply(0, { type: 'cancelTrade' });
    check(window.tradeCues.splice(0).join() === 'reject', 'closing an outstanding counter sounds declined');
    check(!q('[data-key=trade]') && !q('.offer-box') && !q('.toast.err'), 'close stale editor');
    check(q('.counter-result').textContent.includes('declined'), 'rejection survives the offer closing');
    check(q('[data-log]').textContent.includes('counteroffer'), 'persistent activity history');
  `);
  await shot('closed');
  await run(`
    s.apply(0, { type: 'offerTrade', give: { timber: 1, grain: 1, clay: 1, wool: 1 }, want: { ore: 2 } });
    check(q('.receive .offer-goods').scrollWidth <= q('.receive .offer-goods').clientWidth, 'multiple goods fit');
    s.apply(0, { type: 'cancelTrade' });
    const cues = window.tradeCues;
    cues.length = 0;
    s.apply(0, { type: 'offerTrade', give: { timber: 1 }, want: { ore: 1 } });
    const id = s.state.trade.id;
    s.act({ type: 'counterTrade', id, give: { ore: 1 }, want: { clay: 1 } });
    s.apply(3, { type: 'respondTrade', id, accept: true });
    s.apply(0, { type: 'confirmTrade', id, with: 3 });
    check(cues.splice(0).join() === 'offer,reject', 'no success cue when a rival gets the deal');
    s.apply(0, { type: 'offerTrade', give: { grain: 1 }, want: { ore: 1 } });
    s.act({ type: 'counterTrade', id: s.state.trade.id, give: { ore: 1 }, want: { clay: 1 } });
    s.apply(0, { type: 'confirmTrade', id: s.state.trade.id, with: 2, counterId: s.state.trade.counters[2].id });
    check(cues.splice(0).join() === 'offer,trade', 'accepted counter plays success once for the countering player');
  `);
  await run(`
    s.mySeat = 0;
    g.devDeck = [];
    for (let i = 0; i < 15; i++) g.roads[i] = 0;
    s.broadcastState();
    check(q('[data-a=road]:disabled .empty-stock'), 'no pieces left');
    check(q('[data-a=dev]:disabled').ariaDescription.includes('empty'), 'empty development deck');
  `);
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('Bot difficulty, colors, trading, turn timer, guide, emotes, muting and affordability passed in Electron.');
  win.destroy();
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
