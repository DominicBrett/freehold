import test from 'node:test';
import assert from 'node:assert/strict';
import { HostSession, ClientSession, PROTOCOL } from '../src/net/session.js';
import { PLAYER_COLORS } from '../src/game/constants.js';
import { matchRecord, summarize } from '../src/game/matches.js';
import { saveResult, loadMatches } from '../src/renderer/history.js';
import { saveGame, savedGames, forgetGame, rememberTable } from '../src/renderer/saves.js';

// Keep both session implementations and replace only the network transport.
async function table(options = {}) {
  const host = new HostSession({ online: false, profile: { name: 'Host', color: 'azure', avatar: 0 }, ...options });
  const inboxes = new Map();
  host.net = {};
  for (const channel of ['welcome', 'chat', 'emote', 'lobby', 'state', 'err', 'kick', 'draft']) {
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
    client.net.draft[0] = d => host.editCounter(d.id, d.active, host.seatOfPeer(id));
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

test('live roll counts survive reconnects without sharing private match stats', async () => {
  const { host, join } = await table();
  const guest = await join('guest');
  host.start();
  playFrom(host, 0);
  assert.deepEqual(guest.view.rolls, Array(11).fill(0));
  host.act({ type: 'roll' });
  const [a, b] = host.view.dice;
  assert.equal(guest.view.rolls[a + b - 2], 1);
  assert.equal(guest.view.match, undefined);
  host.onPeerLeave('guest');
  const returned = await join('guest');
  assert.deepEqual(returned.view.rolls, host.match.rolls);
  assert.equal(returned.view.rolls.reduce((a, b) => a + b), 1);
  host.leave();
});

test('counter editor status is private to the proposer and expires with its offer or seat', async () => {
  const { host, join } = await table();
  const guest = await join('guest'), other = await join('other');
  host.start();
  playFrom(host, 1, 'main');
  host.state.players[1].hand.ore = 1;
  host.state.players[2].hand.wool = 1;
  const offer = { type: 'offerTrade', give: { ore: 1 }, want: { wool: 1 } };
  guest.act(offer);
  const { seq, trade: { id } } = host.state;
  const updates = [];
  guest.on('draft', (trade, seats) => updates.push([trade, seats]));
  other.on('draft', assert.fail);
  host.on('draft', assert.fail);
  host.editCounter(id, true);
  other.editCounter(id, true);
  host.editCounter(id, false);
  guest.editCounter(id, true);
  assert.deepEqual(updates, [[id, [0]], [id, [0, 2]], [id, [2]]]);
  assert.equal(host.state.seq, seq);
  host.broadcastState();
  assert.deepEqual(guest.view.drafting, [2]);
  assert.equal(other.view.drafting, undefined);
  other.act({ type: 'respondTrade', id, accept: true });
  assert.deepEqual(guest.view.drafting, []);
  other.editCounter(id, true);
  host.onPeerLeave('other');
  assert.deepEqual(guest.view.drafting, []);
  host.editCounter(id, true);
  guest.act(offer);
  host.editCounter(id, true);
  assert.deepEqual(guest.view.drafting, []);
  assert.equal(updates.length, 5);
  host.leave();
});

test('a bot that is going to counter shows as drafting until its reply arrives', () => {
  const host = new HostSession({ online: false, profile: { name: 'Host', color: 'azure', avatar: 0 } });
  host.addBot();
  host.addBot();
  host.scheduleBots = () => {};
  host.start();
  playFrom(host, 0, 'main');
  const { players, bank } = host.state;
  players[0].hand.timber = 1;
  players[2].hand.wool = 3;
  bank.timber -= 1;
  bank.wool -= 3;
  host.act({ type: 'offerTrade', give: { timber: 1 }, want: { ore: 1 } });
  // Seat 1 has nothing to offer and answers first. Seat 2 is still composing.
  assert.deepEqual(host.view.drafting, [2]);
  let move = host.findBotMove();
  assert.equal(move.seat, 1);
  assert.equal(move.action.type, 'respondTrade');
  host.apply(move.seat, move.action);
  assert.deepEqual(host.view.drafting, [2]);
  move = host.findBotMove();
  assert.equal(move.seat, 2);
  assert.equal(move.action.type, 'counterTrade');
  host.apply(move.seat, move.action);
  assert.deepEqual(host.view.drafting, []);
  host.leave();
});

test('host and rejoining guest save the same match once from their own seats, including bot games', async () => {
  const { host, join } = await table({ online: true, turnTimer: 0, winPoints: 5 });
  host.scheduleBots = () => {};
  let now = 1000;
  host.now = () => now;
  host.addBot(5);
  const guest = await join('guest');
  host.start();
  assert.equal(guest.mySeat, 2);
  assert.equal(matchRecord(host, host.view), null);
  assert.equal(guest.view.match, undefined, 'counters are only sent at game over');
  playFrom(host, 2, 'main');
  host.state.players[0].hand.wool = 1;
  host.state.players[2].hand.ore = 5;
  guest.act({ type: 'offerTrade', give: { ore: 1 }, want: { wool: 1 } });
  host.act({ type: 'respondTrade', id: 1, accept: true });
  guest.act({ type: 'confirmTrade', id: 1, with: 0 });
  host.onPeerLeave('guest');
  host.apply(2, { type: 'bankTrade', give: 'ore', get: 'grain' });
  const returned = await join('guest');
  assert.equal(returned.mySeat, 2);
  host.state.buildings = {
    30: { owner: 2, type: 'settlement' }, 19: { owner: 2, type: 'city' },
    20: { owner: 0, type: 'settlement' },
  };
  host.state.players[2].dev = [{ type: 'market', turn: 1 }];
  host.state.players[2].hand.ore = 3;
  host.state.players[2].hand.grain = 2;
  const storage = memoryStorage();
  returned.on('state', view => saveResult(returned, view, storage));
  now += 125000;
  returned.act({ type: 'placeCity', vertex: 30 });
  const hosted = matchRecord(host, host.view);
  assert.equal(hosted.mode, 'host');
  assert.equal(hosted.me, 0);
  assert.equal(hosted.winner, 2);
  assert.equal(hosted.details.playerTrades, 1);
  assert.equal(hosted.details.bankTrades, 0);
  assert.equal(summarize([hosted]).winRate, 0);
  now += 30000;
  host.broadcastState();
  host.onPeerLeave('guest');
  const late = await join('guest');
  assert.equal(matchRecord(late, late.view).winner, late.mySeat, 'disconnecting after the finish preserves a real win');
  saveResult(late, late.view, storage);
  const matches = loadMatches(storage);
  assert.equal(matches.length, 1);
  const [joined] = matches;
  assert.equal(joined.id, hosted.id);
  assert.equal(joined.mode, 'join');
  assert.equal(joined.details.duration, 125000);
  assert.equal(joined.details.bankTrades, 1);
  assert.equal(joined.details.playerTrades, 1);
  assert.equal(joined.players[1].difficulty, 5);
  assert.equal(joined.players[2].vp, 5);
  assert.equal(joined.players[2].hidden, 1);
  assert.deepEqual(joined.players, hosted.players);
  assert.equal(summarize(matches).winRate, 100);
  assert.doesNotMatch(JSON.stringify(joined), /"(token|peerId|dev|chat|hand|secret)":/);
  const legacy = matchRecord(late, { ...late.view, match: undefined });
  assert.equal(legacy.details, null);
  assert.equal(summarize([legacy]).wins, 1);

  // The same seats and map in a rematch must start a new record.
  host.lobby.started = false;
  host.start();
  assert.notEqual(host.match.id, hosted.id);
  assert.equal(host.match.players[2].bankTrades, 0);
  assert.equal(host.match.players[2].playerTrades, 0);
  assert.equal(loadMatches(storage).length, 1, 'unfinished rematch');
  host.leave();
});

test('an offline seat winning at the start of its turn does not earn a win on a late rejoin', async () => {
  const { host, join } = await table({ online: true, turnTimer: 0, winPoints: 5 });
  const guest = await join('guest');
  host.start();
  playFrom(host, 0, 'main');
  const storage = memoryStorage();
  host.onPeerLeave('guest');
  saveResult(guest, guest.view, storage);
  assert.equal(loadMatches(storage).length, 0);

  // A road cut can give another player Grand Road on someone else's turn.
  host.state.buildings = { 1: { owner: 1, type: 'city' }, 2: { owner: 1, type: 'settlement' } };
  host.state.longestRoad = 1;
  host.state.roadLengths[1] = 5;
  host.act({ type: 'endTurn' });
  assert.equal(host.view.winner, 1);
  const late = await join('guest');
  assert.equal(late.view.phase, 'ended');
  saveResult(late, late.view, storage);
  assert.equal(loadMatches(storage).length, 0, 'the game ended while this player was away');
  assert.equal(summarize([matchRecord(host, host.view)]).games, 1, 'connected players keep their result');
  host.leave();
});

test('host and guest both moderate incoming text, including old names on a saved table', async () => {
  const { host, join } = await table({ profile: { name: 'F.U.C.K', color: 'azure', avatar: 0 } });
  assert.equal(host.profile.name, 'Settler');
  const guest = await join('guest');
  host.onRemoteProfile({ name: 'b1tch' }, 'guest');
  assert.equal(guest.lobby.seats[1].profile.name, 'Settler 2');
  const n = guest.chat.length;
  host.sendChat('s h i t');
  guest.sendChat('f*u*c*k');
  host.onRemoteChat({ text: 'FUUUCK' }, 'guest');
  assert.equal(host.chat.length, n);
  host.net.chat[0]({ text: 'sh!t', seat: 0, name: 'Somebody' });
  assert.equal(guest.chat.length, n);
  host.net.chat[0]({ text: 'Hello', seat: 0, name: 'sh!t' });
  assert.equal(guest.chat.at(-1).name, 'Settler');
  host.start();
  const save = host.save();
  save.lobby.seats[0].profile.name = save.state.players[0].name = 'F.U.C.K';
  const resumed = HostSession.restore(save);
  assert.equal(resumed.state.players[0].name, 'Settler');
  assert.equal(resumed.profile.name, 'Settler');
  host.stopTimers();
  resumed.stopTimers();
});

test('disabling chat stays local and keeps system notices and relay for other players', async () => {
  const { host, join } = await table();
  const sender = await join('sender'), viewer = await join('viewer');
  host.chatDisabled = true;
  sender.sendChat('Hello');
  assert.ok(host.isMuted(host.chat.at(-1)));
  assert.equal(viewer.chat.at(-1).text, 'Hello');
  const n = host.chat.length;
  host.sendChat('Blocked');
  viewer.chatDisabled = true;
  viewer.sendChat('Blocked');
  assert.equal(host.chat.length, n);
  host.notice('Reconnected.', 'rejoin');
  assert.equal(viewer.isMuted(viewer.chat.at(-1)), false);
  assert.equal(host.isMuted(host.chat.at(-1)), false);
});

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
  assert.equal(host.state.sub, 'roll', 'reserved seats are not forced by the turn clock');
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
  assert.equal(host.checkTimer(), false, 'a reserved seat keeps its time');
  await host.onHello({ v: PROTOCOL, token: 'remote', profile: remote.profile }, 'remote');
  assert.equal(host.view.timer.remaining, 10000);
  assert.equal(host.checkTimer(), false);
  assert.equal(host.state.current, seat);
  assert.equal(host.chat.some((m) => m.text.endsWith('ran out of time.')), false);
  host.leave();
});

