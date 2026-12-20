import * as THREE from 'three';
import { TAU, round, box, beam, column, model, finish, paint, makeRand, weather } from './geo.js';

// Rings trace the hem, waist, shoulders and hood. The cloak pools behind
// the feet and the folds narrow towards the top of the garment.
function drape(rings, color, seed) {
  const g = new THREE.BufferGeometry();
  const points = [],
    faces = [];
  const count = 48;
  rings.forEach(([y, width, depth, back, pleat], j) => {
    for (let i = 0; i < count; i++) {
      const a = (TAU * i) / count,
        f = 1 + pleat * (Math.sin(9 * a + y * 7) + 0.44 * Math.cos(5 * a));
      points.push(Math.sin(a) * width * f, y + 0.004 * Math.sin(4 * a), Math.cos(a) * depth * f - back);
      if (j) {
        const p = j * count + i,
          q = j * count + ((i + 1) % count);
        faces.push(p - count, q - count, p, p, q - count, q);
      }
    }
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return paint(g, color, 0.068, makeRand(seed));
}

export function robber(atlas) {
  const root = new THREE.Group();
  const brass = '#dfa454',
    leather = '#5f3723',
    scarf = '#a62d26',
    cloth = '#302537';
  const parts = [
    drape(
      [
        [-0.019, 0.141, 0.147, 0.039, 0.137],
        [0.033, 0.124, 0.12, 0.036, 0.129],
        [0.156, 0.079, 0.078, 0.019, 0.1],
        [0.22, 0.058, 0.055, 0, 0.042],
        [0.31, 0.091, 0.065, 0, 0.036],
        [0.35, 0.062, 0.049, 0, 0.03],
      ],
      cloth,
      71,
    ),
    drape(
      [
        [0.273, 0.106, 0.083, 0, 0.047],
        [0.315, 0.109, 0.084, 0, 0.063],
        [0.361, 0.065, 0.057, 0, 0.036],
        [0.369, 0.034, 0.047, 0, 0.03],
      ],
      scarf,
      21,
    ),
    drape(
      [
        [0.325, 0.078, 0.084, 0, 0.046],
        [0.38, 0.081, 0.091, 0.009, 0.035],
        [0.438, 0.062, 0.078, 0.013, 0.03],
        [0.481, 0.025, 0.038, 0.034, 0.024],
        [0.494, 0.001, 0.001, 0.069, 0],
      ],
      '#211f2f',
      4,
    ),
    round('#100f16', 0, 0.39, 0.063, 0.055, 0.061, 0.033, 18),
    column(leather, 0, 0.206, -0.004, 0.065, 0.074, 0.031, 24),
    box(brass, 0, 0.207, 0.066, 0.04, 0.024, 0.009),
    box(leather, 0, 0.207, 0.072, 0.025, 0.013, 0.006),
    round(brass, 0, 0.302, 0.091, 0.017, 0.017, 0.008),
    beam('#613520', [0.128, -0.016, 0.062], [0.139, 0.455, 0.086], 0.009, 0.012, 10),
    column(brass, 0.139, 0.425, 0.086, 0.026, 0.012, 0.031, 8),
    column(brass, 0.14, 0.507, 0.089, 0.004, 0.03, 0.028, 8),
    beam(leather, [-0.072, 0.25, 0.039], [-0.036, 0.113, 0.116], 0.017, 0.008),
    beam(brass, [-0.084, 0.206, 0.094], [-0.027, 0.216, 0.071], 0.007),
  ];
  const fire = [round('#ffb323', 0.14, 0.465, 0.089, 0.018, 0.031, 0.018)];
  for (const side of [-1, 1]) {
    const hand = side === 1 ? [0.134, 0.258, 0.081] : [-0.067, 0.239, 0.061];
    const elbow = [side * 0.112, 0.229, 0.018];
    parts.push(
      beam(cloth, [side * 0.068, 0.301, 0], elbow, 0.04, 0.027, 10),
      beam(leather, elbow, hand, 0.029, 0.022, 10),
      round('#392729', ...hand, 0.023, 0.02, 0.023),
      beam(brass, [0.14 + side * 0.019, 0.436, 0.09], [0.14 + side * 0.019, 0.495, 0.09], 0.003),
      beam(brass, [0, 0.3, 0.091], [side * 0.081, 0.322, 0.051], 0.003),
    );
    fire.push(
      round('#ff5f19', 0, 0, 0, 0.012, 0.005, 0.005)
        .rotateZ(0.19 * side)
        .translate(side * 0.02, 0.396, 0.094),
    );
  }
  const fabric = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.83,
  });
  weather(fabric, atlas);
  root.add(model(parts, fabric));
  root.add(
    new THREE.Mesh(
      // The beacon remains legible even when the figure stands among trees.
      finish(fire),
      new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(4, 2.7, 1.6) }),
    ),
  );
  const glow = new THREE.PointLight('#ff6a28', 0.14, 0.72);
  glow.position.set(0.14, 0.466, 0.134);
  root.userData.beacon = glow;
  root.add(glow);
  root.visible = false;
  return root;
}
