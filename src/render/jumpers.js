import * as THREE from 'three';
import { TAU, box, round, column, finish, model, paint } from './geo.js';
import { girth, hide } from './animals.js';

export const YULE = { red: '#c4141c', green: '#15803a', snow: '#fff8ee', gold: '#ffc64a', coal: '#241c1f' };
const { red, green, snow, gold, coal } = YULE;

// Every outfit is cut once and shared by all who wear it, on every island, so
// clearing a board must not release it.
const closet = new Map();
export function shared(key, cut) {
  if (!closet.has(key)) {
    const g = cut();
    g.dispose = () => {};
    closet.set(key, g);
  }
  return closet.get(key);
}

// One colour per stitch, never blended across its edge.
function stitch(g, pattern, start, gauge) {
  const { position: p, color } = g.attributes;
  const tint = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) { x += p.getX(i + k) / 3; y += p.getY(i + k) / 3; z += p.getZ(i + k) / 3; }
    const column = Math.floor(((Math.atan2(z, y) + Math.PI) / TAU) * 24);
    const row = Math.floor((x - start) / gauge);
    tint.set(pattern(row, column));
    const rib = 0.9 + 0.13 * ((column + row) % 2);
    for (let k = 0; k < 3; k++) color.setXYZ(i + k, tint.r * rib, tint.g * rib, tint.b * rib);
  }
  return g;
}

// How a jumper sits on each animal. `at` gives the centre height, depth and
// half-width of the knit at one station, and `trim` the same for its fluffy
// edges. The rest places the hem, neck, belt and collar.
const fleece = (x) => Math.sqrt(1 - (x / 0.079) ** 4) * 1.15;
const woolly = {
  from: -0.7 * 0.079, to: 0.66 * 0.079, start: -0.056, gauge: 0.0052, k: 1, tufts: 20,
  at: (x) => [0.002 - 0.003 * Math.cos((x / 0.079) * 3), 0.039 * fleece(x), 0.0365 * fleece(x)],
  trim: (x) => [0.001, 0.0395 * fleece(x), 0.037 * fleece(x)],
  hem: -0.054, neck: 0.051,
  belt: { x: -0.0035, y: 0.001, h: 0.0455, flat: 0.95 },
  collar: { x: 0.038, y: 0, h: 0.0445, flat: 1 }, bell: { x: 0.0235, y: 0, h: 0.05, flat: 0.94 },
};

// The others are measured from the animal itself, with a little ease.
function tailor(kind, from, to, [deep, wide], k) {
  const body = girth(kind), gauge = (to - from) / 20.66;
  const at = (x) => { const [y, h, w] = body(x); return [y, h + deep, w + wide]; };
  const place = (x, proud) => { const [y, h, w] = at(x); return { x, y, h: h + proud, flat: w / h }; };
  return {
    from, to, start: from - 0.135 * gauge, gauge, k, tufts: 34, fine: 0.8, at, trim: at, hem: from + 0.0013, neck: to - 0.0012,
    belt: place(from + 9.87 * gauge, 0.0015), collar: place(to - 0.0145 * k, 0.001),
    bell: place(to - 0.029 * k, 0.0022),
  };
}
const fits = {
  sheep: () => woolly,
  cattle: () => tailor('cattle', -0.061, 0.055, [0.0045, 0.0045], 1.06),
  // Leave the collar and traces of the harness on the outside.
  horse: () => tailor('horse', -0.064, 0.034, [0.0085, 0.006], 0.95),
  // Stop short of the haunches. The sleeves are knitted separately.
  bear: () => tailor('bear', -0.036, 0.064, [0.0045, 0.0045], 1.4),
};

// Follow the body from the rump to the shoulders, one stitch outside it.
function knit(pattern, fit) {
  const rings = [];
  const count = 21;
  for (let i = 0; i <= count; i++) {
    const x = fit.from + ((fit.to - fit.from) * i) / count;
    rings.push([x, ...fit.at(x)]);
  }
  return stitch(hide(rings, snow, false, 2), pattern, fit.start, fit.gauge);
}

