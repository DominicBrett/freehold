import test from 'node:test';
import assert from 'node:assert/strict';
import { GEO, generateMap, makeRng, vertexHarbors } from '../src/game/board.js';
import {
  createGame, applyAction, RuleError, longestRoadFor, totalVP, redactFor, tradeRatios,
  validSettlementSpots, piecesUsed, describeSub,
} from '../src/game/rules.js';
import { botAction } from '../src/game/bot.js';
import { RESOURCES, TERRAIN_POOL, NUMBER_POOL, handTotal, DEV_DECK, DEV_INFO, isVPCard } from '../src/game/constants.js';

const P = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, color: 'c' + i, avatar: i, isBot: true }));

test('geometry: 19 hexes, 54 vertices, 72 edges, 30 coastal edges', () => {
  assert.equal(GEO.hexes.length, 19);
  assert.equal(GEO.vertices.length, 54);
  assert.equal(GEO.edges.length, 72);
  assert.equal(GEO.coastal.length, 30);
  for (const v of GEO.vertices) assert.ok(v.neighbors.length >= 2 && v.neighbors.length <= 3);
});

test('map uses the standard tile set with no adjacent 6/8', () => {
  for (let s = 1; s < 200; s++) {
    const m = generateMap(s);
    assert.deepEqual(m.hexes.map((h) => h.terrain).sort(), TERRAIN_POOL.slice().sort());
    assert.deepEqual(m.hexes.map((h) => h.number).filter((n) => n != null).sort((a, b) => a - b), NUMBER_POOL);
    const desert = m.hexes.find((h) => h.terrain === 'desert');
    assert.equal(desert.number, null);
    for (const h of GEO.hexes) {
      const n = m.hexes[h.id].number;
      if (n === 6 || n === 8) for (const nb of h.neighbors) assert.ok(![6, 8].includes(m.hexes[nb].number));
    }
    assert.equal(m.harbors.length, 9);
    const hv = vertexHarbors(m);
    assert.equal(Object.keys(hv).length, 18, 'harbors never share a vertex');
  }
});

test('same seed reproduces the same map', () => {
  assert.deepEqual(generateMap(42), generateMap(42));
});

function setupGame(seed = 7, n = 4) {
  return createGame({ players: P(n), seed, startingPlayer: 0, rng: makeRng(seed) });
}

test('setup snake order and second-settlement resources', () => {
  let s = setupGame();
  assert.deepEqual(s.setupOrder, [0, 1, 2, 3, 3, 2, 1, 0]);
  const rng = makeRng(1);
  const seen = [];
  while (s.phase === 'setup') {
    seen.push(s.current);
    const a = botAction(s, s.current);
    s = applyAction(s, s.current, a, rng);
  }
  assert.equal(s.phase, 'play');
  assert.equal(s.current, 0);
  assert.equal(s.sub, 'roll');
  // each player has 2 settlements & 2 roads
  for (let i = 0; i < 4; i++) {
    const u = piecesUsed(s, i);
    assert.equal(u.settlement, 2);
    assert.equal(u.road, 2);
    assert.ok(handTotal(s.players[i].hand) <= 3);
  }
});

test('distance rule is enforced', () => {
  let s = setupGame();
  const v = 10;
  s = applyAction(s, 0, { type: 'placeSettlement', vertex: v });
  const e = GEO.vertices[v].edges[0];
  s = applyAction(s, 0, { type: 'placeRoad', edge: e });
  const nb = GEO.vertices[v].neighbors[0];
  assert.throws(() => applyAction(s, 1, { type: 'placeSettlement', vertex: nb }), RuleError);
  assert.throws(() => applyAction(s, 1, { type: 'placeSettlement', vertex: v }), RuleError);
  assert.ok(!validSettlementSpots(s, 1, true).includes(nb));
});

