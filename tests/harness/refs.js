// Board references and queries for the test harness.
//
// The engine identifies pieces by numeric ids (hex 0-18, vertex 0-53, edge 0-71).
// These helpers let tests and scenario files name them in friendlier ways:
//   vertex: 12 | "4:N" | { hex: 4, corner: "N" } | { hex: 4, corner: 5 }
//   edge:   30 | [12, 13] (two adjacent vertex refs) | { hex: 4, side: 0 }
//   hex:    7
// Corners run clockwise from the upper right: NE, SE, S, SW, NW, N
// (index 0-5, matching GEO.hexes[h].vertices). Side i joins corner i and corner i+1.
import { GEO, edgeBetween, vertexHarbors } from '../../src/game/board.js';
import { TERRAIN } from '../../src/game/constants.js';
import { vertexFree, canPlaceSettlement } from '../../src/game/rules.js';

export class HarnessError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'HarnessError';
  }
}

export const CORNERS = ['NE', 'SE', 'S', 'SW', 'NW', 'N'];

const bad = (kind, ref) => new HarnessError(`Bad ${kind} reference ${JSON.stringify(ref)}`);

export function hexId(ref) {
  if (Number.isInteger(ref) && ref >= 0 && ref < GEO.hexes.length) return ref;
  if (typeof ref === 'string' && /^\d+$/.test(ref)) return hexId(Number(ref));
  throw bad('hex', ref);
}

function cornerIndex(corner) {
  if (Number.isInteger(corner) && corner >= 0 && corner < 6) return corner;
  const i = typeof corner === 'string' ? CORNERS.indexOf(corner.toUpperCase()) : -1;
  if (i < 0) throw bad('corner', corner);
  return i;
}

export function vertexId(ref) {
  if (Number.isInteger(ref)) {
    if (ref >= 0 && ref < GEO.vertices.length) return ref;
    throw bad('vertex', ref);
  }
  if (typeof ref === 'string') {
    if (/^\d+$/.test(ref)) return vertexId(Number(ref));
    const m = /^(\d+):(\w+)$/.exec(ref);
    if (!m) throw bad('vertex', ref);
    const c = /^\d$/.test(m[2]) ? Number(m[2]) : m[2];
    return GEO.hexes[hexId(Number(m[1]))].vertices[cornerIndex(c)];
  }
  if (ref && typeof ref === 'object' && 'hex' in ref) return GEO.hexes[hexId(ref.hex)].vertices[cornerIndex(ref.corner)];
  throw bad('vertex', ref);
}

export function edgeId(ref) {
  if (Number.isInteger(ref)) {
    if (ref >= 0 && ref < GEO.edges.length) return ref;
    throw bad('edge', ref);
  }
  if (typeof ref === 'string' && /^\d+$/.test(ref)) return edgeId(Number(ref));
  if (Array.isArray(ref) && ref.length === 2) {
    const a = vertexId(ref[0]);
    const b = vertexId(ref[1]);
    const e = edgeBetween(a, b);
    if (e < 0) throw new HarnessError(`Vertices ${a} and ${b} are not adjacent, so no edge joins them`);
    return e;
  }
  if (ref && typeof ref === 'object' && 'hex' in ref) {
    const side = ref.side;
    if (!Number.isInteger(side) || side < 0 || side > 5) throw bad('edge side', ref);
    return GEO.hexes[hexId(ref.hex)].edges[side];
  }
  throw bad('edge', ref);
}

/** Resolve friendly references in an action (vertex/edge/hex fields); string = { type }. */
export function normalizeAction(action) {
  if (typeof action === 'string') return { type: action };
  if (!action || typeof action !== 'object') throw new HarnessError(`Bad action ${JSON.stringify(action)}`);
  const a = { ...action };
  if ('vertex' in a) a.vertex = vertexId(a.vertex);
  if ('edge' in a) a.edge = edgeId(a.edge);
  if ('hex' in a) a.hex = hexId(a.hex);
  return a;
}

export const pips = (n) => (n == null ? 0 : 6 - Math.abs(7 - n));

export function resourceOf(state, hex) {
  return TERRAIN[state.board.hexes[hex].terrain].resource;
}

