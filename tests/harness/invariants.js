// Structural invariants that must hold for every full (unredacted) game state.
import { GEO } from '../../src/game/board.js';
import {
  RESOURCES, BANK_PER_RESOURCE, PIECE_LIMITS, DEV_INFO, LONGEST_ROAD_MIN, LARGEST_ARMY_MIN, handTotal,
} from '../../src/game/constants.js';
import { piecesUsed, longestRoadFor, totalVP, redactFor } from '../../src/game/rules.js';
import { HarnessError } from './refs.js';

const SUBS = ['setupSettlement', 'setupRoad', 'roll', 'main', 'discard', 'moveRaider', 'steal', 'roadBuilding'];

/** Returns a list of human-readable violations (empty when the state is sound). */
export function findViolations(s) {
  const out = [];
  const bad = (m) => out.push(m);
  const n = s.players.length;

  // Resources: conserved, never negative
  for (const r of RESOURCES) {
    if (!Number.isInteger(s.bank[r]) || s.bank[r] < 0) bad(`bank ${r} is ${s.bank[r]}`);
    let total = s.bank[r];
    s.players.forEach((p, i) => {
      if (!p.hand) return bad(`player ${i} hand is missing (redacted state?)`);
      if (!Number.isInteger(p.hand[r]) || p.hand[r] < 0) bad(`player ${i} ${r} is ${p.hand[r]}`);
      total += p.hand[r];
    });
    if (total !== BANK_PER_RESOURCE) bad(`${r} not conserved: ${total} in play, expected ${BANK_PER_RESOURCE}`);
  }

  // Pieces: limits, valid ids, distance rule, connected road networks
  for (let i = 0; i < n; i++) {
    const u = piecesUsed(s, i);
    for (const k of ['settlement', 'city', 'road']) if (u[k] > PIECE_LIMITS[k]) bad(`player ${i} uses ${u[k]} ${k}s (limit ${PIECE_LIMITS[k]})`);
  }
  for (const [vid, b] of Object.entries(s.buildings)) {
    const v = GEO.vertices[vid];
    if (!v) { bad(`building on unknown vertex ${vid}`); continue; }
    if (!(b.owner >= 0 && b.owner < n)) bad(`building at ${vid} has bad owner ${b.owner}`);
    if (b.type !== 'settlement' && b.type !== 'city') bad(`building at ${vid} has bad type ${b.type}`);
    for (const nb of v.neighbors) if (s.buildings[nb]) bad(`distance rule: buildings at adjacent vertices ${vid} and ${nb}`);
  }
  for (const [eid, o] of Object.entries(s.roads)) {
    if (!GEO.edges[eid]) bad(`road on unknown edge ${eid}`);
    if (!(o >= 0 && o < n)) bad(`road ${eid} has bad owner ${o}`);
  }
  for (let p = 0; p < n; p++) for (const comp of roadComponents(s, p)) {
    if (!comp.vertices.some((v) => s.buildings[v]?.owner === p)) bad(`player ${p} roads [${comp.edges.join(',')}] connect to none of their buildings`);
  }

  // Development cards: never more of a type than the deck started with
  const counts = {};
  for (const c of s.devDeck) counts[c] = (counts[c] || 0) + 1;
  s.players.forEach((p) => {
    for (const d of p.dev) counts[d.type] = (counts[d.type] || 0) + 1;
    counts.knight = (counts.knight || 0) + p.knights;
  });
  for (const [t, c] of Object.entries(counts)) {
    if (!DEV_INFO[t]) bad(`unknown development card ${t}`);
    else if (c > DEV_INFO[t].count) bad(`${c} ${t} cards exist (deck had ${DEV_INFO[t].count})`);
  }

  // Awards
  const lengths = s.players.map((_, i) => longestRoadFor(s, i));
  if (JSON.stringify(lengths) !== JSON.stringify(s.roadLengths)) bad(`roadLengths ${JSON.stringify(s.roadLengths)} but actual ${JSON.stringify(lengths)}`);
  if (s.longestRoad != null) {
    const h = s.longestRoad;
    if (lengths[h] < LONGEST_ROAD_MIN) bad(`longest road holder ${h} has only ${lengths[h]} segments`);
    if (lengths.some((l, i) => i !== h && l > lengths[h])) bad(`longest road holder ${h} (${lengths[h]}) is beaten: ${JSON.stringify(lengths)}`);
  } else {
    const max = Math.max(...lengths);
    if (max >= LONGEST_ROAD_MIN && lengths.filter((l) => l === max).length === 1) bad(`nobody holds longest road but player ${lengths.indexOf(max)} leads alone with ${max}`);
  }
  if (s.largestArmy != null) {
    const k = s.players.map((p) => p.knights);
    const h = s.largestArmy;
    if (k[h] < LARGEST_ARMY_MIN) bad(`largest army holder ${h} has only ${k[h]} knights`);
    if (k.some((x, i) => i !== h && x > k[h])) bad(`largest army holder ${h} is beaten: ${JSON.stringify(k)}`);
  }

  // Phase / turn bookkeeping
  if (!(s.current >= 0 && s.current < n)) bad(`current player ${s.current} out of range`);
  if (!(s.raider >= 0 && s.raider < GEO.hexes.length)) bad(`Robber on unknown hex ${s.raider}`);
  if (!['setup', 'play', 'ended'].includes(s.phase)) bad(`unknown phase ${s.phase}`);
  if (s.phase !== 'ended' && !SUBS.includes(s.sub)) bad(`unknown sub-phase ${s.sub}`);
  if (s.phase === 'setup' && !['setupSettlement', 'setupRoad'].includes(s.sub)) bad(`setup phase with sub ${s.sub}`);
  if (s.phase === 'play' && s.sub.startsWith('setup')) bad(`play phase with sub ${s.sub}`);
  if (s.sub === 'discard' && s.phase === 'play') {
    const ks = Object.keys(s.discards);
    if (!ks.length) bad('discard sub-phase but nobody owes a discard');
    for (const k of ks) if (handTotal(s.players[k].hand) < s.discards[k]) bad(`player ${k} owes ${s.discards[k]} but holds ${handTotal(s.players[k].hand)}`);
  } else if (Object.keys(s.discards || {}).length) bad(`discards ${JSON.stringify(s.discards)} outside the discard sub-phase`);
  if (s.freeRoads > 0 && s.sub !== 'roadBuilding') bad(`${s.freeRoads} free roads outside roadBuilding`);
  if (s.trade) {
    const t = s.trade;
    const covers = (hand, need) => RESOURCES.every((r) => hand[r] >= (need[r] || 0));
    if (t.from !== s.current) bad(`open trade from ${t.from} on player ${s.current}'s turn`);
    if (!covers(s.players[t.from].hand, t.give)) bad(`open trade: offerer ${t.from} no longer holds the offered cards`);
    s.players.forEach((pl, i) => {
      if (i !== t.from && (pl.openToTrades === false) !== (t.responses[i] === 'closed')) bad(`trade preference mismatch for player ${i}`);
    });
    for (const [o, r] of Object.entries(t.responses)) {
      if (r === 'accept' && !covers(s.players[o].hand, t.want)) bad(`open trade: player ${o} accepted but cannot pay`);
      if ((r === 'counter') !== !!t.counters[o]) bad(`counteroffer mismatch for player ${o}`);
    }
    for (const [o, counter] of Object.entries(t.counters)) {
      if (t.responses[o] !== 'counter' || Number(o) === t.from) bad(`invalid counteroffer from ${o}`);
      if (!covers(s.players[o].hand, counter.give)) bad(`counteroffer: player ${o} cannot pay`);
    }
  }
  if (s.phase === 'ended') {
    if (s.winner == null) bad('game ended without a winner');
    else if (totalVP(s, s.winner) < s.winPoints) bad(`winner ${s.winner} has ${totalVP(s, s.winner)} VP < ${s.winPoints}`);
  } else if (s.winner != null) bad(`winner set to ${s.winner} while phase is ${s.phase}`);
  // Note: a non-current player may sit at >= winPoints (e.g. after gaining an award
  // off-turn); the engine only declares a win on that player's own turn.
  return out;
}

