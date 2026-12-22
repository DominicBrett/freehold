import * as THREE from 'three';
import { TAU, beam, round, model, paint, makeRand } from './geo.js';

const dark = '#2e211e',
  leather = '#563121',
  cream = '#ffefd0';
const breeds = {
  sheep: { coat: '#f8eed9', hip: 0.073, span: 0.047, width: 0.022, limb: 0.009, stride: 0.131 },
  lamb: { coat: '#fff9e7', hip: 0.082, span: 0.041, width: 0.019, limb: 0.008, stride: 0.144 },
  bear: { coat: '#66402b', hip: 0.083, span: 0.058, width: 0.032, limb: 0.022, stride: 0.192 },
  cattle: { coat: '#a96737', hip: 0.103, span: 0.055, width: 0.023, limb: 0.01, stride: 0.164 },
  horse: { coat: '#874126', hip: 0.118, span: 0.059, width: 0.021, limb: 0.009, stride: 0.19 },
};

// A startled jump: crouch, spring with the legs tucked, land and settle.
// Returns the offsets for a moment `u` seconds after the fright.
export const FRIGHT = 0.68;
export function startled(u) {
  if (u <= 0 || u >= FRIGHT) return { lift: 0, pitch: 0, stretch: 1, tuck: 0, air: 0 };
  const air = THREE.MathUtils.clamp((u - 0.075) / 0.36, 0, 1);
  const lift = 4 * air * (1 - air);
  const crouch = Math.sin(Math.PI * Math.min(1, u / 0.09)) * (u < 0.09 ? 1 : 0);
  const land = u > 0.435 ? Math.exp(-(u - 0.435) * 13) * Math.cos((u - 0.435) * 27) : 0;
  return {
    lift, air: air > 0 && air < 1 ? 1 : 0,
    pitch: 0.4 * Math.sin(TAU * air) * (1 - air * 0.4),
    stretch: 1 + 0.13 * lift - 0.17 * crouch - 0.2 * land,
    tuck: Math.sin(Math.PI * air) ** 2,
  };
}

// Distance along a ray to an animal's body, or Infinity.
const chest = new THREE.Vector3(), nearest = new THREE.Vector3();
export function animalHit(ray, root, size, height = 0.088, radius = 0.092) {
  chest.copy(root.position);
  chest.y += height * size;
  ray.closestPointToPoint(chest, nearest);
  return nearest.distanceTo(chest) < radius * size ? nearest.distanceTo(ray.origin) : Infinity;
}

// Fair the profile through each station to round the shoulder and haunch.
function fair(sections, count) {
  const curve = new THREE.CatmullRomCurve3(sections.map(([x, y, h]) => new THREE.Vector3(x, y, h)));
  const width = new THREE.CatmullRomCurve3(sections.map(([x, y, , w]) => new THREE.Vector3(x, y, w)));
  return curve.getPoints(count).map(({ x, y, z }, i) => [x, y, z, width.getPoint(i / count).z]);
}

