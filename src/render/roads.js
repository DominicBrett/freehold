import * as THREE from 'three';
import { GEO } from '../game/board.js';
import { TAU, box, column, paint, finish, makeRand } from './geo.js';

// A road is a straight section that stops REACH short of both corners, plus a
// junction at each corner. The junction knows every road that meets there, so
// the coloured courses sweep from one road into the next without a break.
export const REACH = 0.14;
const LANES = [[0, 0.0235], [0.025, 0.0235], [0.055, 0.033], [0.082, 0.018]];
const KERB = 0.105;
const EDGE = 0.1185;
const PITCH = (1 - 2 * REACH) / 17;
const mortar = '#544538', gravel = '#9c805c';

// Each inside corner is an arc around a point on the bisector. A 120 degree
// corner turns through 60 degrees and is tangent to both roads at REACH.
const PIVOT = 2 * REACH;
const SWEEP = Math.PI / 3;
const AXIS = PIVOT * Math.sin(Math.PI / 3);

const straight = (s, r) => [s, r];
const around = (x, z, start) => (a, r) => [x + r * Math.cos(start + a), z + r * Math.sin(start + a)];

// Curves run clockwise around their pivot, which mirrors whatever is bent along
// them. Turn those faces back over. Inside-out stones still draw, but they
// shade themselves and shed no snow, so corners look darker than the road.
function faceOut(g, map, [s0, s1], [r0, r1], flipped = false) {
  const [x, z] = map(s0, r0), [ax, az] = map(s0 + (s1 - s0) * 1e-3, r0), [bx, bz] = map(s0, r1);
  if (((ax - x) * (bz - z) < (az - z) * (bx - x)) === flipped) return g;
  const { array } = g.index;
  for (let i = 0; i < array.length; i += 3) [array[i + 1], array[i + 2]] = [array[i + 2], array[i + 1]];
  return g;
}

// Bend a box along a course. s runs along the road and r across it.
function stone(color, y, height, [s0, s1], [r0, r1], map = straight, cuts = 1) {
  const g = new THREE.BoxGeometry(1, 1, 1, cuts);
  g.deleteAttribute('normal');
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, z] = map(s0 + (p.getX(i) + 0.5) * (s1 - s0), r0 + (p.getZ(i) + 0.5) * (r1 - r0));
    p.setXYZ(i, x, y + p.getY(i) * height, z);
  }
  return paint(faceOut(g, map, [s0, s1], [r0, r1]), color);
}

function verge(rand, map, [s0, s1], r0, reach, cuts) {
  const bank = new THREE.PlaneGeometry(1, 1, cuts, 2).rotateX(-Math.PI / 2);
  const p = bank.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = 0.5 - p.getZ(i);
    const [x, z] = map(s0 + (p.getX(i) + 0.5) * (s1 - s0), r0 + u * reach * (0.65 + rand() * 0.35));
    p.setXYZ(i, x, 0.016 - 0.033 * u, z);
  }
  // The plane's own rows already run against r.
  faceOut(bank, map, [s0, s1], [r0, r0 + reach], true).computeVertexNormals();
  return paint(bank, gravel, 0.19, rand);
}

function paver(tone, team, row) {
  return new THREE.Color(row === 2 ? team : '#c4ad8c')
    .multiplyScalar(row === 2 ? 0.92 + 0.32 * tone : 0.68 + 0.57 * tone);
}

// A long road averages out by itself. A corner has only a few stones, so
// centre them, or the whole corner can come out a shade light or dark.
function tones(rand, count) {
  const raw = Array.from({ length: count }, () => rand());
  const shift = 0.5 - raw.reduce((sum, v) => sum + v, 0) / count;
  return raw.map(v => v + shift);
}

