import test from 'node:test';
import assert from 'node:assert/strict';
import { throwDice, faceUp, SLOTS } from '../src/render/dice.js';
import { makeRand } from '../src/render/geo.js';

test('every throw lands flat on the numbers the game rolled, without the dice colliding', () => {
  const random = makeRand(77);
  let rolled = 0;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
    const paths = throwDice([a, b], random);
    paths.forEach((path, i) => {
      const end = path.at(-1);
      assert.equal(faceUp(end.q), [a, b][i]);
      assert.ok(Math.abs(end.p.y - 0.5) < 0.002, `die rests at ${end.p.y}`);
      assert.ok(Math.abs(end.p.x - SLOTS[i]) < 1e-6 && Math.abs(end.p.z) < 1e-6);
      if (path.length > 60) rolled++;
      // No part of a die may sink into the table.
      for (const { p } of path) assert.ok(p.y > 0.44, `centre at ${p.y}`);
    });
    const [p, q] = paths, n = Math.max(p.length, q.length);
    for (let j = 0; j < n; j++) {
      const at = path => path[Math.min(path.length - 1, Math.floor((j / n) * path.length))].p;
      assert.ok(at(p).distanceTo(at(q)) > 1.05);
    }
  }
  assert.ok(rolled >= 70, `only ${rolled} of 72 dice tumbled`);
});