test('setup road must touch the new settlement', () => {
  let s = setupGame();
  s = applyAction(s, 0, { type: 'placeSettlement', vertex: 10 });
  const far = GEO.edges.find((e) => e.a !== 10 && e.b !== 10).id;
  assert.throws(() => applyAction(s, 0, { type: 'placeRoad', edge: far }), RuleError);
});

test('wrong player cannot act', () => {
  const s = setupGame();
  assert.throws(() => applyAction(s, 1, { type: 'placeSettlement', vertex: 0 }), RuleError);
});

test('longest road counts a trail and is broken by opponent settlement', () => {
  let s = setupGame();
  s.phase = 'play';
  // build a straight-ish path of 5 edges for player 0
  const path = [];
  let v = GEO.coastal[0].a;
  const usedV = new Set([v]);
  while (path.length < 5) {
    const eid = GEO.vertices[v].edges.find((e) => {
      const ed = GEO.edges[e];
      const o = ed.a === v ? ed.b : ed.a;
      return !usedV.has(o);
    });
    const ed = GEO.edges[eid];
    const o = ed.a === v ? ed.b : ed.a;
    path.push({ eid, from: v, to: o });
    usedV.add(o);
    v = o;
  }
  for (const p of path) s.roads[p.eid] = 0;
  assert.equal(longestRoadFor(s, 0), 5);
  // opponent settles in the middle
  s.buildings[path[2].to] = { owner: 1, type: 'settlement' };
  assert.equal(longestRoadFor(s, 0), 3);
  // own settlement does not break
  s.buildings[path[2].to] = { owner: 0, type: 'settlement' };
  assert.equal(longestRoadFor(s, 0), 5);
});

test('longest road loop counted correctly (6-cycle around a hex = 6)', () => {
  const s = setupGame();
  for (const e of GEO.hexes[9].edges) s.roads[e] = 2;
  assert.equal(longestRoadFor(s, 2), 6);
});

test('harbor ratios', () => {
  const s = setupGame();
  const h = s.board.harbors.find((x) => x.type !== 'any');
  s.buildings[GEO.edges[h.edge].a] = { owner: 0, type: 'settlement' };
  const r = tradeRatios(s, 0);
  assert.equal(r[h.type], 2);
  for (const x of RESOURCES) if (x !== h.type) assert.equal(r[x], 4);
  const g = s.board.harbors.find((x) => x.type === 'any');
  s.buildings[GEO.edges[g.edge].b] = { owner: 0, type: 'settlement' };
  const r2 = tradeRatios(s, 0);
  for (const x of RESOURCES) if (x !== h.type) assert.equal(r2[x], 3);
});

test('dev card cannot be played the turn it was bought', () => {
  let s = setupGame();
  s.phase = 'play';
  s.sub = 'main';
  s.current = 0;
  s.turnNumber = 5;
  s.players[0].hand = { timber: 0, clay: 0, wool: 1, grain: 1, ore: 1 };
  s.devDeck.push('knight');
  s = applyAction(s, 0, { type: 'buyDev' });
  assert.equal(s.players[0].dev.length, 1);
  assert.throws(() => applyAction(s, 0, { type: 'playDev', card: 'knight' }), RuleError);
  s.turnNumber = 6;
  s = applyAction(s, 0, { type: 'playDev', card: 'knight' });
  assert.equal(s.sub, 'moveRaider');
  assert.throws(() => applyAction(s, 0, { type: 'moveRaider', hex: s.raider }), RuleError);
});

test('only one dev card per turn', () => {
  let s = setupGame();
  s.phase = 'play';
  s.sub = 'main';
  s.turnNumber = 5;
  s.players[0].dev = [{ type: 'monopoly', turn: 1 }, { type: 'monopoly', turn: 1 }];
  s = applyAction(s, 0, { type: 'playDev', card: 'monopoly', resource: 'ore' });
  assert.throws(() => applyAction(s, 0, { type: 'playDev', card: 'monopoly', resource: 'ore' }), RuleError);
});

