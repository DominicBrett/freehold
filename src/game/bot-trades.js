import { COSTS, RESOURCES, emptyHand, handTotal } from './constants.js';
import { canAfford, handCount, publicVP, tradeRatios } from './rules.js';
import { bestBy, buildCosts, inCirculation, missing, production } from './bot-plans.js';

const one = r => ({ ...emptyHand(), [r]: 1 });

// All paths use the bot's perspective, including a counter to its own offer.
// A non-positive score means we should walk away. Never reroll a decision when
// a player repeats an offer.
function tradeEvaluator(state, p, other, level) {
  const hand = state.players[p].hand;
  const vp = publicVP(state, other);
  const ahead = vp > publicVP(state, p);
  const danger = vp + (level === 5 ? Math.min(2, state.players[other].dev.length) : 0);
  const costs = buildCosts(state, p);
  const prod = production(state, p);
  const ratios = tradeRatios(state, p);
  const rival = level === 5 && production(state, other);

  return (pay, receive) => {
    if (!canAfford(hand, pay)) return -Infinity;
    if (level === 1) return 1;
    const quantity = handTotal(pay);
    const extra = handTotal(receive) - quantity;
    if (extra < 0 || danger >= state.winPoints - 2) return -Infinity;
    const after = emptyHand();
    for (const r of RESOURCES) after[r] = hand[r] - pay[r] + receive[r];
    const spare = RESOURCES.every(r => !pay[r] || after[r] > 0);
    if (level === 2) return extra > 0 || spare ? 1 : -Infinity;

    // An equal card count can still give away an entire build for duplicates.
    // Use only the visible board and the offered cards to judge this risk.
    if (level >= 4 && quantity > 1) {
      const suppliesBuild = buildCosts(state, other).some(cost => {
        const shortfall = missing(pay, cost);
        return shortfall === 0 || (level === 5 && cost !== COSTS.road && shortfall === 1);
      });
      if (suppliesBuild) return -Infinity;
    }
    let progress = false, completes = false;
    for (const cost of costs) {
      const before = missing(hand, cost);
      const remaining = missing(after, cost);
      const point = cost === COSTS.city || cost === COSTS.settlement;
      if (point && before <= 1 && remaining > before) return -Infinity;
      if (remaining < before) {
        progress = true;
        if (!remaining) completes = true;
      }
    }
    if (!extra && !spare && !progress) return -Infinity;
    if (level >= 4 && !extra && !completes && (!progress || ahead)) return -Infinity;
    if (level === 5 && ahead && !extra && state.current === other) return -Infinity;

    // Price each successive copy separately. The last card of a resource
    // and a full set for a harbor exchange both carry a premium.
    let value = extra * 1.5 + (completes ? 2 : progress ? 0.45 : 0);
    for (const r of RESOURCES) {
      if (!pay[r] && !receive[r]) continue;
      const worth = n => Math.log1p(n) * (1 + 3 / (2 + prod[r]))
        + (level >= 4 ? 0.65 * Math.floor(n / ratios[r]) : 0);
      value += worth(after[r]) - worth(hand[r]);
      // Estimate what the partner gains from their visible production gaps.
      if (rival) value -= (pay[r] - receive[r]) * 2 / (2 + rival[r]);
    }
    return value - (level >= 4 && ahead ? 0.8 : 0.15);
  };
}

export function respondToOffer(state, p, level) {
  const t = state.trade;
  const score = tradeEvaluator(state, p, t.from, level);
  if (score(t.want, t.give) > 0) return { type: 'respondTrade', id: t.id, accept: true };

  // Only suggest a swap we would actually accept, even if the original
  // request was unaffordable or deliberately lopsided.
  const hand = state.players[p].hand;
  let counter = null, high = 0;
  for (const give of RESOURCES) {
    if (hand[give] < 2 || t.give[give]) continue;
    for (const want of RESOURCES) {
      if (!t.give[want]) continue;
      const value = score(one(give), one(want));
      if (value > high) {
        high = value;
        counter = { type: 'counterTrade', id: t.id, give: one(give), want: one(want) };
      }
    }
  }
  return counter ?? { type: 'respondTrade', id: t.id, accept: false };
}

export function resolveOffer(state, p, level, memo) {
  const t = state.trade;
  if (!canAfford(state.players[p].hand, t.give)) return { type: 'cancelTrade' };
  const waiting = Object.keys(t.responses).length < state.players.length - 1;
  if (waiting && memo.offerTime != null && (memo.now || Date.now)() - memo.offerTime < 20000) return null;
  let deal = null, high = 0;
  for (const [seat, response] of Object.entries(t.responses)) {
    if (response !== 'accept' && response !== 'counter') continue;
    const other = Number(seat);
    const counter = t.counters[seat];
    const pay = counter ? counter.want : t.give;
    const receive = counter ? counter.give : t.want;
    if (!canAfford(state.players[other].hand, receive)) continue;
    const score = tradeEvaluator(state, p, other, level)(pay, receive);
    if (score > high) {
      high = score;
      deal = { type: 'confirmTrade', id: t.id, with: other };
      if (counter) deal.counterId = counter.id;
    }
  }
  return deal ?? { type: 'cancelTrade' };
}

export function proposeTrade(state, p, level, target, memo) {
  if (!target || memo.offeredTurn === state.turnNumber) return null;
  const hand = state.players[p].hand;
  const prod = production(state, p);
  const need = bestBy(RESOURCES.filter(r => target[r] > hand[r]
    && (level < 4 || inCirculation(state, p, r) > 0)), r => -prod[r]);
  const finish = level === 5 && missing(hand, target) === 1;
  const spare = bestBy(RESOURCES.filter(r => hand[r] > Math.max(finish ? 0 : 1, target[r] || 0)),
    r => hand[r] + prod[r] / 10);
  if (!need || !spare) return null;
  const give = one(spare), want = one(need);
  const partner = state.players.some((pl, i) => i !== p && pl.openToTrades !== false
    && (level < 4 || handCount(state, i) > 0)
    && tradeEvaluator(state, p, i, level)(give, want) > 0);
  if (!partner) return null;
  memo.offeredTurn = state.turnNumber;
  memo.offerTime = (memo.now || Date.now)();
  return { type: 'offerTrade', give, want };
}
