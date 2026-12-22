import * as THREE from 'three';
import { TAU, makeRand, smooth, round, model, paint, weather } from './geo.js';
import { barrel } from './cargo.js';

const { sin, cos, PI } = Math;
const V = THREE.Vector3;
const snap = 5.86;

// Ridged mantle, swept fins, bony eye sockets and two rows of light organs.
function mantle(skin) {
  const parts = [], lights = [];
  const dome = new THREE.SphereGeometry(1, 64, 42);
  const p = dome.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const rib = 1 + 0.048 * cos(12 * Math.atan2(z, x)) * (1 - y * y);
    p.setXYZ(i, 0.384 * x * rib * (1 - y * 0.24), 0.6 * y + 0.27 - 0.53 * Math.min(y, 0) ** 2,
      0.34 * z * rib - y * 0.21);
  }
  dome.computeVertexNormals();
  const hide = paint(dome, '#343062');
  const pos = hide.attributes.position, colors = hide.attributes.color;
  const shade = new THREE.Color(), base = new THREE.Color('#352045'), tip = new THREE.Color('#308293');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    shade.lerpColors(base, tip, smooth(0.04, 0.92, y))
      .multiplyScalar(0.85 + 0.18 * sin(x * 97 + sin(y * 58)) * cos(z * 67 + y * 49));
    colors.setXYZ(i, shade.r, shade.g, shade.b);
  }
  parts.push(hide);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const f = i / 5;
      parts.push(round(i % 2 ? '#29506a' : '#487e88', 0, 0, 0, 0.038, 0.19 - f * 0.063, 0.098, 14)
        .rotateZ(-side * (0.91 - f * 0.49)).rotateX(-0.61)
        .translate(side * (0.365 - f * 0.19), 0.34 + f * 0.38, -0.16 - f * 0.12));
    }
    const eye = new THREE.Object3D();
    const socket = [
      round('#382042', 0, 0, -0.025, 0.14, 0.123, 0.102, 24),
      round('#160f27', 0, 0, 0.036, 0.105, 0.086, 0.053, 24),
      round('#361c32', 0, -0.006, 0.082, 0.018, 0.061, 0.017, 12),
      round('#fff9d6', -0.02, 0.013, 0.093, 0.009, 0.011, 0.008),
      round('#59416c', 0, 0, 0, 0.148, 0.044, 0.07, 24)
        .rotateZ(side * 0.41).translate(0, 0.072, 0.053),
    ];
    eye.position.set(side * 0.214, 0.35, 0.251);
    eye.rotation.set(-0.36, side * 0.52, 0, 'YXZ');
    eye.updateMatrix();
    for (const piece of socket) parts.push(piece.applyMatrix4(eye.matrix));
    lights.push(round('#ff921c', 0, 0, 0.047, 0.084, 0.068, 0.044, 24).applyMatrix4(eye.matrix));
    for (let i = 0; i < 11; i++) {
      const f = i / 10;
      const r = 0.017 - f * 0.009;
      lights.push(round('#39eedb', side * (0.123 + 0.109 * sin(PI * f)), 0.47 + 0.324 * f,
        0.213 - 0.431 * f, r, r, r, 8));
    }
  }
  const head = model(parts, skin);
  head.add(model(lights, new THREE.MeshBasicMaterial({
    vertexColors: true, color: new THREE.Color(2.9, 1.9, 1.55),
  })));
  return head;
}

// A shallow, hollow cup. Two rows are instanced along each arm's inner face.
function suckerGeometry() {
  const shape = [[0, 0], [0.68, 0], [1, 0.64], [0.92, 0.82], [0.66, 0.83], [0.51, 0.32], [0, 0.28]];
  const cup = paint(new THREE.LatheGeometry(shape.map(p => new THREE.Vector2(...p)), 10), '#ffbc8c');
  const { position, color } = cup.attributes;
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) < 0.33) color.setXYZ(i, 0.21, 0.024, 0.041);
  }
  return cup;
}

const rings = 48, sides = 20, pairs = 17;
function armGeometry() {
  const geometry = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array((rings + 1) * sides * 3), 3);
  const normal = pos.clone(), color = pos.clone(), indices = [];
  const tint = new THREE.Color(), back = new THREE.Color('#422553'), belly = new THREE.Color('#de6966');
  for (let j = 0; j <= rings; j++) {
    for (let k = 0; k < sides; k++) {
      const i = j * sides + k;
      const a = TAU * k / sides;
      tint.lerpColors(back, belly, smooth(0.35, 0.82, cos(a)));
      if (Math.abs(cos(a)) < 0.23) tint.set('#296880');
      if (k === 5 || k === 15) tint.set(j % 3 ? '#3b9d9d' : '#86ffca');
      tint.multiplyScalar(0.81 + 0.22 * sin(j * 0.83 + k * 2.8) + 0.38 * j / rings);
      color.setXYZ(i, tint.r, tint.g, tint.b);
      if (!j) continue;
      const next = j * sides + (k + 1) % sides;
      indices.push(i - sides, next - sides, i, next - sides, next, i);
    }
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position', pos.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal', normal.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', color);
  return geometry;
}