function roadComponents(s, p) {
  const owned = Object.entries(s.roads).filter(([, o]) => o === p).map(([e]) => Number(e));
  const left = new Set(owned);
  const comps = [];
  while (left.size) {
    const [first] = left;
    left.delete(first);
    const edges = [first];
    const verts = new Set([GEO.edges[first].a, GEO.edges[first].b]);
    const stack = [...verts];
    while (stack.length) {
      const v = stack.pop();
      for (const e of GEO.vertices[v].edges) {
        if (!left.has(e)) continue;
        left.delete(e);
        edges.push(e);
        for (const w of [GEO.edges[e].a, GEO.edges[e].b]) if (!verts.has(w)) { verts.add(w); stack.push(w); }
      }
    }
    comps.push({ edges, vertices: [...verts] });
  }
  return comps;
}

/** Checks that a viewer's redacted state leaks no hidden information. */
export function findLeaks(full, viewer) {
  const v = redactFor(full, viewer);
  const out = [];
  if (v.devDeck.length) out.push('dev deck contents visible');
  if (full.phase === 'ended') return out;
  if (v.trade && viewer !== v.trade.from && v.players[viewer]?.openToTrades === false) out.push('offer sent to a closed player');
  if (v.trade && viewer !== v.trade.from && Object.keys(v.trade.counters).some((o) => Number(o) !== viewer)) {
    out.push(`private counteroffer visible to ${viewer}`);
  }
  v.players.forEach((p, i) => {
    if (i === viewer) return;
    if (p.hand != null) out.push(`player ${i} hand visible to ${viewer}`);
    if (p.dev.length) out.push(`player ${i} dev cards visible to ${viewer}`);
  });
  for (const e of v.events) if (e.secret && e.player !== viewer && e.target !== viewer) out.push(`secret ${e.type} event visible to ${viewer}`);
  return out;
}

export function assertSound(state, context = '') {
  const v = findViolations(state);
  if (v.length) throw new HarnessError(`Invariant violated${context ? ` after ${context}` : ''}:\n  - ${v.join('\n  - ')}`);
}
