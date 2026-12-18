// Low-poly geometry helpers: vertex-coloured, flat-shaded pieces merged into big meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function makeRand(seed) {
  let t = seed >>> 0 || 1;
  return () => {
    t += 0x6d2b79f5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth-ish value noise built from sines (cheap, deterministic)
export function noise2(x, y) {
  return (
    Math.sin(x * 1.7 + y * 2.3) * 0.5 +
    Math.sin(x * 3.1 - y * 1.3 + 1.7) * 0.3 +
    Math.sin(x * 5.3 + y * 4.7 + 0.3) * 0.2
  );
}

const tmpColor = new THREE.Color();

/**
 * Convert to non-indexed, strip uvs, add per-face jittered vertex colours.
 * `color` may be a function (x,y,z)=>THREE.Color for gradients.
 */
export function paint(geo, color, jitter = 0.06, rand = Math.random) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  if (g.attributes.uv1) g.deleteAttribute('uv1');
  g.deleteAttribute('normal');
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const base = typeof color === 'function' ? null : new THREE.Color(color);
  for (let i = 0; i < pos.count; i += 3) {
    let c;
    if (base) c = tmpColor.copy(base);
    else {
      const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
      const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      c = tmpColor.copy(color(cx, cy, cz));
    }
    const j = 1 + (rand() * 2 - 1) * jitter;
    for (let k = 0; k < 3; k++) {
      colors[(i + k) * 3] = Math.min(1, c.r * j);
      colors[(i + k) * 3 + 1] = Math.min(1, c.g * j);
      colors[(i + k) * 3 + 2] = Math.min(1, c.b * j);
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export function finish(geos) {
  const merged = mergeGeometries(geos.filter(Boolean), false);
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

export function at(geo, x, y, z, ry = 0, s = 1, sy = s) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
    new THREE.Vector3(s, sy, s),
  );
  geo.applyMatrix4(m);
  return geo;
}

// Displace vertices randomly (gives organic rocks/mounds). Operates on indexed geos before paint.
export function jitterVerts(geo, amount, rand) {
  const pos = geo.attributes.position;
  const map = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
    let d = map.get(k);
    if (!d) {
      d = [(rand() - 0.5) * amount, (rand() - 0.5) * amount, (rand() - 0.5) * amount];
      map.set(k, d);
    }
    pos.setXYZ(i, pos.getX(i) + d[0], pos.getY(i) + d[1], pos.getZ(i) + d[2]);
  }
  return geo;
}

// --------------------------- decorations ---------------------------------

export function conifer(rand, x, y, z, s = 1) {
  const out = [];
  const g1 = new THREE.Color().setHSL(0.31 + rand() * 0.05, 0.45 + rand() * 0.15, 0.2 + rand() * 0.08);
  out.push(at(paint(new THREE.CylinderGeometry(0.018, 0.024, 0.08, 5), '#5a3b22'), x, y + 0.04 * s, z, 0, s));
  const tiers = 3;
  for (let t = 0; t < tiers; t++) {
    const r = (0.1 - t * 0.024) * s;
    const h = (0.13 - t * 0.015) * s;
    const c = g1.clone().offsetHSL(0, 0, t * 0.035);
    const cone = new THREE.ConeGeometry(r, h, 7);
    out.push(at(paint(cone, c, 0.08, rand), x, y + (0.1 + t * 0.075) * s, z, rand() * 6));
  }
  return out;
}

export function roundTree(rand, x, y, z, s = 1) {
  const leaf = new THREE.Color().setHSL(0.24 + rand() * 0.07, 0.5, 0.33 + rand() * 0.08);
  const crown = jitterVerts(new THREE.IcosahedronGeometry(0.085, 0), 0.03, rand);
  return [
    at(paint(new THREE.CylinderGeometry(0.016, 0.022, 0.11, 5), '#6b4527'), x, y + 0.055 * s, z, 0, s),
    at(paint(crown, leaf, 0.1, rand), x, y + 0.15 * s, z, rand() * 6, s),
  ];
}

export function bush(rand, x, y, z, s = 1, hue = 0.28) {
  const c = new THREE.Color().setHSL(hue + rand() * 0.04, 0.5, 0.32 + rand() * 0.1);
  return [at(paint(jitterVerts(new THREE.IcosahedronGeometry(0.045, 0), 0.02, rand), c, 0.1, rand), x, y + 0.03 * s, z, 0, s, s * 0.8)];
}

export function flower(rand, x, y, z) {
  const cols = ['#f2f2f2', '#f6d24b', '#e86a9a', '#b38df0', '#ff8f4a'];
  const c = cols[Math.floor(rand() * cols.length)];
  return [at(paint(new THREE.OctahedronGeometry(0.014, 0), c, 0), x, y + 0.015, z)];
}

export function sheep(rand, x, y, z) {
  const ry = rand() * Math.PI * 2;
  const g = [];
  const body = jitterVerts(new THREE.IcosahedronGeometry(0.05, 0), 0.012, rand);
  body.scale(1.35, 0.95, 1);
  g.push(paint(body, '#f4f1ea', 0.05, rand).translate(0, 0.07, 0));
  g.push(paint(new THREE.BoxGeometry(0.035, 0.035, 0.035), '#2c2622').translate(0.07, 0.085, 0));
  for (const [lx, lz] of [[0.03, 0.025], [0.03, -0.025], [-0.03, 0.025], [-0.03, -0.025]]) {
    g.push(paint(new THREE.BoxGeometry(0.012, 0.04, 0.012), '#2c2622').translate(lx, 0.02, lz));
  }
  return g.map((p) => at(p, x, y, z, ry));
}

export function fence(rand, x, y, z, len = 0.3, ry = 0) {
  const g = [];
  const n = 4;
  for (let i = 0; i < n; i++) {
    const px = -len / 2 + (len * i) / (n - 1);
    g.push(paint(new THREE.BoxGeometry(0.014, 0.06, 0.014), '#8b6239').translate(px, 0.03, 0));
  }
  g.push(paint(new THREE.BoxGeometry(len, 0.01, 0.008), '#a2774a').translate(0, 0.045, 0));
  g.push(paint(new THREE.BoxGeometry(len, 0.01, 0.008), '#a2774a').translate(0, 0.022, 0));
  return g.map((p) => at(p, x, y, z, ry));
}

export function wheat(rand, x, y, z) {
  const c = new THREE.Color().setHSL(0.12 + rand() * 0.02, 0.7, 0.55 + rand() * 0.1);
  const h = 0.07 + rand() * 0.03;
  return [at(paint(new THREE.ConeGeometry(0.018, h, 4), c, 0.08, rand), x, y + h / 2, z, rand() * 3)];
}

export function haystack(rand, x, y, z) {
  return [
    at(paint(new THREE.CylinderGeometry(0.06, 0.07, 0.06, 8), '#d9b04a', 0.06, rand), x, y + 0.03, z),
    at(paint(new THREE.ConeGeometry(0.065, 0.06, 8), '#e2bd58', 0.06, rand), x, y + 0.09, z),
  ];
}

export function windmillBase(rand, x, y, z) {
  return [
    at(paint(new THREE.CylinderGeometry(0.045, 0.07, 0.26, 7), '#efe6d2', 0.04, rand), x, y + 0.13, z),
    at(paint(new THREE.ConeGeometry(0.06, 0.08, 7), '#9a4a32', 0.05, rand), x, y + 0.3, z),
  ];
}

export function claymound(rand, x, y, z, s = 1) {
  const c = new THREE.Color().setHSL(0.04 + rand() * 0.02, 0.5, 0.38 + rand() * 0.08);
  const m = jitterVerts(new THREE.IcosahedronGeometry(0.16, 1), 0.05, rand);
  m.scale(1, 0.45, 1);
  return [at(paint(m, c, 0.08, rand), x, y, z, rand() * 6, s)];
}

export function bricks(rand, x, y, z) {
  const g = [];
  const ry = rand() * 3;
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 3 - row; i++) {
      g.push(paint(new THREE.BoxGeometry(0.05, 0.022, 0.025), rand() > 0.5 ? '#b34c2b' : '#c25a35').translate(-0.05 + i * 0.052 + row * 0.026, 0.011 + row * 0.023, 0));
    }
  }
  return g.map((p) => at(p, x, y, z, ry));
}

