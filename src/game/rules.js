// FREEHOLD rules engine. Pure & deterministic given an rng; state is plain JSON.
import {
  RESOURCES, TERRAIN, COSTS, PIECE_LIMITS, BANK_PER_RESOURCE, DEV_DECK, DEV_INFO, isVPCard,
  WIN_POINTS, LONGEST_ROAD_MIN, LARGEST_ARMY_MIN, RESOURCE_INFO, emptyHand, handTotal, botLevel,
} from './constants.js';
import { GEO, generateMap, vertexHarbors, shuffle } from './board.js';

export class RuleError extends Error {}

function fail(msg) {
  throw new RuleError(msg);
}

const clone = (o) => JSON.parse(JSON.stringify(o));

// ---------------------------------------------------------------------------
// Game creation
// ---------------------------------------------------------------------------

export function createGame({ players, seed, board, startingPlayer, rng = Math.random, winPoints = WIN_POINTS }) {
  if (!players || players.length < 2 || players.length > 4) fail('A game needs 2 to 4 players');
  const map = board || generateMap(seed);
  const desert = map.hexes.findIndex((h) => h.terrain === 'desert');
  const n = players.length;
  const start = startingPlayer ?? Math.floor(rng() * n);
  const order = [];
  for (let i = 0; i < n; i++) order.push((start + i) % n);
  for (let i = n - 1; i >= 0; i--) order.push((start + i) % n);
  const bank = {};
  for (const r of RESOURCES) bank[r] = BANK_PER_RESOURCE;

  return {
    v: 1,
    board: map,
    winPoints,
    players: players.map((p) => ({
      name: p.name,
      color: p.color,
      avatar: p.avatar,
      isBot: !!p.isBot,
      ...(p.isBot && { difficulty: botLevel(p.difficulty).level }),
      openToTrades: true,
      hand: emptyHand(),
      dev: [],
      knights: 0,
    })),
    buildings: {},
    roads: {},
    raider: desert,
    bank,
    devDeck: shuffle(DEV_DECK, rng),
    phase: 'setup',
    sub: 'setupSettlement',
    current: order[0],
    turnNumber: 0,
    setupOrder: order,
    setupIndex: 0,
    lastSetupVertex: null,
    dice: null,
    devPlayed: false,
    afterRaider: null,
    discards: {},
    freeRoads: 0,
    trade: null,
    tradeSeq: 0,
    largestArmy: null,
    longestRoad: null,
    roadLengths: players.map(() => 0),
    winner: null,
    log: [],
    seq: 0,
    events: [],
  };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function piecesUsed(state, p) {
  let settlement = 0, city = 0, road = 0;
  for (const b of Object.values(state.buildings)) {
    if (b.owner !== p) continue;
    if (b.type === 'settlement') settlement++;
    else city++;
  }
  for (const o of Object.values(state.roads)) if (o === p) road++;
  return { settlement, city, road };
}

export function piecesLeft(state, p) {
  const u = piecesUsed(state, p);
  return {
    settlement: PIECE_LIMITS.settlement - u.settlement,
    city: PIECE_LIMITS.city - u.city,
    road: PIECE_LIMITS.road - u.road,
  };
}

export function publicVP(state, p) {
  const u = piecesUsed(state, p);
  let vp = u.settlement + u.city * 2;
  if (state.largestArmy === p) vp += 2;
  if (state.longestRoad === p) vp += 2;
  return vp;
}

export function hiddenVP(state, p) {
  const pl = state.players[p];
  if (pl.vpCards != null) return pl.vpCards; // redacted view
  return pl.dev.filter((d) => isVPCard(d.type)).length;
}

export function totalVP(state, p) {
  return publicVP(state, p) + hiddenVP(state, p);
}

export function canAfford(hand, cost) {
  return Object.entries(cost).every(([r, n]) => hand[r] >= n);
}

function pay(state, p, cost) {
  const hand = state.players[p].hand;
  for (const [r, n] of Object.entries(cost)) {
    hand[r] -= n;
    state.bank[r] += n;
  }
}

export function vertexFree(state, vid) {
  if (state.buildings[vid]) return false;
  return GEO.vertices[vid].neighbors.every((n) => !state.buildings[n]);
}

function playerTouchesVertexByRoad(state, p, vid) {
  return GEO.vertices[vid].edges.some((e) => state.roads[e] === p);
}

// Ids arrive over the network: only exact integers in range are valid (a string
// "5" would be stored as a key but never match numeric comparisons later on).
const validId = (id, count) => Number.isInteger(id) && id >= 0 && id < count;

export function canPlaceSettlement(state, p, vid, setup = false) {
  if (!validId(vid, GEO.vertices.length)) return false;
  if (!vertexFree(state, vid)) return false;
  if (setup) return true;
  return playerTouchesVertexByRoad(state, p, vid);
}

export function canPlaceRoad(state, p, eid, setupVertex = null) {
  if (!validId(eid, GEO.edges.length)) return false;
  if (state.roads[eid] != null) return false;
  const e = GEO.edges[eid];
  if (setupVertex != null) return e.a === setupVertex || e.b === setupVertex;
  for (const v of [e.a, e.b]) {
    const b = state.buildings[v];
    if (b && b.owner === p) return true;
    if (b && b.owner !== p) continue; // blocked by opponent building
    if (GEO.vertices[v].edges.some((o) => o !== eid && state.roads[o] === p)) return true;
  }
  return false;
}

export function validSettlementSpots(state, p, setup = false) {
  const out = [];
  for (const v of GEO.vertices) if (canPlaceSettlement(state, p, v.id, setup)) out.push(v.id);
  return out;
}

export function validRoadSpots(state, p) {
  const out = [];
  const sv = state.sub === 'setupRoad' ? state.lastSetupVertex : null;
  for (const e of GEO.edges) if (canPlaceRoad(state, p, e.id, sv)) out.push(e.id);
  return out;
}

export function validCitySpots(state, p) {
  return Object.entries(state.buildings)
    .filter(([, b]) => b.owner === p && b.type === 'settlement')
    .map(([v]) => Number(v));
}

export function validRaiderHexes(state) {
  return GEO.hexes.map((h) => h.id).filter((id) => id !== state.raider);
}

export function stealTargets(state, p, hex = state.raider) {
  const set = new Set();
  for (const vid of GEO.hexes[hex].vertices) {
    const b = state.buildings[vid];
    if (b && b.owner !== p && handCount(state, b.owner) > 0) set.add(b.owner);
  }
  return [...set].sort((a, b) => a - b);
}

export function handCount(state, p) {
  const pl = state.players[p];
  if (pl.hand == null) return pl.handCount || 0;
  return handTotal(pl.hand);
}

export function hasTradePartner(state, p) {
  return state.players.some((pl, i) => i !== p && pl.openToTrades !== false);
}

export function tradeRatios(state, p) {
  const ratios = {};
  for (const r of RESOURCES) ratios[r] = 4;
  const vh = vertexHarbors(state.board);
  for (const [vid, b] of Object.entries(state.buildings)) {
    if (b.owner !== p) continue;
    const t = vh[vid];
    if (!t) continue;
    if (t === 'any') {
      for (const r of RESOURCES) ratios[r] = Math.min(ratios[r], 3);
    } else ratios[t] = 2;
  }
  return ratios;
}

// Road Building does nothing without a road piece and an open edge, so it
// cannot be played then (the card would be used up for nothing).
export function canBuildFreeRoad(state, p) {
  return piecesLeft(state, p).road > 0 && validRoadSpots(state, p).length > 0;
}

export function playableDev(state, p) {
  const pl = state.players[p];
  if (state.phase !== 'play' || state.current !== p || state.devPlayed) return [];
  if (state.sub !== 'roll' && state.sub !== 'main') return [];
  const types = new Set();
  for (const d of pl.dev) {
    if (!isVPCard(d.type) && d.turn < state.turnNumber) types.add(d.type);
  }
  if (types.has('roadBuilding') && !canBuildFreeRoad(state, p)) types.delete('roadBuilding');
  return [...types];
}

// Longest continuous trail of a player's roads (opponent buildings break it).
export function longestRoadFor(state, p) {
  const owned = [];
  for (const [eid, o] of Object.entries(state.roads)) if (o === p) owned.push(Number(eid));
  if (!owned.length) return 0;
  const ownedSet = new Set(owned);
  const used = new Set();
  let best = 0;
  const blocked = (v) => {
    const b = state.buildings[v];
    return b && b.owner !== p;
  };
  function dfs(v, len) {
    if (len > best) best = len;
    if (len > 0 && blocked(v)) return;
    for (const eid of GEO.vertices[v].edges) {
      if (!ownedSet.has(eid) || used.has(eid)) continue;
      const e = GEO.edges[eid];
      const next = e.a === v ? e.b : e.a;
      used.add(eid);
      dfs(next, len + 1);
      used.delete(eid);
    }
  }
  const starts = new Set();
  for (const eid of owned) {
    starts.add(GEO.edges[eid].a);
    starts.add(GEO.edges[eid].b);
  }
  for (const v of starts) dfs(v, 0);
  return best;
}

function updateLongestRoad(state) {
  const n = state.players.length;
  const lengths = [];
  for (let i = 0; i < n; i++) lengths.push(longestRoadFor(state, i));
  state.roadLengths = lengths;
  const holder = state.longestRoad;
  const before = holder;
  if (holder != null) {
    const others = Math.max(0, ...lengths.filter((_, i) => i !== holder));
    if (lengths[holder] >= LONGEST_ROAD_MIN && lengths[holder] >= others) return; // keeps it
    state.longestRoad = null;
  }
  const max = Math.max(...lengths);
  if (max >= LONGEST_ROAD_MIN) {
    const leaders = lengths.map((l, i) => (l === max ? i : -1)).filter((i) => i >= 0);
    if (leaders.length === 1) state.longestRoad = leaders[0];
  }
  if (state.longestRoad !== before) {
    if (state.longestRoad != null) {
      log(state, `${nm(state, state.longestRoad)} now holds the Grand Road (${lengths[state.longestRoad]} segments).`);
      ev(state, { type: 'award', award: 'road', player: state.longestRoad });
    } else log(state, `Nobody holds the Grand Road now.`);
  }
}

function updateLargestArmy(state, p) {
  const k = state.players[p].knights;
  if (k < LARGEST_ARMY_MIN) return;
  const holder = state.largestArmy;
  if (holder === p) return;
  if (holder == null || k > state.players[holder].knights) {
    state.largestArmy = p;
    log(state, `${nm(state, p)} commands the Mightiest Guard (${k} knights).`);
    ev(state, { type: 'award', award: 'army', player: p });
  }
}

// ---------------------------------------------------------------------------
// Helpers for logging/events
// ---------------------------------------------------------------------------

function nm(state, p) {
  return `{p${p}}`;
}

function resList(h) {
  return RESOURCES.filter((r) => h[r] > 0)
    .map((r) => `${h[r]} ${RESOURCE_INFO[r].name}`)
    .join(', ');
}

function log(state, msg) {
  state.log.push(msg);
  if (state.log.length > 200) state.log.splice(0, state.log.length - 200);
}

function ev(state, e) {
  state.events.push(e);
}

function checkWin(state) {
  if (state.phase !== 'play') return;
  const p = state.current;
  if (totalVP(state, p) >= state.winPoints) {
    state.phase = 'ended';
    state.winner = p;
    state.trade = null;
    log(state, `🏆 ${nm(state, p)} wins with ${totalVP(state, p)} victory points!`);
    ev(state, { type: 'win', player: p });
  }
}

function giveFromBank(state, p, r, n) {
  const take = Math.min(n, state.bank[r]);
  state.bank[r] -= take;
  state.players[p].hand[r] += take;
  return take;
}

function produce(state, roll) {
  const demand = {}; // r -> {p: n}
  for (const h of GEO.hexes) {
    const tile = state.board.hexes[h.id];
    if (tile.number !== roll || h.id === state.raider) continue;
    const r = TERRAIN[tile.terrain].resource;
    if (!r) continue;
    for (const vid of h.vertices) {
      const b = state.buildings[vid];
      if (!b) continue;
      demand[r] = demand[r] || {};
      demand[r][b.owner] = (demand[r][b.owner] || 0) + (b.type === 'city' ? 2 : 1);
    }
  }
  const gains = state.players.map(() => emptyHand());
  for (const r of RESOURCES) {
    const d = demand[r];
    if (!d) continue;
    const total = Object.values(d).reduce((a, b) => a + b, 0);
    const recipients = Object.keys(d);
    if (total > state.bank[r]) {
      if (recipients.length > 1) {
        log(state, `The bank is short on ${RESOURCE_INFO[r].name} — nobody receives any.`);
        continue;
      }
    }
    for (const [p, n] of Object.entries(d)) gains[p][r] += giveFromBank(state, Number(p), r, n);
  }
  let any = false;
  gains.forEach((g, p) => {
    if (handTotal(g) > 0) {
      any = true;
      log(state, `${nm(state, p)} collects ${resList(g)}.`);
    }
  });
  if (!any) log(state, `No one produces anything.`);
  ev(state, { type: 'produce', roll, gains });
}

function startTurn(state, p) {
  state.current = p;
  state.turnNumber += 1;
  state.sub = 'roll';
  state.dice = null;
  state.devPlayed = false;
  state.trade = null;
  state.freeRoads = 0;
  ev(state, { type: 'turn', player: p });
  checkWin(state); // a player can only win on their own turn
}

// ---------------------------------------------------------------------------
// Action application
// ---------------------------------------------------------------------------

function requireTurn(state, p) {
  if (state.phase === 'ended') fail('The game is over');
  if (state.current !== p) fail("It's not your turn");
}

function requireSub(state, ...subs) {
  if (!subs.includes(state.sub)) fail('You cannot do that right now');
}

function validRes(r) {
  if (!RESOURCES.includes(r)) fail('Unknown resource');
}

function validHand(h) {
  if (!h || typeof h !== 'object') fail('Invalid resources');
  const out = emptyHand();
  for (const [r, n] of Object.entries(h)) {
    validRes(r);
    if (!Number.isInteger(n) || n < 0) fail('Invalid amount');
    out[r] = n;
  }
  return out;
}

function hasHand(hand, need) {
  return RESOURCES.every((r) => hand[r] >= (need[r] || 0));
}

// Terms are always from the perspective of the player proposing them.
// Checking the recipient's hand here would let a player probe hidden cards.
function tradeTerms(state, p, a) {
  const give = validHand(a.give);
  const want = validHand(a.want);
  if (!handTotal(give) || !handTotal(want)) fail('A trade needs cards on both sides');
  if (RESOURCES.some((r) => give[r] && want[r])) fail('You cannot give and ask for the same resource');
  if (!hasHand(state.players[p].hand, give)) fail('You do not have those cards');
  if (RESOURCES.some((r) => want[r] > BANK_PER_RESOURCE)) fail('Invalid amount');
  return { give, want };
}

function openTrade(state, id) {
  if (state.phase !== 'play' || !state.trade || state.trade.id !== id) fail('That offer is no longer open');
  return state.trade;
}

function incomingTrade(state, p, id) {
  const t = openTrade(state, id);
  if (p === t.from) fail('You made this offer');
  if (state.players[p].openToTrades === false) fail('Turn on Open to trades to reply');
  return t;
}

function currentCounter(t, a) {
  const counter = Number.isInteger(a.with) && t.counters[a.with];
  if (!counter || counter.id !== a.counterId) fail('That counteroffer is no longer open');
  return counter;
}

export function rollDice(rng) {
  return [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
}

/**
 * Apply an action for player p. Returns a NEW state (input untouched).
 * Throws RuleError for illegal actions.
 */
export function applyAction(prev, p, action, rng = Math.random) {
  if (!action || typeof action.type !== 'string') fail('Invalid action');
  if (!Number.isInteger(p) || p < 0 || p >= prev.players.length) fail('Invalid player');
  const state = clone(prev);
  state.events = [];
  // own keys only: "constructor", "toString", "__proto__"... are not actions
  if (!Object.hasOwn(HANDLERS, action.type)) fail(`Unknown action ${action.type}`);
  HANDLERS[action.type](state, p, action, rng);
  pruneTrade(state);
  state.seq += 1;
  return state;
}

// Keep an open offer honourable after any action: drop replies from players who
// can no longer pay (e.g. after the offerer's Monopoly or steal), and withdraw the
// offer when the offerer no longer holds the offered cards (e.g. after a bank trade).
function pruneTrade(state) {
  const t = state.trade;
  if (!t) return;
  if (!hasHand(state.players[t.from].hand, t.give)) {
    state.trade = null;
    log(state, `${nm(state, t.from)}'s offer was withdrawn.`);
    ev(state, { type: 'offerWithdrawn', player: t.from });
    return;
  }
  for (const [o, r] of Object.entries(t.responses)) {
    const payment = r === 'accept' ? t.want : t.counters[o]?.give;
    if (payment && !hasHand(state.players[o].hand, payment)) {
      delete t.responses[o];
      delete t.counters[o];
    }
  }
}

const HANDLERS = {
  placeSettlement(state, p, a) {
    requireTurn(state, p);
    if (state.phase === 'setup') {
      requireSub(state, 'setupSettlement');
      if (!canPlaceSettlement(state, p, a.vertex, true)) fail('You cannot settle there');
      state.buildings[a.vertex] = { owner: p, type: 'settlement' };
      state.lastSetupVertex = a.vertex;
      state.sub = 'setupRoad';
      log(state, `${nm(state, p)} founded a settlement.`);
      ev(state, { type: 'build', what: 'settlement', player: p, vertex: a.vertex });
      const secondRound = state.setupIndex >= state.players.length;
      if (secondRound) {
        const gains = emptyHand();
        for (const hid of GEO.vertices[a.vertex].hexes) {
          const r = TERRAIN[state.board.hexes[hid].terrain].resource;
          if (r) gains[r] += giveFromBank(state, p, r, 1);
        }
        if (handTotal(gains)) log(state, `${nm(state, p)} receives ${resList(gains)}.`);
        const g = state.players.map(() => emptyHand());
        g[p] = gains;
        ev(state, { type: 'produce', roll: null, gains: g, vertex: a.vertex });
      }
      return;
    }
    requireSub(state, 'main');
    if (piecesLeft(state, p).settlement <= 0) fail('No settlements left in your supply');
    if (!canAfford(state.players[p].hand, COSTS.settlement)) fail('Not enough resources');
    if (!canPlaceSettlement(state, p, a.vertex)) fail('You cannot settle there');
    pay(state, p, COSTS.settlement);
    state.buildings[a.vertex] = { owner: p, type: 'settlement' };
    log(state, `${nm(state, p)} built a settlement.`);
    ev(state, { type: 'build', what: 'settlement', player: p, vertex: a.vertex });
    updateLongestRoad(state); // may cut an opponent's road
    checkWin(state);
  },

  placeRoad(state, p, a) {
    requireTurn(state, p);
    if (state.phase === 'setup') {
      requireSub(state, 'setupRoad');
      if (!canPlaceRoad(state, p, a.edge, state.lastSetupVertex)) fail('Your road must touch your new settlement');
      state.roads[a.edge] = p;
      ev(state, { type: 'build', what: 'road', player: p, edge: a.edge });
      updateLongestRoad(state);
      state.setupIndex += 1;
      state.lastSetupVertex = null;
      if (state.setupIndex >= state.setupOrder.length) {
        state.phase = 'play';
        log(state, `Setup complete. Let the game begin!`);
        startTurn(state, state.setupOrder[0]);
      } else {
        state.current = state.setupOrder[state.setupIndex];
        state.sub = 'setupSettlement';
      }
      return;
    }
    if (state.sub === 'roadBuilding') {
      if (!canPlaceRoad(state, p, a.edge)) fail('You cannot build a road there');
      if (piecesLeft(state, p).road <= 0) fail('No roads left in your supply');
      state.roads[a.edge] = p;
      state.freeRoads -= 1;
      ev(state, { type: 'build', what: 'road', player: p, edge: a.edge });
      updateLongestRoad(state);
      if (state.freeRoads <= 0 || piecesLeft(state, p).road <= 0 || validRoadSpots(state, p).length === 0) {
        state.freeRoads = 0;
        state.sub = state.afterRaider || 'main';
        state.afterRaider = null;
      }
      checkWin(state);
      return;
    }
    requireSub(state, 'main');
    if (piecesLeft(state, p).road <= 0) fail('No roads left in your supply');
    if (!canAfford(state.players[p].hand, COSTS.road)) fail('Not enough resources');
    if (!canPlaceRoad(state, p, a.edge)) fail('You cannot build a road there');
    pay(state, p, COSTS.road);
    state.roads[a.edge] = p;
    log(state, `${nm(state, p)} built a road.`);
    ev(state, { type: 'build', what: 'road', player: p, edge: a.edge });
    updateLongestRoad(state);
    checkWin(state);
  },

  placeCity(state, p, a) {
    requireTurn(state, p);
    requireSub(state, 'main');
    const b = validId(a.vertex, GEO.vertices.length) ? state.buildings[a.vertex] : null;
    if (!b || b.owner !== p || b.type !== 'settlement') fail('You can only upgrade your own settlement');
    if (piecesLeft(state, p).city <= 0) fail('No cities left in your supply');
    if (!canAfford(state.players[p].hand, COSTS.city)) fail('Not enough resources');
    pay(state, p, COSTS.city);
    b.type = 'city';
    log(state, `${nm(state, p)} raised a city.`);
    ev(state, { type: 'build', what: 'city', player: p, vertex: a.vertex });
    checkWin(state);
  },

  endRoadBuilding(state, p) {
    requireTurn(state, p);
    requireSub(state, 'roadBuilding');
    state.freeRoads = 0;
    state.sub = state.afterRaider || 'main';
    state.afterRaider = null;
  },

  roll(state, p, a, rng) {
    requireTurn(state, p);
    if (state.phase !== 'play') fail('Not yet');
    requireSub(state, 'roll');
    const dice = rollDice(rng);
    state.dice = dice;
    const sum = dice[0] + dice[1];
    log(state, `${nm(state, p)} rolled ${sum}.`);
    ev(state, { type: 'roll', player: p, dice });
    if (sum === 7) {
      const discards = {};
      state.players.forEach((pl, i) => {
        const n = handTotal(pl.hand);
        if (n > 7) discards[i] = Math.floor(n / 2);
      });
      state.discards = discards;
      state.afterRaider = 'main';
      if (Object.keys(discards).length) {
        state.sub = 'discard';
        log(state, `The Robber strikes! Players with more than 7 cards must discard half.`);
      } else {
        state.sub = 'moveRaider';
      }
      ev(state, { type: 'seven' });
      return;
    }
    produce(state, sum);
    state.sub = 'main';
  },

  discard(state, p, a) {
    if (state.phase !== 'play') fail('Not now');
    requireSub(state, 'discard');
    const need = state.discards[p];
    if (!need) fail('You do not need to discard');
    const h = validHand(a.resources);
    if (handTotal(h) !== need) fail(`You must discard exactly ${need} cards`);
    const hand = state.players[p].hand;
    if (!hasHand(hand, h)) fail('You do not have those cards');
    for (const r of RESOURCES) {
      hand[r] -= h[r];
      state.bank[r] += h[r];
    }
    delete state.discards[p];
    log(state, `${nm(state, p)} discarded ${need} cards.`);
    ev(state, { type: 'discard', player: p, count: need });
    if (Object.keys(state.discards).length === 0) state.sub = 'moveRaider';
  },

  moveRaider(state, p, a, rng) {
    requireTurn(state, p);
    requireSub(state, 'moveRaider');
    const hex = a.hex;
    if (!Number.isInteger(hex) || hex < 0 || hex >= GEO.hexes.length) fail('Invalid tile');
    if (hex === state.raider) fail('The Robber must move to a different tile');
    state.raider = hex;
    log(state, `${nm(state, p)} moved the Robber.`);
    ev(state, { type: 'raider', player: p, hex });
    const targets = stealTargets(state, p, hex);
    if (targets.length === 0) {
      state.sub = state.afterRaider || 'main';
      state.afterRaider = null;
    } else if (targets.length === 1) {
      doSteal(state, p, targets[0], rng);
    } else {
      state.sub = 'steal';
    }
  },

  steal(state, p, a, rng) {
    requireTurn(state, p);
    requireSub(state, 'steal');
    const targets = stealTargets(state, p);
    if (!targets.includes(a.target)) fail('You cannot steal from that player');
    doSteal(state, p, a.target, rng);
  },

  buyDev(state, p) {
    requireTurn(state, p);
    requireSub(state, 'main');
    if (!state.devDeck.length) fail('The development deck is empty');
    if (!canAfford(state.players[p].hand, COSTS.dev)) fail('Not enough resources');
    pay(state, p, COSTS.dev);
    const card = state.devDeck.pop();
    state.players[p].dev.push({ type: card, turn: state.turnNumber });
    log(state, `${nm(state, p)} bought a development card.`);
    ev(state, { type: 'buyDev', player: p, secret: { card } });
    checkWin(state);
  },

  playDev(state, p, a) {
    requireTurn(state, p);
    if (state.phase !== 'play') fail('Not yet');
    requireSub(state, 'roll', 'main');
    if (state.devPlayed) fail('You already played a development card this turn');
    const pl = state.players[p];
    const idx = pl.dev.findIndex((d) => d.type === a.card && !isVPCard(d.type) && d.turn < state.turnNumber);
    if (idx < 0) fail('You have no playable card of that kind');
    // validate params before consuming the card
    if (a.card === 'yearOfPlenty') {
      const picks = a.resources;
      if (!Array.isArray(picks) || picks.length !== 2) fail('Choose 2 resources');
      picks.forEach(validRes);
      const need = {};
      for (const r of picks) need[r] = (need[r] || 0) + 1;
      for (const [r, n] of Object.entries(need)) if (state.bank[r] < n) fail(`The bank lacks ${RESOURCE_INFO[r].name}`);
    }
    if (a.card === 'monopoly') validRes(a.resource);
    if (a.card === 'roadBuilding') {
      if (piecesLeft(state, p).road <= 0) fail('No roads left in your supply');
      if (!validRoadSpots(state, p).length) fail('There is nowhere to build a road');
    }

    pl.dev.splice(idx, 1);
    state.devPlayed = true;
    const info = DEV_INFO[a.card];
    log(state, `${nm(state, p)} played ${info.name}.`);
    ev(state, { type: 'playDev', player: p, card: a.card });

    if (a.card === 'knight') {
      pl.knights += 1;
      updateLargestArmy(state, p);
      state.afterRaider = state.sub;
      state.sub = 'moveRaider';
    } else if (a.card === 'roadBuilding') {
      state.freeRoads = Math.min(2, piecesLeft(state, p).road);
      state.afterRaider = state.sub;
      state.sub = 'roadBuilding';
    } else if (a.card === 'yearOfPlenty') {
      const g = emptyHand();
      for (const r of a.resources) g[r] += giveFromBank(state, p, r, 1);
      log(state, `${nm(state, p)} took ${resList(g)} from the bank.`);
    } else if (a.card === 'monopoly') {
      let total = 0;
      state.players.forEach((o, i) => {
        if (i === p) return;
        total += o.hand[a.resource];
        pl.hand[a.resource] += o.hand[a.resource];
        o.hand[a.resource] = 0;
      });
      log(state, `${nm(state, p)} claimed all ${RESOURCE_INFO[a.resource].name} (${total}).`);
      ev(state, { type: 'monopoly', player: p, resource: a.resource, total });
    }
    checkWin(state);
  },

  bankTrade(state, p, a) {
    requireTurn(state, p);
    requireSub(state, 'main');
    validRes(a.give);
    validRes(a.get);
    if (a.give === a.get) fail('Pick two different resources');
    const ratio = tradeRatios(state, p)[a.give];
    const hand = state.players[p].hand;
    if (hand[a.give] < ratio) fail(`You need ${ratio} ${RESOURCE_INFO[a.give].name}`);
    if (state.bank[a.get] < 1) fail('The bank is out of that resource');
    hand[a.give] -= ratio;
    state.bank[a.give] += ratio;
    hand[a.get] += 1;
    state.bank[a.get] -= 1;
    log(state, `${nm(state, p)} traded ${ratio} ${RESOURCE_INFO[a.give].name} for 1 ${RESOURCE_INFO[a.get].name} with the bank.`);
    ev(state, { type: 'trade', player: p });
  },

  // A preference can change off turn. Closing withdraws any commitment, and
  // reopening allows a fresh reply without restoring the old terms.
  setTradeOpen(state, p, a) {
    if (state.phase === 'ended') fail('The game is over');
    if (typeof a.open !== 'boolean') fail('Invalid trade preference');
    const player = state.players[p];
    if (player.openToTrades === a.open) return;
    player.openToTrades = a.open;
    const t = state.trade;
    if (!t || p === t.from) return;
    delete t.counters[p];
    if (a.open) delete t.responses[p];
    else t.responses[p] = 'closed';
  },

  offerTrade(state, p, a) {
    requireTurn(state, p);
    requireSub(state, 'main');
    if (!hasTradePartner(state, p)) fail('No other players are open to trades');
    const { give, want } = tradeTerms(state, p, a);
    state.tradeSeq += 1;
    const responses = {};
    state.players.forEach((pl, i) => {
      if (i !== p && pl.openToTrades === false) responses[i] = 'closed';
    });
    state.trade = { id: state.tradeSeq, from: p, give, want, responses, counters: {} };
    log(state, `${nm(state, p)} offers ${resList(give)} for ${resList(want)}.`);
    ev(state, { type: 'offer', player: p });
  },

  respondTrade(state, p, a) {
    const t = incomingTrade(state, p, a.id);
    if (typeof a.accept !== 'boolean') fail('Invalid response');
    delete t.counters[p];
    if (a.accept) {
      if (!hasHand(state.players[p].hand, t.want)) fail('You do not have the requested cards');
      t.responses[p] = 'accept';
    } else t.responses[p] = 'decline';
    ev(state, { type: 'tradeResponse', player: p, accept: !!a.accept });
  },

  counterTrade(state, p, a) {
    const t = incomingTrade(state, p, a.id);
    const { give, want } = tradeTerms(state, p, a);
    if (RESOURCES.every((r) => give[r] === t.want[r] && want[r] === t.give[r])) fail('Accept the original offer instead');
    // Bind confirmation to this exact revision, even if the reply changes in flight.
    t.counters[p] = { id: state.seq + 1, give, want };
    t.responses[p] = 'counter';
    ev(state, { type: 'tradeResponse', player: p, counter: true });
  },

  rejectCounter(state, p, a) {
    requireTurn(state, p);
    const t = openTrade(state, a.id);
    currentCounter(t, a);
    delete t.counters[a.with];
    t.responses[a.with] = 'rejected';
    log(state, `${nm(state, p)} declined ${nm(state, a.with)}’s counteroffer.`);
  },

  confirmTrade(state, p, a) {
    requireTurn(state, p);
    requireSub(state, 'main');
    const t = openTrade(state, a.id);
    const o = a.with;
    const counter = a.counterId !== undefined ? currentCounter(t, a) : null;
    if (!counter && (!Number.isInteger(o) || t.responses[o] !== 'accept')) fail('That player has not accepted');
    const give = counter ? counter.want : t.give;
    const want = counter ? counter.give : t.want;
    const mine = state.players[p].hand;
    const theirs = state.players[o].hand;
    if (!hasHand(mine, give)) fail('You do not have the offered cards');
    if (!hasHand(theirs, want)) fail('They no longer have the requested cards');
    for (const r of RESOURCES) {
      mine[r] += want[r] - give[r];
      theirs[r] += give[r] - want[r];
    }
    log(state, `${nm(state, p)} traded with ${nm(state, o)}.`);
    ev(state, { type: 'trade', player: p, with: o });
    state.trade = null;
  },

  cancelTrade(state, p) {
    requireTurn(state, p);
    if (state.trade) {
      for (const seat of Object.keys(state.trade.counters)) {
        log(state, `${nm(state, p)} declined ${nm(state, seat)}’s counteroffer.`);
      }
    }
    state.trade = null;
  },

  endTurn(state, p) {
    requireTurn(state, p);
    if (state.phase !== 'play') fail('Not yet');
    requireSub(state, 'main');
    startTurn(state, (p + 1) % state.players.length);
  },
};

function doSteal(state, p, target, rng) {
  const hand = state.players[target].hand;
  const pool = [];
  for (const r of RESOURCES) for (let i = 0; i < hand[r]; i++) pool.push(r);
  if (pool.length) {
    const r = pool[Math.floor(rng() * pool.length)];
    hand[r] -= 1;
    state.players[p].hand[r] += 1;
    log(state, `${nm(state, p)} stole a card from ${nm(state, target)}.`);
    ev(state, { type: 'steal', player: p, target, secret: { resource: r } });
  }
  state.sub = state.afterRaider || 'main';
  state.afterRaider = null;
}

// ---------------------------------------------------------------------------
// Hidden-information redaction for a given viewer (-1 = spectator)
// ---------------------------------------------------------------------------

export function redactFor(state, viewer) {
  const s = clone(state);
  const reveal = s.phase === 'ended';
  s.devDeckCount = s.devDeck.length;
  s.devDeck = [];
  if (s.trade && viewer !== s.trade.from) {
    if (s.players[viewer]?.openToTrades === false) s.trade = null;
    else {
      for (const seat of Object.keys(s.trade.counters)) {
        if (Number(seat) !== viewer) delete s.trade.counters[seat];
      }
    }
  }
  s.players.forEach((pl, i) => {
    pl.handCount = handTotal(pl.hand);
    pl.devCount = pl.dev.length;
    if (i !== viewer && !reveal) {
      pl.hand = null;
      pl.dev = [];
      pl.vpCards = 0; // hidden
    }
  });
  s.events = s.events.map((e) => {
    if (!e.secret) return e;
    const allowed = e.player === viewer || e.target === viewer;
    if (allowed) return e;
    const { secret, ...rest } = e;
    return rest;
  });
  return s;
}

// Human-readable list of what the player may currently do (UI helper)
export function describeSub(state) {
  switch (state.sub) {
    case 'setupSettlement': return 'Place a settlement';
    case 'setupRoad': return 'Place a road next to it';
    case 'roll': return 'Roll the dice';
    case 'main': return 'Trade & build';
    case 'discard': return 'Waiting for discards';
    case 'moveRaider': return 'Move the Robber';
    case 'steal': return 'Choose a player to rob';
    case 'roadBuilding': return `Place ${state.freeRoads} free road${state.freeRoads === 1 ? '' : 's'}`;
    default: return '';
  }
}
