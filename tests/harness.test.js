// Tests for the rules harness itself, plus every JSON scenario in tests/scenarios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join, relative } from 'path';
import { fileURLToPath } from 'url';
import { GEO } from '../src/game/board.js';
import { RuleError, rollDice } from '../src/game/rules.js';
import { RESOURCES } from '../src/game/constants.js';
import {
  Game, HarnessError, CORNERS, vertexId, edgeId, pathFrom, findHex, findVertices, diceFor, faceValue,
  stealValue, findViolations, findLeaks, legalActions, compareLegal, botGame, fuzz, runScenario,
  loadScenario, scenarioFiles, match,
} from './harness/index.js';

const here = dirname(fileURLToPath(import.meta.url));

test('corner names follow the drawn geometry', () => {
  for (const h of GEO.hexes) {
    const at = (c) => GEO.vertices[vertexId({ hex: h.id, corner: c })];
    assert.ok(at('N').y < h.y && Math.abs(at('N').x - h.x) < 1e-9);
    assert.ok(at('S').y > h.y && Math.abs(at('S').x - h.x) < 1e-9);
    assert.ok(at('NE').x > h.x && at('NE').y < h.y);
    assert.ok(at('SW').x < h.x && at('SW').y > h.y);
    CORNERS.forEach((c, i) => assert.equal(vertexId(`${h.id}:${c}`), h.vertices[i]));
  }
});

test('references resolve and reject bad input', () => {
  const h = GEO.hexes[4];
  assert.equal(edgeId([h.vertices[0], h.vertices[1]]), h.edges[0]);
  assert.equal(edgeId({ hex: 4, side: 3 }), h.edges[3]);
  assert.equal(edgeId(['4:NE', '4:SE']), h.edges[0]);
  assert.throws(() => edgeId([0, 53]), /not adjacent/);
  assert.throws(() => vertexId(54), HarnessError);
  assert.throws(() => vertexId('4:UP'), HarnessError);
  const path = pathFrom(0, 6);
  assert.equal(path.edges.length, 6);
  assert.equal(new Set(path.vertices).size, 7);
});

test('forced dice produce every sum and steals take the asked-for card', () => {
  for (let sum = 2; sum <= 12; sum++) {
    const [a, b] = diceFor(sum);
    const vals = [faceValue(a), faceValue(b)];
    let i = 0;
    assert.deepEqual(rollDice(() => vals[i++]), [a, b]);
  }
  const hand = { timber: 2, clay: 0, wool: 1, grain: 3, ore: 1 };
  for (const r of RESOURCES.filter((x) => hand[x])) {
    const pool = RESOURCES.flatMap((x) => Array(hand[x]).fill(x));
    assert.equal(pool[Math.floor(stealValue(hand, r) * pool.length)], r);
  }
  assert.throws(() => stealValue(hand, 'clay'), /has none/);
});

test('builders keep resources and cards conserved', () => {
  const g = new Game({ players: 3, seed: 3 })
    .withSettlement(0, '9:N')
    .withRoad(0, ['9:N', '9:NE'])
    .withHand(1, { ore: 5, wool: 2 })
    .addCards(1, { ore: 1 })
    .withDev(2, 'knight')
    .withKnights(2, 3)
    .withBank({ grain: 4 })
    .startPlay({ current: 1, sub: 'main', turn: 4 });
  assert.deepEqual(findViolations(g.state), []);
  assert.equal(g.handOf(1).ore, 6);
  assert.equal(g.state.devDeck.length, 25 - 4);
  assert.equal(g.state.largestArmy, 2);
  assert.throws(() => g.withHand(0, { ore: 20 }), /bank has only/);
  assert.throws(() => g.withSettlement(1, GEO.vertices[vertexId('9:N')].neighbors[0]), /distance rule/);
});

test('fails() and can() leave the state untouched', () => {
  const g = new Game({ players: 2, seed: 1 }).startPlay({ sub: 'roll' });
  const before = JSON.stringify(g.state);
  assert.match(g.fails(0, 'endTurn', 'cannot do that'), /cannot/);
  assert.equal(g.can(1, 'roll'), false);
  assert.equal(g.can(0, 'roll'), true);
  assert.equal(JSON.stringify(g.state), before);
  assert.throws(() => g.fails(0, 'roll'), /to be rejected/);
  assert.throws(() => g.fails(0, 'endTurn', 'some other reason'), /expected some other reason/);
});

