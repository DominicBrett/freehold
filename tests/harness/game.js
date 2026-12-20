// Game: a driver around the pure rules engine for writing scenario tests.
//
//   const g = new Game({ players: 3, seed: 7 })
//     .withSettlement(0, '9:N').withRoad(0, ['9:N', '9:NE'])
//     .withHand(0, { timber: 1, clay: 1 })
//     .startPlay({ current: 0, sub: 'roll' });
//   g.roll(8);                                  // forced dice
//   g.act(0, { type: 'placeRoad', edge: ['9:NE', '9:SE'] });
//   g.fails(1, 'endTurn', /not your turn/);
//
// Builder methods (with*, startPlay, autoSetup) edit the state directly and keep
// resources and cards conserved. Every act() goes through applyAction and, by
// default, checks the structural invariants afterwards.
import { GEO, makeRng } from '../../src/game/board.js';
import {
  RESOURCES, TERRAIN, DEV_INFO, PLAYER_COLORS, LONGEST_ROAD_MIN, LARGEST_ARMY_MIN, emptyHand, handTotal,
} from '../../src/game/constants.js';
import {
  createGame, applyAction, RuleError, redactFor, totalVP, publicVP, piecesLeft, tradeRatios,
  longestRoadFor, stealTargets, playableDev, vertexFree,
} from '../../src/game/rules.js';
import { botAction } from '../../src/game/bot.js';
import { HarnessError, vertexId, edgeId, hexId, normalizeAction, pathFrom } from './refs.js';
import { scriptedRng, stealValue } from './rng.js';
import { assertSound } from './invariants.js';
import { legalActions } from './legal.js';
import { stateText, boardText, logText } from './describe.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const actionText = (p, a) => `p${p} ${JSON.stringify(a)}`;

function playerList(players) {
  const list = typeof players === 'number' ? Array.from({ length: players }, () => ({})) : players;
  return list.map((p, i) => {
    const o = typeof p === 'string' ? { name: p } : p;
    return { name: o.name ?? `P${i}`, color: o.color ?? PLAYER_COLORS[i].id, avatar: o.avatar ?? i, isBot: o.isBot ?? true, difficulty: o.difficulty };
  });
}

export class Game {
  /**
   * options:
   *   players         number (2-4) or list of names / { name, color, avatar, isBot, difficulty }
   *   seed            map + rng seed (default 1)
   *   startingPlayer  default 0
   *   board           explicit board ({ hexes, harbors }) instead of a generated one
   *   winPoints       default 10
   *   invariants      check invariants after every act (default true)
   *   state           start from an existing full state instead of creating one
   */
  constructor({ players = 4, seed = 1, startingPlayer = 0, board, winPoints, invariants = true, state } = {}) {
    this.seed = seed;
    this.rng = scriptedRng(seed);
    this.invariants = invariants;
    this.history = [];
    this.events = [];
    this.lastEvents = [];
    this.memos = [];
    this.clock = 0;
    this.state = state
      ? clone(state)
      : createGame({ players: playerList(players), seed, board, startingPlayer, rng: this.rng, winPoints });
    this._steps = [];
    this._start = null;
    this._sealed = null;
  }

  static fromState(state, opts = {}) {
    return new Game({ ...opts, state });
  }

  /** Independent copy (state, history and rng position are not shared). */
  clone() {
    const g = new Game({ state: this.state, seed: this.seed, invariants: this.invariants });
    g.history = clone(this.history);
    g._steps = clone(this._steps);
    g._start = this._start && clone(this._start);
    g._sealed = this._sealed;
    g.rng.reseed(this.seed + this.history.length * 7919);
    return g;
  }

  // -------------------------------------------------------------------------
  // Builders: edit the state directly (no rule checks beyond basic sanity)
  // -------------------------------------------------------------------------

  _player(p) {
    if (!Number.isInteger(p) || p < 0 || p >= this.state.players.length) throw new HarnessError(`No player ${p}`);
    return this.state.players[p];
  }

  /** Put a settlement on a vertex. opts.force skips the distance-rule check. */
  withSettlement(p, vertex, { force = false } = {}) {
    this._player(p);
    const v = vertexId(vertex);
    if (this.state.buildings[v]) throw new HarnessError(`Vertex ${v} already has a building`);
    if (!force && !vertexFree(this.state, v)) throw new HarnessError(`Vertex ${v} breaks the distance rule`);
    this.state.buildings[v] = { owner: p, type: 'settlement' };
    return this._refreshAwards();
  }