// Profiles seen broadside. Outer arms unfurl into hooks, the shorter pair
// curls across the gunwales. Control points are in ship space, relative to the waterline.
const profiles = [
  [[0.66,-0.27,-0.43], [0.85,0.23,-0.46], [0.98,0.81,-0.39], [0.81,1.34,-0.29],
    [0.48,1.49,-0.22], [0.32,1.27,-0.13], [0.43,1.12,-0.09], [0.56,1.21,-0.06]],
  [[0.67,-0.26,0.18], [0.62,0.11,0.21], [0.44,0.21,0.23], [0.34,0.34,0.14],
    [0.29,0.36,-0.055], [0.27,0.22,-0.21], [0.36,0.06,-0.21], [0.48,0.02,-0.06]],
  [[0.28,-0.26,0.35], [0.44,0.08,0.42], [0.79,0.16,0.44], [1.06,0.19,0.38],
    [1.24,0.39,0.28], [1.21,0.68,0.22], [1.06,0.76,0.19], [0.98,0.64,0.13]],
  [[0.16,-0.21,-0.46], [0.31,0.12,-0.53], [0.61,0.33,-0.76], [0.75,0.38,-0.98],
    [0.67,0.24,-1.14], [0.53,0.07,-1.23], [0.36,0.21,-1.23], [0.38,0.4,-1.18]],
];

