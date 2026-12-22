// Sessions: host-authoritative game over WebRTC (Trystero/Nostr signalling, no server needed).
import { joinRoom } from 'trystero';
import { createGame, applyAction, redactFor, RuleError } from '../game/rules.js';
import { botAction } from '../game/bot.js';
import { chatText, safeName } from '../game/moderation.js';
import { banterFor } from '../game/banter.js';
import { generateMap } from '../game/board.js';
import { startMatch, countEvents } from '../game/matches.js';
import { DEFAULT_COLORS, PLAYER_COLORS, botLevel } from '../game/constants.js';
import { AVATAR_COUNT } from '../ui/avatars.js';
import { checkpoint, playableSave, restoreClocks, REJOIN_MS } from './checkpoint.js';

export const APP_ID = 'freehold-hex-island-p2p-v1';
export const PROTOCOL = 5;
const BOT_NAMES = ['Bramble', 'Odessa', 'Fenwick', 'Marigold', 'Thatcher', 'Wren'];
// Turn timer lengths in seconds; 0 means off.
export const TURN_TIMERS = [0, 60, 90, 120];
export const DEFAULT_TURN_TIMER = 90;
const FORCED_STEP_DELAY = 600;
const timerLength = (v) => (TURN_TIMERS.includes(Number(v)) ? Number(v) : 0);

class Emitter {
  constructor() { this.handlers = {}; }
  on(ev, fn) { (this.handlers[ev] ||= new Set()).add(fn); return () => this.handlers[ev].delete(fn); }
  emit(ev, ...args) { for (const fn of this.handlers[ev] || []) { try { fn(...args); } catch (e) { console.error(e); } } }
}

export function randomId(n = 6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  const buf = new Uint32Array(n);
  crypto.getRandomValues(buf);
  for (let i = 0; i < n; i++) s += chars[buf[i] % chars.length];
  return s;
}