test('act() explains rule failures and refuses unused forcing options', () => {
  const g = new Game({ players: 2, seed: 1 }).startPlay({ sub: 'roll' });
  assert.throws(() => g.act(1, 'roll'), (e) => e instanceof RuleError && /not your turn[\s\S]*action: p1/.test(e.message));
  assert.throws(() => g.act(0, 'endTurn', { dice: 8 }), /dice given/);
  g.roll(8);
  assert.equal(g.probe().diceSum, 8);
});

test('invariant checks catch broken states', () => {
  const g = new Game({ players: 2, seed: 1 }).startPlay();
  const s = structuredClone(g.state);
  s.players[0].hand.ore = 3; // conjured from nowhere
  s.buildings[0] = { owner: 0, type: 'settlement' };
  s.buildings[1] = { owner: 1, type: 'settlement' };
  s.roads[40] = 1;
  const v = findViolations(s).join('\n');
  assert.match(v, /ore not conserved/);
  assert.match(v, /distance rule/);
  assert.match(v, /connect to none of their buildings/);
  g.mutate((st) => { st.bank.ore -= 1; });
  assert.throws(() => g.roll(2), /Invariant violated/);
});

test('bot games are reproducible from the seed', () => {
  const a = botGame({ players: 3, seed: 77 });
  const b = botGame({ players: 3, seed: 77 });
  assert.equal(a.reason, 'ended');
  assert.equal(JSON.stringify(a.game.state), JSON.stringify(b.game.state));
  assert.notEqual(JSON.stringify(a.game.state), JSON.stringify(botGame({ players: 3, seed: 78 }).game.state));
});

test('traces replay exactly, including edits made between actions', () => {
  const g = new Game({ players: 3, seed: 12 }).autoSetup();
  g.runBots({ until: (x) => x.state.turnNumber >= 6 });
  g.withHand(g.current, { ore: 3, grain: 2 }); // builder edit mid-game
  g.runBots({ until: (x) => x.state.turnNumber >= 12 });
  const trace = JSON.parse(JSON.stringify(g.trace()));
  const r = Game.replay(trace);
  assert.equal(JSON.stringify(r.state), JSON.stringify(g.state));
  const part = Game.replay(trace, { upTo: 5 });
  assert.equal(part.history.length, 5);
});

test('redacted views leak nothing during a game', () => {
  const g = new Game({ players: 4, seed: 5 }).autoSetup();
  g.runBots({ until: (x) => x.state.turnNumber >= 10 });
  for (let v = -1; v < 4; v++) assert.deepEqual(findLeaks(g.state, v), []);
});

test('legalActions agrees with applyAction across varied states', () => {
  // Hand-built states covering every sub-phase
  const g = new Game({ players: 3, seed: 1 });
  assert.deepEqual(compareLegal(g.state, 0), { missing: [], extra: [] });
  g.withSettlement(0, 29).withRoad(0, [29, 32]).withSettlement(1, 42).withDev(0, 'roadBuilding').withDev(0, 'yearOfPlenty')
    .withHand(1, { timber: 5, ore: 4 }).withHand(0, { timber: 4, clay: 2, wool: 1, grain: 2, ore: 3 })
    .startPlay({ current: 0, sub: 'main', turn: 4 });
  for (let p = 0; p < 3; p++) assert.deepEqual(compareLegal(g.state, p), { missing: [], extra: [] }, `p${p} main`);
  g.do({ type: 'offerTrade', give: { timber: 1 }, want: { ore: 1 } });
  g.act(1, { type: 'respondTrade', id: g.state.trade.id, accept: true });
  for (let p = 0; p < 3; p++) assert.deepEqual(compareLegal(g.state, p), { missing: [], extra: [] }, `p${p} trade`);
  g.playDev('roadBuilding');
  assert.deepEqual(compareLegal(g.state, 0), { missing: [], extra: [] }, 'roadBuilding');
  // ...and states reached by fuzzing
  const res = fuzz({ games: 2, seed: 400, compareEvery: 30, maxSteps: 1500 });
  assert.deepEqual(res.failures.map((f) => f.error), []);
});

test('short fuzz run finds no rule, bot or redaction failures', () => {
  const res = fuzz({ games: 8, seed: 900 });
  assert.deepEqual(res.failures.map((f) => `seed ${f.seed} step ${f.step}: ${f.error}`), []);
  assert.ok(res.steps > 1000);
});

