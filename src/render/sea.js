import * as THREE from 'three';
import { makeRand, canvasTexture, weather } from './geo.js';
import { ship } from './ship.js';
import { birds } from './birds.js';
import { battle } from './patrol.js';
import { Encounters, shipPose, divert, caughtTime } from './encounters.js';
import { marineLife } from './marine.js';
import { kraken } from './kraken.js';

export function seaTraffic(scene, atlas, camera, vortex = new THREE.Vector4(), sound) {
  const rand = makeRand(772);
  const map = canvasTexture(512, 256, (g) => {
    for (let i = 0; i < 5000; i++) {
      const f = rand(),
        k = rand() > 0.5 ? -1 : 1;
      const y = 128 + k * (9 + f * 92 + rand() * (12 + f * 20));
      g.fillStyle = 'rgba(238,255,255,' + (0.09 + 0.57 * (1 - f)) + ')';
      g.fillRect(512 * (1 - f), y, 1 + rand() * 10, 1 + rand() * 2);
    }
  });
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
  weather(mat, atlas, 1, 0.62);
  const boats = [];
  const shade = canvasTexture(128, 64, (g) => {
    g.scale(2, 1);
    const shadow = g.createRadialGradient(32, 32, 3, 32, 32, 32);
    shadow.addColorStop(0, '#001d24cc');
    shadow.addColorStop(1, '#001d2400');
    g.fillStyle = shadow;
    g.fillRect(0, 0, 64, 64);
  });
  const shadeMat = new THREE.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false });
  for (let i = 0; i < 9; i++) {
    const kind = i < 5 ? 'merchant' : i < 7 ? 'patrol' : 'fishing';
    const { boat, sails, freight } = ship(
      ['#b44632', '#207578', '#d39936', '#5b475c', '#287476', '#a52921', '#163965', '#c27223', '#952633'][i],
      mat,
      kind,
    );
    const wake = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 0.76).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: 0.8 }),
    );
    const root = new THREE.Group();
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.17, 0.48).rotateX(-Math.PI / 2), shadeMat);
    shadow.position.set(0.036, 0.024, -0.054);
    root.add(boat, wake, shadow);
    scene.add(root);
    wake.position.set(-0.42, 0.045, 0);
    root.scale.setScalar(kind === 'merchant' ? 0.88 : kind === 'patrol' ? 1.08 : 0.67);
    boats.push({ root, boat, sails, freight, wake, kind });
  }
  const mist = canvasTexture(96, 96, (g) => {
    const gradient = g.createRadialGradient(48, 48, 2, 48, 48, 48);
    gradient.addColorStop(0, '#ffffffff');
    gradient.addColorStop(0.35, '#ffffffbb');
    gradient.addColorStop(1, '#ffffff00');
    g.fillStyle = gradient;
    g.fillRect(0, 0, 96, 96);
  });
  const fly = birds(scene),
    fire = battle(scene, mist);
  const encounters = new Encounters();
  const wildlife = marineLife(scene, mist, shade, map, atlas);
  const monster = kraken(scene, atlas, vortex, sound);
  const screen = new THREE.Vector3();
  let time = 0;
  function update(t, dt, ports, seed) {
    time += dt;
    const visit = encounters.update(time, seed, ports, boats, camera);
    const attack = visit?.kind === 'kraken' ? visit : null;
    const age = visit ? time - visit.start : 0;
    for (const port of ports) if (port.active) port.transfer();
    boats.forEach((b, i) => {
      const { root, boat, sails, freight, wake } = b;
      const caught = attack?.ship === i;
      const route = shipPose(i, caught ? attack.start + caughtTime(age) : time, seed, ports, b.call);
      const pose = b.pose = !caught && visit?.ship === i ? divert(route, visit, age) : route;
      if (caught && age >= 3.7) Object.assign(pose, { x: attack.x, z: attack.z, yaw: attack.yaw, speed: 0 });
      b.call = pose.call;
      if (b.sunkAt != null) {
        // Replenish the merchant fleet beyond the camera, never in the wreckage.
        screen.set(pose.x, 0.3, pose.z).project(camera);
        if (time - b.sunkAt < 18 || (Math.abs(screen.x) < 1.18 && Math.abs(screen.y) < 1.18 && screen.z < 1)) return;
        b.sunkAt = null;
        root.visible = true;
      }
      if (!caught && pose.transfer != null) b.call.port.transfer(pose.transfer);
      root.position.set(pose.x, 0, pose.z);
      root.rotation.y = pose.yaw;
      const roll = 0.21 + pose.speed * 0.79;
      boat.position.y = Math.sin(t * 1.8 + i * 6) * 0.018 * roll;
      boat.rotation.x = Math.sin(t * 1.3 + i * 3) * 0.104 * roll + (pose.recoil ?? 0);
      boat.rotation.z = Math.sin(t * 1.7 + i * 5) * 0.054 * roll;
      sails.morphTargetInfluences[0] = pose.furled ?? 0;
      if (freight) freight.visible = pose.transfer == null;
      wake.material.opacity = 0.85 * pose.speed;
      wake.scale.z = 1 + Math.sin(4 * t + i) * 0.08;
      wake.scale.x = 0.52 + 0.48 * pose.speed;
    });
    monster(attack, age, boats[attack?.ship]);
    wildlife(attack ? null : visit, age, boats);
    fire(time, boats[5].pose, boats[6].pose);
    fly(time);
  }
  update.reset = () => {
    time = 0;
    encounters.reset();
    wildlife(null);
    monster(null);
    for (const b of boats) {
      b.call = b.sunkAt = null;
      b.root.visible = true;
    }
  };
  // For the pointer: birds to startle, and hulls that hide the water behind.
  update.birds = fly;
  update.hulls = () => boats.filter(b => b.root.visible).map(b => b.boat);
  return update;
}
