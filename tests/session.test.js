import test from 'node:test';
import assert from 'node:assert/strict';
import { HostSession, ClientSession, PROTOCOL } from '../src/net/session.js';
import { PLAYER_COLORS } from '../src/game/constants.js';

// Keep both session implementations and replace only the network transport.
async function table() {
  const host = new HostSession({ online: false, profile: { name: 'Host', color: 'azure', avatar: 0 } });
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
    client.room = { onPeerLeave() {} };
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
