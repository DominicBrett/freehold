import * as THREE from 'three';
import { GEO } from '../game/board.js';
import { TAU, beam, box, column, finish, makeRand, model, paint, round, smooth } from './geo.js';
import { harborOwner } from './harbor.js';
import { santaHat } from './jumpers.js';
import { GREETING, again, bearing, greeting, personHit } from './greeting.js';

const coat = '#d8a02c', trousers = '#2f4356', boot = '#3a2a22', skin = '#cf9366', straw = '#e3c078', oak = '#6b4429';
const { lerp } = THREE.MathUtils;

// One angler keeps an unclaimed pier company. When a harbour opens there he
// picks up his bucket and moves to the walkway, out of the crane's way.
export function anglerSpot(harbors, seed) {
  return Math.floor(makeRand(seed ^ 0xf15)() * harbors.length);
}

// Board positions for both stations. Local +X faces the water.
export function stations(port, buildings) {
  const { dock, edge } = port, e = GEO.edges[edge];
  // Port-local spot on the deck: x out to sea, z along the quay.
  const deck = (x, z) => ({ x: dock.x + x * Math.cos(dock.ang) - z * Math.sin(dock.ang), y: 0.212, z: dock.z + x * Math.sin(dock.ang) + z * Math.cos(dock.ang) });
  const quay = { ...deck(0.196, 0.064), yaw: -dock.ang };
  // Keep off the gangway that the settlers use.
  const end = buildings[e.a] ? e.b : e.a, v = GEO.vertices[end];
  const other = GEO.vertices[end === e.a ? e.b : e.a];
  const t = 0.36, dx = v.x - dock.x, dz = v.y - dock.z, long = Math.hypot(dx, dz);
  // Face away from the other gangway, out over open water.
  let nx = -dz / long, nz = dx / long;
  if (nx * (other.x - v.x) + nz * (other.y - v.y) > 0) { nx = -nx; nz = -nz; }
  const walk = {
    x: dock.x + dx * t + nx * 0.034, y: 0.222 + 0.064 * t, z: dock.z + dz * t + nz * 0.034, yaw: -Math.atan2(nz, nx),
  };
  // The clear lane between the crane, the barrels and the stacked crates.
  const lane = [deck(0.075, 0.042), deck(-0.178, 0.004), { x: dock.x + dx * 0.27, y: 0.239, z: dock.z + dz * 0.27 }];
  return { quay, walk, lane };
}

function limb(mat, colour, length, r0, r1, end) {
  const upper = model([beam(colour, [0, 0, 0], [0, -length, 0], r0, r1, 9), round(colour, 0, -length, 0, r1, r1, r1, 8)], mat);
  const lower = model([beam(colour, [0, 0, 0], [0, -length, 0], r1, r1 * 0.8, 9), ...end(length)], mat);
  lower.position.y = -length;
  upper.add(lower);
  return { upper, lower };
}

