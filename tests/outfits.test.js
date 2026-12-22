import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { GEO, generateMap } from '../src/game/board.js';
import { Traders } from '../src/render/trade.js';
import { Wildlife } from '../src/render/life.js';

const ring = GEO.hexes[9];
const state = {
  roads: Object.fromEntries(ring.edges.map(id => [id, 0])),
  buildings: { [ring.vertices[0]]: { type: 'city', owner: 0 }, [ring.vertices[3]]: { type: 'settlement', owner: 1 } },
  winner: null, phase: 'play',
};
const animals = ({ wagon, herd }) => [wagon.members[0], ...herd.members.slice(0, 3)];
const people = ({ wagon, herd }) => [wagon.members[1].driver, herd.members[3].root.children[0]];
const clothes = (animal) => [animal.body.children.at(-1), animal.head.children.at(-1)];

test('Christmas dresses the horse, the cattle and both people, then gives their own clothes back', () => {
  const traders = new Traders(new Group());
  traders.sync(state);
  const [trip] = traders.trips;
  const before = people(trip).map(p => [p.geometry, ...p.children.map(c => c.geometry)]);
  const bare = animals(trip).map(a => a.body.children.length);
  traders.dress(true);
  animals(trip).forEach((a, i) => {
    assert.equal(a.body.children.length, bare[i] + 1);
    for (const piece of clothes(a)) assert.ok(piece.visible && piece.geometry.attributes.position.count > 500);
  });
  people(trip).forEach((p, i) => [p.geometry, ...p.children.map(c => c.geometry)].slice(0, 3)
    .forEach((g, k) => assert.notEqual(g, before[i][k])));
  traders.dress(false);
  for (const a of animals(trip)) for (const piece of clothes(a)) assert.equal(piece.visible, false);
  people(trip).forEach((p, i) => assert.deepEqual([p.geometry, ...p.children.map(c => c.geometry)].map(g => g.uuid), before[i].map(g => g.uuid)));
});

test('a convoy that sets out during Christmas is dressed, and outfits outlive the board', () => {
  const traders = new Traders(new Group());
  traders.dress(true);
  traders.sync(state);
  const worn = () => animals(traders.trips[0]).flatMap(clothes);
  const outfits = worn().map(m => m.geometry);
  assert.ok(worn().every(m => m.visible));
  // Santa leads the cattle, with an elf in the middle.
  const [, first, second, third] = animals(traders.trips[0]).map(a => clothes(a)[0].geometry);
  assert.equal(first, third);
  assert.notEqual(first, second);
  let released = 0;
  for (const g of outfits) g.addEventListener('dispose', () => released++);
  traders.reset();
  assert.equal(released, 0);
  traders.sync(state);
  assert.ok(worn().every((m, i) => m.visible && m.geometry === outfits[i]));
});

test('the bear wears a jumper, a hat and two sleeves', () => {
  const surfaces = GEO.hexes.map(() => ({ height: () => 0.27 }));
  const wild = new Wildlife(new Group(), generateMap(43), surfaces, () => {});
  const { root, body, head } = wild.bear;
  const outfit = [body.children.at(-1), head.children.at(-1), ...root.children.slice(3, 5).map(leg => leg.children.at(-1))];
  assert.ok(outfit.every(m => !m.visible));
  wild.dress(true);
  assert.ok(outfit.every(m => m.visible));
  assert.equal(outfit[2].geometry, outfit[3].geometry);
  // The hind legs stay bare.
  for (const leg of root.children.slice(1, 3)) assert.equal(leg.children.length, 1);
  wild.dress(false);
  assert.ok(outfit.every(m => !m.visible));
});
