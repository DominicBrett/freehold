// Heuristic AI for FREEHOLD. Always returns a legal action (or null if no decision is needed).
import { RESOURCES, TERRAIN, COSTS, emptyHand, handTotal } from './constants.js';
import { GEO, vertexHarbors } from './board.js';
import {
  validSettlementSpots, validCitySpots, canPlaceRoad, piecesLeft, tradeRatios,
  playableDev, stealTargets, totalVP, vertexFree, publicVP, hasTradePartner,
} from './rules.js';

const pips = (n) => (n == null ? 0 : 6 - Math.abs(7 - n));

function vertexValue(state, vid, p) {
  let score = 0;
  const seen = new Set();
  for (const hid of GEO.vertices[vid].hexes) {
    const tile = state.board.hexes[hid];
    const r = TERRAIN[tile.terrain].resource;
    if (!r) continue;
    let w = pips(tile.number);
    if (hid === state.raider) w *= 0.4;
    // early game weights favour timber/clay, ore/grain matter later
    if (r === 'ore' || r === 'grain') w *= 1.1;
    score += w;
    if (!seen.has(r)) {
      seen.add(r);
      score += 1.2;
    }
  }
  const harb = vertexHarbors(state.board)[vid];
  if (harb) score += harb === 'any' ? 1 : 1.5;
  if (p != null) {
    // complement existing production
    const prod = production(state, p);
    for (const hid of GEO.vertices[vid].hexes) {
      const r = TERRAIN[state.board.hexes[hid].terrain].resource;
      if (r && prod[r] === 0) score += 1.5;
    }
  }
  return score;
}

function production(state, p) {
  const prod = emptyHand();
  for (const [vid, b] of Object.entries(state.buildings)) {
    if (b.owner !== p) continue;
    for (const hid of GEO.vertices[vid].hexes) {
      const tile = state.board.hexes[hid];
      const r = TERRAIN[tile.terrain].resource;
      if (r) prod[r] += pips(tile.number) * (b.type === 'city' ? 2 : 1);
    }
  }
  return prod;
}

function bestBy(arr, f) {
  let best = null, bv = -Infinity;
  for (const x of arr) {
    const v = f(x);
    if (v > bv) {
      bv = v;
      best = x;
    }
  }
  return best;
}

function missing(hand, cost) {
  let m = 0;
  for (const [r, n] of Object.entries(cost)) m += Math.max(0, n - hand[r]);
  return m;
}

function afford(hand, cost) {
  return missing(hand, cost) === 0;
}

// BFS through free edges from player network to a good settlement spot; returns first edge.
function bestRoadEdge(state, p, maxDepth = 3) {
  const starts = new Set();
  for (const [eid, o] of Object.entries(state.roads)) {
    if (o !== p) continue;
    const e = GEO.edges[eid];
    for (const v of [e.a, e.b]) {
      const b = state.buildings[v];
      if (!b || b.owner === p) starts.add(v);
    }
  }
  for (const [vid, b] of Object.entries(state.buildings)) if (b.owner === p) starts.add(Number(vid));
  let best = null, bestScore = -Infinity;
  const visited = new Map();
  const queue = [];
  for (const v of starts) {
    visited.set(v, 0);
    queue.push({ v, depth: 0, first: null });
  }
  while (queue.length) {
    const { v, depth, first } = queue.shift();
    if (depth > 0 && vertexFree(state, v)) {
      const s = vertexValue(state, v, p) - depth * 1.5;
      if (s > bestScore) {
        bestScore = s;
        best = first;
      }
    }
    if (depth >= maxDepth) continue;
    if (depth > 0) {
      const b = state.buildings[v];
      if (b && b.owner !== p) continue;
    }
    for (const eid of GEO.vertices[v].edges) {
      if (state.roads[eid] != null) continue;
      const e = GEO.edges[eid];
      const nv = e.a === v ? e.b : e.a;
      if (visited.has(nv) && visited.get(nv) <= depth + 1) continue;
      visited.set(nv, depth + 1);
      const f = first ?? eid;
      if (first == null && !canPlaceRoad(state, p, eid)) continue;
      queue.push({ v: nv, depth: depth + 1, first: f });
    }
  }
  if (best != null) return best;
  // fall back to any legal road
  for (const e of GEO.edges) if (canPlaceRoad(state, p, e.id)) return e.id;
  return null;
}