test('monopoly collects all of a resource', () => {
  let s = setupGame();
  s.phase = 'play';
  s.sub = 'main';
  s.turnNumber = 5;
  s.players[0].dev = [{ type: 'monopoly', turn: 1 }];
  s.players[1].hand.ore = 3;
  s.players[2].hand.ore = 2;
  s = applyAction(s, 0, { type: 'playDev', card: 'monopoly', resource: 'ore' });
  assert.equal(s.players[0].hand.ore, 5);
  assert.equal(s.players[1].hand.ore, 0);
});

const seqRng = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

test('rolling 7 forces discards of half (rounded down) above 7 cards', () => {
  let s = setupGame();
  s.phase = 'play';
  s.sub = 'roll';
  s.current = 0;
  s.players[1].hand = { timber: 3, clay: 3, wool: 3, grain: 0, ore: 0 }; // 9 -> discard 4
  s.players[2].hand = { timber: 7, clay: 0, wool: 0, grain: 0, ore: 0 }; // 7 -> safe
  s = applyAction(s, 0, { type: 'roll' }, seqRng([0.4, 0.55]));
  assert.equal(s.dice[0] + s.dice[1], 7);
  assert.equal(s.sub, 'discard');
  assert.deepEqual(s.discards, { 1: 4 });
  assert.throws(() => applyAction(s, 1, { type: 'discard', resources: { timber: 3 } }), RuleError);
  assert.throws(() => applyAction(s, 0, { type: 'moveRaider', hex: 0 }), RuleError);
  s = applyAction(s, 1, { type: 'discard', resources: { timber: 2, clay: 2 } });
  assert.equal(s.sub, 'moveRaider');
  assert.equal(handTotal(s.players[1].hand), 5);
});

test('the Robber blocks production and steals one card', () => {
  let s = setupGame();
  s.phase = 'play';
  s.current = 0;
  const hex = s.board.hexes.findIndex((h) => h.number === 8);
  const vid = GEO.hexes[hex].vertices[0];
  s.buildings[vid] = { owner: 1, type: 'city' };
  s.players[1].hand.wool = 1;
  s.sub = 'moveRaider';
  s.afterRaider = 'main';
  assert.equal(describeSub(s), 'Move the Robber');
  assert.match(DEV_INFO.knight.text, /Move the Robber/);
  s = applyAction(s, 0, { type: 'moveRaider', hex }, () => 0);
  assert.ok(s.log.some(line => line.includes('moved the Robber')));
  // only one target -> automatic steal
  assert.equal(s.players[0].hand.wool, 1);
  assert.equal(s.players[1].hand.wool, 0);
  assert.equal(s.sub, 'main');
  // production on 8 is blocked by the Robber
  s.sub = 'roll';
  s = applyAction(s, 0, { type: 'roll' }, seqRng([0.5, 0.5])); // 4+4
  assert.equal(s.dice[0] + s.dice[1], 8);
  assert.equal(handTotal(s.players[1].hand), 0);
  // move the Robber away and roll 8 again to produce 2
  s.raider = s.board.hexes.findIndex((h) => h.terrain === 'desert');
  s.sub = 'roll';
  s = applyAction(s, 0, { type: 'roll' }, seqRng([0.5, 0.5]));
  assert.ok(handTotal(s.players[1].hand) >= 2, 'city should produce 2');
});

test('bank shortage: nobody receives if multiple players need more than available', () => {
  let s = setupGame();
  s.phase = 'play';
  s.current = 0;
  s.sub = 'roll';
  const hex = s.board.hexes.findIndex((h) => h.number === 8);
  s.raider = s.board.hexes.findIndex((h) => h.terrain === 'desert');
  const [v0, , v2] = GEO.hexes[hex].vertices;
  s.buildings[v0] = { owner: 1, type: 'city' };
  s.buildings[v2] = { owner: 2, type: 'city' };
  const r = { forest: 'timber', hills: 'clay', pasture: 'wool', fields: 'grain', mountains: 'ore' }[s.board.hexes[hex].terrain];
  // keep conservation: move the rest of the bank into player 3's hand
  s.players[3].hand[r] = 16;
  s.bank[r] = 3;
  s = applyAction(s, 0, { type: 'roll' }, seqRng([0.5, 0.5]));
  assert.equal(s.players[1].hand[r], 0);
  assert.equal(s.players[2].hand[r], 0);
  assert.equal(s.bank[r], 3);
});

