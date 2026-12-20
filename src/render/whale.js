import * as THREE from 'three';
import { hide } from './animals.js';
import { makeRand, model, paint, round, smooth, TAU } from './geo.js';

const ARRIVAL_SECONDS = 4;
const DEPARTURE_SECONDS = 2;

// Pick one three-turn visit per 60 turns, leaving a gap on both sides.
// Deriving the window from the map and turn also works when rejoining a game.
export function whaleVisit(seed, turn) {
  const cycle = Math.floor((turn - 1) / 60);
  const start = 60 * cycle + 5 + Math.floor(50 * makeRand(seed ^ (0x71de + cycle))());
  return turn >= start && turn < start + 3 ? start : null;
}

function whaleModel() {
  const slate = '#385473', dark = '#243953';
  const skin = hide([
    [-0.56, 0.055, 0, 0],
    [-0.51, 0.05, 0.026, 0.043],
    [-0.43, 0.016, 0.05, 0.05],
    [-0.32, -0.007, 0.079, 0.072],
    [-0.17, -0.002, 0.127, 0.116],
    [0.02, 0, 0.164, 0.15],
    [0.18, 0.002, 0.168, 0.158],
    [0.31, 0, 0.149, 0.144],
    [0.425, -0.008, 0.115, 0.109],
    [0.479, -0.01, 0.068, 0.066],
    [0.5, -0.012, 0, 0],
  ], slate, false, 4);
  // Countershading, flecks along the back and pale pleats below the jaw.
  const { position: p, color } = skin.attributes;
  const tint = new THREE.Color(), ivory = new THREE.Color('#e3e2ce');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const fleck = Math.sin(91 * x + 17 * z) + Math.sin(51 * z - 77 * y) + Math.cos(73 * x + 69 * z);
    const chin = smooth(-0.16, 0.22, x);
    const pale = 1 - smooth(-0.078, -0.041, y - 0.03 * chin + 0.005 * fleck);
    const pleat = 0.85 + 0.15 * Math.cos(90 * y + 4 * x);
    tint.fromBufferAttribute(color, i).multiplyScalar(1 + 0.55 * smooth(1.7, 2.8, fleck));
    tint.lerp(ivory, pale).multiplyScalar(1 - pale * chin * (1 - pleat));
    color.setXYZ(i, tint.r, tint.g, tint.b);
  }
  const parts = [
    skin,
    hide([
      [-0.32, 0.193, 0, 0],
      [-0.278, 0.162, 0.032, 0.012],
      [-0.25, 0.116, 0.065, 0.023],
      [-0.195, 0.11, 0.033, 0.031],
      [-0.137, 0.117, 0, 0],
    ], dark, false, 3),
  ];
  for (const side of [-1, 1]) {
    const jaw = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.255, -0.028, side * 0.15),
      new THREE.Vector3(0.31, -0.029, side * 0.141),
      new THREE.Vector3(0.37, -0.025, side * 0.127),
      new THREE.Vector3(0.425, -0.021, side * 0.108),
      new THREE.Vector3(0.468, -0.016, side * 0.079),
      new THREE.Vector3(0.488, -0.011, side * 0.046),
      new THREE.Vector3(0.498, -0.011, 0),
    ]);
    const fluke = hide([
      [0, 0.05, 0.018, 0.032],
      [0.067, 0.064, 0.022, 0.084],
      [0.147, 0.087, 0.016, 0.063],
      [0.221, 0.117, 0.009, 0.026],
      [0.25, 0.135, 0, 0],
    ], slate, false, 3).rotateY(-side * Math.PI / 2).translate(-0.5, 0, 0);
    const tip = fluke.attributes.position;
    for (let i = 0; i < tip.count; i++) tip.setX(i, tip.getX(i) - 2.3 * tip.getZ(i) ** 2);
    parts.push(
      fluke,
      paint(new THREE.TubeGeometry(jaw, 26, 0.0038, 6), '#162537'),
      round(slate, 0, 0, 0, 0.189, 0.034, 0.064, 18)
        .rotateZ(0.55).rotateY(side * 0.69).translate(-0.034, -0.066, side * 0.221),
      round('#142132', 0.213, 0.005, side * 0.155, 0.016, 0.014, 0.008),
      round('#fff5de', 0.218, 0.01, side * 0.162, 0.004, 0.004, 0.002),
      round('#172739', 0.203, 0.168, side * 0.012, 0.017, 0.004, 0.006),
    );
  }
  const body = model(parts, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.47 }));
  // Bend the tail continuously from the waist, keeping the flukes attached.
  const flex = body.geometry.attributes.position.clone();
  for (let i = 0; i < flex.count; i++) {
    const reach = Math.max(0, -flex.getX(i) - 0.14);
    flex.setY(i, flex.getY(i) + 0.8 * reach ** 2);
  }
  body.geometry.morphAttributes.position = [flex];
  body.updateMorphTargets();
  return body;
}