  withSettlements(p, vertices) {
    for (const v of vertices) this.withSettlement(p, v);
    return this;
  }

  /** Put a city on a vertex (upgrading p's settlement there, or placing it fresh). */
  withCity(p, vertex) {
    this._player(p);
    const v = vertexId(vertex);
    const b = this.state.buildings[v];
    if (b && b.owner !== p) throw new HarnessError(`Vertex ${v} belongs to player ${b.owner}`);
    if (!b && !vertexFree(this.state, v)) throw new HarnessError(`Vertex ${v} breaks the distance rule`);
    this.state.buildings[v] = { owner: p, type: 'city' };
    return this._refreshAwards();
  }

  withRoad(p, edge) {
    this._player(p);
    const e = edgeId(edge);
    if (this.state.roads[e] != null) throw new HarnessError(`Edge ${e} already has a road`);
    this.state.roads[e] = p;
    return this._refreshAwards();
  }

  withRoads(p, edges) {
    for (const e of edges) this.withRoad(p, e);
    return this;
  }

  /** Lay a simple chain of `length` roads for p starting at vertex `from` (see pathFrom). */
  withRoadPath(p, from, length, { avoid = [] } = {}) {
    const taken = Object.keys(this.state.roads).map(Number);
    const blockedVerts = Object.entries(this.state.buildings).filter(([, b]) => b.owner !== p).map(([v]) => Number(v));
    const { edges } = pathFrom(from, length, { avoid: [...avoid, ...blockedVerts], avoidEdges: taken });
    return this.withRoads(p, edges);
  }

  /** Set p's hand exactly, moving cards to or from the bank. */
  withHand(p, hand) {
    const pl = this._player(p);
    const want = { ...emptyHand(), ...hand };
    for (const r of RESOURCES) {
      if (!Number.isInteger(want[r]) || want[r] < 0) throw new HarnessError(`Bad ${r} count ${want[r]}`);
      const delta = want[r] - pl.hand[r];
      if (delta > this.state.bank[r]) throw new HarnessError(`The bank has only ${this.state.bank[r]} ${r}; cannot give player ${p} ${want[r]}`);
    }
    for (const r of RESOURCES) {
      this.state.bank[r] -= want[r] - pl.hand[r];
      pl.hand[r] = want[r];
    }
    return this;
  }

  /** Add cards to p's hand from the bank. */
  addCards(p, cards) {
    const pl = this._player(p);
    const sum = { ...pl.hand };
    for (const [r, n] of Object.entries(cards)) {
      if (!RESOURCES.includes(r)) throw new HarnessError(`Unknown resource ${r}`);
      sum[r] += n;
    }
    return this.withHand(p, sum);
  }

  /** Set the bank's count of a resource by moving the difference to/from player `from` (default the last player). */
  withBank(counts, from = this.state.players.length - 1) {
    const pl = this._player(from);
    for (const [r, n] of Object.entries(counts)) {
      if (!RESOURCES.includes(r)) throw new HarnessError(`Unknown resource ${r}`);
      const delta = this.state.bank[r] - n;
      if (pl.hand[r] + delta < 0) throw new HarnessError(`Player ${from} cannot return ${-delta} ${r} to the bank`);
      pl.hand[r] += delta;
      this.state.bank[r] = n;
    }
    return this;
  }

  /**
   * Give p a development card, taken out of the deck.
   * playable (default true): bought on an earlier turn; false = bought this turn.
   */
  withDev(p, type, { playable = true } = {}) {
    const pl = this._player(p);
    if (!DEV_INFO[type]) throw new HarnessError(`Unknown development card ${type}`);
    const i = this.state.devDeck.lastIndexOf(type);
    if (i < 0) throw new HarnessError(`No ${type} left in the deck`);
    this.state.devDeck.splice(i, 1);
    pl.dev.push({ type, turn: playable ? this.state.turnNumber - 1 : this.state.turnNumber });
    return this;
  }