function chooseDiscard(hand, count) {
  const h = { ...hand };
  const out = emptyHand();
  for (let i = 0; i < count; i++) {
    // discard from the largest pile, keep ore/grain slightly preferred
    const r = bestBy(RESOURCES.filter((x) => h[x] > 0), (x) => h[x] - (x === 'ore' || x === 'grain' ? 0.3 : 0));
    h[r] -= 1;
    out[r] += 1;
  }
  return out;
}

function leader(state, p) {
  let best = null, bv = -1;
  state.players.forEach((_, i) => {
    if (i === p) return;
    const v = publicVP(state, i) * 10 + handTotal(state.players[i].hand);
    if (v > bv) {
      bv = v;
      best = i;
    }
  });
  return best;
}

function chooseRaiderHex(state, p, rand = Math.random) {
  const lead = leader(state, p);
  const options = GEO.hexes.map((h) => h.id).filter((id) => id !== state.raider);
  return bestBy(options, (hid) => {
    let s = 0;
    const tile = state.board.hexes[hid];
    for (const vid of GEO.hexes[hid].vertices) {
      const b = state.buildings[vid];
      if (!b) continue;
      const mult = b.type === 'city' ? 2 : 1;
      if (b.owner === p) s -= 10 * mult;
      else s += pips(tile.number) * mult * (b.owner === lead ? 1.6 : 1) + (handTotal(state.players[b.owner].hand) > 0 ? 1 : 0);
    }
    return s + rand() * 0.1;
  });
}

// Try to find a bank trade that completes a target cost.
function tradeToward(state, p, cost) {
  const hand = state.players[p].hand;
  const need = RESOURCES.filter((r) => (cost[r] || 0) > hand[r]);
  if (!need.length) return null;
  const ratios = tradeRatios(state, p);
  // total shortfall must be coverable
  let surplusTrades = 0;
  for (const r of RESOURCES) {
    const spare = hand[r] - (cost[r] || 0);
    if (spare > 0) surplusTrades += Math.floor(spare / ratios[r]);
  }
  if (surplusTrades < missing(hand, cost)) return null;
  for (const r of RESOURCES) {
    const spare = hand[r] - (cost[r] || 0);
    if (spare >= ratios[r]) {
      const get = need.find((x) => state.bank[x] > 0);
      if (get) return { type: 'bankTrade', give: r, get };
    }
  }
  return null;
}

/**
 * Decide the next action for player p, or null if p has nothing to do.
 * memo is per-seat scratch space kept between calls. Optional memo.rng and
 * memo.now replace Math.random and Date.now so simulations can be reproduced.
 */
export function botAction(state, p, memo = {}) {
  const rand = memo.rng || Math.random;
  if (state.phase === 'ended') return null;
  const me = state.players[p];
  const hand = me.hand;

  // Discards are simultaneous and may be required off-turn
  if (state.sub === 'discard') {
    if (state.discards[p]) return { type: 'discard', resources: chooseDiscard(hand, state.discards[p]) };
    return null;
  }

  // Respond to trade offers aimed at everyone
  if (state.trade && state.trade.from !== p && state.trade.responses[p] == null) {
    const t = state.trade;
    const accept = evaluateOffer(state, p, t);
    if (!accept) {
      const counter = counterOffer(state, p, t);
      if (counter) return counter;
    }
    return { type: 'respondTrade', id: t.id, accept };
  }

  if (state.current !== p) return null;

  switch (state.sub) {
    case 'setupSettlement': {
      const spots = validSettlementSpots(state, p, true);
      return { type: 'placeSettlement', vertex: bestBy(spots, (v) => vertexValue(state, v, p) + rand() * 0.2) };
    }
    case 'setupRoad': {
      const sv = state.lastSetupVertex;
      const edges = GEO.vertices[sv].edges.filter((e) => canPlaceRoad(state, p, e, sv));
      return {
        type: 'placeRoad',
        edge: bestBy(edges, (eid) => {
          const e = GEO.edges[eid];
          const other = e.a === sv ? e.b : e.a;
          let s = 0;
          for (const n of GEO.vertices[other].neighbors) if (n !== sv && vertexFree(state, n)) s = Math.max(s, vertexValue(state, n, p));
          return s + rand() * 0.1;
        }),
      };
    }
    case 'roll': {
      if (playableDev(state, p).includes('knight')) {
        const onMine = GEO.hexes[state.raider].vertices.some((v) => state.buildings[v]?.owner === p);
        if (onMine) return { type: 'playDev', card: 'knight' };
      }
      return { type: 'roll' };
    }
    case 'moveRaider':
      return { type: 'moveRaider', hex: chooseRaiderHex(state, p, rand) };
    case 'steal': {
      const targets = stealTargets(state, p);
      return { type: 'steal', target: bestBy(targets, (t) => totalVP(state, t) * 3 + handTotal(state.players[t].hand)) };
    }
    case 'roadBuilding': {
      const e = bestRoadEdge(state, p);
      if (e == null) return { type: 'endRoadBuilding' };
      return { type: 'placeRoad', edge: e };
    }
    case 'main':
      return mainAction(state, p, memo);
    default:
      return null;
  }
}

