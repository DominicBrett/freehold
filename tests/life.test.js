import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { GEO, edgeBetween, generateMap, makeRng } from '../src/game/board.js';
import { applyAction, createGame, redactFor } from '../src/game/rules.js';
import { Wildlife, huntingGrounds } from '../src/render/life.js';
import { Traders, tradeRoutes, roadPoint } from '../src/render/trade.js';
import { highway } from '../src/render/roads.js';
import { TOP } from '../src/render/geo.js';
import { Game } from './harness/game.js';

const roadsFor = (ids) => Object.fromEntries(ids.map((id) => [id, 0]));
const cities = (...ids) => Object.fromEntries(ids.map((id, i) => [id, { type: 'city', owner: i % 3 }]));
const chain = [37, 45, 46, 43, 44, 41, 42, 38, 39];
const roadIds = chain.slice(1).map((v, i) => edgeBetween(chain[i], v));

test('road traffic needs two distinct towns with an unbroken connection', () => {
  const ring = GEO.hexes[9];
  const roads = roadsFor(ring.edges);
  assert.deepEqual(tradeRoutes(roads, {}), []);
  const start = cities(ring.vertices[0]);
  assert.deepEqual(tradeRoutes(roads, start), []);
  const mixed = { ...start, [ring.vertices[3]]: { type: 'settlement' } };
  assert.equal(tradeRoutes(roads, mixed).length, 1);
  assert.deepEqual(tradeRoutes(roadsFor(roadIds.filter((e) => e !== roadIds[2])), cities(37, 39)), []);
  const [loopRoute] = tradeRoutes(roads, cities(ring.vertices[0], ring.vertices[3]));
  assert.equal(loopRoute.length, 4);
  assert.equal(new Set(loopRoute).size, 4);
});

test('the first connected setup settlements dispatch a wagon and herd in the player view', () => {
  const rng = makeRng(45);
  const players = [{ name: 'A' }, { name: 'B' }];
  let state = createGame({ players, seed: 45, startingPlayer: 0, rng });
  const traders = new Traders(new Group());
  function place(action) {
    state = applyAction(state, state.current, action, rng);
    traders.sync(redactFor(state, 0));
  }
  place({ type: 'placeSettlement', vertex: 47 });
  place({ type: 'placeRoad', edge: 68 });
  place({ type: 'placeSettlement', vertex: 50 });
  assert.equal(traders.trips.length, 0);
  place({ type: 'placeRoad', edge: 67 });
  assert.equal(traders.trips.length, 1);
  const { path, wagon, herd } = traders.trips[0];
  assert.deepEqual(path, [47, 51, 50]);
  const actors = [...wagon.members, ...herd.members];
  const start = actors.map(({ root }) => {
    assert.ok(root.visible && root.scale.x > 0.8);
    return root.position.clone();
  });
  traders.update(0.5);
  actors.forEach(({ root }, i) => assert.ok(root.position.distanceTo(start[i]) > 0.04));

  traders.sync(redactFor(state, 0));
  assert.equal(traders.trips.length, 1);
  traders.reset();
});

test('upgrades preserve traffic and the position of a moving caravan', () => {
  const state = { roads: roadsFor(roadIds), buildings: cities(37, 39) };
  state.buildings[37].type = 'settlement';
  const traders = new Traders(new Group());
  traders.sync(state);
  const trip = traders.trips[0];
  traders.update(1);
  const distance = trip.distance;
  state.buildings[37].type = 'city';
  traders.sync(state);
  assert.equal(traders.trips[0], trip);
  assert.equal(trip.distance, distance);
  traders.reset();
});

test('winning roads stop the caravan and animate the driver, drover and animals', () => {
  const state = { roads: roadsFor(roadIds), buildings: cities(37, 39) };
  const traders = new Traders(new Group());
  traders.sync(state);
  const trip = traders.trips[0];
  const distance = trip.distance;
  traders.sync({ ...state, winner: 0, phase: 'ended' });
  traders.update(0.1);
  const [horse, cart] = trip.wagon.members;
  const [cow, , , herder] = trip.herd.members;
  const pose = () => [horse.body.rotation.z, cart.driver.rotation.z, cow.head.rotation.y,
    herder.root.children[0].rotation.y];
  const before = pose();
  traders.update(0.45);
  assert.equal(trip.distance, distance);
  pose().forEach((v, i) => assert.ok(Number.isFinite(v) && v !== before[i]));
  traders.sync({ ...state, winner: 1, phase: 'ended' });
  traders.update(0.5);
  assert.ok(trip.distance > distance);
  traders.reset();
});

