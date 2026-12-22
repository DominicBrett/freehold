import * as THREE from 'three';
import { TAU, box, beam, column, finish, model, paint, round } from './geo.js';
import { barrel, crate } from './cargo.js';
import { quadruped } from './animals.js';
import { YULE, dressUp, elfHat, santaHat, shared } from './jumpers.js';

const hide = '#633621',
  iron = '#332628',
  brass = '#dfa95a',
  skin = '#cc8e60',
  trousers = '#413934',
  scarf = '#edca78';

// Local origin at the hips. The driver's hands use the same local position
// as the reins, including when the bench pitches on uneven paving.
const grip = [0.04, 0.032, 0.017];
const everyday = {
  driver: { shirt: '#355873', sleeve: '#355873', scarf, hair: iron, beard: hide },
  drover: { shirt: '#9f3625', sleeve: '#a13522', scarf, hair: iron, beard: hide },
};
// Father Christmas takes the reins and an elf brings up the herd.
const festive = {
  driver: { shirt: YULE.red, sleeve: YULE.red, scarf: YULE.snow, hair: YULE.snow, beard: YULE.snow, fur: YULE.snow, mitten: YULE.coal, hat: santaHat },
  drover: { shirt: YULE.green, sleeve: YULE.green, scarf: YULE.red, hair: iron, beard: hide, fur: YULE.red, mitten: YULE.red, hat: elfHat },
};

function figure(seated, { shirt, scarf, hair, beard, fur, hat }) {
  const parts = [
    column(shirt, 0, 0.026, 0, 0.017, 0.014, 0.051).scale(0.74, 1, 1),
    round(shirt, 0, 0.046, 0, 0.013, 0.011, 0.021),
    round(trousers, 0, 0, 0, 0.012, 0.01, 0.015),
    column(hide, 0, 0.008, 0, 0.015, 0.015, 0.005).scale(0.81, 1, 1),
    box(brass, 0.012, 0.008, 0, 0.002, 0.004, 0.006),
    column(skin, 0, 0.055, 0, 0.007, 0.008, 0.015),
    column(scarf, 0, 0.052, 0, 0.009, 0.016, 0.007),
    ...(fur === scarf ? [] : [beam(scarf, [0.012, 0.052, 0], [0.01, 0.029, 0.011], 0.005, 0.002)]),
    round(skin, 0.003, 0.067, 0, 0.011, 0.014, 0.011, 14),
    round(hair, -0.004, 0.07, 0, 0.011, 0.013, 0.012),
    round(skin, 0.0135, 0.066, 0, 0.003, 0.003, 0.003),
    round(beard, 0.007, 0.059, 0, 0.008, 0.006, 0.009),
  ];
  if (hat) {
    parts.push(
      hat(-0.001, 0.076, 0.6),
      column(YULE.coal, 0, 0.0125, 0, 0.0168, 0.0174, 0.0052, 18).scale(0.79, 1, 1),
      box(brass, 0.0136, 0.0125, 0, 0.0018, 0.0062, 0.0074),
      // One even band of fur down the front of the coat.
      box(fur, 0.0117, 0.029, 0, 0.0034, 0.032, 0.0058),
    );
    // A fur hem below the belt.
    for (let i = 0; i < 22; i++) {
      const a = (i * TAU) / 22;
      parts.push(round(fur, 0.0132 * Math.cos(a), 0.0014 + 0.0006 * Math.sin(i * 5), 0.017 * Math.sin(a), 0.0029, 0.0029, 0.0029, 6));
    }
    if (beard === YULE.snow) parts.push(round(beard, 0.0088, 0.0545, 0, 0.0082, 0.0098, 0.0086, 12));
  } else
    parts.push(
      column('#ab6e36', 0, 0.077, 0, 0.024, 0.025, 0.002, 24),
      column('#d9a657', 0, 0.082, 0, 0.012, 0.014, 0.011, 18),
      column(hide, 0, 0.08, 0, 0.014, 0.014, 0.003, 18),
    );
  for (const k of [-1, 1]) {
    parts.push(
      round(iron, 0.012, 0.069, k * 0.005, 0.0015, 0.0015, 0.0015, 6),
      round(skin, 0, 0.067, k * 0.011, 0.003, 0.004, 0.002, 8),
    );
    if (seated)
      parts.push(
        beam(trousers, [0, 0, 0.009 * k], [0.036, -0.005, 0.013 * k], 0.009, 0.007),
        beam(iron, [0.036, -0.005, 0.013 * k], [0.039, -0.041, 0.013 * k], 0.007, 0.005),
        round(iron, 0.045, -0.041, 0.013 * k, 0.011, 0.005, 0.006),
      );
  }
  return finish(parts);
}