test('a dropped player keeps their seat for exactly five minutes, then a level 3 bot plays permanently', async () => {
  const { host, remote, advance } = await timedTable();
  host.start();
  playFrom(host, remote.mySeat, 'roll');
  host.onPeerLeave('remote');
  assert.equal(host.publicLobby().seats[1].rejoinMs, 300000);
  assert.equal(host.chat.at(-1).notice, 'disconnect');
  advance(299999);
  host.onPeerLeave('remote'); // duplicate drop cannot extend the reservation
  host.checkRejoins();
  assert.equal(host.publicLobby().seats[1].rejoinMs, 1);
  assert.equal(host.findBotMove(), null);
  remote.act({ type: 'roll' });
  assert.equal(host.state.sub, 'roll');
  advance(1);
  let reply;
  host.net.welcome[0] = d => { reply = d; };
  await host.onHello({ v: PROTOCOL, token: 'remote' }, 'new-peer');
  assert.equal(reply.ok, false, 'expiry wins even if the timer callback was delayed');
  const seat = host.publicLobby().seats[1];
  assert.equal(seat.kind, 'bot');
  assert.equal(seat.difficulty, 3);
  assert.equal(seat.rejoinMs, undefined);
  assert.equal(host.view.players[1].isBot, true);
  assert.equal(host.view.players[1].difficulty, 3);
  assert.equal(host.chat.at(-1).notice, 'takeover');
  assert.deepEqual(host.findBotMove(), { seat: 1, action: { type: 'roll' } });
  host.leave();
});