function mainAction(state, p, memo) {
  const me = state.players[p];
  const hand = me.hand;
  const left = piecesLeft(state, p);

  if (state.trade && state.trade.from === p) {
    const t = state.trade;
    // Hands may have changed since the offer (e.g. a human bank-traded and then dropped out).
    if (!afford(hand, t.give)) return { type: 'cancelTrade' };
    // Give humans time to edit the deal even if another bot answers first.
    const waiting = Object.keys(t.responses).length < state.players.length - 1;
    if (waiting && memo.offerTime != null && (memo.now || Date.now)() - memo.offerTime < 20000) return null;
    const acc = Object.entries(t.responses).find(([o, r]) => r === 'accept' && afford(state.players[o].hand, t.want));
    if (acc) return { type: 'confirmTrade', id: t.id, with: Number(acc[0]) };
    for (const [seat, counter] of Object.entries(t.counters)) {
      const from = Number(seat);
      if (evaluateOffer(state, p, { ...counter, from })) {
        return { type: 'confirmTrade', id: t.id, with: from, counterId: counter.id };
      }
    }
    return { type: 'cancelTrade' };
  }

  // Play development cards that are clearly useful
  const devs = playableDev(state, p);
  if (devs.includes('knight')) {
    const onMine = GEO.hexes[state.raider].vertices.some((v) => state.buildings[v]?.owner === p);
    const armyClose = me.knights + 1 >= 3 && state.largestArmy !== p;
    if (onMine || armyClose) return { type: 'playDev', card: 'knight' };
  }
  if (devs.includes('monopoly')) {
    let best = null, bv = 0;
    for (const r of RESOURCES) {
      let t = 0;
      state.players.forEach((o, i) => { if (i !== p) t += o.hand[r]; });
      if (t > bv) { bv = t; best = r; }
    }
    if (bv >= 4) return { type: 'playDev', card: 'monopoly', resource: best };
  }
  if (devs.includes('yearOfPlenty')) {
    const target = validCitySpots(state, p).length && left.city > 0 ? COSTS.city : COSTS.settlement;
    const picks = [];
    const h = { ...hand };
    for (const [r, n] of Object.entries(target)) {
      while (h[r] < n && picks.length < 2 && state.bank[r] - picks.filter((x) => x === r).length > 0) {
        picks.push(r);
        h[r]++;
      }
    }
    while (picks.length < 2) {
      const r = RESOURCES.find((x) => state.bank[x] - picks.filter((y) => y === x).length > 0);
      if (!r) break;
      picks.push(r);
    }
    if (picks.length === 2) return { type: 'playDev', card: 'yearOfPlenty', resources: picks };
  }
  if (devs.includes('roadBuilding') && left.road >= 1 && bestRoadEdge(state, p) != null) {
    return { type: 'playDev', card: 'roadBuilding' };
  }

  // Build: city > settlement > dev > road
  const cities = validCitySpots(state, p);
  if (cities.length && left.city > 0 && afford(hand, COSTS.city)) {
    return { type: 'placeCity', vertex: bestBy(cities, (v) => vertexValue(state, v)) };
  }
  const spots = validSettlementSpots(state, p);
  if (spots.length && left.settlement > 0 && afford(hand, COSTS.settlement)) {
    return { type: 'placeSettlement', vertex: bestBy(spots, (v) => vertexValue(state, v, p)) };
  }
  if (!spots.length && left.road > 0 && afford(hand, COSTS.road)) {
    const e = bestRoadEdge(state, p);
    const myRoads = 15 - left.road;
    if (e != null && myRoads < 13) return { type: 'placeRoad', edge: e };
  }
  if (state.devDeck.length && afford(hand, COSTS.dev) && (cities.length === 0 || left.city === 0 || hand.ore > 3)) {
    return { type: 'buyDev' };
  }

  // Trades that complete a build
  const targets = [];
  if (cities.length && left.city > 0) targets.push(COSTS.city);
  if (spots.length && left.settlement > 0) targets.push(COSTS.settlement);
  if (!spots.length && left.road > 0) targets.push(COSTS.road);
  if (state.devDeck.length) targets.push(COSTS.dev);
  for (const t of targets) {
    const tr = tradeToward(state, p, t);
    if (tr) return tr;
  }

  // Offer a simple 1:1 player trade once per turn when holding a surplus
  if (memo.offeredTurn !== state.turnNumber && hasTradePartner(state, p)) {
    const offer = simpleOffer(state, p, targets[0]);
    if (offer) {
      memo.offeredTurn = state.turnNumber;
      memo.offerTime = (memo.now || Date.now)();
      return offer;
    }
  }

  // Hold too many cards? dump into the bank
  if (handTotal(hand) > 7) {
    const ratios = tradeRatios(state, p);
    const r = bestBy(RESOURCES.filter((x) => hand[x] >= ratios[x]), (x) => hand[x] - ratios[x]);
    if (r) {
      const get = bestBy(RESOURCES.filter((x) => x !== r && state.bank[x] > 0), (x) => -hand[x]);
      if (get) return { type: 'bankTrade', give: r, get };
    }
  }
  return { type: 'endTurn' };
}

