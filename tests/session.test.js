import test from 'node:test';
import assert from 'node:assert/strict';
import { HostSession, ClientSession, PROTOCOL } from '../src/net/session.js';
import { PLAYER_COLORS } from '../src/game/constants.js';

// Keep both session implementations and replace only the network transport.
async function table(options = {}) {
  const host = new HostSession({ online: false, profile: { name: 'Host', color: 'azure', avatar: 0 }, ...options });
  const inboxes = new Map();
  host.net = {};
  for (const channel of ['welcome', 'chat', 'emote', 'lobby', 'state', 'err', 'kick']) {
    host.net[channel] = [(message, target) => {
      for (const [id, inbox] of inboxes) {
        if (!target || target === id) inbox[channel]?.(structuredClone(message), { peerId: 'host' });
      }
    }];
  }
  async function join(id) {
    const client = new ClientSession({ profile: { name: id } });
    const inbox = {};
    inboxes.set(id, inbox);
    client.room = { onPeerLeave() {}, leave() {} };
    client.net = {};
    for (const channel of Object.keys(host.net)) {
      client.net[channel] = [null, (receive) => { inbox[channel] = receive; }];
    }
    client.net.act = [(action) => host.onRemoteAction(action, id)];
    client.net.chat[0] = (message) => host.onRemoteChat(message, id);
    client.net.emote[0] = (message) => host.onRemoteEmote(message, id);
    inbox.welcome = (message) => {
      client.lobby = message.lobby;
      client.mySeat = message.seat;
      client.chat = message.chat;
      client.hostPeer = 'host';
      client.wire();
    };
    await host.onHello({ v: PROTOCOL, token: id, profile: client.profile }, id);
    return client;
  }
  return { host, join };
}

test('mute follows the sender across lobby changes and stays local to the viewer', async () => {
  const { host, join } = await table();
  await join('leaver');
  const sender = await join('sender');
  const viewer = await join('viewer');
  const id = viewer.playerId(sender.mySeat);
  viewer.muted.add(id);
  sender.sendChat('hello');
  assert.equal(viewer.isMuted(viewer.chat.at(-1)), true);
  assert.equal(host.isMuted(host.chat.at(-1)), false);
  host.onPeerLeave('leaver');
  assert.equal(sender.mySeat, 1);
  assert.equal(viewer.mySeat, 2);
  assert.equal(viewer.isMuted(viewer.chat.at(-1)), false, 'system message');
  assert.equal(viewer.isMuted(viewer.chat.at(-2)), true, 'earlier message');
  let emote;
  viewer.on('emote', msg => { emote = msg; });
  sender.sendEmote('GG');
  assert.equal(viewer.isMuted(emote), true);
  host.onPeerLeave('sender');
  const newcomer = await join('newcomer');
  newcomer.sendChat('hello');
  assert.equal(viewer.isMuted(viewer.chat.at(-1)), false);
  assert.equal(viewer.lobby.seats.some(s => 'token' in s || 'peerId' in s), false);
});

test('the host routes private counteroffers and confirms the chosen exchange for remote players', async () => {
  const { host, join } = await table();
  const seller = await join('seller');
  const buyer = await join('buyer');
  host.start();
  Object.assign(host.state, { current: seller.mySeat, phase: 'play', sub: 'main', turnNumber: 2 });
  host.state.players[seller.mySeat].hand.grain = 2;
  host.state.players[buyer.mySeat].hand.wool = 1;
  host.state.bank.grain -= 2;
  host.state.bank.wool--;
  seller.act({ type: 'offerTrade', give: { grain: 1 }, want: { clay: 1 } });
  const id = buyer.view.trade.id;
  buyer.act({ type: 'setTradeOpen', open: false });
  assert.equal(buyer.view.trade, null);
  assert.equal(seller.view.trade.responses[buyer.mySeat], 'closed');
  buyer.act({ type: 'setTradeOpen', open: true });
  assert.equal(buyer.view.trade.id, id);
  assert.equal(seller.view.trade.responses[buyer.mySeat], undefined);
  buyer.act({ type: 'counterTrade', id, give: { wool: 1 }, want: { grain: 2 } });
  assert.deepEqual(host.view.trade.counters, {});
  const counter = seller.view.trade.counters[buyer.mySeat];
  assert.equal(counter.give.wool, 1);
  assert.equal(counter.want.grain, 2);
  seller.act({ type: 'confirmTrade', id, with: buyer.mySeat, counterId: counter.id });
  assert.equal(seller.view.trade, null);
  assert.equal(seller.view.players[seller.mySeat].hand.wool, 1);
  assert.equal(buyer.view.players[buyer.mySeat].hand.grain, 2);
  assert.equal(buyer.view.players[seller.mySeat].hand, null);
});