// A fluffy trim around the body at one station. The larger animals have more,
// finer tufts, set slightly out of line so that they read as fur.
function trim(fit, x, colour, r = 0.0068) {
  const [y, h, w] = fit.trim(x), { k, tufts, fine = 1 } = fit;
  return Array.from({ length: tufts }, (_, i) => {
    const a = (i / tufts) * TAU, size = r * k * fine * (1 + 0.1 * Math.sin(i * 2.4));
    return round(colour, x + (fine < 1 ? 0.0021 : 0.0012) * k * Math.sin(i * 5), y + h * Math.cos(a), w * Math.sin(a), size, size, size, 7);
  });
}

function santa(fit) {
  const parts = [
    // Snowflakes on the shoulders, a wide belt over the back.
    knit((row, col) => {
      if (row === 9 || row === 10) return coal;
      if (row === 15 && col % 4 === 1) return snow;
      if ((row === 14 || row === 16) && (col % 4 === 0 || col % 4 === 2)) return snow;
      if (row === 4 && col % 2) return snow;
      return red;
    }, fit),
    ...trim(fit, fit.hem, snow), ...trim(fit, fit.neck, snow),
  ];
  const { belt: { x, y, h, flat }, k } = fit;
  for (const side of [-1, 0, 1]) {
    // Gilt buckles on the back and both flanks.
    const buckle = [
      box(gold, 0, 0, 0, 0.0165, 0.0035, 0.0165),
      box(coal, 0, 0.0013, 0, 0.0095, 0.003, 0.0095),
      box(gold, 0.001, 0.0027, 0, 0.0085, 0.0014, 0.0022),
    ];
    parts.push(finish(buckle).scale(k, k, k).translate(0, h, 0).rotateX(side * 1.45).scale(1, 1, flat).translate(x, y, 0));
  }
  return finish(parts);
}

function elf(fit, collared = true) {
  const parts = [
    // Fair Isle: a red and white zigzag, then a row of little firs.
    knit((row, col) => {
      const zig = Math.abs((col % 6) - 3);
      if (row === 14 + (zig >> 1)) return snow;
      if (row === 12 + (zig >> 1)) return red;
      if (row === 7 && col % 4 === 0) return snow;
      if (row === 6 && col % 4 !== 2) return snow;
      if (row === 5 && col % 4 === 0) return red;
      return green;
    }, fit),
    ...trim(fit, fit.hem, red, 0.0055),
  ];
  // A scalloped collar with a bell on every point.
  const { collar: { x, y, h, flat }, bell, k } = fit;
  for (let i = 0; collared && i < 9; i++) {
    const a = ((i + 0.5) / 9) * TAU, c = Math.cos(a), s = Math.sin(a);
    const petal = paint(new THREE.ConeGeometry(0.0145, 0.03, 4, 1), i % 2 ? red : snow)
      .scale(1, 1, 0.24).rotateY(Math.PI / 2).rotateZ(1.85).scale(k, k, k).translate(x, h, 0).rotateX(a).scale(1, 1, flat).translate(0, y, 0);
    const size = 0.0036 * k;
    parts.push(petal, round(gold, bell.x, bell.y + bell.h * c, bell.h * bell.flat * s, size, size, size, 8));
  }
  parts.push(...trim(fit, fit.neck - 0.0015, red, 0.0045));
  return finish(parts);
}

// A fur-edged cloth for the horse's saddle pad, and jingle bells down both
// sides of its collar.
function tack() {
  const parts = [
    round(snow, -0.011, 0.0312, 0, 0.0226, 0.0079, 0.0276, 18), round(red, -0.011, 0.0322, 0, 0.0203, 0.0086, 0.0252, 18),
  ];
  for (const side of [-1, 1])
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      parts.push(round(gold, 0.0425 + 0.019 * t, 0.033 - 0.053 * t, side * (0.0265 + 0.0085 * Math.sin(t * 2.6)), 0.0037, 0.0037, 0.0037, 9));
    }
  return parts;
}

