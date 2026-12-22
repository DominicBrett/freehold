import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as THREE from 'three';
import { GEO, generateMap } from '../src/game/board.js';
import { air } from '../src/render/air.js';
import { birds } from '../src/render/birds.js';
import { coastRadius, seaPoint } from '../src/render/coast.js';
import { Angler } from '../src/render/fisher.js';
import { Grove, BUSH, FIR_TREE } from '../src/render/grove.js';
import { Ripples } from '../src/render/splash.js';
import { Traders } from '../src/render/trade.js';
import { EFFECTS, NUDGES } from '../src/audio/audio.js';

const eye = new THREE.Vector3(3, 6, 7);
const aim = (x, y, z, from = eye) => new THREE.Ray(from.clone(), new THREE.Vector3(x, y, z).sub(from).normalize());
const at = (object) => object.getWorldPosition(new THREE.Vector3());

const ring = GEO.hexes[9];
const traffic = () => {
  const traders = new Traders(new THREE.Group());
  traders.sync({
    roads: Object.fromEntries(ring.edges.map(id => [id, 0])),
    buildings: { [ring.vertices[0]]: { type: 'city', owner: 0 }, [ring.vertices[3]]: { type: 'settlement', owner: 1 } },
    winner: null, phase: 'play',
  });
  // Give the herd time to come out of the town behind the wagon.
  while (!traders.trips[0].herd.members.every(m => m.root.visible)) traders.update(0.05);
  traders.group.updateMatrixWorld(true);
  return traders;
};
const people = ({ trips: [{ wagon, herd }] }) => ({ driver: wagon.members[1], drover: herd.members[3] });

test('a bush shakes when clicked and hardly stirs the tree beside it', () => {
  air.snow.value = 0;
  const grove = new Grove();
  grove.plant(BUSH, 0, 0, 0, 0.11);
  grove.plant(FIR_TREE, 0.09, 0, 0, 0.4);
  grove.finish(1);
  const [bush, tree] = grove.trees;
  assert.equal(grove.pick(aim(-0.03, 0.05, 0, new THREE.Vector3(-0.03, 0.4, 3))), bush);
  assert.equal(grove.shake(bush, 0, -1).length, 0);
  let most = 0, beside = 0;
  for (let i = 0; i < 40; i++) {
    grove.update(1 / 60);
    most = Math.max(most, Math.hypot(bush.lx, bush.lz));
    beside = Math.max(beside, Math.hypot(tree.lx, tree.lz));
  }
  assert.ok(most > 0.15 && most < 0.7, `leans ${most}`);
  assert.ok(beside < 0.12, `tree leans ${beside}`);
  for (let i = 0; i < 360; i++) grove.update(1 / 60);
  assert.ok(!bush.awake && !bush.lx && !bush.lz);
});

test('a bush drops its snow like a tree does but carries no fairy lights', () => {
  air.snow.value = 1;
  const grove = new Grove();
  grove.plant(BUSH, 0, 0, 0, 0.11);
  grove.trees[0].boughs.push({ x: 0, y: 0.05, z: 0, c: 1, s: 0, width: 0.05, length: 0.08, lift: 0.04 });
  grove.finish(1);
  grove.string();
  air.snow.value = 0;
  assert.deepEqual(grove.trees[0].lamps, []);
  assert.deepEqual(grove.shake(grove.trees[0], 1, 0).map(s => s.amount), [1]);
});

test('both people with a convoy can be picked out from the animals and the cart', () => {
  const traders = traffic(), { driver, drover } = people(traders);
  const seat = at(driver.driver), chest = at(drover.root);
  assert.equal(traders.pick(aim(seat.x, seat.y + 0.04, seat.z)).member, driver);
  assert.equal(traders.pick(aim(chest.x, chest.y + 0.12, chest.z)).member, drover);
  const horse = at(traders.trips[0].wagon.members[0].root);
  assert.equal(traders.pick(aim(horse.x, horse.y + 0.12, horse.z)).kind, 'horse');
  assert.equal(traders.pick(aim(0, 5, 0, new THREE.Vector3(0, 6, 0.1)))?.kind, undefined);
});

for (const kind of ['driver', 'drover']) {
  test(`a clicked ${kind} turns, raises a hand and carries on`, () => {
    const traders = traffic(), member = people(traders)[kind];
    const body = kind === 'driver' ? member.driver : member.root.children[0];
    const hand = body.children[0], from = traders.trips[0].distance;
    traders.update(0);
    const rest = hand.rotation.z;
    assert.equal(traders.startle({ member, kind, party: null, trip: traders.trips[0] }, eye), true);
    let raised = 0;
    for (let t = 0; t < 0.8; t += 0.05) { traders.update(0.05); raised = Math.max(raised, hand.rotation.z - rest); }
    assert.ok(raised > 1.5, `raised by ${raised}`);
    assert.equal(member.fright ?? null, null, 'people are greeted, not frightened');
    for (let t = 0; t < 3; t += 0.05) traders.update(0.05);
    assert.ok(Math.abs(hand.rotation.z) < 0.6, 'the hand comes down to its walking swing');
    assert.ok(traders.trips[0].distance > from, 'the convoy never stops');
  });
}

const pier = () => {
  const board = generateMap(43);
  const ports = board.harbors.map(({ edge }) => {
    const e = GEO.edges[edge], h = GEO.hexes[e.hexes[0]], ang = Math.atan2(e.y - h.y, e.x - h.x);
    return { edge, dock: { x: h.x + 1.74 * Math.cos(ang), z: h.y + 1.74 * Math.sin(ang), ang } };
  });
  const angler = new Angler(new THREE.Group(), new THREE.MeshBasicMaterial(), ports, 0, board.seed);
  angler.nextBite = Infinity;
  angler.update(0, 0);
  return { angler, port: ports[0] };
};