test('city traffic crosses intermediate cities and settlements, ignoring dangling branches', () => {
  const buildings = { ...cities(37, 44, 39), 46: { owner: 1, type: 'settlement' } };
  const roads = roadsFor([...roadIds, 49, 69]);
  roads[roadIds[2]] = 1;
  assert.deepEqual(tradeRoutes(roads, buildings), [chain]);
  for (let i = 1; i < chain.length - 1; i++) {
    const vertex = GEO.vertices[chain[i]];
    const middle = roadPoint(chain, i, buildings);
    assert.ok(Math.hypot(middle.x - vertex.x, middle.z - vertex.y) < 0.06);
    assert.ok(Math.abs(middle.y - TOP - (buildings[chain[i]] ? 0.063 : 0.025)) < 0.001);
    const before = roadPoint(chain, i - 0.001, buildings),
      after = roadPoint(chain, i + 0.001, buildings);
    assert.ok(Math.cos(after.yaw - before.yaw) > 0.999);
  }
});

test('a connected network of cities produces only valid, simple road paths', () => {
  const roads = roadsFor(GEO.edges.map((e) => e.id));
  const buildings = cities(0, 7, 14, 19, 27, 32, 33, 35, 37, 39, 44, 46, 53);
  const routes = tradeRoutes(roads, buildings);
  const reached = new Set();
  for (const path of routes) {
    assert.ok(path.length > 1);
    assert.ok(buildings[path[0]] && buildings[path.at(-1)]);
    assert.equal(new Set(path).size, path.length);
    for (const [i, v] of path.entries()) {
      reached.add(v);
      if (i) assert.equal(roads[edgeBetween(path[i - 1], v)], 0);
    }
  }
  assert.ok(Object.keys(buildings).every((id) => reached.has(Number(id))));
});

test('caravans follow the same path around bends, survive updates and retire on disconnection', () => {
  const state = { roads: roadsFor(roadIds), buildings: cities(37, 44, 39) };
  const original = structuredClone(state);
  const traders = new Traders(new Group());
  traders.sync(state);
  assert.equal(traders.trips.length, 1);
  const trip = traders.trips[0];
  assert.equal(trip.wagon.members.length, 2);
  assert.equal(trip.herd.members.length, 4);
  const horse = trip.wagon.members[0].root;
  const start = horse.position.clone();
  traders.update(0.5);
  traders.sync(structuredClone(state));
  assert.equal(traders.trips[0], trip);
  assert.ok(start.distanceTo(horse.position) > 0.04);
  let cityCrossings = new Set();
  for (let i = 0; i < 1800; i++) {
    traders.update(0.05);
    for (const [party, lag] of [
      [trip.wagon, 0],
      [trip.herd, trip.gap],
    ]) {
      for (const m of party.members) {
        if (!m.root.visible) continue;
        const d = trip.distance - lag - m.offset;
        const p = roadPoint(trip.path, d, state.buildings);
        const { x, y, z } = m.root.position;
        assert.ok(Math.hypot(x - p.x, z - p.z) < 0.026);
        assert.ok(y > TOP && Number.isFinite(m.root.rotation.y));
        if (Math.abs(d - 4) < 0.03) cityCrossings.add(m);
      }
    }
  }
  assert.equal(cityCrossings.size, 6);
  assert.equal(trip.path[0], 39);
  assert.deepEqual(original, state);
  traders.sync({ ...state, roads: {} });
  assert.equal(traders.group.children.length, 0);
  assert.equal(traders.trips.length, 0);
});

test('a fork alternates service without sending two convoys down a shared road', () => {
  const traders = new Traders(new Group());
  traders.sync({ roads: roadsFor([...roadIds, 49, 37]), buildings: cities(37, 39, 29) });
  assert.ok(traders.routes.length >= 2);
  const seen = new Set();
  for (let i = 0; i < 10; i++) {
    const ids = traders.trips.flatMap((t) => t.route.edges);
    assert.equal(new Set(ids).size, ids.length);
    for (const trip of traders.trips) {
      seen.add(trip.key);
      trip.distance = trip.length + trip.gap + 0.9;
    }
    traders.update(0.05);
  }
  assert.equal(seen.size, traders.routes.length);
  traders.reset();
  assert.equal(traders.group.children.length, 0);
});

test('a route crossing two staggered services gets a turn once both roads clear', () => {
  const traders = new Traders(new Group());
  const state = { roads: roadsFor([0, 8, 7, 13, 9, 10, 14, 6]), buildings: cities(0, 6, 12, 13) };
  traders.sync(state);
  assert.equal(traders.trips.length, 2);
  assert.equal(traders.routes.length, 3);
  const seen = new Set();
  for (let i = 0; i < 20; i++) {
    for (const t of traders.trips) seen.add(t.key);
    const roads = traders.trips.flatMap(t => t.route.edges);
    assert.equal(new Set(roads).size, roads.length);
    traders.trips[0].distance = 100;
    traders.update(0.05);
  }
  assert.equal(seen.size, 3);
  traders.reset();
});