// One arm from shoulder to hand. A festive sleeve is long, with a fur cuff.
function reach({ sleeve, fur, mitten }, elbow, wrist, [r0, r1, r2, r3], palm) {
  return finish([
    beam(sleeve, [0, 0, 0], elbow, r0, r1),
    beam(fur ? sleeve : skin, elbow, wrist, fur ? r1 : r2, fur ? r1 * 0.92 : r3),
    round(mitten ?? skin, ...wrist, ...palm),
    ...(fur ? [round(fur, ...elbow.map((v, i) => v + (wrist[i] - v) * 0.78), r1 * 1.12, r1 * 1.05, r1 * 1.12, 9)] : []),
  ]);
}

// Clothes are part of each limb, so change the whole limb. Both versions share
// one skeleton and cost no extra draw calls.
function costume(mat) {
  const pieces = [];
  return {
    part(key, role, cut) {
      const mesh = model(cut(everyday[role]), mat), plain = mesh.geometry;
      pieces.push((on) => { mesh.geometry = on ? shared(key, () => cut(festive[role])) : plain; });
      return mesh;
    },
    wear: (on) => pieces.forEach((change) => change(on)),
  };
}

function drover(mat) {
  const root = new THREE.Group(), { part, wear } = costume(mat);
  const torso = part('drover', 'drover', (look) => finish(
    [
      figure(false, look),
      box('#635537', -0.017, 0.025, 0, 0.019, 0.031, 0.032),
      beam('#e3c59b', [-0.018, 0.046, -0.021], [-0.018, 0.046, 0.021], 0.007),
      ...[-1, 1].map((k) => beam(hide, [-0.018, 0.046, k * 0.012], [0.011, 0.031, k * 0.012], 0.0025)),
    ],
  ));
  const arm = part('drover left', 'drover', (look) =>
    reach(look, [0, -0.026, -0.005], [0.01, -0.05, -0.005], [0.007, 0.005, 0.005, 0.0038], [0.0045, 0.006, 0.0045]));
  arm.position.set(0, 0.045, -0.018);
  const right = part('drover right', 'drover', (look) =>
    reach(look, [0.006, -0.025, 0.006], [0.031, -0.016, 0.011], [0.007, 0.0055, 0.005, 0.004], [0.005, 0.006, 0.005]));
  right.position.set(0, 0.045, 0.018);
  const staff = model(
    [
      beam(hide, [0, -0.103, 0], [0, 0.062, 0], 0.002, 0.0023),
      paint(new THREE.TorusGeometry(0.008, 0.0023, 6, 14, Math.PI), hide).translate(-0.008, 0.062, 0),
      beam(iron, [0, -0.103, 0], [0, -0.095, 0], 0.0021),
    ],
    mat,
  );
  staff.position.set(0.031, -0.016, 0.011);
  right.add(staff);
  torso.add(arm, right);
  root.add(torso);
  const legs = [-1, 1].map((side) => {
    const thigh = model(
      [
        beam(trousers, [0, 0, 0], [0, -0.038, 0], 0.009, 0.0067),
        round(trousers, 0, -0.038, 0, 0.0067, 0.007, 0.0065),
      ],
      mat,
    );
    const shin = model(
      [
        beam(hide, [0, 0, 0], [0, -0.038, 0], 0.0066, 0.0046),
        column('#4c2a23', 0, -0.005, 0, 0.007, 0.007, 0.005),
        round(iron, 0.005, -0.038, 0, 0.011, 0.005, 0.006),
      ],
      mat,
    );
    shin.position.y = -0.038;
    thigh.add(shin);
    thigh.position.z = side * 0.008;
    root.add(thigh);
    return { thigh, shin };
  });
  const stride = 0.128;
  return {
    root,
    stride,
    wear,
    pose(step, gait, graze, { cheer, wave }) {
      const hip = 0.075 - 0.0024 * Math.cos(2 * step);
      legs.forEach(({ thigh, shin }, i) => {
        const phase = step / TAU + i * 0.5;
        const u = phase - Math.floor(phase);
        const swing = Math.max(0, (u - 0.56) / 0.44);
        const dx = stride * 0.56 * (swing ? -0.5 * Math.cos(Math.PI * swing) : 0.5 - u / 0.56);
        const dy = hip - 0.005 - 0.014 * Math.sin(Math.PI * swing);
        const bend = Math.acos(Math.min(1, Math.hypot(dx, dy) / 0.076));
        thigh.position.y = hip;
        thigh.rotation.z = Math.atan2(dx, dy) + bend;
        shin.rotation.z = -2 * bend;
      });
      const swing = Math.cos(step - 0.24);
      torso.position.y = hip;
      torso.rotation.set(0.033 * Math.sin(step), 0.105 * swing, -0.067);
      arm.rotation.z = -0.51 * swing;
      right.rotation.z = 0.21 * swing;
      staff.rotation.z = 0.035 - right.rotation.z + 0.29 * swing;
      if (cheer != null) {
        const beat = cheer * 6.8;
        torso.rotation.set(0.14 * Math.sin(beat), 0.39 * Math.sin(beat / 2), 0.1);
        arm.rotation.set(0.47, 0, 2.59 + 0.43 * Math.sin(beat));
        right.rotation.z = 1.16 + 0.24 * Math.sin(beat);
        staff.rotation.z = -right.rotation.z + 0.27 * Math.cos(beat);
        torso.position.y += 0.012 * Math.max(0, Math.sin(beat));
        return;
      }
      arm.rotation.x = 0;
      if (!wave) return;
      // Turn to whoever called and lift the free hand, without missing a step.
      torso.rotation.y += wave.turn * wave.lift;
      arm.rotation.x = (0.24 * wave.swing - 0.5) * wave.lift;
      arm.rotation.z += (2.8 - arm.rotation.z) * wave.lift;
    },
  };
}

