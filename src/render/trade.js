import * as THREE from 'three';
import { GEO, edgeBetween } from '../game/board.js';
import { TOP, TAU, smooth, disposeGroup } from './geo.js';
import { caravan } from './caravan.js';

const roadSpeed = 0.153;

// Keep going through cities during the search. Prefer a single through service
// over two overlapping routes ending at the same intermediate city.
export function tradeRoutes(roads, buildings, citiesOnly = false) {
  const towns = new Set(
    Object.keys(buildings)
      .map(Number)
      .filter((v) => buildings[v].type === 'city' || (!citiesOnly && buildings[v].type === 'settlement')),
  );
  const paths = [];
  for (const origin of towns) {
    const seen = new Set([origin]),
      queue = [[origin]];
    for (const path of queue) {
      const v = path.at(-1);
      if (v > origin && towns.has(v)) paths.push(path);
      for (const id of GEO.vertices[v].edges) {
        if (roads[id] == null) continue;
        const e = GEO.edges[id],
          next = e.a === v ? e.b : e.a;
        if (!seen.has(next)) {
          seen.add(next);
          queue.push([...path, next]);
        }
      }
    }
  }
  const covered = new Set();
  return paths
    .sort((a, b) => b.length - a.length)
    .filter((path) => {
      const ids = edgesOf(path);
      if (ids.every((id) => covered.has(id))) return false;
      ids.forEach((id) => covered.add(id));
      return true;
    });
}

const edgesOf = (path) => path.slice(1).map((v, i) => edgeBetween(path[i], v));
const convoyGap = (length) => (length <= 2 ? 0.7 : Math.min(length * 0.52, 2.6));

// Unit-length road segments, joined with a short quadratic arc at each corner.
export function roadPoint(path, distance, buildings) {
  const end = path.length - 1;
  const d = THREE.MathUtils.clamp(distance, 0, end),
    v = Math.round(d);
  const center = GEO.vertices[path[v]],
    delta = d - v;
  const radius = buildings[path[v]]?.type === 'city' ? 0.281 : buildings[path[v]] ? 0.214 : 0;
  const y =
    TOP + 0.025 + (radius ? 0.038 * (1 - smooth(radius - 0.045, radius + 0.065, Math.abs(delta))) : 0);
  const i = Math.min(end - 1, Math.floor(d));
  const a = GEO.vertices[path[i]],
    b = GEO.vertices[path[i + 1]];
  const round = radius ? 0.132 : 0.17;
  if (v === 0 || v === end || Math.abs(delta) >= round) {
    return {
      x: a.x + (b.x - a.x) * (d - i),
      z: a.y + (b.y - a.y) * (d - i),
      y,
      yaw: -Math.atan2(b.y - a.y, b.x - a.x),
    };
  }
  const prev = GEO.vertices[path[v - 1]],
    next = GEO.vertices[path[v + 1]];
  const u = (delta / round + 1) / 2,
    w = 1 - u;
  const ax = prev.x - center.x,
    az = prev.y - center.y,
    bx = next.x - center.x,
    bz = next.y - center.y;
  return {
    x: center.x + round * (w * w * ax + u * u * bx),
    z: center.y + round * (w * w * az + u * u * bz),
    y,
    yaw: -Math.atan2(u * bz - w * az, u * bx - w * ax),
  };
}