function simpleOffer(state, p, target) {
  if (!target) return null;
  const hand = state.players[p].hand;
  const need = RESOURCES.find((r) => (target[r] || 0) > hand[r]);
  if (!need) return null;
  const give = bestBy(RESOURCES.filter((r) => r !== need && hand[r] - (target[r] || 0) >= 2), (r) => hand[r]);
  if (!give) return null;
  const g = emptyHand();
  g[give] = 1;
  const w = emptyHand();
  w[need] = 1;
  return { type: 'offerTrade', give: g, want: w };
}

// Ask for one of the proposed goods in exchange for a spare of our own.
function counterOffer(state, p, t) {
  const hand = state.players[p].hand;
  const ask = bestBy(RESOURCES.filter((r) => t.give[r]), (r) => -hand[r]);
  const spare = bestBy(RESOURCES.filter((r) => !t.give[r] && hand[r] >= 2),
    (r) => hand[r] + (t.want[r] ? 2 : 0));
  if (!spare || !ask) return null;
  const give = { ...emptyHand(), [spare]: 1 };
  const want = { ...emptyHand(), [ask]: 1 };
  if (!evaluateOffer(state, p, { from: t.from, give: want, want: give })) return null;
  return { type: 'counterTrade', id: t.id, give, want };
}

function evaluateOffer(state, p, t) {
  const hand = state.players[p].hand;
  for (const r of RESOURCES) if (hand[r] < t.want[r]) return false;
  if (publicVP(state, t.from) >= state.winPoints - 2) return false;
  // value what we'd receive vs. give, based on scarcity in our hand
  const prod = production(state, p);
  const val = (r) => 1 + 2 / (1 + hand[r]) + (prod[r] === 0 ? 0.6 : 0);
  let gain = 0, loss = 0;
  for (const r of RESOURCES) {
    gain += t.give[r] * val(r);
    loss += t.want[r] * (val(r) - (hand[r] - t.want[r] >= 2 ? 0.5 : 0));
  }
  return gain > loss + 0.2;
}