test('bank shortage with a single recipient gives what remains', () => {
  let s = setupGame();
  s.phase = 'play';
  s.current = 0;
  s.sub = 'roll';
  const hex = s.board.hexes.findIndex((h) => h.number === 8);
  s.raider = s.board.hexes.findIndex((h) => h.terrain === 'desert');
  s.buildings[GEO.hexes[hex].vertices[0]] = { owner: 1, type: 'city' };
  const r = { forest: 'timber', hills: 'clay', pasture: 'wool', fields: 'grain', mountains: 'ore' }[s.board.hexes[hex].terrain];
  s.players[3].hand[r] = 18;
  s.bank[r] = 1;
  s = applyAction(s, 0, { type: 'roll' }, seqRng([0.5, 0.5]));
  assert.equal(s.players[1].hand[r], 1);
  assert.equal(s.bank[r], 0);
});

test('domestic trade flow', () => {
  let s = setupGame();
  s.phase = 'play';
  s.sub = 'main';
  s.current = 0;
  s.players[0].hand.timber = 2;
  s.players[2].hand.ore = 1;
  s = applyAction(s, 0, { type: 'offerTrade', give: { timber: 2 }, want: { ore: 1 } });
  assert.throws(() => applyAction(s, 1, { type: 'respondTrade', id: s.trade.id, accept: true }), RuleError);
  s = applyAction(s, 2, { type: 'respondTrade', id: s.trade.id, accept: true });
  assert.throws(() => applyAction(s, 0, { type: 'confirmTrade', id: s.trade.id, with: 1 }), RuleError);
  s = applyAction(s, 0, { type: 'confirmTrade', id: s.trade.id, with: 2 });
  assert.equal(s.players[0].hand.ore, 1);
  assert.equal(s.players[2].hand.timber, 2);
  assert.equal(s.trade, null);
  assert.throws(() => applyAction(s, 0, { type: 'offerTrade', give: { ore: 1 }, want: {} }), RuleError);
});

test('maritime trade 4:1', () => {
  let s = setupGame();
  s.phase = 'play';
  s.sub = 'main';
  s.players[0].hand.grain = 4;
  s = applyAction(s, 0, { type: 'bankTrade', give: 'grain', get: 'ore' });
  assert.equal(s.players[0].hand.grain, 0);
  assert.equal(s.players[0].hand.ore, 1);
  assert.throws(() => applyAction(s, 0, { type: 'bankTrade', give: 'grain', get: 'ore' }), RuleError);
});

test('cannot build or trade before rolling', () => {
  let s = setupGame();
  s.phase = 'play';
  s.sub = 'roll';
  s.players[0].hand = { timber: 5, clay: 5, wool: 5, grain: 5, ore: 5 };
  assert.throws(() => applyAction(s, 0, { type: 'buyDev' }), RuleError);
  assert.throws(() => applyAction(s, 0, { type: 'bankTrade', give: 'timber', get: 'ore' }), RuleError);
  assert.throws(() => applyAction(s, 0, { type: 'endTurn' }), RuleError);
});

