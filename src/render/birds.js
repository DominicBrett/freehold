import * as THREE from 'three';
import { round, paint, beam, finish, model, smooth } from './geo.js';

// A bird that is startled swerves out quickly and glides back at leisure.
const SCARE = 2.2;
const swerve = (u) => smooth(0, 0.3, u) * (1 - smooth(0.75, SCARE, u));

export function flightPath(t, index) {
  const pass = Math.floor((t + 3) / 47),
    elapsed = t + 3 - pass * 47;
  const row = Math.ceil(index / 2),
    side = index % 2 ? 1 : -1;
  if (elapsed > 18) return null;
  const course = pass * 2.4 + 0.29;
  const x = -11.5 + elapsed * 1.41 - row * 0.294;
  const z = 1.31 * Math.sin(x * 0.49 + pass) + side * row * 0.293 + 0.05 * Math.sin(t * 1.44 + index);
  const bank = 0.38 * Math.sin(x * 0.49 + pass);
  const yaw = course + Math.atan(0.64 * Math.cos(x * 0.49 + pass));
  return {
    x: x * Math.cos(course) - z * Math.sin(course),
    z: x * Math.sin(course) + z * Math.cos(course),
    y: 1.42 + 0.15 * Math.sin(t * 1.2 + index) + bank * 0.45,
    yaw: -yaw,
    bank,
    scale: 1.34 * smooth(0, 1.6, elapsed) * (1 - smooth(16, 18, elapsed)),
  };
}

function wingGeometry(gull) {
  const wing = new THREE.PlaneGeometry(1, 1, 12, 2);
  const p = wing.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5,
      v = p.getY(i);
    p.setXYZ(
      i,
      0.026 * Math.sin(u * Math.PI) - 0.037 * u + v * 0.053 * (1 - u ** 3),
      Math.sin(u * Math.PI) * 0.028 - 0.01 * v * v,
      u * 0.128,
    );
  }
  wing.computeVertexNormals();
  const g = paint(wing, gull ? '#fffcee' : '#95816b');
  for (let i = 0; i < g.attributes.position.count; i++) {
    if (g.attributes.position.getZ(i) > 0.096) g.attributes.color.setXYZ(i, 0.045, 0.052, 0.065);
  }
  return g;
}

export function birds(scene) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const flock = [];
  for (const gull of [true, false]) {
    const feathers = gull ? '#fff9e8' : '#d2c5a6';
    const head = gull ? '#fff9e8' : '#433936';
    const neck = gull ? 0.05 : 0.078;
    const body = finish([
      round(feathers, 0, 0, 0, 0.051, 0.014, 0.016),
      beam(head, [0.017, 0.004, 0], [neck, 0.014, 0], 0.011, 0.007),
      round(head, neck, 0.014, 0, 0.014, 0.013, 0.012),
      beam('#df8932', [neck + 0.008, 0.013, 0], [neck + 0.031, 0.011, 0], 0.007, 0.001),
      beam(feathers, [-0.035, 0, 0], [-0.061, 0.003, 0], 0.012, 0.016),
    ]);
    const wing = wingGeometry(gull);
    for (let i = 0; i < (gull ? 5 : 9); i++) {
      const bird = new THREE.Group();
      const wings = [model(wing, mat), model(wing, mat)];
      wings[1].scale.z = -1;
      bird.add(model(body, mat), ...wings);
      scene.add(bird);
      flock.push({ bird, wings, i, gull, kind: gull ? 'gull' : 'goose', scare: null, force: 1, side: 1, flap: 0 });
    }
  }
  let last = 0;
  function fly(t) {
    const dt = Math.min(0.1, Math.max(0, t - last));
    last = t;
    for (const b of flock) {
      const { bird, wings, i, gull } = b;
      if (gull) {
        const a = t * 0.149 + i * 0.089 + Math.floor(i / 3) * 3.51;
        const r = 4.94 + 0.45 * Math.sin(t * 0.53 + i);
        bird.position.set(r * Math.cos(a), 0.91 + 0.207 * Math.sin(t + i) + i * 0.07, r * Math.sin(a));
        bird.rotation.y = -a - Math.PI / 2 + 0.28 * Math.cos(t * 0.53 + i);
        bird.rotation.x = 0.33 * Math.cos(t + i);
      } else {
        const path = flightPath(t, i);
        bird.visible = !!path;
        if (!path) continue;
        bird.position.set(path.x, path.y, path.z);
        bird.scale.setScalar(path.scale);
        bird.rotation.y = path.yaw;
        bird.rotation.x = path.bank;
      }
      let alarm = 0;
      if (b.scare != null && (b.scare += dt) >= SCARE) b.scare = null;
      if (b.scare > 0) {
        alarm = swerve(b.scare) * b.force;
        const yaw = bird.rotation.y, out = 0.22 * alarm * b.side;
        bird.position.x += Math.sin(yaw) * out;
        bird.position.z += Math.cos(yaw) * out;
        bird.position.y += (gull ? 0.32 : 0.17) * alarm;
        bird.rotation.x += (gull ? 0.75 : 0.45) * alarm * b.side;
        b.flap += dt * 11 * alarm;
      }
      // Beat hard through a fright instead of gliding.
      const effort = Math.max(alarm, smooth(-0.57, 0.38, Math.sin(1.72 * t + i)));
      const beat = 0.11 + 0.79 * Math.sin((gull ? 12 : 8.7) * t + i * 3.98 + b.flap) * effort;
      wings[0].rotation.x = -beat;
      wings[1].rotation.x = beat;
    }
  }
  fly.flock = flock;

  // The bird closest to a ray. They are small, quick and often far away, so
  // allow a near miss that covers about the same area of the screen.
  const near = new THREE.Vector3();
  fly.pick = (ray) => {
    let hit = null, least = 1;
    for (const b of flock) {
      if (!b.bird.visible || b.bird.scale.x < 0.4) continue;
      ray.closestPointToPoint(b.bird.position, near);
      const depth = near.distanceTo(ray.origin);
      const miss = near.distanceTo(b.bird.position) / Math.max(0.14, 0.016 * depth);
      if (miss < least) { least = miss; hit = { depth, kind: b.kind, bird: b }; }
    }
    return hit;
  };

  // Returns false for a bird that is still dodging the last click.
  fly.startle = ({ bird: b }) => {
    if (b.scare > 0 && b.scare < 0.6) return false;
    Object.assign(b, { scare: 0, force: 1, side: Math.random() < 0.5 ? -1 : 1 });
    for (const other of flock) {
      if (other === b || other.kind !== b.kind || !other.bird.visible || other.scare != null) continue;
      const gap = other.bird.position.distanceTo(b.bird.position);
      // The alarm runs down the skein.
      if (gap < 0.9) Object.assign(other, { scare: -0.05 - gap * 0.3, force: 0.5 - gap * 0.35, side: b.side });
    }
    return true;
  };
  return fly;
}