test('the host sets difficulty per bot and guests see the same levels after seat changes', async () => {
  const { host, join } = await table({ online: true });
  host.scheduleBots = () => {};
  host.addBot();
  const viewer = await join('viewer');
  host.addBot(5);
  assert.equal(viewer.lobby.seats[1].difficulty, 3);
  host.setBotDifficulty(1, 1);
  for (const invalid of [0, 2.5, 6, '3', null]) host.setBotDifficulty(1, invalid);
  host.setBotDifficulty(2, 4);
  assert.equal(viewer.lobby.seats[2].difficulty, undefined);
  assert.equal(viewer.lobby.seats[1].difficulty, 1);
  host.removeSeat(1);
  host.addBot(1);
  host.rerollMap();
  assert.deepEqual(viewer.lobby.seats.map(s => s.difficulty), [undefined, undefined, 5, 1]);
  host.start();
  host.setBotDifficulty(3, 4);
  assert.equal(host.lobby.seats[3].difficulty, 1);
  assert.deepEqual(viewer.view.players.map(p => p.difficulty), [undefined, undefined, 5, 1]);
  playFrom(host, 0, 'main');
  host.state.players[0].hand.wool = 1;
  host.state.bank.wool--;
  for (const p of [2, 3]) host.state.players[p].hand.ore = 4;
  host.state.bank.ore -= 8;
  host.act({ type: 'offerTrade', give: { wool: 1 }, want: { ore: 4 } });
  const master = host.findBotMove();
  assert.equal(master.seat, 2);
  assert.notEqual(master.action.accept, true);
  host.apply(master.seat, master.action);
  assert.deepEqual(host.findBotMove(), { seat: 3, action: { type: 'respondTrade', id: 1, accept: true } });
  host.leave();
});

test('previewing a scheduled bot move does not consume its offer', () => {
  const host = new HostSession({ online: false, profile: { name: 'Host', color: 'azure', avatar: 0 } });
  host.addBot();
  host.scheduleBots = () => {};
  host.start();
  Object.assign(host.state, { current: 1, phase: 'play', sub: 'main', turnNumber: 2 });
  host.state.players[1].hand.grain = 2;
  host.state.bank.grain -= 2;
  host.act({ type: 'setTradeOpen', open: false });
  assert.equal(host.findBotMove(true).action.type, 'endTurn');
  host.act({ type: 'setTradeOpen', open: true });
  const preview = host.findBotMove(true);
  assert.equal(preview.action.type, 'offerTrade');
  assert.deepEqual(host.findBotMove(), preview);
});

test('bots choose unused blue, red, orange and black pieces for every host color', () => {
  const palette = ['azure', 'crimson', 'amber', 'black'];
  for (const { id: color } of PLAYER_COLORS) {
    const host = new HostSession({ online: false, profile: { name: 'Host', color, avatar: 0 } });
    for (let i = 0; i < 3; i++) host.addBot();
    const colors = host.lobby.seats.map(seat => seat.profile.color);
    assert.equal(new Set(colors).size, 4);
    assert.equal(colors[0], color);
    assert.deepEqual(colors.slice(1), palette.filter(id => id !== color).slice(0, 3));
  }
});

// ---------------------------------------------------------------------------
// Turn timer
// ---------------------------------------------------------------------------
async function timedTable(turnTimer = 60) {
  const { host, join } = await table({ online: true, turnTimer });
  let now = 1_000_000;
  host.now = () => now;
  host.scheduleBots = () => {};
  const remote = await join('remote');
  return { host, remote, advance: (ms) => { now += ms; } };
}

function playFrom(host, seat, sub = 'roll') {
  Object.assign(host.state, { current: seat, phase: 'play', sub, turnNumber: 3, trade: null, discards: {} });
  host.broadcastState();
}

test('an online host can start a game with only bots', () => {
  const host = new HostSession({ online: true, profile: { name: 'Host', color: 'azure', avatar: 0 } });
  host.scheduleBots = () => {};
  host.addBot();
  host.start();
  assert.equal(host.state.players.length, 2);
  assert.equal(host.state.players[1].isBot, true);
  host.leave();
});

test('practice games never have a turn timer', () => {
  const host = new HostSession({ online: false, turnTimer: 90, profile: { name: 'Host', color: 'azure', avatar: 0 } });
  host.scheduleBots = () => {};
  host.addBot();
  assert.equal(host.lobby.turnTimer, 0);
  host.setSettings({ turnTimer: 60 });
  assert.equal(host.lobby.turnTimer, 0);
  host.start();
  assert.equal(host.view.timer, null);
});

test('lobby settings keep room for two players and ignore junk values', () => {
  const host = new HostSession({ online: false, profile: { name: 'Host', color: 'azure', avatar: 0 } });
  host.setSettings({ max: 1 });
  assert.equal(host.lobby.max, 2);
  host.setSettings({ max: 'abc', winPoints: 'x' });
  assert.equal(host.lobby.max, 2);
  assert.equal(host.lobby.winPoints, 10);
  host.setSettings({ max: 9, winPoints: 40 });
  assert.equal(host.lobby.max, 4);
  assert.equal(host.lobby.winPoints, 15);
  host.leave();
});