test('both sides of an occupied ring carry traffic', () => {
  const ring = GEO.hexes[9], traders = new Traders(new Group());
  traders.sync({ roads: roadsFor(ring.edges), buildings: cities(ring.vertices[0], ring.vertices[3]) });
  assert.equal(traders.trips.length, 2);
  assert.deepEqual(new Set(traders.trips.flatMap(t => t.route.edges)), new Set(ring.edges));
  traders.reset();
});

test('every connected town in a finished game sees a convoy within three minutes', () => {
  // Late games whose long, overlapping services used to starve whole towns.
  for (const seed of [2, 4, 7, 9]) {
    const game = new Game({ players: 4, seed, startingPlayer: seed % 4 });
    game.runBots({ maxSteps: 20000 });
    const { roads, buildings } = game.state;
    const waiting = new Set();
    for (const town of Object.keys(buildings).map(Number)) {
      const seen = new Set([town]);
      for (const v of seen) {
        for (const id of GEO.vertices[v].edges) {
          if (roads[id] != null) seen.add(GEO.edges[id].a === v ? GEO.edges[id].b : GEO.edges[id].a);
        }
      }
      if ([...seen].some(v => v !== town && buildings[v])) waiting.add(town);
    }
    const traders = new Traders(new Group());
    traders.sync({ roads, buildings });
    for (let t = 0; t < 180 && waiting.size; t += 0.25) {
      const busy = traders.trips.flatMap(trip => trip.route.edges);
      assert.equal(new Set(busy).size, busy.length);
      for (const { path } of traders.trips) for (const v of path) waiting.delete(v);
      traders.update(0.25);
    }
    assert.deepEqual([...waiting], [], `seed ${seed}`);
    traders.reset();
  }
});

test('a caravan finishes its journey when new roads change the services around it', () => {
  const state = { roads: roadsFor(roadIds.slice(0, 5)), buildings: cities(chain[0], chain[5]) };
  const traders = new Traders(new Group());
  traders.sync(state);
  const [trip] = traders.trips;
  traders.update(1);
  const { distance } = trip;
  // Extending the road replaces the short service with a longer one.
  const longer = { roads: roadsFor(roadIds), buildings: cities(chain[0], chain[5], chain[8]) };
  traders.sync(longer);
  assert.ok(!traders.routes.some(r => r.key === trip.key));
  // Compare identity directly. A failed assert.equal would print the whole scene graph.
  assert.ok(traders.trips[0] === trip, 'the running caravan was replaced');
  assert.equal(trip.distance, distance);
  for (let i = 0; i < 2000 && traders.trips[0].key === trip.key && traders.trips[0].distance >= distance; i++) traders.update(0.05);
  assert.ok(traders.trips.every(t => traders.routes.includes(t.route)));
  traders.reset();
});

test('only forest edges adjoining pasture can start a hunt', () => {
  for (let seed = 1; seed < 30; seed++) {
    const board = generateMap(seed);
    const expected = GEO.edges.filter(
      (e) =>
        e.hexes.length === 2 &&
        e.hexes
          .map((id) => board.hexes[id].terrain)
          .sort()
          .join() === 'forest,pasture',
    );
    const pairs = huntingGrounds(board);
    assert.equal(pairs.length, expected.length);
    for (const { field, forest } of pairs) {
      assert.ok(GEO.hexes[field].neighbors.includes(forest));
      assert.equal(board.hexes[field].terrain, 'pasture');
      assert.equal(board.hexes[forest].terrain, 'forest');
    }
  }
});

test('the two inset courses on a highway carry the owner color', () => {
  for (const team of ['#ff0000', '#0000ff']) {
    const road = highway(team);
    const { position, color } = road.attributes;
    for (const side of [1, -1]) {
      let stones = 0;
      for (let i = 0; i < position.count; i++) {
        const z = position.getZ(i) * side;
        if (z < 0.038 || z > 0.062 || position.getY(i) < 0.02 || Math.abs(position.getX(i)) > 0.39) continue;
        assert.equal(color.getY(i), 0);
        assert.ok(team === '#ff0000' ? color.getX(i) > 0.9 : color.getZ(i) > 0.9);
        stones++;
      }
      assert.ok(stones > 0);
    }
    road.dispose();
  }
});