// One course of paving and, outside it, one of kerb. Two owners meet halfway.
function course(parts, rand, row, length, from, to, lateral, map) {
  const kerb = row === LANES.length;
  const [, width] = kerb ? [KERB, 0.028] : LANES[row];
  const mixed = from !== to;
  let count = Math.max(mixed ? 2 : 1, Math.round(length / PITCH));
  if (mixed && count % 2) count++;
  const shade = tones(rand, count);
  for (let i = 0; i < count; i++) {
    const team = i < count / 2 ? from : to;
    const gap = 0.0011 / length;
    const span = [(i / count + gap), ((i + 1) / count - gap)];
    const across = [lateral - width / 2, lateral + width / 2];
    if (kerb) parts.push(stone(team, 0.017, 0.026, span, across, map));
    else parts.push(stone(paver(shade[i], team, row), 0.014 - (row === 2 ? 0.002 : 0) + rand() * 0.003, 0.017, span, across, map));
  }
}

// Match the twin inset courses to the owner's kerbs. Keep the centre stones pale.
export function highway(team) {
  const rand = makeRand(146), parts = [];
  const half = 0.5 - REACH;
  // Sink the road bed through both the turf and the slightly lower sand.
  // Sloped, irregular gravel shoulders blend the kerbs into the graded verge.
  parts.push(box(mortar, 0, -0.009, 0, 2 * half, 0.042, 2 * EDGE));
  for (const side of [-1, 1]) parts.push(verge(rand, (s, r) => [s, side * r], [-half, half], 0.107, 0.092, 24));
  for (let row = 0; row < LANES.length; row++) {
    const [offset, width] = LANES[row];
    for (const side of row ? [-1, 1] : [1]) {
      const z = side * offset;
      // Alternate courses break joint. Half stones square off both ends.
      const joints = [-half];
      for (let i = row % 2 ? 0.5 : 1; i < 17; i++) joints.push(-half + i * PITCH);
      joints.push(half);
      for (let i = 1; i < joints.length; i++) {
        parts.push(stone(paver(rand(), team, row), 0.014 - (row === 2 ? 0.002 : 0) + rand() * 0.003, 0.017,
          [joints[i - 1] + 0.0011, joints[i] - 0.0011], [z - width / 2, z + width / 2]));
      }
    }
  }
  for (let i = 0; i < 17; i++)
    for (const side of [-1, 1]) parts.push(box(team, -half + (i + 0.5) * PITCH, 0.017, side * KERB, PITCH - 0.0017, 0.026, 0.028));
  // A low survey marker keeps the driver and cattle visible from either side.
  parts.push(
    column(team, -0.03, 0.038, -0.115, 0.022, 0.027, 0.077, 8),
    column('#e7c37a', -0.03, 0.079, -0.115, 0.018, 0.024, 0.016, 8),
  );
  return finish(parts);
}

function slab(outline) {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const bed = new THREE.ExtrudeGeometry(shape, { depth: 0.042, bevelEnabled: false });
  return paint(bed.rotateX(-Math.PI / 2).translate(0, -0.03, 0), mortar);
}

const sweep = (cx, cz, r, from, angle, n = 10) => Array.from({ length: n + 1 }, (_, i) => {
  const a = from + (angle * i) / n;
  return [cx + r * Math.cos(a), cz + r * Math.sin(a)];
});