  /** Reorder the deck so `types` are drawn next, in order. */
  withDeckTop(types) {
    const deck = this.state.devDeck;
    const top = [];
    for (const t of types) {
      const i = deck.lastIndexOf(t);
      if (i < 0) throw new HarnessError(`No ${t} left in the deck`);
      deck.splice(i, 1);
      top.push(t);
    }
    deck.push(...top.reverse()); // buyDev pops from the end
    return this;
  }

  /** Remove all but `n` cards from the deck (removed cards are gone for good). */
  withDeckSize(n) {
    this.state.devDeck.splice(0, Math.max(0, this.state.devDeck.length - n));
    return this;
  }

  /** Set played-knight count (knights come out of the deck) and refresh the army award. */
  withKnights(p, n) {
    const pl = this._player(p);
    if (!Number.isInteger(n) || n < 0) throw new HarnessError(`Bad knight count ${n}`);
    const delta = n - pl.knights;
    for (let k = 0; k < delta; k++) {
      const i = this.state.devDeck.lastIndexOf('knight');
      if (i < 0) throw new HarnessError('No knights left in the deck');
      this.state.devDeck.splice(i, 1);
    }
    for (let k = 0; k < -delta; k++) this.state.devDeck.unshift('knight');
    pl.knights = n;
    return this._refreshAwards();
  }

  withRaider(hex) {
    this.state.raider = hexId(hex);
    return this;
  }

  /** Change a tile. Moving the desert does not move the raider; use withRaider. */
  withTile(hex, { terrain, number }) {
    const t = this.state.board.hexes[hexId(hex)];
    if (terrain !== undefined) {
      if (!TERRAIN[terrain]) throw new HarnessError(`Unknown terrain ${terrain}`);
      t.terrain = terrain;
    }
    if (number !== undefined) t.number = number;
    return this;
  }

  /** Change harbor `index` (0-8) to a type ('any' or a resource). */
  withHarbor(index, type) {
    const h = this.state.board.harbors[index];
    if (!h) throw new HarnessError(`No harbor ${index}`);
    if (type !== 'any' && !RESOURCES.includes(type)) throw new HarnessError(`Bad harbor type ${type}`);
    h.type = type;
    return this;
  }

  withWinPoints(n) {
    this.state.winPoints = n;
    return this;
  }

  /**
   * Skip (the rest of) setup and enter the play phase.
   * sub: 'roll' (default) or 'main'; turn: turn number (default max(1, current)).
   * Setup placements already made are kept; no starting resources are handed out.
   */
  startPlay({ current = 0, sub = 'roll', turn } = {}) {
    const s = this.state;
    this._player(current);
    if (!['roll', 'main'].includes(sub)) throw new HarnessError(`startPlay sub must be roll or main, not ${sub}`);
    const oldTurn = s.turnNumber;
    s.phase = 'play';
    s.sub = sub;
    s.current = current;
    s.turnNumber = turn ?? Math.max(1, s.turnNumber);
    s.setupIndex = s.setupOrder.length;
    s.lastSetupVertex = null;
    s.devPlayed = false;
    s.discards = {};
    s.freeRoads = 0;
    s.afterRaider = null;
    // keep "bought this turn" cards unplayable and everything else playable
    for (const pl of s.players) for (const d of pl.dev) d.turn = d.turn >= oldTurn ? s.turnNumber : s.turnNumber - 1;
    return this._refreshAwards();
  }

  /** Let bots play the setup phase (deterministically, seeded from the game seed). */
  autoSetup() {
    if (this.state.phase !== 'setup') throw new HarnessError('autoSetup: the game is not in setup');
    this.runBots({ until: (g) => g.state.phase !== 'setup' });
    return this;
  }

  _refreshAwards() {
    const s = this.state;
    const lengths = s.players.map((_, i) => longestRoadFor(s, i));
    s.roadLengths = lengths;
    const h = s.longestRoad;
    const others = (x) => Math.max(0, ...lengths.filter((_, i) => i !== x));
    if (h == null || lengths[h] < LONGEST_ROAD_MIN || lengths[h] < others(h)) {
      const max = Math.max(...lengths);
      const leaders = lengths.filter((l) => l === max).length;
      s.longestRoad = max >= LONGEST_ROAD_MIN && leaders === 1 ? lengths.indexOf(max) : null;
    }
    const k = s.players.map((p) => p.knights);
    const a = s.largestArmy;
    if (a == null || k[a] < LARGEST_ARMY_MIN || k.some((x, i) => i !== a && x > k[a])) {
      const max = Math.max(...k);
      s.largestArmy = max >= LARGEST_ARMY_MIN && k.filter((x) => x === max).length === 1 ? k.indexOf(max) : null;
    }
    return this;
  }

