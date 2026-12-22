import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Grove, FIR_TREE, OAK } from '../src/render/grove.js';
import { air } from '../src/render/air.js';
import { Angler, anglerSpot, stations } from '../src/render/fisher.js';
import { desertPath, tumbleweed } from '../src/render/tumbleweed.js';
import { makeRand } from '../src/render/geo.js';
import { GEO, generateMap } from '../src/game/board.js';

const forest = () => {
  const grove = new Grove();
  grove.plant(FIR_TREE, 0, 0, 0, 0.4);
  grove.plant(OAK, 0.2, 0, 0, 0.3);
  grove.plant(FIR_TREE, 2, 0, 0, 0.4);
  grove.finish(1);
  return grove;
};
const run = (grove, seconds) => { for (let t = 0; t < seconds; t += 1 / 60) grove.update(1 / 60); };

test('a clicked tree sways and settles, nudging only its close neighbours', () => {
  air.snow.value = 0;
  const grove = forest(), [tree, near, far] = grove.trees;
  const ray = new THREE.Ray(new THREE.Vector3(0, 0.2, 3), new THREE.Vector3(0, 0, -1));
  assert.equal(grove.pick(ray), tree);
  assert.equal(grove.pick(ray, 1), null, 'anything nearer hides the tree');
  assert.equal(grove.pick(new THREE.Ray(new THREE.Vector3(1, 0.2, 3), new THREE.Vector3(0, 0, -1))), null);
  assert.equal(grove.shake(tree, 0, -1).length, 0, 'a bare tree has no snow to drop');
  let most = 0, neighbour = 0;
  for (let i = 0; i < 40; i++) {
    grove.update(1 / 60);
    most = Math.max(most, Math.hypot(tree.lx, tree.lz));
    neighbour = Math.max(neighbour, Math.hypot(near.lx, near.lz));
  }
  assert.ok(most > 0.1 && most < 0.7, `leans ${most}`);
  assert.ok(neighbour > 0.01 && neighbour < most);
  assert.equal(far.awake, false);
  run(grove, 6);
  assert.ok(!tree.awake && tree.lx === 0 && tree.lz === 0);
});

test('a snowy tree sheds its load once, stays bare for a moment, then whitens again', () => {
  air.snow.value = 1;
  const grove = forest(), [tree, near] = grove.trees;
  const shed = grove.shake(tree, 1, 0);
  assert.deepEqual(shed.map(s => [s.tree, s.amount]), [[tree, 1]]);
  run(grove, 0.5);
  assert.equal(tree.snow, 0);
  assert.equal(near.snow, 1);
  assert.equal(grove.shake(tree, 1, 0).length, 0);
  run(grove, 1.4);
  assert.ok(tree.snow < 0.1);
  run(grove, 8);
  assert.ok(tree.snow > 0.3 && tree.snow < 0.9, `half covered at ${tree.snow}`);
  run(grove, 10);
  assert.equal(tree.snow, 1);
  air.snow.value = 0;
});

test('one fisher keeps to an empty pier and walks aside when its harbor is claimed', () => {
  const board = generateMap(43), spot = anglerSpot(board.harbors, board.seed);
  assert.ok(spot >= 0 && spot < board.harbors.length);
  const ports = board.harbors.map(({ edge }) => {
    const e = GEO.edges[edge], h = GEO.hexes[e.hexes[0]], ang = Math.atan2(e.y - h.y, e.x - h.x);
    return { edge, dock: { x: h.x + 1.74 * Math.cos(ang), z: h.y + 1.74 * Math.sin(ang), ang } };
  });
  const port = ports[spot], e = GEO.edges[port.edge];
  const angler = new Angler(new THREE.Group(), new THREE.MeshBasicMaterial(), ports, spot, board.seed);
  const { quay } = stations(port, {});
  assert.deepEqual([angler.at.x, angler.at.z], [quay.x, quay.z]);
  angler.place({ 0: { owner: 1 } }, false);
  assert.equal(angler.move, null, 'other buildings do not disturb him');
  const claimed = { [e.a]: { owner: 1, type: 'settlement' } };
  angler.place(claimed, false);
  let t = 0, last = { ...angler.at };
  for (; angler.move && t < 12; t += 1 / 60) {
    angler.update(t, 1 / 60);
    assert.ok(Math.hypot(angler.at.x - last.x, angler.at.z - last.z) < 0.012, 'never jumps');
    last = { ...angler.at };
  }
  const { walk } = stations(port, claimed);
  assert.ok(t > 1 && t < 8, `walked for ${t}s`);
  assert.deepEqual([angler.at.x, angler.at.z], [walk.x, walk.z]);
  // The walkway he picks is the one the settlers are not using.
  const reach = v => Math.hypot(walk.x - GEO.vertices[v].x, walk.z - GEO.vertices[v].y);
  assert.ok(reach(e.b) < reach(e.a));
  // A loaded game that already has the harbor starts him at the side.
  const loaded = new Angler(new THREE.Group(), new THREE.MeshBasicMaterial(), ports, spot, board.seed);
  loaded.place(claimed, true);
  assert.deepEqual([loaded.at.x, loaded.at.z], [walk.x, walk.z]);
});

test('tumbleweeds cross the desert now and then, clear of the ruins and the Robber', () => {
  const rand = makeRand(3);
  for (let i = 0; i < 60; i++) {
    const at = desertPath(rand, i % 2 === 0);
    for (let f = 0; f <= 1; f += 0.05) {
      const p = at(f);
      assert.ok(Math.hypot(p.x + 0.32, p.z + 0.24) > 0.1);
      if (i % 2 === 0) assert.ok(Math.hypot(p.x - 0.315, p.z - 0.105) > 0.12, 'misses the Robber');
    }
  }
  const board = generateMap(43), surfaces = board.hexes.map(() => ({ height: () => 0.3 }));
  const weed = tumbleweed(new THREE.Group(), board, surfaces, new THREE.MeshBasicMaterial());
  let seen = 0, runs = 0, was = false;
  for (let t = 0; t < 240; t += 1 / 30) {
    weed.update(t, 1 / 30, -1);
    if (weed.ball.visible) {
      seen++;
      const h = GEO.hexes[weed.tile];
      assert.ok(Math.hypot(weed.ball.position.x - h.x, weed.ball.position.z - h.y) < 0.95);
      assert.ok(weed.ball.position.y >= 0.3);
    }
    if (weed.ball.visible && !was) runs++;
    was = weed.ball.visible;
  }
  assert.ok(runs >= 4 && runs <= 9, `${runs} crossings in four minutes`);
  assert.ok(seen / (240 * 30) < 0.4, 'only occasionally on screen');
});