// `arms` lists the roads leaving this corner as { angle, team }.
export function junction(arms) {
  const rand = makeRand(311), parts = [];
  const roads = [...arms].sort((a, b) => a.angle - b.angle);
  if (roads.length === 1) {
    // A finished end. Both kerbs and both coloured courses wrap around it.
    const [{ angle, team }] = roads;
    const c = Math.cos(angle), s = Math.sin(angle);
    const along = (u, r) => [u * REACH * c - r * s, u * REACH * s + r * c];
    const cap = around(0, 0, angle + Math.PI / 2);
    parts.push(slab([along(1, -EDGE), along(1, EDGE), ...sweep(0, 0, EDGE, angle + Math.PI / 2, Math.PI, 20)]));
    for (let row = 0; row <= LANES.length; row++) {
      const offset = row === LANES.length ? KERB : LANES[row][0];
      for (const side of row ? [-1, 1] : [1]) course(parts, rand, row, REACH, team, team, side * offset, along);
      if (row) course(parts, rand, row, Math.PI * offset, team, team, offset, (u, r) => cap(u * Math.PI, r));
    }
    for (const side of [-1, 1]) parts.push(verge(rand, (u, r) => along(u, side * r), [0, 1], 0.107, 0.092, 5));
    parts.push(verge(rand, cap, [0, Math.PI], 0.107, 0.086, 20));
    // The innermost course curls around a single keystone.
    parts.push(column('#d9c39b', 0, 0.0155, 0, 0.0128, 0.0128, 0.017, 12));
    return finish(parts);
  }

  const outline = [];
  roads.forEach((road, i) => {
    const next = roads[(i + 1) % roads.length];
    const turn = (next.angle - road.angle + TAU) % TAU;
    if (turn > Math.PI) return;
    // Everything on the inside of this pair shares one pivot.
    const bisector = road.angle + turn / 2;
    const px = PIVOT * Math.cos(bisector), pz = PIVOT * Math.sin(bisector);
    const start = road.angle - Math.PI / 2;
    const map = (u, r) => around(px, pz, start)(-u * SWEEP, AXIS - r);
    const through = roads.length === 2;
    for (let row = 0; row <= LANES.length; row++) {
      const offset = row === LANES.length ? KERB : LANES[row][0];
      for (const side of through && row ? [1, -1] : [1]) {
        if (!row && !through) continue;
        const lateral = side * offset;
        course(parts, rand, row, SWEEP * (AXIS - lateral), road.team, next.team, lateral, map);
      }
    }
    parts.push(verge(rand, map, [0, 1], 0.107, 0.092, 8));
    outline.push(...sweep(px, pz, AXIS - EDGE, start, -SWEEP));
    if (through) {
      outline.push(...sweep(px, pz, AXIS + EDGE, start - SWEEP, SWEEP));
      parts.push(verge(rand, (u, r) => map(u, -r), [0, 1], 0.107, 0.092, 12));
    }
  });
  parts.push(slab(outline));
  if (roads.length === 3) {
    // Three centre lines meet at a round keystone.
    for (const { angle } of roads) {
      const c = Math.cos(angle), s = Math.sin(angle), shade = tones(rand, 2);
      for (let k = 0; k < 2; k++) {
        const map = (u, r) => [u * c - r * s, u * s + r * c];
        const at = 0.043 + (k * (REACH - 0.043)) / 2;
        parts.push(stone(paver(shade[k], '', 0), 0.0155, 0.017, [at + 0.001, at + (REACH - 0.043) / 2 - 0.001], [-0.0117, 0.0117], map));
      }
    }
    parts.push(column('#d9c39b', 0, 0.0155, 0, 0.041, 0.041, 0.017, 18), column('#a08763', 0, 0.0172, 0, 0.024, 0.024, 0.017, 18),
      column('#e2cda5', 0, 0.0185, 0, 0.018, 0.018, 0.017, 18));
  }
  return finish(parts);
}

// Roads leaving a corner, in board space. Buildings pave their own corner.
export function armsAt(vertex, roads, teamOf) {
  const v = GEO.vertices[vertex];
  return v.edges.filter(id => roads[id] != null).map(id => {
    const e = GEO.edges[id], w = GEO.vertices[e.a === vertex ? e.b : e.a];
    return { angle: Math.atan2(w.y - v.y, w.x - v.x), team: teamOf(roads[id]) };
  });
}

// The hover preview has no neighbours yet, so it is finished at both ends.
export function roadPreview(team) {
  const ends = [-1, 1].map(side => junction([{ angle: side > 0 ? Math.PI : 0, team }]).translate(side * 0.5, 0, 0));
  return finish([highway(team), ...ends]);
}
