import * as THREE from 'three';
import { GEO } from '../game/board.js';
import { TAU, finish, makeRand, model, paint, smooth } from './geo.js';

const RADIUS = 0.058;

// A tangle of dry stems wound over a sphere, denser towards the middle.
function thicket() {
  const rand = makeRand(90210), parts = [];
  for (let i = 0; i < 74; i++) {
    const axis = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    const start = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(axis).normalize();
    const reach = RADIUS * (i < 14 ? 0.55 : 0.86 + 0.19 * rand()), arc = 1.1 + rand() * 2.4;
    const points = [];
    for (let j = 0; j <= 7; j++) {
      const f = j / 7, k = reach * (0.52 + 0.48 * Math.sin(Math.PI * (0.16 + 0.84 * f))) * (1 + 0.09 * Math.sin(f * 11 + i));
      points.push(start.clone().applyAxisAngle(axis, arc * f).multiplyScalar(k));
    }
    const thick = 0.0008 + 0.0008 * rand();
    const tone = new THREE.Color('#8a6234').lerp(new THREE.Color('#d8b271'), rand()).multiplyScalar(0.62 + 0.5 * (reach / RADIUS) * rand());
    parts.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 9, thick, 4), tone));
    // Short twigs stick out and break up the outline.
    for (let k = 0; k < 2; k++) {
      const root = points[2 + Math.floor(rand() * 5)];
      const twig = root.clone().multiplyScalar(1.13 + 0.17 * rand()).add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.018));
      parts.push(paint(new THREE.TubeGeometry(new THREE.LineCurve3(root, twig), 1, thick * 0.7, 3), tone.clone().multiplyScalar(1.2)));
    }
  }
  return finish(parts);
}

// Things the weed has to roll around: the colonnade, and the Robber when he
// is standing on this tile. Positions are local to the tile.
const columns = [[-0.46, -0.24], [-0.18, -0.24], [-0.32, -0.24], [-0.46, 0.037], [-0.46, 0.301]];

export function desertPath(rand, robber) {
  const posts = robber ? [...columns, [0.315, 0.105]] : columns;
  let best, clearance = -1;
  for (let i = 0; i < 40; i++) {
    const a = rand() * TAU, b = a + Math.PI + (rand() - 0.5) * 1.5, bow = (rand() - 0.5) * 0.7;
    const at = (f) => {
      const w = 1 - f, r = 0.9;
      const mx = -Math.sin((a + b) / 2) * bow, mz = Math.cos((a + b) / 2) * bow;
      return { x: w * w * Math.cos(a) * r + 2 * w * f * mx + f * f * Math.cos(b) * r, z: w * w * Math.sin(a) * r + 2 * w * f * mz + f * f * Math.sin(b) * r };
    };
    let gap = Infinity;
    for (let j = 0; j <= 40; j++) {
      const p = at(j / 40);
      for (const [x, z] of posts) gap = Math.min(gap, Math.hypot(p.x - x, p.z - z));
    }
    if (gap > clearance) { clearance = gap; best = at; }
    if (gap > 0.2) break;
  }
  return best;
}

export function tumbleweed(group, board, surfaces, mat, puff) {
  const tile = board.hexes.findIndex(h => h.terrain === 'desert');
  const rand = makeRand(board.seed ^ 0x7eed);
  const ball = model(thicket(), mat);
  ball.visible = false;
  group.add(ball);
  const h = GEO.hexes[tile], height = surfaces[tile].height;
  let wait = 7 + rand() * 9, run = null;
  const axis = new THREE.Vector3(), spin = new THREE.Quaternion();
  const state = { ball, tile, start(robber) { run = { at: desertPath(rand, robber), f: 0, hop: 0, vy: 0, size: 0.82 + rand() * 0.4, pace: 0.27 + rand() * 0.12 }; } };
  state.update = (t, dt, robberHex) => {
    if (!run) {
      if ((wait -= dt) <= 0) state.start(robberHex === tile);
      return;
    }
    const before = run.at(run.f);
    // Gusts push it along in fits and starts.
    const pace = run.pace * (0.72 + 0.42 * Math.sin(t * 1.9) + 0.2 * Math.sin(t * 4.3));
    run.f += (dt * Math.max(0.08, pace)) / 1.8;
    if (run.f >= 1) {
      run = null;
      ball.visible = false;
      wait = 24 + rand() * 34;
      return;
    }
    const p = run.at(run.f), dx = p.x - before.x, dz = p.z - before.z, travel = Math.hypot(dx, dz);
    const grow = smooth(0, 0.07, run.f) * (1 - smooth(0.93, 1, run.f)), size = run.size * grow;
    run.vy -= 1.5 * dt;
    run.hop += run.vy * dt;
    if (run.hop <= 0) {
      if (run.vy < -0.16) puff?.(h.x + p.x, height(p.x, p.z), h.y + p.z);
      run.hop = 0;
      // Now and then it catches a ripple in the sand and bounces.
      run.vy = rand() < dt * 2.6 ? 0.2 + rand() * 0.26 : Math.max(0, -run.vy * 0.34);
    }
    axis.set(dz, 0, -dx).normalize();
    ball.quaternion.premultiply(spin.setFromAxisAngle(axis, travel / (RADIUS * Math.max(0.2, size))));
    ball.position.set(h.x + p.x, height(p.x, p.z) + RADIUS * size * 0.94 + run.hop, h.y + p.z);
    ball.scale.setScalar(Math.max(0.001, size));
    ball.visible = true;
  };
  return state;
}
