import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, MeshStandardMaterial, PerspectiveCamera, Texture, Vector4 } from 'three';
import { GEO, generateMap } from '../src/game/board.js';
import { berth, terminal, harborOwner, portRoute, nextCall, freightPosition } from '../src/render/harbor.js';
import { patrolPose, salvos, battle } from '../src/render/patrol.js';
import { flightPath } from '../src/render/birds.js';
import { Encounters, shipPose, swimPose, divert, caughtTime, planKraken } from '../src/render/encounters.js';
import { ship } from '../src/render/ship.js';
import { kraken } from '../src/render/kraken.js';
import { marineLife } from '../src/render/marine.js';

function coastline() {
  return generateMap(512)
    .harbors.map(({ edge }) => {
      const e = GEO.edges[edge],
        h = GEO.hexes[e.hexes[0]];
      const ang = Math.atan2(e.y - h.y, e.x - h.x);
      return berth(edge, { x: h.x + 1.74 * Math.cos(ang), z: h.y + 1.74 * Math.sin(ang), ang });
    })
    .sort((a, b) => a.angle - b.angle);
}

test('a pier activates only at an occupied harbor endpoint, including player zero', () => {
  const { edge, dock } = coastline()[3];
  const { a, b } = GEO.edges[edge];
  assert.equal(harborOwner(edge, {}), undefined);
  assert.equal(harborOwner(edge, { [a]: { owner: 0, type: 'settlement' } }), 0);
  assert.equal(harborOwner(edge, { [b]: { owner: 2, type: 'city' } }), 2);
  const group = new Group();
  const port = terminal(group, new MeshStandardMaterial(), edge, dock);
  assert.equal(port.active, false);
  port.setOwner(0xff0000);
  assert.ok(group.children[0].visible && port.active);
  port.transfer(0.33);
  port.setOwner(null);
  assert.ok(!group.children[0].visible && !port.active);
});

test('merchant ships moor broadside at built piers, passing others without a stop', () => {
  const ports = coastline();
  for (const active of [[], [0], [1, 3, 7], ports.map((_, i) => i)]) {
    ports.forEach((p, i) => (p.active = active.includes(i)));
    let call, prev;
    const visited = new Set();
    for (let step = 0; step <= ports.length * 200; step++) {
      const phase = step / 100;
      call = nextCall(ports, phase, call);
      const p = portRoute(ports, phase, call);
      assert.ok(Math.hypot(p.x, p.z) > 4.8);
      if (prev) {
        assert.ok(Math.hypot(p.x - prev.x, p.z - prev.z) < 0.19);
        assert.ok(Math.cos(p.yaw - prev.yaw) > 0.96);
      }
      if (p.transfer != null) {
        assert.equal(call.port.active, true);
        assert.equal(p.speed, 0);
        assert.equal(p.furled, 1);
        assert.ok(p.transfer >= 0 && p.transfer <= 1);
        const { x, z, ang } = call.port.dock;
        assert.ok(Math.abs(Math.hypot(p.x - x, p.z - z) - 0.448) < 1e-6);
        assert.ok(Math.cos(p.yaw + ang + Math.PI / 2) > 0.99999);
        visited.add(ports.indexOf(call.port));
      } else if (!call.port.active) assert.equal(p.speed, 1);
      prev = p;
    }
    assert.deepEqual(visited, new Set(active));
  }
});

test('claiming a port during a pass does not move the ship or teleport cargo', () => {
  const ports = coastline();
  const current = nextCall(ports, 3.87);
  const before = portRoute(ports, 4, current);
  ports[4].active = true;
  const after = portRoute(ports, 4, nextCall(ports, 4, current));
  assert.deepEqual(after, before);
  assert.equal(after.transfer, null);
  const revisit = nextCall(ports, 4 + ports.length, current);
  assert.equal(portRoute(ports, 4 + ports.length, revisit).transfer, 0.5);
});

test('the hook unloads onto one bay, picks up the other crate and sets it on deck', () => {
  const start = freightPosition(0),
    middle = freightPosition(0.5),
    end = freightPosition(1);
  assert.ok(start.inbound.x > 0.4 && start.exported.x < 0.1);
  assert.ok(middle.inbound.x < 0 && middle.exported.x > 0 && middle.exported.x < 0.1);
  assert.ok(Math.abs(middle.inbound.y - middle.exported.y) < 1e-6);
  assert.ok(Math.abs(start.inbound.x - end.exported.x) < 1e-6);
  for (const [key, t] of [
    ['inbound', 0.3],
    ['exported', 0.7],
  ]) {
    const p = freightPosition(t);
    assert.ok(p.y > 0.34);
    assert.equal(p.y, p[key].y);
    assert.equal(p.x, p[key].x);
  }
});