  /** Arbitrary edit: fn(state). Awards are refreshed afterwards. */
  mutate(fn) {
    fn(this.state);
    return this._refreshAwards();
  }

  // -------------------------------------------------------------------------
  // Acting through the rules
  // -------------------------------------------------------------------------

  /**
   * Apply an action for player p through applyAction.
   * action: object or bare type string; vertex/edge/hex fields may use refs.
   * opts.dice:  sum (2-12) or [a, b] to force a roll
   * opts.steal: resource the steal (from moveRaider or steal) must take
   * opts.rng:   raw values to queue before the action
   * opts.raw:   send the action exactly as given (no ref resolution), e.g. to test bad input
   * Returns the events the action produced. Throws RuleError (with context) if illegal.
   */
  act(p, action, opts = {}) {
    const a = opts.raw ? action : normalizeAction(action);
    if (p == null) p = this.state.current;
    this._checkpoint();
    this.rng.clear();
    if (opts.rng) this.rng.push(...opts.rng);
    if (opts.dice != null) {
      if (a.type !== 'roll') throw new HarnessError(`dice given for a ${a.type} action`);
      this.rng.dice(opts.dice);
    }
    if (opts.steal) this._queueSteal(p, a, opts.steal);
    this.rng.record();
    let next;
    try {
      next = applyAction(this.state, p, a, this.rng);
    } catch (e) {
      this.rng.stop();
      this.rng.clear();
      if (e instanceof RuleError) {
        e.ruleMessage = e.message;
        e.message = `${e.message}\n  action: ${actionText(p, a)}\n  state: ${this.state.phase}/${this.state.sub}, current p${this.state.current}, turn ${this.state.turnNumber}`;
      }
      throw e;
    }
    const draws = this.rng.stop();
    if (this.rng.pending()) {
      const left = this.rng.pending();
      this.rng.clear();
      throw new HarnessError(`${actionText(p, a)} left ${left} forced rng value(s) unused (dice/steal option did not apply?)`);
    }
    this.state = next;
    this.lastEvents = next.events;
    this.events.push(...next.events);
    this.history.push({ p, action: a });
    this._steps.push({ p, action: a, draws });
    this._sealed = JSON.stringify(next);
    if (this.invariants) assertSound(next, actionText(p, a));
    return next.events;
  }

  /** act() for the current player. */
  do(action, opts) {
    return this.act(this.state.current, action, opts);
  }

  /**
   * Assert that an action is rejected. match: substring (case-insensitive) or RegExp.
   * The state is left untouched. Returns the rule's error message.
   */
  fails(p, action, match, { raw = false } = {}) {
    const a = raw ? action : normalizeAction(action);
    if (p == null) p = this.state.current;
    try {
      applyAction(this.state, p, a, () => 0.5);
    } catch (e) {
      if (!(e instanceof RuleError)) throw e;
      if (match != null) {
        const ok = match instanceof RegExp ? match.test(e.message) : e.message.toLowerCase().includes(String(match).toLowerCase());
        if (!ok) throw new HarnessError(`${actionText(p, a)} failed with "${e.message}", expected ${match}`);
      }
      return e.message;
    }
    throw new HarnessError(`Expected ${actionText(p, a)} to be rejected, but it is legal (${this.state.phase}/${this.state.sub})`);
  }

  /** True if the action would be accepted (state untouched). */
  can(p, action, { raw = false } = {}) {
    try {
      applyAction(this.state, p ?? this.state.current, raw ? action : normalizeAction(action), () => 0.5);
      return true;
    } catch (e) {
      if (e instanceof RuleError) return false;
      throw e;
    }
  }

  _queueSteal(p, a, resource) {
    const s = this.state;
    let target;
    if (a.type === 'steal') target = a.target;
    else if (a.type === 'moveRaider') {
      const t = stealTargets(s, p, a.hex);
      if (t.length !== 1) throw new HarnessError(`steal option on moveRaider needs exactly one target at hex ${a.hex}, found [${t}]; use a steal action`);
      target = t[0];
    } else throw new HarnessError(`steal option given for a ${a.type} action`);
    const hand = s.players[target]?.hand;
    if (!hand) throw new HarnessError(`No player ${target}`);
    this.rng.push(stealValue(hand, resource));
  }