function tentacle(root, skin, cups, index) {
  const side = index % 2 ? 1 : -1, kind = index >> 1;
  const profile = profiles[kind];
  const line = new THREE.CatmullRomCurve3(profile.map(() => new V()));
  const tube = model(armGeometry(), skin);
  tube.frustumCulled = false;
  root.add(tube);
  const { position, normal } = tube.geometry.attributes;
  const center = new V(), tangent = new V(), inner = new V(), across = new V(), dir = new V();
  const cup = new THREE.Object3D(), up = new V(0, 1, 0);
  const width = [0.148, 0.111, 0.109, 0.097][kind];
  const onset = [1.35, 2.74, 2.16, 1.92][kind] + (index % 2) * 0.36;
  return age => {
    const rise = smooth(onset, onset + 1.64, age);
    const grip = smooth(4.14, 5.56, age);
    const pull = smooth(snap, 7.48, age);
    const sink = smooth(7.14 + index * 0.13, 9.67 + index * 0.1, age);
    for (let j = 0; j < profile.length; j++) {
      const [x, y, z] = profile[j], u = j / (profile.length - 1);
      const curl = smooth(0.24, 1, u);
      const sway = sin(2.75 * age - 4 * u + index);
      const reach = kind === 1 ? 0.064 : kind === 0 ? 0.054 : 0.086;
      const twist = kind === 1 ? 0 : sin(age * 1.7 - index * 1.84) * curl;
      const dx = x + (0.09 * sway + (1 - rise) * 0.51 - reach * grip) * curl + 0.112 * twist;
      const height = y * (index === 0 || index === 5 ? 0.88 : 1) +
        u * 0.078 * cos(age * 3.1 + index - u * 5) + 0.105 * twist;
      const lift = kind === 1 ? 0.28 * smooth(3.51, 5.31, age) - 1.54 * pull : -0.32 * pull;
      const bend = kind === 1 ? smooth(0.08, 0.52, u) : curl;
      line.points[j].set(side * (dx - u * 0.21 * sink),
        height - (1 - rise) * (0.62 + 1.44 * u) + lift * bend - (0.83 + u * 1.49) * sink,
        z + u * 0.091 * sin(index + 4 * u - age * 2) + (kind === 1 ? side * 0.036 : 0.22 * twist));
    }
    // Parallel transport maintains the sucker rows through tight bends, even
    // when a tip doubles back or crosses the vertical.
    inner.set(-side, 0, 0);
    let row = 0;
    for (let j = 0; j <= rings; j++) {
      const u = j / rings;
      line.getPoint(u, center);
      line.getTangent(u, tangent);
      across.crossVectors(tangent, inner).normalize();
      inner.crossVectors(across, tangent).normalize();
      const r = width * (0.018 + 0.982 * (1 - u) ** 0.79) * (1 + 0.045 * sin(27 * u - age * 4));
      for (let k = 0; k < sides; k++) {
        const a = TAU * k / sides;
        dir.copy(inner).multiplyScalar(cos(a)).addScaledVector(across, sin(a));
        const radius = r * (1 + 0.038 * cos(6 * a));
        const i = j * sides + k;
        position.setXYZ(i, center.x + dir.x * radius, center.y + dir.y * radius, center.z + dir.z * radius);
        normal.setXYZ(i, dir.x, dir.y, dir.z);
      }
      if (row < pairs && j === 5 + row * 2) {
        for (const sign of [-1, 1]) {
          dir.copy(inner).multiplyScalar(0.86).addScaledVector(across, sign * 0.51).normalize();
          cup.position.copy(center).addScaledVector(dir, r * 0.88);
          cup.quaternion.setFromUnitVectors(up, dir);
          cup.scale.setScalar(r * 0.36);
          cup.updateMatrix();
          cups.setMatrixAt((index * pairs + row) * 2 + (sign + 1) / 2, cup.matrix);
        }
        row++;
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  };
}

// Split the actual merchant into two rigid fragments at the keel. Preserve
// bunting, sail borders and cargo colors. The intact ship can sail again
// off camera without reloading its model or changing the port schedule.
function breakHull(root, vessel) {
  const keel = new THREE.Group();
  const halves = [-1, 1].map(() => new THREE.Group());
  keel.add(...halves);
  keel.scale.copy(vessel.root.scale);
  root.add(keel);
  for (const piece of vessel.boat.children) {
    const p = piece.geometry.attributes.position;
    const indices = [[], []];
    for (let i = 0; i < p.count; i += 3) {
      const x = p.getX(i) + p.getX(i + 1) + p.getX(i + 2);
      indices[Number(x > 0)].push(i, i + 1, i + 2);
    }
    halves.forEach((half, i) => {
      if (!indices[i].length) return;
      const g = piece.geometry.clone();
      g.setIndex(indices[i]);
      half.add(model(g, piece.material));
    });
  }
  return {
    move(age, side) {
      keel.visible = age >= snap && age < 8.3;
      keel.position.y = 0.29 - 1.54 * smooth(snap + 0.23, 8.22, age);
      keel.rotation.x = -0.27 * side;
      halves.forEach((half, i) => {
        const f = smooth(snap, snap + 0.79, age);
        const fall = smooth(snap + 0.55, 7.86, age);
        const sign = i ? 1 : -1;
        half.position.set(sign * (0.146 * f + fall * 0.19), -i * 0.14 * fall, -sign * 0.12 * fall);
        half.rotation.set(sign * side * (0.24 * f + 0.56 * fall), sign * 0.33 * fall,
          sign * (0.57 * f + fall * 0.84));
      });
    },
    dispose() {
      keel.removeFromParent();
      keel.traverse(o => o.geometry?.dispose());
    },
  };
}

// Ballistic spray follows the individual breach points. Timber spins out
// from the fracture, then bobs on the surface as the ripples spread.
function flotsam(root) {
  const rand = makeRand(27031);
  const temp = new THREE.Object3D();
  const drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshBasicMaterial({ color: '#c6fcff', transparent: true, opacity: 0.77, depthWrite: false }), 760);
  const shards = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: '#b37744' }), 33);
  const cask = model(barrel(0.107), new THREE.MeshStandardMaterial({ vertexColors: true }));
  for (const mesh of [drops, shards]) {
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  root.add(drops, shards, cask);
  const particles = Array.from({ length: drops.count + shards.count }, (_, i) => {
    const wood = i >= drops.count;
    const burst = wood ? 2 : i % 5;
    const dir = rand() * TAU;
    const speed = (wood ? 0.27 : 0.12) + rand() * 0.75;
    const t = [1.87, 2.74, snap, 6.82, 8.07][burst] + rand() * (wood ? 0.08 : 0.69);
    return { t, wood, vx: speed * cos(dir), vz: speed * sin(dir),
      vy: (wood ? 0.75 : 0.5) + rand() * (burst === 2 ? 2.7 : 1.75),
      x: (i % 2 ? 1 : -1) * [0.83, 0.49, 0.08, 0.33, 0.66][burst] + (rand() - 0.5) * 0.31,
      y: burst === 2 ? 0.36 : 0, z: [-0.36, 0.23, 0, 0, -0.34][burst] + (rand() - 0.5) * 0.33,
      spin: rand() * 8 - 4, size: wood ? 0.063 + rand() * 0.154 : 0.004 + rand() ** 2 * 0.017 };
  });
  return age => {
    let spray = 0, debris = 0;
    for (const p of particles) {
      const t = age - p.t;
      if (t < 0) continue;
      const y = p.y + p.vy * t - 3.13 * t * t;
      if (!p.wood && y < 0) continue;
      const travel = p.wood ? 1.36 * (1 - Math.exp(-t)) : t;
      temp.position.set(p.x + p.vx * travel, y, p.z + p.vz * travel);
      if (p.wood) {
        if (y < 0) temp.position.y = 0.012 + 0.017 * sin(age * 4 + p.spin) - 0.21 * smooth(9.6, 11.9, age);
        temp.rotation.set(t * p.spin, p.spin * travel, y < 0 ? 0.1 * sin(t * 4) : t * 6);
        temp.scale.set(p.size, 0.023, 0.018);
      } else {
        temp.rotation.set(0, -Math.atan2(p.vz, p.vx), Math.atan2(p.vy - 6.26 * t, Math.hypot(p.vx, p.vz)));
        temp.scale.set(p.size * 1.6, p.size * 0.63, p.size * 0.63);
      }
      temp.updateMatrix();
      if (p.wood) shards.setMatrixAt(debris++, temp.matrix);
      else drops.setMatrixAt(spray++, temp.matrix);
    }
    drops.count = spray;
    shards.count = debris;
    drops.instanceMatrix.needsUpdate = shards.instanceMatrix.needsUpdate = true;
    cask.visible = age >= snap;
    const t = Math.max(0, age - snap);
    cask.position.set(-0.3 - 0.44 * (1 - Math.exp(-t)),
      Math.max(0, 0.38 + t * 1.6 - 2.7 * t * t) + 0.015 * sin(t * 4) - 0.22 * smooth(10, 12, age),
      0.1 + 0.58 * (1 - Math.exp(-t)));
    cask.rotation.set(t * 0.62, t, 1.5 + 0.22 * cos(3 * t));
  };
}

