import test from 'node:test';
import assert from 'node:assert/strict';
import { highway, junction, roadPreview } from '../src/render/roads.js';

const team = '#2458c8', other = '#d8428c';
const turn = Math.PI * 2 / 3;
const shapes = {
  straight: highway(team),
  preview: roadPreview(team),
  end: junction([{ angle: 0.4, team }]),
  corner: junction([{ angle: 0, team }, { angle: turn, team }]),
  'corner between two players': junction([{ angle: 0, team }, { angle: turn, team: other }]),
  fork: junction([{ angle: 0, team }, { angle: turn, team }, { angle: 2 * turn, team: other }]),
};

// Every triangle as its height, upward normal, signed plan area and colour.
function* faces(g) {
  const { position: p, normal: n, color: c } = g.attributes;
  for (let i = 0; i < p.count; i += 3) {
    const ux = p.getX(i + 1) - p.getX(i), uz = p.getZ(i + 1) - p.getZ(i);
    const vx = p.getX(i + 2) - p.getX(i), vz = p.getZ(i + 2) - p.getZ(i);
    yield {
      low: Math.min(p.getY(i), p.getY(i + 1), p.getY(i + 2)),
      middle: Math.hypot(p.getX(i) + ux / 3 + vx / 3, p.getZ(i) + uz / 3 + vz / 3),
      up: n.getY(i), area: (uz * vx - ux * vz) / 2, color: [c.getX(i), c.getY(i), c.getZ(i)],
    };
  }
}

// An inside-out stone still draws, but it shades itself and sheds no snow, so
// corners and ends come out darker than the road leading up to them.
test('paving faces the sky on straights, corners, forks and ends', () => {
  for (const [name, g] of Object.entries(shapes)) {
    let tops = 0;
    for (const { low, up, area } of faces(g)) {
      if (low < 0.019 || low > 0.035 || Math.abs(area) < 1e-9) continue;
      tops++;
      assert.ok(area > 0 && up > 0.9, `${name}: a stone is inside out`);
    }
    assert.ok(tops > 40, name);
  }
});

test('gravel shoulders face the sky on every piece', () => {
  for (const [name, g] of Object.entries(shapes))
    for (const { low, up, area, color: [r, , b] } of faces(g)) {
      if (low > 0.0161 || Math.abs(area) < 1e-7 || Math.abs(up) > 0.9999 || Math.abs(up) < 0.5) continue;
      if (r > b * 1.5) assert.ok(up > 0, `${name}: a shoulder is inside out`);
    }
});

test('pale paving has the same average tone everywhere', () => {
  // Leave out the owners' stripes and the paler keystone in the middle.
  const tone = (g, keystone = 0) => {
    let sum = 0, total = 0;
    for (const { low, middle, area, color: [r, gr, b] } of faces(g)) {
      if (low < 0.019 || low > 0.03 || r < b * 1.15 || gr < b || middle < keystone || Math.abs(area) < 1e-9) continue;
      sum += Math.abs(area) * (0.2126 * r + 0.7152 * gr + 0.0722 * b);
      total += Math.abs(area);
    }
    return sum / total;
  };
  const expected = tone(shapes.straight);
  for (const name of ['end', 'corner', 'fork'])
    assert.ok(Math.abs(tone(shapes[name], 0.045) / expected - 1) < 0.02, `${name}: ${tone(shapes[name], 0.045)} against ${expected}`);
});