  // Convenience wrappers for the current player
  roll(dice, opts = {}) {
    return this.do('roll', { ...opts, dice });
  }

  endTurn() {
    return this.do('endTurn');
  }

  moveRaider(hex, { steal } = {}) {
    return this.do({ type: 'moveRaider', hex }, { steal });
  }

  steal(target, { resource } = {}) {
    return this.do({ type: 'steal', target }, { steal: resource });
  }

  discard(p, resources) {
    return this.act(p, { type: 'discard', resources });
  }

  playDev(card, params = {}) {
    return this.do({ type: 'playDev', card, ...params });
  }

  /** Offer a trade, have `partner` accept it, and confirm. */
  trade(give, want, partner) {
    this.do({ type: 'offerTrade', give, want });
    const id = this.state.trade.id;
    this.act(partner, { type: 'respondTrade', id, accept: true });
    return this.do({ type: 'confirmTrade', id, with: partner });
  }

  /** Finish the current player's turn: roll `dice` (default 12) if still to roll, then end the turn. */
  pass(dice = 12) {
    if (this.state.sub === 'roll') this.roll(dice);
    if (this.state.sub === 'main') this.endTurn();
    return this;
  }

  // -------------------------------------------------------------------------
  // Bots
  // -------------------------------------------------------------------------

  _memo(p) {
    if (!this.memos[p]) {
      const rng = makeRng((this.seed * 31 + p * 977 + 13) >>> 0);
      this.memos[p] = { rng, now: () => this.clock };
    }
    return this.memos[p];
  }

  /** The bot's next action for p, or null. */
  botMove(p) {
    return botAction(this.state, p, this._memo(p));
  }

  /**
   * Let bots act until a condition holds.
   *   seats:    which players the bots control (default all)
   *   until:    (game) => boolean, checked before every step
   *   maxSteps: safety limit (default 20000)
   *   decline:  non-bot seats automatically decline trade offers (default false)
   * Stops when the game ends or a non-bot seat must act.
   * Returns { steps, reason: 'until' | 'ended' | 'waiting' | 'maxSteps', waitingFor }.
   */
  runBots({ seats, until, maxSteps = 20000, decline = false } = {}) {
    const n = this.state.players.length;
    const bots = new Set(seats ?? Array.from({ length: n }, (_, i) => i));
    let steps = 0;
    let idle = 0;
    for (;;) {
      if (until && until(this)) return { steps, reason: 'until' };
      if (this.state.phase === 'ended') return { steps, reason: 'ended' };
      if (steps >= maxSteps) return { steps, reason: 'maxSteps' };
      const t = this.state.trade;
      if (decline && t) {
        const p = this.pending().find((i) => !bots.has(i) && i !== t.from);
        if (p != null) {
          this.act(p, { type: 'respondTrade', id: t.id, accept: false });
          continue;
        }
      }
      let acted = false;
      for (let p = 0; p < n && !acted; p++) {
        if (!bots.has(p)) continue;
        const a = this.botMove(p);
        if (!a) continue;
        try {
          this.act(p, a);
        } catch (e) {
          if (e instanceof RuleError) e.message = `bot p${p} proposed an illegal move: ${e.message}`;
          throw e;
        }
        acted = true;
      }
      if (acted) {
        steps++;
        idle = 0;
        this.clock += 1000;
        continue;
      }
      const waitingFor = this.pending().filter((p) => !bots.has(p));
      if (waitingFor.length || idle > 2) return { steps, reason: 'waiting', waitingFor };
      this.clock += 10000; // a bot waiting on its trade offer: let time pass
      idle++;
    }
  }

