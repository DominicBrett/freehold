import * as THREE from 'three';
import { GEO } from '../game/board.js';
import { publicVP } from '../game/rules.js';
import { TAU, smooth, beam, round, paint, model, makeRand } from './geo.js';
import { quadruped, startled, animalHit, FRIGHT } from './animals.js';
import { dressUp } from './jumpers.js';

export function huntingGrounds(board) {
  return GEO.hexes.flatMap((h) =>
    board.hexes[h.id].terrain === 'pasture'
      ? h.neighbors
          .filter((n) => board.hexes[n].terrain === 'forest')
          .map((n) => ({ field: h.id, forest: n }))
      : [],
  );
}

const { lerp, clamp } = THREE.MathUtils;
const strike = 4.15,
  remainsAt = 5.35,
  goneAt = 5.94,
  bearSize = 1.62;

function bones() {
  const ivory = '#ffefcc',
    parts = [];
  for (const s of [-1, 1]) {
    const a = [-0.056, 0.014, s * 0.042],
      b = [0.059, 0.017, -s * 0.044];
    parts.push(beam(ivory, a, b, 0.005));
    for (const [x, y, z] of [a, b])
      for (const k of [-1, 1])
        parts.push(round(ivory, x + k * 0.003, y, z + s * k * 0.004, 0.007, 0.007, 0.007));
  }
  for (let i = 0; i < 6; i++) {
    const rib = paint(new THREE.TorusGeometry(0.023 - 0.001 * i, 0.0029, 6, 12, Math.PI), ivory);
    parts.push(rib.rotateY(Math.PI / 2).translate(-0.045 + i * 0.012, 0.014, 0));
  }
  parts.push(
    beam(ivory, [-0.054, 0.035, 0], [0.026, 0.031, 0], 0.005),
    round(ivory, 0.046, 0.03, 0, 0.023, 0.018, 0.02),
    round(ivory, 0.067, 0.022, 0, 0.018, 0.009, 0.012),
  );
  for (const s of [-1, 1]) parts.push(round('#4a382b', 0.054, 0.034, s * 0.016, 0.007, 0.007, 0.004));
  const pile = model(
    parts,
    new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 1 }),
  );
  pile.castShadow = pile.visible = false;
  return pile;
}

// Local coordinates stay inside the meadow, with clearance for oak, fences and paving.
function keepInside(p, id) {
  const r = Math.max(1, Math.hypot(p.x / 0.62, p.z / 0.56));
  p.x /= r;
  p.z /= r;
  const side = id % 2 ? 1 : -1;
  if (Math.abs(p.z) < 0.3) p.x = side * Math.min(side * p.x, 0.48 + 0.14 * smooth(0.18, 0.3, Math.abs(p.z)));
  return p;
}

function steer(angle, target, maxTurn) {
  const delta = target - angle;
  return angle + clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -maxTurn, maxTurn);
}

