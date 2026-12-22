import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Texture, Vector3 } from 'three';
import { GEO, makeRng } from '../src/game/board.js';
import { TERRAIN } from '../src/game/constants.js';
import { TAU, TOP } from '../src/render/geo.js';
import { surface, clearSite, MILL, mineEyes } from '../src/render/terrain.js';
import { worldScale } from '../src/render/optics.js';
import { beachHeight, coastRadius } from '../src/render/coast.js';

test('each biome meets the road bed at the same height along every edge', () => {
  const rand = makeRng(219);
  for (const terrain of Object.keys(TERRAIN)) {
    for (const h of GEO.hexes) {
      const height = surface(h, terrain, rand() * TAU);
      for (const id of h.edges) {
        const edge = GEO.edges[id];
        const a = GEO.vertices[edge.a], b = GEO.vertices[edge.b];
        for (let i = 0; i <= 8; i++) {
          const x = a.x + (b.x - a.x) * i / 8 - h.x;
          const z = a.y + (b.y - a.y) * i / 8 - h.y;
          assert.equal(height(x, z), TOP, terrain);
          assert.equal(height(.88 * x, .88 * z), TOP, terrain);
        }
      }
    }
  }
});

test('each corner reserves a city footprint and the mill clears those sites', () => {
  const h = GEO.hexes[9];
  for (const id of h.vertices) {
    const v = GEO.vertices[id];
    assert.equal(clearSite(v.x, v.y, .295), false);
    assert.equal(clearSite(v.x * .72, v.y * .72, .295), false);
    assert.equal(clearSite(v.x * .66, v.y * .66, .295), true);
  }
  assert.ok(clearSite(MILL.x, MILL.z, .295 + .274));
});

test('the beach supports the full city footing and both kerbs along the entire coastline', () => {
  function check(x, z) {
    const rim = coastRadius(Math.atan2(z, x)) - Math.hypot(x, z);
    assert.ok(rim > 0.17, `foundation too close to water at ${x}, ${z}`);
    assert.ok(beachHeight(x, z, rim, 1) >= TOP - 0.004);
  }
  for (const e of GEO.coastal) {
    const a = GEO.vertices[e.a], b = GEO.vertices[e.b];
    for (let i = 0; i <= 64; i++) {
      const f = i / 64;
      for (const v of [a, b]) check(v.x + 0.315 * Math.cos(f * TAU), v.y + 0.315 * Math.sin(f * TAU));
      for (const side of [-0.145, 0.145]) {
        check(a.x + f * (b.x - a.x) - side * (b.y - a.y), a.y + f * (b.y - a.y) + side * (b.x - a.x));
      }
    }
  }
});

test('one mine per board has eyes that blink together and reopen', () => {
  const sites = [{}, ...[1, 2, 3].map((x) => ({ entrance: new Vector3(x, 0, 0) }))];
  const locations = new Set();
  for (let seed = 1; seed <= 16; seed++) {
    const group = new Group();
    const blink = mineEyes(group, seed, sites, new Texture());
    assert.equal(group.children.length, 1);
    const eyes = group.children[0];
    locations.add(eyes.position.x);
    let closed = 0;
    for (let i = 0; i < 200; i++) {
      blink(i / 20, 0.05);
      if (!eyes.visible) closed++;
    }
    assert.ok(closed > 0 && closed < 20);
  }
  assert.deepEqual(locations, new Set([1, 2, 3]));
});

test('HDR target keeps native 1440p and bounds allocations at higher resolutions', () => {
  assert.equal(worldScale(2560, 1440), 1);
  for (const [w, h] of [[3840, 2160], [7680, 4320], [5120, 1440]]) {
    const scale = worldScale(w, h);
    assert.ok(scale > 0 && Math.floor(w * scale) * Math.floor(h * scale) <= 4096000);
  }
});