  /** Bots play every seat until the game ends. */
  playToEnd(maxSteps = 20000) {
    const r = this.runBots({ maxSteps });
    if (r.reason !== 'ended') throw new HarnessError(`Game did not end: ${r.reason} after ${r.steps} steps\n${this.summary()}`);
    return this;
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  get current() {
    return this.state.current;
  }

  /** Players expected to act now (discarders, the current player, trade responders). */
  pending() {
    const s = this.state;
    if (s.phase === 'ended') return [];
    if (s.sub === 'discard' && s.phase === 'play') return Object.keys(s.discards).map(Number);
    const out = [s.current];
    if (s.trade) s.players.forEach((_, i) => { if (i !== s.trade.from && s.trade.responses[i] == null) out.push(i); });
    return out;
  }

  vp(p) {
    return totalVP(this.state, p);
  }

  handOf(p) {
    return { ...this._player(p).hand };
  }

  cards(p) {
    return handTotal(this._player(p).hand);
  }

  legal(p = this.state.current, opts) {
    return legalActions(this.state, p, opts);
  }

  /** The redacted state player p would receive (-1 = spectator). */
  view(p) {
    return redactFor(this.state, p);
  }

  summary() {
    return stateText(this.state);
  }

  board(opts) {
    return boardText(this.state, opts);
  }

  log(last = 10) {
    return logText(this.state, last);
  }

  /** Flat, JSON-friendly snapshot used by scenario expectations. */
  probe() {
    const s = this.state;
    const players = s.players.map((pl, i) => {
      const settlements = [], cities = [];
      for (const [v, b] of Object.entries(s.buildings)) if (b.owner === i) (b.type === 'city' ? cities : settlements).push(Number(v));
      return {
        name: pl.name,
        openToTrades: pl.openToTrades,
        hand: { ...pl.hand },
        cards: handTotal(pl.hand),
        dev: pl.dev.map((d) => d.type),
        devCount: pl.dev.length,
        playable: playableDev(s, i),
        knights: pl.knights,
        vp: totalVP(s, i),
        publicVP: publicVP(s, i),
        piecesLeft: piecesLeft(s, i),
        ratios: tradeRatios(s, i),
        roadLength: s.roadLengths[i],
        settlements,
        cities,
        roads: Object.entries(s.roads).filter(([, o]) => o === i).map(([e]) => Number(e)),
      };
    });
    return {
      phase: s.phase,
      sub: s.sub,
      current: s.current,
      turn: s.turnNumber,
      dice: s.dice,
      diceSum: s.dice ? s.dice[0] + s.dice[1] : null,
      raider: s.raider,
      winner: s.winner,
      winPoints: s.winPoints,
      discards: { ...s.discards },
      freeRoads: s.freeRoads,
      devPlayed: s.devPlayed,
      trade: s.trade && clone(s.trade),
      bank: { ...s.bank },
      deck: s.devDeck.length,
      longestRoad: s.longestRoad,
      largestArmy: s.largestArmy,
      roadLengths: s.roadLengths.slice(),
      buildings: clone(s.buildings),
      roads: clone(s.roads),
      players,
      vp: players.map((p) => p.vp),
      hand: players.map((p) => p.hand),
      cards: players.map((p) => p.cards),
      events: clone(this.lastEvents),
      eventTypes: this.lastEvents.map((e) => e.type),
      log: this.log(10),
      steps: this.history.length,
    };
  }

  // -------------------------------------------------------------------------
  // Traces
  // -------------------------------------------------------------------------

  // Before an action: capture the state if it was built or edited since the last action.
  _checkpoint() {
    const now = JSON.stringify(this.state);
    if (this._start == null) this._start = JSON.parse(now);
    else if (now !== this._sealed) this._steps.push({ state: JSON.parse(now) });
    this._sealed = now;
  }

  /** Replayable record of everything applied so far. */
  trace() {
    return {
      kind: 'freehold-trace',
      version: 1,
      seed: this.seed,
      start: this._start ? clone(this._start) : clone(this.state),
      steps: clone(this._steps),
      final: this.state.seq,
    };
  }

  /**
   * Rebuild a game from a trace. Each step reuses the exact rng draws recorded.
   * opts.upTo: stop after that many action steps. Returns the Game.
   */
  static replay(trace, { upTo = Infinity, invariants = true } = {}) {
    if (trace?.kind !== 'freehold-trace') throw new HarnessError('Not a freehold trace');
    const g = new Game({ state: trace.start, seed: trace.seed, invariants });
    let acts = 0;
    for (const step of trace.steps) {
      if (step.state) {
        g.state = clone(step.state);
        continue;
      }
      if (acts >= upTo) break;
      g.act(step.p, step.action, { rng: step.draws });
      acts++;
    }
    return g;
  }
}
