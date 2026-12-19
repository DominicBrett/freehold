import * as THREE from 'three';
import { TAU, box, column, beam, paint, finish, makeRand, model, pennant } from './geo.js';

const oak = '#66432b',
  stone = '#deca9e',
  dark = '#332928';

function standard(parts, x, y, z, team) {
  parts.push(
    column(oak, x, y + 0.11, z, 0.005, 0.007, 0.23),
    column('#f2c369', x, y + 0.23, z, 0.011, 0.011, 0.018),
  );
  parts.push(pennant(team, 0.151, 0.098).translate(x, y + 0.176, z));
}

// Full edge length with a cambered stone bed, two worn wheel tracks and painted kerbs.
export function highway(team) {
  const rand = makeRand(146),
    parts = [];
  parts.push(box('#816548', 0, 0.005, 0, 1, 0.018, 0.198));
  for (let i = 0; i < 24; i++) {
    const x = (i + 0.5) / 24 - 0.5;
    for (let j = -3; j <= 3; j++) {
      const z = j * 0.025;
      const tone = new THREE.Color(Math.abs(j) === 2 ? '#a68864' : '#dac19a').multiplyScalar(0.75 + 0.42 * rand());
      parts.push(box(tone, x, 0.015 - 0.001 * Math.abs(j) + rand() * 0.002, z, 0.0405, 0.017, 0.0245));
    }
    if (i > 0 && i < 23)
      for (const side of [-1, 1]) parts.push(box(team, x, 0.017, side * 0.098, 0.04, 0.026, 0.022));
  }
  for (const side of [-1, 1]) parts.push(column('#a3896a', side * 0.5, 0.013, 0, 0.095, 0.1, 0.019, 20));
  // A low survey marker keeps the driver and cattle visible from either side.
  parts.push(
    column(team, -0.03, 0.038, -0.115, 0.022, 0.027, 0.077, 8),
    column('#e7c37a', -0.03, 0.079, -0.115, 0.018, 0.024, 0.016, 8),
  );
  return finish(parts);
}

function house(x, z, scale, team, yaw) {
  const parts = [
    box(stone, 0, 0.081, 0, 0.185, 0.162, 0.165),
    box(oak, 0, 0.03, 0, 0.19, 0.015, 0.17),
    box(dark, 0, 0.052, 0.084, 0.04, 0.104, 0.008),
    box(oak, 0.064, 0.215, 0.018, 0.032, 0.111, 0.032),
  ];
  const section = new THREE.Shape();
  section.moveTo(-0.1, 0);
  section.lineTo(0, 0.096);
  section.lineTo(0.1, 0);
  section.closePath();
  parts.push(
    paint(new THREE.ExtrudeGeometry(section, { depth: 0.185, bevelEnabled: false }), stone).translate(
      0,
      0.153,
      -0.092,
    ),
  );
  for (const sign of [-1, 1]) {
    parts.push(
      box(oak, 0, 0.148, 0.094 * sign, 0.213, 0.011, 0.01),
      box(oak, 0, 0.19, 0.094 * sign, 0.011, 0.082, 0.009),
      box(oak, 0, 0.074, 0.085 * sign, 0.184, 0.008, 0.008),
      box(dark, sign * 0.048, 0.102, -0.085, 0.036, 0.059, 0.007),
      box('#ffd17b', sign * 0.048, 0.102, -0.09, 0.025, 0.041, 0.005),
    );
    for (let j = 0; j < 6; j++) {
      const tint = new THREE.Color(team).multiplyScalar(0.85 + (j % 2) * 0.24);
      parts.push(
        box(tint, 0, 0, 0, 0.033, 0.014, 0.212)
          .rotateZ(-sign * 0.77)
          .translate(sign * (0.01 + j * 0.02), 0.25 - j * 0.0195, 0),
      );
    }
    for (const k of [-1, 1]) {
      parts.push(box(oak, 0.086 * sign, 0.08, k * 0.08, 0.011, 0.16, 0.014));
      parts.push(box(dark, 0.094 * sign, 0.095, k * 0.041, 0.007, 0.052, 0.032));
      parts.push(box('#f8bf55', 0.098 * sign, 0.095, k * 0.041, 0.004, 0.035, 0.017));
      parts.push(box(dark, 0.051 * sign, 0.097, 0.084, 0.023, 0.035, 0.005));
    }
  }
  return finish(parts).scale(scale, scale, scale).rotateY(yaw).translate(x, 0.028, z);
}

