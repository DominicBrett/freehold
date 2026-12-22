import * as THREE from 'three';
import { LAMP, box, column, beam, paint, model, round, finish } from './geo.js';
import { STREAMER, flag as hoist, flagCloth, flagMaterial } from './flag.js';
import { barrel, crate } from './cargo.js';

const oak = '#61341f',
  rope = '#603e27',
  gold = '#e0ab60';
const halfWidth = (x) => 0.151 * Math.pow(Math.max(0, 1 - ((x + 0.05) / 0.493) ** 2), 0.68);
const sheer = (x) => 0.024 * (x / 0.44) ** 4;

function strake(x0, x1, y0, y1, w0, w1, color) {
  const g = new THREE.PlaneGeometry(1, 1, 32, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5,
      top = p.getY(i) > 0;
    const x = x0 + u * (x1 - x0);
    p.setXYZ(i, x, (top ? y1 : y0) + sheer(x), halfWidth(x) * (top ? w1 : w0));
  }
  g.computeVertexNormals();
  return paint(g, color);
}

function sail(x, y, width, height, color) {
  const g = new THREE.PlaneGeometry(width, height, 24, 12);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const s = p.getX(i) / width,
      t = p.getY(i) / height;
    const belly = (1 - 4 * t * t) * (0.95 - 1.4 * s * s);
    p.setXYZ(
      i,
      x + 0.013 + height * 0.41 * belly + s * 0.08 + 0.004 * Math.cos(s * 12 * Math.PI),
      y + t * height + 0.038 * s * s,
      width * s * (1 - t * 0.2),
    );
  }
  g.computeVertexNormals();
  const cloth = paint(g, '#fff3d5');
  const positions = cloth.attributes.position,
    colors = cloth.attributes.color;
  const edging = new THREE.Color(color);
  for (let i = 0; i < positions.count; i++) {
    const u = Math.abs(positions.getZ(i)) / width;
    if (u > 0.435) colors.setXYZ(i, edging.r, edging.g, edging.b);
    else if (Math.abs(positions.getY(i) - y) > height * 0.47) colors.setXYZ(i, 0.67, 0.46, 0.23);
  }
  return cloth;
}

