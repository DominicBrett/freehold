import * as THREE from 'three';
import { GEO } from '../game/board.js';
import { box, beam, column, round, model, smooth, TAU } from './geo.js';
import { WIND } from './air.js';
import { ANCHOR, flag as hoist, flagCloth, flagMaterial } from './flag.js';
import { crate, barrel } from './cargo.js';

const BERTH = 0.448;
const CRUISE = 5.98;
const HOLD = 0.185;
export const LEG_SECONDS = 20;

export function berth(edge, dock) {
  const x = dock.x + BERTH * Math.cos(dock.ang),
    z = dock.z + BERTH * Math.sin(dock.ang);
  return { edge, dock, angle: Math.atan2(z, x), radius: Math.hypot(x, z), active: false };
}

// Same endpoint rule as the game's harbor trade discount.
export function harborOwner(edge, buildings) {
  const e = GEO.edges[edge];
  return (buildings[e.a] || buildings[e.b])?.owner;
}

export function terminal(group, mat, edge, dock) {
  const port = berth(edge, dock);
  const root = new THREE.Group(),
    oak = '#754124',
    steel = '#44312b',
    brass = '#edb158';
  root.position.set(dock.x, 0, dock.z);
  root.rotation.y = -dock.ang;
  root.visible = false;
  group.add(root);
  const frame = [
    box(oak, 0.153, 0.392, -0.038, 0.041, 0.365, 0.041),
    box('#bb7840', 0.054, 0.568, -0.038, 0.293, 0.031, 0.035),
    beam(oak, [0.153, 0.36, -0.038], [-0.033, 0.559, -0.038], 0.014),
    column(steel, 0.153, 0.237, -0.038, 0.042, 0.05, 0.055),
    box(steel, 0.153, 0.535, -0.038, 0.047, 0.017, 0.047),
    beam(oak, [0.153, 0.565, -0.038], [0.153, 0.846, -0.038], 0.0085, 0.006, 10),
    round(brass, 0.153, 0.853, -0.038, 0.0125, 0.0125, 0.0125, 12),
    beam(steel, [-0.072, 0.58, -0.038], [0.153, 0.68, -0.038], 0.003),
    crate(0.09).translate(-0.106, 0.212, -0.118),
    crate(0.073).translate(-0.112, 0.303, -0.108),
    crate(0.08).translate(-0.014, 0.212, -0.109),
    barrel(0.1).translate(-0.113, 0.212, 0.121),
    barrel(0.093).translate(-0.022, 0.212, 0.136),
  ];
  root.add(model(frame, mat));
  // Draw in the seaward arm before the masts pass the crane.
  const arm = model(
    [
      box('#bb7840', 0.176, 0.568, 0, 0.352, 0.03, 0.033),
      beam(steel, [0.336, 0.58, 0], [0, 0.68, 0], 0.003),
      beam(oak, [0, 0.37, 0], [0.207, 0.559, 0], 0.014),
    ],
    mat,
  );
  arm.position.set(0.153, 0, -0.038);
  root.add(arm);
  // The cloth hangs from its own mast, turned to stream with the sea breeze.
  const flag = hoist(flagCloth('#ffffff', 0.196, 0.122, ANCHOR), flagMaterial());
  flag.position.set(0.153, 0.776, -0.038);
  flag.rotation.y = dock.ang - Math.atan2(WIND.z, WIND.x);
  root.add(flag);
  const trolley = model(
    [box(steel, 0, 0.562, -0.037, 0.042, 0.052, 0.13), beam(brass, [0, 0.566, -0.034], [0, 0.566, 0.034], 0.014)],
    mat,
  );
  const line = model([column('#39251c', 0, -0.5, 0, 0.003, 0.003, 1, 6)], mat);
  const hook = model(
    [
      beam(oak, [0, 0, 0], [0, -0.054, -0.047], 0.0035),
      beam(oak, [0, 0, 0], [0, -0.054, 0.047], 0.0035),
      column(brass, 0, 0, 0, 0.01, 0.01, 0.02),
    ],
    mat,
  );
  const cargo = model([crate(0.098)], mat),
    outgoing = cargo.clone();
  root.add(trolley, line, hook, cargo, outgoing);
  port.setOwner = (color) => {
    port.active = root.visible = color != null;
    if (port.active) flag.material.color.set(color);
  };
  port.transfer = (progress = null) => {
    const { x, y, inbound, exported } = freightPosition(progress);
    arm.scale.x = 0.17 + 0.83 * smooth(0, 0.064, progress == null ? 0 : Math.min(progress, 1 - progress));
    cargo.visible = progress != null;
    cargo.position.set(inbound.x, inbound.y, 0.035);
    outgoing.position.set(exported.x, exported.y, 0.035);
    trolley.position.set(x, 0, 0.035);
    hook.position.set(x, y + 0.15, 0.035);
    line.position.set(x, 0.552, 0.035);
    line.scale.y = 0.552 - y - 0.15;
  };
  port.transfer();
  return port;
}