test('people are no harder to click from high above the island', () => {
  const { angler } = pier(), { x, y, z } = angler.at;
  const above = new THREE.Vector3(x, y + 11, z + 6), beside = aim(x + 0.07, y + 0.07, z, above);
  assert.equal(angler.pick(beside)?.kind, 'fisher');
  const close = new THREE.Vector3(x, y + 1.1, z + 0.6);
  assert.equal(angler.pick(aim(x + 0.07, y + 0.07, z, close)), null, 'up close, aim at him');
});

test('the fisher looks up and waves when clicked, then goes back to the rod', () => {
  const { angler } = pier(), { x, y, z } = angler.at, arm = angler.rig.arms[0].upper;
  assert.ok(angler.pick(aim(x, y + 0.07, z)).depth > 0);
  assert.equal(angler.pick(aim(x + 0.4, y, z)), null);
  const rest = arm.rotation.z;
  assert.equal(angler.greet(eye), true);
  let raised = 0;
  for (let t = 0; t < 0.8; t += 0.05) { angler.update(t, 0.05); raised = Math.max(raised, arm.rotation.z - rest); }
  assert.ok(raised > 1.2, `raised by ${raised}`);
  for (let t = 0.8; t < 4; t += 0.05) angler.update(t, 0.05);
  assert.ok(Math.abs(arm.rotation.z - rest) < 0.05);
});

test('the fisher keeps hold of the bucket when greeted on the walk', () => {
  const { angler, port } = pier(), e = GEO.edges[port.edge], arm = angler.rig.arms[0].upper;
  angler.place({ [e.a]: { owner: 1, type: 'settlement' } }, false);
  let t = 0;
  while (!angler.gait) angler.update(t += 0.05, 0.05);
  angler.greet(eye);
  for (let i = 0; i < 12; i++) {
    angler.update(t += 0.05, 0.05);
    assert.ok(arm.rotation.z < 0.5, 'the bucket would be left in the air');
  }
});

test('gulls and geese are easy to click, dart away and glide back to their course', () => {
  const scene = new THREE.Scene(), fly = birds(scene), calm = birds(new THREE.Scene());
  let t = 5;
  fly(t);
  for (const kind of ['gull', 'goose']) {
    const target = fly.flock.find(b => b.kind === kind && b.bird.visible);
    const twin = calm.flock[fly.flock.indexOf(target)];
    const p = target.bird.position;
    // A near miss still counts, since they are small and quick.
    const hit = fly.pick(aim(p.x, p.y + 0.09, p.z));
    assert.equal(hit.kind, kind);
    fly.startle(hit);
    let strayed = 0;
    for (let i = 0; i < 30; i++) {
      fly(t += 1 / 60);
      calm(t);
      strayed = Math.max(strayed, hit.bird.bird.position.distanceTo(calm.flock[fly.flock.indexOf(hit.bird)].bird.position));
    }
    assert.ok(strayed > 0.12 && strayed < 0.8, `${kind} strayed ${strayed}`);
    for (let i = 0; i < 180; i++) fly(t += 1 / 60);
    calm(t);
    assert.ok(p.distanceTo(twin.bird.position) < 1e-6, `${kind} is back on course`);
  }
});

test('a goose that has flown out of sight cannot be clicked', () => {
  const fly = birds(new THREE.Scene());
  fly(5);
  const goose = fly.flock.find(b => b.kind === 'goose'), p = goose.bird.position.clone();
  fly(30);
  assert.equal(goose.bird.visible, false);
  assert.notEqual(fly.pick(aim(p.x, p.y, p.z))?.kind, 'goose');
});

test('the sea begins where the beach goes under', () => {
  for (const a of [0, 1.1, 2.7, -2]) {
    const r = coastRadius(a);
    const spot = (d) => [Math.cos(a) * (r + d), 0, Math.sin(a) * (r + d)];
    const wet = seaPoint(aim(...spot(0.3)));
    assert.ok(Math.hypot(wet.x - spot(0.3)[0], wet.z - spot(0.3)[2]) < 1e-6 && wet.depth > 0);
    assert.equal(seaPoint(aim(...spot(-0.4))), null, 'sand is dry');
  }
  assert.equal(seaPoint(new THREE.Ray(eye, new THREE.Vector3(0, 0.2, -1).normalize())), null, 'nor is there water in the sky');
});

test('ripples spread, fade and give up the oldest place first', () => {
  const ripples = new Ripples();
  const slots = ripples.uniform.value, live = () => slots.filter(r => r.w > 0).map(r => r.x);
  for (let i = 0; i < slots.length; i++) { ripples.add(i, 0, 1); ripples.update(0.05); }
  assert.deepEqual(live(), slots.map((_, i) => i));
  ripples.add(99, 0, 1);
  assert.deepEqual(live().sort((a, b) => a - b), [...slots.keys()].slice(1).concat(99));
  for (let i = 0; i < 80; i++) ripples.update(0.05);
  assert.deepEqual(live(), []);
});

test('everything on the island that can be clicked has a recorded sound', () => {
  const kinds = ['tree', 'bush', 'snow', 'water', 'sheep', 'lamb', 'cattle', 'horse', 'driver', 'drover', 'fisher', 'gull', 'goose'];
  assert.deepEqual(Object.keys(NUDGES).sort(), kinds.sort());
  for (const layers of Object.values(NUDGES)) for (const { cue } of layers) assert.ok(EFFECTS[cue], `no cue ${cue}`);
  for (const files of Object.values(EFFECTS)) for (const file of files)
    assert.ok(existsSync(new URL(`../src/audio/assets/sfx/${file}.ogg`, import.meta.url)), `no recording of ${file}`);
});
