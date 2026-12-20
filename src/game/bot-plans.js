// Board and resource estimates shared by building, discards and negotiation.
import { BANK_PER_RESOURCE, COSTS, LONGEST_ROAD_MIN, RESOURCES, TERRAIN, emptyHand } from './constants.js';
import { GEO, vertexHarbors } from './board.js';
import {
  longestRoadFor, piecesLeft, totalVP, tradeRatios, validCitySpots,
  validRoadSpots, validSettlementSpots, vertexFree,
} from './rules.js';

export const pips = n => n == null ? 0 : 6 - Math.abs(7 - n);

export function bestBy(arr, score) {
  let best = null, high = -Infinity;
  for (const item of arr) {
    const value = score(item);
    if (value > high) {
      high = value;
      best = item;
    }
  }
  return best;
}

export function missing(hand, cost) {
  let count = 0;
  for (const [r, n] of Object.entries(cost)) count += Math.max(0, n - hand[r]);
  return count;
}

export function production(state, p) {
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

// Count cards outside the bank and our own hand without reading anyone else's hand.
export function inCirculation(state, p, r) {
  return BANK_PER_RESOURCE - state.bank[r] - state.players[p].hand[r];
}

export function siteScorer(state, p, level, upgrade = false) {
  const prod = production(state, p);
  const ports = vertexHarbors(state.board);
  const ratios = tradeRatios(state, p);
  const second = state.sub === 'setupSettlement' && state.setupIndex >= state.players.length;
  return vid => {
    let score = 0;
    const yieldByType = emptyHand();
    for (const hid of GEO.vertices[vid].hexes) {
      const tile = state.board.hexes[hid];
      const r = TERRAIN[tile.terrain].resource;
      if (!r) continue;
      const weight = r === 'ore' || r === 'grain' ? (level === 5 ? 1.3 : 1.1) : 1;
      const value = pips(tile.number);
      score += value * weight * (hid === state.raider ? (level >= 4 ? 0.85 : 0.4) : 1);
      yieldByType[r] += value;
      if (second && level >= 4) score += 0.65;
    }
    if (level === 5 && !upgrade) {
      // Cities and development cards share ore and grain. A balanced
      // supply of all three inputs keeps the Guard race moving.
      const supply = r => prod[r] + yieldByType[r];
      const improvement = (...types) => Math.min(...types.map(supply)) - Math.min(...types.map(r => prod[r]));
      score += improvement('ore', 'grain') * 0.8;
      score += improvement('ore', 'grain', 'wool') * 1.2;
      score += improvement('timber', 'clay') * 0.65;
      if (second) score += RESOURCES.filter(r => yieldByType[r] && !prod[r]).length * 3;
      if (second && yieldByType.ore && yieldByType.grain && yieldByType.wool) score += 3;
    }
    for (const r of RESOURCES) {
      if (!yieldByType[r]) continue;
      if (level < 4) score += 1.2 + (!upgrade && !prod[r] ? 1.5 : 0);
      else {
        // A reliable new source is worth more than a rarely rolled one.
        score += Math.min(4, yieldByType[r]) * (upgrade ? 0.5 : 1) * 3 / (3 + prod[r]);
        if (ratios[r] === 2) score += yieldByType[r] * 0.3;
      }
    }
    const port = ports[vid];
    if (port && !upgrade) {
      if (level < 4) score += port === 'any' ? 1 : 1.5;
      else if (port === 'any') score += Object.values(ratios).includes(4) ? 2.5 : 0;
      else if (ratios[port] > 2) score += Math.min(5, (prod[port] + yieldByType[port]) * 0.55);
    }
    if (level >= 4 && !upgrade) {
      // A contested site can deny a rival a settlement or split their road.
      const rival = GEO.vertices[vid].edges.map(e => state.roads[e]).filter(o => o != null && o !== p);
      if (rival.length) score += 2;
      if (rival.length > 1 && rival[0] === rival[1]) score += state.longestRoad === rival[0] ? 8 : 2;
    }
    return score;
  };
}

// The last player in the snake places both settlements back to back. Pick
// the best legal pair, taking the starting resources from the second site.
export function openingPair(state, p, spots) {
  const first = siteScorer(state, p, 5);
  return bestBy(spots, v => {
    const next = {
      ...state, setupIndex: state.setupIndex + 1,
      buildings: { ...state.buildings, [v]: { owner: p, type: 'settlement' } },
    };
    const second = siteScorer(next, p, 5);
    const options = spots.filter(w => vertexFree(next, w));
    return first(v) + second(bestBy(options, second));
  });
}

export function buildCosts(state, p) {
  const left = piecesLeft(state, p);
  const targets = [];
  if (left.city && validCitySpots(state, p).length) targets.push(COSTS.city);
  if (left.settlement && validSettlementSpots(state, p).length) targets.push(COSTS.settlement);
  if (left.road && validRoadSpots(state, p).length) targets.push(COSTS.road);
  if (state.devDeck.length) targets.push(COSTS.dev);
  return targets;
}

// Compare each legal extension, including bridges between separate road networks.
// Masters also search the next segment for a two-road swing of the award.
export function roadPlan(state, p, level) {
  const left = piecesLeft(state, p).road;
  if (!left) return null;
  const target = Math.max(LONGEST_ROAD_MIN, ...state.roadLengths.map((n, i) => i === p ? 0 : n + 1));
  const canChallenge = level >= 4 && state.longestRoad !== p;
  const canReach = canChallenge && level === 5 && left >= 2
    && Object.values(state.roads).filter(o => o === p).length + 2 >= target;
  const score = siteScorer(state, p, level);
  const extend = (s, edge) => ({ ...s, roads: { ...s.roads, [edge]: p } });
  const options = validRoadSpots(state, p).map(edge => {
    const next = extend(state, edge);
    const length = canChallenge ? longestRoadFor(next, p) : state.roadLengths[p];
    const { a, b } = GEO.edges[edge];
    let site = 0, beyond = 0;
    for (const v of [a, b]) {
      if (state.buildings[v] || GEO.vertices[v].edges.some(e => state.roads[e] === p)) continue;
      if (vertexFree(state, v)) site = Math.max(site, score(v));
      for (const n of GEO.vertices[v].neighbors) {
        if (n !== a && n !== b && vertexFree(state, n)) beyond = Math.max(beyond, score(n));
      }
    }
    const award = canChallenge && length >= target;
    const value = Math.max(site, beyond * 0.45) + (length - state.roadLengths[p]) * (canChallenge ? 5 : 0);
    return { edge, length, site, value, awardIn: award ? 1 : 0 };
  });
  if (canReach && !options.some(o => o.awardIn)) {
    for (const o of options) {
      const next = extend(state, o.edge);
      if (validRoadSpots(next, p).some(e => longestRoadFor(extend(next, e), p) >= target)) o.awardIn = 2;
    }
  }
  return bestBy(options, o => o.value + (o.awardIn ? 100 / o.awardIn : 0));
}

function sumCost(a, b) {
  const cost = { ...a };
  for (const [r, n] of Object.entries(b)) cost[r] = (cost[r] || 0) + n;
  return cost;
}

// Reserve the full cost before spending anything, including when a plan
// needs several harbor exchanges. Recompute after each action.
export function bankTradeFor(state, p, cost, hand = state.players[p].hand) {
  const need = missing(hand, cost);
  if (!need) return null;
  const ratios = tradeRatios(state, p);
  let available = 0, give = null, get = null;
  for (const r of RESOURCES) {
    const surplus = hand[r] - (cost[r] || 0);
    if (surplus < 0) {
      if (-surplus > state.bank[r]) return null;
      get ??= r;
    } else if (surplus >= ratios[r]) {
      available += Math.floor(surplus / ratios[r]);
      if (!give || ratios[r] < ratios[give]) give = r;
    }
  }
  return available >= need ? { type: 'bankTrade', give, get } : null;
}

export function plentyFor(state, hand, cost, prod) {
  const resources = [];
  const stock = { ...state.bank };
  while (resources.length < 2) {
    const r = bestBy(RESOURCES.filter(r => stock[r] > 0), r => {
      const need = (cost[r] || 0) - hand[r] - (state.bank[r] - stock[r]);
      return (need > 0 ? 10 : 0) + (r === 'grain' || r === 'ore' ? 1 : 0) - prod[r] / 10;
    });
    if (!r) return null;
    stock[r]--;
    resources.push(r);
  }
  return { type: 'playDev', card: 'yearOfPlenty', resources };
}

// Expert and Master compare attainable builds instead of always following
// a fixed build order. A plan contains its first move and the budget to finish.
export function planTurn(state, p, level, devs) {
  const hand = state.players[p].hand;
  const left = piecesLeft(state, p);
  const gap = state.winPoints - totalVP(state, p);
  const prod = production(state, p);
  const plans = [];
  const add = (action, cost, points, value) => {
    plans.push({ action, cost, value: value + (points >= gap ? 1000 : 0) });
  };
  const cities = left.city ? validCitySpots(state, p) : [];
  const sites = left.settlement ? validSettlementSpots(state, p) : [];
  if (cities.length) {
    const score = siteScorer(state, p, level, true);
    const vertex = bestBy(cities, score);
    const city = { type: 'placeCity', vertex };
    add(city, COSTS.city, 1, 22 + score(vertex));
    if (level === 5 && gap === 2) {
      if (cities.length >= 2 && left.city >= 2) add(city, sumCost(COSTS.city, COSTS.city), 2, 40);
      if (sites.length) add(city, sumCost(COSTS.city, COSTS.settlement), 2, 40);
    }
  }
  if (sites.length) {
    const score = siteScorer(state, p, level);
    const vertex = bestBy(sites, score);
    add({ type: 'placeSettlement', vertex }, COSTS.settlement, 1, 21 + score(vertex));
  }

  const road = roadPlan(state, p, level);
  if (road) {
    const free = devs.includes('roadBuilding');
    const action = free ? { type: 'playDev', card: 'roadBuilding' } : { type: 'placeRoad', edge: road.edge };
    const cost = free ? {} : COSTS.road;
    if (road.awardIn) add(action, road.awardIn === 2 ? sumCost(cost, cost) : cost, 2, 60);
    if (level === 5 && road.site && left.settlement) {
      add(action, sumCost(cost, COSTS.settlement), 1, 19 + road.site);
    }
    const chase = level === 5 && road.length > state.roadLengths[p] && state.longestRoad !== p;
    if (!sites.length || free || chase) {
      add(action, cost, 0, free ? 25 : sites.length ? 3 : 8);
    }
  }
  if (state.devDeck.length) {
    // Avoid spending the last ore or grain for a nearly finished city.
    const save = cities.length && missing(hand, COSTS.city) === 1 && gap > 1;
    add({ type: 'buyDev' }, COSTS.dev, 0, save ? 0 : 15);
  }

  const monopoly = devs.includes('monopoly') && bestBy(RESOURCES, r => inCirculation(state, p, r));
  const plenty = devs.includes('yearOfPlenty');
  let move = null, best = 0;
  function consider(action, value) {
    if (action && value > best) {
      move = action;
      best = value;
    }
  }
  for (const { action, cost, value } of plans) {
    const need = missing(hand, cost);
    if (!need) consider(action, value);
    else {
      const trade = bankTradeFor(state, p, cost);
      if (trade) consider(trade, value - 3 * need);
      if (action.type === 'playDev') continue;
      if (plenty && RESOURCES.every(r => hand[r] + state.bank[r] >= (cost[r] || 0))) {
        const take = plentyFor(state, hand, cost, prod);
        if (take && need <= 2) consider(take, value - 1);
        else if (take && level === 5) {
          const after = { ...hand };
          for (const r of take.resources) after[r]++;
          if (bankTradeFor(state, p, cost, after)) consider(take, value - 1 - 3 * (need - 2));
        }
      }
      if (monopoly) {
        for (const r of RESOURCES) {
          const count = inCirculation(state, p, r);
          if (!count) continue;
          const after = { ...hand, [r]: hand[r] + count };
          const remaining = missing(after, cost);
          if (remaining && (level < 5 || !bankTradeFor(state, p, cost, after))) continue;
          consider({ type: 'playDev', card: 'monopoly', resource: r }, value + count - 3 - 3 * remaining);
        }
      }
    }
  }
  if (monopoly && inCirculation(state, p, monopoly) >= 3) {
    consider({ type: 'playDev', card: 'monopoly', resource: monopoly }, 24);
  }
  const goal = bestBy(plans.filter(t => missing(hand, t.cost)), t =>
    Math.min(60, t.value) / (1 + missing(hand, t.cost)) ** 2);
  return { move, target: goal?.cost };
}