export function town(team, city) {
  const r = city ? 0.281 : 0.214;
  const parts = [
    column('#6c6050', 0, 0.017, 0, r, r + 0.013, 0.04, 32),
    column(team, 0, 0.04, 0, r, r, 0.03, 32),
    column('#b29c7c', 0, 0.056, 0, r - 0.022, r - 0.022, 0.012, 32),
  ];
  // Roads enter along +X and at +/-120 degrees. Keep those lanes open
  // through a paved market square, with the buildings in the three gaps.
  for (let i = 0; i < 3; i++) {
    const angle = (i * TAU) / 3;
    for (let j = 1; j < (city ? 7 : 5); j++) {
      for (let k = -2; k <= 2; k++)
        parts.push(
          box((j + k) % 2 ? '#c5ad87' : '#dac39f', j * 0.039, 0.0625, k * 0.028, 0.037, 0.003, 0.026).rotateY(
            angle,
          ),
        );
    }
  }
  parts.push(column('#d8be95', 0, 0.063, 0, 0.082, 0.082, 0.004, 16));
  if (city) {
    parts.push(house(0.105, 0.183, 0.69, team, Math.PI + 0.52), house(0.105, -0.183, 0.69, team, -0.52));
    for (const [x, z, H, radius] of [
      [-0.193, 0, 0.411, 0.081],
      [0.036, -0.173, 0.274, 0.052],
      [0.036, 0.173, 0.253, 0.052],
    ]) {
      parts.push(
        column(stone, x, H / 2, z, radius * 0.87, radius, H, 20),
        column('#957453', x, 0.092, z, radius * 1.06, radius * 1.06, 0.02, 20),
        column('#a68763', x, H - 0.01, z, radius * 1.11, radius * 1.11, 0.036, 20),
        column(team, x, H + 0.077, z, 0.002, radius * 1.18, 0.16, 20),
        column('#e7be70', x, H + 0.152, z, 0.005, 0.009, 0.026),
      );
      for (let j = 0; j < 8; j++) {
        const a = (j * TAU) / 8;
        parts.push(
          box(dark, 0, H - 0.066, radius * 0.88, 0.016, 0.046, 0.008)
            .rotateY(a)
            .translate(x, 0, z),
          box('#ffce78', 0, H - 0.063, radius * 0.92, 0.009, 0.032, 0.007)
            .rotateY(a)
            .translate(x, 0, z),
        );
      }
    }
    standard(parts, -0.193, 0.517, 0, team);
  } else {
    parts.push(house(-0.136, 0, 0.65, team, Math.PI / 2), house(0.074, 0.129, 0.57, team, 0.52));
    standard(parts, -0.136, 0.164, 0, team);
  }
  return finish(parts);
}