function rig(scene, atlas) {
  const root = new THREE.Group();
  scene.add(root);
  const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.31 });
  weather(skin, atlas, 0.51, 0);
  const head = mantle(skin);
  const cups = new THREE.InstancedMesh(suckerGeometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.49 }), 8 * pairs * 2);
  cups.frustumCulled = false;
  cups.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(head, cups);
  const arms = Array.from({ length: 8 }, (_, i) => tentacle(root, skin, cups, i));
  const splash = flotsam(root);
  return { root, pose(age) {
    const rise = smooth(1.9, 4.18, age);
    const retreat = smooth(6.98, 9.44, age);
    head.position.set(0.048 * sin(age * 2),
      -1.13 * (1 - rise + retreat) + 0.045 * sin(age * 3) + 0.45 * rise * (1 - smooth(5.92, 7.3, age)), -0.64);
    head.rotation.set(-0.28 + 0.36 * smooth(5.55, 6.64, age), 0.12 * sin(age * 2.2), 0.06 * cos(age * 2));
    for (const move of arms) move(age);
    cups.instanceMatrix.needsUpdate = true;
    splash(age);
  } };
}

// Lazily build the creature once. The ocean uniform is zero between visits.
export function kraken(scene, atlas, vortex, sound) {
  let creature, visit, wreck, previous;
  return (attack, age, vessel) => {
    if (visit !== attack) {
      wreck?.dispose();
      wreck = null;
      visit = attack;
      if (!attack) {
        vortex.set(0, 0, 0, 0);
        if (creature) creature.root.visible = false;
        return;
      }
      creature ??= rig(scene, atlas);
      const { root } = creature;
      root.visible = true;
      root.position.set(attack.x, 0, attack.z);
      root.rotation.y = attack.yaw;
      root.scale.z = attack.side;
      wreck = breakHull(root, vessel);
      previous = -1;
    }
    if (!attack) return;
    if (previous < 1.35 && age >= 1.35) sound?.('breach');
    if (previous < snap && age >= snap) sound?.('break');
    previous = age;
    vortex.set(attack.x, attack.z, smooth(0, 2, age) * (1 - smooth(8.3, 12, age)), age);
    creature.pose(age);
    const lift = smooth(3.51, 5.31, age);
    const shudder = smooth(2.2, 4.04, age) * (1 - smooth(5.45, snap, age));
    wreck.move(age, attack.side);
    if (age >= snap) {
      vessel.root.visible = false;
      vessel.sunkAt = attack.start + snap;
    } else {
      const { boat, wake } = vessel;
      wake.material.opacity *= 1 - smooth(1.4, 3.7, age);
      boat.position.y += 0.29 * lift + 0.031 * shudder * sin(13 * age);
      boat.rotation.x += -0.27 * lift + 0.36 * shudder * sin(age * 6.4);
      boat.rotation.z += 0.19 * shudder * sin(age * 4.4);
    }
  };
}