function build(mat) {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  body.add(model([
    column(coat, 0, 0.034, 0, 0.0195, 0.0225, 0.062, 16).scale(0.82, 1, 1),
    round(coat, 0, 0.061, 0, 0.0165, 0.012, 0.0205, 14),
    round(trousers, 0, 0.002, 0, 0.0175, 0.012, 0.0205, 12),
    column('#8c5d1d', 0, 0.034, 0, 0.0205, 0.0215, 0.0025, 16).scale(0.84, 1, 1),
    beam('#8c5d1d', [0.0165, 0.06, 0], [0.0185, 0.01, 0], 0.0013),
    column('#a43426', 0.001, 0.0695, 0, 0.0115, 0.0145, 0.009, 14),
    beam('#a43426', [0.0115, 0.067, 0.004], [0.017, 0.046, 0.008], 0.0036, 0.0028),
  ], mat));
  const head = new THREE.Group();
  head.position.set(0.002, 0.075, 0);
  body.add(head);
  const face = [
    round(skin, 0.001, 0.0125, 0, 0.0135, 0.0165, 0.0135, 16),
    round(skin, 0.0145, 0.0115, 0, 0.0036, 0.0034, 0.0032, 8),
    round('#eee7d8', 0.0055, 0.0035, 0, 0.0115, 0.0098, 0.0115, 12),
    round('#eee7d8', 0.0125, 0.0075, 0, 0.004, 0.0022, 0.0072, 10),
  ];
  for (const s of [-1, 1]) face.push(
    round('#1c1512', 0.0133, 0.0165, 0.0052 * s, 0.0015, 0.0019, 0.0015, 7),
    round(skin, -0.001, 0.0125, 0.0135 * s, 0.0032, 0.0042, 0.0022, 8),
    round('#eee7d8', 0.012, 0.021, 0.0052 * s, 0.0024, 0.0013, 0.0034, 7),
  );
  head.add(model(face, mat));
  const summer = model([
    column(straw, 0, 0.0245, 0, 0.0295, 0.0315, 0.0026, 26),
    column('#d2ab5c', 0, 0.0305, 0, 0.0125, 0.0158, 0.0125, 18),
    round('#dbb768', 0, 0.0363, 0, 0.0126, 0.0038, 0.0126, 14),
    column('#a43426', 0, 0.0275, 0, 0.0163, 0.0165, 0.0036, 18),
  ], mat);
  const festive = model(santaHat().scale(0.72, 0.8, 0.72).translate(-0.021, -0.012, 0), mat);
  summer.rotation.z = -0.09;
  festive.visible = false;
  head.add(summer, festive);

  const hand = (l) => [round(skin, 0, -l, 0, 0.0056, 0.0062, 0.0056, 9)];
  const arms = [-1, 1].map(side => {
    const arm = limb(mat, coat, 0.027, 0.0077, 0.0063, hand);
    arm.upper.position.set(0, 0.06, side * 0.0215);
    body.add(arm.upper);
    return arm;
  });
  const legs = [-1, 1].map(side => {
    const leg = limb(mat, trousers, 0.036, 0.0093, 0.0076, (l) => [
      column(boot, 0, -l * 0.72, 0, 0.0092, 0.0086, l * 0.52, 12), round(boot, 0.0065, -l, 0, 0.0145, 0.0062, 0.0078, 10),
      column('#5a4334', 0, -l * 0.47, 0, 0.0098, 0.0098, 0.004, 12),
    ]);
    leg.upper.position.set(0, 0.002, side * 0.0098);
    body.add(leg.upper);
    return leg;
  });

  // Split cane, cork grip and a brass reel. The tip is a separate section so
  // that it can bend under a fish.
  const rod = new THREE.Group(), tip = new THREE.Group();
  rod.add(model([
    beam('#b07a3d', [0, 0, 0], [0.12, 0, 0], 0.0026, 0.0019, 8), beam('#d9b98a', [-0.026, 0, 0], [0.012, 0, 0], 0.0037, 0.0035, 10),
    round('#dba94e', 0.017, -0.0068, 0, 0.0058, 0.0058, 0.0042, 14), round('#5a4027', 0.017, -0.0068, 0.0052, 0.0018, 0.0018, 0.0018, 7),
  ], mat));
  tip.position.x = 0.12;
  tip.add(model([beam('#c18d4c', [0, 0, 0], [0.118, 0, 0], 0.0019, 0.0008, 7)], mat));
  rod.add(tip);
  body.add(rod);

  // The bucket holds the morning's catch.
  const catchOfTheDay = [];
  for (let i = 0; i < 3; i++)
    catchOfTheDay.push(round('#9fc3d2', 0, 0, 0, 0.0045, 0.0165, 0.0065, 10).rotateZ(0.5 - i * 0.45).rotateY(i * 2.2).translate(0.003 * (i - 1), 0.034, 0.003 * (1 - i)),
      paint(new THREE.ConeGeometry(0.0066, 0.009, 4), '#7ba6ba').rotateZ(Math.PI + 0.5 - i * 0.45).rotateY(i * 2.2).translate(0.003 * (i - 1) + (i - 1) * 0.008, 0.051, 0.003 * (1 - i)));
  const bucket = model([
    column('#a8743f', 0, 0.0155, 0, 0.0195, 0.0152, 0.031, 18), column('#3b3336', 0, 0.0065, 0, 0.0167, 0.016, 0.0035, 18),
    column('#3b3336', 0, 0.0245, 0, 0.0193, 0.0186, 0.0035, 18), column('#2a3b42', 0, 0.0305, 0, 0.0172, 0.0172, 0.0012, 18),
    paint(new THREE.TorusGeometry(0.0188, 0.0011, 5, 16, Math.PI), '#4a4044').rotateX(0.95).translate(0, 0.03, 0), ...catchOfTheDay,
  ], mat);
  root.add(bucket);
  const stool = model([box(oak, 0, 0.0065, 0, 0.034, 0.005, 0.037), ...[-1, 1].flatMap(a => [-1, 1].map(b => box('#4f3220', a * 0.013, 0.002, b * 0.015, 0.0045, 0.009, 0.0045)))], mat);
  root.add(stool);
  return { root, body, head, summer, festive, arms, legs, rod, tip, bucket, stool };
}

