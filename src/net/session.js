// Sessions: host-authoritative game over WebRTC (Trystero/Nostr signalling, no server needed).
import { joinRoom } from 'trystero';
import { createGame, applyAction, redactFor, RuleError } from '../game/rules.js';
import { botAction } from '../game/bot.js';
import { banterFor } from '../game/banter.js';
import { generateMap } from '../game/board.js';
import { startMatch, countEvents } from '../game/matches.js';
import { DEFAULT_COLORS, PLAYER_COLORS, botLevel } from '../game/constants.js';
import { AVATAR_COUNT } from '../ui/avatars.js';

export const APP_ID = 'freehold-hex-island-p2p-v1';
export const PROTOCOL = 3;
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

async function hashPassword(lobbyId, pw) {
  if (!pw) return '';
  const data = new TextEncoder().encode(`freehold:${lobbyId}:${pw}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function getToken() {
  try {
    let t = localStorage.getItem('freehold.token');
    if (!t) { t = randomId(16); localStorage.setItem('freehold.token', t); }
    return t;
  } catch { return randomId(16); }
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
      if (data.closed) this.lobbies.delete(data.id);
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
    name: String(d.name || 'Lobby').slice(0, 40),
    host: String(d.host || '?').slice(0, 24),
    locked: !!d.locked,
    players: Math.max(0, Math.min(6, d.players | 0)),
    max: Math.max(2, Math.min(4, d.max | 0)),
    status: d.status === 'playing' ? 'playing' : 'open',
  };
}

// Wrap trystero action into [send(data, target?), onMessage(fn)]
function action(room, name) {
  const a = room.makeAction(name);
  const send = (data, target) => a.send(data, target ? { target } : undefined).catch(() => {});
  const on = (fn) => a.onMessage(fn);
  return [send, on];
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
  }
  get isHost() { return false; }

  // Lobby seat indexes can change. Use the host's public, session-local ID
  // for chat history and mute preferences, never the player's reconnect token.
  playerId(seat) {
    return this.lobby.seats[seat]?.playerId ?? seat;
  }

  isMuted(msg) {
    return !msg.system && this.muted.has(msg.playerId ?? this.playerId(msg.seat));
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
    this.profile = profile;
    this.lobby = {
      id: randomId(6),
      name: name || `${profile.name}'s table`,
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
    this.lobby.seats.push({ playerId: 0, kind: 'human', peerId: 'self', token: getToken(), profile: { ...profile }, connected: true, host: true });
    this.mySeat = 0;
    this.state = null;
    this.botMemos = {};
    this.botTimer = null;
    this.banterTimers = new Set();
    this.lastBanter = {}; // kind -> last line said, so the same quip is not used twice running
    this.now = () => Date.now();
    this.resetClock();
  }

  get isHost() { return true; }

  async open() {
    this.pwHash = await hashPassword(this.lobby.id, this.password);
    if (this.online) {
      this.room = joinRoom({ appId: APP_ID, identity: 'none' }, `game-${this.lobby.id}`);
      const self = await this.room.getSelf().catch(() => null);
      this.selfPeer = self?.peerId;
      this.net = {};
      for (const n of ['hello', 'welcome', 'lobby', 'act', 'state', 'chat', 'emote', 'err', 'prof', 'kick']) {
        this.net[n] = action(this.room, n);
      }
      this.net.hello[1]((d, ctx) => this.onHello(d, ctx.peerId));
      this.net.act[1]((d, ctx) => this.onRemoteAction(d, ctx.peerId));
      this.net.chat[1]((d, ctx) => this.onRemoteChat(d, ctx.peerId));
      this.net.emote[1]((d, ctx) => this.onRemoteEmote(d, ctx.peerId));
      this.net.prof[1]((d, ctx) => this.onRemoteProfile(d, ctx.peerId));
      this.room.onPeerLeave(({ peerId }) => this.onPeerLeave(peerId));
      this.advertise();
    }
    this.emit('lobby', this.lobby);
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
      status: this.lobby.started ? 'playing' : 'open',
    });
  }

  seatOfPeer(peerId) {
    return this.lobby.seats.findIndex((s) => s.peerId === peerId);
  }

  uniqueProfile(want, ignoreSeat = -1) {
    const taken = (key, val) => this.lobby.seats.some((s, i) => i !== ignoreSeat && s.profile[key] === val);
    const p = {
      name: String(want?.name || 'Settler').replace(/[<>]/g, '').slice(0, 18) || 'Settler',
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
    while (taken('name', p.name)) p.name = `${base} ${k++}`;
    return p;
  }

  async onHello(d, peerId) {
    if (!d || typeof d !== 'object') return;
    const reject = (reason) => this.net.welcome[0]({ ok: false, reason }, peerId);
    if (d.v !== PROTOCOL) return reject('Version mismatch — please update FREEHOLD.');
    if (this.pwHash && d.pw !== this.pwHash) return reject('Wrong password.');
    // reconnecting player?
    const existing = this.lobby.seats.findIndex((s) => s.kind === 'human' && s.token === d.token && !s.host);
    if (existing >= 0) {
      const seat = this.lobby.seats[existing];
      seat.peerId = peerId;
      seat.connected = true;
      this.sendWelcome(peerId, existing);
      this.systemChat(`${seat.profile.name} reconnected.`);
      this.broadcastLobby();
      if (this.state) this.broadcastState();
      return;
    }
    if (this.lobby.started) return reject('That game has already started.');
    if (this.lobby.seats.length >= this.lobby.max) return reject('The lobby is full.');
    const profile = this.uniqueProfile(d.profile);
    this.lobby.seats.push({ playerId: this.nextPlayerId++, kind: 'human', peerId, token: String(d.token || randomId(8)), profile, connected: true });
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
      ...(s.kind === 'bot' && { difficulty: s.difficulty }),
    })) };
  }

  broadcastLobby() {
    this.advertise();
    if (this.net) this.net.lobby[0](this.publicLobby());
    this.emit('lobby', this.publicLobby());
  }

  onPeerLeave(peerId) {
    const i = this.seatOfPeer(peerId);
    if (i < 0) return;
    const seat = this.lobby.seats[i];
    if (!this.lobby.started) {
      this.lobby.seats.splice(i, 1);
      this.systemChat(`${seat.profile.name} left.`);
    } else {
      seat.connected = false;
      seat.peerId = null;
      this.systemChat(`${seat.profile.name} disconnected — a bot will play for them until they return.`);
      // Re-broadcast so their turn clock goes away while the bot plays for them.
      this.broadcastState();
    }
    this.broadcastLobby();
  }

  onRemoteProfile(d, peerId) {
    const i = this.seatOfPeer(peerId);
    if (i < 0 || this.lobby.started) return;
    this.lobby.seats[i].profile = this.uniqueProfile(d, i);
    this.broadcastLobby();
  }

  setMyProfile(p) {
    if (this.lobby.started) return;
    this.lobby.seats[0].profile = this.uniqueProfile(p, 0);
    this.profile = this.lobby.seats[0].profile;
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
    if (this.lobby.started || i <= 0 || i >= this.lobby.seats.length) return;
    const s = this.lobby.seats[i];
    if (s.kind === 'human' && s.peerId) this.net?.kick[0]({ reason: 'You were removed from the lobby.' }, s.peerId);
    this.lobby.seats.splice(i, 1);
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
    if (name) this.lobby.name = String(name).slice(0, 40);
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
    const s = this.lobby.seats[i];
    return s.kind === 'bot' || (s.kind === 'human' && !s.connected);
  }

  apply(seat, action) {
    if (!this.state) throw new RuleError('The game has not started');
    const prev = this.state;
    this.state = applyAction(this.state, seat, action, rngSecure);
    countEvents(this.match, this.state);
    if (this.state.phase === 'ended') this.match.duration = Math.max(0, this.now() - this.startedAt);
    this.broadcastState();
    this.queueBanter(prev, this.state);
  }

  // Bot players remark in chat on thefts, discards, awards and the end of the game.
  // Only real bot seats speak, never a bot standing in for a disconnected player.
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

  broadcastState() {
    if (!this.state) return;
    const step = this.updateClock();
    // Peers' clocks disagree, so send the time left rather than a deadline.
    const timer = step ? { remaining: Math.max(0, step.deadline - this.now()), total: this.lobby.turnTimer * 1000, seats: step.seats } : null;
    const viewFor = i => ({
      ...redactFor(this.state, i), timer,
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
    if (!s || !total || s.phase === 'ended') return null;
    const now = this.now();
    const timed = (i) => !this.isBotSeat(i);
    const turnKey = `${s.phase}:${s.turnNumber}:${s.setupIndex}:${s.current}`;
    if (this.turnClock?.key !== turnKey) this.turnClock = { key: turnKey, deadline: now + total, paused: null };
    const tc = this.turnClock;
    if (s.sub === 'discard') {
      if (tc.paused == null) tc.paused = tc.deadline - now;
      const key = `discard:${turnKey}`;
      if (this.discardClock?.key !== key) this.discardClock = { key, deadline: now + total };
      const seats = Object.keys(s.discards).map(Number).filter(timed);
      return seats.length ? { key, deadline: this.discardClock.deadline, seats } : null;
    }
    // While a bot stands in for a disconnected player, their clock is paused too.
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
    if (this.botTimer || !this.state || this.state.phase === 'ended') return;
    // Previewing the delay must not mark a bot's once-per-turn offer as sent.
    const next = this.findBotMove(true);
    if (!next) {
      // waiting on a bot's own trade offer: poll again shortly
      if (this.state.trade && this.isBotSeat(this.state.trade.from)) {
        this.botTimer = setTimeout(() => { this.botTimer = null; this.scheduleBots(); }, 1000);
      }
      return;
    }
    const quick = ['respondTrade', 'counterTrade', 'discard'].includes(next.action.type);
    const delay = (quick ? 700 : this.state.phase === 'setup' ? 900 : 1000) * (this.botDelayScale ?? 1);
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
    const t = String(text).trim().slice(0, 200);
    if (!t) return;
    this.pushChat({ seat: this.mySeat, name: this.lobby.seats[this.mySeat].profile.name, text: t });
  }

  pushChat(msg) {
    msg.ts = Date.now();
    if (!msg.system) msg.playerId = this.playerId(msg.seat);
    this.chat.push(msg);
    if (this.chat.length > 100) this.chat.shift();
    this.net?.chat[0](msg);
    this.emit('chat', msg);
  }

  systemChat(text) {
    this.pushChat({ seat: -1, name: '', text, system: true });
  }

  onRemoteChat(d, peerId) {
    const i = this.seatOfPeer(peerId);
    if (i < 0 || !d) return;
    const now = Date.now();
    const seat = this.lobby.seats[i];
    if (seat.lastChat && now - seat.lastChat < 400) return; // flood guard
    seat.lastChat = now;
    const t = String(d.text || '').trim().slice(0, 200);
    if (t) this.pushChat({ seat: i, name: seat.profile.name, text: t });
  }

  sendEmote(emote) {
    this.relayEmote(this.mySeat, emote);
  }

  relayEmote(seat, emote) {
    const msg = { seat, playerId: this.playerId(seat), emote: String(emote).slice(0, 16), ts: Date.now() };
    this.net?.emote[0](msg);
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

  leave() {
    clearTimeout(this.botTimer);
    this.botTimer = null;
    for (const t of this.banterTimers) clearTimeout(t);
    this.banterTimers.clear();
    this.resetClock();
    this.state = null;
    if (this.directory) this.directory.closeAdvert(this.lobby.id);
    if (this.net) this.net.kick[0]({ reason: 'The host closed the lobby.' });
    const room = this.room;
    this.room = null;
    if (room) setTimeout(() => room.leave(), 300);
  }
}

// ---------------------------------------------------------------------------
// Client session
// ---------------------------------------------------------------------------
export class ClientSession extends BaseSession {
  constructor({ profile }) {
    super();
    this.profile = profile;
    this.hostPeer = null;
  }

  join(lobbyId, password = '', timeoutMs = 25000) {
    return new Promise(async (resolve, reject) => {
      const pw = await hashPassword(lobbyId, password);
      this.room = joinRoom({ appId: APP_ID, identity: 'none' }, `game-${lobbyId}`);
      this.net = {};
      for (const n of ['hello', 'welcome', 'lobby', 'act', 'state', 'chat', 'emote', 'err', 'prof', 'kick']) {
        this.net[n] = action(this.room, n);
      }
      let done = false;
      const hello = { v: PROTOCOL, token: getToken(), profile: this.profile, pw };
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.room.leave();
        reject(new Error('Could not reach the host. The lobby may be closed, or a firewall is blocking peer-to-peer connections.'));
      }, timeoutMs);
      this.room.onPeerJoin(({ peerId }) => {
        if (!done) this.net.hello[0](hello, peerId);
      });
      this.net.welcome[1]((d, ctx) => {
        if (done) return;
        if (!d?.ok) {
          done = true;
          clearTimeout(timer);
          this.room.leave();
          reject(new Error(d?.reason || 'Rejected by host'));
          return;
        }
        done = true;
        clearTimeout(timer);
        this.hostPeer = ctx.peerId;
        this.mySeat = d.seat;
        this.lobby = d.lobby;
        this.chat = d.chat || [];
        this.wire();
        resolve(this);
        this.emit('lobby', this.lobby);
      });
    });
  }

  wire() {
    const fromHost = (fn) => (d, ctx) => { if (ctx.peerId === this.hostPeer) fn(d); };
    this.net.lobby[1](fromHost((d) => {
      const id = this.lobby.seats[this.mySeat]?.playerId;
      if (id != null) this.mySeat = d.seats.findIndex((s) => s.playerId === id);
      this.lobby = d;
      this.emit('lobby', d);
    }));
    this.net.state[1](fromHost((d) => {
      this.view = d;
      this.emit('state', d);
    }));
    this.net.chat[1](fromHost((d) => {
      this.chat.push(d);
      if (this.chat.length > 100) this.chat.shift();
      this.emit('chat', d);
    }));
    this.net.emote[1](fromHost((d) => this.emit('emote', d)));
    this.net.err[1](fromHost((d) => this.emit('error', d?.message || 'Error')));
    this.net.kick[1](fromHost((d) => {
      this.emit('closed', d?.reason || 'Disconnected');
      this.leave();
    }));
    this.room.onPeerLeave(({ peerId }) => {
      if (peerId === this.hostPeer) {
        this.emit('closed', 'The host left the game.');
        this.leave();
      }
    });
  }

  act(action) {
    this.net?.act[0](action, this.hostPeer);
    return null;
  }

  setMyProfile(p) {
    this.profile = p;
    this.net?.prof[0](p, this.hostPeer);
  }

  sendChat(text) {
    const t = String(text).trim().slice(0, 200);
    if (t) this.net?.chat[0]({ text: t }, this.hostPeer);
  }

  sendEmote(emote) {
    this.net?.emote[0]({ emote }, this.hostPeer);
  }

  leave() {
    const room = this.room;
    this.room = null;
    this.net = null;
    if (room) room.leave();
  }
}
