import * as THREE from 'three';
import { hide } from './animals.js';
import { TAU, smooth, makeRand, round, model, weather, finish, paint } from './geo.js';
import { whaleModel, blowhole } from './whale.js';
import { swimPose } from './encounters.js';

// A tapered rostrum and melon, swept dorsal fin and two horizontal flukes.
// Local +X points forward. The tail stroke fades into the rigid rib cage.
function dolphin() {
  const slate = '#49748b', back = '#234660';
  const skin = hide([
    [-0.276, 0.004, 0, 0], [-0.24, 0.004, 0.015, 0.012], [-0.16, 0, 0.024, 0.019],
    [-0.06, 0, 0.046, 0.042], [0.07, 0.004, 0.058, 0.052], [0.145, 0.005, 0.05, 0.045],
    [0.19, 0.004, 0.039, 0.034], [0.217, -0.007, 0.021, 0.023],
    [0.24, -0.012, 0.012, 0.016], [0.286, -0.006, 0.008, 0.01], [0.293, -0.005, 0, 0],
  ], slate, false, 4);
  const { position: p, color } = skin.attributes;
  const tint = new THREE.Color(), belly = new THREE.Color('#d9f5ec'), cape = new THREE.Color(back);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const line = y - 0.008 * Math.sin(x * 18);
    tint.fromBufferAttribute(color, i).lerp(belly, 1 - smooth(-0.018, -0.006, line))
      .lerp(cape, smooth(0.012, 0.03, line));
    color.setXYZ(i, tint.r, tint.g, tint.b);
  }
  const parts = [skin, hide([
    [-0.097, 0.122, 0, 0], [-0.076, 0.107, 0.012, 0.005], [-0.05, 0.07, 0.032, 0.009],
    [-0.015, 0.056, 0.022, 0.012], [0.044, 0.046, 0, 0],
  ], back, false, 3)];
  for (const side of [-1, 1]) {
    const fin = hide([[0, 0, 0.012, 0.022], [0.04, 0.002, 0.011, 0.031],
      [0.079, 0, 0.005, 0.02], [0.095, -0.005, 0, 0]], slate, false, 3)
      .rotateY(-side * Math.PI / 2);
    const tip = fin.attributes.position;
    for (let i = 0; i < tip.count; i++) tip.setX(i, tip.getX(i) - 5.9 * tip.getZ(i) ** 2);
    const smile = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.169, -0.009, side * 0.039),
      new THREE.Vector3(0.212, -0.015, side * 0.024),
      new THREE.Vector3(0.248, -0.013, side * 0.015),
      new THREE.Vector3(0.287, -0.008, side * 0.009),
    ]);
    parts.push(fin.translate(-0.233, 0, 0),
      paint(new THREE.TubeGeometry(smile, 12, 0.0018, 5), '#102e40'),
      round(back, 0, 0, 0, 0.073, 0.009, 0.024, 14).rotateZ(0.52).rotateY(side * 0.72)
        .translate(0.048, -0.045, side * 0.065),
      round('#091924', 0.154, 0.006, side * 0.045, 0.007, 0.006, 0.003),
      round('#ffffff', 0.155, 0.008, side * 0.048, 0.002, 0.002, 0.001));
  }
  const body = model(parts, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32 }));
  const stroke = body.geometry.attributes.position.clone();
  for (let i = 0; i < stroke.count; i++)
    stroke.setY(i, stroke.getY(i) + 1.38 * Math.min(0, stroke.getX(i) + 0.018) ** 2);
  body.geometry.morphAttributes.position = [stroke];
  body.updateMorphTargets();
  return body;
}