test('a new connection must own the seat and cannot evict another connected player', async () => {
  const { host, remote, advance } = await timedTable();
  host.start();
  playFrom(host, 1);
  let reply;
  host.net.welcome[0] = d => { reply = d; };
  const hello = { v: PROTOCOL, token: 'remote', profile: remote.profile };
  await host.onHello(hello, 'replacement');
  assert.equal(reply.ok, false);
  advance(15000);
  host.onPeerLeave('remote');
  advance(299999);
  await host.onHello({ ...hello, token: 'impostor' }, 'replacement');
  assert.equal(reply.ok, false);
  await host.onHello(hello, 'replacement');
  assert.equal(reply.seat, 1);
  assert.doesNotMatch(JSON.stringify(reply), /"token"|"claimHash"|"peerId"|"pwHash"|"rejoinMs"/);
  assert.equal(host.view.timer.remaining, 45000);
  advance(1000);
  host.checkRejoins();
  assert.equal(host.lobby.seats[1].kind, 'human');
  assert.equal(host.chat.at(-1).notice, 'rejoin');
  host.leave();
});

function memoryStorage() {
  const data = new Map();
  return {
    get length() { return data.size; }, key: i => Array.from(data.keys())[i],
    getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k),
  };
}

test('practice saves round-trip private state, trades, progress and match identity separately from history', async () => {
  const { host } = await table({ name: 'Practice' });
  host.scheduleBots = () => {};
  host.addBot(5);
  host.start();
  playFrom(host, 0, 'main');
  host.state.players[0].hand.wool = 1;
  host.state.bank.wool--;
  host.act({ type: 'offerTrade', give: { wool: 1 }, want: { grain: 1 } });
  const storage = memoryStorage();
  saveGame(host, storage);
  assert.equal(loadMatches(storage).length, 0);
  const original = structuredClone(host.state);
  host.act({ type: 'cancelTrade' });
  host.leave();
  storage.setItem('freehold.continue.v1.BROKEN', '{');
  const saves = savedGames(storage);
  assert.equal(saves.length, 1);
  assert.equal(saves[0].lobby.name, 'Vs Bots', 'old offline saves use the new label');
  const restored = HostSession.restore(saves[0].data);
  await restored.open();
  assert.deepEqual(restored.state, original);
  assert.deepEqual(restored.match, host.match);
  assert.equal(restored.view.players[1].hand, null);
  assert.equal(restored.view.players[1].difficulty, 5);
  assert.equal(restored.act({ type: 'cancelTrade' }), null);
  saveGame(restored, storage);
  assert.equal(savedGames(storage).length, 1);
  forgetGame(restored.lobby, storage);
  assert.deepEqual(savedGames(storage), []);
  restored.leave();
});