export function kiln(rand, x, y, z) {
  return [
    at(paint(new THREE.CylinderGeometry(0.07, 0.085, 0.09, 8), '#8f8577', 0.06, rand), x, y + 0.045, z),
    at(paint(new THREE.SphereGeometry(0.07, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), '#a0402a', 0.06, rand), x, y + 0.09, z),
    at(paint(new THREE.CylinderGeometry(0.015, 0.018, 0.1, 6), '#6b625a'), x + 0.03, y + 0.16, z),
  ];
}

export function peak(rand, x, y, z, s = 1) {
  const g = [];
  const rock = new THREE.Color().setHSL(0.6, 0.06 + rand() * 0.05, 0.42 + rand() * 0.08);
  const h = 0.55 * s;
  const cone = jitterVerts(new THREE.ConeGeometry(0.3 * s, h, 7, 3), 0.05 * s, rand);
  g.push(at(paint(cone, (cx, cy) => (cy > h * 0.22 ? new THREE.Color('#f4f6fa') : rock), 0.07, rand), x, y + h / 2, z, rand() * 6));
  return g;
}

export function rock(rand, x, y, z, s = 1, color = '#8a8d94') {
  const c = new THREE.Color(color).offsetHSL(0, 0, (rand() - 0.5) * 0.08);
  return [at(paint(jitterVerts(new THREE.DodecahedronGeometry(0.05, 0), 0.025, rand), c, 0.08, rand), x, y + 0.02 * s, z, rand() * 6, s, s * 0.7)];
}

