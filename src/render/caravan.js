import * as THREE from 'three';
import { box, beam, column, finish, model, paint, round } from './geo.js';
import { barrel, crate } from './cargo.js';
import { quadruped } from './life.js';

const hide = '#633621',
  iron = '#332628',
  brass = '#dfa95a',
  skin = '#cc8e60';

// Both figures face +X. A seated teamster keeps both hands on the reins.
function figure(seated) {
  const shirt = seated ? '#355873' : '#9f3625';
  const parts = [
    column(shirt, 0, 0.027, 0, 0.025, 0.021, 0.064),
    round(shirt, 0, 0.052, 0, 0.022, 0.015, 0.032),
    column(hide, 0, 0.008, 0, 0.024, 0.024, 0.009),
    box(brass, 0.024, 0.008, 0, 0.003, 0.006, 0.009),
    column('#f0d995', 0, 0.061, 0, 0.014, 0.025, 0.009),
    round(skin, 0.003, 0.078, 0, 0.017, 0.021, 0.016),
    round(iron, -0.006, 0.082, 0, 0.016, 0.018, 0.017),
    round(skin, 0.019, 0.076, 0, 0.004, 0.005, 0.005),
    column('#ab6e36', 0, 0.092, 0, 0.034, 0.036, 0.004, 20),
    column('#d9a657', 0, 0.101, 0, 0.015, 0.021, 0.018, 16),
    column(hide, 0, 0.096, 0, 0.021, 0.021, 0.005, 16),
  ];
  for (const k of [-1, 1]) {
    parts.push(round(iron, 0.017, 0.08, k * 0.008, 0.002, 0.002, 0.002, 6));
    if (seated)
      parts.push(
        beam(shirt, [0, 0.05, 0.024 * k], [0.02, 0.026, 0.031 * k], 0.011, 0.008),
        beam(skin, [0.02, 0.026, 0.031 * k], [0.043, 0.035, 0.022 * k], 0.0065),
        beam('#45362f', [0, 0, 0.012 * k], [0.032, -0.005, 0.016 * k], 0.012),
        beam(iron, [0.032, -0.005, 0.016 * k], [0.038, -0.043, 0.016 * k], 0.009),
      );
  }
  return finish(parts);
}

function drover(mat) {
  const root = new THREE.Group();
  const torso = model(
    [
      figure(false),
      beam('#635537', [-0.026, 0.044, 0], [-0.026, 0.015, 0], 0.023),
      beam('#e3c59b', [-0.027, 0.052, -0.027], [-0.027, 0.052, 0.027], 0.011),
      beam('#a13522', [0, 0.052, 0.024], [0.012, 0.021, 0.033], 0.011, 0.009),
      beam(skin, [0.012, 0.021, 0.033], [0.044, 0.029, 0.041], 0.007),
      beam(hide, [0.032, -0.076, 0.042], [0.052, 0.117, 0.042], 0.0032),
      paint(new THREE.TorusGeometry(0.011, 0.003, 6, 12, Math.PI), hide).translate(0.041, 0.117, 0.042),
      round(skin, 0.044, 0.029, 0.041, 0.008, 0.009, 0.007),
    ],
    mat,
  );
  torso.position.y = 0.084;
  const arm = model(
    [
      beam('#a13522', [0, 0, 0], [0, -0.03, -0.008], 0.011, 0.008),
      beam(skin, [0, -0.03, -0.008], [0.012, -0.059, -0.008], 0.007, 0.0055),
      round(skin, 0.012, -0.059, -0.008, 0.006, 0.008, 0.006),
    ],
    mat,
  );
  arm.position.set(0, 0.05, -0.026);
  torso.add(arm);
  root.add(torso);
  const legs = [-1, 1].map((side) => {
    const leg = model(
      [
        beam('#403a37', [0, 0, 0], [0.004, -0.045, 0], 0.013, 0.009),
        beam(hide, [0.004, -0.044, 0], [0, -0.075, 0], 0.01, 0.008),
        round(iron, 0.007, -0.077, 0, 0.016, 0.007, 0.009),
      ],
      mat,
    );
    leg.position.set(0, 0.084, side * 0.012);
    root.add(leg);
    return leg;
  });
  return {
    root,
    pose(step) {
      const stride = Math.sin(step) * 0.42;
      legs[0].rotation.z = stride;
      legs[1].rotation.z = -stride;
      arm.rotation.z = -stride;
      torso.position.y = 0.084 + 0.004 * Math.cos(2 * step);
      torso.rotation.y = stride * 0.17;
    },
  };
}

