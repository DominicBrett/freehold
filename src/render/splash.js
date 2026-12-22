import { Vector4 } from 'three';
import { TAU } from './geo.js';

// Rings spreading over the sea. The ocean shader bends its own waves with
// them, so each ring catches the sun and the sky like the water around it.
//   x, z, age, size (0 when unused)
export const RIPPLES = 6;
const LIFE = 3;

export class Ripples {
  constructor() {
    this.uniform = { value: Array.from({ length: RIPPLES }, () => new Vector4(0, 0, 0, 0)) };
  }

  add(x, z, size) {
    const free = this.uniform.value.reduce((a, b) => (a.w && (!b.w || b.z > a.z) ? b : a));
    free.set(x, z, 0, size);
  }

  update(dt) {
    for (const ring of this.uniform.value) if (ring.w && (ring.z += dt) >= LIFE) ring.w = 0;
  }
}

// A little crown of drops thrown up around the point of entry, with a few that
// leap higher from the middle and a breath of spray.
export function splash(flurry, x, z, size) {
  const drop = (a, out, up, radius) => {
    const c = Math.cos(a), s = Math.sin(a);
    flurry.add({
      x: x + c * 0.02 * size, y: 0.02, z: z + s * 0.02 * size,
      vx: c * out * size, vy: up * size, vz: s * out * size, gravity: 3.6 * size, drag: 0.35,
      floor: 0.014, rest: 0.04, life: 1.1, shape: 3, spin: 0, turn: 0, size: radius * size, alpha: 0.82, r: 0.78, g: 0.96, b: 1,
    });
  };
  for (let i = 0; i < 34; i++)
    drop((i / 34) * TAU + Math.random() * 0.4, 0.16 + 0.24 * Math.random(), 0.5 + 0.5 * Math.random(), 0.004 + 0.008 * Math.random() ** 2);
  for (let i = 0; i < 10; i++)
    drop(Math.random() * TAU, 0.08 * Math.random(), 0.85 + 0.45 * Math.random(), 0.005 + 0.008 * Math.random() ** 2);
  for (let i = 0; i < 6; i++) {
    const a = Math.random() * TAU;
    flurry.add({
      x, y: 0.03, z, vx: Math.cos(a) * 0.12 * size, vy: 0.2 * size, vz: Math.sin(a) * 0.12 * size, drag: 2.6, gravity: 0.3 * size,
      floor: 0.01, size: 0.05 * size, grow: 0.16 * size, life: 0.5, shape: 0, alpha: 0.26, r: 0.86, g: 0.97, b: 1,
    });
  }
}
