// Heuristic AI for FREEHOLD. Returns a legal action or null if no decision is needed.
import { COSTS, LARGEST_ARMY_MIN, RESOURCES, TERRAIN, botLevel, emptyHand, handTotal } from './constants.js';
import { GEO } from './board.js';
import {
  canAfford, handCount, playableDev, publicVP, stealTargets, tradeRatios,
  validCitySpots, validRaiderHexes, validRoadSpots, validSettlementSpots, vertexFree,
} from './rules.js';
import {
  bankTradeFor, bestBy, buildCosts, inCirculation, missing, openingPair, pips, planTurn, plentyFor,
  production, roadPlan, siteScorer,
} from './bot-plans.js';
import { proposeTrade, resolveOffer, respondToOffer } from './bot-trades.js';

// Rookies favour the bottom of the rankings. Leave enough production in
// their opening for a playable game even at a table full of Rookies.
function chooseSite(spots, score, level, rand, opening = false) {
  if (level === 5 || level >= 3 && !opening) return bestBy(spots, score);
  const ranked = spots.map(v => ({ v, score: score(v) })).sort((a, b) => a.score - b.score);
  if (level <= 2) {
    const percentile = level === 1 ? (opening ? 0.1 : 0) + rand() * 0.16 : 0.4 + rand() * 0.45;
    return ranked[Math.floor(ranked.length * percentile)].v;
  }
  // Skilled explores several promising starts. Expert sticks to the top two.
  const shortlist = Math.min(level === 4 ? 2 : 5, ranked.length);
  return ranked.at(-1 - Math.floor(rand() * shortlist)).v;
}

// Rookies still pick from the bottom of the list, but only among sites that
// touch two producing tiles and add a resource they lack. Openings that
// cover only two resources left all-Rookie tables running for hundreds of turns.
function rookieOpenings(state, p, spots) {
  const prod = production(state, p);
  const resources = v => GEO.vertices[v].hexes.map(h => TERRAIN[state.board.hexes[h].terrain].resource).filter(Boolean);
  const fresh = spots.filter(v => {
    const rs = resources(v);
    return rs.length >= 2 && rs.some(r => !prod[r]);
  });
  return fresh.length ? fresh : spots;
}

function setupRoad(state, p, level, rand) {
  const sv = state.lastSetupVertex;
  const score = siteScorer(state, p, level);
  return chooseSite(validRoadSpots(state, p), eid => {
    const e = GEO.edges[eid];
    const other = e.a === sv ? e.b : e.a;
    let value = 0;
    for (const n of GEO.vertices[other].neighbors) {
      if (n !== sv && vertexFree(state, n)) value = Math.max(value, score(n));
    }
    return value;
  }, level, rand);
}

function chooseRoad(state, p, level, rand) {
  if (level >= 3) return roadPlan(state, p, level)?.edge;
  const edges = validRoadSpots(state, p);
  return edges[Math.floor(rand() * edges.length)];
}

function chooseDiscard(state, p, level, rand) {
  const hand = { ...state.players[p].hand };
  const out = emptyHand();
  const reserve = level >= 4 && bestBy(buildCosts(state, p), cost => {
    const points = cost === COSTS.city || cost === COSTS.settlement;
    return (points ? 5 : cost === COSTS.dev ? 2 : 1) - 2 * missing(hand, cost);
  });
  const prod = production(state, p);
  for (let i = 0; i < state.discards[p]; i++) {
    const r = bestBy(RESOURCES.filter(x => hand[x] > 0), x => {
      if (level === 1) return -hand[x];
      if (level === 2) return rand();
      if (level === 3) return hand[x] - (x === 'ore' || x === 'grain' ? 0.3 : 0);
      return hand[x] + prod[x] / 4 - (hand[x] <= reserve?.[x] ? 30 : 0);
    });
    hand[r]--;
    out[r]++;
  }
  return out;
}

function threat(state, p) {
  // Only the number of face-down cards, never their identity, is public.
  return publicVP(state, p) * 10 + state.players[p].dev.length * 2 + handCount(state, p);
}

function chooseRaiderHex(state, p, level, rand) {
  const opponents = state.players.map((_, i) => i).filter(i => i !== p);
  const lead = bestBy(opponents, i => threat(state, i));
  return bestBy(validRaiderHexes(state), hid => {
    if (level === 2) return rand();
    let value = 0;
    for (const vid of GEO.hexes[hid].vertices) {
      const b = state.buildings[vid];
      if (!b) continue;
      const mult = b.type === 'city' ? 2 : 1;
      if (b.owner === p) value -= 20 * mult;
      else {
        const weight = b.owner === lead ? (level === 5 ? 2.5 : 1.6) : 1;
        value += pips(state.board.hexes[hid].number) * mult * weight;
        if (handCount(state, b.owner)) value += level >= 4 ? 3 * weight : 1;
      }
    }
    return level === 1 ? -Math.abs(value) : value;
  });
}

function claimsArmy(state, p) {
  const holder = state.largestArmy;
  const count = state.players[p].knights + 1;
  return count >= LARGEST_ARMY_MIN && (holder == null || holder !== p && count > state.players[holder].knights);
}

/**
 * Decide the next action for player p, or null if p has nothing to do.
 * memo is per-seat scratch space kept between calls. Optional memo.rng and
 * memo.now replace Math.random and Date.now so simulations can be reproduced.
 */
