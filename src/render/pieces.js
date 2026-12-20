import * as THREE from 'three';
import { TAU, box, column, beam, paint, finish, makeRand, model, pennant } from './geo.js';
import { barrel, crate } from './cargo.js';

const oak = '#66432b',
  stone = '#deca9e',
  dark = '#332928';

function standard(parts, x, y, z, team) {
  parts.push(
    column(oak, x, y + 0.11, z, 0.005, 0.007, 0.23),
    column('#f2c369', x, y + 0.23, z, 0.011, 0.011, 0.018),
  );
  parts.push(pennant(team, 0.18, 0.112).translate(x, y + 0.176, z));
}

// Match the twin inset courses to the owner's kerbs. Keep the centre stones pale.
export function highway(team) {
  const rand = makeRand(146),
    parts = [];
  // A dark stone footing separates the colored kerbs from bright terrain.
  parts.push(box('#544538', 0, 0.005, 0, 1, 0.018, 0.244));
  // Distance from the centre and stone width, mirrored on either side.
  const rows = [[0, 0.0235], [0.025, 0.0235], [0.055, 0.033], [0.082, 0.018]];
  for (let i = 0; i < 24; i++) {
    const x = (i + 0.5) / 24 - 0.5;
    for (let j = -3; j <= 3; j++) {
      const row = Math.abs(j);
      const track = row === 2;
      const [offset, width] = rows[row];
      const z = Math.sign(j) * offset;
      const tone = new THREE.Color(track ? team : '#c4ad8c').multiplyScalar(
        track ? 0.92 + 0.32 * rand() : 0.68 + 0.57 * rand(),
      );
      const stagger = (j % 2) * 0.013;
      parts.push(
        box(tone, x + stagger, 0.014 - (track ? 0.002 : 0) + rand() * 0.003, z, 0.0395, 0.017, width),
      );
    }
    if (i > 0 && i < 23)
      for (const side of [-1, 1]) parts.push(box(team, x, 0.017, side * 0.105, 0.04, 0.026, 0.028));
  }
  for (const side of [-1, 1]) parts.push(column('#a3896a', side * 0.5, 0.013, 0, 0.111, 0.121, 0.019, 20));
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
    box('#aa6d4f', 0.053, 0.222, 0.035, 0.032, 0.112, 0.032),
    box(dark, 0.053, 0.278, 0.035, 0.04, 0.012, 0.04),
    box(oak, 0, 0.107, 0.09, 0.056, 0.012, 0.012),
    box('#9b6843', 0, 0.052, 0.091, 0.031, 0.096, 0.006),
    box('#ebbd67', 0.01, 0.075, 0.095, 0.005, 0.005, 0.005),
    box(dark, 0, 0.257, 0, 0.016, 0.014, 0.219),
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
      beam(oak, [-0.068, 0.15, 0.094 * sign], [0, 0.209, 0.094 * sign], 0.005),
      beam(oak, [0.068, 0.15, 0.094 * sign], [0, 0.209, 0.094 * sign], 0.005),
      box(dark, sign * 0.048, 0.102, -0.085, 0.036, 0.059, 0.007),
      box('#ffd17b', sign * 0.048, 0.102, -0.09, 0.025, 0.041, 0.005),
    );
    for (let j = 0; j < 6; j++) {
      const tint = new THREE.Color(team).multiplyScalar(0.93 + (j % 2) * 0.24);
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
  const r = city ? 0.296 : 0.228;
  const courtyard = r - (city ? 0.04 : 0.036);
  // Pale stone keeps the black band visible beside forest and cliff shadows.
  const footing = new THREE.Color(team).getHSL({}).l < 0.05 ? stone : '#493c32';
  const parts = [
    column(footing, 0, 0.017, 0, r + 0.009, r + 0.019, 0.04, 32),
    column(team, 0, 0.04, 0, r, r, 0.03, 32),
    column('#b29c7c', 0, 0.056, 0, courtyard, courtyard, 0.012, 32),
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
        column('#af9670', x, H * 0.53, z, radius * 0.96, radius * 0.99, 0.009, 16),
        column(team, x, H * 0.53 + 0.023, z, radius * 0.96, radius * 0.98, 0.035, 16),
        column(oak, x, H + 0.009, z, radius * 1.13, radius * 1.09, 0.014, 16),
        column('#e7be70', x, H + 0.152, z, 0.005, 0.009, 0.026),
      );
      for (let j = 0; j < 7; j++) {
        const tiles = new THREE.Color(team).multiplyScalar(0.84 + j * 0.06);
        const width = (radius * 1.3) / 7;
        parts.push(
          column(tiles, x, H + 0.024 + j * 0.021, z, width * (6 - j), width * (7.38 - j), 0.024, 16),
        );
      }
      for (let j = 0; j < 8; j++) {
        const a = (j * TAU) / 8;
        parts.push(
          box(stone, 0, H - 0.031, radius * 0.977, 0.016, 0.032, 0.016)
            .rotateY(a + 0.3927)
            .translate(x, 0, z),
          box('#907350', 0, H - 0.091, radius * 0.92, 0.024, 0.007, 0.012)
            .rotateY(a)
            .translate(x, 0, z),
          box(dark, 0, 0.144, radius * 0.951, 0.011, 0.033, 0.007)
            .rotateY(a)
            .translate(x, 0, z),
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
    parts.push(house(-0.136, 0, 0.76, team, Math.PI / 2), house(0.074, 0.129, 0.67, team, 0.52));
    // Canvas-covered market on the third side, outside the through lanes.
    const stall = [crate(0.048).translate(0.022, 0.062, 0), barrel(0.056).translate(-0.03, 0.062, 0)];
    for (const side of [-1, 1]) {
      stall.push(column(oak, side * 0.051, 0.101, 0, 0.004, 0.005, 0.1, 6));
    }
    for (let i = -3; i <= 3; i++) {
      stall.push(box(i % 2 ? team : '#fff0cf', i * 0.018, 0.147, 0, 0.018, 0.01, 0.096).rotateX(0.13));
    }
    parts.push(finish(stall).rotateY(-0.52).translate(0.077, 0, -0.134));
    standard(parts, -0.136, 0.164, 0, team);
  }
  return finish(parts);
}

export function mill(group, parts, x, y, z, rand, mat) {
  const yaw = (rand() - 0.5) * 1.5;
  parts.push(
    column(stone, x, y + 0.157, z, 0.062, 0.102, 0.35, 20),
    column('#ce602f', x, y + 0.382, z, 0.009, 0.086, 0.121, 20),
    column('#dca354', x, y + 0.449, z, 0.005, 0.014, 0.043),
    column('#9c7652', x, y + 0.024, z, 0.101, 0.111, 0.047, 20),
    column('#99623b', x, y + 0.148, z, 0.119, 0.119, 0.009, 24),
    box(dark, x, y + 0.054, z + 0.098, 0.049, 0.102, 0.008),
    box(oak, x, y + 0.045, z + 0.104, 0.034, 0.09, 0.006),
    barrel(0.066).translate(x - 0.105, y, z + 0.065),
    crate(0.055).translate(x + 0.083, y, z + 0.096),
    column(oak, x, y + 0.32, z, 0.081, 0.081, 0.02, 20),
    column(oak, x, y + 0.148, z, 0.092, 0.092, 0.013, 20),
  );
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    const rail = [
      beam(oak, [0, 0.113, 0.089], [0, 0.147, 0.115], 0.005),
      box(oak, 0, 0.17, 0.115, 0.006, 0.046, 0.006),
      box('#b1824b', 0, 0.193, 0.11, 0.092, 0.006, 0.006),
      box('#bc8755', 0, 0.189, 0.082, 0.029, 0.005, 0.014),
    ];
    parts.push(finish(rail).rotateY(a).translate(x, y, z));
    parts.push(
      box(dark, 0, 0.216, 0.079, 0.021, 0.04, 0.008)
        .rotateY((i * TAU) / 8)
        .translate(x, y, z),
    );
  }
  const sails = [
    column(oak, 0, 0, 0, 0.024, 0.024, 0.103).rotateX(Math.PI / 2),
    column('#e6af58', 0, 0.052, 0, 0.013, 0.019, 0.011).rotateX(Math.PI / 2),
  ];
  for (let i = 0; i < 4; i++) {
    const arm = [
      box(oak, 0, 0.136, 0, 0.011, 0.273, 0.012),
      box('#ffedc0', 0.028, 0.179, 0, 0.048, 0.183, 0.006),
    ];
    for (let j = 0; j < 7; j++) arm.push(box('#977151', 0.027, 0.09 + j * 0.03, 0.005, 0.057, 0.005, 0.004));
    sails.push(finish(arm).rotateZ((i * TAU) / 4));
  }
  const wheel = model(sails, mat);
  wheel.position.set(x + 0.139 * Math.sin(yaw), y + 0.298, z + 0.139 * Math.cos(yaw));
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
    column('#b55631', x, y + 0.351, z, 0.042, 0.042, 0.011, 16),
    column('#492c26', x, y + 0.261, z, 0.042, 0.043, 0.011, 16),
    column('#362322', x, y + 0.31, z, 0.038, 0.038, 0.009, 16),
    column('#ff942e', x, y + 0.369, z, 0.022, 0.022, 0.004, 16),
    box(dark, x, y + 0.057, z + 0.128, 0.099, 0.117, 0.038),
    box('#ff8827', x, y + 0.036, z + 0.148, 0.064, 0.053, 0.012),
  );
  for (let j = 0; j <= 8; j++) {
    const a = (j * Math.PI) / 8;
    parts.push(
      box('#e09a5b', 0, 0.055, 0, 0.019, 0.018, 0.039)
        .rotateZ(a)
        .translate(x, y + 0.08, z + 0.126),
    );
  }
  for (let j = 0; j < 8; j++) {
    const brace = beam('#4d3731', [0, 0.031, 0.143], [0, 0.18, 0.102], 0.005);
    parts.push(brace.rotateY(((j + 0.5) * TAU) / 8).translate(x, y, z));
  }
  for (let j = 0; j < 4; j++)
    parts.push(column('#af7050', x, y + 0.041 + j * 0.04, z, 0.14 - j * 0.009, 0.14 - j * 0.009, 0.009, 20));
  for (let j = 0; j < 12; j++)
    parts.push(
      box(
        '#ad5234',
        x + 0.15 + (j % 3) * 0.057,
        y + 0.015 + Math.floor(j / 3) * 0.028,
        z,
        0.055,
        0.025,
        0.08,
      ),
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
      if (j % 4 === 0) {
        for (const side of [-1, 1]) {
          const top = 0.305 + t * 0.057;
          parts.push(
            column(oak, 0, top / 2 - 0.02, side * 0.065, 0.011, 0.015, top + 0.04)
              .rotateY(yaw)
              .translate(xx, 0, zz),
            column('#dbb77d', 0, top - 0.012, side * 0.065, 0.013, 0.013, 0.012, 8)
              .rotateY(yaw)
              .translate(xx, 0, zz),
          );
          if (j === 16) continue;
          const rope = [];
          for (let k = 0; k <= 5; k++) {
            const f = k / 5;
            rope.push(
              new THREE.Vector3(
                0.202 * f,
                top - 0.012 + 0.011 * f - 0.023 * Math.sin(Math.PI * f),
                side * 0.065,
              ),
            );
          }
          const cable = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rope), 6, 0.0034, 4);
          parts.push(paint(cable, '#c49b63').rotateY(yaw).translate(xx, 0, zz));
        }
      }
    }
    parts.push(beam(oak, [x, 0.17, z], [v.x, 0.242, v.y], 0.03));
  }
}