// The empty hook first travels to the hold, then lifts and lowers each crate.
// During the handover both loads rest on the quay in separate bays.
export function freightPosition(progress) {
  const t = progress ?? 0;
  const bay = -0.066,
    stock = 0.066,
    quay = 0.212,
    deck = 0.144,
    high = 0.365;
  const inbound = {
    x: THREE.MathUtils.lerp(BERTH, bay, smooth(0.235, 0.366, t)) + (stock - bay) * smooth(0.87, 1, t),
    y: deck + (high - deck) * smooth(0.14, 0.235, t) - (high - quay) * smooth(0.366, 0.446, t),
  };
  const exported = {
    x: THREE.MathUtils.lerp(stock, BERTH, smooth(0.634, 0.765, t)),
    y: quay + (high - quay) * smooth(0.554, 0.634, t) - (high - deck) * smooth(0.765, 0.86, t),
  };
  let { x, y } = t < 0.5 ? inbound : exported;
  if (t < 0.14 || t > 0.86) {
    const u = Math.min(t, 1 - t);
    x = THREE.MathUtils.lerp(0, BERTH, smooth(0, 0.084, u));
    y = THREE.MathUtils.lerp(high, deck, smooth(0.084, 0.14, u));
  } else if (t > 0.446 && t < 0.554) {
    x = THREE.MathUtils.lerp(bay, stock, smooth(0.477, 0.523, t));
    y = quay + 0.079 * (1 - smooth(0.02, 0.054, Math.abs(t - 0.5)));
  }
  return { x, y, inbound, exported };
}

// The schedule is independent of ownership. Unoccupied piers are passed at
// cruising speed. Lock in the next stop halfway across the shipping lane so
// building a settlement cannot teleport a ship that is already alongside.
export function nextCall(ports, phase, previous) {
  const index = Math.floor(phase + 0.5);
  const port = ports[index % ports.length];
  if (previous?.index === index && previous.port === port) return previous;
  return { index, port, stop: port.active };
}

export function portRoute(ports, phase, call = nextCall(ports, phase)) {
  const i = Math.floor(phase),
    f = phase - i;
  const from = ports[i % ports.length],
    to = ports[(i + 1) % ports.length];
  const arc = (to.angle - from.angle + TAU) % TAU || TAU;
  const local = phase - call.index,
    dist = Math.abs(local);
  const active = call.stop && call.port.active;
  // Ease out of the berth with a level tangent along the pier face.
  const u = smooth(HOLD, 0.5, dist);
  const blend = active ? 1 - u : 0;
  const speed = active ? smooth(HOLD, 0.36, dist) : 1;
  const a = from.angle + arc * (f - local * blend);
  const angleOffset = arc * local * (1 - blend);
  const stop = call.port;
  const slope = stop.radius * Math.tan(stop.angle - stop.dock.ang);
  const radial = stop.radius + slope * angleOffset;
  const falloff = 1 - smooth(0, 0.49, Math.abs(local) * (1 - blend));
  const r = CRUISE + (radial - CRUISE) * (active ? falloff : 0);
  const v = THREE.MathUtils.clamp(Math.abs(angleOffset) / (arc * 0.49), 0, 1);
  const dr = active
    ? slope * falloff - ((radial - CRUISE) * Math.sign(local) * 6 * v * (1 - v)) / (arc * 0.49)
    : 0;
  return {
    x: r * Math.cos(a),
    z: r * Math.sin(a),
    yaw: -a - Math.PI / 2 + Math.atan2(dr, r),
    speed,
    furled: active ? 1 - smooth(HOLD, 0.32, dist) : 0,
    transfer: active && dist <= HOLD ? (local + HOLD) / (2 * HOLD) : null,
  };
}