// Each section is longitudinal position, centre height, depth and half-width.
// Use a continuous hide so shoulders, flank and rump share smooth normals.
export function hide(sections, coat, fleece = false, subdivisions = 1) {
  if (subdivisions > 1) {
    sections = fair(sections, (sections.length - 1) * subdivisions);
  }
  const g = new THREE.BufferGeometry(),
    points = [],
    triangles = [];
  const n = fleece ? 28 : subdivisions > 1 ? 24 : 18;
  for (let j = 0; j < sections.length; j++) {
    const [x, y, h, w] = sections[j];
    for (let i = 0; i < n; i++) {
      const a = (i * TAU) / n,
        d = fleece ? 1 + 0.067 * Math.sin(a * 9 + j * 2.3) + 0.047 * Math.cos(6 * a - j * 3.2) : 1;
      points.push(x, y + Math.cos(a) * h * d, Math.sin(a) * w * d);
      if (!j) continue;
      const p = j * n + i,
        q = j * n + ((i + 1) % n);
      triangles.push(p - n, q - n, p, p, q - n, q);
    }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setIndex(triangles);
  g.computeVertexNormals();
  const skin = paint(g, coat, fleece ? 0.078 : 0.035, makeRand(89));
  const c = skin.attributes.color,
    pos = skin.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const k = 0.92 + Math.min(0.22, pos.getY(i) * 5);
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  return skin;
}

const trunks = {
  bear: [
    [-0.104, 0, 0, 0],
    [-0.095, 0, 0.032, 0.035],
    [-0.075, 0.005, 0.047, 0.05],
    [-0.047, 0.002, 0.05, 0.052],
    [-0.012, 0, 0.047, 0.05],
    [0.02, 0.007, 0.054, 0.054],
    [0.046, 0.016, 0.063, 0.054],
    [0.066, 0.012, 0.057, 0.051],
    [0.088, 0.006, 0.042, 0.041],
    [0.105, 0.009, 0.02, 0.025],
    [0.112, 0.01, 0, 0],
  ],
  beast: [
    [-0.092, 0.008, 0, 0],
    [-0.082, 0.008, 0.025, 0.023],
    [-0.067, 0.008, 0.035, 0.031],
    [-0.046, 0.006, 0.034, 0.031],
    [-0.02, -0.002, 0.032, 0.029],
    [0.01, -0.003, 0.036, 0.032],
    [0.037, 0.001, 0.04, 0.034],
    [0.057, 0.005, 0.038, 0.032],
    [0.076, 0.004, 0.026, 0.023],
    [0.081, 0.004, 0, 0],
  ],
};
const cattleScale = [1.09, 1.12];

// The centre height, depth and half-width of an animal's body at any point
// along it, so that clothes can be cut to fit.
export function girth(kind) {
  const [tall, wide] = kind === 'cattle' ? cattleScale : [1, 1];
  const line = fair(trunks[kind === 'bear' ? 'bear' : 'beast'], 120);
  return (x) => {
    const i = Math.max(1, line.findIndex((p) => p[0] >= x)), a = line[i - 1], b = line[i];
    const [, y, h, w] = a.map((v, k) => THREE.MathUtils.lerp(v, b[k], (x - a[0]) / (b[0] - a[0])));
    return [y * tall, h * tall, w * wide];
  };
}

function torso(kind, fur) {
  if (kind === 'bear')
    return [
      hide(
        trunks.bear,
        fur,
        false,
        3,
      ),
      round('#513022', -0.099, 0.01, 0, 0.011, 0.013, 0.012),
    ];
  if (kind === 'sheep' || kind === 'lamb') {
    const body = [];
    for (let i = 0; i <= 20; i++) {
      const t = (i - 10) / 10,
        size = Math.sqrt(1 - t ** 4);
      body.push([t * 0.079, 0.002 - 0.003 * Math.cos(t * 3), 0.039 * size, 0.036 * size]);
    }
    const wool = hide(body, fur, true);
    if (kind === 'lamb') wool.scale(0.86, 0.89, 0.89);
    return [wool];
  }
  const horse = kind === 'horse';
  const trunk = [
    hide(
      trunks.beast,
      fur,
      false,
      horse ? 2 : 4,
    ).scale(1, ...(horse ? [1, 1] : cattleScale)),
  ];
  if (!horse) {
    // Tint the hide itself. Each coat has different markings on its flanks.
    const { position, color } = trunk[0].attributes;
    const seed = parseInt(fur.slice(1), 16) % 23;
    const light = new THREE.Color(cream);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      const pattern =
        Math.sin(97 * x + seed + 18 * z) +
        0.64 * Math.sin(144 * y + 32 * z + seed) +
        0.35 * Math.sin(241 * x + 137 * y);
      if (pattern > 0.64 && Math.abs(x) < 0.046 && Math.abs(z) > 0.012)
        color.setXYZ(i, light.r, light.g, light.b);
    }
  }
  for (const side of [-1, 1]) {
    trunk.push(round(fur, -0.061, -0.004, side * 0.018, 0.022, 0.033, 0.016, 12));
    if (horse) {
      trunk.push(
        beam(leather, [-0.012, 0.032, side * 0.017], [0.002, -0.033, side * 0.027], 0.004),
        beam(leather, [-0.072, -0.016, side * 0.035], [0.05, -0.009, side * 0.036], 0.003),
        beam('#432622', [0.04, 0.039, side * 0.017], [0.061, -0.023, side * 0.027], 0.006),
        round('#dfad5e', 0.052, 0.004, side * 0.037, 0.006, 0.006, 0.003),
      );
    }
  }
  if (horse) trunk.push(round('#6c3520', -0.011, 0.031, 0, 0.019, 0.008, 0.024));
  return trunk;
}