function wheel(mat, side, radius) {
  const parts = [
    paint(new THREE.TorusGeometry(radius - 0.0019, 0.0019, 7, 32), iron),
    paint(new THREE.TorusGeometry(radius - 0.0046, 0.0028, 7, 32), '#ad7139'),
    beam(hide, [0, 0, -0.008], [0, 0, 0.008], 0.0075),
    round(brass, 0, 0, side * 0.008, 0.004, 0.004, 0.002),
  ];
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12,
      r = radius - 0.004;
    parts.push(beam('#d49957', [0, 0, 0], [r * Math.cos(a), r * Math.sin(a), 0], 0.0022, 0.00145));
  }
  const w = model(parts, mat);
  w.position.z = side * 0.061;
  return w;
}

function wagon(mat) {
  const root = new THREE.Group(), { part, wear } = costume(mat);
  const parts = [
    box('#985a30', 0.061, 0.079, 0, 0.046, 0.007, 0.1),
    box('#5c3723', 0.042, 0.088, 0, 0.005, 0.026, 0.099),
    crate(0.046).translate(-0.066, 0.054, 0.019),
    barrel(0.058).translate(-0.007, 0.054, 0.019),
    barrel(0.05).translate(-0.016, 0.054, -0.024),
    round('#e8cd9b', -0.067, 0.083, -0.023, 0.023, 0.032, 0.02),
    column('#d2b888', -0.067, 0.116, -0.023, 0.009, 0.005, 0.012),
    column(hide, -0.067, 0.111, -0.023, 0.007, 0.007, 0.004),
  ];
  for (let i = -2; i <= 2; i++) parts.push(box('#c38345', -0.005, 0.051, 0.019 * i, 0.181, 0.006, 0.018));
  for (const side of [-1, 1]) {
    parts.push(
      box(hide, 0, 0.045, side * 0.033, 0.181, 0.009, 0.009),
      box(hide, 0.059, 0.067, side * 0.037, 0.031, 0.027, 0.007),
    );
    for (let i = 0; i < 3; i++) {
      parts.push(
        box(i % 2 ? '#b47439' : '#d59954', -0.027, 0.06 + i * 0.011, side * 0.047, 0.14, 0.008, 0.004),
        box('#b37942', -0.095, 0.06 + i * 0.011, 0, 0.004, 0.008, 0.093),
      );
    }
    for (const x of [-0.092, -0.026, 0.038]) {
      parts.push(
        box(hide, x, 0.069, side * 0.049, 0.005, 0.044, 0.004),
        round(iron, x, 0.083, side * 0.051, 0.0019, 0.0019, 0.0014),
      );
    }
    for (const x of [-0.072, -0.055])
      parts.push(
        beam('#956032', [x, 0.059, side * 0.049], [x, 0.103, side * 0.036], 0.0016),
        beam('#956032', [x, 0.103, side * 0.036], [x, 0.107, 0], 0.0016),
      );
  }
  const bed = model(parts, mat),
    driver = part('driver', 'driver', (look) => figure(true, look));
  driver.position.set(0.06, 0.09, 0);
  const arms = [-1, 1].map(k => {
    const arm = part('driver ' + k, 'driver', (look) =>
      reach(look, [0.013, -0.023, 0.005 * k], [grip[0], grip[1] - 0.045, 0], [0.0075, 0.0058, 0.005, 0.004], [0.005, 0.005, 0.005]));
    arm.position.set(0, 0.045, 0.017 * k);
    driver.add(arm);
    return arm;
  });
  bed.add(driver);
  root.add(bed);
  const axles = [-0.063, 0.064].map((x) => {
    const radius = x < 0 ? 0.044 : 0.036;
    const axle = model(beam(iron, [0, 0, -0.061], [0, 0, 0.061], 0.004), mat);
    axle.position.set(x, radius, 0);
    const wheels = [-1, 1].map((k) => wheel(mat, k, radius));
    axle.add(...wheels);
    root.add(axle);
    return { axle, wheels, radius };
  });
  return {
    root,
    bed,
    driver,
    wear,
    pose(distance, steering, cheer, wave) {
      for (const { wheels, radius } of axles) for (const w of wheels) w.rotation.z = -distance / radius;
      axles[1].axle.rotation.y = steering;
      bed.rotation.x = 0.014 * Math.sin(distance * 54);
      bed.position.y = 0.0013 * Math.sin(distance * 92);
      driver.rotation.z = -0.09 + 0.037 * Math.sin(distance * 34);
      driver.rotation.y = 0.57 * steering + 0.065 * Math.sin(distance * 8);
      driver.rotation.x = arms[0].rotation.x = arms[0].rotation.z = 0;
      if (cheer != null) {
        driver.rotation.x = 0.18 * Math.sin(cheer * 6);
        driver.rotation.z = 0.16 + 0.11 * Math.cos(cheer * 6);
        arms[0].rotation.z = 1.85 + 0.41 * Math.sin(cheer * 9);
      } else if (wave) {
        // The reins stay in the other hand.
        driver.rotation.y += wave.turn * wave.lift;
        arms[0].rotation.x = (0.24 * wave.swing - 0.5) * wave.lift;
        arms[0].rotation.z = 2.35 * wave.lift;
      }
    },
  };
}

