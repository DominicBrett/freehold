import { GEO } from '../game/board.js';
import { TOP, smooth } from './geo.js';

// Reserve a level shelf for foundations, plus space for the bank to slope
// into the sea. The same outline drives beach geometry and breaking waves.
const sites = GEO.vertices.filter(v => v.hexes.length < 3).map(v => ({ x: v.x, z: v.y, r: 0.35 }));
for (const e of GEO.coastal) {
  const a = GEO.vertices[e.a], b = GEO.vertices[e.b];
  for (let i = 1; i < 5; i++) {
    sites.push({ x: a.x + (b.x - a.x) * i / 5, z: a.y + (b.y - a.y) * i / 5, r: 0.21 });
  }
}

function shelfRadius(angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  let outer = 0;
  for (const { x, z, r } of sites) {
    const across = x * s - z * c;
    const d = (r + 0.21) ** 2 - across ** 2;
    if (d > 0) outer = Math.max(outer, x * c + z * s + Math.sqrt(d));
  }
  return outer;
}

// Island outline: distance from the centre to the coast for a given angle.
const COAST_N = 256;
const COAST_MARGIN = 0.43;
function inHex(px, py, h) {
  const dx = Math.abs(px - h.x),
    dy = Math.abs(py - h.y);
  const k = Math.sqrt(3) / 2;
  return dx <= k && dx * 0.5 + dy * k <= k;
}
export const COAST = (() => {
  const raw = [];
  for (let i = 0; i < COAST_N; i++) {
    const th = (i / COAST_N) * Math.PI * 2 - Math.PI;
    const c = Math.cos(th),
      sn = Math.sin(th);
    let last = 0;
    for (let t = 0; t < 7; t += 0.01) if (GEO.hexes.some((h) => inHex(c * t, sn * t, h))) last = t;
    raw.push(last);
  }
  // smooth so the beach is rounded rather than jagged
  const out = [];
  for (let i = 0; i < COAST_N; i++) {
    let sum = 0,
      w = 0;
    for (let k = -10; k <= 10; k++) {
      const wt = 1 - Math.abs(k) / 11;
      sum += raw[(i + k + COAST_N) % COAST_N] * wt;
      w += wt;
    }
    const natural = Math.max(raw[i], sum / w) + COAST_MARGIN + 0.056 * Math.cos(i * 0.44) + 0.038 * Math.sin(i * 0.85);
    out.push(Math.max(natural, shelfRadius((i / COAST_N) * Math.PI * 2 - Math.PI)));
  }
  return out;
})();
export function coastRadius(theta) {
  const f = ((theta + Math.PI) / (Math.PI * 2)) * COAST_N;
  const i = Math.floor(f);
  const a = COAST[((i % COAST_N) + COAST_N) % COAST_N],
    b = COAST[(((i + 1) % COAST_N) + COAST_N) % COAST_N];
  return a + (b - a) * (f - i);
}

// Where a ray meets open water, or null if it comes down on the island or
// never comes down at all. The beach goes under a little inside its outline.
export function seaPoint({ origin, direction }) {
  if (direction.y > -0.02) return null;
  const depth = -origin.y / direction.y;
  const x = origin.x + direction.x * depth, z = origin.z + direction.z * depth;
  return Math.hypot(x, z) > coastRadius(Math.atan2(z, x)) - 0.11 ? { x, z, depth } : null;
}

export function beachHeight(x, z, rim, rough) {
  let clearance = 0.2;
  for (const site of sites) {
    const d2 = (x - site.x) ** 2 + (z - site.z) ** 2;
    if (d2 < (site.r + clearance) ** 2) clearance = Math.sqrt(d2) - site.r;
  }
  const shore = smooth(0.028, 0.432 + rough * 0.115, rim);
  const drop = 0.009 + (0.296 + 0.04 * rough) * (1 - shore);
  return TOP - 0.003 - drop * smooth(0, 0.2, clearance);
}
