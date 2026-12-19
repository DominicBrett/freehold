import * as THREE from 'three';
import { GEO } from '../game/board.js';
import { TAU, TOP, smooth, column, beam, round, model, makeRand } from './geo.js';

export function huntingGrounds(board) {
  return GEO.hexes.flatMap((h) =>
    board.hexes[h.id].terrain === 'pasture'
      ? h.neighbors.filter((n) => board.hexes[n].terrain === 'forest').map((n) => ({ field: h.id, forest: n }))
      : [],
  );
}

const dark = '#2c2220',
  leather = '#794527',
  cream = '#ffefd0';
const colors = { sheep: '#fff8e5', bear: '#543323', cattle: '#a96737', horse: '#874126' };

// Forward is local +X. The head pivots at the shoulders, legs at the hips.
export function quadruped(kind, mat, coat) {
  const wool = kind === 'sheep',
    bear = kind === 'bear',
    horse = kind === 'horse',
    ox = kind === 'cattle';
  const fur = coat || colors[kind],
    legs = [],
    root = new THREE.Group();
  const H = horse ? 0.111 : bear ? 0.069 : wool ? 0.066 : 0.084;
  const trunk = [
    round(fur, 0, H, 0, 0.073, 0.041, 0.04),
    round(fur, -0.042, H, 0, 0.045, 0.042, 0.042),
    round(fur, 0.042, H, 0, 0.041, bear ? 0.052 : 0.04, 0.04),
  ];
  if (wool) {
    for (let i = 0; i < 15; i++) {
      const a = i * 2.4;
      const x = (i / 14 - 0.5) * 0.113;
      trunk.push(
        round(
          i % 3 ? '#fff8ea' : '#fffdf7',
          x,
          H + 0.024 * Math.cos(a),
          0.024 * Math.sin(a),
          0.033,
          0.025,
          0.025,
          9,
        ),
      );
    }
    trunk.push(round(cream, -0.084, H + 0.008, 0, 0.016, 0.021, 0.015, 7));
  }
  if (horse) {
    trunk.push(
      beam(leather, [0.032, H, 0], [0.05, H, 0], 0.046, 0.044, 16),
      round('#693927', -0.018, H + 0.036, 0, 0.029, 0.009, 0.033),
    );
    for (const k of [-1, 1])
      trunk.push(
        beam(dark, [-0.01, H + 0.04, k * 0.022], [0.008, H - 0.036, k * 0.035], 0.005),
        beam('#4a2820', [-0.07, 0.09, k * 0.041], [0.055, 0.1, k * 0.044], 0.0035),
        round('#dfaf50', 0.042, H, k * 0.045, 0.008, 0.008, 0.004),
      );
  }
  let tail;
  if (ox || horse) {
    tail = model(
      [
        beam(dark, [0, 0, 0], [-0.023, -0.044, 0], horse ? 0.012 : 0.003, horse ? 0.009 : 0.003),
        beam(dark, [-0.023, -0.042, 0], [-0.018, -0.077, 0], 0.009, 0.003),
      ],
      mat,
    );
    tail.position.set(-0.072, H + 0.017, 0);
    root.add(tail);
    if (ox)
      for (const k of [-1, 1])
        trunk.push(
          round(cream, -0.018, H + 0.008, k * 0.032, 0.032, 0.03, 0.011),
          round(cream, 0.017, H - 0.01, k * 0.033, 0.018, 0.022, 0.009),
        );
  }
  root.add(model(trunk, mat));
  const face = wool ? dark : fur,
    lift = horse ? 0.068 : 0.017;
  const skull = [
    beam(face, [0, 0, 0], [0.034, lift, 0], 0.03, 0.022),
    round(face, 0.042, lift, 0, 0.032, 0.029, 0.028),
    round(
      ox ? '#ebbe98' : bear ? '#966743' : horse ? '#663621' : face,
      0.068,
      lift - 0.013,
      0,
      0.023,
      0.016,
      0.019,
    ),
    round(dark, 0.086, lift - 0.014, 0, 0.007, 0.008, 0.013, 7),
  ];
  if (horse) skull.push(beam(dark, [-0.016, 0.012, 0], [0.027, lift + 0.021, 0], 0.012));
  for (const k of [-1, 1]) {
    skull.push(
      round(face, 0.031, lift + 0.024, k * 0.023, 0.011, horse ? 0.023 : 0.012, wool ? 0.021 : 0.01, 7),
      round('#110e0c', 0.057, lift + 0.005, k * 0.023, 0.005, 0.005, 0.005, 6),
    );
    if (ox)
      skull.push(beam(cream, [0.045, lift + 0.018, k * 0.019], [0.057, lift + 0.048, k * 0.05], 0.009, 0.001));
  }
  if (horse) {
    skull.push(
      beam(cream, [0.057, lift + 0.019, 0], [0.081, lift - 0.004, 0], 0.006),
      beam(dark, [0.068, lift - 0.011, 0], [0.072, lift - 0.014, 0], 0.021, 0.021, 12),
    );
    for (const side of [-1, 1])
      skull.push(
        beam(dark, [0.022, lift + 0.016, side * 0.022], [0.072, lift - 0.014, side * 0.019], 0.0028),
        round('#eab854', 0.065, lift - 0.012, side * 0.022, 0.004, 0.004, 0.004),
      );
  }
  if (horse) {
    // Slope the bridge down toward the bit, and feather the mane along the neck.
    for (const piece of skull) piece.rotateZ(-0.32).translate(-0.008, 0.009, 0);
    for (let i = 0; i < 7; i++) {
      const y = 0.023 + i * 0.009;
      skull.push(beam('#311f1b', [0.44 * y, y, 0], [-0.018 + 0.44 * y, y - 0.022, 0.003], 0.009, 0.005));
    }
  }
  const head = model(skull, mat);
  head.position.set(0.044, H + 0.01, 0);
  root.add(head);
  for (const side of [-1, 1])
    for (const end of [-1, 1]) {
      const thick = bear ? 0.019 : wool ? 0.008 : 0.011;
      if (horse || ox) {
        const knee = H * 0.54;
        const dx = end > 0 ? 0.009 : -0.014;
        const leg = model(
          [beam(fur, [0, 0, 0], [dx, -knee, 0], 0.02, 0.008, 9), round(fur, dx, -knee, 0, 0.011, 0.013, 0.009, 8)],
          mat,
        );
        const shin = model(
          [
            beam(fur, [0, 0, 0], [-dx, -H * 0.27, 0], 0.008, 0.006),
            beam(end === 1 ? cream : fur, [-dx, -H * 0.27, 0], [0.004 - dx, -H * 0.42, 0], 0.006, 0.008),
            round(dark, 0.007 - dx, -H * 0.41, 0, 0.012, 0.008, 0.009, 8),
          ],
          mat,
        );
        shin.position.set(dx, -knee, 0);
        leg.position.set(end * 0.053, H, side * 0.024);
        leg.add(shin);
        root.add(leg);
        legs.push({ leg, shin, phase: side * end, end });
        continue;
      }
      const leg = model(
        [
          column(wool ? dark : fur, 0, -H * 0.4, 0, thick * 1.42, thick * 0.76, H * 0.8, 7),
          beam(wool ? dark : fur, [0, -H * 0.72, 0], [0.006, -H + 0.006, 0], thick * 0.8, thick * 0.65),
          round(dark, 0.01, -H + 0.006, 0, thick * 1.2, 0.008, thick, 6),
        ],
        mat,
      );
      leg.position.set(end * 0.049, H, side * 0.023);
      legs.push({ leg, phase: side * end, end });
      root.add(leg);
    }
  function pose(step, gait, graze = 0) {
    for (const { leg, shin, phase, end } of legs) {
      const stride = step + (tail && end === 1 ? 0.8 : 0);
      leg.rotation.z = Math.sin(stride) * phase * 0.48 * gait;
      if (shin) {
        const swing = Math.max(0, phase * Math.cos(stride)) * gait;
        shin.rotation.z = -end * 0.72 * swing;
        leg.rotation.z += end * 0.24 * swing;
        leg.position.y = H + 0.007 * swing - H * (1 - Math.cos(leg.rotation.z)) * 0.85;
      }
    }
    if (tail) tail.rotation.x = 0.37 * Math.sin(step * 0.41);
    head.rotation.z = -0.96 * graze + Math.cos(step) * 0.08 * gait;
    head.position.y = H + 0.01 + Math.sin(step * 0.5) * 0.004;
    root.rotation.x = Math.sin(step) * 0.045 * gait;
  }
  return { root, pose, head };
}