function shoal() {
  const rand = makeRand(862);
  const parts = [hide([[-0.06, 0, 0, 0], [-0.034, 0, 0.009, 0.006],
    [0.012, 0, 0.021, 0.013], [0.045, 0, 0.015, 0.01], [0.062, -0.002, 0, 0]], '#78d6d9')];
  for (const k of [-1, 1]) parts.push(
    round('#ffbc54', 0, 0, 0, 0.021, 0.008, 0.002).rotateZ(-0.65 * k).translate(-0.061, 0.009 * k, 0),
    round('#e3ffff', 0.012, -0.002, k * 0.012, 0.033, 0.004, 0.002),
    round('#0f3446', 0.04, 0.004, k * 0.01, 0.003, 0.003, 0.002));
  // The sea is opaque. Draw a translucent, tinted school at the surface
  // and bend each tail independently, with the nose leading each turn.
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.27, metalness: 0.28, transparent: true, opacity: 0.67, depthWrite: false,
  });
  const clock = { value: 0 };
  material.onBeforeCompile = shader => {
    shader.uniforms.stroke = clock;
    shader.vertexShader = 'uniform float stroke;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      float wave = stroke + 2.4 * float(gl_InstanceID) + position.x * 28.;
      transformed.z += .021 * sin(wave) * (1. - smoothstep(-.08, .016, position.x));
    `);
  };
  const mesh = new THREE.InstancedMesh(finish(parts), material, 28);
  mesh.frustumCulled = false;
  const fish = Array.from({ length: mesh.count }, (_, i) => {
    const a = i * 2.4, r = Math.sqrt((i + 0.5) / mesh.count);
    return { x: 0.44 * Math.cos(a) * r, z: 0.31 * Math.sin(a) * r, size: 0.69 + rand() * 0.44, beat: rand() * TAU };
  });
  const item = new THREE.Object3D();
  return { mesh, swim(t, depth) {
    clock.value = 15 * t;
    fish.forEach(({ x, z, size, beat }, i) => {
      const wave = t * 2.2 - x * 5 + z * 3;
      const stroke = t * 13 + beat;
      item.position.set(x + 0.034 * Math.sin(wave + beat), 0.013 - depth + 0.011 * Math.sin(wave + beat),
        z + 0.062 * Math.sin(wave));
      item.rotation.set(0.5 * Math.sin(wave + beat), -0.34 * Math.cos(wave) + 0.15 * Math.sin(stroke), 0.06 * Math.cos(wave));
      item.scale.setScalar(size);
      item.updateMatrix();
      mesh.setMatrixAt(i, item.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  } };
}

// Keep the impact on the surface at the point of entry, even as the pod
// continues down the arc. One batch of ballistic drops per swimmer.
function splash(scene) {
  const root = new THREE.Group();
  root.visible = false;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  const rim = ring.geometry.attributes.position;
  const tints = new THREE.BufferAttribute(new Float32Array(rim.count * 4), 4);
  for (let i = 0; i < rim.count; i++) {
    const a = Math.atan2(rim.getZ(i), rim.getX(i));
    const noise = Math.sin(8 * a) * Math.cos(13 * a);
    const r = 1 + 0.061 * noise;
    rim.setXYZ(i, rim.getX(i) * r, 0, rim.getZ(i) * r);
    tints.setXYZW(i, 0.72, 0.94, 1, 0.54 + 0.46 * Math.cos(6 * a + noise * 2));
  }
  ring.geometry.setAttribute('color', tints);
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 5, 4),
    new THREE.MeshBasicMaterial({ color: '#e1ffff' }), 32);
  drops.frustumCulled = false;
  root.add(ring, drops);
  scene.add(root);
  const item = new THREE.Object3D();
  return (visit, age, impact, lane, size, lag = 0) => {
    if (!visit) {
      root.visible = false;
      return;
    }
    const t = age - impact;
    root.visible = impact > 0 && t >= 0 && t < 1.12;
    if (!root.visible) return;
    const p = swimPose(visit, impact - lag / visit.speed);
    root.position.set(p.x + lane * Math.sin(p.yaw), 0.02, p.z + lane * Math.cos(p.yaw));
    root.rotation.y = p.yaw;
    root.scale.setScalar(size);
    ring.material.opacity = 0.6 * (1 - smooth(0, 1.12, t));
    ring.scale.set(0.11 + 0.44 * t, 1, 0.07 + 0.35 * t);
    drops.visible = t < 0.72;
    if (!drops.visible) return;
    for (let i = 0; i < drops.count; i++) {
      const a = i * 2.4, age = t - 0.016 * (i % 8);
      const r = 0.068 + age * (0.19 + (i % 7) * 0.06);
      const h = age * (1.03 + 0.19 * (i % 6) - 3.5 * age);
      item.position.set(r * Math.cos(a) + age * 0.22, h, r * Math.sin(a));
      item.scale.set(0.007, 0.016, 0.007).multiplyScalar(smooth(0, 0.025, h));
      item.updateMatrix();
      drops.setMatrixAt(i, item.matrix);
    }
    drops.instanceMatrix.needsUpdate = true;
  };
}

function surface(map, width, height) {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, height).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  plane.position.y = 0.021;
  return plane;
}

export function marineLife(scene, mist, shade, foam, atlas) {
  const root = new THREE.Group();
  root.name = 'Marine life';
  scene.add(root);
  const whale = whaleModel(), lead = dolphin();
  weather(whale.material, atlas, 0.33, 0);
  weather(lead.material, atlas, 0.18, 0);
  const blow = blowhole(whale, mist);
  const school = shoal();
  root.add(school.mesh);
  const swimmers = [whale, lead, lead.clone(), lead.clone(), lead.clone()].map((body, i) => {
    const group = new THREE.Group();
    const shadow = surface(shade, i ? 0.76 : 1.94, i ? 0.28 : 0.77);
    const wake = surface(foam, i ? 0.69 : 1.72, i ? 0.36 : 0.94);
    wake.position.set(i ? -0.19 : -0.4, 0.025, 0);
    body.scale.setScalar([1.43, 1, 0.9, 0.84, 0.73][i]);
    group.add(shadow, wake, body);
    root.add(group);
    return { body, group, wake, shadow, spray: splash(scene) };
  });
  root.visible = false;
  return (visit, age, boats) => {
    if (!visit) {
      if (root.visible) for (const s of swimmers) s.spray(null);
      root.visible = false;
      return;
    }
    root.visible = true;
    const center = swimPose(visit, age);
    root.position.set(center.x, 0, center.z);
    root.rotation.y = center.yaw;
    // A newly claimed port can change a future call. Dive early if a live
    // route has diverged from the forecast.
    let gap = Infinity;
    for (const { pose } of boats) gap = Math.min(gap, Math.hypot(center.x - pose.x, center.z - pose.z));
    const edge = Math.min(age, visit.length - age);
    school.mesh.visible = visit.kind === 'fish';
    if (school.mesh.visible) school.swim(age, 0.104 * (1 - smooth(0, 1.7, edge) * smooth(0.78, 1.04, gap)));
    swimmers.forEach(({ body, group, wake, shadow, spray }, i) => {
      const large = i === 0;
      group.visible = visit.kind === (large ? 'whale' : 'dolphins');
      if (!group.visible) return spray(null);
      const show = smooth(0, large ? 2 : 0.94, edge) * smooth(1.23, 1.52, gap);
      shadow.material.opacity = show * 0.72;
      const lane = [0, -0.12, 0.25, -0.37, 0.024][i];
      const lag = [0, -0.32, 0.018, 0.17, 0.49][i];
      group.position.set(-lag, 0, lane);
      if (large) {
        const dive = smooth(5.4, 7.9, age);
        const rise = smooth(0.65, 1.84, age) * (1 - smooth(1.84, 2.97, age));
        body.position.y = -0.06 + 0.037 * Math.sin(age * 2) + 0.245 * rise - 0.17 * dive - (1 - show) * 1.1;
        body.rotation.z = 0.64 * (1 - smooth(1.84, 2.96, age)) - 0.82 * dive;
        body.rotation.x = 0.12 * Math.sin(age * 1.8);
        body.morphTargetInfluences[0] = -0.7 + 0.18 * Math.cos(age * 3) + 0.95 * dive;
        blow(show > 0.9 ? age - 2.55 : -1);
        wake.material.opacity = show * 0.74;
        const diving = age > 6;
        spray(visit, age, diving ? 7.75 : 2.67, 0, 1.78, diving ? 0.66 : -0.42);
      } else {
        const cycle = 2.18;
        const elapsed = age - 0.87 - i * 0.22;
        const u = ((elapsed % cycle) + cycle) % cycle;
        const flight = 1.12, f = Math.min(1, u / flight);
        const h = (0.32 + 0.053 * Math.sin(i * 3 + elapsed - u));
        const y = 4 * h * f * (1 - f) - 0.055;
        const submerge = smooth(0, 0.28, Math.min(cycle - u, u - flight));
        body.position.y = y - 0.17 * submerge - 0.68 * (1 - show);
        const slope = 4 * h / (flight * 0.92);
        body.rotation.z = Math.atan(slope * (1 - 2 * f)) + 2 * Math.atan(slope) * smooth(flight, cycle, u);
        body.rotation.x = 0.19 * Math.sin(3.9 * elapsed);
        body.morphTargetInfluences[0] = 0.62 * Math.sin(elapsed * 8.3) - 0.36 * Math.sin(Math.PI * f);
        wake.material.opacity = 0.8 * show * (1 - smooth(0, 0.19, Math.abs(body.position.y)));
        const impact = age - u + (u > flight ? flight : 0);
        spray(visit, age, impact > 0.8 && impact < visit.length - 0.64 ? impact : -1, lane, 0.85, lag);
      }
    });
  };
}