async function hashSecret(scope, value) {
  if (!value) return '';
  const data = new TextEncoder().encode(`freehold:${scope}:${value}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function playerClaim(id) {
  let token;
  try {
    token = localStorage.getItem('freehold.token');
    if (!token) { token = randomId(16); localStorage.setItem('freehold.token', token); }
  } catch { token = randomId(16); }
  return hashSecret(`player:${id}`, token);
}

function rngSecure() {
  const b = new Uint32Array(1);
  crypto.getRandomValues(b);
  return b[0] / 4294967296;
}

// ---------------------------------------------------------------------------
// Lobby directory: a shared room where hosts advertise open lobbies.
// ---------------------------------------------------------------------------
export class Directory extends Emitter {
  constructor() {
    super();
    this.lobbies = new Map();
    this.room = null;
    this.advert = null;
    this.status = 'connecting';
  }

  start() {
    if (this.room) return;
    this.room = joinRoom({ appId: APP_ID, identity: 'none' }, 'lobby-directory');
    const [send, onMsg] = action(this.room, 'adv');
    this.send = send;
    onMsg((data, ctx) => {
      if (!data || typeof data !== 'object' || data.v !== PROTOCOL) return;
      if (data.closed) {
        if (this.lobbies.get(data.id)?.peerId === ctx.peerId) this.lobbies.delete(data.id);
      }
      else this.lobbies.set(data.id, { ...sanitizeAdvert(data), peerId: ctx.peerId, seen: Date.now() });
      this.emit('change', this.list());
    });
    this.room.onPeerJoin(({ peerId }) => {
      this.status = 'online';
      if (this.advert) send(this.advert, peerId);
      this.emit('change', this.list());
    });
    this.room.onPeerLeave(({ peerId }) => {
      for (const [id, l] of this.lobbies) if (l.peerId === peerId) this.lobbies.delete(id);
      this.emit('change', this.list());
    });
    this.timer = setInterval(() => {
      if (this.advert) send(this.advert);
      const now = Date.now();
      let changed = false;
      for (const [id, l] of this.lobbies) if (now - l.seen > 15000) { this.lobbies.delete(id); changed = true; }
      if (changed) this.emit('change', this.list());
    }, 4000);
  }

  peerCount() {
    return this.room ? Object.keys(this.room.getPeers()).length : 0;
  }

  setAdvert(adv) {
    this.advert = adv ? { ...adv, v: PROTOCOL } : null;
    if (adv) this.lobbies.delete(adv.id);
    if (this.advert && this.send) this.send(this.advert);
  }

  closeAdvert(id) {
    if (this.send) this.send({ v: PROTOCOL, id, closed: true });
    this.advert = null;
  }

  list() {
    return [...this.lobbies.values()].sort((a, b) => b.seen - a.seen);
  }

  stop() {
    clearInterval(this.timer);
    if (this.room) this.room.leave();
    this.room = null;
  }
}

function sanitizeAdvert(d) {
  return {
    id: String(d.id || '').slice(0, 12),
    name: safeName(d.name, 'Lobby', 40),
    host: safeName(d.host),
    locked: !!d.locked,
    players: Math.max(0, Math.min(6, d.players | 0)),
    max: Math.max(2, Math.min(4, d.max | 0)),
    status: ['playing', 'paused'].includes(d.status) ? d.status : 'open',
  };
}

// Older builds can still send unmoderated names and chat history.
function cleanLobby(lobby) {
  lobby.name = safeName(lobby.name, 'Lobby', 40);
  for (const seat of lobby.seats) seat.profile.name = safeName(seat.profile.name);
  return lobby;
}

function cleanPlayers(state) {
  for (const player of state?.players ?? []) player.name = safeName(player.name);
  return state;
}

function cleanMessage(msg) {
  const text = chatText(msg?.text);
  return text ? { ...msg, text, name: msg.system ? '' : safeName(msg.name) } : null;
}

// Wrap trystero action into [send(data, target?), onMessage(fn)]
function action(room, name) {
  const a = room.makeAction(name);
  const send = (data, target) => a.send(data, target ? { target } : undefined).catch(() => {});
  const on = (fn) => a.onMessage(fn);
  return [send, on];
}

function gameRoom(id) {
  return joinRoom({ appId: APP_ID, identity: 'none' }, `game-${id}`);
}

function channels(room) {
  const names = ['seek', 'ready', 'hello', 'welcome', 'lobby', 'act', 'state', 'draft', 'chat', 'emote', 'err', 'prof', 'kick', 'backup'];
  return Object.fromEntries(names.map(name => [name, action(room, name)]));
}

// ---------------------------------------------------------------------------
// Base session (shared by host/local and client)
// ---------------------------------------------------------------------------
export class BaseSession extends Emitter {
  constructor() {
    super();
    this.lobby = null; // {id,name,locked,max,seed,seats:[...],started}
    this.view = null; // redacted game state for me
    this.mySeat = -1;
    this.chat = [];
    this.muted = new Set();
    this.chatMuted = false;
    this.chatDisabled = false;
    this.listeners = [];
    this.now = () => Date.now();
  }
  get isHost() { return false; }

  // A promoted guest keeps the existing WebRTC links, but must stop listening
  // as a client before taking over the room.
  unbind() {
    for (const off of this.listeners.splice(0)) off?.();
  }

  passRoom(next) {
    this.unbind();
    next.room = this.room;
    next.net = this.net;
    next.chat = this.chat;
    next.muted = this.muted;
    next.chatMuted = this.chatMuted;
    next.chatDisabled = this.chatDisabled;
    next.now = this.now;
    this.room = this.net = null;
  }

  // Lobby seat indexes can change. Use the host's public, session-local ID
  // for chat history and mute preferences, never the player's reconnect token.
  playerId(seat) {
    return this.lobby.seats[seat]?.playerId ?? seat;
  }

  isMuted(msg) {
    if (msg.system) return false;
    const sender = msg.playerId ?? this.playerId(msg.seat);
    return this.chatDisabled || this.muted.has(sender) || (this.chatMuted && sender !== this.playerId(this.mySeat));
  }
}

// ---------------------------------------------------------------------------
// Host session: owns the authoritative game. Works fully offline for practice.
// ---------------------------------------------------------------------------
export class HostSession extends BaseSession {
  constructor({ profile, name, password = '', maxPlayers = 4, online = true, directory = null, winPoints = 10, turnTimer = DEFAULT_TURN_TIMER }) {
    super();
    this.online = online;
    this.directory = directory;
    this.password = password;
    profile = { ...profile, name: safeName(profile.name) };
    this.profile = profile;
    this.lobby = {
      id: randomId(6),
      name: safeName(name, `${profile.name}'s table`, 40),
      locked: !!password,
      max: maxPlayers,
      seed: (rngSecure() * 2 ** 32) >>> 0,
      winPoints,
      // Practice games against bots never have a timer.
      turnTimer: online ? timerLength(turnTimer) : 0,
      started: false,
      seats: [],
    };
    this.lobby.board = generateMap(this.lobby.seed);
    this.nextPlayerId = 1;
    this.lobby.seats.push({ playerId: 0, kind: 'human', peerId: 'self', profile: { ...profile }, connected: true, host: true });
    this.mySeat = 0;
    this.state = null;
    this.botMemos = {};
    this.botTimer = null;
    this.banterTimers = new Set();
    this.lastBanter = {}; // kind -> last line said, so the same quip is not used twice running
    this.generation = 0;
    this.formerPeers = new Map();
    this.drafting = new Set();
    this.resetClock();
  }

  get isHost() { return true; }

  async open() {
    this.pwHash ??= await hashSecret(this.lobby.id, this.password);
    this.password = '';
    if (this.online) {
      // Scope the claim to this table and keep only its verifier in backups.
      this.claim = await playerClaim(this.lobby.id);
      this.lobby.seats[this.mySeat].claimHash = await hashSecret('seat', this.claim);
      this.room = gameRoom(this.lobby.id);
      this.net = channels(this.room);
      this.wire();
      this.advertise();
    }
    this.emit('lobby', this.publicLobby());
    if (this.state && !this.lobby.resuming) this.broadcastState();
  }

  wire() {
    if (this.net.draft) this.listeners.push(this.net.draft[1]((d, ctx) =>
      this.editCounter(d?.id, d?.active, this.seatOfPeer(ctx.peerId))));
    this.listeners.push(
      this.net.seek[1]((_, ctx) => this.announce(ctx.peerId)),
      this.net.ready[1]((d, ctx) => this.resolveHost(d, ctx.peerId)),
      this.net.hello[1]((d, ctx) => this.onHello(d, ctx.peerId)),
      this.net.act[1]((d, ctx) => this.onRemoteAction(d, ctx.peerId)),
      this.net.chat[1]((d, ctx) => this.onRemoteChat(d, ctx.peerId)),
      this.net.emote[1]((d, ctx) => this.onRemoteEmote(d, ctx.peerId)),
      this.net.prof[1]((d, ctx) => this.onRemoteProfile(d, ctx.peerId)),
      this.room.onPeerJoin(({ peerId }) => {
        if (this.formerPeers.has(peerId)) this.announce(peerId);
      }),
      this.room.onPeerLeave(({ peerId }) => this.onPeerLeave(peerId)),
    );
  }

  get guests() {
    return this.lobby.seats.filter(s => s.kind === 'human' && s.connected && !s.host && s.peerId);
  }

  announce(peerId) {
    this.net.ready[0]({ v: PROTOCOL, generation: this.generation, players: this.guests.length + 1,
      seat: this.mySeat, seq: this.state?.seq ?? 0 }, peerId);
  }

  sendGuests(channel, data) {
    if (this.net) return Promise.all(this.guests.map(s => this.net[channel][0](data, s.peerId)));
  }

  // Only the first connected human after the host needs the private state.
  // Everyone else learns who can take over, never the hands or deck.
  syncSuccessor() {
    if (!this.net?.backup) return;
    const [next, ...others] = this.guests;
    if (!next) return;
    const sent = this.net.backup[0]({ next: next.peerId, snapshot: checkpoint(this, true) }, next.peerId);
    for (const s of others) this.net.backup[0]({ next: next.peerId }, s.peerId);
    return sent;
  }

  save() {
    if (!this.state || this.state.phase === 'ended') throw new Error('There is no active game to save.');
    this.checkRejoins();
    return checkpoint(this);
  }

  static restore(data, { directory = null, now = Date.now } = {}) {
    if (!playableSave(data)) throw new Error('This saved game is damaged or incompatible.');
    const host = HostSession.load(data, data.lobby.seats.findIndex(s => s.host), directory, now);
    host.lobby.seats.forEach((s, i) => {
      s.peerId = i === host.mySeat ? 'self' : null;
      s.connected = s.kind === 'bot' || i === host.mySeat;
    });
    if (host.online && host.lobby.seats.some(s => !s.connected)) {
      host.lobby.resuming = true;
      host.waitingClocks = data.clocks;
    } else restoreClocks(host, data.clocks);
    return host;
  }

  static load(data, seat, directory, now) {
    const { lobby, online, state, match, botMemos, nextPlayerId, pwHash } = structuredClone(data);
    cleanLobby(lobby);
    cleanPlayers(state);
    const host = new HostSession({ profile: lobby.seats[seat].profile, online, directory });
    Object.assign(host, { lobby, mySeat: seat, state, match, botMemos, nextPlayerId, pwHash, now });
    return host;
  }

  resume() {
    if (!this.lobby.resuming) return;
    delete this.lobby.resuming;
    restoreClocks(this, this.waitingClocks);
    for (const seat of this.lobby.seats) {
      if (seat.connected) continue;
      seat.rejoinUntil = this.now() + (seat.grace ?? REJOIN_MS);
      delete seat.grace;
      this.notice(`${seat.profile.name} is offline. Their seat is reserved until the countdown ends.`, 'disconnect');
    }
    this.systemChat('The game has resumed.');
    this.broadcastLobby();
    this.broadcastState();
  }

  static takeOver(client, data, age) {
    // The checkpoint can arrive just ahead of the public seat reorder.
    const seat = data.lobby.seats.findIndex(s => s.peerId === client.next);
    const host = HostSession.load(data, seat, client.directory, client.now);
    host.generation = data.generation + 1;
    host.claim = client.hello.token;
    host.formerPeers.set(client.hostPeer, host.lobby.seats.findIndex(s => s.host));
    client.passRoom(host);
    const peers = host.room.getPeers();
    const previous = host.lobby.seats.find(s => s.host).profile.name;
    const { resuming, started } = host.lobby;
    if (resuming) host.waitingClocks = data.clocks;
    else if (started) restoreClocks(host, data.clocks, age);
    const mine = host.lobby.seats[host.mySeat];
    for (const s of host.lobby.seats) {
      if (s.kind === 'bot') continue;
      s.host = s === mine;
      if (s.host) s.peerId = 'self';
      else if (!s.connected || s.peerId === 'self' || !peers[s.peerId]) {
        s.peerId = null;
        s.connected = false;
        if (started && !resuming && host.state.phase !== 'ended') {
          s.rejoinUntil = host.now() + (s.grace == null ? REJOIN_MS : Math.max(0, s.grace - age));
          delete s.grace;
        }
      }
    }
    if (!started) {
      host.lobby.seats = host.lobby.seats.filter(s => s.connected);
      host.mySeat = host.lobby.seats.indexOf(mine);
    }
    host.wire();
    client.emit('replace', host);
    host.notice(`${previous} disconnected. ${mine.profile.name} is now the host.`, 'host');
    host.broadcastLobby();
    host.broadcastState();
    for (const id of Object.keys(peers)) host.announce(id);
    return host;
  }

  // A broken link can briefly leave two hosts. Only reconcile with peers
  // previously seated here. Prefer the larger group, then the newer game.
  resolveHost(d, peerId) {
    const seat = this.formerPeers.get(peerId);
    if (seat == null || seat !== d?.seat || d.v !== PROTOCOL || !this.state ||
        this.state.phase === 'ended' || this.lobby.seats[seat]?.connected) return;
    const priority = d.players - (this.guests.length + 1) || d.generation - this.generation ||
      d.seq - this.state.seq || this.mySeat - d.seat;
    if (priority <= 0) return;
    const client = new ClientSession({ profile: this.profile, directory: this.directory });
    client.hello = { v: PROTOCOL, token: this.claim, profile: this.profile, pw: this.pwHash };
    client.lobby = this.publicLobby();
    client.mySeat = this.mySeat;
    client.view = this.view;
    client.hostPeer = peerId;
    this.stopTimers();
    this.directory?.setAdvert(null);
    this.passRoom(client);
    client.wire();
    this.emit('replace', client);
    client.reconnect();
  }

  advertise() {
    if (!this.directory) return;
    this.directory.setAdvert({
      id: this.lobby.id,
      name: this.lobby.name,
      host: this.profile.name,
      locked: this.lobby.locked,
      players: this.lobby.seats.length,
      max: this.lobby.max,
      status: this.lobby.resuming ? 'paused' : this.lobby.started ? 'playing' : 'open',
    });
  }

  seatOfPeer(peerId) {
    return peerId && peerId !== 'self' ? this.lobby.seats.findIndex((s) => s.peerId === peerId) : -1;
  }

  uniqueProfile(want, ignoreSeat = -1) {
    const taken = (key, val) => this.lobby.seats.some((s, i) => i !== ignoreSeat && s.profile[key] === val);
    const p = {
      name: safeName(want?.name),
      avatar: Number.isInteger(want?.avatar) ? ((want.avatar % AVATAR_COUNT) + AVATAR_COUNT) % AVATAR_COUNT : 0,
      color: PLAYER_COLORS.some((c) => c.id === want?.color) ? want.color : PLAYER_COLORS[0].id,
    };
    if (taken('avatar', p.avatar)) {
      for (let i = 0; i < AVATAR_COUNT; i++) if (!taken('avatar', i)) { p.avatar = i; break; }
    }
    if (taken('color', p.color)) {
      const free = PLAYER_COLORS.find((c) => !taken('color', c.id));
      if (free) p.color = free.id;
    }
    let base = p.name, k = 2;
    while (taken('name', p.name)) p.name = `${base.slice(0, 16)} ${k++}`;
    return p;
  }

  async onHello(d, peerId) {
    if (!d || typeof d !== 'object') return;
    const reject = (reason) => this.net.welcome[0]({ ok: false, reason }, peerId);
    if (d.v !== PROTOCOL) return reject('Version mismatch — please update FREEHOLD.');
    if (this.pwHash && d.pw !== this.pwHash) return reject('Wrong password.');
    if (typeof d.token !== 'string' || !d.token || d.token.length > 128) return reject('Invalid player identity.');
    const claimHash = await hashSecret('seat', d.token);
    if (!this.net || (this.room?.getPeers && !this.room.getPeers()[peerId])) return;
    this.checkRejoins();
    const existing = this.lobby.seats.findIndex(s => s.kind === 'human' && s.claimHash === claimHash);
    const current = this.seatOfPeer(peerId);
    if (current >= 0 && current !== existing) return reject('This connection already has a seat.');
    if (existing >= 0) {
      const seat = this.lobby.seats[existing];
      if (seat.host || (seat.connected && seat.peerId !== peerId)) return reject('That player is already connected.');
      const returning = !seat.connected;
      this.formerPeers.delete(peerId);
      seat.peerId = peerId;
      seat.connected = true;
      delete seat.rejoinUntil;
      delete seat.grace;
      this.sendWelcome(peerId, existing);
      if (returning) this.notice(`${seat.profile.name} reconnected.`, 'rejoin');
      this.broadcastLobby();
      if (this.state) this.broadcastState();
      return;
    }
    if (this.lobby.started) return reject('No seat is reserved for this profile. A level 3 bot takes over after five minutes.');
    if (this.lobby.seats.length >= this.lobby.max) return reject('The lobby is full.');
    const profile = this.uniqueProfile(d.profile);
    this.lobby.seats.push({ playerId: this.nextPlayerId++, kind: 'human', peerId, claimHash, profile, connected: true });
    this.sendWelcome(peerId, this.lobby.seats.length - 1);
    this.systemChat(`${profile.name} joined.`);
    this.broadcastLobby();
  }

  sendWelcome(peerId, seat) {
    this.net.welcome[0]({ ok: true, seat, lobby: this.publicLobby(), chat: this.chat.slice(-50) }, peerId);
  }

  publicLobby() {
    const { seats, ...rest } = this.lobby;
    return { ...rest, seats: seats.map((s) => ({
      playerId: s.playerId, kind: s.kind, profile: s.profile, connected: s.connected, host: !!s.host,
      ...(s.rejoinUntil != null && this.state?.phase !== 'ended' && { rejoinMs: Math.max(0, s.rejoinUntil - this.now()) }),
      ...(s.kind === 'bot' && { difficulty: s.difficulty }),
    })) };
  }

  broadcastLobby() {
    this.advertise();
    const lobby = this.publicLobby();
    if (!this.state || this.lobby.resuming) this.syncSuccessor();
    this.sendGuests('lobby', lobby);
    this.emit('lobby', lobby);
  }

  onPeerLeave(peerId) {
    const i = this.seatOfPeer(peerId);
    if (i < 0) return;
    this.drafting.delete(i);
    const seat = this.lobby.seats[i];
    if (this.guests[0] === seat) this.formerPeers.set(peerId, i);
    if (!this.lobby.started) {
      this.lobby.seats.splice(i, 1);
      if (i < this.mySeat) this.mySeat--;
      this.systemChat(`${seat.profile.name} left.`);
    } else {
      seat.connected = false;
      seat.peerId = null;
      if (!this.lobby.resuming && this.state.phase !== 'ended') {
        seat.rejoinUntil = this.now() + REJOIN_MS;
        this.notice(`${seat.profile.name} disconnected. A level 3 bot takes over in 5:00.`, 'disconnect');
      } else this.notice(`${seat.profile.name} disconnected.`, 'disconnect');
    }
    this.broadcastLobby();
    this.broadcastState();
  }

  scheduleRejoins() {
    clearTimeout(this.rejoinTimer);
    if (!this.state || this.state.phase === 'ended' || this.lobby.resuming) return;
    const next = Math.min(...this.lobby.seats.map(s => s.rejoinUntil ?? Infinity));
    if (!Number.isFinite(next)) return;
    this.rejoinTimer = setTimeout(() => this.checkRejoins(), Math.max(0, next - this.now()));
    this.rejoinTimer.unref?.();
  }

  checkRejoins() {
    if (!this.state || this.state.phase === 'ended' || this.lobby.resuming) return;
    let changed = false;
    this.lobby.seats.forEach((seat, i) => {
      if (seat.connected || seat.rejoinUntil == null || seat.rejoinUntil > this.now()) return;
      delete seat.rejoinUntil;
      delete seat.claimHash;
      Object.assign(seat, { kind: 'bot', connected: true, difficulty: 3 });
      Object.assign(this.state.players[i], { isBot: true, difficulty: 3 });
      this.notice(`A level 3 bot has taken over for ${seat.profile.name}.`, 'takeover');
      changed = true;
    });
    if (changed) {
      this.broadcastLobby();
      this.broadcastState();
    } else this.scheduleRejoins();
  }

  onRemoteProfile(d, peerId) {
    const i = this.seatOfPeer(peerId);
    if (i < 0 || this.lobby.started) return;
    this.lobby.seats[i].profile = this.uniqueProfile(d, i);
    this.broadcastLobby();
  }

  setMyProfile(p) {
    if (this.lobby.started) return;
    this.lobby.seats[this.mySeat].profile = this.uniqueProfile(p, this.mySeat);
    this.profile = this.lobby.seats[this.mySeat].profile;
    this.broadcastLobby();
  }

  addBot(difficulty) {
    if (this.lobby.started || this.lobby.seats.length >= this.lobby.max) return;
    const used = new Set(this.lobby.seats.map((s) => s.profile.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) || `Bot ${this.lobby.seats.length}`;
    const color = DEFAULT_COLORS.find(id => !this.lobby.seats.some(seat => seat.profile.color === id));
    const profile = this.uniqueProfile({ name, avatar: Math.floor(rngSecure() * AVATAR_COUNT), color });
    this.lobby.seats.push({ playerId: this.nextPlayerId++, kind: 'bot', difficulty: botLevel(difficulty).level, peerId: null, profile, connected: true });
    this.broadcastLobby();
  }

  setBotDifficulty(i, difficulty) {
    const seat = this.lobby.seats[i];
    if (this.lobby.started || seat?.kind !== 'bot' || botLevel(difficulty).level !== difficulty) return;
    seat.difficulty = difficulty;
    this.broadcastLobby();
  }

  removeSeat(i) {
    if (this.lobby.started || i === this.mySeat || !this.lobby.seats[i]) return;
    const s = this.lobby.seats[i];
    if (s.kind === 'human' && s.peerId) this.net?.kick[0]({ reason: 'You were removed from the lobby.' }, s.peerId);
    this.lobby.seats.splice(i, 1);
    if (i < this.mySeat) this.mySeat--;
    this.broadcastLobby();
  }

  rerollMap() {
    if (this.lobby.started) return;
    this.lobby.seed = (rngSecure() * 2 ** 32) >>> 0;
    this.lobby.board = generateMap(this.lobby.seed);
    this.broadcastLobby();
  }

  setSettings({ name, max, winPoints, turnTimer }) {
    if (this.lobby.started) return;
    if (name) this.lobby.name = safeName(name, 'Lobby', 40);
    // A table needs room for two players, and junk input must not leave NaN in the lobby.
    if (Number.isInteger(max)) this.lobby.max = Math.max(2, this.lobby.seats.length, Math.min(4, max));
    if (Number.isInteger(winPoints)) this.lobby.winPoints = Math.max(5, Math.min(15, winPoints));
    if (turnTimer !== undefined && this.online) this.lobby.turnTimer = timerLength(turnTimer);
    this.broadcastLobby();
  }

  start() {
    if (this.lobby.started) return;
    if (this.lobby.seats.length < 2) throw new Error('You need at least 2 players (add a bot!)');
    this.lobby.started = true;
    this.formerPeers.clear();
    this.drafting.clear();
    this.botMemos = {};
    this.resetClock();
    this.state = createGame({
      players: this.lobby.seats.map((s) => ({ ...s.profile, isBot: s.kind === 'bot', difficulty: s.difficulty })),
      board: this.lobby.board,
      rng: rngSecure,
      winPoints: this.lobby.winPoints,
    });
    this.match = startMatch(randomId(16), this.state);
    this.startedAt = this.now();
    this.systemChat('The game has begun!');
    this.broadcastLobby();
    this.broadcastState();
  }

  isBotSeat(i) {
    return this.lobby.seats[i].kind === 'bot';
  }

  apply(seat, action) {
    if (!this.state || this.lobby.resuming) throw new RuleError('The game has not started');
    const prev = this.state;
    this.state = applyAction(this.state, seat, action, rngSecure);
    if (prev.trade?.id !== this.state.trade?.id) this.drafting.clear();
    else if (['counterTrade', 'respondTrade', 'setTradeOpen'].includes(action.type)) this.drafting.delete(seat);
    countEvents(this.match, this.state);
    if (this.state.phase === 'ended') {
      this.match.duration = Math.max(0, this.now() - this.startedAt);
      // Rejoining the final scoreboard changes the lobby's connection flags.
      this.lobby.seats.forEach((seat, i) => {
        if (!seat.connected) this.match.players[i].absentAtFinish = true;
      });
    }
    this.broadcastState();
    this.queueBanter(prev, this.state);
  }

  // Bot players remark in chat on thefts, discards, awards and the end of the game.
  // Only bot seats speak. A reserved seat stays silent.
  queueBanter(prev, next) {
    const lines = banterFor(prev, next, {
      isBot: (i) => this.lobby.seats[i]?.kind === 'bot',
      name: (i) => this.lobby.seats[i]?.profile.name || 'stranger',
      pick: (kind, options) => {
        const fresh = options.filter((l) => l !== this.lastBanter[kind]);
        const line = fresh[Math.floor(rngSecure() * fresh.length)];
        this.lastBanter[kind] = line;
        return line;
      },
    });
    const scale = this.botDelayScale ?? 1;
    lines.forEach((line, k) => {
      const t = setTimeout(() => {
        this.banterTimers.delete(t);
        const s = this.lobby.seats[line.seat];
        if (!this.state || s?.kind !== 'bot') return;
        this.pushChat({ seat: line.seat, name: s.profile.name, text: line.text });
      }, (800 + 1400 * k) * scale);
      t.unref?.();
      this.banterTimers.add(t);
    });
  }

  act(action) {
    try {
      this.apply(this.mySeat, action);
      return null;
    } catch (e) {
      if (e instanceof RuleError) { this.emit('error', e.message); return e.message; }
      throw e;
    }
  }

  onRemoteAction(d, peerId) {
    const i = this.seatOfPeer(peerId);
    if (i < 0 || !d || typeof d !== 'object') return;
    try {
      this.apply(i, d);
    } catch (e) {
      const msg = e instanceof RuleError ? e.message : 'Something went wrong';
      if (!(e instanceof RuleError)) console.error(e);
      this.net.err[0]({ message: msg }, peerId);
    }
  }

  // Editor presence is transient. Only the proposer sees it, never the draft terms.
  // Don't run the rules, advance the clock or reschedule bots for a UI change.
  editCounter(id, active, seat = this.mySeat) {
    const trade = this.state?.trade;
    if (!trade || trade.id !== id || this.lobby.resuming || typeof active !== 'boolean' ||
        seat === trade.from || !this.lobby.seats[seat]?.connected || this.isBotSeat(seat) ||
        this.state.players[seat].openToTrades === false || this.drafting.has(seat) === active) return;
    if (active) this.drafting.add(seat);
    else this.drafting.delete(seat);
    const proposer = this.lobby.seats[trade.from];
    if (trade.from === this.mySeat) this.emit('draft', id, [...this.drafting]);
    else if (proposer.peerId) this.net?.draft?.[0]({ id, seats: [...this.drafting] }, proposer.peerId);
  }

  // Bots reply one at a time. Tell a waiting player at once which will counter.
  draftBotCounters() {
    const trade = this.state.trade;
    if (!trade || this.isBotSeat(trade.from)) return;
    this.lobby.seats.forEach((_, i) => {
      if (!this.isBotSeat(i)) return;
      if (trade.responses[i] == null && botAction(this.state, i, {})?.type === 'counterTrade') this.drafting.add(i);
      else this.drafting.delete(i);
    });
  }

  broadcastState() {
    if (!this.state || this.lobby.resuming) return;
    this.draftBotCounters();
    const step = this.updateClock();
    this.scheduleRejoins();
    this.syncSuccessor();
    // Peers' clocks disagree, so send the time left rather than a deadline.
    const timer = step ? { remaining: Math.max(0, step.deadline - this.now()), total: this.lobby.turnTimer * 1000, seats: step.seats } : null;
    const viewFor = i => ({
      ...redactFor(this.state, i), timer, rolls: this.match?.rolls.slice(),
      ...(this.state.trade?.from === i && { drafting: [...this.drafting] }),
      ...(this.state.phase === 'ended' && { match: this.match }),
    });
    this.lobby.seats.forEach((s, i) => {
      if (s.kind === 'human' && s.peerId && s.peerId !== 'self') this.net?.state[0](viewFor(i), s.peerId);
    });
    this.view = viewFor(this.mySeat);
    this.emit('state', this.view);
    this.scheduleTimer(step);
    this.scheduleBots();
  }

  // -------------------------------------------------------------------------
  // Turn timer. One clock covers a player's whole turn (each setup placement
  // gets its own); discards caused by a 7 get a separate clock while the turn
  // clock is paused. Bots and disconnected players are never timed, and a
  // player who reconnects mid-turn gets back the time they had left.
  // -------------------------------------------------------------------------
  resetClock() {
    clearTimeout(this.clockTimer);
    this.clockTimer = null;
    this.turnClock = null; // { key, deadline, paused: ms left while discarding | null }
    this.discardClock = null; // { key, deadline }
    this.timedOutKey = null;
  }

  // Returns { key, deadline, seats } for the step the game is waiting on, or null when untimed.
  updateClock() {
    const s = this.state;
    const total = this.lobby.turnTimer * 1000;
    if (!s || !total || s.phase === 'ended' || this.lobby.resuming) return null;
    const now = this.now();
    const timed = (i) => !this.isBotSeat(i) && this.lobby.seats[i].connected;
    const turnKey = `${s.phase}:${s.turnNumber}:${s.setupIndex}:${s.current}`;
    if (this.turnClock?.key !== turnKey) this.turnClock = { key: turnKey, deadline: now + total, paused: null };
    const tc = this.turnClock;
    if (s.sub === 'discard') {
      if (tc.paused == null) tc.paused = tc.deadline - now;
      const key = `discard:${turnKey}`;
      if (this.discardClock?.key !== key) this.discardClock = { key, deadline: now + total };
      const seats = Object.keys(s.discards).map(Number).filter(timed);
      const dc = this.discardClock;
      if (!seats.length) {
        if (dc.paused == null) dc.paused = dc.deadline - now;
        return null;
      }
      if (dc.paused != null) {
        dc.deadline = now + dc.paused;
        dc.paused = null;
      }
      return { key, deadline: dc.deadline, seats };
    }
    // A reserved seat has its own five-minute clock, independent of the turn.
    if (!timed(s.current)) {
      if (tc.paused == null) tc.paused = tc.deadline - now;
      return null;
    }
    if (tc.paused != null) {
      tc.deadline = now + tc.paused;
      tc.paused = null;
    }
    return { key: turnKey, deadline: tc.deadline, seats: [s.current] };
  }

  scheduleTimer(step) {
    clearTimeout(this.clockTimer);
    this.clockTimer = null;
    if (!step) return;
    const wait = step.deadline - this.now();
    this.clockTimer = setTimeout(() => {
      this.clockTimer = null;
      this.checkTimer();
    }, wait > 0 ? wait + 50 : FORCED_STEP_DELAY);
    this.clockTimer.unref?.();
  }

  // When the clock has run out, make one forced step: only what keeps the game moving.
  checkTimer() {
    const step = this.updateClock();
    if (!step) return false;
    if (this.now() < step.deadline) {
      this.scheduleTimer(step);
      return false;
    }
    if (this.timedOutKey !== step.key) {
      this.timedOutKey = step.key;
      for (const seat of step.seats) this.systemChat(`${this.lobby.seats[seat].profile.name} ran out of time.`);
    }
    if (this.state.sub === 'discard') {
      for (const seat of step.seats) {
        if (!this.state.discards[seat]) continue;
        this.forceStep(seat, botAction(this.state, seat, {}));
      }
    } else {
      this.forceStep(this.state.current, this.forcedAction(this.state.current));
    }
    return true;
  }

  forcedAction(seat) {
    const s = this.state;
    if (s.sub === 'roll') return { type: 'roll' };
    if (s.sub === 'main') return s.trade?.from === seat ? { type: 'cancelTrade' } : { type: 'endTurn' };
    const allowed = {
      setupSettlement: ['placeSettlement'], setupRoad: ['placeRoad'], moveRaider: ['moveRaider'],
      steal: ['steal'], roadBuilding: ['placeRoad', 'endRoadBuilding'],
    }[s.sub] || [];
    const a = botAction(s, seat, {});
    if (a && allowed.includes(a.type)) return a;
    return s.sub === 'roadBuilding' ? { type: 'endRoadBuilding' } : null;
  }

  forceStep(seat, action) {
    try {
      if (!action) throw new RuleError('No forced move available');
      this.apply(seat, action);
    } catch (e) {
      console.error('timed-out move failed', action, e);
      const fallback = this.state.sub === 'roadBuilding' ? 'endRoadBuilding' : this.state.sub === 'main' ? 'endTurn' : null;
      try { if (fallback && this.state.current === seat) this.apply(seat, { type: fallback }); } catch {}
      // Keep retrying rather than leaving the game stuck.
      this.scheduleTimer({ deadline: this.now() });
    }
  }

  scheduleBots() {
    if (this.botTimer || !this.state || this.lobby.resuming || this.state.phase === 'ended') return;
    // Previewing the delay must not mark a bot's once-per-turn offer as sent.
    const next = this.findBotMove(true);
    if (!next) {
      // waiting on a bot's own trade offer: poll again shortly
      if (this.state.trade && this.isBotSeat(this.state.trade.from)) {
        this.botTimer = setTimeout(() => { this.botTimer = null; this.scheduleBots(); }, 1000);
      }
      return;
    }
    const { type } = next.action;
    // Leave enough time to read that a counteroffer is on its way.
    const delay = (type === 'counterTrade' ? 1400 : ['respondTrade', 'discard'].includes(type) ? 700 : this.state.phase === 'setup' ? 900 : 1000) * (this.botDelayScale ?? 1);
    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      if (!this.state || this.state.phase === 'ended') return;
      const again = this.findBotMove();
      if (!again) return this.scheduleBots();
      try {
        this.apply(again.seat, again.action);
      } catch (e) {
        console.error('bot action failed', again, e);
        // fall back to ending its turn so the game can never stall
        try {
          if (this.state.current === again.seat && this.state.sub === 'main') this.apply(again.seat, { type: 'endTurn' });
        } catch {}
      }
    }, delay);
  }

  findBotMove(preview = false) {
    const n = this.state.players.length;
    for (let i = 0; i < n; i++) {
      if (!this.isBotSeat(i)) continue;
      const memo = (this.botMemos[i] ||= {});
      const a = botAction(this.state, i, preview ? { ...memo } : memo);
      if (a) return { seat: i, action: a };
    }
    return null;
  }

  sendChat(text) {
    if (this.chatDisabled) return;
    this.pushChat({ seat: this.mySeat, name: this.lobby.seats[this.mySeat].profile.name, text });
  }

  pushChat(msg) {
    msg = cleanMessage(msg);
    if (!msg) return;
    msg.ts = Date.now();
    if (!msg.system) msg.playerId = this.playerId(msg.seat);
    this.chat.push(msg);
    if (this.chat.length > 100) this.chat.shift();
    this.sendGuests('chat', msg);
    this.emit('chat', msg);
  }

  systemChat(text) {
    this.pushChat({ seat: -1, name: '', text, system: true });
  }

  notice(text, notice) {
    this.pushChat({ seat: -1, name: '', text, system: true, notice });
  }

  onRemoteChat(d, peerId) {
    const i = this.seatOfPeer(peerId);
    if (i < 0 || !d) return;
    const now = Date.now();
    const seat = this.lobby.seats[i];
    if (seat.lastChat && now - seat.lastChat < 400) return; // flood guard
    seat.lastChat = now;
    this.pushChat({ seat: i, name: seat.profile.name, text: d.text });
  }

  sendEmote(emote) {
    if (!this.chatDisabled) this.relayEmote(this.mySeat, emote);
  }

  relayEmote(seat, emote) {
    const msg = { seat, playerId: this.playerId(seat), emote: String(emote).slice(0, 16), ts: Date.now() };
    this.sendGuests('emote', msg);
    this.emit('emote', msg);
  }

  onRemoteEmote(d, peerId) {
    const i = this.seatOfPeer(peerId);
    if (i < 0 || !d) return;
    const s = this.lobby.seats[i];
    const now = Date.now();
    if (s.lastEmote && now - s.lastEmote < 1200) return;
    s.lastEmote = now;
    this.relayEmote(i, d.emote);
  }

  stopTimers() {
    clearTimeout(this.rejoinTimer);
    clearTimeout(this.botTimer);
    this.botTimer = null;
    for (const t of this.banterTimers) clearTimeout(t);
    this.banterTimers.clear();
    this.resetClock();
  }

  leave({ saved = false } = {}) {
    this.unbind();
    this.directory?.closeAdvert(this.lobby.id);
    const lastMessage = saved || this.state?.phase === 'ended'
      ? this.sendGuests('kick', { saved, reason: saved
          ? `The host saved the game. Rejoin ${this.lobby.id} when they reopen it.`
          : 'The host closed the table.' })
      : this.syncSuccessor();
    this.stopTimers();
    this.state = null;
    const room = this.room;
    this.room = this.net = null;
    // Let the final control message enter the ordered channel before leaving.
    if (room) Promise.resolve(lastMessage).then(() => room.leave());
  }
}