export function mill(group, parts, x, y, z, rand, mat) {
  const yaw = (rand() - 0.5) * 1.5;
  parts.push(
    column(stone, x, y + 0.157, z, 0.062, 0.102, 0.35, 20),
    column('#913e24', x, y + 0.382, z, 0.009, 0.086, 0.121, 20),
    column(oak, x, y + 0.32, z, 0.081, 0.081, 0.02, 20),
    column(oak, x, y + 0.148, z, 0.092, 0.092, 0.013, 20),
  );
  for (let i = 0; i < 8; i++)
    parts.push(
      box(dark, 0, 0.2, 0.081, 0.021, 0.04, 0.008)
        .rotateY((i * TAU) / 8)
        .translate(x, y, z),
    );
  const sails = [column(oak, 0, 0, 0, 0.024, 0.024, 0.07).rotateX(Math.PI / 2)];
  for (let i = 0; i < 4; i++) {
    const arm = [box(oak, 0, 0.136, 0, 0.011, 0.273, 0.012), box('#ffedc0', 0.028, 0.179, 0, 0.048, 0.183, 0.006)];
    for (let j = 0; j < 7; j++) arm.push(box('#977151', 0.027, 0.09 + j * 0.03, 0.005, 0.057, 0.005, 0.004));
    sails.push(finish(arm).rotateZ((i * TAU) / 4));
  }
  const wheel = model(sails, mat);
  wheel.position.set(x + 0.109 * Math.sin(yaw), y + 0.298, z + 0.109 * Math.cos(yaw));
  wheel.rotation.order = 'YXZ';
  wheel.rotation.y = yaw;
  group.add(wheel);
  const speed = 0.63 + rand() * 0.42;
  return (t) => {
    wheel.rotation.z = t * speed;
  };
}

export function furnace(parts, x, y, z) {
  parts.push(
    column('#7e4636', x, y + 0.084, z, 0.103, 0.145, 0.18, 20),
    column('#8f533e', x, y + 0.205, z, 0.042, 0.109, 0.071, 20),
    column('#67362a', x, y + 0.29, z, 0.028, 0.042, 0.15, 16),
    column(dark, x, y + 0.36, z, 0.036, 0.036, 0.016, 16),
    box(dark, x, y + 0.057, z + 0.128, 0.099, 0.117, 0.038),
    box('#ff8827', x, y + 0.036, z + 0.148, 0.064, 0.053, 0.012),
  );
  for (let j = 0; j < 4; j++)
    parts.push(column('#af7050', x, y + 0.041 + j * 0.04, z, 0.14 - j * 0.009, 0.14 - j * 0.009, 0.009, 20));
  for (let j = 0; j < 12; j++)
    parts.push(
      box('#ad5234', x + 0.15 + (j % 3) * 0.057, y + 0.015 + Math.floor(j / 3) * 0.028, z, 0.055, 0.025, 0.08),
    );
}

export function pier(parts, dock, ends, rand) {
  const { x, z, ang } = dock;
  for (let j = -4; j <= 4; j++) {
    parts.push(
      box(j % 2 ? '#936742' : '#ab8055', j * 0.048, 0, 0, 0.046, 0.04, 0.45)
        .rotateY(-ang)
        .translate(x, 0.191, z),
    );
  }
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      const dx = x + 0.202 * (a * Math.cos(ang) - b * Math.sin(ang)),
        dz = z + 0.202 * (a * Math.sin(ang) + b * Math.cos(ang));
      parts.push(
        column(oak, dx, 0.109, dz, 0.022, 0.028, 0.34),
        column('#d8b77e', dx, 0.249, dz, 0.025, 0.026, 0.019),
      );
    }
  for (const v of ends) {
    const dx = v.x - x,
      dz = v.y - z,
      yaw = -Math.atan2(dz, dx);
    for (let j = 4; j < 18; j++) {
      const t = j / 20,
        xx = x + dx * t,
        zz = z + dz * t;
      parts.push(
        box(rand() > 0.5 ? '#a78259' : '#92663e', 0, 0, 0, 0.051, 0.024, 0.135)
          .rotateY(yaw)
          .translate(xx, 0.21 + 0.064 * t, zz),
      );
      if (j % 4 === 0)
        for (const side of [-1, 1])
          parts.push(
            column(oak, 0, 0.125, side * 0.065, 0.011, 0.015, 0.34)
              .rotateY(yaw)
              .translate(xx, 0, zz),
          );
    }
    parts.push(beam(oak, [x, 0.17, z], [v.x, 0.242, v.y], 0.03));
  }
}
