import { Vector3 } from 'three';
import { smooth } from './geo.js';

// A friendly wave from one of the islanders: turn, raise a hand, carry on.
export const GREETING = 1.9;

// The pose `u` seconds after being called. `yaw` is the way they are facing
// and `toward` is the bearing of the viewer. Null when there is no wave.
export function greeting(u, yaw, toward) {
  if (u == null || u >= GREETING) return null;
  const turn = Math.atan2(Math.sin(toward - yaw), Math.cos(toward - yaw));
  return {
    lift: smooth(0, 0.26, u) * (1 - smooth(1.3, GREETING, u)),
    swing: Math.sin(u * 13),
    turn: Math.max(-1.15, Math.min(1.15, turn)),
  };
}

// Calling again keeps the hand up. Join the wave where it is at the same height.
export const again = (u) => (u == null ? 0 : u < 1.3 ? Math.min(u, 0.3) : (0.26 * (GREETING - u)) / (GREETING - 1.3));

export const bearing = (from, to) => -Math.atan2(to.z - from.z, to.x - from.x);

// Distance along a ray to someone standing or sitting, or Infinity. They are
// only a few pixels tall from above the island, so allow more room out there.
const feet = new Vector3(), crown = new Vector3(), on = new Vector3();
export function personHit(ray, { x, y, z }, height, radius = 0.05) {
  feet.set(x, y, z);
  crown.set(x, y + height, z);
  const miss = ray.distanceSqToSegment(feet, crown, on), depth = on.distanceTo(ray.origin);
  return miss < Math.max(radius, 0.0068 * depth) ** 2 ? depth : Infinity;
}