test('a paused online game reserves the same seats and freezes discards, turn clocks and elapsed time', async () => {
  const { host, advance } = await timedTable();
  host.pwHash = 'password verifier';
  host.lobby.locked = true;
  host.start();
  playFrom(host, 0);
  advance(20000);
  Object.assign(host.state, { sub: 'discard', discards: { 1: 4 }, dice: [3, 4] });
  host.state.players[1].hand.ore = 8;
  host.state.bank.ore -= 8;
  host.broadcastState();
  advance(10000);
  host.onPeerLeave('remote');
  advance(60000);
  const storage = memoryStorage();
  rememberTable(host.lobby, storage);
  assert.equal(savedGames(storage)[0].data, undefined);
  assert.doesNotMatch(storage.getItem(storage.key(0)), /token|password|hand|peerId|deck|seats/i);
  saveGame(host, storage);
  const data = savedGames(storage)[0].data;
  assert.doesNotMatch(JSON.stringify(data), /"peerId"|"chat"|"password"/);
  assert.equal(data.lobby.seats[1].grace, 240000);
  const net = host.net;
  host.leave({ saved: true });
  advance(3600000);
  const next = HostSession.restore(data, { now: host.now });
  next.net = net;
  assert.equal(next.lobby.resuming, true);
  assert.equal(next.lobby.id, host.lobby.id);
  advance(3600000);
  assert.equal(next.checkTimer(), false);
  assert.equal(next.lobby.seats[1].kind, 'human');
  next.resume();
  assert.equal(next.now() - next.startedAt, 90000);
  assert.equal(next.publicLobby().seats[1].rejoinMs, 240000);
  assert.equal(next.findBotMove(), null);
  let reply;
  next.net.welcome[0] = d => { reply = d; };
  const hello = { v: PROTOCOL, token: 'remote' };
  await next.onHello(hello, 'replacement');
  assert.equal(reply.ok, false);
  await next.onHello({ ...hello, pw: 'password verifier' }, 'replacement');
  assert.equal(reply.seat, 1);
  assert.equal(next.view.timer.remaining, 50000);
  next.onRemoteAction({ type: 'discard', resources: { ore: 4 } }, 'replacement');
  assert.equal(next.view.timer.remaining, 40000);
  assert.equal(next.state.sub, 'moveRaider');
  next.leave();
});