let bunting;
export function ship(flag, mat, kind) {
  const gunship = kind === 'patrol',
    small = kind === 'fishing';
  const hull = [],
    canvas = [],
    folded = [],
    flags = [];
  // Tapered planking, continuous wale, raised stern gallery and pierced gun deck.
  for (const side of [-1, 1]) {
    const bands = [
      [-0.093, 0.44],
      [-0.012, 0.83],
      [0.045, 0.98],
      [0.059, 1.01],
      [0.121, 1],
      [0.139, 0.99],
      [0.16, 0.96],
    ];
    const tints = ['#3b251b', '#753b22', gold, gunship ? '#313337' : '#924e2c', gold, oak];
    for (let i = 0; i < tints.length; i++) {
      const [y0, w0] = bands[i],
        [y1, w1] = bands[i + 1];
      hull.push(strake(-0.407, 0.443, y0, y1, side * w0, side * w1, tints[i]));
    }
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.083,
        z = side * halfWidth(x);
      hull.push(
        box('#392019', x, 0.091, z, 0.045, 0.038, 0.013),
        beam(oak, [x, 0.15, z * 0.945], [x, 0.199, z * 0.945], 0.005),
      );
      if (gunship) hull.push(beam('#272326', [x, 0.093, z], [x, 0.093, z + side * 0.046], 0.014, 0.011, 9));
      if (i < 3)
        hull.push(
          beam(gold, [x, 0.196, z * 0.945], [x + 0.083, 0.196, side * halfWidth(x + 0.083) * 0.945], 0.005),
        );
    }
    for (let j = 0; j < 3; j++) {
      hull.push(
        box('#412817', -0.358 + 0.048 * j, 0.214, side * 0.103, 0.037, 0.047, 0.013),
        box(LAMP, -0.358 + 0.048 * j, 0.214, side * 0.111, 0.022, 0.032, 0.006),
      );
    }
    hull.push(beam(rope, [0.406, 0.156, side * 0.045], [0.568, 0.289, 0], 0.003));
  }
  for (let i = -5; i < 5; i++)
    hull.push(strake(-0.406, 0.443, 0.159, 0.159, i * 0.192, (i + 1) * 0.192, i % 2 ? '#bd874b' : '#cf995b'));
  hull.push(
    box(oak, -0.399, 0.086, 0, 0.022, 0.203, 0.177),
    box(oak, -0.308, 0.205, 0, 0.172, 0.089, 0.204),
    box(gold, -0.308, 0.251, 0, 0.193, 0.012, 0.221),
    box(flag, -0.31, 0.264, 0, 0.18, 0.018, 0.212),
    beam(oak, [0.288, 0.147, 0], [0.59, 0.298, 0], 0.017, 0.006),
    round(gold, 0.456, 0.209, 0, 0.025, 0.031, 0.022),
  );
  if (!gunship)
    hull.push(
      barrel(0.1).translate(-0.082, 0.16, 0.071),
      crate(0.084).translate(-0.086, 0.16, -0.051),
      barrel(0.061).translate(0.127, 0.16, -0.061),
    );
  for (const [x, H, w] of small
    ? [[0, 0.636, 0.452]]
    : [
        [-0.151, 0.806, 0.474],
        [0.213, 0.63, 0.341],
      ]) {
    hull.push(
      column(oak, x, H / 2, 0, 0.006, 0.015, H, 12),
      column(oak, x, H - 0.085, 0, 0.035, 0.021, 0.026),
      column(gold, x, H - 0.07, 0, 0.036, 0.036, 0.007),
    );
    for (const k of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        const bottom = x - 0.09 + j * 0.083;
        hull.push(beam(rope, [x, H - 0.086, 0], [bottom, 0.161, k * halfWidth(bottom) * 0.94], 0.0028));
      }
    }
    let y = 0.239;
    for (const scale of [0.95, 0.7]) {
      const width = w * scale,
        height = ((H - 0.343) * scale) / 1.65;
      y += height;
      const cloth = sail(x, y - height / 2, width, height, flag);
      canvas.push(cloth);
      const p = cloth.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const z = p.getZ(i);
        folded.push(x + z * 0.18 + 0.01 * Math.sin(110 * z), y - 0.012 + (p.getY(i) - y) * 0.053, z * 0.92);
      }
      hull.push(
        beam(oak, [x - 0.047, y, -width * 0.55], [x + 0.047, y, width * 0.55], 0.006),
        beam('#ede0c4', [x - 0.041, y - 0.01, -width * 0.48], [x + 0.041, y - 0.01, width * 0.48], 0.011),
      );
    }
    hull.push(round(gold, x, H + 0.004, 0, 0.008, 0.008, 0.008));
    // Streamers fly aft of each masthead.
    flags.push(flagCloth(flag, 0.235, 0.064, STREAMER, -x, H - 0.034, 0, 22, 6));
  }
  hull.push(beam(rope, [0.569, 0.293, 0], small ? [0, 0.57, 0] : [0.213, 0.55, 0], 0.003));
  const boat = new THREE.Group();
  const cloth = finish(canvas);
  cloth.morphAttributes.position = [new THREE.Float32BufferAttribute(folded, 3)];
  const sails = model(cloth, mat);
  const freight = kind === 'merchant' ? model([crate(0.098 / 0.88).translate(0.04, 0.164, 0)], mat) : null;
  if (freight) boat.add(freight);
  bunting ??= flagMaterial();
  const streamers = hoist(finish(flags), bunting);
  streamers.rotation.y = Math.PI;
  boat.add(model(hull, mat), sails, streamers);
  return { boat, sails, freight, streamers };
}