// ---------------------------------------------------------------------------
// Client session
// ---------------------------------------------------------------------------
export class ClientSession extends BaseSession {
  #backup = null;

  constructor({ profile, directory = null }) {
    super();
    this.online = true;
    this.directory = directory;
    this.profile = { ...profile, name: safeName(profile.name) };
    this.hostPeer = null;
  }

  async join(lobbyId, password = '', timeoutMs = 25000) {
    const [pw, token] = await Promise.all([hashSecret(lobbyId, password), playerClaim(lobbyId)]);
    if (this.left) throw new Error('Join cancelled.');
    this.hello = { v: PROTOCOL, token, profile: this.profile, pw };
    this.room = gameRoom(lobbyId);
    this.net = channels(this.room);
    return new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
      this.wire();
      this.seek(timeoutMs);
    });
  }

  seek(timeoutMs) {
    // Discovery carries no credentials. Only send a claim to the responding host.
    const probe = () => this.net?.seek[0]({ v: PROTOCOL });
    this.retry = setInterval(probe, 2000);
    this.timeout = setTimeout(() => this.close('Could not reach the host. Try joining again with the lobby code.'), timeoutMs);
    this.retry.unref?.();
    this.timeout.unref?.();
    probe();
  }

  stopSeeking() {
    clearInterval(this.retry);
    clearTimeout(this.timeout);
    this.retry = null;
    this.candidate = null;
  }

  reconnect() {
    if (this.retry || !this.room) return;
    this.emit('reconnecting', this.lobby.id);
    this.seek(REJOIN_MS);
  }

  welcome(d, peerId) {
    if (!this.retry || peerId !== this.candidate) return;
    if (!d?.ok) return this.close(d?.reason || 'Rejected by host');
    const previous = this.lobby?.seats.find(s => s.host);
    this.stopSeeking();
    this.#backup = null;
    this.next = null;
    this.hostPeer = peerId;
    this.mySeat = d.seat;
    this.lobby = cleanLobby(d.lobby);
    this.chat = (d.chat || []).map(cleanMessage).filter(Boolean);
    this.pending?.resolve(this);
    this.pending = null;
    this.emit('lobby', this.lobby);
    if (previous) {
      const host = this.lobby.seats.find(s => s.host);
      this.emit('reconnected', host.playerId === previous.playerId ? 'Reconnected to the table.'
        : `${previous.profile.name} disconnected. ${host.profile.name} is now the host.`);
    }
  }

  wire() {
    const listen = (channel, fn) => {
      if (this.net[channel]) this.listeners.push(this.net[channel][1]((d, ctx) => fn(d, ctx.peerId)));
    };
    const fromHost = (channel, fn) => listen(channel, (d, peerId) => {
      if (peerId === this.hostPeer && !this.retry) fn(d);
    });
    // Some in-memory transports provide an already authenticated session.
    if (this.hello) {
      listen('ready', (d, peerId) => {
        if (!this.retry || d?.v !== PROTOCOL) return;
        if (this.hostPeer && peerId !== this.hostPeer && peerId !== this.next) return;
        this.candidate = peerId;
        this.net.hello[0](this.hello, peerId);
      });
      listen('welcome', (d, peerId) => this.welcome(d, peerId));
      this.listeners.push(this.room.onPeerJoin(({ peerId }) => {
        if (this.retry) this.net.seek[0]({ v: PROTOCOL }, peerId);
      }));
    }
    fromHost('backup', d => {
      this.next = d.next;
      this.#backup = d.snapshot ? { data: d.snapshot, received: this.now() } : null;
    });
    fromHost('lobby', d => {
      const id = this.lobby.seats[this.mySeat]?.playerId;
      if (id != null) this.mySeat = d.seats.findIndex(s => s.playerId === id);
      this.lobby = cleanLobby(d);
      if (!d.started) this.view = null;
      this.emit('lobby', d);
    });
    fromHost('state', d => {
      this.view = cleanPlayers(d);
      this.emit('state', d);
    });
    fromHost('draft', d => {
      if (Array.isArray(d?.seats)) this.emit('draft', d.id, d.seats);
    });
    fromHost('chat', d => {
      d = cleanMessage(d);
      if (!d) return;
      this.chat.push(d);
      if (this.chat.length > 100) this.chat.shift();
      this.emit('chat', d);
    });
    fromHost('emote', d => this.emit('emote', d));
    fromHost('err', d => this.emit('error', d?.message || 'Error'));
    fromHost('kick', d => this.close(d?.reason || 'Disconnected', d?.saved));
    this.listeners.push(this.room.onPeerLeave(({ peerId }) => {
      if (peerId !== this.hostPeer || this.retry) return;
      if (this.view?.phase === 'ended') return this.close('The host left the table.');
      if (this.#backup && globalThis.navigator?.onLine !== false) {
        const { data, received } = this.#backup;
        this.#backup = null;
        HostSession.takeOver(this, data, Math.max(0, this.now() - received));
      } else this.reconnect();
    }));
  }

  act(action) {
    if (this.retry) return 'Reconnecting…';
    this.net?.act[0](action, this.hostPeer);
    return null;
  }

  editCounter(id, active) {
    if (!this.retry && this.hostPeer) this.net?.draft?.[0]({ id, active }, this.hostPeer);
  }

  setMyProfile(p) {
    this.profile = { ...p, name: safeName(p.name) };
    if (!this.retry) this.net?.prof[0](this.profile, this.hostPeer);
  }

  sendChat(text) {
    if (this.chatDisabled) return;
    const t = chatText(text);
    if (t && !this.retry) this.net?.chat[0]({ text: t }, this.hostPeer);
  }

  sendEmote(emote) {
    if (!this.chatDisabled && !this.retry) this.net?.emote[0]({ emote }, this.hostPeer);
  }

  close(reason, saved = false) {
    if (this.pending) this.pending.reject(new Error(reason));
    else this.emit('closed', reason, saved);
    this.leave();
  }

  leave() {
    this.left = true;
    this.pending?.reject(new Error('Join cancelled.'));
    this.pending = null;
    this.stopSeeking();
    this.#backup = null;
    this.unbind();
    this.room?.leave();
    this.room = this.net = null;
  }
}