test('online lobbies default to 90 seconds and only accept the offered lengths', () => {
  const host = new HostSession({ online: true, profile: { name: 'Host', color: 'azure', avatar: 0 } });
  assert.equal(host.lobby.turnTimer, 90);
  host.setSettings({ turnTimer: 120 });
  assert.equal(host.lobby.turnTimer, 120);
  host.setSettings({ turnTimer: 0 });
  assert.equal(host.lobby.turnTimer, 0);
  host.setSettings({ turnTimer: 45 });
  assert.equal(host.lobby.turnTimer, 0);
});

test('a timed-out player rolls and then ends their turn, without building', async () => {
  const { host, remote, advance } = await timedTable(60);
  host.start();
  const seat = remote.mySeat;
  playFrom(host, seat, 'roll');
  assert.deepEqual(remote.view.timer.seats, [seat]);
  assert.equal(remote.view.timer.total, 60000);
  assert.equal(remote.view.timer.remaining, 60000);
  advance(30000);
  host.checkTimer();
  assert.equal(host.state.sub, 'roll', 'not expired yet');
  advance(31000);
  host.checkTimer();
  assert.notEqual(host.state.sub, 'roll');
  const buildings = Object.keys(host.state.buildings).length;
  for (let i = 0; i < 10 && host.state.current === seat; i++) host.checkTimer();
  assert.notEqual(host.state.current, seat);
  assert.equal(Object.keys(host.state.buildings).length, buildings);
  assert.equal(host.chat.filter((m) => m.text === 'remote ran out of time.').length, 1);
  host.leave();
});

test('a timed-out player cancels their own open offer before ending the turn', async () => {
  const { host, remote, advance } = await timedTable(60);
  host.start();
  const seat = remote.mySeat;
  playFrom(host, seat, 'main');
  host.state.players[seat].hand.grain = 1;
  host.state.bank.grain--;
  remote.act({ type: 'offerTrade', give: { grain: 1 }, want: { clay: 1 } });
  assert.ok(host.state.trade);
  advance(61000);
  host.checkTimer();
  assert.equal(host.state.trade, null, 'the offer is withdrawn first');
  assert.equal(host.state.current, seat, 'before the turn ends');
  assert.equal(host.state.sub, 'main');
  host.checkTimer();
  assert.notEqual(host.state.current, seat);
  assert.equal(host.state.players[seat].hand.grain, 1);
  host.leave();
});

test('the turn clock pauses while players discard and then resumes', async () => {
  const { host, remote, advance } = await timedTable(60);
  host.start();
  const seat = remote.mySeat;
  playFrom(host, host.mySeat, 'roll');
  advance(30000);
  host.state.players[seat].hand.grain = 8;
  host.state.bank.grain -= 8;
  Object.assign(host.state, { sub: 'discard', discards: { [seat]: 4 }, dice: [3, 4] });
  host.broadcastState();
  assert.deepEqual(host.view.timer.seats, [seat]);
  assert.equal(host.view.timer.remaining, 60000);
  advance(61000);
  host.checkTimer();
  assert.equal(host.state.sub, 'moveRaider');
  assert.equal(host.state.players[seat].hand.grain, 4);
  assert.deepEqual(host.view.timer.seats, [host.mySeat]);
  assert.equal(host.view.timer.remaining, 30000);
  host.leave();
});

test('bots and disconnected players have no timer', async () => {
  const { host, remote, advance } = await timedTable(60);
  host.addBot();
  host.start();
  playFrom(host, 2, 'roll');
  assert.equal(remote.view.timer, null);
  playFrom(host, remote.mySeat, 'roll');
  assert.ok(host.view.timer);
  host.onPeerLeave('remote');
  host.broadcastState();
  assert.equal(host.view.timer, null);
  advance(61000);
  host.checkTimer();
  assert.equal(host.state.sub, 'roll', 'the bot that took over is not forced by the clock');
  host.leave();
});

test('turning the timer off removes the countdown', async () => {
  const { host, remote } = await timedTable(0);
  host.start();
  playFrom(host, remote.mySeat, 'roll');
  assert.equal(remote.view.timer, null);
  assert.equal(host.view.timer, null);
});

test('a player who reconnects mid-turn gets back the time they had left', async () => {
  const { host, remote, advance } = await timedTable(60);
  host.start();
  const seat = remote.mySeat;
  playFrom(host, seat, 'main');
  advance(50000);
  host.onPeerLeave('remote');
  advance(20000);
  assert.equal(host.checkTimer(), false, 'the bot standing in is never forced');
  await host.onHello({ v: PROTOCOL, token: 'remote', profile: remote.profile }, 'remote');
  assert.equal(host.view.timer.remaining, 10000);
  assert.equal(host.checkTimer(), false);
  assert.equal(host.state.current, seat);
  assert.equal(host.chat.some((m) => m.text.endsWith('ran out of time.')), false);
  host.leave();
});
