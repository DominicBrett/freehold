// Board geometry (fixed radius-2 hex island) and random map generation.
import { TERRAIN_POOL, NUMBER_POOL, HARBOR_POOL } from './constants.js';

const SQRT3 = Math.sqrt(3);

// Axial coords of the 19 land hexes, ordered in rings from the center.
function buildHexCoords() {
  const coords = [];
  for (let q = -2; q <= 2; q++) {
    for (let r = -2; r <= 2; r++) {
      const s = -q - r;
      if (Math.abs(s) <= 2) coords.push({ q, r });
    }
  }
  // stable ordering: by row then column
  coords.sort((a, b) => a.r - b.r || a.q - b.q);
  return coords;
}

export function hexCenter(q, r) {
  return { x: SQRT3 * (q + r / 2), y: 1.5 * r };
}

function key(x, y) {
  return `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
}

// Build the static topology: hexes, vertices, edges and their adjacency.
function buildGeometry() {
  const hexes = buildHexCoords().map((c, i) => ({ id: i, ...c, ...hexCenter(c.q, c.r) }));
  const vertexMap = new Map();
  const vertices = [];
  const edgeMap = new Map();
  const edges = [];

  for (const h of hexes) {
    h.vertices = [];
    for (let i = 0; i < 6; i++) {
      const a = ((60 * i - 30) * Math.PI) / 180;
      const x = h.x + Math.cos(a);
      const y = h.y + Math.sin(a);
      const k = key(x, y);
      let v = vertexMap.get(k);
      if (!v) {
        v = { id: vertices.length, x, y, hexes: [], neighbors: [], edges: [] };
        vertexMap.set(k, v);
        vertices.push(v);
      }
      v.hexes.push(h.id);
      h.vertices.push(v.id);
    }
    h.edges = [];
    for (let i = 0; i < 6; i++) {
      const a = h.vertices[i];
      const b = h.vertices[(i + 1) % 6];
      const k = a < b ? `${a}-${b}` : `${b}-${a}`;
      let e = edgeMap.get(k);
      if (!e) {
        e = { id: edges.length, a: Math.min(a, b), b: Math.max(a, b), hexes: [] };
        edgeMap.set(k, e);
        edges.push(e);
        vertices[a].neighbors.push(b);
        vertices[b].neighbors.push(a);
        vertices[a].edges.push(e.id);
        vertices[b].edges.push(e.id);
      }
      e.hexes.push(h.id);
      h.edges.push(e.id);
    }
  }
  for (const e of edges) {
    e.x = (vertices[e.a].x + vertices[e.b].x) / 2;
    e.y = (vertices[e.a].y + vertices[e.b].y) / 2;
  }
  // hex adjacency
  for (const h of hexes) {
    h.neighbors = [];
    for (const o of hexes) {
      if (o === h) continue;
      const dq = o.q - h.q;
      const dr = o.r - h.r;
      const ds = -dq - dr;
      if (Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds)) === 1) h.neighbors.push(o.id);
    }
  }
  // coastal edges sorted clockwise by angle around center
  const coastal = edges
    .filter((e) => e.hexes.length === 1)
    .sort((e1, e2) => Math.atan2(e1.y, e1.x) - Math.atan2(e2.y, e2.x));

  return { hexes, vertices, edges, coastal };
}

export const GEO = buildGeometry();

// Harbor slots: 9 coastal edges spread evenly around the 30-edge shoreline.
const HARBOR_SLOTS = [0, 3, 7, 10, 13, 17, 20, 23, 27];

export function edgeBetween(a, b) {
  const v = GEO.vertices[a];
  for (const eid of v.edges) {
    const e = GEO.edges[eid];
    if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return eid;
  }
  return -1;
}

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Seeded PRNG (mulberry32) so maps can be reproduced from a seed.
export function makeRng(seed) {
  let t = seed >>> 0;
  return function () {
    t += 0x6d2b79f5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function hotNumbersAdjacent(numbers) {
  for (const h of GEO.hexes) {
    const n = numbers[h.id];
    if (n !== 6 && n !== 8) continue;
    for (const nb of h.neighbors) {
      const m = numbers[nb];
      if (m === 6 || m === 8) return true;
    }
  }
  return false;
}

function sameNumberAdjacent(numbers) {
  for (const h of GEO.hexes) {
    const n = numbers[h.id];
    if (n == null) continue;
    for (const nb of h.neighbors) if (numbers[nb] === n) return true;
  }
  return false;
}

/**
 * Generate a random map using the standard tile set.
 * Guarantees: 6s and 8s are never adjacent, and identical numbers are never adjacent.
 */
export function generateMap(seed = (Math.random() * 2 ** 32) >>> 0) {
  const rng = makeRng(seed);
  for (let attempt = 0; attempt < 5000; attempt++) {
    const terrains = shuffle(TERRAIN_POOL, rng);
    const nums = shuffle(NUMBER_POOL, rng);
    const numbers = [];
    let k = 0;
    for (let i = 0; i < terrains.length; i++) {
      numbers.push(terrains[i] === 'desert' ? null : nums[k++]);
    }
    if (hotNumbersAdjacent(numbers) || sameNumberAdjacent(numbers)) continue;
    const harborTypes = shuffle(HARBOR_POOL, rng);
    const harbors = HARBOR_SLOTS.map((slot, i) => ({ edge: GEO.coastal[slot].id, type: harborTypes[i] }));
    const hexes = GEO.hexes.map((h, i) => ({ terrain: terrains[i], number: numbers[i] }));
    return { seed, hexes, harbors };
  }
  throw new Error('Could not generate map');
}

// Map vertex id -> harbor type for a board.
export function vertexHarbors(board) {
  const out = {};
  for (const h of board.harbors) {
    const e = GEO.edges[h.edge];
    out[e.a] = h.type;
    out[e.b] = h.type;
  }
  return out;
}
