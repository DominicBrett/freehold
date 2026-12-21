import * as THREE from 'three';
import { TAU, makeRand, smooth } from './geo.js';
import { LEG_SECONDS, nextCall, portRoute } from './harbor.js';
import { patrolPose } from './patrol.js';

// Use exactly the same routes for prediction and rendering. Only the live
// renderer commits a call or moves cargo. Forecasts carry their own berth lock.
export function shipPose(i, time, seed, ports, previous) {
  if (i < 5 && ports.length) {
    const phase = time / LEG_SECONDS + ((i + 0.29) * ports.length) / 5;
    const call = nextCall(ports, phase, previous);
    return { ...portRoute(ports, phase, call), call };
  }
  if (i === 5 || i === 6) return patrolPose(time, i === 6, seed);
  const a = (i * TAU) / 3 - time * 0.047;
  return { x: 8.97 * Math.cos(a), z: 8.97 * Math.sin(a), yaw: -a + Math.PI / 2, speed: 0.91 };
}

const duration = { dolphins: 8, whale: 9, fish: 14 };
const clearance = { dolphins: 1.53, whale: 1.47, fish: 1.08 };

export function swimPose(visit, age) {
  const { angle, radius, speed, length } = visit;
  const a = angle + (age - length / 2) * speed / radius;
  return { x: radius * Math.cos(a), z: radius * Math.sin(a), yaw: -a - Math.sign(speed) * Math.PI / 2 };
}

// The patrol arcs seaward to give the shoal room. Face along the actual
// tangent of the diversion, rejoining the original course with zero drift.
export function divert(pose, visit, age) {
  const phase = Math.PI * age / visit.length;
  const shift = 1.26 * Math.sin(phase) ** 2;
  const radial = 1.26 * Math.PI / visit.length * Math.sin(2 * phase);
  const r = Math.hypot(pose.x, pose.z);
  const scale = 1 + shift / r;
  const speed = (r + shift) * Math.abs(pose.angularSpeed);
  return { ...pose, x: pose.x * scale, z: pose.z * scale,
    yaw: pose.yaw + Math.sign(pose.angularSpeed) * Math.atan2(radial, speed) };
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function planVisit(kind, start, seed, ports, boats, camera) {
  const length = duration[kind];
  const rand = makeRand(seed ^ Math.round(start * 1000));
  const calls = boats.map(b => b.call);
  const forecast = [];
  for (let age = 0; age <= length; age += 0.25) {
    const fleet = calls.map((call, i) => shipPose(i, start + age, seed, ports, call));
    fleet.forEach((p, i) => { calls[i] = p.call; });
    forecast.push({ age, fleet });
  }

  let best, bestScore = -Infinity;
  const phase = rand() * TAU;
  const candidates = kind === 'fish' ? 2 : 32;
  for (let j = 0; j < candidates; j++) {
    const visit = { start, length, kind, angle: phase + j * TAU / candidates,
      radius: 6.65 + rand() * 0.74, speed: (rand() < 0.5 ? -1 : 1) * (kind === 'whale' ? 0.38 : 0.92) };
    if (kind === 'fish') {
      // Meet an oncoming hull midway through the swim. Passes with cannon
      // fire or another vessel on the outside are skipped entirely.
      visit.ship = 5 + j;
      const mid = forecast[2 * length].fleet[visit.ship];
      visit.angle = Math.atan2(mid.z, mid.x);
      visit.radius = Math.hypot(mid.x, mid.z);
      visit.speed = j ? 0.37 : -0.37;
    }
    let score = 0;
    const clear = forecast.every(({ age, fleet }) => {
      const center = swimPose(visit, age);
      if (visit.ship != null) {
        const base = fleet[visit.ship];
        if (base.furled || base.shotAge >= 0) return false;
        const alternative = divert(base, visit, age);
        if (distance(center, alternative) < clearance.fish ||
            fleet.some((p, i) => i !== visit.ship && distance(p, alternative) < 0.99)) return false;
      }
      if (fleet.some((p, i) => i !== visit.ship && distance(p, center) < clearance[kind])) return false;
      if (camera) {
        const point = new THREE.Vector3(center.x, 0, center.z).project(camera);
        if (Math.abs(point.x) < 0.91 && Math.abs(point.y) < 0.87 && point.z < 1)
          score += Math.abs(point.x) < 0.67 && Math.abs(point.y) < 0.76 ? 3 : 1;
      }
      return true;
    });
    if (clear && score > bestScore) {
      best = visit;
      bestScore = score;
    }
  }
  return best;
}

// One encounter at a time. Shuffle the remaining visits after the first
// pod so a long game always includes all three species.
export class Encounters {
  reset() {
    this.visit = null;
    this.next = 7;
    this.queue = [];
  }

  constructor() { this.reset(); }

  update(time, seed, ports, boats, camera) {
    if (this.visit && time >= this.visit.start + this.visit.length) this.visit = null;
    if (time < this.next) return this.visit;
    const rand = makeRand(seed ^ Math.round(time * 1000));
    if (!this.queue.length) {
      this.queue = ['fish', 'whale', 'dolphins', 'fish', 'dolphins', 'dolphins'];
      for (let i = this.queue.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
      }
      this.queue.push('dolphins');
    }
    this.visit = planVisit(this.queue.at(-1), time, seed, ports, boats, camera);
    if (this.visit) {
      this.queue.pop();
      this.next = time + this.visit.length + 11 + 9 * rand();
    } else this.next = time + 3;
    return this.visit;
  }
}
