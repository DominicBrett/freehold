// Legal-action enumeration.
//
// legalActions() builds the list from the engine's query helpers (the same ones
// the UI uses to highlight spots). bruteForceLegal() instead tries every action in
// a large candidate universe against applyAction. Comparing the two finds places
// where the helpers and the rules disagree.
import { GEO } from '../../src/game/board.js';
import { RESOURCES, COSTS, emptyHand } from '../../src/game/constants.js';
import {
  applyAction, RuleError, validSettlementSpots, validRoadSpots, validCitySpots, piecesLeft,
  playableDev, stealTargets, tradeRatios,
} from '../../src/game/rules.js';

const has = (hand, cost) => Object.entries(cost).every(([r, n]) => (hand[r] || 0) >= n);

/** Every way to discard `count` cards from `hand` (capped at `limit` options). */
export function discardOptions(hand, count, limit = 60) {
  const out = [];
  const cur = emptyHand();
  (function rec(i, left) {
    if (out.length >= limit) return;
    if (i === RESOURCES.length) {
      if (left === 0) out.push({ ...cur });
      return;
    }
    const r = RESOURCES[i];
    for (let k = Math.min(hand[r], left); k >= 0; k--) {
      cur[r] = k;
      rec(i + 1, left - k);
    }
    cur[r] = 0;
  })(0, count);
  return out;
}

function devOptions(state, p) {
  const out = [];
  for (const card of playableDev(state, p)) {
    if (card === 'monopoly') for (const r of RESOURCES) out.push({ type: 'playDev', card, resource: r });
    else if (card === 'yearOfPlenty') {
      for (let i = 0; i < RESOURCES.length; i++) for (let j = i; j < RESOURCES.length; j++) {
        const a = RESOURCES[i], b = RESOURCES[j];
        if (a === b ? state.bank[a] >= 2 : state.bank[a] >= 1 && state.bank[b] >= 1) out.push({ type: 'playDev', card, resources: [a, b] });
      }
    } else out.push({ type: 'playDev', card });
  }
  return out;
}

/**
 * Legal actions for player p in a full state.
 * Options: offers (include 1-for-1 offers, counters and trade preferences, default false),
 *          discardLimit (max discard combinations, default 60).
 */
export function legalActions(state, p, { offers = false, discardLimit = 60 } = {}) {
  const out = [];
  if (state.phase === 'ended') return out;
  const pl = state.players[p];
  const hand = pl.hand;
  const t = state.trade;

  if (state.phase === 'play' && state.sub === 'discard' && state.discards[p]) {
    for (const r of discardOptions(hand, state.discards[p], discardLimit)) out.push({ type: 'discard', resources: r });
  }
  if (offers && t && t.from !== p) out.push({ type: 'setTradeOpen', open: !pl.openToTrades });
  if (state.phase === 'play' && t && t.from !== p && pl.openToTrades !== false) {
    if (has(hand, t.want)) out.push({ type: 'respondTrade', id: t.id, accept: true });
    out.push({ type: 'respondTrade', id: t.id, accept: false });
    if (offers) for (const give of RESOURCES) for (const want of RESOURCES) {
      if (give === want || !hand[give]) continue;
      if (RESOURCES.every((r) => t.want[r] === Number(r === give) && t.give[r] === Number(r === want))) continue;
      out.push({ type: 'counterTrade', id: t.id, give: { [give]: 1 }, want: { [want]: 1 } });
    }
  }
  if (state.current !== p) return out;

  if (t) for (const [o, counter] of Object.entries(t.counters)) {
    const reply = { id: t.id, with: Number(o), counterId: counter.id };
    out.push({ type: 'rejectCounter', ...reply });
    if (state.sub === 'main' && has(hand, counter.want) && has(state.players[o].hand, counter.give)) {
      out.push({ type: 'confirmTrade', ...reply });
    }
  }
  const left = piecesLeft(state, p);
  switch (state.sub) {
    case 'setupSettlement':
      for (const v of validSettlementSpots(state, p, true)) out.push({ type: 'placeSettlement', vertex: v });
      break;
    case 'setupRoad':
      for (const e of validRoadSpots(state, p)) out.push({ type: 'placeRoad', edge: e });
      break;
    case 'roll':
      out.push({ type: 'roll' }, ...devOptions(state, p));
      break;
    case 'moveRaider':
      for (const h of GEO.hexes) if (h.id !== state.raider) out.push({ type: 'moveRaider', hex: h.id });
      break;
    case 'steal':
      for (const target of stealTargets(state, p)) out.push({ type: 'steal', target });
      break;
    case 'roadBuilding':
      if (left.road > 0) for (const e of validRoadSpots(state, p)) out.push({ type: 'placeRoad', edge: e });
      out.push({ type: 'endRoadBuilding' });
      break;
    case 'main': {
      if (left.road > 0 && has(hand, COSTS.road)) for (const e of validRoadSpots(state, p)) out.push({ type: 'placeRoad', edge: e });
      if (left.settlement > 0 && has(hand, COSTS.settlement)) for (const v of validSettlementSpots(state, p)) out.push({ type: 'placeSettlement', vertex: v });
      if (left.city > 0 && has(hand, COSTS.city)) for (const v of validCitySpots(state, p)) out.push({ type: 'placeCity', vertex: v });
      if (state.devDeck.length && has(hand, COSTS.dev)) out.push({ type: 'buyDev' });
      out.push(...devOptions(state, p));
      const ratios = tradeRatios(state, p);
      for (const give of RESOURCES) for (const get of RESOURCES) {
        if (give !== get && hand[give] >= ratios[give] && state.bank[get] >= 1) out.push({ type: 'bankTrade', give, get });
      }
      if (t) {
        for (const [o, resp] of Object.entries(t.responses)) {
          if (resp === 'accept' && has(hand, t.give) && has(state.players[o].hand, t.want)) out.push({ type: 'confirmTrade', id: t.id, with: Number(o) });
        }
        out.push({ type: 'cancelTrade' });
      }
      const partner = state.players.some((other, i) => i !== p && other.openToTrades !== false);
      if (offers && partner) for (const give of RESOURCES) for (const want of RESOURCES) {
        if (give === want || hand[give] < 1) continue;
        out.push({ type: 'offerTrade', give: { ...emptyHand(), [give]: 1 }, want: { ...emptyHand(), [want]: 1 } });
      }
      out.push({ type: 'endTurn' });
      break;
    }
    default:
      break;
  }
  if (t && state.sub !== 'main' && state.current === p) out.push({ type: 'cancelTrade' });
  return out;
}