function face(kind, fur) {
  const horse = kind === 'horse',
    bear = kind === 'bear',
    ox = kind === 'cattle',
    wool = !horse && !bear && !ox;
  const mask = wool ? (kind === 'lamb' ? '#865d43' : '#463530') : fur;
  const head = [];
  if (horse) {
    head.push(
      hide(
        [
          [-0.02, 0.01, 0, 0],
          [-0.009, 0.018, 0.022, 0.021],
          [0.017, 0.034, 0.031, 0.021],
          [0.033, 0.054, 0.026, 0.017],
          [0.049, 0.065, 0.013, 0.013],
          [0.058, 0.063, 0, 0],
        ],
        fur,
      ),
      round(fur, 0.046, 0.063, 0, 0.023, 0.021, 0.017, 14),
      beam(fur, [0.053, 0.064, 0], [0.083, 0.035, 0], 0.018, 0.012, 12),
      round('#432d27', 0.083, 0.035, 0, 0.015, 0.012, 0.014),
      beam(cream, [0.057, 0.078, 0], [0.091, 0.043, 0], 0.004, 0.002),
    );
    for (let i = 0; i < 10; i++) {
      const y = 0.022 + i * 0.0068;
      head.push(beam('#271d1c', [0.7 * y - 0.012, y, 0], [0.67 * y - 0.04, y - 0.017, 0.009], 0.009, 0.003));
    }
  } else if (bear) {
    head.push(
      round(fur, 0.017, 0.002, 0, 0.043, 0.041, 0.043, 14),
      round('#674332', 0.043, 0.002, 0, 0.037, 0.035, 0.036, 16),
      round('#ad8056', 0.072, -0.009, 0, 0.03, 0.018, 0.023, 14),
      round('#201818', 0.096, -0.005, 0, 0.009, 0.009, 0.016),
      round('#39221b', 0.072, -0.021, 0, 0.023, 0.008, 0.017),
    );
  } else {
    head.push(
      beam(
        wool ? fur : mask,
        [-0.005, 0, 0],
        [0.031, 0.021, 0],
        wool ? 0.026 : 0.029,
        wool ? 0.017 : 0.021,
        12,
      ),
      round(mask, 0.041, 0.021, 0, 0.023, 0.022, 0.019, 14),
      beam(mask, [0.045, 0.024, 0], [0.07, 0.002, 0], 0.018, ox ? 0.015 : 0.011, 12),
      round(ox ? '#d6a17e' : dark, 0.07, 0.002, 0, 0.012, 0.01, ox ? 0.018 : 0.012),
    );
    if (wool) head.push(round(fur, 0.034, 0.038, 0, 0.019, 0.009, 0.019));
  }
  for (const side of [-1, 1]) {
    if (bear) {
      head.push(
        round('#432719', 0.021, 0.032, 0.027 * side, 0.011, 0.015, 0.013),
        round('#ac7451', 0.027, 0.034, 0.028 * side, 0.007, 0.01, 0.009),
        round('#332019', 0.056, 0.009, side * 0.027, 0.013, 0.007, 0.007),
      );
      for (let i = 0; i < 6; i++) {
        head.push(
          beam(
            '#523422',
            [0.008, 0.022 - 0.007 * i, side * 0.035],
            [-0.018, 0.014 - 0.009 * i, side * 0.045],
            0.009,
            0.001,
          ),
        );
      }
    } else if (horse) {
      head.push(
        beam(fur, [0.039, 0.076, side * 0.009], [0.038, 0.101, side * 0.015], 0.0065, 0.001),
        beam(dark, [0.038, 0.081, side * 0.015], [0.075, 0.032, side * 0.014], 0.002),
        beam(dark, [0.07, 0.055, side * 0.012], [0.078, 0.031, side * 0.014], 0.003),
        round('#eab854', 0.074, 0.038, side * 0.015, 0.0035, 0.0035, 0.002),
      );
    } else {
      head.push(
        round(mask, 0, 0, 0, 0.008, 0.005, 0.017)
          .rotateX(side * (kind === 'lamb' ? -0.37 : 0.23))
          .translate(0.031, 0.029, side * 0.025),
        round('#211717', 0.079, 0.005, side * 0.006, 0.0028, 0.002, 0.002),
      );
      if (ox)
        head.push(
          beam(cream, [0.034, 0.036, side * 0.014], [0.038, 0.046, side * 0.033], 0.0065, 0.004),
          beam(cream, [0.038, 0.046, side * 0.033], [0.043, 0.059, side * 0.039], 0.004, 0.0008),
        );
    }
    const x = bear ? 0.061 : horse ? 0.058 : 0.054,
      y = horse ? 0.067 : bear ? 0.011 : 0.024,
      z = side * (bear ? 0.031 : horse ? 0.014 : 0.016);
    head.push(
      round('#130f0f', x, y, z, 0.0038, 0.0035, 0.003, 8),
      round('#fff2bb', x + 0.001, y + 0.001, z + 0.0025 * side, 0.001, 0.001, 0.0008, 6),
    );
  }
  return head;
}