export function botAction(state, p, memo = {}) {
  if (state.phase === 'ended') return null;
  const rand = memo.rng || Math.random;
  const { level } = botLevel(state.players[p].difficulty);

  if (state.sub === 'discard') {
    if (state.discards[p]) return { type: 'discard', resources: chooseDiscard(state, p, level, rand) };
    return null;
  }
  if (state.trade && state.trade.from !== p && state.trade.responses[p] == null) {
    return respondToOffer(state, p, level);
  }
  if (state.current !== p) return null;

  switch (state.sub) {
    case 'setupSettlement': {
      let spots = validSettlementSpots(state, p, true);
      if (level === 1) spots = rookieOpenings(state, p, spots);
      const consecutive = state.setupOrder[state.setupIndex + 1] === p;
      const vertex = level === 5 && consecutive ? openingPair(state, p, spots)
        : chooseSite(spots, siteScorer(state, p, level), level, rand, true);
      return { type: 'placeSettlement', vertex };
    }
    case 'setupRoad':
      return { type: 'placeRoad', edge: setupRoad(state, p, level, rand) };
    case 'roll': {
      const blocked = GEO.hexes[state.raider].vertices.some(v => state.buildings[v]?.owner === p);
      if (level >= 3 && (blocked || claimsArmy(state, p)) && playableDev(state, p).includes('knight')) {
        return { type: 'playDev', card: 'knight' };
      }
      return { type: 'roll' };
    }
    case 'moveRaider':
      return { type: 'moveRaider', hex: chooseRaiderHex(state, p, level, rand) };
    case 'steal': {
      const target = bestBy(stealTargets(state, p), i => level === 1 ? -threat(state, i) : level === 2 ? rand() : threat(state, i));
      return { type: 'steal', target };
    }
    case 'roadBuilding': {
      const edge = chooseRoad(state, p, level, rand);
      return edge == null ? { type: 'endRoadBuilding' } : { type: 'placeRoad', edge };
    }
    case 'main':
      return mainAction(state, p, level, rand, memo);
    default:
      return null;
  }
}

// Lower difficulties use a fixed build order. Rookies (half the time) and
// Casuals (less often) spend on roads before checking if the same cards
// could have funded a settlement.
function basicTurn(state, p, level, rand, devs) {
  const hand = state.players[p].hand;
  const costs = buildCosts(state, p);
  const hasSite = costs.includes(COSTS.settlement);
  if (devs.includes('monopoly')) {
    const resource = bestBy(RESOURCES, r => level === 1 ? rand() : inCirculation(state, p, r));
    if (level <= 2 || inCirculation(state, p, resource) >= 4) return { type: 'playDev', card: 'monopoly', resource };
  }
  if (devs.includes('yearOfPlenty')) {
    const action = plentyFor(state, hand, costs[0] || {}, production(state, p));
    if (action) return action;
  }
  if (devs.includes('roadBuilding') && costs.includes(COSTS.road)) return { type: 'playDev', card: 'roadBuilding' };
  const road = () => ({ type: 'placeRoad', edge: chooseRoad(state, p, level, rand) });
  const canRoad = costs.includes(COSTS.road) && canAfford(hand, COSTS.road);
  if (canRoad && (level === 1 && rand() < 0.5 || level === 2 && rand() < 0.4)) return road();
  if (costs.includes(COSTS.city) && canAfford(hand, COSTS.city)) {
    const vertex = chooseSite(validCitySpots(state, p), siteScorer(state, p, level, true), level, rand);
    return { type: 'placeCity', vertex };
  }
  if (hasSite && canAfford(hand, COSTS.settlement)) {
    const vertex = chooseSite(validSettlementSpots(state, p), siteScorer(state, p, level), level, rand);
    return { type: 'placeSettlement', vertex };
  }
  if (!hasSite && canRoad) return road();
  if (costs.includes(COSTS.dev) && canAfford(hand, COSTS.dev)
      && (level < 3 || !costs.includes(COSTS.city) || hand.ore > 3)) {
    return { type: 'buyDev' };
  }
  if (level === 1 && rand() < 0.5) return { type: 'endTurn' };
  for (const cost of costs) {
    if (hasSite && cost === COSTS.road) continue;
    const trade = bankTradeFor(state, p, cost);
    if (trade) return trade;
  }
  return null;
}

function mainAction(state, p, level, rand, memo) {
  if (state.trade?.from === p) return resolveOffer(state, p, level, memo);
  const hand = state.players[p].hand;
  const devs = playableDev(state, p);
  const knight = devs.includes('knight');
  if (knight && claimsArmy(state, p)) return { type: 'playDev', card: 'knight' };

  let target;
  if (level >= 4) {
    const plan = planTurn(state, p, level, devs);
    if (plan.move) return plan.move;
    target = plan.target;
  } else {
    const move = basicTurn(state, p, level, rand, devs);
    if (move) return move;
    target = buildCosts(state, p)[0];
  }
  if (knight) return { type: 'playDev', card: 'knight' };
  const offer = proposeTrade(state, p, level, target, memo);
  if (offer) return offer;

  if (handTotal(hand) > 7) {
    const ratios = tradeRatios(state, p);
    const reserve = r => level >= 4 ? target?.[r] || 0 : 0;
    const give = bestBy(RESOURCES.filter(r => hand[r] - reserve(r) >= ratios[r]), r => hand[r] - ratios[r]);
    if (give) {
      const get = bestBy(RESOURCES.filter(r => r !== give && state.bank[r] > 0), r => reserve(r) - hand[r]);
      if (get) return { type: 'bankTrade', give, get };
    }
  }
  return { type: 'endTurn' };
}