function moveConvoy(convoy, path, buildings, distance) {
  const end = path.length - 1;
  let horse;
  for (const member of convoy.members) {
    const { root, offset, side = 0, size = 1, hitch, stride } = member;
    const d = distance - offset;
    const p = roadPoint(path, d, buildings);
    if (offset === 0) horse = p;
    root.visible = d > 0 && d < end;
    if (!root.visible) continue;
    const front = roadPoint(path, d + 0.065, buildings),
      back = roadPoint(path, d - 0.065, buildings);
    const slope = Math.atan2(front.y - back.y, 0.13);
    const lateral = side ? side + 0.005 * Math.sin(d * 6 + offset * 18) : 0;
    // The cart pivots at the hitch while the horse steers around a bend.
    if (hitch) {
      const toward = -Math.atan2(horse.z - p.z, horse.x - p.x);
      const turn = Math.atan2(Math.sin(toward - p.yaw), Math.cos(toward - p.yaw));
      p.yaw += turn * 0.42;
      member.pose(d, turn * 0.58);
    } else {
      const step = (TAU * d) / (stride * size);
      const look = Math.sin(d * 8.1 + offset * 10);
      member.pose(step, 1, side ? 0.13 + 0.11 * look : 0, {
        time: d / roadSpeed,
        look: (side ? 0.19 : 0.06) * look,
      });
    }
    root.rotation.set(0, p.yaw, slope, 'YXZ');
    root.position.set(p.x + lateral * Math.sin(p.yaw), p.y, p.z + lateral * Math.cos(p.yaw));
    root.scale.setScalar(size * smooth(0, 0.15, Math.min(d, end - d)));
  }
  convoy.adjust?.();
}

export class Traders {
  constructor(scene) {
    this.citiesOnly = false;
    this.group = new THREE.Group();
    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      side: THREE.DoubleSide,
    });
    scene.add(this.group);
    this.reset();
  }

  reset() {
    disposeGroup(this.group, new Set([this.mat]));
    this.key = null;
    this.trips = [];
    this.routes = [];
  }

  sync({ roads, buildings }) {
    const key =
      (this.citiesOnly ? 'cities|' : 'towns|') +
      Object.keys(roads).join(',') +
      '|' +
      Object.entries(buildings)
        .map(([v, b]) => v + b.type)
        .join(',');
    if (key === this.key) return;
    this.key = key;
    this.buildings = buildings;
    const routes = tradeRoutes(roads, buildings, this.citiesOnly);
    const valid = new Set(routes.map((path) => path.join(',')));
    this.trips = this.trips.filter((trip) => {
      if (valid.has(trip.key)) return true;
      this.group.remove(trip.group);
      disposeGroup(trip.group, new Set([this.mat]));
      return false;
    });
    this.routes = routes.map((path) => ({ key: path.join(','), path, edges: edgesOf(path) }));
    this.dispatch();
    this.update(0);
  }

  // A branch sharing a road with another service waits for it to clear.
  dispatch() {
    const occupied = new Set(this.trips.flatMap((t) => t.route.edges));
    for (const route of this.routes) {
      if (this.trips.length >= 6 || route.edges.some((e) => occupied.has(e))) continue;
      const group = new THREE.Group(),
        wagon = caravan(this.mat, true),
        herd = caravan(this.mat, false);
      group.add(wagon.root, herd.root);
      this.group.add(group);
      const length = route.path.length - 1;
      // Leave space for the whole herd and wagon even on a two-edge route.
      const gap = convoyGap(length);
      this.trips.push({
        route,
        key: route.key,
        group,
        wagon,
        herd,
        gap,
        path: route.path,
        distance: gap + 0.93,
        length,
      });
      route.edges.forEach((e) => occupied.add(e));
    }
  }

  update(dt) {
    for (const trip of this.trips) {
      trip.distance += dt * roadSpeed;
      if (trip.distance > trip.length + trip.gap + 0.86) {
        // Rotate destinations at a fork. Reuse both rigs on the way back.
        const occupied = new Set(this.trips.filter((t) => t !== trip).flatMap((t) => t.route.edges));
        const index = this.routes.findIndex((r) => r.key === trip.key);
        const order = this.routes.slice(index + 1).concat(this.routes.slice(0, index));
        const next = order.find((r) => !r.edges.some((e) => occupied.has(e)));
        if (next) {
          trip.route = next;
          trip.key = next.key;
          trip.path = next.path;
          trip.length = next.path.length - 1;
          trip.gap = convoyGap(trip.length);
        } else trip.path = [...trip.path].reverse();
        trip.distance = 0;
      }
      moveConvoy(trip.wagon, trip.path, this.buildings, trip.distance);
      moveConvoy(trip.herd, trip.path, this.buildings, trip.distance - trip.gap);
    }
  }
}