test('largest army needs 3 and must be exceeded to take it', () => {
  let s = setupGame();
  s.phase = 'play';
  s.turnNumber = 10;
  const play = (p) => {
    s.current = p;
    s.sub = 'main';
    s.devPlayed = false;
    s.players[p].dev.push({ type: 'knight', turn: 1 });
    s = applyAction(s, p, { type: 'playDev', card: 'knight' });
    const target = s.raider === 0 ? 1 : 0;
    s = applyAction(s, p, { type: 'moveRaider', hex: target }, () => 0);
    assert.equal(s.sub, 'main');
  };
  play(0); play(0);
  assert.equal(s.largestArmy, null);
  play(0);
  assert.equal(s.largestArmy, 0);
  play(1); play(1); play(1);
  assert.equal(s.largestArmy, 0, 'tie does not take it');
  play(1);
  assert.equal(s.largestArmy, 1);
});

test('redaction hides other hands and dev cards', () => {
  const s = setupGame();
  s.players[1].hand.ore = 3;
  s.players[1].dev = [{ type: 'library', turn: 0 }];
  const v = redactFor(s, 0);
  assert.equal(v.players[1].hand, null);
  assert.equal(v.players[1].handCount, 3);
  assert.equal(v.players[1].devCount, 1);
  assert.equal(v.players[1].dev.length, 0);
  assert.equal(v.devDeck.length, 0);
  assert.equal(totalVP(v, 1), 0);
  assert.ok(v.players[0].hand);
});

function checkInvariants(s) {
  for (const r of RESOURCES) {
    const total = s.bank[r] + s.players.reduce((a, p) => a + p.hand[r], 0);
    assert.equal(total, 19, `resource ${r} not conserved`);
    assert.ok(s.bank[r] >= 0);
    for (const p of s.players) assert.ok(p.hand[r] >= 0);
  }
  for (let i = 0; i < s.players.length; i++) {
    const u = piecesUsed(s, i);
    assert.ok(u.settlement <= 5 && u.city <= 4 && u.road <= 15);
  }
  for (const vid of Object.keys(s.buildings)) {
    for (const n of GEO.vertices[vid].neighbors) assert.ok(!s.buildings[n], 'distance rule violated');
  }
}

test('hundreds of simulated bot games finish legally', () => {
  for (let g = 0; g < 300; g++) {
    const rng = makeRng(1000 + g);
    const n = 2 + (g % 3);
    let s = createGame({ players: P(n), seed: 5000 + g, rng });
    const memos = s.players.map(() => ({}));
    let steps = 0;
    while (s.phase !== 'ended' && steps < 20000) {
      let acted = false;
      for (let p = 0; p < n; p++) {
        const a = botAction(s, p, memos[p]);
        if (!a) continue;
        s = applyAction(s, p, a, rng);
        acted = true;
        break;
      }
      if (!acted) memos.forEach((m) => (m.offerTime = 0)); // expire waiting trade offers
      steps++;
      if (steps % 25 === 0) checkInvariants(s);
    }
    checkInvariants(s);
    assert.equal(s.phase, 'ended', `game ${g} did not finish (${steps} steps)`);
    assert.ok(totalVP(s, s.winner) >= s.winPoints);
  }
});

test('development deck: 14 knights, 6 progress, 5 distinct victory point cards', () => {
  assert.equal(DEV_DECK.length, 25);
  const by = (k) => DEV_DECK.filter((t) => DEV_INFO[t].kind === k);
  assert.equal(by('knight').length, 14);
  assert.equal(by('progress').length, 6);
  for (const t of ['roadBuilding', 'yearOfPlenty', 'monopoly']) assert.equal(DEV_DECK.filter((x) => x === t).length, 2);
  const vps = by('vp');
  assert.deepEqual([...new Set(vps)].sort(), ['chapel', 'greatHall', 'library', 'market', 'university']);
  for (const t of Object.keys(DEV_INFO)) assert.equal(DEV_DECK.filter((x) => x === t).length, DEV_INFO[t].count);
});

test('each victory point card counts 1 VP', () => {
  let s = createGame({ players: P(2), seed: 7 });
  const before = totalVP(s, 0);
  s.players[0].dev = ['university', 'chapel'].map((type) => ({ type, turn: 0 }));
  assert.ok(isVPCard('chapel'));
  assert.equal(totalVP(s, 0), before + 2);
});