test('two lambs join every pasture once someone passes six public points', () => {
  const board = generateMap(43);
  const heights = GEO.hexes.map(() => ({ height: () => TOP }));
  const wild = new Wildlife(new Group(), board, heights, assert.fail);
  const state = { players: [{}, { vpCards: 2 }], buildings: {}, roads: {} };
  for (const id of [1, 7, 18]) state.buildings[id] = { type: 'city', owner: 1 };
  const counts = (expected) => {
    assert.equal(wild.herds.size, board.hexes.filter((h) => h.terrain === 'pasture').length);
    for (const flock of wild.herds.values()) {
      assert.equal(flock.filter((a) => a.root.visible && a.young).length, expected);
      assert.equal(flock.filter((a) => a.root.visible && !a.young).length, 5);
    }
  };
  wild.sync(state);
  counts(0);
  state.buildings[23] = { type: 'settlement', owner: 1 };
  const original = structuredClone(state);
  wild.sync(state);
  for (let i = 0; i < 80; i++) wild.update(i * 0.05, 0.05);
  wild.sync(state);
  counts(2);
  for (const flock of wild.herds.values()) {
    for (const a of flock.filter((a) => a.young)) {
      assert.ok(a.root.scale.x > 0.5 && a.root.scale.x < a.dam.root.scale.x);
    }
  }
  assert.deepEqual(state, original);
  delete state.buildings[23];
  wild.sync(state);
  counts(2);
  wild.reset();
  counts(0);
  state.longestRoad = 1;
  wild.sync(state);
  counts(2);
});

test('grazers stop independently, cross the meadow and stay clear of its edges', () => {
  const board = generateMap(43);
  const heights = GEO.hexes.map(() => ({ height: () => TOP }));
  const wild = new Wildlife(new Group(), board, heights, assert.fail);
  wild.nextHunt = Infinity;
  const flock = wild.herds.get(14).filter((a) => !a.young);
  const paused = new Set(),
    crossed = new Set();
  for (let i = 0; i < 700; i++) {
    wild.update(i * 0.05, 0.05);
    const moving = flock.some((a) => a.speed > 0.05);
    for (const a of flock) {
      const r = Math.hypot(a.x, a.z);
      assert.ok(r < 0.63);
      if (r < 0.28) crossed.add(a);
      if (moving && a.graze > 0.7 && a.speed < 0.005) paused.add(a);
    }
  }
  assert.equal(paused.size, 5);
  assert.ok(crossed.size >= 2);
});

test('a hunt temporarily removes one sheep, retreats and leaves gameplay untouched', () => {
  const board = { seed: 23, hexes: GEO.hexes.map(() => ({ terrain: 'fields' })) };
  board.hexes[9].terrain = 'pasture';
  const heights = GEO.hexes.map(() => ({ height: () => TOP }));
  const safe = new Wildlife(new Group(), board, heights, assert.fail);
  safe.nextHunt = 0;
  safe.update(1, 0.05);
  assert.equal(safe.bear.root.visible, false);
  board.hexes[GEO.hexes[9].neighbors[0]].terrain = 'forest';
  const original = structuredClone(board);
  let strikes = 0;
  const wild = new Wildlife(new Group(), board, heights, () => strikes++);
  const flock = wild.herds.get(9);
  const count = () => flock.filter((a) => a.root.visible).length;
  let t = 0;
  function advance(seconds) {
    for (let i = 0; i < seconds * 20; i++) wild.update((t += 0.05), 0.05);
  }
  advance(1);
  const positions = flock.map((a) => a.root.position.clone());
  advance(6);
  assert.ok(flock.some((a, i) => a.root.position.distanceTo(positions[i]) > 0.05));
  wild.nextHunt = 0;
  advance(1);
  assert.equal(wild.bear.root.visible, true);
  const prey = wild.hunt.prey;
  advance(2.75);
  assert.ok(wild.bear.body.rotation.z > 0.45);
  assert.equal(strikes, 0);
  advance(1);
  assert.equal(count(), 5);
  assert.ok(prey.root.rotation.x > 1);
  assert.equal(wild.bones.visible, false);
  advance(1.25);
  assert.equal(count(), 4);
  assert.equal(strikes, 1);
  assert.equal(wild.bones.visible, true);
  assert.equal(wild.bones.material.opacity, 1);
  advance(5);
  assert.equal(wild.bear.root.visible, false);
  advance(10);
  assert.ok(wild.bones.material.opacity > 0 && wild.bones.material.opacity < 1);
  advance(2);
  assert.equal(wild.bones.visible, false);
  assert.equal(count(), 4);
  advance(3);
  assert.equal(count(), 5);
  assert.equal(prey.root.rotation.x, 0);
  assert.equal(strikes, 1);
  assert.deepEqual(original, board);
});