/** True if applyAction accepts the action (state untouched). */
export function isLegal(state, p, action) {
  try {
    applyAction(state, p, action, () => 0.5);
    return true;
  } catch (e) {
    if (e instanceof RuleError) return false;
    throw e;
  }
}

/** Every action applyAction accepts from a broad candidate universe (no offerTrade). */
export function bruteForceLegal(state, p) {
  const cand = [];
  for (const v of GEO.vertices) cand.push({ type: 'placeSettlement', vertex: v.id }, { type: 'placeCity', vertex: v.id });
  for (const e of GEO.edges) cand.push({ type: 'placeRoad', edge: e.id });
  for (const h of GEO.hexes) cand.push({ type: 'moveRaider', hex: h.id });
  for (let i = 0; i < state.players.length; i++) cand.push({ type: 'steal', target: i });
  for (const type of ['roll', 'endTurn', 'buyDev', 'endRoadBuilding']) cand.push({ type });
  for (const card of ['knight', 'roadBuilding', 'university', 'market', 'greatHall', 'chapel', 'library']) cand.push({ type: 'playDev', card });
  for (const r of RESOURCES) cand.push({ type: 'playDev', card: 'monopoly', resource: r });
  for (let i = 0; i < RESOURCES.length; i++) for (let j = i; j < RESOURCES.length; j++) cand.push({ type: 'playDev', card: 'yearOfPlenty', resources: [RESOURCES[i], RESOURCES[j]] });
  for (const give of RESOURCES) for (const get of RESOURCES) cand.push({ type: 'bankTrade', give, get });
  const hand = state.players[p].hand;
  if (state.discards?.[p]) for (const r of discardOptions(hand, state.discards[p], 1e6)) cand.push({ type: 'discard', resources: r });
  if (state.trade) {
    cand.push({ type: 'respondTrade', id: state.trade.id, accept: true }, { type: 'respondTrade', id: state.trade.id, accept: false });
    for (let i = 0; i < state.players.length; i++) cand.push({ type: 'confirmTrade', id: state.trade.id, with: i });
    for (const [o, c] of Object.entries(state.trade.counters)) {
      for (const type of ['confirmTrade', 'rejectCounter']) cand.push({ type, id: state.trade.id, with: Number(o), counterId: c.id });
    }
    cand.push({ type: 'cancelTrade' });
  }
  // Legality never depends on the log, and stack traces are not needed: both make
  // the ~400 trial applyAction calls much cheaper.
  const slim = { ...state, log: [], events: [] };
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 0;
  try {
    return cand.filter((a) => isLegal(slim, p, a));
  } finally {
    Error.stackTraceLimit = limit;
  }
}

const key = (a) => JSON.stringify(a, Object.keys(a).sort());

/**
 * Compare legalActions with bruteForceLegal for one player.
 * Returns { missing: [...legal but not listed], extra: [...listed but rejected] }.
 * offerTrade is left out of both lists (its parameter space is unbounded).
 */
export function compareLegal(state, p) {
  const listed = legalActions(state, p, { discardLimit: 1e6 });
  const brute = bruteForceLegal(state, p);
  const L = new Map(listed.map((a) => [key(a), a]));
  const B = new Map(brute.map((a) => [key(a), a]));
  const missing = [...B.keys()].filter((k) => !L.has(k)).map((k) => B.get(k));
  const extra = [...L.keys()].filter((k) => !B.has(k)).map((k) => L.get(k));
  return { missing, extra };
}

/** Players who currently have at least one legal action. */
export function actors(state) {
  if (state.phase === 'ended') return [];
  return state.players.map((_, i) => i).filter((i) => legalActions(state, i).length > 0);
}