test('only the designated successor gets a private checkpoint and migration preserves an earlier disconnect', async () => {
  const { host, join } = await table({ online: true, turnTimer: 60 });
  host.scheduleBots = () => {};
  let now = 1000000;
  host.now = () => now;
  const first = await join('first');
  const second = await join('second');
  const third = await join('third');
  const backups = new Map();
  host.net.backup = [(message, peer) => backups.set(peer, structuredClone(message))];
  host.start();
  playFrom(host, third.mySeat, 'main');
  assert.ok(backups.get('first').snapshot);
  assert.deepEqual(backups.get('second'), { next: 'first' });
  assert.deepEqual(backups.get('third'), { next: 'first' });
  assert.equal(backups.size, 3);
  assert.equal(first.view.players[0].hand, null);
  host.onPeerLeave('first');
  now += 12000;
  third.act({ type: 'setTradeOpen', open: false });
  const { next, snapshot } = backups.get('second');
  assert.equal(next, 'second');
  assert.deepEqual(backups.get('third'), { next: 'second' });
  assert.equal(snapshot.state.players[3].openToTrades, false);
  assert.doesNotMatch(JSON.stringify(snapshot), /"token"|"password"|"chat"/);
  assert.deepEqual(second.view.devDeck, []);
  const game = structuredClone(host.state);
  host.leave();
  // Simulate loss of the host 3s after receipt, with a different wall clock.
  second.now = () => 9000000;
  second.next = next;
  second.hello = { token: 'second' };
  second.room = { getPeers: () => ({ third: {} }), onPeerJoin() {}, onPeerLeave() {}, leave() {} };
  const noop = () => {};
  second.net = Object.fromEntries(['seek', 'ready', 'hello', 'act', 'chat', 'emote', 'prof', 'lobby', 'state', 'backup']
    .map(key => [key, [noop, noop]]));
  const promoted = HostSession.takeOver(second, snapshot, 3000);
  assert.equal(second.room, null);
  assert.equal(promoted.mySeat, 2);
  assert.equal(promoted.lobby.seats[2].host, true);
  assert.equal(promoted.lobby.seats[0].host, false);
  assert.equal(promoted.publicLobby().seats[0].rejoinMs, 300000);
  assert.equal(promoted.publicLobby().seats[1].rejoinMs, 285000);
  assert.equal(promoted.view.timer.remaining, 45000);
  assert.equal(promoted.chat.at(-1).notice, 'host');
  assert.equal(promoted.match.id, host.match.id);
  assert.deepEqual(promoted.state, game);
  assert.equal(promoted.view.players[0].hand, null);
  promoted.leave();
});

test('the directory tells a live table from a paused one', async () => {
  let advert;
  const directory = { setAdvert: a => { advert = a; }, closeAdvert() {} };
  const { host } = await timedTable();
  host.start();
  const paused = HostSession.restore({ ...host.save(), online: true }, { directory });
  paused.advertise();
  assert.equal(advert.status, 'paused');
  paused.resume();
  assert.equal(advert.status, 'playing');
  paused.leave();
  host.leave();
});