function turnTo(root, angle, dt) {
  const delta = angle - root.rotation.y;
  root.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * Math.min(1, dt * 9);
}

export class Wildlife {
  constructor(group, board, surfaces, dust) {
    this.random = makeRand(board.seed ^ 709);
    this.dust = dust;
    this.surfaces = surfaces;
    this.herds = new Map();
    this.woods = huntingGrounds(board);
    this.nextHunt = 23 + this.random() * 17;
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
    this.bear = quadruped('bear', this.mat);
    this.bear.root.scale.setScalar(1.76);
    this.bear.root.visible = false;
    group.add(this.bear.root);
    for (const h of GEO.hexes) {
      if (board.hexes[h.id].terrain !== 'pasture') continue;
      const flock = [],
        start = this.random() * TAU;
      for (let j = 0; j < 5; j++) {
        const animal = quadruped('sheep', this.mat);
        animal.root.scale.setScalar(0.92 + this.random() * 0.21);
        group.add(animal.root);
        flock.push({ ...animal, angle: start + (j * TAU) / 5, phase: this.random() * TAU, step: 0, absent: 0 });
      }
      this.herds.set(h.id, flock);
    }
  }

  beginHunt() {
    const rand = this.random;
    if (!this.woods.length || this.hunt) return;
    const { field, forest } = this.woods[Math.floor(rand() * this.woods.length)];
    const h = GEO.hexes[field],
      from = GEO.hexes[forest];
    const angle = Math.atan2(from.y - h.y, from.x - h.x);
    const flock = this.herds.get(field);
    const prey = flock.reduce((a, b) => (Math.cos(angle - a.angle) > Math.cos(angle - b.angle) ? a : b));
    this.hunt = { field, forest, angle, prey, elapsed: 0 };
    this.bear.root.rotation.y = Math.PI - angle;
    this.bear.root.visible = true;
  }