export class Wildlife {
  constructor(group, board, surfaces, dust) {
    this.random = makeRand(board.seed ^ 709);
    this.dust = dust;
    this.surfaces = surfaces;
    this.herds = new Map();
    this.woods = huntingGrounds(board);
    this.nextHunt = 23 + this.random() * 17;
    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      side: THREE.DoubleSide,
    });
    this.bear = quadruped('bear', this.mat);
    this.bear.root.visible = false;
    this.bones = bones();
    group.add(this.bear.root, this.bones);
    this.lambsUnlocked = false;
    this.outfits = [dressUp(this.bear, 'bear', 'santa', this.mat)];
    const adult = quadruped('sheep', this.mat),
      lamb = quadruped('lamb', this.mat);
    for (const h of GEO.hexes) {
      if (board.hexes[h.id].terrain !== 'pasture') continue;
      const flock = [];
      this.herds.set(h.id, flock);
      for (let i = 0; i < 7; i++) {
        const young = i >= 5,
          rig = (young ? lamb : adult).clone();
        rig.root.rotation.order = 'YXZ';
        const sheep = {
          ...rig,
          young,
          dam: young ? flock[i - 5] : null,
          id: h.id,
          scale: (young ? 0.53 : 0.9) + this.random() * (young ? 0.08 : 0.17),
          pace: (young ? 0.112 : 0.061) + this.random() * 0.047,
          phase: this.random() * TAU,
          step: this.random() * TAU,
          absent: 0,
          fright: null,
        };
        // Santa for the ewes, elves for the lambs, and an elf or two among the
        // grown-ups so both appear from the first turn.
        const elf = young ? i !== 6 : i % 3 === 1;
        this.outfits.push(dressUp(rig, young ? 'lamb' : 'sheep', elf ? 'elf' : 'santa', this.mat));
        this.place(sheep, flock, 0);
        rig.root.visible = !young;
        group.add(rig.root);
        flock.push(sheep);
      }
    }
  }

  // Christmas jumpers and hats for every flock, and for the bear.
  dress(on) {
    for (const wear of this.outfits) wear(on);
  }

  // The closest animal under a ray that is free to react.
  pick(ray) {
    let hit = null;
    for (const flock of this.herds.values())
      for (const a of flock) {
        if (!a.root.visible || a.fallen || a.grow > 0.3 || a === this.hunt?.prey) continue;
        const depth = animalHit(ray, a.root, a.scale);
        if (depth < (hit?.depth ?? Infinity)) hit = { depth, kind: a.young ? 'lamb' : 'sheep', animal: a, flock };
      }
    return hit;
  }

  // Spring straight up, then bolt away from whatever caused it. Returns false
  // for an animal that is still in the air from the last time.
  startle({ animal: a, flock }, dx, dz) {
    if (a.fright != null && a.fright < 0.45) return false;
    a.fright = 0;
    a.landed = false;
    a.panic = 1.5;
    a.scare = { x: a.x - dx * 0.4, z: a.z - dz * 0.4 };
    a.swerve = this.random() < 0.5 ? -1 : 1;
    for (const b of flock) {
      // The nearest neighbours flinch a moment later.
      if (b === a || !b.root.visible || b.fallen || b.fright != null) continue;
      const gap = Math.hypot(a.x - b.x, a.z - b.z);
      if (gap < 0.3) Object.assign(b, { fright: -0.09 - gap * 0.7, mild: true, landed: false, swerve: a.swerve });
    }
    return true;
  }

  // Runs in place of the ordinary walk while the hooves are off the ground.
  jump(a, t, dt) {
    a.fright += dt;
    if (a.fright <= 0) return false;
    const { lift, pitch, stretch, tuck, air } = startled(a.fright);
    const force = a.mild ? 0.42 : 1;
    if (a.fright >= FRIGHT) {
      a.fright = null;
      a.root.rotation.z = 0;
      a.root.scale.setScalar(a.scale);
      if (!a.mild) {
        a.target = this.patch(a, this.herds.get(a.id), a.scare);
        a.skip = true;
        a.timeout = 1.7;
      }
      a.mild = false;
      return false;
    }
    if (air) {
      a.angle += a.swerve * dt * 2.3 * force;
      a.x += Math.cos(a.angle) * dt * 0.12 * force;
      a.z += Math.sin(a.angle) * dt * 0.12 * force;
      keepInside(a, a.id);
    }
    const h = GEO.hexes[a.id];
    const ground = this.surfaces[a.id].height(a.x, a.z);
    if (!a.landed && a.fright > 0.435) {
      a.landed = true;
      if (!a.mild) this.onLand?.(h.x + a.x, ground, h.y + a.z);
    }
    a.graze = 0;
    a.speed = 0;
    // Legs shoot out stiffly on the way up and gather for the landing.
    a.pose(a.step, 0.95 * tuck * force, -0.34 * force * Math.min(1, a.fright * 9), {
      time: t + a.phase, look: 0.5 * a.swerve * tuck, run: 1, fold: 0.52 * tuck * force,
    });
    a.root.rotation.y = -a.angle;
    a.root.rotation.z = pitch * force;
    a.root.position.set(h.x + a.x, ground + lift * (a.young ? 0.115 : 0.132) * force, h.y + a.z);
    const s = a.scale, k = 1 + (stretch - 1) * force;
    a.root.scale.set(s / Math.sqrt(k), s * k, s / Math.sqrt(k));
    return true;
  }

  // Score is public to all seats. Keep the lambs if an award later changes hands.
  sync(state) {
    if (this.lambsUnlocked || !state.players.some((_, i) => publicVP(state, i) > 6)) return;
    this.lambsUnlocked = true;
    for (const flock of this.herds.values())
      for (const sheep of flock) {
        if (sheep.young) this.place(sheep, flock, 0.95 + this.random() * 0.65);
      }
  }

  reset() {
    this.lambsUnlocked = false;
    if (this.hunt) this.nextHunt = 23 + this.random() * 17;
    this.hunt = null;
    this.bear.root.visible = this.bones.visible = false;
    for (const flock of this.herds.values())
      for (const sheep of flock) {
        if (sheep.young) sheep.root.visible = false;
        else if (sheep.absent || sheep.fallen) this.place(sheep, flock, 0);
        sheep.fleeing = false;
        if (sheep.fright != null) sheep.root.rotation.z = 0;
        sheep.fright = null;
      }
  }

  // Sample patches independently. A frightened sheep prefers ground further
  // from the bear. A lamb normally picks a patch near its mother.
  patch(sheep, flock, danger) {
    const rand = this.random;
    let best,
      score = -Infinity;
    if (sheep.young && (!sheep.dam.root.visible || sheep.dam.fallen))
      sheep.dam = flock.find((a) => !a.young && a.root.visible && !a.fallen);
    for (let i = 0; i < 12; i++) {
      const a = TAU * rand(),
        near = sheep.young && !danger;
      const r = near ? 0.14 + rand() * 0.16 : 0.58 * Math.sqrt(rand());
      const p = keepInside(
        { x: (near ? sheep.dam.x : 0) + Math.cos(a) * r, z: (near ? sheep.dam.z : 0) + Math.sin(a) * r },
        sheep.id,
      );
      let space = 0.23;
      for (const other of flock)
        if (other !== sheep && other.root.visible)
          space = Math.min(space, Math.hypot(p.x - other.x, p.z - other.z));
      const merit =
        space + (danger ? 0.34 * Math.hypot(p.x - danger.x, p.z - danger.z) + rand() * 0.16 : rand() * 0.06);
      if (merit > score) {
        best = p;
        score = merit;
      }
    }
    return best;
  }

  place(sheep, flock, grow) {
    const start = this.patch(sheep, flock);
    Object.assign(sheep, start, {
      angle: this.random() * TAU,
      speed: 0,
      rest: this.random() * 3,
      target: null,
      graze: 0,
      absent: 0,
      fallen: false,
      fleeing: false,
      skip: false,
      grow,
    });
    sheep.root.visible = true;
    sheep.root.scale.setScalar(grow ? 0.001 : sheep.scale);
    sheep.root.rotation.set(0, -sheep.angle, 0);
    sheep.pose(sheep.step, 0);
    const h = GEO.hexes[sheep.id];
    sheep.root.position.set(h.x + sheep.x, this.surfaces[h.id].height(sheep.x, sheep.z), h.y + sheep.z);
  }

  wander(a, flock, t, dt, danger) {
    const young = a.young,
      rand = this.random;
    const separation = danger ? Math.hypot(a.x - danger.x, a.z - danger.z) : Infinity;
    const fleeing = separation < 0.86;
    const catchUp = young && !fleeing && Math.hypot(a.x - a.dam.x, a.z - a.dam.z) > 0.39;
    if ((fleeing && !a.fleeing) || (!a.target && ((a.rest -= dt) <= 0 || catchUp))) {
      a.target = this.patch(a, flock, fleeing ? danger : null);
      a.skip = young && (catchUp || rand() < 0.38);
      a.timeout = 2 + rand() * 4;
    }
    a.fleeing = fleeing;
    const running = fleeing || a.skip;
    let dx = 0,
      dz = 0,
      desired = 0;
    if (a.target) {
      dx = a.target.x - a.x;
      dz = a.target.z - a.z;
      const distance = Math.hypot(dx, dz);
      if (distance < 0.044 || (a.timeout -= dt) <= 0) {
        a.target = null;
        a.skip = false;
        a.rest = fleeing ? 0.24 : (young ? 0.45 : 1.3) + rand() * (young ? 2.2 : 5.1);
      } else {
        desired = (fleeing ? 0.32 : running ? 0.221 : a.pace) * smooth(0.02, 0.12, distance);
        dx /= distance;
        dz /= distance;
      }
    }
    // Steer past neighbours before contact, including stationary grazers.
    for (const b of flock) {
      if (a === b || !b.root.visible) continue;
      const x = a.x - b.x,
        z = a.z - b.z,
        dist = Math.hypot(x, z);
      const gap = 0.1 * (a.scale + b.scale);
      if (dist > 0 && dist < gap) {
        const force = 1 - smooth(0.52 * gap, gap, dist);
        dx += (x / dist) * force * 1.7;
        dz += (z / dist) * force * 1.7;
        desired = Math.max(desired, force * 0.08);
      }
    }
    // Break away from the bear even when it cuts across the path to a patch.
    if (fleeing && a !== danger.prey && separation < 0.49) {
      const push = (3 * (1 - smooth(0.2, 0.49, separation))) / Math.max(0.001, separation);
      dx += (a.x - danger.x) * push;
      dz += (a.z - danger.z) * push;
      desired = Math.max(desired, 0.27);
    }
    if (desired) {
      const dir = Math.atan2(dz, dx);
      a.angle = steer(a.angle, dir, dt * (running ? 6.4 : 2.1));
      desired *= Math.max(0, Math.cos(dir - a.angle));
    }
    a.speed = lerp(a.speed, desired, 1 - Math.exp(-dt * (running ? 9 : 5)));
    const x = a.x,
      z = a.z;
    a.x += Math.cos(a.angle) * dt * a.speed;
    a.z += Math.sin(a.angle) * dt * a.speed;
    keepInside(a, a.id);
    const travel = Math.hypot(a.x - x, a.z - z);
    const gait = smooth(0.002, 0.053, travel / Math.max(0.0001, dt));
    a.step += (TAU * travel) / (a.stride * a.scale);
    const clock = t + a.phase;
    const alert = fleeing || Math.sin(clock * 1.13 + a.phase) > 0.69;
    a.graze = lerp(
      a.graze,
      alert ? 0 : (1 - gait) * (0.93 + 0.06 * Math.sin(clock * 4.1)),
      1 - Math.exp(-dt * 5),
    );
    a.root.rotation.y = -a.angle;
    a.pose(a.step, gait, a.graze, {
      time: clock,
      look: Math.sin(clock * 1.83) * (0.12 + (alert ? 0.39 : 0)),
      run: running ? 1 : 0,
    });
    const hop = running ? gait * (young ? 0.026 : 0.011) * Math.max(0, Math.sin(a.step)) : 0;
    const h = GEO.hexes[a.id];
    a.root.position.set(h.x + a.x, this.surfaces[a.id].height(a.x, a.z) + hop, h.y + a.z);
    a.grow = Math.max(0, a.grow - dt);
    a.root.scale.setScalar(a.scale * Math.max(0.001, 1 - smooth(0, 1, a.grow)));
  }

  beginHunt() {
    if (!this.woods.length || this.hunt || this.bones.visible) return;
    const { field, forest } = this.woods[Math.floor(this.random() * this.woods.length)];
    const h = GEO.hexes[field],
      from = GEO.hexes[forest];
    const angle = Math.atan2(from.y - h.y, from.x - h.x);
    const x = 1.32 * Math.cos(angle),
      z = 1.32 * Math.sin(angle);
    const distance = (a) => Math.hypot(x - a.x, z - a.z);
    const prey = this.herds
      .get(field)
      .filter((a) => !a.young && a.root.visible)
      .reduce((a, b) => (distance(a) < distance(b) ? a : b));
    this.hunt = { field, forest, prey, elapsed: 0, homeX: x, homeZ: z, x, z, step: 0 };
    this.bear.root.rotation.y = Math.PI - angle;
    this.bear.root.visible = true;
  }

  attack(dt) {
    const hunt = this.hunt;
    const { field, forest, prey, elapsed: e, homeX, homeZ } = hunt;
    const h = GEO.hexes[field],
      from = GEO.hexes[forest];
    const bear = this.bear.root;
    const approach =
      0.23 * smooth(0, 1.98, e) + 0.59 * smooth(1.68, 3.55, e) + 0.18 * smooth(3.68, strike, e);
    const retreat = smooth(6.65, 10.3, e);
    // Commit the pounce to one spot. The bear stops short so its paw and
    // muzzle reach the sheep while its weight stays on its hindquarters.
    const heading = Math.atan2(prey.z - homeZ, prey.x - homeX);
    const path = approach * (1 - retreat),
      arc = 0.115 * Math.sin(path * Math.PI) * (retreat ? -1 : 1);
    const x = lerp(homeX, prey.x - 0.174 * Math.cos(heading), path) - arc * Math.sin(heading);
    const z = lerp(homeZ, prey.z - 0.174 * Math.sin(heading), path) + arc * Math.cos(heading);
    const travel = Math.hypot(x - hunt.x, z - hunt.z);
    const yaw = e < 6.08 ? -Math.atan2(prey.z - z, prey.x - x) : -Math.atan2(homeZ - z, homeX - x);
    bear.rotation.y = steer(bear.rotation.y, yaw, dt * 5.1);
    const wx = h.x + x,
      wz = h.y + z;
    const tile = Math.hypot(wx - from.x, wz - from.y) < Math.hypot(x, z) ? from : h;
    const leap = 0.066 * Math.sin(Math.PI * smooth(3.65, strike, e));
    bear.position.set(wx, this.surfaces[tile.id].height(wx - tile.x, wz - tile.y) + leap, wz);
    bear.scale.setScalar(bearSize * (smooth(0, 0.62, e) - smooth(9.74, 10.3, e)));
    hunt.x = x;
    hunt.z = z;
    hunt.step += (TAU * travel) / (this.bear.stride * bearSize);
    const rear = smooth(3.12, 3.75, e) - smooth(3.8, strike, e);
    const swipe = smooth(3.77, 4.1, e) - smooth(4.24, 4.58, e);
    const feed = (smooth(4.23, 4.58, e) - smooth(5.73, 6.2, e)) * (0.81 + 0.15 * Math.sin(e * 10));
    const gait = smooth(0.012, 0.2, travel / Math.max(dt, 0.0001));
    this.bear.pose(hunt.step, gait, feed + 0.33 * swipe, {
      time: e,
      rear,
      swipe,
      run: smooth(1.8, 2.4, e) - smooth(3.52, 3.77, e),
    });
    if (e >= 3.58 && e < strike) {
      const brace = smooth(3.58, 4.01, e);
      prey.pose(prey.step, 1 - brace, 0, { time: e, look: 0.68 * brace, fold: 0.18 * brace });
      prey.root.position.y = this.surfaces[field].height(prey.x, prey.z);
    }
    if (e >= strike && prey.root.visible) {
      const { root } = prey;
      if (!prey.fallen) {
        this.dust(...root.position.toArray());
        prey.fallen = true;
        this.bones.position.copy(root.position);
        this.bones.rotation.y = root.rotation.y;
      }
      const fall = smooth(strike, 4.63, e),
        settle = smooth(4.65, 5.04, e);
      const sink = smooth(remainsAt - 0.14, goneAt, e);
      root.rotation.x = (fall * Math.PI) / 2;
      root.rotation.z = -0.43 * (fall - settle);
      // Roll around the chest, keeping the fleece above the grass. The
      // model's origin normally sits between the hooves, below that pivot.
      const offset = Math.sin(root.rotation.x) * 0.073 * prey.scale;
      root.position.copy(this.bones.position);
      root.position.x += Math.sin(prey.angle) * offset;
      root.position.z -= Math.cos(prey.angle) * offset;
      root.position.y += prey.scale * (0.039 * fall - 0.065 * sink);
      root.scale.setScalar(prey.scale * (1 - sink));
      prey.pose(prey.step + 0.5 * Math.sin(22 * e), fall - settle, 0.18 * fall, {
        time: e,
        fold: 0.18 + 0.71 * fall,
      });
      if (e >= remainsAt) {
        this.bones.visible = true;
        this.bones.material.opacity = smooth(remainsAt, goneAt, e);
      }
      if (e >= goneAt) {
        root.visible = false;
        prey.absent = 18;
      }
    }
    if (e >= 10.3) {
      bear.visible = false;
      this.hunt = null;
      this.nextHunt = 53 + this.random() * 61;
    }
  }

  update(t, dt) {
    if (!this.hunt && this.woods.length && (this.nextHunt -= dt) <= 0) this.beginHunt();
    const hunt = this.hunt;
    if (hunt) hunt.elapsed += dt;
    for (const [id, flock] of this.herds) {
      const threat = hunt?.field === id && hunt.elapsed > 1.32 && hunt.elapsed < 7.5 ? hunt : null;
      for (const a of flock) {
        if (a.young && !this.lambsUnlocked) continue;
        if (a.absent > 0) {
          a.absent -= dt;
          this.bones.material.opacity = smooth(1.35, 5.35, a.absent);
          this.bones.visible = this.bones.material.opacity > 0;
          if (a.absent <= 0) this.place(a, flock, 1);
          continue;
        }
        if (a === hunt?.prey && hunt.elapsed >= 3.58) {
          a.fright = null;
          continue;
        }
        if (a.fright != null && this.jump(a, t, dt)) continue;
        this.wander(a, flock, t, dt, threat);
      }
    }
    if (hunt) this.attack(dt);
  }
}
