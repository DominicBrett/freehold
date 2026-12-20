import test from 'node:test';
import assert from 'node:assert/strict';
import { GEO, makeRng } from '../src/game/board.js';
import { TERRAIN } from '../src/game/constants.js';
import { TAU, TOP } from '../src/render/geo.js';
import { surface, clearSite, MILL } from '../src/render/terrain.js';
import { worldScale } from '../src/render/optics.js';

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

test('HDR target keeps native 1440p and bounds allocations at higher resolutions', () => {
  assert.equal(worldScale(2560, 1440), 1);
  for (const [w, h] of [[3840, 2160], [7680, 4320], [5120, 1440]]) {
    const scale = worldScale(w, h);
    assert.ok(scale > 0 && Math.floor(w * scale) * Math.floor(h * scale) <= 4096000);
  }
});