const lineMat = () => new THREE.LineBasicMaterial({ color: '#f4f6f2', transparent: true, opacity: 0.55 });

export class Angler {
  constructor(group, mat, ports, spot, seed) {
    this.port = ports[spot];
    this.random = makeRand(seed ^ 0x2f1d);
    this.rig = build(mat);
    group.add(this.rig.root);
    this.line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(13 * 3), 3)), lineMat());
    this.line.frustumCulled = false;
    this.float = model([round('#e8352a', 0, 0.0035, 0, 0.0062, 0.0062, 0.0062, 12), round('#fff6e6', 0, -0.001, 0, 0.0063, 0.0045, 0.0063, 12), column('#2d2624', 0, 0.0125, 0, 0.0009, 0.0009, 0.009, 6)], mat);
    this.ripples = [0, 1].map(() => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 36).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#e4fbff', transparent: true, opacity: 0, depthWrite: false }));
      group.add(ring);
      return ring;
    });
    this.fish = model([
      round('#a9d3df', 0, 0, 0, 0.0195, 0.0085, 0.0052, 14), round('#eef8f5', 0.002, -0.003, 0, 0.0155, 0.005, 0.0047, 12),
      paint(new THREE.ConeGeometry(0.0085, 0.013, 4), '#7fb2c4').scale(1, 1, 0.3).rotateZ(-Math.PI / 2).translate(-0.0235, 0, 0),
      round('#12181b', 0.0125, 0.002, 0.0042, 0.0014, 0.0014, 0.001, 6), round('#12181b', 0.0125, 0.002, -0.0042, 0.0014, 0.0014, 0.001, 6),
    ], mat);
    this.fish.visible = false;
    group.add(this.line, this.float, this.fish);
    this.tipAt = new THREE.Vector3();
    this.water = new THREE.Vector3();
    this.place({}, true);
    this.nextBite = 9 + this.random() * 12;
    this.bite = null;
  }

  dress(on) {
    this.rig.summer.visible = !on;
    this.rig.festive.visible = on;
  }

  pick(ray) {
    const depth = personHit(ray, this.at, lerp(0.18, 0.12, this.sit), 0.055);
    return depth < Infinity ? { depth, kind: 'fisher' } : null;
  }

  // Look round and wave. Returns false while the last greeting is still fresh.
  greet(eye) {
    if (this.hail != null && this.hail < 0.35) return false;
    this.hail = again(this.hail);
    this.toward = bearing(this.at, eye);
    return true;
  }

  // Owned harbours put him on the walkway, unclaimed ones at the end of the pier.
  place(buildings, instant) {
    const claimed = harborOwner(this.port.edge, buildings) != null;
    if (!instant && claimed === this.claimed) return;
    const { quay, walk, lane } = stations(this.port, buildings);
    const from = this.at ?? quay;
    this.claimed = claimed;
    this.goal = claimed ? walk : quay;
    this.goalSitting = !claimed;
    if (instant) {
      this.move = null;
      this.at = { ...this.goal };
      this.sit = this.goalSitting ? 1 : 0;
      this.cast = 1;
      return;
    }
    this.bite = null;
    this.move = { path: [from, ...(claimed ? lane : lane.reverse()), this.goal], age: 0, length: 0 };
    for (let i = 1; i < this.move.path.length; i++) this.move.length += Math.hypot(this.move.path[i].x - this.move.path[i - 1].x, this.move.path[i].z - this.move.path[i - 1].z);
  }

  walk(dt) {
    const m = this.move, speed = 0.17, rise = 0.55, settle = 0.75;
    m.age += dt;
    const travel = Math.min(m.length, Math.max(0, m.age - rise) * speed);
    this.gait = travel > 0 && travel < m.length ? 1 : 0;
    this.sit = Math.max(0, this.sit - dt / 0.45);
    this.cast = Math.max(0, this.cast - dt / 0.35);
    let left = travel, i = 1;
    for (; i < m.path.length - 1; i++) {
      const leg = Math.hypot(m.path[i].x - m.path[i - 1].x, m.path[i].z - m.path[i - 1].z);
      if (left < leg) break;
      left -= leg;
    }
    const a = m.path[i - 1], b = m.path[i];
    const leg = Math.max(0.001, Math.hypot(b.x - a.x, b.z - a.z)), f = Math.min(1, left / leg);
    let yaw = -Math.atan2(b.z - a.z, b.x - a.x);
    const arrived = m.age - rise - m.length / speed;
    if (arrived > 0) yaw = this.goal.yaw;
    const turn = Math.atan2(Math.sin(yaw - this.at.yaw), Math.cos(yaw - this.at.yaw));
    this.at = { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), z: lerp(a.z, b.z, f), yaw: m.age < rise * 0.6 ? this.at.yaw : this.at.yaw + turn * Math.min(1, dt * 9) };
    this.step = (travel / 0.075) * Math.PI;
    if (arrived > 0.25) {
      if (this.goalSitting) this.sit = Math.min(1, (arrived - 0.25) / 0.45);
      this.cast = Math.min(1, Math.max(0, arrived - 0.45) / 0.7);
    }
    if (arrived > settle + 0.5) {
      Object.assign(this, { move: null, at: { ...this.goal }, sit: this.goalSitting ? 1 : 0, cast: 1, gait: 0, nextBite: 7 + this.random() * 14 });
    }
  }

  update(t, dt) {
    if (this.move) this.walk(dt);
    else if (this.bite == null && (this.nextBite -= dt) < 0) this.bite = 0;
    const { root, body, head, arms, legs, rod, tip, bucket, stool } = this.rig;
    const { sit, cast, gait = 0, step = 0 } = this;
    // A bite: the float dips, he strikes, and a fish swings into the bucket.
    let pull = 0, haul = 0;
    if (this.bite != null) {
      this.bite += dt;
      const b = this.bite;
      pull = smooth(0, 0.2, b) * (1 - smooth(1.9, 2.5, b));
      haul = smooth(1.05, 2.1, b) * (1 - smooth(3.4, 4.3, b));
      if (b > 4.4) { this.bite = null; this.nextBite = 19 + this.random() * 32; }
    }
    root.position.set(this.at.x, this.at.y, this.at.z);
    root.rotation.y = this.at.yaw;
    if (this.hail != null && (this.hail += dt) >= GREETING) this.hail = null;
    const wave = greeting(this.hail, this.at.yaw, this.toward), notice = wave?.lift ?? 0;
    const bob = Math.abs(Math.sin(step)) * 0.0035 * gait;
    // Sitting drops the hips onto the stool with both boots over the edge.
    body.position.set(sit * -0.012, lerp(0.0745, 0.0165, sit) + bob, 0);
    body.rotation.z = lerp(-0.05, -0.1, sit) + 0.2 * haul - 0.05 * pull + 0.012 * Math.sin(t * 1.7);
    body.rotation.y = 0.05 * Math.sin(t * 0.43) * (1 - gait) + (wave ? 0.3 * wave.turn * notice * (1 - gait) : 0);
    head.rotation.set(0, (0.34 * Math.sin(t * 0.31) + 0.14 * Math.sin(t * 0.83)) * (1 - gait) * (1 - pull), -0.1 * (1 - gait) + 0.045 * Math.sin(t * 1.1) - 0.13 * pull + 0.3 * haul);
    if (wave) {
      head.rotation.y = lerp(head.rotation.y, 0.7 * wave.turn, notice);
      head.rotation.z += 0.16 * notice;
    }
    legs.forEach(({ upper, lower }, i) => {
      const swing = Math.sin(step + i * Math.PI) * gait;
      const dangle = 0.09 * Math.sin(t * 1.3 + i * 1.9) * sit;
      upper.rotation.z = lerp(swing * 0.55, 1.42, sit);
      lower.rotation.z = lerp(-Math.max(0, -Math.cos(step + i * Math.PI)) * 0.8 * gait, -1.24 + dangle, sit);
    });
    stool.visible = sit > 0.5;
    stool.position.set(-0.012, 0, 0);
    // Both hands on the grip. The left one works the reel.
    const raise = lerp(1.15, 0.36 + 0.62 * haul + 0.05 * Math.sin(t * 0.9) + 0.03 * pull * Math.sin(t * 31), cast);
    arms[1].upper.rotation.set(-0.18, 0, lerp(0.5, 0.78 + 0.35 * haul, cast));
    arms[1].lower.rotation.z = lerp(1.1, 0.92, cast);
    const carrying = gait > 0 || (this.move && cast < 0.3);
    arms[0].upper.rotation.set(carrying ? 0.12 : 0.34, 0, carrying ? 0.05 + 0.14 * Math.sin(step) : 0.72 + 0.35 * haul);
    arms[0].lower.rotation.set(0, carrying ? 0 : -0.2, carrying ? 0.12 : 1.1 + 0.16 * haul * Math.sin(t * 17));
    // Wave with the left hand, unless it holds the bucket or works the reel.
    if (wave && !carrying && this.bite == null) {
      const { upper, lower } = arms[0];
      upper.rotation.x = lerp(upper.rotation.x, -0.55, notice);
      upper.rotation.z = lerp(upper.rotation.z, 2.8, notice);
      lower.rotation.set(lerp(-0.2, 0.2 + 0.4 * wave.swing, notice), 0, lerp(lower.rotation.z, 0.15, notice));
    }
    rod.position.set(0.045, 0.043, 0.0175);
    rod.rotation.z = raise;
    tip.rotation.z = -(0.1 + 0.34 * pull * (1 - haul) + 0.24 * haul + 0.05 * Math.sin(t * 2.1)) * cast;
    if (carrying) bucket.position.set(0.004, 0.026 + bob, -0.035);
    else bucket.position.set(sit ? -0.004 : -0.012, sit ? 0 : -0.005, -0.052);

    root.updateMatrixWorld(true);
    this.tipAt.set(0.118, 0, 0).applyMatrix4(tip.matrixWorld);
    const facing = -this.at.yaw, reach = lerp(0.05, 0.115, cast);
    const wx = this.tipAt.x + Math.cos(facing) * reach, wz = this.tipAt.z + Math.sin(facing) * reach;
    const wet = cast * (1 - haul);
    const surface = 0.012 + 0.006 * Math.sin(t * 1.9 + 1) - 0.021 * pull * (1 - haul) * (0.7 + 0.3 * Math.sin(t * 23));
    // Out of the water the float swings in below the tip.
    this.water.set(lerp(this.tipAt.x, wx, wet), lerp(this.tipAt.y - 0.075, surface, wet), lerp(this.tipAt.z, wz, wet));
    this.line.visible = this.float.visible = cast > 0.04;
    this.float.position.copy(this.water);
    this.float.rotation.set(0.2 * Math.sin(t * 1.4), 0, 0.24 * Math.sin(t * 1.7));
    const points = this.line.geometry.attributes.position;
    for (let i = 0; i <= 12; i++) {
      const f = i / 12, sag = Math.sin(Math.PI * f) * 0.022 * (1 - 0.8 * pull);
      points.setXYZ(i, lerp(this.tipAt.x, this.water.x, f), lerp(this.tipAt.y, this.water.y, f) - sag, lerp(this.tipAt.z, this.water.z, f));
    }
    points.needsUpdate = true;
    const landed = this.bite ?? 0;
    this.fish.visible = landed > 1.12 && landed < 3.3;
    if (this.fish.visible) {
      const drop = smooth(2.7, 3.2, landed);
      const bin = bucket.getWorldPosition(new THREE.Vector3());
      this.fish.position.set(lerp(this.water.x, bin.x, drop), lerp(this.water.y - 0.026, bin.y + 0.045, drop) + 0.05 * Math.sin(Math.PI * drop), lerp(this.water.z, bin.z, drop));
      this.fish.rotation.set(0, this.at.yaw, Math.PI / 2 + 0.5 * Math.sin(t * 29) * (1 - drop));
    }
    this.ripples.forEach((ring, i) => {
      const age = (t * (0.42 + 1.4 * pull) + i * 0.5) % 1;
      ring.position.set(this.water.x, 0.021, this.water.z);
      ring.scale.setScalar(0.012 + age * (0.045 + 0.05 * pull));
      ring.material.opacity = wet > 0.9 ? (1 - age) ** 2 * (0.34 + 0.5 * pull) : 0;
    });
  }
}
