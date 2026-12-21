import * as THREE from 'three';
import { TAU, smooth, makeRand } from './geo.js';

// Counter-rotating patrols meet on opposite sides of the island each time.
// They shorten sail for the pass, keeping the shipping lane clear.
const PERIOD = 82;
export function patrolPose(seconds, outside, seed) {
  const phase = (seconds - 28) / PERIOD;
  const encounter = Math.round(phase);
  const delta = phase - encounter;
  const clock = delta * PERIOD;
  const slowed = delta - (0.64 * Math.sin(TAU * delta)) / TAU;
  const direction = outside ? -1 : 1;
  // Meet off the corners of the island, clear of the side panels.
  const a = -0.79 + direction * Math.PI * (encounter + slowed);
  const r = outside ? 7.94 : 6.85;
  // Both captains make the same decision for the whole pass, even after a
  // dropped frame. On most passes they simply sail by one another.
  const engaged = seed != null && Math.abs(clock) < 9 && makeRand(seed ^ (0x7135 + encounter))() < 0.25;
  const last = engaged ? salvos.findLast((s, i) => i % 2 === Number(outside) && s <= clock) : undefined;
  const shotAge = last == null ? -1 : clock - last;
  return {
    x: r * Math.cos(a),
    z: r * Math.sin(a),
    yaw: -a - (direction * Math.PI) / 2,
    angularSpeed: direction * Math.PI / PERIOD * (1 - 0.64 * Math.cos(TAU * delta)),
    speed: 0.61 - 0.39 * Math.cos(TAU * delta),
    furled: engaged ? 0.57 * (1 - smooth(4.5, 9, Math.abs(clock))) : 0,
    recoil: shotAge < 0 ? 0 : 0.14 * Math.sin(shotAge * 7) * Math.exp(-shotAge * 2.6),
    shotAge,
    clock,
  };
}

export const salvos = [-4.5, -3.1, -1.2, 0.19, 2.17, 3.48];
const flight = 0.67;

function broadside(group, smokeMap, slot) {
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.021, 9, 7),
    new THREE.MeshBasicMaterial({ color: 0x281712 }),
  );
  const mist = (color, glow = false) => {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        color,
        map: smokeMap,
        depthWrite: false,
        transparent: true,
        blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      }),
    );
    group.add(sprite);
    return sprite;
  };
  const flash = mist(0xff952b, true);
  flash.material.color.multiplyScalar(3);
  flash.renderOrder = 3;
  const smoke = [mist(0xc3b7a0), mist(0xffedd4), mist(0x918778)];
  const splash = mist(0xeaffff);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.917, 1, 48),
    new THREE.MeshBasicMaterial({
      color: 0xe4ffff,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  const spray = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 5, 4),
    new THREE.MeshBasicMaterial({ color: 0xfffdf1 }),
    13,
  );
  spray.frustumCulled = false;
  const drop = new THREE.Object3D();
  group.add(ball, ring, spray);
  const start = new THREE.Vector3(),
    end = new THREE.Vector3();
  // Freeze the two world points at firing time so shot and smoke detach
  // from the moving hull, even on frames that skip over the muzzle flash.
  return (age, time, outside) => {
    const active = age >= 0 && age < 2.15;
    group.visible = active;
    if (!active) return;
    const a = patrolPose(time - age, outside);
    const b = patrolPose(time - age + flight, !outside);
    const offset = (slot - 1) * 0.166;
    start.set(a.x + offset * Math.cos(a.yaw), 0.107, a.z - offset * Math.sin(a.yaw));
    end.set(b.x + offset * Math.cos(b.yaw), 0.026, b.z - offset * Math.sin(b.yaw));
    const distance = start.distanceTo(end);
    const source = start.clone();
    start.lerp(end, 0.178 / distance);
    end.lerp(source, 0.225 / distance);
    const f = age / flight;
    ball.visible = f < 1;
    ball.position.lerpVectors(start, end, f);
    ball.position.y += 0.89 * f * (1 - f);
    flash.visible = age < 0.21;
    flash.scale.setScalar(0.24 + age * 0.45);
    flash.material.opacity = 1 - smooth(0.07, 0.21, age);
    flash.position.lerpVectors(start, end, 0.035);
    smoke.forEach((puff, i) => {
      puff.position.lerpVectors(start, end, age * (0.061 + i * 0.046));
      puff.position.y += 0.02 + age * (0.17 - i * 0.026);
      puff.position.z += age * (i - 1) * 0.098;
      puff.scale.setScalar(0.146 + 0.24 * age + i * 0.059);
      puff.material.opacity = (1 - smooth(0, 2.15, age)) * 0.91;
    });
    const elapsed = age - flight;
    splash.visible = ring.visible = spray.visible = elapsed >= 0;
    if (elapsed < 0) return;
    ring.position.copy(end);
    ring.scale.setScalar(0.04 + elapsed * 0.33);
    ring.material.opacity = 0.67 * (1 - smooth(0, 1.43, elapsed));
    splash.position.copy(end);
    splash.position.y += 0.07 + elapsed * 0.11;
    splash.scale.set(0.22 + elapsed * 0.14, 0.41 + elapsed * 0.18, 1);
    splash.material.opacity = 1 - smooth(0, 0.81, elapsed);
    spray.visible = elapsed < 0.82;
    if (!spray.visible) return;
    for (let i = 0; i < spray.count; i++) {
      const angle = i * 2.4,
        speed = 0.1 + (i % 5) * 0.11;
      drop.position.set(
        end.x + speed * elapsed * Math.cos(angle),
        0.02 + elapsed * (1.96 - 0.12 * (i % 7) - 2.54 * elapsed),
        end.z + speed * elapsed * Math.sin(angle),
      );
      drop.scale.set(0.012, 0.017 + 0.072 * (1 - smooth(0, 0.41, elapsed)), 0.012);
      drop.updateMatrix();
      spray.setMatrixAt(i, drop.matrix);
    }
    spray.instanceMatrix.needsUpdate = true;
  };
}

export function battle(scene, smokeMap) {
  // Reuse three gun positions per side throughout the engagement.
  const shots = Array.from({ length: 6 }, (_, i) => {
    const g = new THREE.Group();
    scene.add(g);
    return broadside(g, smokeMap, i % 3);
  });
  return (time, inner, outer) => {
    for (let n = 0; n < 3; n++) {
      shots[n](inner.shotAge - n * 0.155, time, false);
      shots[3 + n](outer.shotAge - n * 0.155, time, true);
    }
  };
}