// A knitted sleeve for the bear, from the shoulder to a fluffy cuff.
function sleeve() {
  const g = stitch(hide([
    [-0.013, 0, 0, 0], [-0.011, 0, 0.018, 0.018], [-0.002, 0, 0.035, 0.0345], [0.012, 0, 0.0365, 0.0355],
    [0.024, 0, 0.0325, 0.032], [0.035, 0, 0.027, 0.027],
  ], snow, false, 3), (row, col) => (row === 7 && col % 2 ? snow : red), -0.014, 0.0052);
  const parts = [g];
  for (let i = 0; i < 21; i++) {
    const a = (i / 21) * TAU, r = 0.0062 * (1 + 0.1 * Math.sin(i * 2.4));
    parts.push(round(snow, 0.035 + 0.0024 * Math.sin(i * 5), 0.0255 * Math.cos(a), 0.0255 * Math.sin(a), r, r, r, 7));
  }
  return finish(parts).rotateZ(-Math.PI / 2);
}

function hat(body, brim, tip, bell, fine) {
  // Rings climb the crown and let the point flop backwards.
  const crown = hide([
    [0, 0, 0, 0], [0.0004, 0, 0.0205, 0.0215], [0.012, 0.001, 0.019, 0.0195], [0.024, 0.006, 0.0148, 0.0148],
    [0.034, 0.014, 0.0102, 0.0102], [0.039, 0.024, 0.0068, 0.0072], [0.0385, 0.033, 0.0042, 0.0046], [0.036, 0.038, 0, 0],
  ], body, false, 2).rotateZ(Math.PI / 2);
  const parts = [crown, round(tip, -0.0405, 0.0345, 0, bell ? 0.0052 : 0.0088, bell ? 0.0052 : 0.0088, bell ? 0.0052 : 0.0088, 10)];
  const tufts = fine ? 22 : 13, r = fine ? 0.0055 : 0.0068, thick = fine ? 0.0051 : 0.0063;
  for (let i = 0; i < tufts; i++) {
    const a = (i / tufts) * TAU, stray = fine ? 0.0011 * Math.sin(i * 5) : 0;
    parts.push(round(brim, 0.0205 * Math.cos(a), 0.0015 + stray, 0.021 * Math.sin(a), r, thick, r, 7));
  }
  if (bell) parts.push(column(coal, -0.0405, 0.0318, 0, 0.0014, 0.0014, 0.003, 6));
  return finish(parts).rotateZ(0.3);
}

export const santaHat = (x = 0.028, y = 0.043, k = 1) => hat(red, snow, snow, false, k !== 1).scale(k, k, k).translate(x, y, 0);
export const elfHat = (x = 0.028, y = 0.043, k = 1) => hat(green, red, gold, true, k !== 1).scale(k, k, k).translate(x, y, 0);

// Between the ears, whatever the ears are like.
const crowns = { sheep: [0.028, 0.043, 1], cattle: [0.027, 0.042, 0.96], horse: [0.033, 0.081, 0.78], bear: [0.013, 0.0425, 1.08] };

// Dress an animal for Christmas. Returns a switch for the outfit.
export function dressUp({ root, body, head }, kind, style, material) {
  const young = kind === 'lamb', size = young ? 'sheep' : kind, bear = kind === 'bear';
  const wear = (parent, name, cut) => {
    const mesh = model(shared(`${size} ${name}`, cut), material);
    mesh.visible = false;
    parent.add(mesh);
    return mesh;
  };
  const jumper = wear(body, style, () => {
    const top = style === 'santa' ? santa(fits[size]()) : elf(fits[size](), size !== 'horse');
    return size === 'horse' ? finish([top, ...tack()]) : top;
  });
  if (young) jumper.scale.set(0.86, 0.89, 0.89);
  const outfit = [jumper, wear(head, style + ' hat', () => (style === 'santa' ? santaHat : elfHat)(...crowns[size]))];
  // The body comes first, then the hind legs and the forelegs.
  if (bear) for (const leg of root.children.slice(3, 5)) outfit.push(wear(leg, 'sleeve', sleeve));
  return (on) => { for (const piece of outfit) piece.visible = on; };
}