test('legal actions in setup are exactly the open spots', () => {
  const g = new Game({ players: 2, seed: 1 });
  assert.equal(g.legal(0).length, 54);
  assert.deepEqual(g.legal(1), []);
  g.do({ type: 'placeSettlement', vertex: 29 });
  assert.deepEqual(g.legal(0).map((a) => a.edge).sort((a, b) => a - b), [...GEO.vertices[29].edges].sort((a, b) => a - b));
});

test('query helpers find tiles and spots', () => {
  const g = new Game({ players: 2, seed: 1 });
  const desert = findHex(g.state, { terrain: 'desert' });
  assert.equal(desert, g.state.raider);
  const oreSpots = findVertices(g.state, { resource: 'ore', harbor: 'ore' });
  assert.ok(oreSpots.length > 0);
  for (const v of findVertices(g.state, { touches: [13, 14] })) assert.ok(GEO.vertices[v].hexes.includes(13) && GEO.vertices[v].hexes.includes(14));
});

test('scenario matchers', () => {
  assert.deepEqual(match({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] } }), []);
  assert.equal(match({ a: 1 }, { a: 2 }).length, 1);
  assert.deepEqual(match(5, { $gte: 5, $lt: 6 }), []);
  assert.deepEqual(match([{ type: 'roll' }, { type: 'win' }], { $contains: { type: 'win' } }), []);
  assert.deepEqual(match([1, 2, 3], { $len: 3 }), []);
  assert.deepEqual(match('Nobody is short on Grain', { $match: 'short on grain' }), []);
  assert.deepEqual(match({ x: 1, y: 2 }, { $eq: { x: 1, y: 2 } }), []);
  assert.equal(match({ x: 1, y: 2 }, { $eq: { x: 1 } }).length, 1);
  assert.deepEqual(match(null, { $exists: false }), []);
  assert.deepEqual(match(3, { $not: { $in: [1, 2] } }), []);
});

test('the bot cancels rather than confirming a trade that can no longer be paid', () => {
  // Rules prune stale trades after every action, so build the stale state directly.
  const g = new Game({ players: 2, seed: 1 }).withHand(0, { timber: 1 }).withHand(1, { ore: 1 }).startPlay({ sub: 'main' });
  g.do({ type: 'offerTrade', give: { timber: 1 }, want: { ore: 1 } });
  g.act(1, { type: 'respondTrade', id: 1, accept: true });
  const gone = g.clone().mutate((s) => { s.players[1].hand.ore = 0; s.bank.ore += 1; });
  assert.deepEqual(gone.botMove(0), { type: 'cancelTrade' });
  const broke = g.clone().mutate((s) => { s.players[0].hand.timber = 0; s.bank.timber += 1; });
  assert.deepEqual(broke.botMove(0), { type: 'cancelTrade' });
  assert.deepEqual(g.botMove(0), { type: 'confirmTrade', id: 1, with: 1 });
});

test('malformed actions are rejected with a RuleError during fuzzing', () => {
  const res = fuzz({ games: 6, seed: 2024, chaos: 0.6 });
  assert.deepEqual(res.failures.map((f) => `seed ${f.seed} step ${f.step}: ${f.error}`), []);
});

test('a failing scenario reports the step, the reason and the state', () => {
  const r = runScenario({
    name: 'demo',
    game: { players: 2 },
    setup: { play: { sub: 'roll' } },
    steps: [{ act: 'roll', dice: 5 }, { expect: { diceSum: 6 } }],
  });
  assert.equal(r.ok, false);
  assert.equal(r.stepIndex, 1);
  assert.match(r.error, /step 2[\s\S]*diceSum: expected 6, got 5[\s\S]*turn 1/);
  const bad = runScenario({ name: 'typo', steps: [{ act: 'roll', expect: {} }] });
  assert.match(bad.error, /exactly one of/);
  assert.match(runScenario({ name: 'typo', setup: { hand: {} } }).error, /Unknown setup key "hand"/);
});

for (const file of scenarioFiles([join(here, 'scenarios')])) {
  test(`scenario ${relative(join(here, 'scenarios'), file).replace(/\\/g, '/')}`, () => {
    const r = runScenario(loadScenario(file));
    assert.ok(r.ok, r.error);
  });
}