// A short column of spray breaks into droplets that fall back under gravity.
function blowhole(body, map) {
  const plume = new THREE.Group();
  plume.position.set(0.203, 0.17, 0);
  body.add(plume);
  const mist = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, color: '#edffff', transparent: true, depthWrite: false }),
  );
  const drops = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 6, 4),
    new THREE.MeshBasicMaterial({ color: '#f0ffff' }),
    40,
  );
  drops.frustumCulled = false;
  const drop = new THREE.Object3D();
  plume.add(mist, drops);
  return (t) => {
    plume.visible = t >= 0 && t < 1.45;
    if (!plume.visible) return;
    mist.position.set(-0.06 * t, 0.28 * t, 0);
    mist.scale.set(0.1 + 0.36 * t, 0.12 + 0.64 * t, 1);
    mist.material.opacity = smooth(0, 0.25, t) * (1 - smooth(0.38, 1.45, t));
    for (let i = 0; i < drops.count; i++) {
      const age = Math.max(0, t - 0.33 * i / drops.count);
      const height = age * (1.86 + 0.12 * (i % 7) - 2.95 * age);
      const spread = age * (0.11 + 0.057 * (i % 5));
      const a = i * TAU * 0.618;
      drop.position.set(Math.cos(a) * spread - 0.11 * age, Math.max(0, height), Math.sin(a) * spread);
      const r = 0.006 * smooth(0, 0.12, height);
      drop.scale.set(r, r * (1 + 4 * Math.abs(age - 0.4)), r);
      drop.updateMatrix();
      drops.setMatrixAt(i, drop.matrix);
    }
    drops.instanceMatrix.needsUpdate = true;
  };
}

export class BeachedWhale {
  constructor(group, seed, beach, mist) {
    this.seed = seed;
    this.root = new THREE.Group();
    this.root.position.set(beach.x, 0, beach.z);
    this.root.rotation.y = Math.PI / 2 - beach.angle;
    this.body = whaleModel();
    this.blow = blowhole(this.body, mist);
    this.root.add(this.body);
    group.add(this.root);
    this.reset();
  }

  reset() {
    this.visit = null;
    this.age = this.progress = 0;
    this.root.visible = false;
  }

  sync({ phase, turnNumber }) {
    if (phase !== 'play') return this.reset();
    const visit = whaleVisit(this.seed, turnNumber);
    if (visit === this.visit) return;
    this.visit = visit;
    if (visit == null) return; // The next wave carries it out.
    this.root.visible = true;
    this.progress = turnNumber === visit ? 0 : 1;
    this.age = this.progress * ARRIVAL_SECONDS;
    this.update(0);
  }

  update(dt) {
    if (!this.root.visible) return;
    const t = (this.age += dt);
    // Local +Z is out to sea. A swell rolls the whale broadside onto
    // the slope. Only the arrival and departure use wall-clock time.
    const step = this.visit ? dt / ARRIVAL_SECONDS : -dt / DEPARTURE_SECONDS;
    const p = THREE.MathUtils.clamp(this.progress + step, 0, 1);
    this.progress = p;
    if (!p && !this.visit) return this.reset();
    const ashore = smooth(0.53, 1, p);
    const swim = 1 - ashore;
    const lift = Math.sin(t * 4.2);
    const body = this.body;
    body.position.set(
      -0.34 * swim,
      -0.47 + 0.446 * smooth(0, 0.36, p) + 0.137 * ashore + 0.032 * swim * lift,
      0.82 * (1 - smooth(0, 1, p)),
    );
    body.rotation.set(-0.19 * ashore, 0.87 - 0.65 * ashore, 0.13 * ashore + swim * 0.081 * lift, 'YXZ');
    body.morphTargetInfluences[0] = 0.24 + 0.13 * Math.sin(1.7 * t) + swim * 0.76 * Math.cos(4.2 * t);
    body.scale.y = 1 + 0.022 * Math.sin(t * 1.5);
    this.blow(ashore === 1 ? (t - ARRIVAL_SECONDS - 0.2) % 13 : -1);
  }
}