function wagon(mat) {
  const root = new THREE.Group();
  const parts = [
    box(hide, 0, 0.057, 0, 0.224, 0.019, 0.124),
    box('#cf9251', 0, 0.071, 0, 0.218, 0.01, 0.122),
    box('#985a30', 0.087, 0.103, 0, 0.054, 0.015, 0.117),
    box('#5c3723', 0.067, 0.117, 0, 0.01, 0.04, 0.118),
    figure(true).translate(0.093, 0.113, 0),
    crate(0.065).translate(-0.069, 0.076, 0.017),
    crate(0.05, '#dca65e').translate(-0.068, 0.141, 0.015),
    barrel(0.077).translate(0.01, 0.076, 0.025),
    barrel(0.068).translate(0.012, 0.076, -0.031),
    round('#f1d69e', -0.071, 0.11, -0.039, 0.036, 0.039, 0.021),
    column(hide, -0.071, 0.145, -0.039, 0.011, 0.007, 0.012),
  ];
  const wheels = [];
  for (const k of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      parts.push(box(i % 2 ? '#b47439' : '#d59954', -0.025, 0.081 + i * 0.013, k * 0.06, 0.17, 0.011, 0.006));
    }
    for (const x of [-0.106, -0.025, 0.056]) parts.push(box(hide, x, 0.091, k * 0.064, 0.008, 0.062, 0.007));
    parts.push(beam(hide, [0.031, 0.067, k * 0.054], [0.279, 0.083, k * 0.048], 0.0055, 0.004));
    for (const x of [-0.075, 0.077]) {
      const spokes = [
        paint(new THREE.TorusGeometry(0.043, 0.005, 7, 24), iron),
        paint(new THREE.TorusGeometry(0.039, 0.004, 6, 24), '#b7803b'),
        beam(hide, [0, 0, -0.013], [0, 0, 0.013], 0.01),
        round(brass, 0, 0, k * 0.014, 0.006, 0.006, 0.003),
      ];
      for (let i = 0; i < 5; i++)
        spokes.push(box('#b7793f', 0, 0, 0, 0.078, 0.004, 0.005).rotateZ((i * Math.PI) / 5));
      const w = model(spokes, mat);
      w.position.set(x, 0.048, k * 0.075);
      root.add(w);
      wheels.push(w);
    }
  }
  root.add(model(parts, mat));
  return {
    root,
    pose(distance) {
      for (const w of wheels) w.rotation.z = -distance / 0.048;
      root.rotation.x = 0.013 * Math.sin(distance * 49);
    },
  };
}

// Recompute the leather traces in convoy space, keeping the driver's hands
// connected to the bridle while the cart swings wide behind the horse.
function reins(root, mat, horse, wagon) {
  const axis = new THREE.Vector3(0, 1, 0);
  const cord = column(iron, 0, 0.5, 0, 0.002, 0.002, 1, 6);
  const lines = [-1, 1].map((side) => {
    const pieces = [model(cord, mat), model(cord, mat)];
    root.add(...pieces);
    return { side, pieces };
  });
  const hand = new THREE.Vector3(),
    bit = new THREE.Vector3(),
    middle = new THREE.Vector3(),
    dir = new THREE.Vector3();
  function span(mesh, a, b) {
    mesh.position.copy(a);
    dir.subVectors(b, a);
    mesh.scale.y = dir.length();
    mesh.quaternion.setFromUnitVectors(axis, dir.normalize());
  }
  return () => {
    horse.root.updateMatrix();
    horse.head.updateMatrix();
    wagon.root.updateMatrix();
    for (const { side, pieces } of lines) {
      const [back, front] = pieces;
      front.visible = back.visible = horse.root.visible && wagon.root.visible;
      if (!front.visible) continue;
      hand.set(0.136, 0.148, side * 0.023).applyMatrix4(wagon.root.matrix);
      bit
        .set(0.071, 0.041, side * 0.022)
        .applyMatrix4(horse.head.matrix)
        .applyMatrix4(horse.root.matrix);
      middle.lerpVectors(hand, bit, 0.54);
      middle.y -= 0.013;
      middle.x += 0.023 * side * Math.sin(wagon.root.rotation.y);
      middle.z += 0.023 * side * Math.cos(wagon.root.rotation.y);
      span(back, hand, middle);
      span(front, middle, bit);
    }
  };
}

export function caravan(mat, cart) {
  const members = cart
    ? [
        { ...quadruped('horse', mat, '#8c4228'), offset: 0, stride: 34 },
        { ...wagon(mat), offset: 0.26, stride: 1, hitch: true },
      ]
    : [
        { ...quadruped('cattle', mat, '#83412b'), offset: 0, stride: 39, side: 0.018 },
        { ...quadruped('cattle', mat, '#45302b'), offset: 0.27, stride: 43, side: -0.017, size: 0.87 },
        { ...quadruped('cattle', mat, '#bc703d'), offset: 0.52, stride: 41, side: 0.012, size: 0.94 },
        { ...drover(mat), offset: 0.76, stride: 45, side: -0.024 },
      ];
  const root = new THREE.Group();
  root.add(...members.map((m) => m.root));
  return { root, members, adjust: cart ? reins(root, mat, ...members) : null };
}