  update(t, dt) {
    if (!this.hunt && this.woods.length && (this.nextHunt -= dt) <= 0) this.beginHunt();
    const hunt = this.hunt;
    if (hunt) hunt.elapsed += dt;
    for (const [id, flock] of this.herds) {
      const h = GEO.hexes[id];
      for (const sheep of flock) {
        const { root, phase } = sheep;
        if (sheep.absent > 0) {
          sheep.absent -= dt;
          if (sheep.absent > 0) {
            sheep.angle += dt * 0.056;
            continue;
          }
          const spaces = flock
            .filter((other) => other !== sheep)
            .map((other) => other.angle % TAU)
            .sort((a, b) => a - b);
          let gap = 0;
          spaces.forEach((a, i) => {
            const span = (spaces[i + 1] ?? spaces[0] + TAU) - a;
            if (span > gap) {
              gap = span;
              sheep.angle = a + span / 2;
            }
          });
          root.visible = true;
          root.rotation.z = 0;
        }
        const panic = hunt?.field === id && hunt.elapsed > 1.85 && hunt.elapsed < 4.25;
        // Maintain personal space while faster sheep catch up to grazing flock mates.
        const ahead = flock
          .filter((other) => other !== sheep && !other.absent)
          .map((other) => (((other.angle - sheep.angle) % TAU) + TAU) % TAU);
        const speed =
          (panic ? 1 : smooth(-0.2, 0.56, Math.sin(t * 0.69 + phase))) * smooth(0.56, 0.82, Math.min(...ahead));
        sheep.angle += dt * (panic ? 0.57 : 0.112) * speed;
        const radius = 0.493 + 0.102 * Math.sin(phase + sheep.angle * 2.6);
        const x = radius * Math.cos(sheep.angle),
          z = radius * Math.sin(sheep.angle);
        sheep.step += dt * speed * (panic ? 17 : 6);
        root.position.set(
          h.x + x,
          this.surfaces[id].height(x, z) + 0.004 * speed * Math.abs(Math.sin(sheep.step)),
          h.y + z,
        );
        turnTo(root, -sheep.angle - Math.PI / 2 + 0.24 * Math.sin(t + phase), dt);
        sheep.pose(sheep.step, speed, (1 - speed) * (0.72 + 0.2 * Math.sin(t * 3)));
      }
    }
    if (!hunt) return;
    const { field, forest, angle, prey, elapsed: e } = hunt;
    const h = GEO.hexes[field],
      from = GEO.hexes[forest];
    const bear = this.bear.root;
    const homeX = h.x + 1.33 * Math.cos(angle),
      homeZ = h.y + 1.33 * Math.sin(angle);
    const charge = smooth(0, 4.2, e) - smooth(5.5, 9.6, e);
    const x = THREE.MathUtils.lerp(homeX, prey.root.position.x, charge);
    const z = THREE.MathUtils.lerp(homeZ, prey.root.position.z, charge);
    const inWoods = Math.hypot(x - from.x, z - from.y) < Math.hypot(x - h.x, z - h.y);
    const tile = inWoods ? from : h;
    const leap = e > 3.7 && e < 4.3 ? 0.108 * Math.sin(((e - 3.7) * Math.PI) / 0.6) : 0;
    if ((e > dt && e < 4.2) || e > 5.5) turnTo(bear, Math.atan2(bear.position.z - z, x - bear.position.x), dt);
    bear.position.set(x, this.surfaces[tile.id].height(x - tile.x, z - tile.y) + leap, z);
    this.bear.pose(e * 12, e < 4.2 || e > 5.5 ? 1 : 0, e > 4.2 && e < 5.5 ? 0.95 : 0);
    if (e >= 4.2 && prey.root.visible) {
      if (!hunt.struck) {
        this.dust(x, TOP, z);
        hunt.struck = true;
      }
      prey.root.rotation.z = -1.5 * smooth(4.2, 4.62, e);
      if (e > 5.1) {
        prey.root.visible = false;
        prey.absent = 19;
      }
    }
    if (e > 9.6) {
      bear.visible = false;
      this.hunt = null;
      this.nextHunt = 53 + this.random() * 61;
    }
  }
}