test('patrols meet offshore, exchange salvos, and leave no lingering effects', () => {
  const scene = new Group();
  const update = battle(scene, new Texture());
  // Seed 42 has two battles separated by three peaceful passes.
  let frames = 0;
  const firing = new Set();
  for (let i = 0; i < 7500; i++) {
    const t = i / 20;
    const a = patrolPose(t, false, 42),
      b = patrolPose(t, true, 42);
    assert.ok(Math.hypot(a.x, a.z) > 6.6 && Math.hypot(b.x, b.z) > 7.8);
    update(t, a, b);
    assert.equal(a.furled, b.furled);
    if (a.recoil) firing.add('inner');
    if (b.recoil) firing.add('outer');
    if (scene.children.some((o) => o.visible)) {
      frames++;
      assert.ok(t < 40 || t > 340);
      assert.ok(a.furled > 0);
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1.8);
      assert.ok(Math.cos(a.yaw - b.yaw) < -0.96);
      assert.ok(a.clock >= salvos[0] && a.clock < salvos.at(-1) + 2.5);
    }
  }
  assert.deepEqual(firing, new Set(['inner', 'outer']));
  assert.ok(frames > 300 && frames < 500);
  assert.ok(scene.children.every((o) => !o.visible));
});

test('pods outnumber whales, stay offshore and give every ship clearance over repeated visits', () => {
  const ports = coastline();
  for (const seed of [42, 79, 512]) {
    const boats = Array.from({ length: 9 }, () => ({}));
    const encounters = new Encounters();
    const counts = { dolphins: 0, whale: 0, fish: 0 };
    let last, closest = Infinity, passes = 0;
    for (let frame = 0; frame < 480 * 20; frame++) {
      const time = frame / 20;
      if (frame % 180 === 0) ports[(frame / 180) % ports.length].active = true;
      const visit = encounters.update(time, seed, ports, boats);
      if (visit && visit !== last) counts[visit.kind]++;
      last = visit;
      const age = visit && time - visit.start;
      const center = visit && swimPose(visit, age);
      for (const [i, boat] of boats.entries()) {
        let p = shipPose(i, time, seed, ports, boat.call);
        boat.call = p.call;
        if (visit?.ship === i) {
          assert.equal(p.furled, 0);
          const route = divert(p, visit, age);
          if (age === 0 || age === visit.length / 2) {
            const shift = Math.hypot(route.x - p.x, route.z - p.z);
            if (age === 0) assert.ok(shift < 1e-8);
            else { assert.ok(shift > 1.2); passes++; }
          }
          p = route;
        }
        if (center) {
          assert.ok(Math.hypot(center.x, center.z) > 6.6);
          const gap = Math.hypot(p.x - center.x, p.z - center.z);
          if (visit.kind === 'fish') assert.ok(gap > 1.02);
          else closest = Math.min(closest, gap);
        }
      }
    }
    assert.ok(closest > 1.4, 'no hull touches a surfacing mammal');
    assert.ok(counts.dolphins > counts.whale && counts.whale >= 1);
    assert.ok(passes >= 2);
    encounters.reset();
    assert.equal(encounters.update(0, seed, ports, boats), null);
  }
});