function makeLeg(mat, breed, fur, front, wool, bear) {
  const r = breed.limb,
    length = breed.hip * 0.51;
  const knee = wool ? dark : fur;
  const thigh = model(
    [
      beam(fur, [0, 0, 0], [0, -length, 0], r * 1.48, r * 0.76, 10),
      round(fur, 0, -length * 0.26, 0, r * 1.39, length * 0.74, r * 1.08),
      round(knee, 0, -length, 0, r * 0.86, r * 0.87, r * 0.81, 8),
    ],
    mat,
  );
  const lower = [
    beam(knee, [0, 0, 0], [0, -length * 0.76, 0], r * 0.72, r * 0.53, 9),
    beam(
      bear ? fur : wool ? dark : front ? cream : knee,
      [0, -length * 0.74, 0],
      [0, -length, 0],
      r * 0.56,
      r * 0.8,
    ),
  ];
  if (!bear) lower.push(round(dark, r * 0.42, -length, 0, r * 1.12, r * 0.65, r * 0.86, 9));
  const shin = model(lower, mat);
  if (bear) {
    const paw = [round('#452b21', 0.01, 0, 0, 0.026, 0.014, 0.021, 12)];
    for (let i = -2; i <= 2; i++) {
      paw.push(
        round('#3b251e', 0.027, 0.001, 0.007 * i, 0.01, 0.009, 0.005, 8),
        beam('#cba977', [0.033, 0, 0.007 * i], [0.041 - 0.001 * i * i, -0.006, 0.007 * i], 0.0025, 0.0005),
      );
    }
    const foot = model(paw, mat);
    foot.position.y = -length;
    shin.add(foot);
  }
  shin.position.y = -length;
  thigh.add(shin);
  return { thigh };
}

