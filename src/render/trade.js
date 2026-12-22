import * as THREE from 'three';
import { GEO, edgeBetween } from '../game/board.js';
import { TOP, TAU, smooth, disposeGroup } from './geo.js';
import { caravan } from './caravan.js';
import { animalHit, startled, FRIGHT } from './animals.js';
import { GREETING, again, bearing, greeting, personHit } from './greeting.js';

const roadSpeed = 0.153;
// A convoy reserves its whole route. Longer through services would close most
// of a large network to everyone else for minutes at a time.
const maxThrough = 8;

// Keep going through cities during the search. Prefer long through services on
// roads of their own, then share as little road as possible to reach the rest.
export function tradeRoutes(roads, buildings) {
  const towns = new Set(
    Object.keys(buildings)
      .map(Number)
      .filter((v) => buildings[v].type === 'city' || buildings[v].type === 'settlement'),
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
  const open = paths
    .filter((path) => path.length - 1 <= maxThrough || !path.slice(1, -1).some((v) => towns.has(v)))
    .map((path) => ({ path, edges: edgesOf(path) }));
  const covered = new Set(),
    routes = [];
  for (;;) {
    let best,
      fresh = 0,
      shared = Infinity;
    for (const service of open) {
      const reused = service.edges.filter((id) => covered.has(id)).length;
      const added = service.edges.length - reused;
      if (added && (reused < shared || (reused === shared && added > fresh))) {
        best = service;
        fresh = added;
        shared = reused;
      }
    }
    if (!best) return routes;
    best.edges.forEach((id) => covered.add(id));
    routes.push(best.path);
  }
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
  const radius = buildings[path[v]]?.type === 'city' ? 0.225 : buildings[path[v]] ? 0.214 : 0;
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

function moveConvoy(convoy, path, buildings, distance, stopped, cheer) {
  const end = path.length - 1;
  let horse;
  for (const member of convoy.members) {
    const { root, offset, side = 0, size = 1, hitch, stride } = member;
    const shock = member.fright == null ? null : startled(member.fright);
    const force = member.force ?? 1;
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
      member.pose(d, turn * 0.58, cheer, greeting(member.hail, p.yaw, member.toward));
    } else {
      const dancing = cheer != null;
      const beat = dancing ? cheer * 6.8 - offset * 5 : 0;
      const step = dancing ? beat : (TAU * d) / (stride * size);
      const look = Math.sin(d * 8.1 + offset * 10);
      member.pose(step, dancing ? 0.36 : stopped ? 0 : 1, side && !dancing ? 0.13 + 0.11 * look : 0, {
        time: dancing ? cheer : d / roadSpeed,
        cheer,
        wave: greeting(member.hail, p.yaw, member.toward),
        rear: dancing ? (side ? 0.36 : 0.61) * Math.max(0, Math.sin(beat)) : shock ? 0.62 * shock.tuck * force : 0,
        fold: shock ? 0.4 * shock.tuck * force : 0,
        look: dancing ? 0.32 * Math.sin(beat / 2) : (side ? 0.19 : 0.06) * look,
      });
      if (dancing) {
        p.yaw += 0.14 * Math.sin(beat);
        p.y += 0.016 * Math.max(0, Math.sin(beat));
      }
    }
    root.rotation.set(0, p.yaw, slope, 'YXZ');
    root.position.set(p.x + lateral * Math.sin(p.yaw), p.y, p.z + lateral * Math.cos(p.yaw));
    root.scale.setScalar(size * smooth(0, 0.15, Math.min(d, end - d)));
    if (shock) {
      // The cart only rattles. The animals leave the ground.
      root.position.y += shock.lift * force * (hitch ? 0.02 : side ? 0.098 : 0.083);
      root.rotation.z += shock.pitch * force * (hitch ? 0.16 : 0.6);
      const k = hitch ? 1 : 1 + (shock.stretch - 1) * force * 0.75;
      root.scale.y *= k;
      root.scale.x /= Math.sqrt(k);
      root.scale.z /= Math.sqrt(k);
    }
  }
  convoy.adjust?.();
}

const seat = new THREE.Vector3();

export class Traders {
  constructor(scene) {
    this.group = new THREE.Group();
    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      side: THREE.DoubleSide,
    });
    scene.add(this.group);
    this.festive = false;
    this.trips = [];
    this.idle = [];
    this.reset();
  }

  // Christmas outfits for the horse, the cattle and both people.
  dress(on) {
    this.festive = on;
    for (const { wagon, herd } of [...this.trips, ...this.idle]) {
      wagon.dress(on);
      herd.dress(on);
    }
  }

  reset() {
    // Everyday clothes go with the convoys. The outfits are kept and shared.
    for (const { wagon, herd } of [...this.trips, ...this.idle]) {
      wagon.dress(false);
      herd.dress(false);
    }
    disposeGroup(this.group, new Set([this.mat]));
    this.key = null;
    this.winner = null;
    this.elapsed = 0;
    this.trips = [];
    this.routes = [];
    this.waiting = [];
    this.idle = [];
  }

  sync({ roads, buildings, winner, phase }) {
    this.winner = phase === 'ended' ? winner : null;
    this.roads = roads;
    const key =
      Object.keys(roads).join(',') +
      '|' +
      Object.entries(buildings)
        .map(([v, b]) => v + b.type)
        .join(',');
    if (key === this.key) return;
    this.key = key;
    this.buildings = buildings;
    const routes = tradeRoutes(roads, buildings);
    // A shortest-path search sees only one side of a loop. Also serve
    // independent roads between towns on the other side.
    const unused = { ...roads };
    for (const path of routes) for (const e of edgesOf(path)) delete unused[e];
    if (Object.keys(unused).length) routes.push(...tradeRoutes(unused, buildings));
    const valid = new Set(routes.map((path) => path.join(',')));
    // New roads can redraw the services. Let a convoy already under way arrive.
    this.trips = this.trips.filter((trip) => {
      const { path, edges } = trip.route;
      if (buildings[path[0]] && buildings[path.at(-1)] && edges.every((e) => roads[e] != null)) return true;
      this.group.remove(trip.group);
      trip.wagon.dress(false);
      trip.herd.dress(false);
      disposeGroup(trip.group, new Set([this.mat]));
      return false;
    });
    const existing = new Map(this.routes.map(r => [r.key, r]));
    this.routes = routes.map(path => existing.get(path.join(',')) ??
      { key: path.join(','), path, edges: edgesOf(path) });
    this.waiting = this.waiting.filter(r => valid.has(r.key));
    for (const r of this.routes) if (!existing.has(r.key)) this.waiting.push(r);
    this.dispatch();
    this.update(0);
  }

  // Reserve the next turn on shared roads for the oldest waiting service.
  // Otherwise two staggered convoys can block a third route indefinitely.
  dispatch() {
    const occupied = new Set(this.trips.flatMap((t) => t.route.edges));
    const reserved = new Set();
    this.waiting = this.waiting.filter(route => {
      if (this.trips.length >= 6) return true;
      if (route.edges.some(e => occupied.has(e))) {
        route.edges.forEach(e => reserved.add(e));
        return true;
      }
      if (route.edges.some(e => reserved.has(e))) return true;
      let trip = this.idle.pop();
      if (!trip) {
        const group = new THREE.Group(),
          wagon = caravan(this.mat, true),
          herd = caravan(this.mat, false);
        group.add(wagon.root, herd.root);
        this.group.add(group);
        trip = { group, wagon, herd };
        wagon.dress(this.festive);
        herd.dress(this.festive);
      }
      const length = route.path.length - 1;
      // Leave space for the whole herd and wagon even on a two-edge route.
      const gap = convoyGap(length);
      trip.group.visible = true;
      Object.assign(trip, {
        route, key: route.key, gap, length,
        path: trip.route === route ? [...trip.path].reverse() : route.path,
        distance: trip.route ? 0 : gap + 0.93,
      });
      this.trips.push(trip);
      route.edges.forEach((e) => occupied.add(e));
      return false;
    });
  }

  // The closest horse, cow or person under a ray.
  pick(ray) {
    let hit = null;
    for (const trip of this.trips)
      for (const party of [trip.wagon, trip.herd])
        for (const member of party.members) {
          const { root, head, driver, size, kind } = member;
          if (!root.visible) continue;
          const depth = head ? animalHit(ray, root, size, 0.118, 0.105)
            : driver ? personHit(ray, driver.getWorldPosition(seat), 0.08) : personHit(ray, root.position, 0.17);
          if (depth < (hit?.depth ?? Infinity)) hit = { depth, kind, member, party, trip };
        }
    return hit;
  }

  // Returns false while the last fright or greeting is still fresh.
  startle({ member, party, trip }, eye) {
    if (!member.head) {
      if (member.hail != null && member.hail < 0.35) return false;
      member.hail = again(member.hail);
      member.toward = bearing(member.root.position, eye);
      return true;
    }
    if (member.fright != null && member.fright < 0.45) return false;
    Object.assign(member, { fright: 0, force: 1, landed: false });
    trip.hurry = 1.6;
    // The alarm runs down the line. A cart jolts on its shafts.
    for (const other of party.members) {
      if (other === member || (!other.hitch && !other.head) || other.fright != null) continue;
      const gap = Math.abs(other.offset - member.offset);
      Object.assign(other, { fright: -0.06 - gap * 0.5, force: other.hitch ? 1 : 0.55 - gap * 0.4, landed: false });
    }
    return true;
  }

  update(dt) {
    this.elapsed += dt;
    for (const { wagon, herd } of this.trips)
      for (const member of [...wagon.members, ...herd.members]) {
        if (member.hail != null && (member.hail += dt) >= GREETING) member.hail = null;
        if (member.fright == null) continue;
        member.fright += dt;
        if (!member.landed && member.fright > 0.435) {
          member.landed = true;
          if (member.force > 0.5) this.onLand?.(...member.root.position.toArray());
        }
        if (member.fright >= FRIGHT) member.fright = null;
      }
    let completed = false;
    for (let j = this.trips.length - 1; j >= 0; j--) {
      const trip = this.trips[j];
      // A team stays together at a junction. Check actual occupied edges,
      // since the same through route may cross several players' roads.
      const friendly = (party, distance) => this.winner != null && party.members.some(({ offset }) => {
        const i = Math.floor(distance - offset);
        return i >= 0 && i < trip.length && this.roads[edgeBetween(trip.path[i], trip.path[i + 1])] === this.winner;
      });
      const wagon = friendly(trip.wagon, trip.distance);
      const herd = friendly(trip.herd, trip.distance - trip.gap);
      const stopped = wagon || herd;
      // Hurry along for a moment after a scare.
      trip.hurry = Math.max(0, (trip.hurry ?? 0) - dt);
      if (!stopped) trip.distance += dt * roadSpeed * (1 + 0.7 * smooth(0, 0.8, trip.hurry));
      if (trip.distance > trip.length + trip.gap + 0.86) {
        this.trips.splice(j, 1);
        trip.group.visible = false;
        this.idle.push(trip);
        if (this.routes.includes(trip.route)) this.waiting.push(trip.route);
        completed = true;
        continue;
      }
      moveConvoy(trip.wagon, trip.path, this.buildings, trip.distance, stopped, wagon ? this.elapsed : null);
      moveConvoy(trip.herd, trip.path, this.buildings, trip.distance - trip.gap, stopped, herd ? this.elapsed : null);
    }
    if (completed) this.dispatch();
  }
}