function tileMatches(state, id, f) {
  const t = state.board.hexes[id];
  if (f.terrain != null && t.terrain !== f.terrain) return false;
  if (f.resource !== undefined && TERRAIN[t.terrain].resource !== f.resource) return false;
  if (f.number != null && (Array.isArray(f.number) ? !f.number.includes(t.number) : t.number !== f.number)) return false;
  if (f.notRaider && id === state.raider) return false;
  if (f.coastal != null && (GEO.hexes[id].neighbors.length < 6) !== f.coastal) return false;
  return true;
}

/** Hex ids matching { terrain, resource, number (or list), notRaider, coastal }. */
export function findHexes(state, filter = {}) {
  return GEO.hexes.map((h) => h.id).filter((id) => tileMatches(state, id, filter));
}

export function findHex(state, filter = {}) {
  const [h] = findHexes(state, filter);
  if (h == null) throw new HarnessError(`No hex matches ${JSON.stringify(filter)}`);
  return h;
}

/**
 * Vertex ids matching a filter:
 *   touches: [hex...]       vertex borders every listed hex
 *   resource / number       vertex borders at least one hex with that resource / number
 *   hexCount                number of land hexes it borders (1 = coast tip, 3 = inland)
 *   harbor: true | type     vertex has a harbor (of that type, 'any' = 3:1)
 *   free: true              empty and no neighbouring building (distance rule)
 *   settleableBy: p         p could legally build a settlement there now (needs a road)
 *   empty: true             no building on the vertex itself
 */
export function findVertices(state, filter = {}) {
  const vh = vertexHarbors(state.board);
  return GEO.vertices
    .filter((v) => {
      if (filter.touches && !filter.touches.every((h) => v.hexes.includes(hexId(h)))) return false;
      if (filter.resource !== undefined && !v.hexes.some((h) => resourceOf(state, h) === filter.resource)) return false;
      if (filter.number != null && !v.hexes.some((h) => state.board.hexes[h].number === filter.number)) return false;
      if (filter.hexCount != null && v.hexes.length !== filter.hexCount) return false;
      if (filter.harbor === true && !vh[v.id]) return false;
      if (typeof filter.harbor === 'string' && vh[v.id] !== filter.harbor) return false;
      if (filter.harbor === false && vh[v.id]) return false;
      if (filter.free && !vertexFree(state, v.id)) return false;
      if (filter.empty && state.buildings[v.id]) return false;
      if (filter.settleableBy != null && !canPlaceSettlement(state, filter.settleableBy, v.id)) return false;
      return true;
    })
    .map((v) => v.id);
}

export function findVertex(state, filter = {}) {
  const [v] = findVertices(state, filter);
  if (v == null) throw new HarnessError(`No vertex matches ${JSON.stringify(filter)}`);
  return v;
}

/** Edge ids touching a vertex. */
export function edgesAt(v) {
  return GEO.vertices[vertexId(v)].edges.slice();
}

/** The vertex at the other end of an edge. */
export function otherEnd(edge, v) {
  const e = GEO.edges[edgeId(edge)];
  const id = vertexId(v);
  if (e.a !== id && e.b !== id) throw new HarnessError(`Edge ${e.id} does not touch vertex ${id}`);
  return e.a === id ? e.b : e.a;
}

/**
 * A simple path of `length` edges starting at vertex `start` (deterministic DFS:
 * lowest edge id first). Options: avoid (vertex ids not to pass through),
 * avoidEdges (edge ids not to use).
 * Returns { vertices: [start, ...], edges: [...] }.
 */
export function pathFrom(start, length, { avoid = [], avoidEdges = [] } = {}) {
  const s = vertexId(start);
  const avoidSet = new Set(avoid.map(vertexId));
  const avoidE = new Set(avoidEdges.map(edgeId));
  const verts = [s];
  const edges = [];
  const seen = new Set([s]);
  function dfs(v) {
    if (edges.length === length) return true;
    for (const eid of [...GEO.vertices[v].edges].sort((a, b) => a - b)) {
      if (avoidE.has(eid)) continue;
      const n = otherEnd(eid, v);
      if (seen.has(n) || avoidSet.has(n)) continue;
      seen.add(n);
      verts.push(n);
      edges.push(eid);
      if (dfs(n)) return true;
      seen.delete(n);
      verts.pop();
      edges.pop();
    }
    return false;
  }
  if (!dfs(s)) throw new HarnessError(`No simple path of ${length} edges from vertex ${s}`);
  return { vertices: verts, edges };
}