// A separate body pivot lets the spine roll and the head reach down while
// the supporting feet stay planted. Local +X is forward, +Y is up.
export function quadruped(kind, mat, coat) {
  const breed = breeds[kind],
    fur = coat || breed.coat,
    wool = kind === 'sheep' || kind === 'lamb',
    bear = kind === 'bear';
  const root = new THREE.Group(),
    body = model(torso(kind, fur), mat);
  const head = model(face(kind, fur), mat);
  head.position.set(bear ? 0.066 : wool ? 0.044 : 0.051, 0.007, 0);
  if (kind === 'lamb') head.scale.setScalar(1.09);
  body.add(head);
  root.add(body);
  let tail;
  if (!bear) {
    const horse = kind === 'horse';
    tail = model(
      wool
        ? [round(cream, -0.005, -0.007, 0, 0.01, 0.015, 0.009)]
        : [
            beam(dark, [0, 0, 0], [-0.019, -0.046, 0], horse ? 0.009 : 0.003, horse ? 0.007 : 0.002),
            beam(dark, [-0.019, -0.045, 0], [-0.023, -0.085, 0], 0.007, 0.003),
          ],
      mat,
    );
    tail.position.set(kind === 'lamb' ? -0.063 : -0.077, 0.016, 0);
    body.add(tail);
  }
  for (const end of [-1, 1]) {
    const { thigh } = makeLeg(mat, breed, fur, end === 1, wool, bear);
    root.add(thigh, thigh.clone());
  }
  return rig(root, breed, wool, bear);
}

// Clones share geometry and materials within one board, but have their own joints.
function rig(root, breed, wool, bear) {
  const [body, ...thighs] = root.children,
    [head, tail] = body.children;
  const legs = thighs.map((thigh, i) => ({
    thigh,
    shin: thigh.children[0],
    length: -thigh.children[0].position.y,
    end: i < 2 ? -1 : 1,
    side: i % 2 ? 1 : -1,
  }));
  function pose(
    step,
    gait,
    graze = 0,
    { time = step, look = 0, rear = 0, swipe = 0, fold = 0, run = 0 } = {},
  ) {
    const breath = Math.sin(time * 2.7) * 0.0013;
    body.position.y = breed.hip + breath + 0.003 * gait * Math.sin(2 * step) + 0.033 * rear - 0.008 * swipe;
    body.rotation.set(0.036 * gait * Math.sin(step), 0, 0.56 * rear - 0.14 * swipe - 0.064 * graze);
    head.rotation.set(
      0.033 * Math.sin(time * 2),
      look,
      -(wool ? 1.35 : bear ? 0.81 : 0.86) * graze + 0.068 * gait * Math.cos(step) - rear * 0.42,
    );
    if (tail) tail.rotation.x = (wool ? 0.22 : 0.32) * Math.sin(time * 3.4 + step * 0.21);
    for (const { thigh, shin, end, side, length } of legs) {
      // Four-beat walk blends into a bound during flight. The toe moves
      // backwards at ground speed during stance, then lifts on recovery.
      const phase = step / TAU + (side > 0 ? 0.5 : 0) + (end > 0 ? 0.24 + 0.24 * run : 0);
      const f = phase - Math.floor(phase),
        stance = 0.59 - 0.12 * run;
      const swing = Math.max(0, (f - stance) / (1 - stance));
      const reach = (swing ? 0.5 - 0.5 * Math.cos(Math.PI * swing) : 1 - f / stance) - 0.5;
      thigh.position
        .set(end * breed.span, 0, side * breed.width)
        .applyQuaternion(body.quaternion)
        .add(body.position);
      let dx = reach * breed.stride * stance * gait;
      const lift = Math.sin(Math.PI * swing) * breed.hip * (0.22 + 0.13 * run) * gait;
      let drop = thigh.position.y - lift - breed.limb * 0.65;
      if (end > 0) {
        dx += rear * 0.043 + swipe * (side > 0 ? 0.086 : 0.036);
        drop -= rear * 0.102 + swipe * 0.025;
      }
      drop -= fold * breed.hip * 0.55;
      const bend = Math.acos(Math.min(1, Math.hypot(dx, drop) / (2 * length))) * end;
      thigh.rotation.z = Math.atan2(dx, drop) + bend;
      shin.rotation.z = -2 * bend;
      if (bear) {
        const tilt = end > 0 ? -0.58 * rear - 0.37 * swipe : 0;
        shin.children[0].rotation.z = tilt - thigh.rotation.z - shin.rotation.z;
      }
    }
  }
  pose(0, 0);
  return { root, body, head, pose, stride: breed.stride, clone: () => rig(root.clone(), breed, wool, bear) };
}