// Recompute the leather reins and shafts in convoy space on bends and slopes.
function reins(root, mat, horse, wagon) {
  const axis = new THREE.Vector3(0, 1, 0);
  const cord = column(iron, 0, 0.5, 0, 0.00135, 0.00135, 1, 6);
  const shaft = column(hide, 0, 0.5, 0, 0.0026, 0.004, 1, 8);
  const lines = [-1, 1].map((side) => {
    const pieces = [model(cord, mat), model(cord, mat), model(shaft, mat)];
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
    for (const node of [horse.root, horse.body, horse.head, wagon.root, wagon.bed, wagon.driver])
      node.updateMatrix();
    for (const { side, pieces } of lines) {
      const [back, front, pole] = pieces;
      front.visible = back.visible = pole.visible = horse.root.visible && wagon.root.visible;
      if (!front.visible) continue;
      hand
        .set(grip[0], grip[1], (wagon.driver.children[0].rotation.z ? 1 : side) * grip[2])
        .applyMatrix4(wagon.driver.matrix)
        .applyMatrix4(wagon.bed.matrix)
        .applyMatrix4(wagon.root.matrix);
      bit
        .set(0.074, 0.038, side * 0.015)
        .applyMatrix4(horse.head.matrix)
        .applyMatrix4(horse.body.matrix)
        .applyMatrix4(horse.root.matrix);
      middle.lerpVectors(hand, bit, 0.54);
      middle.y -= 0.013;
      middle.x += 0.024 * side * Math.sin(wagon.root.rotation.y);
      middle.z += 0.024 * side * Math.cos(wagon.root.rotation.y);
      span(back, hand, middle);
      span(front, middle, bit);
      hand
        .set(0.06, 0.052, side * 0.044)
        .applyMatrix4(wagon.bed.matrix)
        .applyMatrix4(wagon.root.matrix);
      bit
        .set(0.048, -0.009, side * 0.036)
        .applyMatrix4(horse.body.matrix)
        .applyMatrix4(horse.root.matrix);
      span(pole, hand, bit);
    }
  };
}

export function caravan(mat, cart) {
  const members = cart
    ? [
        { ...quadruped('horse', mat, '#8c4228'), kind: 'horse', offset: 0, size: 0.94 },
        { ...wagon(mat), kind: 'driver', offset: 0.256, hitch: true },
      ]
    : [
        { ...quadruped('cattle', mat, '#83412b'), kind: 'cattle', offset: 0, side: 0.013, size: 0.93 },
        { ...quadruped('cattle', mat, '#45302b'), kind: 'cattle', offset: 0.255, side: -0.016, size: 0.82 },
        { ...quadruped('cattle', mat, '#bc703d'), kind: 'cattle', offset: 0.492, side: 0.011, size: 0.89 },
        { ...drover(mat), kind: 'drover', offset: 0.744, side: -0.018 },
      ];
  const root = new THREE.Group();
  root.add(...members.map((m) => m.root));
  // Outfits are made the first time that Christmas comes round.
  let outfits;
  const dress = (on) => {
    if (!outfits && !on) return;
    outfits ??= members.map((m, i) => m.wear ?? dressUp(m, cart ? 'horse' : 'cattle', cart || i === 1 ? 'elf' : 'santa', mat));
    for (const wear of outfits) wear(on);
  };
  return { root, members, dress, adjust: cart ? reins(root, mat, ...members) : null };
}