export function dune(rand, x, y, z, s = 1) {
  const m = jitterVerts(new THREE.IcosahedronGeometry(0.2, 1), 0.04, rand);
  m.scale(1.4, 0.3, 1);
  return [at(paint(m, '#e8d197', 0.04, rand), x, y, z, rand() * 6, s)];
}

export function cactus(rand, x, y, z) {
  const c = '#4f8a4a';
  return [
    at(paint(new THREE.CylinderGeometry(0.022, 0.025, 0.16, 6), c, 0.06, rand), x, y + 0.08, z),
    at(paint(new THREE.CylinderGeometry(0.014, 0.014, 0.06, 6), c), x + 0.035, y + 0.1, z),
    at(paint(new THREE.CylinderGeometry(0.014, 0.014, 0.05, 6), c), x - 0.035, y + 0.08, z),
    at(paint(new THREE.BoxGeometry(0.035, 0.012, 0.012), c), x + 0.02, y + 0.072, z),
    at(paint(new THREE.BoxGeometry(0.035, 0.012, 0.012), c), x - 0.02, y + 0.058, z),
  ];
}

export function mineEntrance(rand, x, y, z, ry) {
  const g = [];
  g.push(paint(new THREE.BoxGeometry(0.11, 0.08, 0.04), '#5a4a3c').translate(0, 0.04, 0));
  g.push(paint(new THREE.BoxGeometry(0.07, 0.06, 0.05), '#1d1a18').translate(0, 0.03, 0.002));
  g.push(paint(new THREE.BoxGeometry(0.13, 0.015, 0.05), '#7d5b3a').translate(0, 0.085, 0));
  return g.map((p) => at(p, x, y, z, ry));
}