test('a rare Kraken visit catches a visible cruising merchant clear of harbors and other vessels', () => {
  const camera = new PerspectiveCamera(40, 1280 / 760, 0.1, 200);
  camera.position.set(0, 11.76, 9.91);
  camera.lookAt(0, 0.26, 0.93);
  camera.updateMatrixWorld();
  const ports = coastline(), boats = Array.from({ length: 9 }, () => ({}));
  const schedule = new Encounters();
  schedule.update(0, 43, ports, boats, camera);
  assert.ok(schedule.nextKraken >= 240);
  schedule.nextKraken = 0;
  const visit = schedule.update(13, 43, ports, boats, camera);
  assert.equal(visit.kind, 'kraken');
  assert.ok(visit.ship < 5 && schedule.nextKraken > 1200);
  assert.equal(caughtTime(0), 0);
  const end = shipPose(visit.ship, 13 + caughtTime(visit.length), 43, ports);
  assert.equal(end.x, visit.x);
  assert.equal(end.z, visit.z);
  assert.equal(end.transfer, null);
  for (let age = 0; age < visit.length; age += 0.25) {
    assert.equal(schedule.update(13 + age, 43, ports, boats, camera), visit);
    for (let i = 0; i < boats.length; i++) {
      if (i === visit.ship) continue;
      const p = shipPose(i, 13 + age, 43, ports);
      assert.ok(Math.hypot(p.x - visit.x, p.z - visit.z) > 1.5);
    }
  }
  assert.equal(schedule.update(25, 43, ports, boats, camera), null);
  for (const boat of boats.slice(0, 5)) boat.sunkAt = 0;
  assert.equal(planKraken(13, 43, ports, boats, camera), undefined);
  schedule.reset();
  assert.equal(schedule.visit, null);
});

test('Kraken lifts, splits and sinks a ship, then clears its geometry and whirlpool', () => {
  const scene = new Group(), vortex = new Vector4(0, 0, 0, 0), sounds = [];
  const show = kraken(scene, new Texture(), vortex, cue => sounds.push(cue));
  const vessel = { ...ship('#aa4020', new MeshStandardMaterial(), 'merchant'),
    root: new Group(), wake: { material: { opacity: 1 } } };
  const attack = { start: 100, x: 4.2, z: -4.2, yaw: 0.6, side: -1 };
  show(null);
  assert.equal(scene.children.length, 0);
  show(attack, 0, vessel);
  const root = scene.children[0], wreck = root.children.at(-1);
  assert.ok(root.visible && !wreck.visible);
  show(attack, 5.55, vessel);
  assert.ok(vessel.root.visible && vessel.boat.position.y > 0.24);
  assert.equal(vortex.z, 1);
  show(attack, 6.51, vessel);
  assert.ok(!vessel.root.visible && wreck.visible && vessel.sunkAt > 105);
  assert.ok(wreck.children[0].rotation.z < 0 && wreck.children[1].rotation.z > 0);
  root.traverse(o => {
    if (o.geometry) assert.ok(o.geometry.attributes.position.array.every(Number.isFinite));
    if (o.isInstancedMesh) assert.ok(o.instanceMatrix.array.every(Number.isFinite));
  });
  show(attack, 10, vessel);
  assert.ok(!wreck.visible);
  show(null);
  assert.ok(!root.visible && !wreck.parent);
  assert.equal(vortex.z, 0);
  assert.deepEqual(sounds, ['breach', 'break']);
});

test('marine rigs surface, flex, dive and clear their spray between visits', () => {
  const scene = new Group(), tex = new Texture();
  const update = marineLife(scene, tex, tex, tex, tex);
  const root = scene.children[0];
  update(null);
  assert.ok(scene.children.every(o => !o.visible), 'no idle splash meshes at the centre of the island');
  for (const [kind, length, index] of [['dolphins', 8, 2], ['whale', 9, 1], ['fish', 14, 0]]) {
    const visit = { kind, angle: 0, radius: 7, speed: 0.5, length };
    let high = -Infinity, low = Infinity;
    for (let frame = 0; frame < length * 20; frame++) {
      update(visit, frame / 20, []);
      const rig = root.children[index];
      assert.ok(root.visible && rig.visible);
      if (index) {
        const body = rig.children.at(-1);
        high = Math.max(high, body.position.y);
        low = Math.min(low, body.position.y);
        assert.ok(Number.isFinite(body.morphTargetInfluences[0]));
      } else assert.ok(rig.instanceMatrix.array.every(Number.isFinite));
    }
    if (index) assert.ok(high > -0.1 && low < -0.4);
    update(null);
    assert.ok(scene.children.every(o => !o.visible));
  }
});

test('flocks cross in formation, leave the map and return on a different heading', () => {
  const first = flightPath(5, 0),
    second = flightPath(5, 1);
  assert.ok(Math.hypot(first.x, first.z) < 1);
  assert.ok(Math.hypot(first.x - second.x, first.z - second.z) > 0.23);
  assert.equal(flightPath(22, 0), null);
  assert.notEqual(first.yaw, flightPath(52, 0).yaw);
});
